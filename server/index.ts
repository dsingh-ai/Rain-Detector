import express from "express";
import { createServer } from "http";
import path from "path";
import { fileURLToPath } from "url";
import { createRainEngineBridge } from "./rainEngine";

// `pnpm start` runs the built server; default to production without a shell-specific env prefix (works on Windows too).
process.env.NODE_ENV ??= "production";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const server = createServer(app);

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
