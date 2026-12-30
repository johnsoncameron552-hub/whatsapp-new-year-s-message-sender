@echo off
title Midnight Toast - keep this window open
cd /d "%~dp0"
node -e "process.exit(parseInt(process.versions.node) >= 20 ? 0 : 1)" 2>nul
if errorlevel 1 (
  echo This app needs Node.js 20 or newer. Get the LTS version from https://nodejs.org, install it, then start this again.
  start "" https://nodejs.org/en/download
  pause
  exit /b 1
)
if not exist node_modules\.package-lock.json (
  echo First start: downloading what the app needs. This takes a minute.
  call npm ci --ignore-scripts --omit=dev --no-audit --no-fund
  if errorlevel 1 (
    echo That did not work. Check your internet and try again.
    pause
    exit /b 1
  )
)
node server.js %*
pause
