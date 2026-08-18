# RainDetector — Antigravity Transfer Package

This folder is a **clean, portable copy** of the RainDetector dashboard. It includes the React, TypeScript, Tailwind, D3 globe, live-weather, browser-geolocation, Web Speech API alerting, optional C++17 rain engine source, and the dashboard’s weather imagery under `client/public/assets`. Manus-specific runtime plugins, debug collection, workspace metadata, build output, installed dependencies, and secrets have been removed.

## Import into Antigravity

Upload or connect this folder as the project root, then use the following commands in Antigravity’s terminal:

```bash
pnpm install
pnpm dev
```

Use `pnpm check` for TypeScript validation and `pnpm build` for the production build. The production command is `pnpm start` after a successful build.

| Capability | Included behavior | Antigravity action |
|---|---|---|
| Live weather | Open-Meteo requests run directly in the browser. | No key required. |
| Visitor location | Browser `watchPosition` keeps the dashboard aligned with the visitor’s location. | Serve over HTTPS and allow browser location permission. |
| Reverse geocoding | BigDataCloud and OpenStreetMap supply public fallbacks. | No configuration required for the fallback path. |
| Precise Google locality labels | Google Maps can add building, society, neighborhood, street, and postcode detail. | Copy `.env.example` to `.env`, provide `VITE_GOOGLE_MAPS_API_KEY`, and restrict that key to your Antigravity domain(s). |
| Spoken alerts | Browser-native Web Speech API delivers the optional voice alerts. | No key required; browsers may wait for the first visitor interaction before speaking. |
| Native rain engine | `native/rain_engine.cpp` provides the portable C++17 simulation layer. | Run `pnpm native:demo` where a C++17 compiler is available. |

> **Important:** No private keys or Manus service credentials are included in this folder. The app continues to work without the optional Google Maps key, but its precision falls back to the public geocoding providers.

## Transfer checklist

| Step | Command or setting |
|---|---|
| Install packages | `pnpm install` |
| Configure optional Google Maps precision | Create `.env` from `.env.example` and set `VITE_GOOGLE_MAPS_API_KEY` |
| Run locally | `pnpm dev` |
| Validate | `pnpm check && pnpm build` |
| Run native demo, optional | `pnpm native:demo` |

## Project layout

```text
client/      React dashboard, D3 globe, weather UI, styles, hooks, and browser integrations
native/      Portable C++17 rain-engine source and CMake definition
server/      Minimal Express server for the production build
shared/      Shared TypeScript constants
```
