#include <Arduino.h>
#include <Arduino_GFX_Library.h>
#include <HTTPClient.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <driver/gpio.h>
#include <qrcode.h>
#include <time.h>

#include "Pinos.h"
#if __has_include("ServidorLocal.h")
#include "ServidorLocal.h"
#else
constexpr char ORIGEM_SITE[] = "";
constexpr char CHAVE_DISPOSITIVO[] = "";
constexpr char CERTIFICADO_SERVIDOR[] = "";
#endif
#if __has_include("Segredos.h")
#include "Segredos.h"
#else
#include "Segredos.exemplo.h"
#endif

constexpr int QUADRO_W = 120;
constexpr int QUADRO_H = 90;
constexpr size_t PACOTE_QUADRO = 5 + QUADRO_W * QUADRO_H * 2;
constexpr uint32_t DEBOUNCE_IR_MS = 150;
constexpr uint32_t SESSAO_MS = 120000;
constexpr uint32_t INICIAR_MS = 24000;
constexpr uint32_t RESULTADO_MS = 6500;
constexpr uint32_t SENSOR_REARME_MS = 450;
static_assert(ABERTO_MS < RESULTADO_MS, "O tempo aberto deve ser menor que o tempo da tela de resultado.");

Arduino_ESP32SPI bus(PIN_TFT_DC, PIN_TFT_CS, PIN_TFT_SCK, PIN_TFT_MOSI, GFX_NOT_DEFINED);
Arduino_ILI9488_18bit tft(&bus, PIN_TFT_RST, TFT_ROTACAO);
WiFiClientSecure tls;
HTTPClient http;

class CorpoResposta : public Stream {
 public:
  uint8_t dados[PACOTE_QUADRO + 1];
  size_t tamanho = 0;

  size_t write(uint8_t byte) override { return write(&byte, 1); }
  size_t write(const uint8_t *bytes, size_t n) override {
    if (n > PACOTE_QUADRO - tamanho) return 0;
    memcpy(dados + tamanho, bytes, n);
    tamanho += n;
    return n;
  }
  int available() override { return 0; }
  int read() override { return -1; }
  int peek() override { return -1; }
};

CorpoResposta resposta;
uint16_t duasLinhas[QUADRO_W * 4];

enum class Estado { Repouso, Conectando, Sessao, Resultado, Rearme };
Estado estado = Estado::Repouso;
String idSessao;
uint32_t sequencia = 0;
uint32_t inicio = 0;
uint32_t ultimaConsulta = 0;
uint32_t intervaloConsulta = 800;
uint32_t ultimoQuadro = 0;
uint32_t mudouIR = 0;
uint32_t desdeLivre = 0;
bool tftAcordada = true;
bool mostrandoCamera = false;
bool quadroVisivel = false;
bool anteriorIR = false;
bool presenca = false;
bool servoAberto = false;
bool servoPronto = false;
bool buzzerPronto = false;
bool configurado = false;

bool decorrido(uint32_t agora, uint32_t desde, uint32_t intervalo) {
  return agora - desde >= intervalo;
}

bool digitos(const String &texto, size_t maximo) {
  if (texto.isEmpty() || texto.length() > maximo) return false;
  for (size_t i = 0; i < texto.length(); ++i) {
    if (texto[i] < '0' || texto[i] > '9') return false;
  }
  return true;
}

bool tokenHex(const String &valor, size_t tamanho) {
  if (valor.length() != tamanho) return false;
  for (size_t i = 0; i < valor.length(); ++i) {
    const char c = valor[i];
    if (!(c >= '0' && c <= '9') && !(c >= 'a' && c <= 'f')) return false;
  }
  return true;
}

void luz(bool ligada) {
  if (PIN_TFT_BL >= 0) digitalWrite(PIN_TFT_BL, ligada ? NIVEL_BACKLIGHT_LIGADO : !NIVEL_BACKLIGHT_LIGADO);
}

void apagarTela() {
  luz(false);
  tft.fillScreen(RGB565_BLACK);
  tft.displayOff();
  tftAcordada = false;
}

void acordarTela() {
  if (tftAcordada) return;
  tft.displayOn();
  tftAcordada = true;
  luz(true);
}

