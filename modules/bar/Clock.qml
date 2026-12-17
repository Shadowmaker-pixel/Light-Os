import QtQuick
import Quickshell
import "../../config"
import "../../components"

Pill {
    SystemClock {
        id: clock
        precision: SystemClock.Minutes
    }
    Label {
        text: Qt.formatDateTime(clock.date, "HH:mm")
    }
    Label {
        text: Qt.formatDateTime(clock.date, "ddd, d. MMM")
        color: Theme.muted
    }
}
