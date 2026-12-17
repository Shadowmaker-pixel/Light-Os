pragma Singleton
import QtQuick
import Quickshell

Singleton {
    readonly property color background: "#131317"
    readonly property color surface: "#1f1f25"
    readonly property color surfaceHigh: "#2b2a33"
    readonly property color text: "#e5e1e9"
    readonly property color muted: "#928f99"
    readonly property color accent: "#c4b8ff"
    readonly property color accentText: "#2d2160"
    readonly property color warning: "#ffb4ab"

    readonly property int barWidth: 52
    readonly property int border: 10
    readonly property int rounding: 25
    readonly property int fontSize: 13

    readonly property int launcherWidth: 600
    readonly property int launcherItemHeight: 57
    readonly property int launcherMaxItems: 7

    // Material 3 expressive motion
    readonly property var spatial: [0.38, 1.21, 0.22, 1, 1, 1]
    readonly property var spatialFast: [0.42, 1.67, 0.21, 0.9, 1, 1]
    readonly property var emphasizedAccel: [0.3, 0, 0.8, 0.15, 1, 1]
    readonly property var standard: [0.2, 0, 0, 1, 1, 1]
    readonly property int spatialTime: 500
    readonly property int spatialFastTime: 350
    readonly property int closeTime: 300
    readonly property int effectTime: 200
}
