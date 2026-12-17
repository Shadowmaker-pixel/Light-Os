import QtQuick
import "../config"

Rectangle {
    default property alias content: row.data
    implicitWidth: row.implicitWidth + 24
    implicitHeight: Theme.barHeight - 10
    radius: height / 2
    color: Theme.surface

    Row {
        id: row
        anchors.centerIn: parent
        spacing: 8
    }
}
