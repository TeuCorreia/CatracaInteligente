# Catraca Inteligente com ESP32

O sensor infravermelho acorda a ILI9488 e o ESP32 apresenta um QR Code que vale por dois minutos. No celular, toque em **Permitir câmera e verificar**. A prévia da câmera frontal é espelhada no celular e na TFT em quadros coloridos de 120 × 90, ampliados na TFT. A taxa depende da rede, com alvo de aproximadamente dois a três quadros por segundo.

O servidor Node.js local compara a imagem com as faciais cadastradas, verifica se o aluno está ativo e busca a sala no Realtime Database. A catraca abre quando o aluno tem aula em andamento ou começando em até 30 minutos, com sala cadastrada. Na aprovação, a TFT mostra sala, módulo e andar, o buzzer toca e o SG90 volta à posição fechada após três segundos. Para iniciar outra sessão, libere o campo do sensor e se aproxime novamente.

A página móvel usa o token temporário do QR Code. O ESP32 tem uma chave própria no Secret Manager. Os quadros exibidos ficam temporariamente na memória da função, e a foto de reconhecimento é processada em memória. O histórico em `logs_acesso` registra a decisão, com aluno, turma, horário e origem quando esses dados se aplicam.

## 1. Montagem

O firmware usa a pinagem abaixo em [Pinos.h](firmware/CatracaESP32/Pinos.h) para o **ESP32 DevKit V1** e a **TFT KMRTM35018-SPI (ILI9488, 480 × 320)**. [Pinagem do ESP32 DevKit](https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32/esp32-devkitc/user_guide.html)

| Componente | Sinal | Pino no DevKit V1 | GPIO |
| --- | --- | --- | --- |
| ILI9488 SPI | CS | D5 | 5 |
| ILI9488 SPI | RST | D2 | 2 |
| ILI9488 SPI | DC/RS | D4 | 4 |
| ILI9488 SPI | SDI/MOSI | D23 | 23 |
| ILI9488 SPI | SCK/CLK | D22 | 22 |
| ILI9488 SPI | LED, controle do backlight | TX2 | 17 |
| Sensor IR | Saída digital DO, nível baixo ao detectar | D18 | 18 |
| Buzzer | Sinal, ativo em nível alto | D19 | 19 |
| SG90 | Sinal PWM | D21 | 21 |

### Ligação do pino LED

