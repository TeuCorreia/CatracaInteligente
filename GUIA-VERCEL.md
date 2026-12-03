# Catraca Inteligente na Vercel

Esta integração foi feita para o repositório [TeuCorreia/CatracaInteligente](https://github.com/TeuCorreia/CatracaInteligente) e o domínio `catracainteligente.vercel.app`. O QR Code e a API ficam no mesmo domínio. O reconhecimento facial roda na função da Vercel, os cadastros e logs continuam no Firebase e o Redis coordena a sessão do celular com o ESP32. A sessão expira em dois minutos. Os quadros de prévia têm expiração de dois segundos. O fluxo atende uma catraca por ambiente.

## 1. Adicione a integração ao repositório

Crie uma branch a partir de `main`. Extraia o ZIP na **raiz do clone**, ao lado do `index.html`. Aceite substituir `package.json` e `package-lock.json`. Acrescente os padrões de `.gitignore-integracao` ao `.gitignore` existente e remova o arquivo `.gitignore-integracao` da sua cópia de trabalho depois de copiar os padrões.

O build monta a publicação com os HTML, CSS e JavaScript do repositório e a página `catraca.html` do pacote. Use a raiz do repositório como **Root Directory** na Vercel. O `vercel.json` seleciona o build e a saída `dist`. Caso o projeto tenha overrides no painel, confira se o comando de build é `npm run build` e se a saída é `dist`.

## 2. Gere a configuração HTTPS do ESP32

Na raiz do repositório, com Node.js 24 instalado e internet, rode:

```powershell
node .\scripts\configurar-esp32.mjs
```

O script valida a conexão HTTPS com o domínio e gera `firmware/CatracaESP32/ServidorLocal.h` com a autoridade pública e uma chave do dispositivo. Abra o arquivo para copiar o valor de `CHAVE_DISPOSITIVO` para a Vercel. O script reaproveita essa chave se você o executar novamente na mesma pasta. Se a autoridade do domínio mudar no futuro, gere o arquivo novamente e regrave a placa.

## 3. Configure a Vercel

Conecte um banco **Upstash Redis** ao projeto da Vercel e configure as variáveis abaixo em **Settings → Environment Variables**. Para testar em um Preview separado, habilite também o ambiente Preview. Use o botão de sensibilidade nas variáveis que contêm chaves.

| Variável | Valor |
| --- | --- |
| `UPSTASH_REDIS_REST_URL` | URL REST HTTPS do Upstash Redis |
| `UPSTASH_REDIS_REST_TOKEN` | Token REST de escrita do Upstash Redis |
| `FIREBASE_DATABASE_URL` | URL do Realtime Database. A versão portátil usa `https://catraca-inteligente-b90fe-default-rtdb.firebaseio.com` |
| `FIREBASE_ADMIN_JSON` | Conteúdo inteiro do arquivo de credencial Admin da versão portátil, em `.catraca-local/firebase-admin.json` |
| `CATRACA_CHAVE_DISPOSITIVO` | Valor de `CHAVE_DISPOSITIVO` gerado no passo anterior, sem as aspas |

A conta de serviço precisa ter acesso ao banco do projeto e permissão para gravar os logs. Confira se o painel publicado usa o mesmo Firebase e se o banco contém `configuracao/biometriaMigrada = true` e registros em `faciais_alunos`. Use a credencial apenas nas variáveis do servidor e mantenha os arquivos de credenciais e de Wi-Fi fora do Git.

Publique a branch como Preview. Abra `/catraca.html` e confirme que a página solicita o QR Code. Rode o comando abaixo, substituindo o endereço pelo domínio do Preview. Se houver proteção no Preview, use uma sessão autenticada no navegador para conferir a página. A URL de produção precisa aceitar as chamadas do ESP32 sem exigir login da Vercel.

```powershell
curl.exe -i -X POST https://SEU-PREVIEW.vercel.app/api/catraca/dispositivo/sessao
```

Com as variáveis configuradas, o resultado esperado sem a chave é **401**. **404** indica que a rota não chegou à função. **503** pede uma conferência das variáveis e dos logs da função. Após verificar o Preview, publique no domínio de produção.

[Integração do Upstash com a Vercel](https://upstash.com/docs/redis/howto/vercelintegration) · [Credenciais do Firebase Admin SDK](https://firebase.google.com/docs/admin/setup)

## 4. Grave e teste a catraca

1. Na pasta `firmware/CatracaESP32` deste pacote, copie `Segredos.exemplo.h` para `Segredos.h` e preencha o SSID e a senha do Wi-Fi de 2,4 GHz. Você pode reaproveitar o `Segredos.h` da versão portátil se o Wi-Fi for o mesmo.
2. No Arduino IDE, abra `CatracaESP32.ino`. Use a placa **DOIT ESP32 DEVKIT V1**, o pacote ESP32 3.3.8 e a biblioteca **GFX Library for Arduino** 1.6.9, conforme o guia portátil. Selecione a porta USB e grave.
3. Com o servidor local desligado, aproxime a mão do sensor e escaneie o QR Code. O link deve abrir em `catracainteligente.vercel.app`. Permita a câmera e teste com um aluno ativo, cadastro facial e aula elegível com sala.
4. Confira a liberação no visor e o registro no Firebase. Se o QR Code não aparecer, abra o monitor serial a **115200 baud**. A mensagem `Falha HTTPS` mostra o status da API ou um erro de conexão. Se o código for **401**, confira se a chave da Vercel é a mesma do sketch gravado.

Os testes locais cobriram a sessão compartilhada com Redis simulado, a prévia, a expiração, a concorrência, a falha ao gravar o log e o carregamento do modelo facial. O teste da publicação e da placa depende do projeto configurado e do ESP32 físico.

