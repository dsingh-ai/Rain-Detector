# Connecting a real rain sensor

RainDetector takes readings from a physical rain sensor whenever one is sending them. While readings
arrive, they drive the C++ engine directly (the dashboard shows **"C++ engine live · sensor"**). If the
sensor stops for 30 seconds, the engine goes back to following live weather.

## Option A: ESP32 + rain-sensor module (wireless)

| Part | Notes |
|---|---|
| ESP32 dev board | Any "ESP32 Dev Module" board |
| Rain-sensor module | FC-37 / YL-83 plate with LM393 board (use the **AO** analog pin) |
| 3 jumper wires | VCC → 3V3, GND → GND, AO → GPIO34 |

1. Open `esp32_rain_sensor/esp32_rain_sensor.ino` in the Arduino IDE (install the ESP32 board package).
2. Set your Wi-Fi name, password and `SERVER_URL`. Use the **Network** address that `pnpm dev` prints,
   for example `http://192.168.1.8:3000/api/sensor`. The laptop and ESP32 must be on the same Wi-Fi.
3. Upload, open the Serial Monitor at 115200 baud and check for `HTTP 200` every 3 seconds.
4. If Windows asks whether Node.js may accept connections on private networks, allow it.

## Option B: any other device

Send an HTTP request every few seconds:

```
POST /api/sensor
Content-Type: application/json

{ "value": 0-100 }        intensity, already scaled
{ "wetness": 0-1023 }     raw analog value from a resistive module (lower = wetter)
```

Test from the laptop without hardware:

```
node tools/send-sensor-reading.mjs 55 --repeat 20
```

## Security

On a shared network, set `RAIN_SENSOR_TOKEN` before starting the server and put the same value in the
sketch's `SENSOR_TOKEN`. Requests without the matching `X-Sensor-Token` header are then rejected.

## Status

`GET /api/health` reports whether the engine is running and whether a sensor is connected.

> The ESP32 sketch uses only the standard ESP32 Arduino core libraries, but it has not yet been compiled
> or tested on a physical board in this project. The `/api/sensor` endpoint and the engine's sensor mode are tested
> with `tools/send-sensor-reading.mjs`.
