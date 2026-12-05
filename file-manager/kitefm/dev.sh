#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

if [ ! -x "$ROOT/node_modules/.bin/tauri" ]; then
  echo "Installing KiteFM's Node dependencies..."
  npm install --no-audit --no-fund
fi

exec "$ROOT/node_modules/.bin/tauri" dev "$@"
