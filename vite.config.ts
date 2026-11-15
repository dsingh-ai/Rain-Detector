import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import { createRainEngineBridge } from "./server/rainEngine";

// Runs the C++ rain engine alongside `pnpm dev`, the same way server/index.ts does in production.
function rainEnginePlugin(): Plugin {
  return {
    name: "raindetector-cpp-engine",
    configureServer(server) {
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
