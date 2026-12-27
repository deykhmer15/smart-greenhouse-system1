# Smart Plant & Greenhouse Monitoring System

A complete IoT monitoring and automation system for an indoor plant box or small greenhouse, featuring:
- **Node.js Backend & Auth Server** (`server/`): Zero-dependency HTTP server with `scrypt` password hashing, `HttpOnly` session cookies, device API key authentication, auto/manual threshold automation, and JSON persistence.
- **Responsive Web Dashboard** (`dashboard/`): Login/logout protection, live ESP32 Online/Offline status, real-time SVG gauges for soil moisture (%), temperature (°C), and air humidity (%), online controls for Water Pump, Cooling Fan, Auto/Manual mode, editable thresholds, telemetry trend chart, and a built-in virtual ESP32 simulator.
- **ESP32 Firmware** (`firmware/smart_greenhouse_esp32/`): Arduino/C++ sketch for ESP32 with Capacitive Soil Moisture Sensor, DHT22, 2-Channel Relay Module (pump & fan), status LED, and optional buzzer.

---

## Quick Start (Web Dashboard + Backend)

1. **Start the server** (requires Node.js 18+):
   ```powershell
   node server/server.js
   ```
2. **Open the dashboard**:
   Visit [http://localhost:3000](http://localhost:3000) in your browser.
3. **Sign in**:
   - Default username: `admin`
   - Default password: `greenhouse123`
   *(Override via `ADMIN_USER`, `ADMIN_PASS`, `PORT`, and `DEVICE_API_KEY` environment variables.)*
4. **Test without hardware**:
   Click **Start ESP32 Simulator** in the top bar to stream live simulated sensor readings and test Auto/Manual pump & fan controls.

---

## Hardware Wiring (ESP32)

| Component | ESP32 Pin | Notes |
| --- | --- | --- |
| Capacitive Soil Moisture Sensor (AOUT) | `GPIO 34` (ADC1) | 3.3V power |
| DHT22 Sensor (DATA) | `GPIO 4` | 3.3V power, 10kΩ pull-up recommended |
| 2-Channel Relay IN1 (Water Pump) | `GPIO 26` | Active-LOW by default (`RELAY_ACTIVE_LOW true`) |
| 2-Channel Relay IN2 (DC Fan) | `GPIO 27` | Active-LOW by default |
| Status LED | `GPIO 2` | Built-in LED on most ESP32 DevKits |
| Piezo Buzzer (Optional) | `GPIO 25` | Low-moisture alert |

### Flashing the ESP32
1. Open `firmware/smart_greenhouse_esp32/smart_greenhouse_esp32.ino` in Arduino IDE.
2. Copy `config.example.h` to `config.h` in the same folder and set your `WIFI_SSID`, `WIFI_PASSWORD`, and `SERVER_TELEMETRY_URL` (use your PC's LAN IP, e.g. `http://192.168.1.50:3000/api/device/telemetry`).
3. Install **DHT sensor library** (Adafruit) and **ArduinoJson** from Library Manager, then upload to your ESP32.

---

## Running Tests

```powershell
node --test server/test/server.test.js
```
