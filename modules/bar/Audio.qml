import QtQuick
import Quickshell.Services.Pipewire
import "../../config"
import "../../components"

Icon {
    id: root
    readonly property var sink: Pipewire.defaultAudioSink
    readonly property var audio: sink?.audio ?? null
    visible: audio !== null
    text: !audio || audio.muted ? "volume_off" : audio.volume < 0.5 ? "volume_down" : "volume_up"
    color: audio?.muted ? Theme.muted : Theme.text

    PwObjectTracker {
        objects: root.sink ? [root.sink] : []
    }
    MouseArea {
        anchors.fill: parent
        anchors.margins: -5
        cursorShape: Qt.PointingHandCursor
        onClicked: if (root.audio) root.audio.muted = !root.audio.muted
        onWheel: wheel => {
            if (!root.audio || wheel.angleDelta.y === 0) return;
            const step = wheel.angleDelta.y > 0 ? 0.05 : -0.05;
            root.audio.volume = Math.max(0, Math.min(1, root.audio.volume + step));
        }
    }
}
