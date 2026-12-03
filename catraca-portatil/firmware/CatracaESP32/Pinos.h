#pragma once

// ESP32 DevKit V1 com TFT KMRTM35018-SPI (ILI9488).
constexpr int PIN_TFT_SCK = 22;
constexpr int PIN_TFT_MOSI = 23;
constexpr int PIN_TFT_CS = 5;
constexpr int PIN_TFT_DC = 4;
constexpr int PIN_TFT_RST = 2;
constexpr int PIN_TFT_BL = 17;  // TX2. Controle da iluminação em 3,3 V.
constexpr int NIVEL_BACKLIGHT_LIGADO = HIGH;
constexpr int PIN_IR = 18;
constexpr int NIVEL_IR_DETECTADO = LOW;
constexpr int PIN_SERVO = 21;
constexpr int PIN_BUZZER = 19;
constexpr bool BUZZER_PASSIVO = false;
constexpr int NIVEL_BUZZER_ATIVO = LOW;
constexpr uint32_t BUZZER_BIP_MS = 65;

constexpr int TFT_ROTACAO = 1;  // 1 ou 3 para paisagem.
constexpr bool TFT_INVERTER_CORES = false;
constexpr int TFT_SPI_HZ = 20000000;
constexpr int SERVO_FECHADO_US = 1100;
constexpr int SERVO_ABERTO_US = 1850;
constexpr uint32_t ABERTO_MS = 3000;
