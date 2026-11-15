# RainDetector Native C++ Engine

The web dashboard remains a React/TypeScript browser application because browser APIs such as geolocation, speech synthesis, Google Maps JavaScript, D3 canvas rendering, and responsive DOM layout must run in the browser. The primary sensor and advisory logic can now run in C++ through this native engine.

The executable emits newline-delimited JSON. Its `SENSOR_UPDATE` payload preserves the original Node.js backend’s main contract: a reading, trend, new advisory events, device states, and summary statistics. This makes it suitable for a future C++ WebSocket adapter without requiring a dashboard rewrite.

## Build

```bash
c++ -std=c++17 -O2 native/rain_engine.cpp -o native/rain_engine
```

Or with CMake:

```bash
cmake -S native -B native/build
cmake --build native/build
```

## Run a short simulation

```bash
./native/rain_engine --mode SIMULATION --ticks 10 --interval-ms 300
```

`--mode REAL_SYNC --baseline 0` is the default. Use `--ticks 0` for a continuous process.

## How the dashboard uses it

`pnpm dev` and `pnpm start` both start this engine automatically through `server/rainEngine.ts` (compiling it first with `c++`/`g++`/`clang++` if `native/rain_engine(.exe)` is missing or older than the source). The engine runs with `--listen`, which accepts commands on stdin:

| Command | Effect |
|---|---|
| `MODE SIMULATION` | Switch to storm simulation (a storm starts immediately) |
| `MODE REAL_SYNC` | Follow the live-weather baseline again |
| `BASELINE <0-100>` | Intensity to follow in `REAL_SYNC`; the dashboard sends it from the selected place's live precipitation |
| `READING <0-100>` | One reading from a hardware rain sensor; sensor readings drive the engine while they keep arriving (see `hardware/README.md`) |

The server relays every `SENSOR_UPDATE` line to the browser over Server-Sent Events (`GET /api/engine/stream`) and forwards the dashboard's mode/baseline changes (`POST /api/engine/command`). The chart, gauge, rain level and automation states all come from this engine; the top bar shows **C++ engine live** when connected. If no compiler is available, the dashboard follows the live-weather value in the browser and shows "Engine offline".
