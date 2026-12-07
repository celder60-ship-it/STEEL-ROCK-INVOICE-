#!/usr/bin/env python3
"""Generate mobile PWA PNG icons using the exact invoice watermark image.

The watermark is extracted from the existing invoice page, not redrawn.
"""
import base64
import io
import re
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1] / "web"
html = (ROOT / "index.html").read_text(encoding="utf-8")
match = re.search(r'<img class="watermark" src="data:image/png;base64,([^"]+)"', html)
if not match:
    raise SystemExit("Invoice watermark image not found; refusing to generate alternate logo")
original = Image.open(io.BytesIO(base64.b64decode(match.group(1)))).convert("RGBA")
for size, filename in ((180, "apple-touch-icon.png"), (192, "icon-192.png"), (512, "icon-512.png")):
    canvas = Image.new("RGBA", (size, size), "#ffffff")
    logo = original.copy()
    logo.thumbnail((int(size * 0.95), int(size * 0.80)), Image.Resampling.LANCZOS)
    canvas.alpha_composite(logo, ((size - logo.width) // 2, (size - logo.height) // 2))
    canvas.convert("RGB").save(ROOT / filename, optimize=True)
    print(f"{filename}: {size}x{size}; original invoice watermark reused")
