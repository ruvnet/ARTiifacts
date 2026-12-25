#!/usr/bin/env python3
"""Icons for the site (terds.ruv.io), made from the game's own terd sprite. Run once; the results are kept in web/site/.
   python3 tools/site-art.py
The picture for link previews (web/site/og.jpg) is a capture of the title at 1200 x 630: tools/shot-og.mjs."""
import os
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'web/site/icons')
os.makedirs(OUT, exist_ok=True)
terd = Image.open(os.path.join(ROOT, 'web/assets/poop.webp')).convert('RGBA')

def icon(size, share):
    """A square of lagoon water with the terd on it. share: how much of the width the terd takes (less for a maskable icon)."""
    big = size * 2                                               # drawn at twice the size, then reduced: smooth edges
    im = Image.new('RGB', (big, big), (14, 143, 140))
    glow = Image.new('L', (big, big), 0)
    ImageDraw.Draw(glow).ellipse((-big * 0.15, -big * 0.35, big * 1.15, big * 0.95), fill=255)
    glow = glow.filter(ImageFilter.GaussianBlur(big * 0.14))
    im = Image.composite(Image.new('RGB', (big, big), (63, 214, 222)), im, glow)
    w = int(big * share); h = int(w * terd.height / terd.width)
    t = terd.resize((w, h), Image.LANCZOS).filter(ImageFilter.UnsharpMask(radius=big / 256, percent=60, threshold=2))
    x, y = (big - w) // 2, int(big * 0.5 - h * 0.52)
    shade = Image.new('L', (big, big), 0)
    ImageDraw.Draw(shade).ellipse((x + w * 0.08, y + h * 0.86, x + w * 0.92, y + h * 1.08), fill=120)
    shade = shade.filter(ImageFilter.GaussianBlur(big * 0.02))
    im = Image.composite(Image.new('RGB', (big, big), (20, 60, 70)), im, shade)
    im = im.convert('RGBA'); im.alpha_composite(t, (x, y))
    return im.convert('RGB').resize((size, size), Image.LANCZOS)

for size in (192, 512):
    icon(size, 0.70).save(os.path.join(OUT, f'icon-{size}.png'))
    icon(size, 0.54).save(os.path.join(OUT, f'maskable-{size}.png'))     # the terd stays inside the middle 80% any mask leaves
icon(180, 0.70).save(os.path.join(OUT, 'apple-touch-icon.png'))
print('icons:', ', '.join(sorted(os.listdir(OUT))))
