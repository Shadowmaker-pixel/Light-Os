import QtQuick
import "../config"

Text {
    color: Theme.text
    font.family: "Material Symbols Rounded"
    font.pixelSize: 20
    horizontalAlignment: Text.AlignHCenter
    verticalAlignment: Text.AlignVCenter
    Behavior on color { CAnim {} }
}
