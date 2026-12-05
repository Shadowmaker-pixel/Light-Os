#!/usr/bin/env bash
# Builds KiteFM and installs it for the current user (app launcher entry, icon, `kitefm` command).
# Usage: ./install.sh            install
#        ./install.sh uninstall  remove
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"
PREFIX="${PREFIX:-$HOME/.local}"

if [ "${1:-}" = "uninstall" ]; then
  rm -f "$PREFIX/bin/kitefm" "$PREFIX/share/applications/kitefm.desktop" \
        "$PREFIX/share/icons/hicolor/512x512/apps/kitefm.png"
  echo "KiteFM removed."
  exit 0
fi

command -v cargo >/dev/null || { echo "Rust is missing: sudo pacman -S rustup && rustup default stable"; exit 1; }
command -v pkg-config >/dev/null || { echo "pkg-config is missing: sudo pacman -S pkgconf"; exit 1; }
pkg-config --exists gstreamer-1.0 gstreamer-app-1.0 gio-2.0 || { echo "GStreamer/GIO development libraries are missing. Install: sudo pacman -S --needed gstreamer gst-plugins-base gst-plugins-good gst-plugins-bad gst-libav pkgconf"; exit 1; }
if command -v gst-inspect-1.0 >/dev/null 2>&1 && ! gst-inspect-1.0 avdec_h264 >/dev/null 2>&1; then
  echo "Note: GStreamer H.264 decoder avdec_h264 was not found. For common H.264 MP4 files on Arch, install: sudo pacman -S gst-libav"
fi

(cd src-tauri && cargo build --release --features tauri/custom-protocol)

install -Dm755 src-tauri/target/release/kitefm "$PREFIX/bin/kitefm"
install -Dm644 src-tauri/icons/icon.png "$PREFIX/share/icons/hicolor/512x512/apps/kitefm.png"
install -Dm644 /dev/stdin "$PREFIX/share/applications/kitefm.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=KiteFM
GenericName=File Manager
Comment=Fast, modern file manager
Exec=$PREFIX/bin/kitefm %f
Icon=kitefm
Terminal=false
Categories=System;FileTools;FileManager;Utility;
MimeType=inode/directory;
StartupWMClass=kitefm
Keywords=files;folders;explorer;
EOF
command -v update-desktop-database >/dev/null && update-desktop-database "$PREFIX/share/applications" 2>/dev/null || true
command -v gtk-update-icon-cache >/dev/null && gtk-update-icon-cache -q "$PREFIX/share/icons/hicolor" 2>/dev/null || true

echo "KiteFM installed. Start it from your app launcher or with: kitefm [folder]"
case ":$PATH:" in *":$PREFIX/bin:"*) ;; *) echo "Note: add $PREFIX/bin to your PATH to use the 'kitefm' command." ;; esac
