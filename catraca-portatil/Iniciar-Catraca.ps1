[CmdletBinding()]
param(
    [string] $Endereco,
    [ValidateRange(1024, 65535)]
    [int] $Porta = 8443,
    [string] $ArquivoFirebase,
    [switch] $SomenteConfigurar
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$projeto = $PSScriptRoot
$pastaLocal = Join-Path $projeto '.catraca-local'
$funcoes = Join-Path $projeto 'functions'
$sketch = Join-Path $projeto 'firmware\CatracaESP32'
$ferramentas = Join-Path $pastaLocal 'ferramentas'
$utf8SemBom = [Text.UTF8Encoding]::new($false)

function Executar([string] $Programa, [string[]] $Argumentos) {
    & $Programa @Argumentos
    if ($LASTEXITCODE -ne 0) {
        throw "Falha ao executar $([IO.Path]::GetFileName($Programa)). Código $LASTEXITCODE."
    }
}

function Calcular-Sha256([string] $Arquivo) {
    $sha = [Security.Cryptography.SHA256]::Create()
    $stream = [IO.File]::OpenRead($Arquivo)
    try { return [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
    finally { $stream.Dispose(); $sha.Dispose() }
}

function Extrair-Zip([string] $Arquivo, [string] $Destino) {
    Add-Type -AssemblyName 'System.IO.Compression.FileSystem'
    $raiz = [IO.Path]::GetFullPath($Destino).TrimEnd('\') + '\'
    $zip = [IO.Compression.ZipFile]::OpenRead($Arquivo)
    try {
        foreach ($entrada in $zip.Entries) {
            $arquivoAlvo = [IO.Path]::GetFullPath((Join-Path $raiz $entrada.FullName))
            if (!$arquivoAlvo.StartsWith($raiz, [StringComparison]::OrdinalIgnoreCase)) {
                throw 'O ZIP tentou gravar fora da pasta de ferramentas.'
            }
            if (!$entrada.Name) { [IO.Directory]::CreateDirectory($arquivoAlvo) | Out-Null }
            else {
                [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($arquivoAlvo)) | Out-Null
                [IO.Compression.ZipFileExtensions]::ExtractToFile($entrada, $arquivoAlvo, $true)
            }
        }
    } finally {
        $zip.Dispose()
    }
}

function Baixar-Verificado([string] $Url, [string] $Arquivo, [string] $Sha256) {
    if ((Test-Path -LiteralPath $Arquivo -PathType Leaf) -and
        (Calcular-Sha256 $Arquivo) -eq $Sha256) {
        return
    }
    $parcial = "$Arquivo.part"
    Write-Host "Baixando $([IO.Path]::GetFileName($Arquivo))..."
    $preferencia = $ProgressPreference
    try {
        $ProgressPreference = 'SilentlyContinue'
        try {
            Invoke-WebRequest -UseBasicParsing -Uri $Url -TimeoutSec 240 -OutFile $parcial
        } catch {
            $nodeDisponivel = Get-Command node.exe -ErrorAction SilentlyContinue
            if (!$nodeDisponivel) { throw }
            Executar $nodeDisponivel.Source @((Join-Path $projeto 'scripts\baixar-arquivo.mjs'), $Url, $parcial)
        }
    } finally {
        $ProgressPreference = $preferencia
    }
    if ((Calcular-Sha256 $parcial) -ne $Sha256) {
        throw 'O arquivo baixado falhou na conferência SHA-256. Rode o instalador novamente.'
    }
    Move-Item -LiteralPath $parcial -Destination $Arquivo -Force
}

function Obter-Node {
    $instalado = Get-Command node.exe -ErrorAction SilentlyContinue
    if ($instalado) {
        $diretorio = Split-Path -Parent $instalado.Source
        $npmInstalado = Join-Path $diretorio 'npm.cmd'
        if ((& $instalado.Source --version) -match '^v24\.(\d+)\.' -and
            [int]$Matches[1] -ge 12 -and (Test-Path -LiteralPath $npmInstalado)) {
            return $diretorio
        }
    }
    $versao = '24.23.0'
    $arquitetura = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString()
    switch ($arquitetura) {
        'X64' { $plataforma = 'x64'; $sha = '7f8cb5585b380e593928948c25f94dedea987f5f5a8d51fbbf3b2a1511cc8772' }
        'Arm64' { $plataforma = 'arm64'; $sha = 'aae1d7736df4a9ba8d29aa4e15690b067f3444d19c1988ffddc9edfa7e9fc348' }
        default { throw 'Este pacote usa Windows de 64 bits (x64 ou ARM64).' }
    }
    $nome = "node-v$versao-win-$plataforma"
    $diretorio = Join-Path $ferramentas $nome
    if (!(Test-Path -LiteralPath (Join-Path $diretorio 'node.exe')) -or !(Test-Path -LiteralPath (Join-Path $diretorio 'npm.cmd'))) {
        $arquivoIncluso = Join-Path (Join-Path $projeto 'recursos') "$nome.zip"
        if (Test-Path -LiteralPath $arquivoIncluso -PathType Leaf) {
            if ((Calcular-Sha256 $arquivoIncluso) -ne $sha) {
                throw 'O Node.js dentro do ZIP não passou na conferência SHA-256.'
            }
            $arquivo = $arquivoIncluso
        } else {
            $arquivo = Join-Path $ferramentas "$nome.zip"
            Baixar-Verificado "https://nodejs.org/dist/v$versao/$nome.zip" $arquivo $sha
        }
        Write-Host 'Preparando o Node.js portátil...'
        Extrair-Zip $arquivo $ferramentas
    }
    return $diretorio
}

function Escolher-Endereço([string] $Anterior) {
    $enderecos = @(
        foreach ($placa in [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
            if ($placa.OperationalStatus -ne 'Up' -or $placa.NetworkInterfaceType -eq 'Loopback') { continue }
            $rede = $placa.GetIPProperties()
            foreach ($ip in $rede.UnicastAddresses) {
                if ($ip.Address.AddressFamily -ne 'InterNetwork' -or $ip.Address.ToString() -like '169.254.*') { continue }
                [pscustomobject]@{
                    Nome = $placa.Name
                    IP = $ip.Address.ToString()
                    Roteador = [bool]($rede.GatewayAddresses | Where-Object { $_.Address.AddressFamily -eq 'InterNetwork' })
                }
            }
        }
    ) | Sort-Object -Property @{Expression = 'Roteador'; Descending = $true}, Nome
    $enderecos = @($enderecos)
    if ($enderecos.Count -eq 0) { throw 'Conecte o notebook à rede que será usada pela catraca.' }
    $padrao = 1
    for ($i = 0; $i -lt $enderecos.Count; $i++) {
        $rede = $enderecos[$i]
        Write-Host ("  {0}. {1} ({2})" -f ($i + 1), $rede.Nome, $rede.IP)
        if ($rede.IP -eq $Anterior) { $padrao = $i + 1 }
    }
    do {
        $resposta = Read-Host "Qual é a rede do celular e do ESP32? [$padrao]"
        if (!$resposta) { $resposta = "$padrao" }
        $num = 0
    } until ([int]::TryParse($resposta, [ref] $num) -and $num -ge 1 -and $num -le $enderecos.Count)
    return $enderecos[$num - 1].IP
}

function Preparar-Credencial {
    $destino = Join-Path $pastaLocal 'firebase-admin.json'
    $origem = $ArquivoFirebase
    if (!$origem -and (Test-Path -LiteralPath $destino -PathType Leaf)) { $origem = $destino }
    if (!$origem) {
        $copia = Join-Path $projeto 'firebase-admin.json'
        if (Test-Path -LiteralPath $copia -PathType Leaf) { $origem = $copia }
    }
    if (!$origem) {
        Write-Host 'Use o firebase-admin.json do computador atual. Você pode arrastar o arquivo para esta janela.'
        $origem = (Read-Host 'Caminho do firebase-admin.json').Trim().Trim('"')
    }
    if (!$origem -or !(Test-Path -LiteralPath $origem -PathType Leaf)) { throw 'O arquivo firebase-admin.json não foi encontrado.' }
    try { $conta = Get-Content -LiteralPath $origem -Raw | ConvertFrom-Json }
    catch { throw 'O arquivo selecionado precisa ser o JSON da conta de serviço do Firebase.' }
    if ($conta.type -ne 'service_account' -or $conta.project_id -ne 'catraca-inteligente-b90fe' -or
        !$conta.client_email -or $conta.private_key -notlike '-----BEGIN PRIVATE KEY-----*') {
        throw 'Use a chave de conta de serviço do projeto catraca-inteligente-b90fe.'
    }
    if ((Resolve-Path -LiteralPath $origem).Path -ne $destino) {
        Copy-Item -LiteralPath $origem -Destination $destino -Force
    }
}

function Literal-Cpp([string] $Valor) {
    # Cada byte UTF-8 vira um escape octal fixo, inclusive aspas e barras.
    return '"' + (([Text.Encoding]::UTF8.GetBytes($Valor) | ForEach-Object { '\' + [Convert]::ToString($_, 8).PadLeft(3, '0') }) -join '') + '"'
}

function Preparar-Wifi {
    $arquivo = Join-Path $sketch 'Segredos.h'
    if (Test-Path -LiteralPath $arquivo -PathType Leaf) {
        if ((Read-Host 'Quer trocar o Wi-Fi salvo no sketch? [s/N]') -notmatch '^[sS]$') { return }
    }
    do {
        $ssid = Read-Host 'Nome exato do Wi-Fi de 2,4 GHz para o ESP32'
    } until ($ssid.Length -gt 0 -and [Text.Encoding]::UTF8.GetByteCount($ssid) -le 32)
    $senhaSegura = Read-Host 'Senha do Wi-Fi (deixe vazia apenas se a rede for aberta)' -AsSecureString
    $ponteiro = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($senhaSegura)
    try {
        $senha = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ponteiro)
        $linhas = @(
            '#pragma once'
            "constexpr char WIFI_SSID[] = $(Literal-Cpp $ssid);"
            "constexpr char WIFI_SENHA[] = $(Literal-Cpp $senha);"
            ''
        )
        [IO.File]::WriteAllLines($arquivo, $linhas, $utf8SemBom)
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ponteiro)
    }
}

function Gravar-Esp32 {
    $versao = '1.6.0'
    $diretorio = Join-Path $ferramentas "arduino-cli-$versao"
    $cli = Join-Path $diretorio 'arduino-cli.exe'
    if (!(Test-Path -LiteralPath $cli -PathType Leaf)) {
        $nome = "arduino-cli_${versao}_Windows_64bit.zip"
        $arquivo = Join-Path $ferramentas $nome
        Baixar-Verificado "https://github.com/arduino/arduino-cli/releases/download/v$versao/$nome" $arquivo '2769b9b282ce597db9679d8ec14d726d57004ca4205ef4d7a795bf36b6cdc9d8'
        Extrair-Zip $arquivo $diretorio
    }

    $env:ARDUINO_DIRECTORIES_DATA = Join-Path $pastaLocal 'arduino-data'
    $env:ARDUINO_DIRECTORIES_DOWNLOADS = Join-Path $pastaLocal 'arduino-downloads'
    $env:ARDUINO_DIRECTORIES_USER = Join-Path $pastaLocal 'arduino-user'
    $indice = 'https://espressif.github.io/arduino-esp32/package_esp32_index.json'
    $modelo = 'esp32:esp32:esp32doit-devkit-v1'
    $portas = @([IO.Ports.SerialPort]::GetPortNames() | Sort-Object)
    if ($portas.Count -eq 0) { throw 'Nenhuma porta COM encontrada. Confira o cabo USB de dados e o driver da placa.' }
    Write-Host "Portas USB encontradas: $($portas -join ', ')"
    $padrao = if ($portas.Count -eq 1) { $portas[0] } else { '' }
    $portaCom = Read-Host "Porta COM do ESP32 [$padrao]"
    if (!$portaCom) { $portaCom = $padrao }
    if ($portas -notcontains $portaCom) { throw 'Selecione uma porta COM da lista.' }

    $core = Join-Path $env:ARDUINO_DIRECTORIES_DATA 'packages\esp32\hardware\esp32\3.3.8\platform.txt'
    if (!(Test-Path -LiteralPath $core -PathType Leaf)) {
        Executar $cli @('core', 'update-index', '--additional-urls', $indice)
        Executar $cli @('core', 'install', 'esp32:esp32@3.3.8', '--additional-urls', $indice)
    }
    $biblioteca = Join-Path $env:ARDUINO_DIRECTORIES_USER 'libraries\GFX_Library_for_Arduino\library.properties'
    if (!(Test-Path -LiteralPath $biblioteca -PathType Leaf) -or
        !(Select-String -LiteralPath $biblioteca -Pattern '^version=1\.6\.9$' -Quiet)) {
        Executar $cli @('lib', 'update-index')
        Executar $cli @('lib', 'install', 'GFX Library for Arduino@1.6.9')
    }
    Executar $cli @('compile', '--upload', '--port', $portaCom, '--fqbn', $modelo, $sketch)
    Write-Host 'ESP32 gravado.'
}

try {
    New-Item -ItemType Directory -Path $ferramentas -Force | Out-Null
    Preparar-Credencial
    $config = Join-Path $pastaLocal 'config.json'
    $ipAnterior = if (Test-Path -LiteralPath $config) { (Get-Content -LiteralPath $config -Raw | ConvertFrom-Json).endereco } else { '' }
    if (!$Endereco) { $Endereco = Escolher-Endereço $ipAnterior }
    $nodeDir = Obter-Node
    $env:Path = "$nodeDir;$env:Path"
    $node = Join-Path $nodeDir 'node.exe'
    $npm = Join-Path $nodeDir 'npm.cmd'
    $hash = Calcular-Sha256 (Join-Path $funcoes 'package-lock.json')
    $marca = Join-Path $pastaLocal 'dependencias.sha256'
    if (!(Test-Path -LiteralPath $marca) -or (Get-Content -LiteralPath $marca -Raw).Trim() -ne $hash -or
        !(Test-Path -LiteralPath (Join-Path $funcoes 'node_modules\node-forge\lib\index.js'))) {
        $cache = Join-Path $pastaLocal 'npm-cache'
        Executar $npm @('--prefix', $funcoes, 'ci', '--cache', $cache, '--no-audit', '--no-fund')
        [IO.File]::WriteAllText($marca, $hash, $utf8SemBom)
    }
    Executar $node @((Join-Path $funcoes 'preparar-local.js'), $Endereco, "$Porta")
    Preparar-Wifi
    Write-Host ''
    Write-Host "Painel no celular: https://${Endereco}:${Porta}/login.html"
    Write-Host 'Certificado para instalar no celular: .catraca-local\Catraca-Raiz.cer'
    Write-Host 'Sketch: firmware\CatracaESP32\CatracaESP32.ino'
    if ($SomenteConfigurar) { exit 0 }
    if ((Read-Host 'Quer gravar o ESP32 por USB agora? [s/N]') -match '^[sS]$') {
        try { Gravar-Esp32 }
        catch { Write-Host "Gravação não concluída: $($_.Exception.Message)"; Write-Host 'Você pode gravar pelo Arduino IDE seguindo o guia.' }
    }
    Write-Host 'Mantenha esta janela aberta durante o uso da catraca.'
    Executar $npm @('--prefix', $funcoes, 'start')
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
}
