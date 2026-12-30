#!/bin/bash
# Mac and Linux: double-click, or run `bash start.command` in a terminal.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null || ! node -e 'process.exit(parseInt(process.versions.node) >= 20 ? 0 : 1)'; then
  echo "This app needs Node.js 20 or newer. Get the LTS version from https://nodejs.org, install it, then start this again."
  command -v open >/dev/null && open https://nodejs.org/en/download
  read -r -p "Press Enter to close. "
  exit 1
fi
if [ ! -f node_modules/.package-lock.json ]; then
  echo "First start: downloading what the app needs. This takes a minute."
  npm ci --ignore-scripts --omit=dev --no-audit --no-fund || { read -r -p "That did not work. Check your internet and try again. Press Enter to close. "; exit 1; }
fi
node server.js "$@"
read -r -p "The app has stopped. Press Enter to close. "
