import express from "express";
import { createServer } from "http";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";
import { createRainEngineBridge } from "./rainEngine";
import { createVoiceProxy } from "./voice";

// `pnpm start` runs the built server; default to production without a shell-specific env prefix (works on Windows too).
process.env.NODE_ENV ??= "production";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Server-only secrets (for example FISH_AUDIO_API_KEY) come from the project's .env file.
const envFile = path.resolve(__dirname, "..", ".env");
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

async function startServer() {
  const app = express();
  const server = createServer(app);

  // Spoken alerts: the Fish Audio key stays here and is never sent to the browser.
  const voice = createVoiceProxy({
    apiKey: process.env.FISH_AUDIO_API_KEY,
    voiceId: process.env.FISH_AUDIO_VOICE_ID,
    model: process.env.FISH_AUDIO_MODEL,
  });
  app.use(voice.middleware);

  // The C++ engine (native/rain_engine.cpp) supplies the live readings.
  // server/ and dist/ both sit one level below the project root.
  const rainEngine = createRainEngineBridge(path.resolve(__dirname, ".."));
  app.use(rainEngine.middleware);

  // Serve static files from dist/public in production
  const staticPath =
    process.env.NODE_ENV === "production"
      ? path.resolve(__dirname, "public")
      : path.resolve(__dirname, "..", "dist", "public");

  app.use(express.static(staticPath));

  // Handle client-side routing - serve index.html for all routes
  app.get("*", (_req, res) => {
    res.sendFile(path.join(staticPath, "index.html"));
  });

  const port = process.env.PORT || 3000;

  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
  });
}

startServer().catch(console.error);
