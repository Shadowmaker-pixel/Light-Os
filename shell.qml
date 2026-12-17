//@ pragma UseQApplication
import Quickshell
import Quickshell.Io
import Quickshell.Hyprland
import "config"
import "modules"

ShellRoot {
    Variants {
        model: Quickshell.screens
        Screen {}
    }

    IpcHandler {
        target: "launcher"

        function toggle(): void {
            ShellState.launcherScreen = ShellState.launcherScreen ? "" : (Hyprland.focusedMonitor?.name ?? "");
        }
        function close(): void {
            ShellState.launcherScreen = "";
        }
    }
}
