@echo off
rem Double-click to launch the RainDetector dashboard (C++ engine + web UI).
rem Close this window, or press Ctrl+C, to stop it.
title RainDetector
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install it from https://nodejs.org and run this file again.
  pause
  exit /b 1
)

where pnpm >nul 2>nul
if errorlevel 1 (
  echo Installing pnpm, one time only...
  call npm install -g pnpm
)

if not exist node_modules (
  echo Installing project packages, one time only...
  call pnpm install
)

echo.
echo Starting RainDetector. Your browser will open in a few seconds.
echo Keep this window open while you use the dashboard.
echo.
if /i "%~1"=="--no-open" (
  call pnpm dev
) else (
  call pnpm dev --open
)
pause
