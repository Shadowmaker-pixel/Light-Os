#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
APP_ID="dev.ripvault.kitefm"
MANIFEST="$ROOT/flatpak/$APP_ID.yml"
STAGE="$ROOT/.flatpak-source"
REPO="$ROOT/.flatpak-repo"
BUILD="$ROOT/.flatpak-build"

command -v flatpak >/dev/null 2>&1 || {
  echo "Flatpak fehlt. Installiere flatpak zuerst." >&2
  exit 1
}
command -v flatpak-builder >/dev/null 2>&1 || {
  echo "flatpak-builder fehlt. Installiere flatpak-builder zuerst." >&2
  exit 1
}

flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
flatpak install --user --noninteractive flathub \
  org.gnome.Platform//50 \
  org.gnome.Sdk//50 \
  org.freedesktop.Sdk.Extension.rust-stable//25.08

# Stage only source files needed for a clean reproducible local build.
rm -rf "$STAGE"
mkdir -p "$STAGE"
cp -a "$ROOT/src" "$STAGE/src"
cp -a "$ROOT/src-tauri" "$STAGE/src-tauri"
rm -rf "$STAGE/src-tauri/target" "$STAGE/src-tauri/gen"

mkdir -p "$ROOT/dist"
flatpak-builder --user --force-clean --disable-rofiles-fuse \
  --repo="$REPO" "$BUILD" "$MANIFEST"

flatpak build-bundle --runtime-repo=https://dl.flathub.org/repo/flathub.flatpakrepo \
  "$REPO" "$ROOT/dist/KiteFM.flatpak" "$APP_ID" stable

echo "Flatpak erstellt: dist/KiteFM.flatpak"
echo "Installation: flatpak install --user --bundle dist/KiteFM.flatpak"
