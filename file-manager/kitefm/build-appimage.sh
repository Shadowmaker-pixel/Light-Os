#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

command -v pkg-config >/dev/null 2>&1 || {
  echo "pkg-config fehlt. Auf Arch: sudo pacman -S --needed pkgconf" >&2
  exit 1
}
# linuxdeploy's GStreamer input plugin patches bundled ELF libraries and
# requires patchelf. Check before the expensive Rust release build starts.
if ! command -v patchelf >/dev/null 2>&1; then
  echo "patchelf fehlt: linuxdeploy's GStreamer plugin benötigt dieses Werkzeug." >&2
  echo "Installiere es auf Arch Linux mit:" >&2
  echo "  sudo pacman -S --needed patchelf" >&2
  echo "Danach erneut ./build-appimage.sh ausführen." >&2
  exit 1
fi
patchelf --version >/dev/null 2>&1 || {
  echo "patchelf ist vorhanden, kann aber nicht ausgeführt werden. Bitte patchelf neu installieren." >&2
  exit 1
}
pkg-config --exists gstreamer-1.0 gstreamer-app-1.0 gio-2.0 || {
  echo "GStreamer/GIO development libraries fehlen. Auf Arch installiere die Build-Abhängigkeiten aus README.md." >&2
  exit 1
}
command -v gst-inspect-1.0 >/dev/null 2>&1 || {
  echo "gst-inspect-1.0 fehlt. Installiere auf Arch: sudo pacman -S --needed gstreamer gst-plugins-base gst-plugins-good gst-plugins-bad gst-libav" >&2
  exit 1
}
# Tauri bundles the media framework from the build host when
# bundleMediaFramework=true. Fail early if the build host lacks required codecs.
for element in playbin appsink videoconvert videoscale qtdemux; do
  if ! gst-inspect-1.0 "$element" >/dev/null 2>&1; then
    echo "Required GStreamer element '$element' is missing on the build host." >&2
    echo "Install: sudo pacman -S --needed gstreamer gst-plugins-base gst-plugins-good gst-plugins-bad gst-libav" >&2
    exit 1
  fi
done

h264_decoder=""
for element in avdec_h264 openh264dec vah264dec v4l2h264dec; do
  if gst-inspect-1.0 "$element" >/dev/null 2>&1; then
    h264_decoder="$element"
    break
  fi
done
if [ -z "$h264_decoder" ]; then
  echo "No H.264 decoder is registered on the build host." >&2
  echo "Install gst-libav (recommended) or another GStreamer plugin providing a video/x-h264 decoder." >&2
  echo "Arch: sudo pacman -S --needed gst-libav" >&2
  exit 1
fi
echo "AppImage H.264 build check: found $h264_decoder"


command -v cargo >/dev/null 2>&1 || {
  echo "Rust/Cargo fehlt. Installiere zuerst Rust stable (z. B. rustup default stable)." >&2
  exit 1
}
command -v npm >/dev/null 2>&1 || {
  echo "npm fehlt. Installiere Node.js/npm und starte das Skript erneut." >&2
  exit 1
}

if [ ! -x "$ROOT/node_modules/.bin/tauri" ]; then
  echo "Installiere die lokale Tauri CLI ..."
  npm install --no-audit --no-fund
fi

# Arch's rolling binutils can emit ELF sections that the older strip binary
# bundled inside linuxdeploy cannot process. Disable linuxdeploy stripping.
# Tauri also needs the Rust release binary unstripped for bundle metadata.
export NO_STRIP="${NO_STRIP:-true}"
echo "AppImage build: NO_STRIP=$NO_STRIP"

if [ -r /etc/os-release ]; then
  . /etc/os-release
  if [ "${ID:-}" != "ubuntu" ]; then
    echo "HINWEIS: AppImage-Bundling auf Arch kann an linuxdeploy/GTK scheitern." >&2
    echo "NO_STRIP=true umgeht bekannte strip-Probleme; es behebt aber keine anderen linuxdeploy-Fehler." >&2
    echo "Für das portable Release nutze den GitHub Actions Workflow auf Ubuntu 22.04." >&2
  fi
fi

npm run build:appimage:raw

BUNDLE_DIR="$ROOT/src-tauri/target/release/bundle/appimage"
mkdir -p "$ROOT/dist"
shopt -s nullglob
images=("$BUNDLE_DIR"/*.AppImage)
if [ ${#images[@]} -eq 0 ]; then
  echo "Tauri-Build beendet, aber keine .AppImage-Datei gefunden in: $BUNDLE_DIR" >&2
  exit 1
fi
for image in "${images[@]}"; do
  cp -f "$image" "$ROOT/dist/"
  chmod +x "$ROOT/dist/$(basename "$image")"
  echo "AppImage erstellt: dist/$(basename "$image")"
done
