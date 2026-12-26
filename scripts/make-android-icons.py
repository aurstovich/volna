"""Generates Android launcher icons and splash images from the Volna design."""
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / "android" / "app" / "src" / "main" / "res"
ICON = Image.open(ROOT / "build" / "icon.png").convert("RGBA")
BG = (10, 10, 12, 255)


def badge_foreground(size: int) -> Image.Image:
    """Yellow disc + rounded play glyph on transparent canvas (adaptive foreground)."""
    s = 1024
    yy, xx = np.mgrid[0:s, 0:s].astype(np.float32)
    cx = cy = s / 2
    r = s * 0.30
    dist = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2)
    mask = np.clip((r - dist) * 1.6 + 0.5, 0, 1)
    t = ((yy - (cy - r)) / (2 * r)).clip(0, 1)
    c_top = np.array([255, 232, 122], dtype=np.float32)
    c_bottom = np.array([255, 206, 40], dtype=np.float32)
    rgb = c_top[None, None, :] * (1 - t[..., None]) + c_bottom[None, None, :] * t[..., None]
    arr = np.dstack([rgb.clip(0, 255).astype(np.uint8), (mask * 255).astype(np.uint8)])
    base = Image.fromarray(arr, "RGBA")

    # play glyph, sized relative to the disc
    g = r * 0.46
    tri_mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(tri_mask).polygon(
        [(cx - g * 0.52, cy - g), (cx - g * 0.52, cy + g), (cx + g * 0.95, cy)],
        fill=255,
    )
    tri_mask = tri_mask.filter(ImageFilter.GaussianBlur(18)).point(lambda v: 255 if v >= 128 else 0)
    glyph = Image.new("RGBA", (s, s), (18, 18, 23, 255))
    glyph.putalpha(tri_mask)
    base = Image.alpha_composite(base, glyph)
    return base.resize((size, size), Image.LANCZOS)


def round_icon(size: int) -> Image.Image:
    s = size * 4
    canvas = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, s - 1, s - 1), fill=255)
    bg = Image.new("RGBA", (s, s), (18, 18, 24, 255))
    canvas.paste(bg, (0, 0), mask)
    fg = badge_foreground(int(s * 0.78))
    canvas.alpha_composite(fg, ((s - fg.width) // 2, (s - fg.height) // 2))
    # clip to circle
    out = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    out.paste(canvas, (0, 0), mask)
    return out.resize((size, size), Image.LANCZOS)


DENSITIES = {"mdpi": 1.0, "hdpi": 1.5, "xhdpi": 2.0, "xxhdpi": 3.0, "xxxhdpi": 4.0}

for name, scale in DENSITIES.items():
    d = RES / f"mipmap-{name}"
    d.mkdir(parents=True, exist_ok=True)
    legacy = int(48 * scale)
    ICON.resize((legacy, legacy), Image.LANCZOS).save(d / "ic_launcher.png")
    round_icon(legacy).save(d / "ic_launcher_round.png")
    fg = int(108 * scale)
    badge_foreground(fg).save(d / "ic_launcher_foreground.png")

# splash images: dark background with centered logo
for p in sorted(RES.glob("drawable*/splash.png")):
    w, h = Image.open(p).size
    canvas = Image.new("RGBA", (w, h), BG)
    logo_size = int(min(w, h) * 0.30)
    logo = ICON.resize((logo_size, logo_size), Image.LANCZOS)
    canvas.alpha_composite(logo, ((w - logo_size) // 2, (h - logo_size) // 2))
    canvas.convert("RGB").save(p)

# splash icon for Android 12+ splash screen API
splash_icon = badge_foreground(512)
splash_icon.save(RES / "drawable" / "ic_splash_logo.png")
print("Android icons and splash images written")
