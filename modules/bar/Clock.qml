import QtQuick
import Quickshell
import "../../config"
import "../../components"

Column {
    spacing: 0
    SystemClock {
        id: clock
        precision: SystemClock.Minutes
    }
    Icon {
        anchors.horizontalCenter: parent.horizontalCenter
        text: "calendar_month"
        color: Theme.accent
        bottomPadding: 4
    }
    Label {
        anchors.horizontalCenter: parent.horizontalCenter
        text: Qt.formatDateTime(clock.date, "HH")
        color: Theme.accent
        font.pixelSize: 15
    }
    Label {
        anchors.horizontalCenter: parent.horizontalCenter
        text: Qt.formatDateTime(clock.date, "mm")
        color: Theme.accent
        font.pixelSize: 15
    }
}
