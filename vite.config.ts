import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { createRainEngineBridge } from "./server/rainEngine";
import { createVoiceProxy } from "./server/voice";

// Runs the C++ rain engine and the voice proxy alongside `pnpm dev`, the same way server/index.ts does in production.
function rainEnginePlugin(): Plugin {
  return {
    name: "raindetector-cpp-engine",
    configureServer(server) {
      // FISH_AUDIO_* stay server-side: they have no VITE_ prefix, so they never reach the browser bundle.
      const env = loadEnv(server.config.mode, import.meta.dirname, "FISH_AUDIO_");
      const voice = createVoiceProxy({ apiKey: env.FISH_AUDIO_API_KEY, voiceId: env.FISH_AUDIO_VOICE_ID, model: env.FISH_AUDIO_MODEL });
      server.middlewares.use(voice.middleware);
      const bridge = createRainEngineBridge(import.meta.dirname);
      server.middlewares.use(bridge.middleware);
      server.httpServer?.once("close", bridge.stop);
    },
  };
}

// Antigravity-ready configuration: React, Tailwind, and the local source tree only.
export default defineConfig({
  plugins: [react(), tailwindcss(), rainEnginePlugin()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@shared": path.resolve(import.meta.dirname, "shared"),
      "@assets": path.resolve(import.meta.dirname, "attached_assets"),
    },
  },
  envDir: path.resolve(import.meta.dirname),
  root: path.resolve(import.meta.dirname, "client"),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
  },
  server: {
    port: 3000,
    strictPort: false,
    host: "0.0.0.0",
  },
});