Com a alimentação desligada, faça a ligação inicial **TX2 → resistor de 330 Ω → LED da TFT** e mantenha o GND em comum. O firmware usa `PIN_TFT_BL = 17` e envia nível alto de 3,3 V para acender a iluminação. O resistor limita a corrente de teste do GPIO a cerca de 10 mA, mesmo se o outro lado estiver a 0 V. Use 3,3 V no sinal `LED`. [Características elétricas do ESP32](https://documentation.espressif.com/esp32_datasheet_en.pdf)

O esquema de referência da família MSP3520/MSP3521 mostra um transistor que recebe o sinal `LED` e aciona o backlight. A inscrição KMRTM35018-SPI identifica a placa, mas a presença desse transistor na sua unidade precisa ser confirmada fisicamente. Se a luz ficar muito fraca, mantenha o resistor e confira o circuito do módulo. Se o pino `LED` receber a corrente da iluminação diretamente, use um driver externo dimensionado para ela, com entrada de controle de 3,3 V ativa em nível alto no TX2 e alimentação própria para a iluminação. [Esquema de referência do backlight](https://www.lcdwiki.com/res/MSP3520/3.5%E5%AF%B8SPI%E6%A8%A1%E5%9D%97%E5%8E%9F%E7%90%86%E5%9B%BE.pdf)

### Alimentação e montagem

- Use GND comum. Alimente o SG90 com uma fonte de 5 V separada com corrente suficiente para o servo. Ajuste `SERVO_FECHADO_US` e `SERVO_ABERTO_US` com a haste desacoplada.
- Use sinais de **3,3 V** nas entradas do ESP32 e do display. Confira a alimentação exigida pelo seu módulo da TFT. Se o módulo IR estiver em 5 V, adeque sua saída DO para 3,3 V antes de ligá-la ao ESP32. A distância de disparo é ajustada no potenciômetro do sensor.
- Se o Arduino IDE falhar ao entrar no modo de gravação, desligue a montagem, desconecte temporariamente o fio do RST da TFT no GPIO 2 e tente gravar novamente. Reconecte o fio com a montagem desligada. O GPIO 2 precisa estar livre ou em nível baixo para o ESP32 clássico entrar no modo de gravação. [Modo de gravação do ESP32](https://docs.espressif.com/projects/esptool/en/latest/esp32/advanced-topics/boot-mode-selection.html#gpio2)
- O módulo de buzzer ativo é o padrão. Para buzzer passivo, defina `BUZZER_PASSIVO = true`. Use um driver se a corrente do buzzer exceder a capacidade do GPIO.
- Deixe o SDO/MISO da TFT e os pinos de touch desconectados. O sensor é de presença para despertar a tela, e o fechamento ocorre pelo temporizador. Use o SG90 em uma maquete de bancada. O reconhecimento é por similaridade facial, sem prova de vida.

## 2. Firebase e site

Para preparar o servidor local, siga o [guia sem Blaze](GUIA-SEM-BLAZE.md). Esta seção trata das alterações necessárias se o painel ou os cadastros ainda estiverem no formato antigo.

1. Autentique-se no CLI com `firebase login`. No console Firebase, habilite **Authentication → Sign-in method → E-mail/senha**. Faça backup do Realtime Database e das regras atuais.
2. Revise [database.rules.json](database.rules.json) e preserve eventuais regras de módulos externos. A raiz deve permanecer sem leitura ou escrita pública. Publique essas regras antes de cadastrar perfis ou disponibilizar o painel.
   
   ```powershell
   firebase deploy --only database --project catraca-inteligente-b90fe
   ```
   
   A escrita dos cadastros e das reservas exige o papel `admin`. Somente administradores e o servidor têm acesso aos descritores. As telas acadêmicas originais consultam coleções completas de alunos, professores e turmas entre usuários com perfil.
3. Migre os descritores antigos de `alunos/{id}/faceDescriptor` e `professores/{id}/faceDescriptor` para as áreas privadas. Execute durante a pausa das edições, com uma exportação atual de registros autorizados. Mesmo com um banco vazio, a etapa marca a migração como concluída.
   
   ```powershell
   firebase database:get / --output backup-catraca.json --project catraca-inteligente-b90fe
   node scripts/migrar-biometria.mjs backup-catraca.json migracao-local.json
   firebase database:update / migracao-local.json --project catraca-inteligente-b90fe
   ```
   
   Guarde esses arquivos fora de `public/` e trate-os como dados biométricos. Caso um cadastro legado tenha sido gravável publicamente, confirme a legitimidade dos registros ou refaça o cadastro sob as novas regras. A migração mantém os mesmos IDs, turmas, salas e matrículas.
4. Crie o usuário administrador em **Authentication → Users**. No console do Realtime Database, crie o registro em `perfis/<UID desse usuário>` com `papel` igual a `admin` e `nome` com o nome da pessoa. Para outros usuários, use `papel: "professor"` com `professorId` ou `papel: "aluno"` com `alunoId`, referenciando o ID do cadastro acadêmico. As contas entram no painel com o e-mail e a senha definidos no Firebase Auth. O acesso pelo QR abre a página da catraca diretamente.
5. Abra o endereço do painel no Firebase Hosting. Em **Alunos**, cadastre a facial de um aluno ativo. Em **Disciplinas**, matricule o aluno em uma turma. Em **Prédio 3D**, reserve uma sala para essa turma no horário de teste. Se os vínculos antigos estiverem incompletos, use **Conflitos de turma → Vínculos para a catraca** para reconstruir o índice. O horário da integração usa `America/Sao_Paulo`.

O site está em `public/`, e a página móvel é `public/catraca.html`. A página antiga `aluno.html` continua sendo o simulador do painel. Para outro projeto Firebase, configure `public/js/firebase-config.js`, o projeto dos comandos e a origem do firmware.

## 3. Gravação no ESP32

Siga as etapas de [configuração e gravação](GUIA-SEM-BLAZE.md#3-configure-o-celular-e-grave-o-esp32). Para diagnosticar a conexão, abra o Monitor Serial em 115200.

## Arquivos principais

| Caminho | Finalidade |
| --- | --- |
| `firmware/CatracaESP32/` | Firmware, pinagem e modelo de configuração |
| `public/catraca.html` e `public/js/catraca.js` | Câmera frontal e interface móvel |
| `functions/` | Sessões, prévia, reconhecimento, autorização e logs |
| `firebase.json` e `database.rules.json` | Hosting estático e regras do banco |
