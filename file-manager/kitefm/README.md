# KiteFM 0.1.19

## 0.1.19 AppImage bundler prerequisite fix

- The local AppImage script now checks for `patchelf` before starting the Rust release build. The linuxdeploy GStreamer input plugin requires it to patch bundled ELF libraries.
- On Arch Linux install the missing build tool with `sudo pacman -S --needed patchelf`, then rerun `./build-appimage.sh`.
- This fixes the exact `Error: patchelf not found` failure reported by linuxdeploy. The GDK-Pixbuf loader message is a separate warning and was not the fatal error in that build log.

## 0.1.18 Trash view and UI polish

- Adds a dedicated **Trash** place directly below Videos in the sidebar.
- Lists files and folders from the desktop XDG Trash using the `trash` crate's Linux/FDO backend.
- Shows the original location, deleted date, type and size where metadata is available.
- Supports restoring selected items, restoring an item by opening it, permanently deleting selected items, and emptying Trash. Permanent deletion and emptying require a confirmation dialog.
- Trash operations use opaque IDs derived from the trash metadata entry; the frontend never supplies arbitrary filesystem paths to restore or purge commands.
- Trash search is refreshed from the live Trash contents after restore or permanent deletion, so stale results do not remain visible.
- Refines file-row, icon, sidebar badge, banner and confirmation-dialog motion while respecting reduced-motion preferences.

# KiteFM 0.1.16

## 0.1.16 H.264 detection and AppImage scanner fix

- H.264 availability is now detected by inspecting registered GStreamer decoder sink-pad capabilities for `video/x-h264`, rather than checking only three fixed factory names. This recognises hardware and third-party decoders as well as `avdec_h264`.
- AppImage root detection falls back to `/proc/self/exe` when `APPDIR` is not exported by the AppImage launcher.
- GStreamer plugin directories are discovered beneath the mounted AppDir, including multiarch layouts; standard host plugin directories are added after bundled paths as a fallback.
- The plugin scanner is searched in the AppDir and common Arch/Debian locations.
- AppImages use a dedicated GStreamer registry cache under the user's cache directory so stale host registry entries do not hide codecs in a mounted AppImage.
- The dependency report displays the actual registered H.264 decoder factory names and the plugin directories searched when no compatible decoder is found.
- The AppImage build preflight accepts any known H.264 decoder factory rather than requiring `avdec_h264` specifically.

## 0.1.16 AppImage runtime and MP4 support

- Enables Tauri's `bundleMediaFramework` for AppImage. The AppImage now packages the GStreamer media runtime/plugins found on the build host; this increases the AppImage size.
- The AppImage build script preflights `playbin`, `appsink`, `videoconvert`, `videoscale`, `qtdemux` and `avdec_h264` so a build cannot silently omit the H.264 MP4 decoder.
- Dependency checks inspect GStreamer elements through the GStreamer API rather than requiring the `gst-inspect-1.0` executable at runtime. This avoids false "missing" results in AppImages.
- The dependency screen distinguishes AppImage-bundled media components from host tools (`lsblk`, `udisksctl`). The AppImage Install button installs only missing host drive utilities; it does not pretend a host package can repair a media framework omitted from the AppImage.
- Host utility discovery now searches standard system locations even when KiteFM is launched from a desktop file, and host commands clear AppImage library/plugin overrides so `pkexec`, `pacman`, `lsblk` and `udisksctl` load host libraries instead of AppDir copies.
- At runtime, KiteFM adds GStreamer plugin/scanner paths found under `APPDIR` before initializing the media framework.

**AppImage build note:** Tauri's current documentation says GStreamer bundling is fully supported on Ubuntu build systems. A GitHub Actions workflow is included to create a reproducible Ubuntu 22.04 AppImage. Local builds on Arch remain best-effort and are preflighted against the required GStreamer elements. Ensure the build host has the needed plugin packages installed before packaging.

## 0.1.14 stable folder tabs

- Folder tabs now use keyed, persistent DOM elements instead of replacing the entire tab-bar HTML on every tab activation.
- Existing tabs keep their DOM identity, focusable controls, and animation state when switching folders.
- The tab entrance animation runs only once when a new tab is created; switching tabs updates only the active styling and selected state.

## 0.1.13 navigation and performance maintenance

- Navigation, directory reloads, and searches use independent request sequence counters. A filesystem watcher refresh no longer cancels a folder navigation in progress.
- Repeated requests for the same target folder are coalesced while the request is pending.
- Every click inside a file row (including size/date columns) is treated as an item click. The rubber-band selector starts only on blank list background.
- Marquee hit-testing uses cached item geometry grouped into rows, binary-searches the first intersecting row, and reuses two hit-path sets between animation frames.
- Virtualized items keep path identity so recreated DOM elements preserve selection state during auto-scroll.
- Resize events cancel an active marquee drag before recalculating grid geometry, preventing stale hit boxes.
- Directory reads now report individual entry errors rather than silently hiding them; text preview reads are capped at 1 MiB.
- Search and watcher mutex poisoning now returns a recoverable error instead of panicking.
- Unique-name generation returns a recoverable error rather than unwrapping an absent result.


