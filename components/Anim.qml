import QtQuick
import "../config"

NumberAnimation {
    duration: Theme.spatialTime
    easing.type: Easing.BezierSpline
    easing.bezierCurve: Theme.spatial
}
