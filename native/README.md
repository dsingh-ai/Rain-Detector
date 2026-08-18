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

`--mode REAL_SYNC --baseline 0` is the default. Use `--ticks 0` for a continuous process. The current React dashboard still uses its browser-safe demo fallback unless a WebSocket adapter is explicitly connected.
