import QtQuick
import Quickshell.Hyprland
import "../../config"
import "../../components"

Pill {
    id: root
    required property var screen
    readonly property var monitor: Hyprland.monitorFor(screen)

    Repeater {
        model: Hyprland.workspaces.values.filter(w => w.id > 0 && w.monitor === root.monitor)

        Rectangle {
            required property var modelData
            width: modelData.active ? 26 : 10
            height: 10
            radius: 5
            color: modelData.urgent ? Theme.warning : modelData.active ? Theme.accent : Theme.muted

            Behavior on width { NumberAnimation { duration: Theme.animation; easing.type: Easing.OutCubic } }
            Behavior on color { ColorAnimation { duration: Theme.animation } }

            MouseArea {
                anchors.fill: parent
                anchors.margins: -4
                cursorShape: Qt.PointingHandCursor
                onClicked: parent.modelData.activate()
            }
        }
    }
}
