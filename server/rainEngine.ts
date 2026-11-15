// Bridge between the C++ rain engine (native/rain_engine.cpp) and the dashboard.
//
// The engine owns the rain data structures: reading history, smoothing,
// level classification, trend and advisory states. This module only starts
// that process, relays each JSON line it prints to browsers over
// Server-Sent Events, and forwards dashboard commands to the engine's stdin.
//
//   GET  /api/engine/stream   event stream: ENGINE_STATUS, HISTORY, SENSOR_UPDATE
//   POST /api/engine/command  { type: "SET_MODE", mode } | { type: "SET_BASELINE", baseline }

import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import readline from "node:readline";

type EngineState = "starting" | "compiling" | "running" | "unavailable";
type SyncMode = "REAL_SYNC" | "SIMULATION";
type ReadingSource = SyncMode | "SENSOR";
type EngineEvent = { id: string; timestamp: string; deviceId: string; deviceName: string; message: string; type: string };
type SensorUpdate = {
  type: "SENSOR_UPDATE";
  reading: { timestamp: string; smoothed: number; level: { key: string }; syncMode: ReadingSource; realBaseline: number };
  newEvents?: EngineEvent[];
  stats?: { syncMode?: SyncMode };
};
// Compact copy of each reading so a full hour can be replayed to a newly opened dashboard.
type HistoryPoint = { timestamp: string; smoothed: number; level: string; source: ReadingSource };

export type RainEngineBridge = {
  middleware: (req: IncomingMessage, res: ServerResponse, next: () => void) => void;
  stop: () => void;
};

const HISTORY_LIMIT = 1200; // one hour at the default 3-second tick
const EVENT_LIMIT = 50;
const RESTART_DELAY_MS = 2000;
const SENSOR_STALE_MS = 30_000;

