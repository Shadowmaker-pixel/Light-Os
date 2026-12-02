import QtQuick
import QtQuick.Controls

Rectangle {
    id: root
    width: 1280
    height: 720
    readonly property color accent: config.accent ? config.accent : "#b4e6ff"
    readonly property color panel: "#101114"
    readonly property color line: "#30333a"
    readonly property color text: "#f4f5f7"
    readonly property color muted: "#9298a2"
    readonly property string face: "Inter, DejaVu Sans, sans-serif"
    property bool busy: false

    function doLogin() {
        if (busy || userBox.currentText === "") return
        busy = true
        message.text = ""
        sddm.login(userBox.currentText, password.text, sessionBox.currentIndex)
    }

    Connections {
        target: sddm
        function onLoginFailed() {
            root.busy = false
            password.text = ""
            message.text = qsTr("Falsches Passwort")
            password.forceActiveFocus()
        }
    }

    gradient: Gradient {
        GradientStop { position: 0.0; color: "#0a1015" }
        GradientStop { position: 0.6; color: "#000000" }
    }

    // clock
    Column {
        anchors { top: parent.top; topMargin: parent.height * 0.12; horizontalCenter: parent.horizontalCenter }
        spacing: 6
        Text {
            id: clock
            anchors.horizontalCenter: parent.horizontalCenter
            color: root.text; font.family: root.face; font.pixelSize: 72; font.weight: Font.DemiBold
            text: Qt.formatTime(new Date(), "hh:mm")
        }
        Text {
            id: dateText
            anchors.horizontalCenter: parent.horizontalCenter
            color: root.muted; font.family: root.face; font.pixelSize: 16
            text: Qt.locale().toString(new Date(), "dddd, d. MMMM")
        }
        Timer {
            interval: 1000; running: true; repeat: true
            onTriggered: {
                clock.text = Qt.formatTime(new Date(), "hh:mm")
                dateText.text = Qt.locale().toString(new Date(), "dddd, d. MMMM")
            }
        }
    }

    // login card
    Rectangle {
        id: card
        anchors { horizontalCenter: parent.horizontalCenter; verticalCenter: parent.verticalCenter; verticalCenterOffset: 80 }
        width: 340; height: col.implicitHeight + 48
        radius: 15; color: root.panel; border.color: root.line

        Column {
            id: col
            anchors { left: parent.left; right: parent.right; top: parent.top; margins: 24 }
            spacing: 12

            Rectangle {
                anchors.horizontalCenter: parent.horizontalCenter
                width: 56; height: 56; radius: 28
                color: "#171a1f"; border.color: "#343a42"
                Text {
                    anchors.centerIn: parent
                    text: userBox.currentText.length ? userBox.currentText.charAt(0).toUpperCase() : "?"
                    color: "#d4eefe"; font.family: root.face; font.pixelSize: 24; font.weight: Font.DemiBold
                }
            }

            ComboBox {
                id: userBox
                width: parent.width; height: 40
                model: userModel
                textRole: "name"
                currentIndex: userModel.lastIndex >= 0 ? userModel.lastIndex : 0
                font.family: root.face; font.pixelSize: 14
                onActivated: password.forceActiveFocus()
                contentItem: Text {
                    leftPadding: 12
                    text: userBox.displayText; color: root.text; font: userBox.font
                    verticalAlignment: Text.AlignVCenter
                }
                background: Rectangle { radius: 8; color: "#090a0c"; border.color: userBox.activeFocus ? root.accent : "#30343b" }
            }

            TextField {
                id: password
                width: parent.width; height: 40
                echoMode: TextInput.Password
                placeholderText: qsTr("Passwort")
                placeholderTextColor: "#767d87"
                color: root.text
                font.family: root.face; font.pixelSize: 14
                leftPadding: 12
                focus: true
                enabled: !root.busy
                background: Rectangle { radius: 8; color: "#090a0c"; border.color: password.activeFocus ? root.accent : "#30343b" }
                Keys.onReturnPressed: root.doLogin()
                Keys.onEnterPressed: root.doLogin()
            }

            Text {
                id: message
                width: parent.width
                horizontalAlignment: Text.AlignHCenter
                color: "#ec9292"; font.family: root.face; font.pixelSize: 12
                visible: text !== ""
            }

            Button {
                width: parent.width; height: 40
                enabled: !root.busy
                text: root.busy ? qsTr("Anmelden …") : qsTr("Anmelden")
                font.family: root.face; font.pixelSize: 14; font.weight: Font.DemiBold
                onClicked: root.doLogin()
                contentItem: Text {
                    text: parent.text; font: parent.font; color: "#101820"
                    horizontalAlignment: Text.AlignHCenter; verticalAlignment: Text.AlignVCenter
                }
                background: Rectangle { radius: 9; color: parent.down ? "#bfe6fb" : (parent.hovered ? "#eff9ff" : "#d9f1ff") }
            }
        }
    }

    // session picker (bottom left)
    Row {
        anchors { left: parent.left; bottom: parent.bottom; margins: 24 }
        spacing: 10
        visible: sessionBox.count > 1
        Text {
            anchors.verticalCenter: parent.verticalCenter
            text: qsTr("Sitzung"); color: root.muted; font.family: root.face; font.pixelSize: 13
        }
        ComboBox {
            id: sessionBox
            width: 200; height: 34
            model: sessionModel
            textRole: "name"
            currentIndex: sessionModel.lastIndex >= 0 ? sessionModel.lastIndex : 0
            font.family: root.face; font.pixelSize: 13
            contentItem: Text {
                leftPadding: 10
                text: sessionBox.displayText; color: root.text; font: sessionBox.font
                verticalAlignment: Text.AlignVCenter; elide: Text.ElideRight
            }
            background: Rectangle { radius: 8; color: root.panel; border.color: root.line }
        }
    }

    // power buttons (bottom right)
    Row {
        anchors { right: parent.right; bottom: parent.bottom; margins: 24 }
        spacing: 8
        Repeater {
            model: [
                { label: qsTr("Ruhezustand"), ok: sddm.canSuspend, act: function() { sddm.suspend() } },
                { label: qsTr("Neustart"), ok: sddm.canReboot, act: function() { sddm.reboot() } },
                { label: qsTr("Herunterfahren"), ok: sddm.canPowerOff, act: function() { sddm.powerOff() } }
            ]
            delegate: Button {
                visible: modelData.ok
                height: 34
                text: modelData.label
                font.family: root.face; font.pixelSize: 13
                onClicked: modelData.act()
                contentItem: Text {
                    text: parent.text; font: parent.font; color: root.muted
                    horizontalAlignment: Text.AlignHCenter; verticalAlignment: Text.AlignVCenter
                }
                background: Rectangle { radius: 8; color: parent.hovered ? "#1a1c20" : "transparent"; border.color: root.line }
            }
        }
    }

    Component.onCompleted: password.forceActiveFocus()
}
