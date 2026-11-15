// RainDetector — ESP32 rain sensor node.
//
// Reads a resistive rain-sensor module (FC-37 / YL-83 board with an LM393 comparator; use its AO pin)
// and sends one reading every 3 seconds to the RainDetector server:
//   POST http://<server>:3000/api/sensor   {"wetness": 0-1023}
// Dry plate ≈ 1023, fully wet ≈ 0. The server converts this to the 0–100 intensity the C++ engine uses.
//
// Wiring: sensor VCC -> 3V3, GND -> GND, AO -> GPIO34 (an input-only ADC pin).
// Board: "ESP32 Dev Module" in the Arduino IDE (ESP32 core 2.x or 3.x).

#include <WiFi.h>
#include <HTTPClient.h>

// ---- Change these three lines ----
const char* WIFI_SSID = "your-wifi-name";
const char* WIFI_PASSWORD = "your-wifi-password";
// The laptop running `pnpm dev` / `pnpm start`; its address is printed as "Network:" in the terminal.
const char* SERVER_URL = "http://192.168.1.8:3000/api/sensor";
// Optional: must match RAIN_SENSOR_TOKEN on the server if you set one. Leave empty otherwise.
const char* SENSOR_TOKEN = "";

const int SENSOR_PIN = 34;
const unsigned long SEND_INTERVAL_MS = 3000;
const int SAMPLES = 16;  // averaged per reading to steady the analog value

int readWetness() {
  long total = 0;
  for (int i = 0; i < SAMPLES; i++) {
    total += analogRead(SENSOR_PIN);  // ESP32 ADC: 0-4095
    delay(5);
  }
  return (int)((total / SAMPLES) / 4);  // scale to 0-1023 like a classic Arduino reading
}

void connectWifi() {
  if (WiFi.status() == WL_CONNECTED) return;
  Serial.printf("Connecting to %s", WIFI_SSID);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  for (int tries = 0; tries < 40 && WiFi.status() != WL_CONNECTED; tries++) {
    delay(250);
    Serial.print(".");
  }
  Serial.println(WiFi.status() == WL_CONNECTED ? " connected" : " failed, will retry");
}

void setup() {
  Serial.begin(115200);
  analogReadResolution(12);
  WiFi.mode(WIFI_STA);
  connectWifi();
}

void loop() {
  static unsigned long lastSend = 0;
  if (millis() - lastSend < SEND_INTERVAL_MS) return;
  lastSend = millis();

  connectWifi();
  if (WiFi.status() != WL_CONNECTED) return;

  const int wetness = readWetness();
  HTTPClient http;
  http.begin(SERVER_URL);
  http.addHeader("Content-Type", "application/json");
  if (strlen(SENSOR_TOKEN) > 0) http.addHeader("X-Sensor-Token", SENSOR_TOKEN);
  const int status = http.POST(String("{\"wetness\":") + wetness + "}");
  Serial.printf("wetness=%d -> HTTP %d\n", wetness, status);
  http.end();
}