void linha(const String &texto, int y, uint8_t escala, uint16_t cor = RGB565_WHITE) {
  tft.setTextSize(escala);
  tft.setTextColor(cor);
  int16_t x1, y1;
  uint16_t w, h;
  tft.getTextBounds(texto, 0, 0, &x1, &y1, &w, &h);
  tft.setCursor((tft.width() - int(w)) / 2 - x1, y);
  tft.print(texto);
}

void mensagem(const String &titulo, const String &detalhe, uint16_t cor = RGB565_WHITE) {
  tft.fillScreen(RGB565_BLACK);
  linha(titulo, 113, 3, cor);
  linha(detalhe, 164, 2);
}

void desenharQr(esp_qrcode_handle_t qr) {
  tft.fillScreen(RGB565_BLACK);
  linha("Escaneie o QR Code", 13, 2);
  constexpr int ESCALA = 4;
  constexpr int MARGEM = 4;
  const int lado = esp_qrcode_get_size(qr);
  const int tamanho = (lado + MARGEM * 2) * ESCALA;
  const int x0 = (tft.width() - tamanho) / 2;
  const int y0 = 40;
  tft.fillRect(x0, y0, tamanho, tamanho, RGB565_WHITE);
  for (int y = 0; y < lado; ++y) {
    for (int x = 0; x < lado; ++x) {
      if (esp_qrcode_get_module(qr, x, y)) {
        tft.fillRect(x0 + (x + MARGEM) * ESCALA, y0 + (y + MARGEM) * ESCALA, ESCALA, ESCALA, RGB565_BLACK);
      }
    }
  }
  linha("Use a camera do celular", y0 + tamanho + 21, 2);
}

bool mostrarQr() {
  const String url = String(ORIGEM_SITE) + "/catraca.html#" + idSessao;
  esp_qrcode_config_t config{desenharQr, 7, ESP_QRCODE_ECC_LOW};
  return esp_qrcode_generate(&config, url.c_str()) == ESP_OK;
}

void prepararCamera() {
  tft.fillScreen(RGB565_BLACK);
  linha("Verificacao facial", 27, 3);
  linha("Olhe para a camera do celular", 264, 2);
  mostrandoCamera = true;
}

void limparRegiaoCamera() {
  tft.fillRect((tft.width() - 2 * QUADRO_W) / 2, 67, 2 * QUADRO_W, 2 * QUADRO_H, RGB565_BLACK);
  linha("Aguardando imagem...", 150, 2);
  quadroVisivel = false;
}

void renderizarQuadro(const uint8_t *pixels) {
  for (int y = 0; y < QUADRO_H; ++y) {
    for (int x = 0; x < QUADRO_W; ++x) {
      const uint16_t cor = uint16_t(pixels[0]) | (uint16_t(pixels[1]) << 8);
      pixels += 2;
      duasLinhas[2 * x] = cor;
      duasLinhas[2 * x + 1] = cor;
      duasLinhas[2 * QUADRO_W + 2 * x] = cor;
      duasLinhas[2 * QUADRO_W + 2 * x + 1] = cor;
    }
    tft.draw16bitRGBBitmap((tft.width() - 2 * QUADRO_W) / 2, 67 + y * 2, duasLinhas, QUADRO_W * 2, 2);
  }
  quadroVisivel = true;
  ultimoQuadro = millis();
}

void moverServo(int pulsosUs) {
  if (servoPronto) ledcWrite(PIN_SERVO, (uint32_t(pulsosUs) * 16384UL) / 20000UL);
}

void configurarBuzzer() {
  if (BUZZER_PASSIVO && ledcAttach(PIN_BUZZER, 1200, 8)) {
    buzzerPronto = ledcOutputInvert(PIN_BUZZER, NIVEL_BUZZER_ATIVO == LOW);
    if (buzzerPronto) return;
    ledcDetach(PIN_BUZZER);
  }
  // Prepara o nível de repouso antes de habilitar a saída.
  gpio_set_level(static_cast<gpio_num_t>(PIN_BUZZER), !NIVEL_BUZZER_ATIVO);
  pinMode(PIN_BUZZER, OUTPUT);
  buzzerPronto = !BUZZER_PASSIVO;
}

void som(bool ligado) {
  if (BUZZER_PASSIVO) ledcWrite(PIN_BUZZER, ligado ? 40 : 0);
  else digitalWrite(PIN_BUZZER, ligado ? NIVEL_BUZZER_ATIVO : !NIVEL_BUZZER_ATIVO);
}

