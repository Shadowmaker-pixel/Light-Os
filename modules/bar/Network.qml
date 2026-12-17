import QtQuick
import Quickshell.Io
import "../../components"

Icon {
    id: root
    property string status: "Offline"
    text: status === "LAN" ? "lan" : status === "Offline" ? "wifi_off" : "wifi"

    Process {
        id: proc
        running: true
        command: ["nmcli", "-t", "-e", "no", "-f", "TYPE,STATE,CONNECTION", "device"]
        environment: ({ LC_ALL: "C" })
        stdout: StdioCollector {
            onStreamFinished: {
                let result = "Offline";
                for (const line of text.split("\n")) {
                    const p = line.split(":");
                    if (p[1] !== "connected") continue;
                    if (p[0] === "ethernet") { result = "LAN"; break; }
                    if (p[0] === "wifi") result = p.slice(2).join(":");
                }
                root.status = result;
            }
        }
    }
    Timer {
        interval: 5000
        running: true
        repeat: true
        onTriggered: proc.running = true
    }
}
