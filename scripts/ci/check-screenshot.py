"""
Smoke check for a native build: the screenshot taken a few seconds after launch must show the
game's own UI, not a blank WebView or the splash screen. A fresh install opens on the tutorial,
a cream dialog over the red shop front.

Usage: python3 check-screenshot.py <screenshot.png> <label> [--quiet]
Also prints a small JPEG of the screenshot (base64, between markers) so it can be looked at
from the job log; --quiet only sets the exit status (for polling until the UI appears).
"""
import base64
import io
import sys

from PIL import Image

path, label = sys.argv[1], sys.argv[2]
quiet = "--quiet" in sys.argv[3:]
img = Image.open(path).convert("RGB")
w, h = img.size


def avg(box):
    r, g, b = img.crop(box).resize((1, 1), Image.BILINEAR).getpixel((0, 0))
    return r, g, b


# the tutorial dialog (cream), wherever its height puts it on this screen: the best-matching band in
# the middle of the screen's width. The splash is red with the icon in the middle.
bands = [avg((int(w * 0.25), int(h * y / 100), int(w * 0.75), int(h * (y + 4) / 100))) for y in range(30, 92, 2)]
dialog = max(bands, key=min)
# the header band at the very top (under the status bar too): red, dimmed by the dialog backdrop
shop = avg((0, int(h * 0.02), w, int(h * 0.06)))
cream = min(dialog) > 200
red_shop = shop[0] > shop[1] + 25 and shop[0] > shop[2] + 25
if quiet:
    sys.exit(0 if cream and red_shop else 1)
print(f"{label}: {w}x{h} dialog={dialog} shop={shop}")

thumb = img.copy()
thumb.thumbnail((360, 800))
buf = io.BytesIO()
thumb.save(buf, "JPEG", quality=70)
data = base64.b64encode(buf.getvalue()).decode()
print(f"SHOT-BEGIN {label}")
for i in range(0, len(data), 1000):
    print("SHOT " + data[i : i + 1000])
print(f"SHOT-END {label}")

if not (cream and red_shop):
    sys.exit(f"{label}: the game UI is not on screen (dialog cream={cream}, red shop front={red_shop})")
print(f"{label}: game UI is on screen")
