import QtQuick
import Quickshell
import "../../config"
import "../../components"

Item {
    id: root
    property bool open: false
    property real bottomY: 0
    property real progress: open ? 1 : 0
    readonly property real shownHeight: Math.max(0, height * progress)
    signal dismissed

    readonly property var results: {
        const q = input.text.trim().toLowerCase();
        const apps = DesktopEntries.applications.values.filter(a => !a.noDisplay);
        const score = a => {
            const n = a.name.toLowerCase();
            if (!q || n.startsWith(q)) return 0;
            if (n.includes(q)) return 1;
            if ((a.genericName + " " + a.comment).toLowerCase().includes(q)) return 2;
            return -1;
        };
        return apps.filter(a => score(a) >= 0)
            .sort((a, b) => score(a) - score(b) || a.name.localeCompare(b.name));
    }

    function launch(entry) {
        if (!entry) return;
        entry.execute();
        dismissed();
    }

    height: column.implicitHeight + 30
    y: bottomY - shownHeight
    visible: shownHeight > 0.5
    clip: true

    Behavior on progress {
        Anim {
            duration: root.open ? Theme.spatialTime : Theme.closeTime
            easing.bezierCurve: root.open ? Theme.spatial : Theme.emphasizedAccel
        }
    }
    Behavior on height {
        enabled: root.open && root.progress > 0.99
        Anim { duration: Theme.spatialFastTime; easing.bezierCurve: Theme.standard }
    }

    onOpenChanged: {
        if (!open) return;
        input.clear();
        list.currentIndex = 0;
        input.forceActiveFocus();
    }

    // swallow clicks so they don't close the drawer
    MouseArea { anchors.fill: parent }

    Column {
        id: column
        x: 15
        y: 15
        width: parent.width - 30
        spacing: 10
        opacity: root.open ? 1 : 0
        Behavior on opacity { Anim { duration: Theme.effectTime; easing.bezierCurve: Theme.standard } }

        ListView {
            id: list
            width: parent.width
            height: Math.min(count, Theme.launcherMaxItems) * Theme.launcherItemHeight
            clip: true
            model: root.results
            boundsBehavior: Flickable.StopAtBounds
            highlightFollowsCurrentItem: false
            keyNavigationWraps: true
            onModelChanged: currentIndex = 0

            highlight: Rectangle {
                width: list.width
                height: Theme.launcherItemHeight
                radius: 18
                color: Theme.surfaceHigh
                y: list.currentItem?.y ?? 0
                Behavior on y { Anim { duration: Theme.spatialFastTime; easing.bezierCurve: Theme.spatialFast } }
            }

            delegate: Item {
                id: item
                required property var modelData
                required property int index
                width: list.width
                height: Theme.launcherItemHeight

                Image {
                    id: appIcon
                    x: 12
                    anchors.verticalCenter: parent.verticalCenter
                    width: 36
                    height: 36
                    sourceSize: Qt.size(72, 72)
                    asynchronous: true
                    source: Quickshell.iconPath(item.modelData.icon, "application-x-executable")
                }
                Column {
                    anchors.left: appIcon.right
                    anchors.leftMargin: 14
                    anchors.right: parent.right
                    anchors.rightMargin: 14
                    anchors.verticalCenter: parent.verticalCenter
                    Label {
                        width: parent.width
                        text: item.modelData.name
                        font.pixelSize: 14
                        elide: Text.ElideRight
                    }
                    Label {
                        width: parent.width
                        visible: text !== ""
                        text: item.modelData.comment || item.modelData.genericName
                        color: Theme.muted
                        font.pixelSize: 11
                        elide: Text.ElideRight
                    }
                }
                MouseArea {
                    anchors.fill: parent
                    hoverEnabled: true
                    cursorShape: Qt.PointingHandCursor
                    onPositionChanged: list.currentIndex = item.index
                    onClicked: root.launch(item.modelData)
                }
            }
        }

        Label {
            visible: list.count === 0
            width: parent.width
            height: 60
            horizontalAlignment: Text.AlignHCenter
            text: "Nichts gefunden"
            color: Theme.muted
        }

        Rectangle {
            width: parent.width
            height: 46
            radius: height / 2
            color: Theme.surface

            Icon {
                id: searchIcon
                x: 16
                anchors.verticalCenter: parent.verticalCenter
                text: "search"
                color: Theme.muted
            }
            TextInput {
                id: input
                anchors.left: searchIcon.right
                anchors.leftMargin: 10
                anchors.right: parent.right
                anchors.rightMargin: 18
                anchors.verticalCenter: parent.verticalCenter
                color: Theme.text
                selectionColor: Theme.accent
                selectedTextColor: Theme.accentText
                font.pixelSize: 14
                clip: true
                onAccepted: root.launch(root.results[list.currentIndex])
                Keys.onEscapePressed: root.dismissed()
                Keys.onUpPressed: list.decrementCurrentIndex()
                Keys.onDownPressed: list.incrementCurrentIndex()

                Label {
                    visible: input.text === ""
                    anchors.verticalCenter: parent.verticalCenter
                    text: "App suchen…"
                    color: Theme.muted
                    font.pixelSize: 14
                }
            }
        }
    }

    Connections {
        target: list
        function onCurrentIndexChanged() {
            if (list.currentIndex >= 0) list.positionViewAtIndex(list.currentIndex, ListView.Contain);
        }
    }
}
