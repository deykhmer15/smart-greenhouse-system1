#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <DHT.h>
#include "config.h"

#define DHTTYPE DHT22

DHT dht(PIN_DHT22, DHTTYPE);

unsigned long lastTelemetryMs = 0;
String currentMode = "auto";
bool pumpState = false;
bool fanState = false;

float threshSoilLow = FAILSAFE_SOIL_LOW;
float threshTempHigh = FAILSAFE_TEMP_HIGH;
float threshHumidHigh = FAILSAFE_HUMID_HIGH;

void setRelay(int pin, bool on) {
  if (RELAY_ACTIVE_LOW) {
    digitalWrite(pin, on ? LOW : HIGH);
  } else {
    digitalWrite(pin, on ? HIGH : LOW);
  }
}

float readSoilMoisturePercent() {
  // Average 8 ADC samples to reduce noise
  long sum = 0;
  for (int i = 0; i < 8; i++) {
    sum += analogRead(PIN_SOIL_MOISTURE);
    delay(10);
  }
  float raw = sum / 8.0f;
  float pct = (SOIL_DRY_RAW - raw) * 100.0f / (SOIL_DRY_RAW - SOIL_WET_RAW);
  if (pct < 0.0f) pct = 0.0f;
  if (pct > 100.0f) pct = 100.0f;
  return roundf(pct * 10.0f) / 10.0f;
}

void applyActuators() {
  setRelay(PIN_RELAY_PUMP, pumpState);
  setRelay(PIN_RELAY_FAN, fanState);
}

void applyLocalAutoRules(float soilMoisture, float temp, float humid) {
  if (currentMode != "auto") return;
  pumpState = (soilMoisture < threshSoilLow);
  fanState = (!isnan(temp) && temp > threshTempHigh) || (!isnan(humid) && humid > threshHumidHigh);
  applyActuators();
}

void updateAlerts(float soilMoisture, bool wifiConnected) {
  // Status LED: solid ON when Wi-Fi connected, blinking when disconnected
  digitalWrite(PIN_STATUS_LED, wifiConnected ? HIGH : (millis() / 500) % 2);

  // Short buzzer chirp if soil moisture is critically low
  if (soilMoisture < threshSoilLow && !pumpState) {
    tone(PIN_BUZZER, 2000, 120);
  }
}

void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  Serial.print("Connecting to Wi-Fi");
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < 10000) {
    delay(250);
    Serial.print(".");
  }
  Serial.println();
  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("Connected! IP: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("Wi-Fi connection timeout; running local failsafe.");
  }
}

void sendTelemetryAndSync(float soilMoisture, float temp, float humid) {
  if (WiFi.status() != WL_CONNECTED) {
    applyLocalAutoRules(soilMoisture, temp, humid);
    return;
  }

  HTTPClient http;
  http.begin(SERVER_TELEMETRY_URL);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Key", DEVICE_API_KEY);

  StaticJsonDocument<256> payload;
  payload["deviceId"] = DEVICE_ID;
  payload["soilMoisture"] = soilMoisture;
  if (!isnan(temp)) payload["temperature"] = roundf(temp * 10.0f) / 10.0f;
  if (!isnan(humid)) payload["humidity"] = roundf(humid * 10.0f) / 10.0f;

  String body;
  serializeJson(payload, body);

  int httpCode = http.POST(body);
  if (httpCode == 200) {
    String resp = http.getString();
    StaticJsonDocument<384> doc;
    DeserializationError err = deserializeJson(doc, resp);
    if (!err) {
      if (doc["mode"].is<const char*>()) currentMode = doc["mode"].as<String>();
      if (doc["pump"].is<bool>()) pumpState = doc["pump"].as<bool>();
      if (doc["fan"].is<bool>()) fanState = doc["fan"].as<bool>();

      if (doc["thresholds"].is<JsonObject>()) {
        JsonObject th = doc["thresholds"];
        if (th["soilMoistureLow"].is<float>()) threshSoilLow = th["soilMoistureLow"].as<float>();
        if (th["tempHigh"].is<float>()) threshTempHigh = th["tempHigh"].as<float>();
        if (th["humidityHigh"].is<float>()) threshHumidHigh = th["humidityHigh"].as<float>();
      }
      applyActuators();
    }
  } else {
    Serial.printf("Telemetry HTTP error: %d\n", httpCode);
    applyLocalAutoRules(soilMoisture, temp, humid);
  }
  http.end();
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_RELAY_PUMP, OUTPUT);
  pinMode(PIN_RELAY_FAN, OUTPUT);
  pinMode(PIN_STATUS_LED, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);

  // Ensure relays start OFF
  setRelay(PIN_RELAY_PUMP, false);
  setRelay(PIN_RELAY_FAN, false);

  analogReadResolution(12);
  dht.begin();
  connectWiFi();
}

void loop() {
  unsigned long now = millis();
  if (now - lastTelemetryMs >= TELEMETRY_INTERVAL_MS) {
    lastTelemetryMs = now;

    if (WiFi.status() != WL_CONNECTED) {
      connectWiFi();
    }

    float soilMoisture = readSoilMoisturePercent();
    float temp = dht.readTemperature();
    float humid = dht.readHumidity();

    Serial.printf("Soil: %.1f%% | Temp: %.1f C | Humidity: %.1f%%\n",
                  soilMoisture,
                  isnan(temp) ? -1.0f : temp,
                  isnan(humid) ? -1.0f : humid);

    sendTelemetryAndSync(soilMoisture, temp, humid);
    updateAlerts(soilMoisture, WiFi.status() == WL_CONNECTED);
  }
}