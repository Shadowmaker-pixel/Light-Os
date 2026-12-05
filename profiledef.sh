#!/usr/bin/env bash
# shellcheck disable=SC2034

iso_name="lightos"
iso_label="LIGHTOS_$(date --date="@${SOURCE_DATE_EPOCH:-$(date +%s)}" +%Y%m)"
iso_publisher="Light OS"
iso_application="Light OS Installer"
iso_version="$(date --date="@${SOURCE_DATE_EPOCH:-$(date +%s)}" +%Y.%m.%d)"
install_dir="arch"
buildmodes=('iso')
bootmodes=('bios.syslinux' 'uefi.systemd-boot')
arch="x86_64"
pacman_conf="pacman.conf"
airootfs_image_type="squashfs"
airootfs_image_tool_options=('-comp' 'xz' '-Xbcj' 'x86' '-b' '1M' '-Xdict-size' '1M')
bootstrap_tar_compression=('zstd' '-c' '-T0' '--auto-threads=logical' '--long' '-19')
file_permissions=(
  ["/etc/sudoers.d/10-liveuser"]="0:0:440"
  ["/usr/local/bin/lightos-installer"]="0:0:755"
  ["/usr/local/bin/lightos-installer-session"]="0:0:755"
  ["/usr/local/bin/lightos-install-backend"]="0:0:755"
  ["/usr/local/bin/lightos-shell-setup"]="0:0:755"
  ["/usr/share/lightos/lightos-wallpaper"]="0:0:755"
  ["/usr/share/lightos/lightos-clip"]="0:0:755"
  ["/usr/share/lightos/lightos-live-wallpaper"]="0:0:755"
  ["/home/liveuser"]="1000:1000:750"
)
