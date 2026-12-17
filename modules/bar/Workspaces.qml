import QtQuick
import Quickshell.Hyprland
import "../../config"
import "../../components"

Rectangle {
    id: root
    required property var screen
    readonly property var monitor: Hyprland.monitorFor(screen)
    readonly property var list: Hyprland.workspaces.values.filter(w => w.id > 0 && w.monitor === monitor)
    readonly property int activeIndex: list.findIndex(w => w.active)
    readonly property int cell: 28

    width: 34
    height: list.length * cell + 6
    radius: width / 2
    color: Theme.surface
    Behavior on height { Anim { duration: Theme.spatialFastTime } }

    Rectangle {
        visible: root.activeIndex >= 0
        x: 3
        y: 3 + Math.max(0, root.activeIndex) * root.cell
        width: 28
        height: root.cell
        radius: width / 2
        color: Theme.accent
        Behavior on y { Anim { duration: Theme.spatialFastTime; easing.bezierCurve: Theme.spatialFast } }
    }

    Repeater {
        model: root.list

        Item {
            id: ws
            required property var modelData
            required property int index
            x: 3
            y: 3 + index * root.cell
            width: 28
            height: root.cell

            Label {
                anchors.centerIn: parent
                text: ws.modelData.id
                font.pixelSize: 12
                color: ws.modelData.active ? Theme.accentText : ws.modelData.urgent ? Theme.warning : Theme.text
                Behavior on color { CAnim {} }
            }
            MouseArea {
                anchors.fill: parent
                cursorShape: Qt.PointingHandCursor
                onClicked: ws.modelData.activate()
            }
        }
    }
}
