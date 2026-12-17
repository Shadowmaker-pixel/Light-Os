import QtQuick
import Quickshell.Services.UPower
import "../../config"
import "../../components"

Pill {
    id: root
    readonly property var device: UPower.displayDevice
    readonly property int percent: Math.round((device?.percentage ?? 0) * 100)
    visible: device?.isLaptopBattery ?? false

    Label {
        text: (root.device?.state === UPowerDeviceState.Charging ? "Lädt " : "Akku ") + root.percent + "%"
        color: root.percent <= 15 && UPower.onBattery ? Theme.warning : Theme.text
    }
}