export function createRainEngineBridge(projectRoot: string): RainEngineBridge {
  const sourcePath = path.join(projectRoot, "native", "rain_engine.cpp");
  const binaryPath =
    process.env.RAIN_ENGINE_PATH ??
    path.join(projectRoot, "native", process.platform === "win32" ? "rain_engine.exe" : "rain_engine");
  const intervalMs = Number(process.env.RAIN_ENGINE_INTERVAL_MS) || 3000;

  const clients = new Set<ServerResponse>();
  const history: HistoryPoint[] = [];
  const events: EngineEvent[] = [];
  let latest: SensorUpdate | null = null;
  let state: EngineState = "starting";
  let detail = "";
  let mode: SyncMode = "REAL_SYNC";
  let baseline = 0;
  let lastSensorAt = 0;
  let child: ChildProcess | null = null;
  let stopped = false;
  let restartTimer: NodeJS.Timeout | undefined;
  const sensorToken = process.env.RAIN_SENSOR_TOKEN;

  const sensorConnected = () => Date.now() - lastSensorAt < SENSOR_STALE_MS;
  const statusMessage = () => ({ type: "ENGINE_STATUS", state, detail, mode, baseline, sensorConnected: sensorConnected(), language: "C++17" });
  const send = (res: ServerResponse, payload: unknown) => res.write(`data: ${JSON.stringify(payload)}\n\n`);
  const broadcast = (payload: unknown) => clients.forEach((client) => send(client, payload));
  const setState = (next: EngineState, info = "") => {
    state = next;
    detail = info;
    broadcast(statusMessage());
  };

  function needsBuild() {
    if (process.env.RAIN_ENGINE_PATH) return false;
    if (!fs.existsSync(binaryPath)) return true;
    if (!fs.existsSync(sourcePath)) return false;
    return fs.statSync(sourcePath).mtimeMs > fs.statSync(binaryPath).mtimeMs;
  }

  const exeSuffix = process.platform === "win32" ? ".exe" : "";

  // Leftovers from earlier swaps; ones still running are locked and simply skipped.
  function removeOldBinaries() {
    const dir = path.dirname(binaryPath);
    try {
      for (const name of fs.readdirSync(dir)) {
        if (/^rain_engine\.(old|build)-\d+/.test(name)) {
          try {
            fs.unlinkSync(path.join(dir, name));
          } catch {
            // Still in use by another running copy of the dashboard.
          }
        }
      }
    } catch {
      // Directory listing failed; nothing to clean.
    }
  }

  // Put the freshly built engine in place. On Windows a running .exe cannot be overwritten but can be
  // renamed, so a copy of the dashboard that is already running never blocks this one from rebuilding.
  function installBinary(builtPath: string) {
    try {
      fs.renameSync(builtPath, binaryPath);
      return;
    } catch {
      // The current binary is locked by a running engine; move it aside first.
    }
    if (fs.existsSync(binaryPath)) fs.renameSync(binaryPath, binaryPath.replace(/(\.exe)?$/, `.old-${Date.now()}$1`));
    fs.renameSync(builtPath, binaryPath);
  }

  function compile(): Promise<void> {
    const compilers = [process.env.CXX, "c++", "g++", "clang++"].filter((name): name is string => Boolean(name));
    const builtPath = binaryPath.replace(/(\.exe)?$/, `.build-${process.pid}${exeSuffix}`);
    const args = ["-std=c++17", "-O2", "-pthread", sourcePath, "-o", builtPath];
    const failures: string[] = [];
    return new Promise((resolve, reject) => {
      const attempt = (index: number) => {
        if (index >= compilers.length) {
          reject(new Error(failures.join("\n") || "No C++17 compiler found (tried c++, g++, clang++)"));
          return;
        }
        let settled = false;
        let stderr = "";
        const proc = spawn(compilers[index], args, { stdio: ["ignore", "ignore", "pipe"] });
        proc.stderr?.on("data", (chunk) => (stderr += chunk));
        proc.on("error", (error) => {
          if (settled) return;
          settled = true;
          failures.push(`${compilers[index]}: ${error.message}`);
          attempt(index + 1);
        });
        proc.on("close", (code) => {
          if (settled) return;
          settled = true;
          if (code !== 0) {
            failures.push(`${compilers[index]}: ${stderr.trim() || `exited with code ${code}`}`);
            attempt(index + 1);
            return;
          }
          try {
            installBinary(builtPath);
            resolve();
          } catch (error) {
            reject(error instanceof Error ? error : new Error(String(error)));
          }
        });
      };
      attempt(0);
    });
  }

  function handleLine(line: string) {
    let message: { type?: string };
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (message.type === "NATIVE_ENGINE_READY") {
      setState("running");
      return;
    }
    if (message.type === "SENSOR_UPDATE") {
      const update = message as SensorUpdate;
      // The reading's source can be SENSOR; the engine's selected mode is reported in stats.
      mode = update.stats?.syncMode ?? (update.reading.syncMode === "SENSOR" ? mode : update.reading.syncMode);
      baseline = update.reading.realBaseline;
      latest = update;
      history.push({ timestamp: update.reading.timestamp, smoothed: update.reading.smoothed, level: update.reading.level.key, source: update.reading.syncMode });
      if (history.length > HISTORY_LIMIT) history.shift();
      for (const event of update.newEvents ?? []) {
        events.push(event);
        if (events.length > EVENT_LIMIT) events.shift();
      }
      broadcast(update);
    }
  }

  async function start() {
    if (stopped) return;
    try {
      if (needsBuild()) {
        setState("compiling", "Building native/rain_engine.cpp");
        console.log("[rain-engine] compiling native/rain_engine.cpp …");
        removeOldBinaries();
        await compile();
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (!fs.existsSync(binaryPath)) {
        console.warn(`[rain-engine] build failed, dashboard will use its demo stream:\n${reason}`);
        setState("unavailable", "The C++ engine could not be built on this machine");
        return;
      }
      // Real readings from the previous build beat demo data.
      console.warn(`[rain-engine] build failed, running the previous build instead:\n${reason}`);
    }
    if (stopped) return;

    const args = ["--mode", mode, "--baseline", String(baseline), "--ticks", "0", "--interval-ms", String(intervalMs), "--listen"];
    const proc = spawn(binaryPath, args, { stdio: ["pipe", "pipe", "pipe"] });
    let failedToStart = false;
    child = proc;

    readline.createInterface({ input: proc.stdout! }).on("line", handleLine);
    proc.stderr?.on("data", (chunk) => console.warn("[rain-engine]", String(chunk).trim()));
    proc.stdin?.on("error", () => {
      // The engine exited while a command was being written; the exit handler restarts it.
    });
    proc.on("error", (error) => {
      failedToStart = true;
      console.warn(`[rain-engine] could not start ${binaryPath}: ${error.message}`);
      setState("unavailable", "The C++ engine could not be started");
    });
    proc.on("exit", (code, signal) => {
      if (child === proc) child = null;
      if (stopped || failedToStart) return;
      console.warn(`[rain-engine] exited (${code ?? signal}); restarting`);
      setState("starting", "Restarting the C++ engine");
      restartTimer = setTimeout(() => void start(), RESTART_DELAY_MS);
    });
    console.log(`[rain-engine] running ${path.relative(projectRoot, binaryPath)} (pid ${proc.pid})`);
  }

  function applyCommand(command: unknown): string | null {
    const body = command as { type?: unknown; mode?: unknown; baseline?: unknown };
    if (body?.type === "SET_MODE" && (body.mode === "REAL_SYNC" || body.mode === "SIMULATION")) {
      mode = body.mode;
      child?.stdin?.write(`MODE ${mode}\n`);
      return null;
    }
    if (body?.type === "SET_BASELINE" && typeof body.baseline === "number" && Number.isFinite(body.baseline)) {
      baseline = Math.min(100, Math.max(0, body.baseline));
      child?.stdin?.write(`BASELINE ${baseline.toFixed(1)}\n`);
      return null;
    }
    return "Expected { type: 'SET_MODE', mode } or { type: 'SET_BASELINE', baseline }";
  }

  // A reading from a hardware rain sensor. Accepts either `value` (0–100 intensity) or
  // `wetness` (0–1023 raw analog value from a resistive rain module, where lower means wetter).
  function applySensorReading(body: unknown): string | null {
    const reading = body as { value?: unknown; wetness?: unknown };
    let value: number | null = null;
    if (typeof reading?.value === "number" && Number.isFinite(reading.value)) value = reading.value;
    else if (typeof reading?.wetness === "number" && Number.isFinite(reading.wetness)) value = ((1023 - reading.wetness) / 1023) * 100;
    if (value === null) return "Expected { value: 0-100 } or { wetness: 0-1023 }";
    if (!child?.stdin) return "The C++ engine is not running";
    value = Math.min(100, Math.max(0, value));
    child.stdin.write(`READING ${value.toFixed(1)}\n`);
    lastSensorAt = Date.now();
    return null;
  }

  function readJsonBody(req: IncomingMessage): Promise<unknown> {
    return new Promise((resolve, reject) => {
      let raw = "";
      req.on("data", (chunk) => {
        raw += chunk;
        if (raw.length > 4096) {
          reject(new Error("Body too large"));
          req.destroy();
        }
      });
      req.on("end", () => {
        try {
          resolve(JSON.parse(raw || "null"));
        } catch (error) {
          reject(error);
        }
      });
      req.on("error", reject);
    });
  }

  const middleware: RainEngineBridge["middleware"] = (req, res, next) => {
    const url = (req.url ?? "").split("?")[0];

    if (url === "/api/engine/stream" && req.method === "GET") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      res.write("retry: 3000\n\n");
      send(res, statusMessage());
      send(res, { type: "HISTORY", readings: history, events, latest });
      clients.add(res);
      const heartbeat = setInterval(() => res.write(": ping\n\n"), 20000);
      req.on("close", () => {
        clearInterval(heartbeat);
        clients.delete(res);
      });
      return;
    }

    if (url === "/api/sensor" && req.method === "POST") {
      if (sensorToken && req.headers["x-sensor-token"] !== sensorToken) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "Missing or wrong X-Sensor-Token header" }));
        return;
      }
      readJsonBody(req)
        .then((body) => {
          const error = applySensorReading(body);
          res.writeHead(error ? (error.includes("not running") ? 503 : 400) : 200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(error ? { ok: false, error } : { ok: true }));
        })
        .catch(() => {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: "Invalid JSON body" }));
        });
      return;
    }

    if (url === "/api/health" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: state === "running", engine: state, mode, sensorConnected: sensorConnected(), readings: history.length, lastReadingAt: latest?.reading.timestamp ?? null }));
      return;
    }

    if (url === "/api/engine/command" && req.method === "POST") {
      readJsonBody(req)
        .then((command) => {
          const error = applyCommand(command);
          res.writeHead(error ? 400 : 200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(error ? { ok: false, error } : { ok: true, state, mode, baseline }));
        })
        .catch(() => {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: "Invalid JSON body" }));
        });
      return;
    }

    next();
  };

  const stop = () => {
    stopped = true;
    if (restartTimer) clearTimeout(restartTimer);
    child?.kill();
    child = null;
    clients.forEach((client) => client.end());
    clients.clear();
  };

  process.once("exit", stop);
  void start();
  return { middleware, stop };
}
