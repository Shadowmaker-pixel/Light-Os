# Media Shell

Eine eigene Shell für Hyprland, gebaut mit [Quickshell](https://quickshell.org).

## Starten

```sh
sudo pacman -S quickshell networkmanager pipewire upower ttf-material-symbols-variable
git clone https://github.com/Shadowmaker-pixel/Light-Os.git ~/.config/quickshell/media-shell
qs -c media-shell
```

Autostart und Windows-Taste in der `hyprland.conf`:

```
exec-once = qs -c media-shell
bindr = SUPER, SUPER_L, exec, qs -c media-shell ipc call launcher toggle
```

## Stand

- [x] Rahmen mit Bar links: Workspaces, Uhr, Lautstärke (Klick = stumm, Scrollen = lauter/leiser), Netzwerk, Akku
- [x] Launcher, wächst unten aus dem Rahmen (Windows-Taste, tippen, Enter; Esc schliesst)
- [ ] Notifications
- [ ] Control Center
- [ ] Lockscreen

Farben und Grössen: `config/Theme.qml`
