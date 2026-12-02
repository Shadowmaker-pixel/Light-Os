import QtQuick
import QtQuick.Controls

Rectangle {
    id: root
    width: 1280
    height: 720
    color: "#04070a"

    readonly property color accent: config.accent ? config.accent : "#b4e6ff"
    readonly property color panel: "#101114"
    readonly property color line: "#30333a"
    readonly property color text: "#f4f5f7"
    readonly property color muted: "#9298a2"
    readonly property string face: "Inter, DejaVu Sans, sans-serif"
    property bool busy: false

    // The login name is fixed: the last user, or the first one on a fresh system.
    property string userName: ""
    property string userIcon: ""
    Repeater {
        model: userModel
        delegate: Item {
            visible: false
            Component.onCompleted: {
                if (root.userName === "" || model.name === userModel.lastUser) {
                    root.userName = model.name
                    var ic = model.icon ? String(model.icon) : ""
                    root.userIcon = ic.charAt(0) === "/" ? "file://" + ic : ic
                }
            }
        }
    }

    function doLogin() {
        if (busy || userName === "") return
        busy = true
        message.text = ""
        sddm.login(userName, password.text, sessionModel.lastIndex >= 0 ? sessionModel.lastIndex : 0)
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

    // ---------- background: layered waves ----------
    Canvas {
        id: waves
        anchors.fill: parent
        onPaint: {
            var ctx = getContext("2d")
            var w = width, h = height
            var bg = ctx.createLinearGradient(0, 0, 0, h)
            bg.addColorStop(0.0, "#0a141c")
            bg.addColorStop(0.55, "#05090d")
            bg.addColorStop(1.0, "#020304")
            ctx.fillStyle = bg
            ctx.fillRect(0, 0, w, h)

            // soft light behind the clock
            var glow = ctx.createRadialGradient(w * 0.5, h * 0.18, 0, w * 0.5, h * 0.18, h * 0.7)
            glow.addColorStop(0, "rgba(180,230,255,0.10)")
            glow.addColorStop(1, "rgba(180,230,255,0)")
            ctx.fillStyle = glow
            ctx.fillRect(0, 0, w, h)

            // base height, amplitude, wavelength, phase, fill alpha, line alpha
            var layers = [
                [0.60, 46, 1.30, 0.2, 0.05, 0.10],
                [0.68, 56, 1.00, 1.7, 0.06, 0.14],
                [0.76, 50, 0.80, 3.1, 0.08, 0.20],
                [0.84, 42, 0.62, 4.6, 0.10, 0.28],
                [0.92, 34, 0.50, 0.9, 0.13, 0.38]
            ]
            for (var i = 0; i < layers.length; i++) {
                var L = layers[i]
                var base = h * L[0], amp = L[1], len = w * L[2]
                ctx.beginPath()
                ctx.moveTo(0, h)
                for (var x = 0; x <= w; x += 6) {
                    var a = x / len * Math.PI * 2 + L[3]
                    var y = base + Math.sin(a) * amp + Math.sin(a * 0.5 + 1.3) * amp * 0.6
                    ctx.lineTo(x, y)
                }
                ctx.lineTo(w, h)
                ctx.closePath()
                var g = ctx.createLinearGradient(0, base - amp, 0, h)
                g.addColorStop(0, "rgba(180,230,255," + L[4] + ")")
                g.addColorStop(1, "rgba(60,120,170,0)")
                ctx.fillStyle = g
                ctx.fill()
                ctx.lineWidth = 1.5
                ctx.strokeStyle = "rgba(180,230,255," + L[5] + ")"
                ctx.beginPath()
                for (var x2 = 0; x2 <= w; x2 += 6) {
                    var a2 = x2 / len * Math.PI * 2 + L[3]
                    var y2 = base + Math.sin(a2) * amp + Math.sin(a2 * 0.5 + 1.3) * amp * 0.6
                    if (x2 === 0) ctx.moveTo(x2, y2); else ctx.lineTo(x2, y2)
                }
                ctx.stroke()
            }
        }
        onWidthChanged: requestPaint()
        onHeightChanged: requestPaint()
    }

    // ---------- clock ----------
    Column {
        anchors { top: parent.top; topMargin: parent.height * 0.08; horizontalCenter: parent.horizontalCenter }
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

    // ---------- login ----------
    Column {
        id: col
        anchors { horizontalCenter: parent.horizontalCenter; verticalCenter: parent.verticalCenter; verticalCenterOffset: 70 }
        width: 320
        spacing: 14

        // profile picture: ~/.face.icon (png/jpg), otherwise the first letter
        Item {
            id: avatar
            anchors.horizontalCenter: parent.horizontalCenter
            width: 140; height: 140

            Rectangle {
                anchors.fill: parent; radius: width / 2
                color: "#171a1f"; border.color: "#3a4650"; border.width: 2
                Text {
                    anchors.centerIn: parent
                    visible: !photo.loaded
                    text: root.userName.length ? root.userName.charAt(0).toUpperCase() : "?"
                    color: "#d4eefe"; font.family: root.face; font.pixelSize: 60; font.weight: Font.DemiBold
                }
            }
            Image { id: probe; source: root.userIcon; visible: false; onStatusChanged: photo.requestPaint() }
            // circular crop drawn on a canvas (works with the software renderer too)
            Canvas {
                id: photo
                anchors.fill: parent
                property bool loaded: false
                property string src: root.userIcon
                onSrcChanged: if (src !== "") loadImage(src)
                Component.onCompleted: if (src !== "") loadImage(src)
                onImageLoaded: { loaded = isImageLoaded(src); requestPaint() }
                onPaint: {
                    var ctx = getContext("2d")
                    ctx.reset()
                    if (!loaded || !isImageLoaded(src)) return
                    var r = width / 2 - 2
                    ctx.save()
                    ctx.beginPath()
                    ctx.arc(width / 2, height / 2, r, 0, Math.PI * 2)
                    ctx.clip()
                    // cover: square crop from the middle of the picture
                    var iw = probe.implicitWidth, ih = probe.implicitHeight
                    var side = Math.min(iw, ih)
                    if (side <= 0) { ctx.restore(); return }
                    ctx.drawImage(src, (iw - side) / 2, (ih - side) / 2, side, side,
                                  width / 2 - r, height / 2 - r, r * 2, r * 2)
                    ctx.restore()
                }
            }
        }

        Text {
            anchors.horizontalCenter: parent.horizontalCenter
            text: root.userName
            color: root.text; font.family: root.face; font.pixelSize: 22; font.weight: Font.DemiBold
        }

        TextField {
            id: password
            width: parent.width; height: 44
            echoMode: TextInput.Password
            placeholderText: qsTr("Passwort")
            placeholderTextColor: "#767d87"
            color: root.text
            font.family: root.face; font.pixelSize: 14
            leftPadding: 14
            focus: true
            enabled: !root.busy
            background: Rectangle {
                radius: 10; color: "#cc090a0c"
                border.color: password.activeFocus ? root.accent : "#30343b"
            }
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
            id: loginBtn
            width: parent.width; height: 44
            enabled: !root.busy
            text: root.busy ? qsTr("Anmelden …") : qsTr("Anmelden")
            font.family: root.face; font.pixelSize: 14; font.weight: Font.DemiBold
            onClicked: root.doLogin()
            contentItem: Text {
                text: loginBtn.text; font: loginBtn.font; color: "#101820"
                horizontalAlignment: Text.AlignHCenter; verticalAlignment: Text.AlignVCenter
            }
            background: Rectangle {
                radius: 10
                color: loginBtn.down ? "#bfe6fb" : (loginBtn.hovered ? "#eff9ff" : "#d9f1ff")
            }
        }
    }

    Component.onCompleted: password.forceActiveFocus()
}
