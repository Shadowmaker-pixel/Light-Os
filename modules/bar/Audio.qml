import QtQuick
import Quickshell.Services.Pipewire
import "../../config"
import "../../components"

Pill {
    id: root
    readonly property var sink: Pipewire.defaultAudioSink
    readonly property var audio: sink?.audio ?? null
    visible: audio !== null

    PwObjectTracker {
        objects: root.sink ? [root.sink] : []
    }
    Label {
        text: !root.audio ? "" : root.audio.muted ? "Stumm" : "Vol " + Math.round(root.audio.volume * 100) + "%"
        color: root.audio?.muted ? Theme.muted : Theme.text

        MouseArea {
            anchors.fill: parent
            anchors.margins: -8
            cursorShape: Qt.PointingHandCursor
            onClicked: if (root.audio) root.audio.muted = !root.audio.muted
            onWheel: wheel => {
                if (!root.audio || wheel.angleDelta.y === 0) return;
                const step = wheel.angleDelta.y > 0 ? 0.05 : -0.05;
                root.audio.volume = Math.max(0, Math.min(1, root.audio.volume + step));
            }
        }
    }
}