KiteFM is a Rust + Tauri Linux file manager.

## 0.1.9 UI and MP4 fixes

(Previous release notes retained.)

- Returns context-menu shortcuts such as Enter to a normal, compact size.
- Removes the Open-with hover popup; Open is a direct action again.
- Adds a short animated transition when right-clicking Compress to ZIP to switch to the ZIP-tool list.
- Smooths marquee selection by reusing hit-test sets and not re-rendering or re-measuring the file grid during auto-scroll frames.
- Activates the custom GStreamer sink-bin ghost pad before passing the video sink to playbin.
- Reports the GStreamer bus error when the MP4 pipeline cannot enter PAUSED or PLAYING.

## Build on Arch Linux

Install prerequisites (including the H.264 decoder commonly used by MP4 files):

```bash
sudo pacman -S --needed base-devel pkgconf rustup nodejs npm \
  webkit2gtk-4.1 gtk3 libayatana-appindicator \
  gstreamer gst-plugins-base gst-plugins-good gst-plugins-bad \
  gst-libav patchelf
rustup default stable
```

Development:

```bash
npm install
npm run dev
```

Native release install:

```bash
./install.sh
```

Packages:

```bash
./build-linux-packages.sh all
```

The MP4 preview uses GStreamer playbin with a custom sink-bin and appsink. Codec availability depends on the installed GStreamer decoder plugins. For H.264 on Arch, `gst-libav` provides the common `avdec_h264` decoder.


## 0.1.10 first-run dependency check (previous release)

- Checks host `lsblk` and `udisksctl` plus the GStreamer elements used by the native MP4 preview.
- Shows a first-run setup dialog only when one or more dependency groups are missing; it can be reopened from Settings → System.
- Displays the exact Arch Linux package command and supports copying it for manual review.
- The Install button uses `pkexec`/Polkit so the password is entered in the operating system's trusted authentication dialog. KiteFM never collects, receives, or stores the system password.
- Automatic package installation is currently supported on native Arch Linux only. Flatpak and other distributions still get the visible manual command and dependency status.

Arch Linux runtime dependencies:

```bash
sudo pacman -S --needed --noconfirm util-linux udisks2 polkit gstreamer gst-plugins-base \
  gst-plugins-good gst-plugins-bad gst-libav
```

## Folder tabs (0.1.14)

KiteFM now supports multiple independent folder tabs. Each tab remembers its own folder, back/forward history, scroll position, and selected items. Tabs are restored on the next launch.

- `Ctrl+T`: Open a new tab at the current folder
- `Ctrl+W`: Close the current tab
- `Ctrl+Tab` / `Ctrl+Shift+Tab`: Switch tabs
- `Ctrl+1` through `Ctrl+9`: Jump to a tab
- Right-click a folder and choose **Open in New Tab**
- Middle-click a tab to close it

KiteFM keeps at least one tab open and supports up to 20 tabs.

## Reproducible AppImage build

- Local build: `./build-appimage.sh`. It checks that the build host has the GStreamer elements that Tauri will bundle.
- Recommended release build: push a version tag (`git tag v0.1.19 && git push origin v0.1.19`) or run the `Build AppImage` workflow manually in GitHub Actions. The workflow builds on Ubuntu 22.04, which is the supported path for Tauri's bundled multimedia framework. The artifact is available in the Actions run.
- AppImage runtime dependency checks do not call `gst-inspect-1.0`; they query GStreamer directly. The AppImage contains its media plugins, while `lsblk`/`udisksctl`/`pacman`/`pkexec` are host commands.

## AppImage build troubleshooting (Arch Linux)

The Tauri AppImage bundler runs `linuxdeploy`. On rolling-release systems such as
Arch, linuxdeploy's bundled `strip` can be too old for newer ELF sections. KiteFM
therefore builds the Rust release binary with stripping disabled and sets
`NO_STRIP=true` for linuxdeploy. This can increase the output size slightly.

The local build now passes `--verbose` to Tauri so that linuxdeploy's actual
stderr is visible if bundling still fails. If the build continues to fail on
Arch, use the GitHub Actions workflow on Ubuntu 22.04 for the distributable
AppImage; the Arch-specific GTK/GDK-Pixbuf bundler environment can still cause
separate failures that `NO_STRIP` does not fix.


### Missing `patchelf` on Arch

The linuxdeploy GStreamer plugin requires `patchelf`. If the build log ends with
`[gstreamer/stdout] Error: patchelf not found`, install the Arch package and retry:

```bash
sudo pacman -S --needed patchelf
./build-appimage.sh
```

KiteFM now checks for this tool before compiling the Rust release binary, so the
missing build dependency is reported immediately. This is a build-time tool; it
is not required to run an already-created AppImage.
