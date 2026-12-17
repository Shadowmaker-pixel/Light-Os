import QtQuick
import "../../config"

Item {
    id: root
    required property var screen

    Workspaces {
        screen: root.screen
        anchors.top: parent.top
        anchors.topMargin: 16
        anchors.horizontalCenter: parent.horizontalCenter
    }

    Column {
        anchors.bottom: parent.bottom
        anchors.bottomMargin: 16
        anchors.horizontalCenter: parent.horizontalCenter
        spacing: 12

        Clock { anchors.horizontalCenter: parent.horizontalCenter }

        Rectangle {
            anchors.horizontalCenter: parent.horizontalCenter
            width: 34
            height: status.implicitHeight + 20
            radius: width / 2
            color: Theme.surface

            Column {
                id: status
                anchors.centerIn: parent
                spacing: 10
                Audio { anchors.horizontalCenter: parent.horizontalCenter }
                Network { anchors.horizontalCenter: parent.horizontalCenter }
                Battery { anchors.horizontalCenter: parent.horizontalCenter }
            }
        }
    }
}
