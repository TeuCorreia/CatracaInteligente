[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string] $Endereco,

    [ValidateRange(1024, 65535)]
    [int] $Porta = 8443,

    [string] $BancoFirebase = 'https://catraca-inteligente-b90fe-default-rtdb.firebaseio.com'
)

$ErrorActionPreference = 'Stop'
$ip = $null
if (-not [Net.IPAddress]::TryParse($Endereco, [ref] $ip) -or
    $ip.AddressFamily -ne [Net.Sockets.AddressFamily]::InterNetwork -or
    $ip.ToString() -ne $Endereco -or $Endereco -eq '0.0.0.0') {
    throw 'Informe o endereço IPv4 do notebook, por exemplo 192.168.1.25.'
}
if ($BancoFirebase -notmatch '^https://[a-z0-9-]+\.(firebaseio\.com|([a-z0-9-]+\.)?firebasedatabase\.app)/?$') {
    throw 'Informe a URL HTTPS do Firebase Realtime Database.'
}

$openssl = (Get-Command openssl.exe -ErrorAction SilentlyContinue).Source
if (-not $openssl) {
    $opensslGit = Join-Path $env:ProgramFiles 'Git\usr\bin\openssl.exe'
    if (Test-Path -LiteralPath $opensslGit -PathType Leaf) { $openssl = $opensslGit }
}
if (-not $openssl) { throw 'Instale o Git para Windows ou disponibilize openssl.exe no PATH.' }

function Executar-OpenSsl {
    & $openssl @args
    if ($LASTEXITCODE -ne 0) { throw 'O OpenSSL não conseguiu gerar o certificado local.' }
}

$pasta = Join-Path $PSScriptRoot '.catraca-local'
$sketch = Join-Path $PSScriptRoot 'firmware\CatracaESP32'
New-Item -ItemType Directory -Path $pasta -Force | Out-Null
$raizPem = Join-Path $pasta 'Catraca-Raiz.pem'
$raizChave = Join-Path $pasta 'ca.key'
$raizCelular = Join-Path $pasta 'Catraca-Raiz.cer'
$chaveServidor = Join-Path $pasta 'servidor.key'
$pedido = Join-Path $pasta 'servidor.csr'
$certificado = Join-Path $pasta 'servidor.pem'
$extensoes = Join-Path $pasta 'servidor.ext'
$config = Join-Path $pasta 'config.json'

$temRaiz = Test-Path -LiteralPath $raizPem -PathType Leaf
$temChaveRaiz = Test-Path -LiteralPath $raizChave -PathType Leaf
if ($temRaiz -ne $temChaveRaiz) {
    throw 'A autoridade local está incompleta. Restaure os arquivos Catraca-Raiz.pem e ca.key antes de continuar.'
}
if (-not $temRaiz) {
    Executar-OpenSsl req -new -x509 -newkey rsa:2048 -nodes -sha256 -days 3650 -keyout $raizChave -out $raizPem `
        -subj '/CN=Catraca Inteligente Local CA' -addext 'basicConstraints=critical,CA:TRUE,pathlen:0' `
        -addext 'keyUsage=critical,keyCertSign,cRLSign'
}

Executar-OpenSsl x509 -in $raizPem -outform DER -out $raizCelular
Executar-OpenSsl req -new -newkey rsa:2048 -nodes -sha256 -keyout $chaveServidor -out $pedido -subj "/CN=$Endereco"
# A entrada IP atende aos navegadores e a entrada DNS numérica atende aos clientes TLS embarcados.
@"
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=IP:$Endereco,DNS:$Endereco
"@ | Set-Content -LiteralPath $extensoes -Encoding Ascii
Executar-OpenSsl x509 -req -in $pedido -CA $raizPem -CAkey $raizChave -CAcreateserial -out $certificado `
    -days 365 -sha256 -extfile $extensoes
Executar-OpenSsl verify -purpose sslserver -verify_ip $Endereco -CAfile $raizPem $certificado

$chaveDispositivo = $null
if (Test-Path -LiteralPath $config -PathType Leaf) {
    $chaveDispositivo = (Get-Content -LiteralPath $config -Raw | ConvertFrom-Json).chaveDispositivo
}
if ($chaveDispositivo -cnotmatch '^[a-f0-9]{64}$') {
    $chaveDispositivo = (Executar-OpenSsl rand -hex 32).Trim()
}
$configuracao = [ordered]@{
    endereco = $Endereco
    porta = $Porta
    chaveDispositivo = $chaveDispositivo
    databaseURL = $BancoFirebase.TrimEnd('/')
}
$configuracao | ConvertTo-Json | Set-Content -LiteralPath $config -Encoding Ascii

$origem = "https://${Endereco}:${Porta}"
$certificadoRaiz = (Get-Content -LiteralPath $raizPem -Raw).Trim()
@"
#pragma once
constexpr char ORIGEM_SITE[] = "$origem";
constexpr char CHAVE_DISPOSITIVO[] = "$chaveDispositivo";
constexpr char CERTIFICADO_SERVIDOR[] = R"PEM($certificadoRaiz
)PEM";
"@ | Set-Content -LiteralPath (Join-Path $sketch 'ServidorLocal.h') -Encoding Ascii

$wifi = Join-Path $sketch 'Segredos.h'
if (-not (Test-Path -LiteralPath $wifi -PathType Leaf)) {
    Copy-Item -LiteralPath (Join-Path $sketch 'Segredos.exemplo.h') -Destination $wifi
}

Write-Host "Endereço da catraca $origem/catraca.html"
Write-Host 'Certificado para o celular .catraca-local\Catraca-Raiz.cer'
Write-Host 'Preencha o Wi-Fi em firmware\CatracaESP32\Segredos.h antes de gravar.'
