#pragma once

// --- Wi-Fi & Backend Configuration ---
#define WIFI_SSID       "YOUR_WIFI_SSID"
#define WIFI_PASSWORD   "YOUR_WIFI_PASSWORD"

// Example: "http://192.168.1.50:3000/api/device/telemetry"
#define SERVER_TELEMETRY_URL "http://192.168.1.50:3000/api/device/telemetry"
#define DEVICE_API_KEY       "esp32-greenhouse-key-2026"
#define DEVICE_ID            "esp32-greenhouse-01"

// --- GPIO Pin Mapping ---
#define PIN_SOIL_MOISTURE 34   // ADC1 input (Capacitive Soil Moisture Sensor)
#define PIN_DHT22         4    // Digital pin for DHT22 data
#define PIN_RELAY_PUMP    26   // Relay Channel 1 -> Mini Water Pump
#define PIN_RELAY_FAN     27   // Relay Channel 2 -> DC Cooling/Ventilation Fan
#define PIN_STATUS_LED    2    // Built-in or external status LED
#define PIN_BUZZER        25   // Optional piezo buzzer for low-moisture alerts

// Most 2-channel relay modules are active-LOW (LOW turns relay ON)   
#define RELAY_ACTIVE_LOW  true

// --- Capacitive Soil Moisture Calibration (12-bit ADC: 0-4095) ---
// Measure raw analogRead() in dry air and in water, then update these values.
#define SOIL_DRY_RAW      3200
#define SOIL_WET_RAW      1350

// --- Timing & Local Failsafe Thresholds ---
#define TELEMETRY_INTERVAL_MS 3000
#define FAILSAFE_SOIL_LOW     35.0f
#define FAILSAFE_TEMP_HIGH    30.0f
#define FAILSAFE_HUMID_HIGH   85.0f