void bip() {
  if (!buzzerPronto) return;
  som(true);
  delay(BUZZER_BIP_MS);
  som(false);
}

bool solicitar(const char *rota, const String &corpo) {
  resposta.tamanho = 0;
  if (WiFi.status() != WL_CONNECTED) return false;
  if (!http.begin(tls, String(ORIGEM_SITE) + "/api/catraca/dispositivo/" + rota)) return false;
  http.addHeader("Content-Type", "text/plain");
  http.addHeader("Authorization", String("Bearer ") + CHAVE_DISPOSITIVO);
  const int status = http.POST(corpo);
  const int tamanho = http.getSize();
  int lido = -1;
  if (status == 200 && tamanho <= int(PACOTE_QUADRO)) lido = http.writeToStream(&resposta);
  if (lido < 0 || size_t(lido) != resposta.tamanho) tls.stop();
  http.end();
  if (lido < 0 || size_t(lido) != resposta.tamanho) {
    Serial.printf("Falha HTTPS em %s (%d, leitura %d)\n", rota, status, lido);
    return false;
  }
  resposta.dados[resposta.tamanho] = '\0';
  return true;
}

void resultado(const String &titulo, const String &detalhe = "Afaste-se para tentar novamente") {
  estado = Estado::Resultado;
  inicio = millis();
  tls.stop();
  mensagem(titulo, detalhe, RGB565_ORANGE);
}

void aprovar(const String &corpo) {
  const int separadorSala = corpo.indexOf('\n', 2);
  const int separadorModulo = corpo.indexOf('\n', separadorSala + 1);
  if (separadorSala < 0 || separadorModulo < 0) return;
  const String sala = corpo.substring(2, separadorSala);
  const String modulo = corpo.substring(separadorSala + 1, separadorModulo);
  const String andar = corpo.substring(separadorModulo + 1);
  if (!digitos(sala, 8) || modulo.length() > 16 || (!andar.isEmpty() && !digitos(andar, 2))) return;
  if (!servoPronto) return resultado("Servo indisponivel", "Verifique o GPIO e reinicie");
  estado = Estado::Resultado;
  tls.stop();
  tft.fillScreen(RGB565_BLACK);
  linha("Acesso liberado", 44, 4, RGB565_GREENYELLOW);
  linha(String("Sala ") + sala, 109, 5);
  if (!modulo.isEmpty()) linha(String("Modulo ") + modulo, 181, 3);
  if (!andar.isEmpty()) linha(andar == "0" ? String("Terreo") : andar + " andar", 225, 3);
  inicio = millis();
  moverServo(SERVO_ABERTO_US);
  servoAberto = true;
  bip();
}

void consultarSessao() {
  if (!solicitar("estado", idSessao + ":" + String(sequencia))) {
    intervaloConsulta = 900;
    return;
  }
  if (decorrido(millis(), inicio, SESSAO_MS)) return resultado("Tempo esgotado");
  const char codigo = char(resposta.dados[0]);
  if (codigo == 'F' && resposta.tamanho == PACOTE_QUADRO) {
    const auto *dados = resposta.dados;
    const uint32_t seq = uint32_t(dados[1]) | (uint32_t(dados[2]) << 8) |
                         (uint32_t(dados[3]) << 16) | (uint32_t(dados[4]) << 24);
    if (seq > sequencia) {
      if (!mostrandoCamera) prepararCamera();
      renderizarQuadro(dados + 5);
      sequencia = seq;
    }
    intervaloConsulta = 250;
  } else if (resposta.tamanho == 1 && codigo == 'P') {
    if (!mostrandoCamera) {
      prepararCamera();
      limparRegiaoCamera();
    }
    intervaloConsulta = 300;
  } else if (resposta.tamanho == 1 && codigo == 'W') {
    intervaloConsulta = 700;
  } else if (resposta.tamanho == 1 && codigo == 'N') {
    resultado("Acesso negado", "Confira a mensagem no celular");
    bip();
  } else if (resposta.tamanho == 1 && codigo == 'E') {
    resultado("QR Code expirado");
  } else if (resposta.tamanho >= 5 && resposta.tamanho <= 30 && codigo == 'A' && resposta.dados[1] == '\n') {
    aprovar(String(reinterpret_cast<const char *>(resposta.dados)));
  }
}

