#!/usr/bin/env python3
"""Generate the GBTGame netdisk QR code shipped with this Chinese localization.

Outputs (both under zh-cn/assets/):
  gbtgame-qr.png  - 640px card: QR + Chinese caption, for READMEs and print
  gbtgame-qr.svg  - pure vector QR, no embedded fonts

Requires: qrcode[pil] and Pillow.
Usage: python zh-cn/tools/make-qr.py
"""

import json
import os
from pathlib import Path

import qrcode
from qrcode.image.svg import SvgPathImage
from PIL import Image, ImageDraw, ImageFont

URL = "https://pan.gbtgame.me"
LABEL_MAIN = "GBTGame 网盘"
LABEL_SUB = "pan.gbtgame.me"

INK = (17, 24, 39, 255)          # modules / heading
MUTED = (75, 85, 99, 255)        # sub caption
PAPER = (255, 255, 255, 255)

ROOT = Path(__file__).resolve().parents[1]          # zh-cn/
ASSETS = ROOT / "assets"


def font(names, size):
    for name in names:
        for base in (r"C:\Windows\Fonts", "/usr/share/fonts", "/System/Library/Fonts"):
            path = Path(base) / name
            if path.exists():
                try:
                    return ImageFont.truetype(str(path), size)
                except OSError:
                    pass
    return ImageFont.load_default()


def make_qr():
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_H,
        box_size=12,
        border=4,
    )
    qr.add_data(URL)
    qr.make(fit=True)
    return qr


def build_png(qr):
    modules = qr.get_matrix()
    side = len(modules)
    box = 12
    qr_px = side * box

    pad_x = 60
    pad_top = 48
    cap_main = 34
    cap_sub = 26
    gap = 22
    height = pad_top + qr_px + gap + cap_main + 12 + cap_sub + 48

    card = Image.new("RGBA", (qr_px + pad_x * 2, height), PAPER)
    draw = ImageDraw.Draw(card)

    # Quiet zone is already inside the matrix (border=4); draw modules only.
    for y, row in enumerate(modules):
        for x, on in enumerate(row):
            if on:
                x0 = pad_x + x * box
                y0 = pad_top + y * box
                draw.rectangle([x0, y0, x0 + box - 1, y0 + box - 1], fill=INK)

    bold = font(["msyhbd.ttc", "msyh.ttc", "NotoSansCJK-Bold.ttc", "DejaVuSans-Bold.ttf"], cap_main)
    regular = font(["msyh.ttc", "NotoSansCJK-Regular.ttc", "DejaVuSans.ttf"], cap_sub)

    def center(text, f, color, top):
        left, t, right, b = draw.textbbox((0, 0), text, font=f)
        draw.text(((card.width - (right - left)) / 2 - left, top), text, font=f, fill=color)
        return b - t

    y = pad_top + qr_px + gap
    h = center(LABEL_MAIN, bold, INK, y)
    center(LABEL_SUB, regular, MUTED, y + h + 12)

    out = ASSETS / "gbtgame-qr.png"
    card.save(out, "PNG", optimize=True)
    return out


def build_svg(qr):
    img = qr.make_image(image_factory=SvgPathImage)
    out = ASSETS / "gbtgame-qr.svg"
    img.save(out)
    return out


def main():
    ASSETS.mkdir(parents=True, exist_ok=True)
    qr = make_qr()
    png = build_png(qr)
    svg = build_svg(make_qr())
    print(json.dumps({
        "url": URL,
        "png": str(png),
        "png_bytes": png.stat().st_size,
        "svg": str(svg),
        "svg_bytes": svg.stat().st_size,
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
