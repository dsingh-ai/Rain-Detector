# RainDetector

A real-time rain monitoring and advisory system. A C++17 engine turns rain readings into a level
(no rain, light, moderate, heavy), a trend and four household advisories (umbrella, windows, laundry,
driving). A React dashboard shows it live, with a one-hour chart, an event log, a weather globe, an
hourly forecast and spoken alerts.

Built as the Data Structure (E0054A / E0054B) mini project, School of Engineering, Ajeenkya D Y Patil
University, Pune. Team: Daksh Singh, Khushboo Nandanwar, Nahushraj Amol Tayde, Mayank Jeetendra Saini,
Aryan Pawan Saroj.
Guide: Prof. Dinesh Bhadane.

## Where readings come from

Each reading (every 3 seconds) comes from the first available source:

1. **Hardware rain sensor**: an ESP32 with a resistive rain module posts to `POST /api/sensor`
   (see [hardware/README.md](hardware/README.md)).
2. **Live weather**: the current rain rate for the selected place from [Open-Meteo](https://open-meteo.com).
3. **Storm test**: a synthetic storm, started from the dashboard, for demonstrating the advisories.

## Data structures (syllabus mapping)

| Structure | Where | Why |
|---|---|---|
| Bounded FIFO queue | Engine reading history (1200 readings = 1 hour), server history and event log | Readings arrive in time order; the oldest leaves first; memory stays fixed |
| FIFO queue (`std::deque`) | Engine command queue (sensor readings, baselines, mode changes) | Commands must be applied in the order they were sent |
| Array | Sorted rain-level table (linear search) and the 4-record advisory table | Small, fixed, visited in index order every tick |

## Run it

Needs Node.js 20+ and a C++17 compiler (g++/clang). The server compiles the engine on first start.

- **Windows, easiest:** double-click `Start RainDetector.bat`.
- **VS Code:** open this folder and press `Ctrl+Shift+B` (task "Start RainDetector").
- **Terminal:**

  ```bash
  pnpm install
  pnpm dev            # http://localhost:3000
  ```

  Production: `pnpm build` then `pnpm start`.

## Useful commands

| Command | What it does |
|---|---|
| `pnpm test:engine` | Builds and runs the 13 engine tests |
| `pnpm sensor:send 55 --repeat 20` | Sends test sensor readings to a running server |
| `pnpm check` | TypeScript type-check |
| `pnpm native:demo` | Runs the engine alone for 10 readings in storm-test mode |

## Server endpoints

| Endpoint | Purpose |
|---|---|
| `POST /api/sensor` | One sensor reading: `{"value": 0-100}` or `{"wetness": 0-1023}` (optional `X-Sensor-Token` when `RAIN_SENSOR_TOKEN` is set) |
| `POST /api/engine/command` | Mode change or live-weather baseline |
| `GET /api/engine/stream` | Server-Sent Events: status, one hour of history, then every reading |
| `GET /api/health` | Engine state, mode, sensor connection, time of the last reading |
| `POST /api/tts` | `{"text": "..."}` → MP3 of the alert in the Fish Audio voice (cached; 20 requests/min limit) |
| `GET /api/tts/status` | Whether the Fish Audio voice is configured |

## Project layout

```text
client/     React dashboard (Home page, D3 globe, voice alerts, weather helpers)
native/     C++17 rain engine (rain_engine.cpp) and CMake file
server/     Express server and the engine bridge (rainEngine.ts)
hardware/   ESP32 rain-sensor sketch and wiring guide
tools/      send-sensor-reading.mjs test sender
tests/      Engine test driver (test_engine.cpp)
```

## Configuration (`.env`)

Copy `.env.example` to `.env`. The file is git-ignored; never commit real keys.

| Variable | Purpose |
|---|---|
| `FISH_AUDIO_API_KEY` | Fish Audio key for the spoken alerts. Used only by the server (`POST /api/tts`), never sent to the browser. Without it, the browser's built-in voice is used |
| `FISH_AUDIO_VOICE_ID` | Fish Audio voice model to speak with |
| `FISH_AUDIO_MODEL` | Optional model header; defaults to `s2.1-pro-free` |
| `RAIN_SENSOR_TOKEN` | Optional shared secret the sensor must send as `X-Sensor-Token` |
| `VITE_GOOGLE_MAPS_API_KEY` | Optional, for street-level place names (otherwise public geocoding) |
