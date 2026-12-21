from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parent.parent / "build"
OUT.mkdir(parents=True, exist_ok=True)

S = 2048
# Diagonal dark background gradient
yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
t = (xx / S * 0.45 + yy / S * 0.55)
top = np.array([30, 30, 39], dtype=np.float32)
bottom = np.array([9, 9, 13], dtype=np.float32)
bg_rgb = top[None, None, :] * (1 - t[..., None]) + bottom[None, None, :] * t[..., None]

# Rounded-square mask
mask = Image.new("L", (S, S), 0)
md = ImageDraw.Draw(mask)
md.rounded_rectangle((64, 64, S - 64, S - 64), radius=460, fill=255)
# Soft inner highlight ring
ring = Image.new("RGBA", (S, S), (0, 0, 0, 0))
rd = ImageDraw.Draw(ring)
rd.rounded_rectangle((70, 70, S - 70, S - 70), radius=454, outline=(255, 255, 255, 30), width=14)

canvas = Image.fromarray(np.dstack([bg_rgb.clip(0, 255).astype(np.uint8), np.array(mask)]), "RGBA")
canvas = Image.alpha_composite(canvas, ring)

# Glow under the badge
glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
gd = ImageDraw.Draw(glow)
gd.ellipse((420, 450, 1628, 1650), fill=(255, 208, 48, 120))
glow = glow.filter(ImageFilter.GaussianBlur(150))
canvas = Image.alpha_composite(canvas, Image.composite(glow, Image.new("RGBA", (S, S), (0, 0, 0, 0)), mask))

# Yellow disc with vertical gradient
center = (1024, 1004)
radius = 600
disc_mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(disc_mask).ellipse(
    (center[0] - radius, center[1] - radius, center[0] + radius, center[1] + radius), fill=255
)
gy = ((yy - (center[1] - radius)) / (2 * radius)).clip(0, 1)
c_top = np.array([255, 232, 122], dtype=np.float32)
c_bottom = np.array([255, 206, 40], dtype=np.float32)
disc_rgb = c_top[None, None, :] * (1 - gy[..., None]) + c_bottom[None, None, :] * gy[..., None]
disc = Image.fromarray(np.dstack([disc_rgb.clip(0, 255).astype(np.uint8), np.array(disc_mask)]), "RGBA")
canvas = Image.alpha_composite(canvas, disc)

# Subtle top gloss on the disc
gloss = Image.new("RGBA", (S, S), (0, 0, 0, 0))
ImageDraw.Draw(gloss).ellipse((470, 420, 1578, 1090), fill=(255, 255, 255, 24))
gloss = gloss.filter(ImageFilter.GaussianBlur(64))
gloss.putalpha(Image.composite(gloss.getchannel("A"), Image.new("L", (S, S), 0), disc_mask))
canvas = Image.alpha_composite(canvas, gloss)

# Play glyph: rounded triangle via blur + threshold of a triangle mask
tri_mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(tri_mask).polygon([(880, 742), (880, 1266), (1392, 1004)], fill=255)
tri_mask = tri_mask.filter(ImageFilter.GaussianBlur(34))
tri_mask = tri_mask.point(lambda v: 255 if v >= 128 else 0)
ink_layer = Image.new("RGBA", (S, S), (18, 18, 23, 255))
ink_layer.putalpha(tri_mask)
canvas = Image.alpha_composite(canvas, ink_layer)

# Downsample
png512 = canvas.resize((512, 512), Image.LANCZOS)
png512.save(OUT / "icon.png")
canvas.resize((256, 256), Image.LANCZOS).save(OUT / "icon-256.png")
png512.save(OUT / "icon.ico", format="ICO", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("written", OUT)
