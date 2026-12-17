pragma Singleton
import QtQuick
import Quickshell

Singleton {
    readonly property color background: "#e6101014"
    readonly property color surface: "#1affffff"
    readonly property color text: "#f2f2f5"
    readonly property color muted: "#80f2f2f5"
    readonly property color accent: "#8b7cff"
    readonly property color warning: "#ff6b7a"

    readonly property int barHeight: 36
    readonly property int margin: 8
    readonly property int radius: 14
    readonly property int fontSize: 13
    readonly property int animation: 180
}
