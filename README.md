# Media Shell

Eine eigene Shell für Hyprland, gebaut mit [Quickshell](https://quickshell.org).

## Starten

```sh
sudo pacman -S quickshell networkmanager pipewire upower
git clone https://github.com/Shadowmaker-pixel/Light-Os.git ~/.config/quickshell/media-shell
qs -c media-shell
```

Autostart in der `hyprland.conf`:

```
exec-once = qs -c media-shell
```

## Stand

- [x] Bar: Workspaces, Uhr, Netzwerk, Lautstärke (Klick = stumm, Scrollen = lauter/leiser), Akku
- [ ] Launcher
- [ ] Notifications
- [ ] Control Center
- [ ] Lockscreen

Farben und Grössen: `config/Theme.qml`
