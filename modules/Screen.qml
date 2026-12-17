import QtQuick
import Quickshell
import Quickshell.Wayland
import Quickshell.Hyprland
import "../config"
import "bar"
import "launcher"

Scope {
    id: root
    required property var modelData
    readonly property bool open: ShellState.launcherScreen === modelData.name

    // reserve space so windows stay inside the frame
    Exclusion { anchors.left: true; exclusiveZone: Theme.barWidth }
    Exclusion { anchors.top: true; exclusiveZone: Theme.border }
    Exclusion { anchors.right: true; exclusiveZone: Theme.border }
    Exclusion { anchors.bottom: true; exclusiveZone: Theme.border }

    component Exclusion: PanelWindow {
        screen: root.modelData
        color: "transparent"
        implicitWidth: 1
        implicitHeight: 1
        mask: Region {}
        WlrLayershell.namespace: "media-shell-exclusion"
    }

    PanelWindow {
        id: win
        screen: root.modelData
        color: "transparent"
        anchors { top: true; bottom: true; left: true; right: true }
        exclusionMode: ExclusionMode.Ignore
        WlrLayershell.namespace: "media-shell"
        WlrLayershell.layer: WlrLayer.Top
        WlrLayershell.keyboardFocus: root.open ? WlrKeyboardFocus.Exclusive : WlrKeyboardFocus.None

        // closed: only the bar takes clicks. open: everything (click outside closes)
        mask: Region {
            width: root.open ? win.width : Theme.barWidth
            height: win.height
        }

        Frame {
            anchors.fill: parent
            drawerWidth: Math.min(Theme.launcherWidth, win.width - 160)
            drawerHeight: launcher.shownHeight
        }

        MouseArea {
            anchors.fill: parent
            enabled: root.open
            onClicked: ShellState.launcherScreen = ""
        }

        Bar {
            screen: root.modelData
            width: Theme.barWidth
            height: parent.height
        }

        Launcher {
            id: launcher
            open: root.open
            width: Math.min(Theme.launcherWidth, win.width - 160)
            x: (win.width - width) / 2
            bottomY: win.height - Theme.border
            onDismissed: ShellState.launcherScreen = ""
        }
    }
}
