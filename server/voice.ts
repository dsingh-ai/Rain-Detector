// Spoken alerts through Fish Audio text-to-speech.
//
// The API key stays on the server: the browser posts the alert text to /api/tts and gets
// MP3 audio back. Without a key the endpoint answers 503 and the dashboard uses the
// browser's built-in voice instead.
//
//   GET  /api/tts/status   { enabled }
//   POST /api/tts          { text } -> audio/mpeg

import type { IncomingMessage, ServerResponse } from "node:http";

export type VoiceConfig = { apiKey?: string; voiceId?: string; model?: string };

const FISH_TTS_URL = "https://api.fish.audio/v1/tts";
// The free developer model; paid models can be chosen with FISH_AUDIO_MODEL.
const DEFAULT_MODEL = "s2.1-pro-free";
const MAX_TEXT_LENGTH = 300;
const CACHE_LIMIT = 40; // alerts repeat, so cached audio saves API credit
const RATE_LIMIT_PER_MINUTE = 20;

export function createVoiceProxy(config: VoiceConfig) {
  const apiKey = config.apiKey?.trim();
  const voiceId = config.voiceId?.trim();
  const model = config.model?.trim() || DEFAULT_MODEL;
  const enabled = Boolean(apiKey);
  const cache = new Map<string, Buffer>(); // insertion order = least recently used first
  let recentRequests: number[] = [];

  const json = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };

  const readText = (req: IncomingMessage) =>
    new Promise<string>((resolve, reject) => {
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
          const body = JSON.parse(raw || "{}") as { text?: unknown };
          resolve(typeof body.text === "string" ? body.text.trim() : "");
        } catch (error) {
          reject(error);
        }
      });
      req.on("error", reject);
    });

  async function synthesize(text: string): Promise<Buffer> {
    const cached = cache.get(text);
    if (cached) {
      cache.delete(text);
      cache.set(text, cached);
      return cached;
    }
    const now = Date.now();
    recentRequests = recentRequests.filter((time) => now - time < 60_000);
    if (recentRequests.length >= RATE_LIMIT_PER_MINUTE) throw Object.assign(new Error("Too many voice requests; try again shortly"), { status: 429 });
    recentRequests.push(now);

    const response = await fetch(FISH_TTS_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", model },
      body: JSON.stringify({ text, reference_id: voiceId || null, format: "mp3", latency: "balanced" }),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw Object.assign(new Error(`Fish Audio returned ${response.status}: ${detail.slice(0, 160)}`), { status: 502 });
    }
    const audio = Buffer.from(await response.arrayBuffer());
    cache.set(text, audio);
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
    return audio;
  }

  const middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const url = (req.url ?? "").split("?")[0];
    if (url === "/api/tts/status" && req.method === "GET") {
      json(res, 200, { enabled, provider: enabled ? "fish-audio" : "browser" });
      return;
    }
    if (url !== "/api/tts" || req.method !== "POST") {
      next();
      return;
    }
    if (!enabled) {
      json(res, 503, { ok: false, error: "Fish Audio is not configured (set FISH_AUDIO_API_KEY)" });
      return;
    }
    readText(req)
      .then(async (text) => {
        if (!text) return json(res, 400, { ok: false, error: "Expected { text }" });
        if (text.length > MAX_TEXT_LENGTH) return json(res, 400, { ok: false, error: `Text longer than ${MAX_TEXT_LENGTH} characters` });
        const audio = await synthesize(text);
        res.writeHead(200, { "Content-Type": "audio/mpeg", "Content-Length": audio.length, "Cache-Control": "no-store" });
        res.end(audio);
      })
      .catch((error: Error & { status?: number }) => {
        console.warn("[voice]", error.message);
        json(res, error.status ?? 400, { ok: false, error: error.message });
      });
  };

  if (enabled) console.log(`[voice] Fish Audio voice alerts enabled (model ${model})`);
  return { middleware, enabled };
}
