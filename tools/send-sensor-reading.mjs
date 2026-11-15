#!/usr/bin/env node
// Sends rain-sensor readings to a running RainDetector server, for testing without hardware
// or for wiring up any other sensor (Raspberry Pi, Arduino over serial, a weather station…).
//
//   node tools/send-sensor-reading.mjs 42                 one reading, intensity 0-100
//   node tools/send-sensor-reading.mjs --wetness 300      one raw analog reading, 0-1023 (lower = wetter)
//   node tools/send-sensor-reading.mjs 60 --repeat 20     the same reading every 3 s, 20 times
//
// Options: --url http://host:3000 (default http://localhost:3000), --token <RAIN_SENSOR_TOKEN>.

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] !== undefined ? args[index + 1] : fallback;
};

const base = option("url", "http://localhost:3000").replace(/\/$/, "");
const token = option("token", process.env.RAIN_SENSOR_TOKEN ?? "");
const repeat = Math.max(1, Number(option("repeat", "1")) || 1);
const wetness = option("wetness", null);
const positional = args.find((arg, index) => !arg.startsWith("--") && !(index > 0 && args[index - 1].startsWith("--")));

let body;
if (wetness !== null) body = { wetness: Number(wetness) };
else if (positional !== undefined) body = { value: Number(positional) };
else {
  console.error("Usage: node tools/send-sensor-reading.mjs <0-100> | --wetness <0-1023> [--repeat N] [--url URL] [--token T]");
  process.exit(1);
}

for (let index = 0; index < repeat; index++) {
  try {
    const response = await fetch(`${base}/api/sensor`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { "X-Sensor-Token": token } : {}) },
      body: JSON.stringify(body),
    });
    const result = await response.json().catch(() => ({}));
    console.log(`${new Date().toLocaleTimeString()}  ${JSON.stringify(body)} -> ${response.status} ${result.ok ? "ok" : result.error ?? ""}`);
    if (!response.ok) process.exitCode = 1;
  } catch (error) {
    console.error(`Could not reach ${base}: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  }
  if (index + 1 < repeat) await new Promise((resolve) => setTimeout(resolve, 3000));
}
