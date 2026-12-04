#!/usr/bin/env python3
"""Generates the bundled Light OS wallpapers (soft layered waves). Usage: make-wallpapers.py outdir"""
import math, os, sys
from PIL import Image, ImageDraw, ImageFilter

W, H = 2560, 1440
THEMES = {
    "midnight": ((10, 20, 28), (2, 3, 4), (180, 230, 255)),
    "gold": ((24, 20, 8), (4, 3, 1), (255, 210, 30)),
    "ocean": ((6, 22, 34), (2, 5, 9), (76, 201, 240)),
    "forest": ((8, 26, 16), (2, 6, 3), (126, 231, 135)),
}
LAYERS = [(0.58, 70, 1.30, 0.2, 14, 26), (0.66, 86, 1.00, 1.7, 18, 36), (0.74, 78, 0.80, 3.1, 24, 52),
          (0.82, 64, 0.62, 4.6, 30, 70), (0.91, 52, 0.50, 0.9, 38, 96)]


def render(top, bot, col):
    img = Image.new("RGB", (W, H))
    px = ImageDraw.Draw(img)
    for y in range(H):
        t = min(y / (H * 0.8), 1.0)
        px.line([(0, y), (W, y)], fill=tuple(int(top[i] + (bot[i] - top[i]) * t) for i in range(3)))
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse((W * 0.2, -H * 0.5, W * 0.8, H * 0.5), fill=col + (30,))
    img = Image.alpha_composite(img.convert("RGBA"), glow.filter(ImageFilter.GaussianBlur(160)))
    for base, amp, wl, ph, fa, la in LAYERS:
        layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        d = ImageDraw.Draw(layer)
        pts = []
        for x in range(0, W + 8, 8):
            a = x / (W * wl) * math.tau + ph
            pts.append((x, H * base + math.sin(a) * amp + math.sin(a * 0.5 + 1.3) * amp * 0.6))
        d.polygon(pts + [(W, H), (0, H)], fill=col + (fa,))
        d.line(pts, fill=col + (la,), width=3)
        img = Image.alpha_composite(img, layer)
    return img.convert("RGB")


out = sys.argv[1]
os.makedirs(out, exist_ok=True)
for name, (top, bot, col) in THEMES.items():
    render(top, bot, col).save(os.path.join(out, f"waves-{name}.jpg"), quality=90, optimize=True)