void lerSensor(uint32_t agora) {
  const bool lido = digitalRead(PIN_IR) == NIVEL_IR_DETECTADO;
  if (lido != anteriorIR) {
    anteriorIR = lido;
    mudouIR = agora;
  }
  if (lido != presenca && decorrido(agora, mudouIR, DEBOUNCE_IR_MS)) {
    presenca = lido;
    if (!presenca) desdeLivre = agora;
  }
}

void setup() {
  configurarBuzzer();
  Serial.begin(115200);
  pinMode(PIN_IR, INPUT_PULLUP);
  servoPronto = ledcAttach(PIN_SERVO, 50, 14);
  moverServo(SERVO_FECHADO_US);
  if (PIN_TFT_BL >= 0) {
    pinMode(PIN_TFT_BL, OUTPUT);
    luz(false);
  }
  if (!tft.begin(TFT_SPI_HZ)) {
    Serial.println("Falha ao iniciar TFT.");
    while (true) delay(1000);
  }
  tft.invertDisplay(TFT_INVERTER_CORES);
  tft.setTextWrap(false);
  apagarTela();

  const String origem = ORIGEM_SITE;
  configurado = CERTIFICADO_SERVIDOR[0] != '\0' && WIFI_SSID[0] != '\0' &&
               tokenHex(String(CHAVE_DISPOSITIVO), 64) && origem.startsWith("https://") &&
               origem.indexOf('/', 8) == -1 && origem.length() <= 104;
  if (!configurado) {
    acordarTela();
    mensagem("Configure a catraca", "Confira o guia sem Blaze");
    Serial.println("Gere ServidorLocal.h e defina o Wi-Fi em Segredos.h.");
    return;
  }
  tls.setCACert(CERTIFICADO_SERVIDOR);
  tls.setHandshakeTimeout(5);
  http.setConnectTimeout(3500);
  http.setTimeout(5000);
  http.setReuse(true);
  http.setAcceptEncoding("identity");
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_SENHA);
  configTime(0, 0, "time.google.com", "pool.ntp.org");
}

void loop() {
  if (!configurado) { delay(250); return; }
  const uint32_t agora = millis();
  lerSensor(agora);
  if (servoAberto && decorrido(agora, inicio, ABERTO_MS)) {
    moverServo(SERVO_FECHADO_US);
    servoAberto = false;
  }

  switch (estado) {
    case Estado::Repouso:
      if (presenca) {
        acordarTela();
        mensagem("Iniciando catraca", "Aguarde o QR Code");
        inicio = millis();
        ultimaConsulta = inicio - 1000;
        estado = Estado::Conectando;
      }
      break;
    case Estado::Conectando:
      if (decorrido(agora, inicio, INICIAR_MS)) resultado("Catraca indisponivel", "Confira o servidor local e o Wi-Fi");
      else if (WiFi.status() == WL_CONNECTED && time(nullptr) > 1767225600 &&
               decorrido(agora, ultimaConsulta, 1000)) {
        ultimaConsulta = agora;
        if (!solicitar("sessao", "")) break;
        idSessao = reinterpret_cast<const char *>(resposta.dados);
        if (!tokenHex(idSessao, 32) || !mostrarQr()) {
          resultado("Falha ao gerar QR Code", "Confira a URL do site");
          break;
        }
        sequencia = 0;
        mostrandoCamera = quadroVisivel = false;
        inicio = millis();
        ultimaConsulta = inicio;
        intervaloConsulta = 500;
        estado = Estado::Sessao;
      }
      break;
    case Estado::Sessao:
      if (decorrido(agora, inicio, SESSAO_MS)) resultado("Tempo esgotado");
      else {
        if (quadroVisivel && decorrido(agora, ultimoQuadro, 2200)) limparRegiaoCamera();
        if (decorrido(agora, ultimaConsulta, intervaloConsulta)) {
          ultimaConsulta = agora;
          consultarSessao();
        }
      }
      break;
    case Estado::Resultado:
      if (decorrido(agora, inicio, RESULTADO_MS)) {
        apagarTela();
        estado = Estado::Rearme;
      }
      break;
    case Estado::Rearme:
      if (!presenca && decorrido(agora, desdeLivre, SENSOR_REARME_MS)) estado = Estado::Repouso;
      break;
  }
  delay(10);
}
