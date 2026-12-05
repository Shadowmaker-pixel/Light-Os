# Light OS file manager (KiteFM)

`kitefm/` is the full source of KiteFM (Rust + Tauri, including `src-tauri`).
The ISO build compiles it on Arch (workflow "Build ISO") and the installer then:

- installs it as `/usr/local/bin/kitefm` (also `lightos-files`)
- makes it the default for folders everywhere (`/etc/xdg/mimeapps.list`)
- removes the stock file managers (Dolphin, Nautilus, Thunar, Nemo, Caja, PCManFM, COSMIC Files, Krusader)

To check the build alone, run the workflow "Build file manager" (Actions tab).

`KiteFM.tar.gz` is the original upload (frontend only, no `src-tauri`) and is not used by the build.
