#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
MODE="${1:-all}"
case "$MODE" in
  appimage)
    "$ROOT/build-appimage.sh"
    ;;
  flatpak)
    "$ROOT/build-flatpak.sh"
    ;;
  all)
    "$ROOT/build-appimage.sh"
    "$ROOT/build-flatpak.sh"
    ;;
  *)
    echo "Usage: $0 [appimage|flatpak|all]" >&2
    exit 2
    ;;
esac
