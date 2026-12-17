import QtQuick
import "../config"

ColorAnimation {
    duration: Theme.effectTime
    easing.type: Easing.BezierSpline
    easing.bezierCurve: Theme.standard
}
