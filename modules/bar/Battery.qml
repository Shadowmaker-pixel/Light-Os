import QtQuick
import Quickshell.Services.UPower
import "../../config"
import "../../components"

Icon {
    readonly property var device: UPower.displayDevice
    readonly property int percent: Math.round((device?.percentage ?? 0) * 100)
    visible: device?.isLaptopBattery ?? false
    text: device?.state === UPowerDeviceState.Charging ? "battery_charging_full"
        : percent <= 15 ? "battery_alert" : percent < 60 ? "battery_4_bar" : "battery_full"
    color: percent <= 15 && UPower.onBattery ? Theme.warning : Theme.text
}
