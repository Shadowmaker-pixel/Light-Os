# Light OS

Minimal Arch-based x86_64 distro. systemd, SDDM, and a small graphical installer.

## How it works

- The ISO boots (BIOS + UEFI) into SDDM, which auto-logs in `liveuser`.
- The session (`lightos-installer-session`) has no desktop and no window manager. It only runs the installer window (`lightos-installer`, PyQt6, English/Deutsch).
- Installer steps: 1 Welcome, 2 Region & Language (language, keyboard, timezone), 3 Internet (Wi-Fi or Ethernet), 4 Installation (drive, filesystem ext4/btrfs/xfs), 5 Desktop Environment (KDE Plasma, GNOME, COSMIC, Xfce, Cinnamon, Budgie, LXQt, MATE), 6 Window Manager (optional: Hyprland, Niri, Sway, i3, Openbox, bspwm), 7 User Setup (name, username, password, computer name), 8 Install (summary, progress).
- The installer sends your choices as JSON on stdin to `lightos-install-backend`, which partitions the disk (GPT, BIOS or UEFI), runs `pacstrap`, configures the system and installs GRUB.
- The installed system gets the chosen desktop environment (or a custom shell such as Caelestia on Hyprland, built from the AUR during install), optionally an extra window manager, SDDM and NetworkManager.

## Package lists

- `packages.x86_64`: live ISO. The official Arch ISO tool set (without `archinstall`) plus the installer session.
- `airootfs/usr/share/lightos/installed-packages.txt`: what the installer puts on the target system (`base`, `base-devel`, the usual admin, network and filesystem tools, SDDM, Xorg, audio).

## Install Light OS

You do not need Arch Linux. Download the Light OS ISO from the Releases page, write it to a USB stick (Rufus, balenaEtcher, `dd`), boot from it and follow the installer.

## For developers: building the ISO

The ISO is built by GitHub Actions: Actions tab, "Build ISO", "Run workflow". Builds are manual only. Give a release tag to also publish the ISO as a release.

Building it yourself is optional and needs Arch with `archiso`: `sudo mkarchiso -v -w /tmp/archiso-work -o out/ .`

## Layout

- `profiledef.sh`, `packages.x86_64`, `pacman.conf`: archiso profile
- `airootfs/`: files copied into the live system
- `efiboot/`, `syslinux/`: boot configs
