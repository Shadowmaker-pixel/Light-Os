# Light OS

Minimal Arch-based x86_64 distro. systemd, SDDM, and a small graphical installer.

## How it works

- The ISO boots (BIOS + UEFI) into SDDM, which auto-logs in `liveuser`.
- The session (`lightos-installer-session`) has no desktop and no window manager. It only runs the installer window (`lightos-installer`, PyQt6).
- The installer sends your choices as JSON on stdin to `lightos-install-backend`, which partitions the disk, runs `pacstrap`, configures the system and installs GRUB.
- The installed system gets SDDM + Openbox (placeholder session) + NetworkManager.

## Build

On Arch with `archiso` installed:

```
sudo mkarchiso -v -w /tmp/archiso-work -o out/ .
```

Or let GitHub Actions do it (`.github/workflows/build-iso.yml`): push to `main` for an artifact, push a `v*` tag for a release.

## Layout

- `profiledef.sh`, `packages.x86_64`, `pacman.conf`: archiso profile
- `airootfs/`: files copied into the live system
- `efiboot/`, `syslinux/`: boot configs
