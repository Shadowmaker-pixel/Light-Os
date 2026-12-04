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
    readonly property bool hasBg: config.background ? String(config.background).charAt(0) === "/" : false

    // All accounts in order; the login name is the selected one (no typing).
    property var users: []
    property int idx: 0
    property string userName: users.length > idx ? users[idx].name : ""
    property string userIcon: users.length > idx ? users[idx].icon : ""
    Repeater {
        model: userModel
        delegate: Item {
            visible: false
            Component.onCompleted: {
                var ic = model.icon ? String(model.icon) : ""
                root.users = root.users.concat([{ name: model.name,
                                                  icon: ic.charAt(0) === "/" ? "file://" + ic : ic }])
                if (model.name === userModel.lastUser) root.idx = root.users.length - 1
            }
        }
    }
    function switchUser(step) {
        var n = idx + step
        if (n < 0 || n >= users.length || busy) return
        idx = n
        password.text = ""
        message.text = ""
        password.forceActiveFocus()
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
    // t runs 0..1 and every wave moves by a whole number of periods, so the loop has no jump.
    property real t: 0
    Timer {
        interval: 33; running: true; repeat: true
        property double last: Date.now()
        onTriggered: {
            var now = Date.now()
            root.t = (root.t + (now - last) / 40000) % 1   // one full loop = 40 s
            last = now
            waves.requestPaint()
        }
    }
    Image {
        anchors.fill: parent
        visible: root.hasBg
        source: root.hasBg ? "file://" + config.background : ""
        fillMode: Image.PreserveAspectCrop
        asynchronous: true
    }
    Canvas {
        id: waves
        visible: !root.hasBg
        anchors.fill: parent
        onPaint: {
            var ctx = getContext("2d")
            var w = width, h = height
            var TAU = Math.PI * 2
            var bg = ctx.createLinearGradient(0, 0, 0, h)
            bg.addColorStop(0.0, "#0a141c")
            bg.addColorStop(0.55, "#05090d")
            bg.addColorStop(1.0, "#020304")
            ctx.fillStyle = bg
            ctx.fillRect(0, 0, w, h)

            var glow = ctx.createRadialGradient(w * 0.5, h * 0.18, 0, w * 0.5, h * 0.18, h * 0.7)
            glow.addColorStop(0, "rgba(180,230,255,0.10)")
            glow.addColorStop(1, "rgba(180,230,255,0)")
            ctx.fillStyle = glow
            ctx.fillRect(0, 0, w, h)

            // base height, amplitude, wavelength, phase, fill alpha, line alpha,
            // whole turns per loop (main wave, second wave)
            var layers = [
                [0.60, 46, 1.30, 0.2, 0.05, 0.10,  1,  1],
                [0.68, 56, 1.00, 1.7, 0.06, 0.14, -1,  1],
                [0.76, 50, 0.80, 3.1, 0.08, 0.20,  2, -1],
                [0.84, 42, 0.62, 4.6, 0.10, 0.28, -2,  2],
                [0.92, 34, 0.50, 0.9, 0.13, 0.38,  3, -2]
            ]
            for (var i = 0; i < layers.length; i++) {
                var L = layers[i]
                var base = h * L[0], amp = L[1], len = w * L[2]
                var p1 = L[3] + TAU * L[6] * root.t
                var p2 = 1.3 + TAU * L[7] * root.t
                var pts = []
                for (var x = 0; x <= w + 8; x += 8) {
                    var a = x / len * TAU + p1
                    pts.push(base + Math.sin(a) * amp + Math.sin(a * 0.5 + p2) * amp * 0.6)
                }
                ctx.beginPath()
                ctx.moveTo(0, h)
                for (var k = 0; k < pts.length; k++) ctx.lineTo(k * 8, pts[k])
                ctx.lineTo(w + 8, h)
                ctx.closePath()
                var g = ctx.createLinearGradient(0, base - amp, 0, h)
                g.addColorStop(0, "rgba(180,230,255," + L[4] + ")")
                g.addColorStop(1, "rgba(60,120,170,0)")
                ctx.fillStyle = g
                ctx.fill()
                ctx.lineWidth = 1.5
                ctx.strokeStyle = "rgba(180,230,255," + L[5] + ")"
                ctx.beginPath()
                for (var m = 0; m < pts.length; m++) {
                    if (m === 0) ctx.moveTo(0, pts[0]); else ctx.lineTo(m * 8, pts[m])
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

            Repeater {
                model: root.users.length > 1 ? [-1, 1] : []
                delegate: Rectangle {
                    id: arrow
                    readonly property bool usable: root.idx + modelData >= 0 && root.idx + modelData < root.users.length
                    width: 40; height: 40; radius: 20
                    x: modelData < 0 ? -90 : parent.width + 50
                    anchors.verticalCenter: parent.verticalCenter
                    color: usable && arrowArea.containsMouse ? "#1a1c20" : "transparent"
                    border.color: usable ? "#4a5560" : "#22262b"
                    Text {
                        anchors.centerIn: parent
                        anchors.verticalCenterOffset: -2
                        text: modelData < 0 ? "‹" : "›"
                        font.family: root.face; font.pixelSize: 26
                        color: arrow.usable ? root.text : "#3a3f46"
                    }
                    MouseArea {
                        id: arrowArea
                        anchors.fill: parent
                        hoverEnabled: true
                        enabled: arrow.usable
                        cursorShape: arrow.usable ? Qt.PointingHandCursor : Qt.ArrowCursor
                        onClicked: root.switchUser(modelData)
                    }
                }
            }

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
                onSrcChanged: {
                    loaded = false
                    requestPaint()
                    if (src !== "") {
                        loadImage(src)
                        if (isImageLoaded(src)) { loaded = true; requestPaint() }
                    }
                }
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

    // fade in from the boot animation's dark background (no hard cut)
    Rectangle {
        id: veil
        anchors.fill: parent
        color: "#05090d"
        opacity: 1
        z: 100
        NumberAnimation on opacity { from: 1; to: 0; duration: 900; easing.type: Easing.InOutQuad; running: true }
        visible: opacity > 0
    }

    Component.onCompleted: password.forceActiveFocus()
}
