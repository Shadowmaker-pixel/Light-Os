#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

if [ ! -x "$ROOT/node_modules/.bin/tauri" ]; then
  npm install --no-audit --no-fund
fi
exec "$ROOT/node_modules/.bin/tauri" build "$@"
