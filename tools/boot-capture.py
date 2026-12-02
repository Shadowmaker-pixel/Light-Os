#!/usr/bin/env python3
"""Boot a disk image in QEMU and take a screenshot every second (QMP screendump).
Usage: boot-capture.py disk.img outdir seconds
Writes outdir/frame_0001.png ... and outdir/timeline.csv (mean brightness per frame)."""
import json, os, socket, subprocess, sys, time
from PIL import Image, ImageStat

img, out, secs = sys.argv[1], sys.argv[2], int(sys.argv[3])
os.makedirs(out, exist_ok=True)
sock = os.path.join(out, "qmp.sock")
cmd = ["qemu-system-x86_64", "-m", "2048", "-smp", "2", "-vga", "std", "-display", "none",
       "-drive", f"file={img},format=raw,if=virtio", "-qmp", f"unix:{sock},server,nowait",
       "-serial", f"file:{out}/serial.log"]
if os.path.exists("/dev/kvm") and os.access("/dev/kvm", os.W_OK):
    cmd += ["-enable-kvm", "-cpu", "host"]
if os.path.isdir("/sys/firmware/efi"):
    cmd += ["-bios", "/usr/share/edk2/x64/OVMF.4m.fd"] if os.path.exists("/usr/share/edk2/x64/OVMF.4m.fd") else []
proc = subprocess.Popen(cmd)
for _ in range(50):
    if os.path.exists(sock): break
    time.sleep(0.2)
s = socket.socket(socket.AF_UNIX); s.connect(sock); f = s.makefile("rw")
f.readline(); f.write(json.dumps({"execute": "qmp_capabilities"}) + "\n"); f.flush(); f.readline()
rows = ["second,mean_brightness"]
t0 = time.time()
for i in range(1, secs + 1):
    ppm = os.path.join(out, f"f{i:04d}.ppm")
    f.write(json.dumps({"execute": "screendump", "arguments": {"filename": ppm}}) + "\n"); f.flush()
    while True:  # skip async events until the command reply arrives
        line = f.readline()
        if '"return"' in line or '"error"' in line: break
    try:
        im = Image.open(ppm).convert("RGB")
        im.save(os.path.join(out, f"frame_{i:04d}.png")); os.remove(ppm)
        rows.append(f"{i},{ImageStat.Stat(im.convert('L')).mean[0]:.1f}")
    except Exception as e:
        rows.append(f"{i},error")
    time.sleep(max(0, t0 + i - time.time()))
open(os.path.join(out, "timeline.csv"), "w").write("\n".join(rows) + "\n")
proc.terminate()
