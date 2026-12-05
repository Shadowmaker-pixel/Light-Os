# Light OS file manager

Put the file manager AppImage in this folder (any name ending in `.AppImage`).
The ISO build copies it into the image, and the installer then:

- installs it as `/usr/local/bin/lightos-files`
- makes it the default for folders everywhere
- removes the stock file managers (Dolphin, Nautilus, Thunar, Nemo, Caja, PCManFM, COSMIC Files)

If this folder has no AppImage, the installer keeps the stock file manager so the system is never left without one.

Note: GitHub rejects single files over 100 MB in a normal push. For a bigger AppImage use Git LFS
(`git lfs track "*.AppImage"`) or tell Claude and the build can download it from a release instead.
