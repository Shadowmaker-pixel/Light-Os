import QtQuick
import QtQuick.Shapes
import "../config"

// Screen border + the drawer growing out of its bottom edge, as one shape
Shape {
    id: root
    property real drawerWidth: 0
    property real drawerHeight: 0
    property real drawerCenter: width / 2
    preferredRendererType: Shape.CurveRenderer

    function outline(w, h, dw, dh, cx) {
        const x0 = Theme.barWidth, y0 = Theme.border;
        const x1 = w - Theme.border, y1 = h - Theme.border;
        const r = Theme.rounding;
        const arc = (rad, sweep, x, y) => ` A ${rad} ${rad} 0 0 ${sweep} ${x} ${y}`;
        let p = `M 0 0 H ${w} V ${h} H 0 Z M ${x0 + r} ${y0} H ${x1 - r}`
            + arc(r, 1, x1, y0 + r) + ` V ${y1 - r}` + arc(r, 1, x1 - r, y1);
        if (dh > 0.5) {
            const k = Math.min(r, dh / 2);
            const a = cx - dw / 2, b = cx + dw / 2, t = y1 - dh;
            p += ` H ${b + k}` + arc(k, 1, b, y1 - k)
               + ` V ${t + k}` + arc(k, 0, b - k, t)
               + ` H ${a + k}` + arc(k, 0, a, t + k)
               + ` V ${y1 - k}` + arc(k, 1, a - k, y1);
        }
        return p + ` H ${x0 + r}` + arc(r, 1, x0, y1 - r)
            + ` V ${y0 + r}` + arc(r, 1, x0 + r, y0) + " Z";
    }

    ShapePath {
        strokeWidth: -1
        fillColor: Theme.background
        fillRule: ShapePath.OddEvenFill
        PathSvg {
            path: root.outline(root.width, root.height, root.drawerWidth, root.drawerHeight, root.drawerCenter)
        }
    }
}
