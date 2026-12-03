# Catraca Inteligente sem Blaze

O [guia rápido do ZIP portátil](LEIA-ME-PRIMEIRO.txt) explica o fluxo automático com `INICIAR-CATRACA.bat`. As etapas abaixo são a alternativa manual.

O notebook executa o reconhecimento facial e a API da catraca. O Firebase Spark continua armazenando os cadastros, as turmas e os registros de acesso. Use o painel web que já configurou para administrar esses dados.

## 1. Prepare o notebook

Na configuração manual, use Node.js 24.12 ou mais recente da série 24 e o OpenSSL. A instalação padrão do Git para Windows fornece o OpenSSL. Conecte o notebook, o celular e o ESP32 à mesma rede. No notebook, use `ipconfig` para identificar o endereço IPv4 do Wi-Fi. O ESP32 DevKit V1 usa Wi-Fi de 2,4 GHz.

Na pasta que contém este guia, abra o PowerShell e rode os comandos abaixo. Substitua `192.168.1.25` pelo IP do notebook.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\Configurar-CatracaLocal.ps1 -Endereco 192.168.1.25
npm.cmd --prefix .\functions ci
```

O script usa por padrão o Realtime Database que já vem configurado no seu projeto. Para outro projeto, passe também `-BancoFirebase 'https://SEU-BANCO.firebaseio.com'` com a URL indicada na página **Realtime Database** do console.

## 2. Prepare o Firebase Spark

No Console do Firebase, abra **Configurações do projeto → Contas de serviço → Gerar nova chave privada**. Salve o JSON em `.catraca-local/firebase-admin.json`, dentro da pasta do projeto, e mantenha esse arquivo no notebook. O acesso pelo servidor usa a credencial do Firebase Admin SDK. Sua conta no projeto precisa ter permissão para gerar a chave.

O fluxo usa a estrutura do projeto original. Confira no painel se existe um aluno com cadastro facial ativo e uma aula com sala definida, em andamento ou com início nos próximos 30 minutos. Se os descritores estiverem no formato antigo, siga as instruções de migração biométrica da documentação de origem. [Configuração do Firebase Admin SDK](https://firebase.google.com/docs/admin/setup)

Inicie o servidor e deixe o terminal aberto durante a demonstração.

```powershell
npm.cmd --prefix .\functions start
```

Se o Windows solicitar autorização no firewall, permita o acesso na rede privada usada para a demonstração. A API é servida pelo notebook e dispensa a publicação de Cloud Functions.

## 3. Configure o celular e grave o ESP32

1. Transfira somente o certificado público `.catraca-local/Catraca-Raiz.cer` para o celular e instale-o como certificado de autoridade certificadora. No iPhone, habilite também a confiança total no certificado em **Ajustes → Geral → Sobre → Ajustes de Confiança de Certificados**. No Android, a opção pode estar em **Segurança → Criptografia e credenciais → Instalar certificado → Certificado de CA**. [Instruções para iPhone](https://support.apple.com/pt-br/102390) · [Instruções para Android](https://support.google.com/pixelphone/answer/2844832?hl=pt-BR)
2. Abra o endereço HTTPS que apareceu no terminal pelo navegador do celular e confirme que a página carrega com o certificado aceito. Sem uma sessão ativa, a página pedirá um QR Code da catraca.
3. Preencha `WIFI_SSID` e `WIFI_SENHA` no arquivo `firmware/CatracaESP32/Segredos.h`. O script já criou `ServidorLocal.h` com o endereço, a chave compartilhada e a autoridade HTTPS. Mantenha esses arquivos junto do sketch.
4. No Arduino IDE, use o pacote de placas ESP32 3.3.8, **DOIT ESP32 DEVKIT V1**, e a biblioteca **GFX Library for Arduino** 1.6.9. Abra `firmware/CatracaESP32/CatracaESP32.ino`, selecione sua porta USB e grave. Os pinos continuam definidos em `firmware/CatracaESP32/Pinos.h`.
5. Aproxime a mão do sensor, escaneie o QR Code e permita o uso da câmera. O visor deve mostrar o estado da sessão. Uma autorização válida libera o servo e exibe sala, módulo e andar.

Se o IP do notebook mudar, rode novamente o script com o IP atual, reinicie o servidor e regrave o ESP32. A autoridade do certificado é reaproveitada na mesma pasta do projeto. O notebook e o ESP32 também precisam de internet para consultar o Firebase e acertar o relógio para o HTTPS, respectivamente.

## Testes do software

```powershell
npm.cmd --prefix .\functions test
```

Os testes automatizados usam dados de exemplo. São independentes das chaves do Firebase e do ESP32 físico.
