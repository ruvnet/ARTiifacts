#!/usr/bin/env python3
"""Builds web/assets from the reference images.

Inputs: docs/style/ref-*.png (the art direction images supplied for the game), the matting cuts made by
matte.py (straight alpha per named box) and the clean plates made by plates.py.
Outputs: one WebP per sprite plus manifest.json (pixel sizes and the anchor points the renderer needs).
Nothing is drawn here except small helpers (crack overlays, block bevels, a label on the explosive crate):
every sprite is cut from the reference images so the game matches their look.

Usage: build_assets.py <style_dir> <lab_out_dir> <assets_dir>
"""
import json, os, sys
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont

STYLE, LAB, OUT = sys.argv[1:4]
CUTS = os.path.join(LAB, 'isnet')
PLATES = os.path.join(LAB, 'plates')
os.makedirs(OUT, exist_ok=True)
meta_cuts = json.load(open(os.path.join(CUTS, 'cuts.json')))
_refs = {}
manifest = {}


def ref(name):
    if name not in _refs:
        _refs[name] = Image.open(os.path.join(STYLE, name + '.png')).convert('RGB')
    return _refs[name]


def cut(name):
    """Straight-alpha RGBA of a matted box (rembg's own cutout is premultiplied, which darkens edges)."""
    m = meta_cuts[name]
    rgb = np.array(ref(m['ref']).crop(tuple(m['box'])))
    a = np.array(Image.open(os.path.join(CUTS, 'alpha', name + '.png')).convert('L'))
    return np.dstack([rgb, a])


def bleed(rgba, solid=235):
    """Replaces the colour of every not-quite-opaque pixel with the nearest solid one, so edges carry no
    background tint and bilinear filtering never pulls in a dark or sky-coloured fringe."""
    a = rgba[..., 3]
    inner = a >= solid
    if not inner.any():
        return rgba
    _, labels = cv2.distanceTransformWithLabels((~inner).astype(np.uint8), cv2.DIST_L2, 3, labelType=cv2.DIST_LABEL_PIXEL)
    lut = np.zeros((labels.max() + 1, 3), np.uint8)
    lut[labels[inner]] = rgba[..., :3][inner]
    out = rgba.copy()
    out[..., :3] = np.where(inner[..., None], rgba[..., :3], lut[labels])
    return out


def refine(rgba, keep=0.004, erode=1, floor=14):
    """Drops stray specks (aim dots, bits of scenery), tightens the edge by a pixel and bleeds colours."""
    a = rgba[..., 3].copy()
    a[a < floor] = 0
    n, labels, stats, _ = cv2.connectedComponentsWithStats((a > 60).astype(np.uint8), 8)
    if n > 2:
        areas = stats[1:, cv2.CC_STAT_AREA]
        big = areas.max()
        keep_mask = np.zeros(a.shape, bool)
        for i, area in enumerate(areas, start=1):
            if area >= keep * big:
                keep_mask |= labels == i
        keep_mask = cv2.dilate(keep_mask.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
        a[~keep_mask] = 0
    if erode:
        k = np.ones((3, 3), np.uint8)
        a = np.minimum(a, cv2.GaussianBlur(cv2.erode(a, k, iterations=erode), (3, 3), 0))
    out = rgba.copy()
    out[..., 3] = a
    return bleed(out)


def trim(rgba, pad=1):
    ys, xs = np.where(rgba[..., 3] > 10)
    if len(xs) == 0:
        return rgba
    x0, x1, y0, y1 = max(xs.min() - pad, 0), xs.max() + 1 + pad, max(ys.min() - pad, 0), ys.max() + 1 + pad
    return rgba[y0:y1, x0:x1]


def save(name, arr, quality=90, **info):
    im = Image.fromarray(arr if arr.dtype == np.uint8 else arr.clip(0, 255).astype(np.uint8))
    path = os.path.join(OUT, name + '.webp')
    if im.mode == 'RGBA':
        im.save(path, 'WEBP', quality=quality, alpha_quality=96, method=6, exact=True)
    else:
        im.save(path, 'WEBP', quality=quality, method=6)
    manifest[name] = {'w': im.width, 'h': im.height, **info}
    return im


def sprite(name, src=None, keep=0.004, **info):
    arr = trim(refine(cut(src or name), keep=keep))
    save(name, arr, **info)
    return arr


def opaque(name, refname, box, **info):
    arr = np.array(ref(refname).crop(tuple(box)))
    save(name, arr, **info)
    return arr


def rounded(arr, radius, feather=1.5):
    """Applies a rounded rectangle alpha to an RGB crop."""
    h, w = arr.shape[:2]
    big = 4
    m = Image.new('L', (w * big, h * big), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, w * big - 1, h * big - 1], radius=radius * big, fill=255)
    a = np.array(m.resize((w, h), Image.LANCZOS))
    return np.dstack([arr[..., :3], a])


def tint(rgba, mul=(1, 1, 1), sat=1.0, add=(0, 0, 0)):
    """Recolours a sprite while keeping its painted shading (used for the two extra terds)."""
    rgb = rgba[..., :3].astype(np.float32)
    grey = rgb.mean(axis=2, keepdims=True)
    rgb = grey + (rgb - grey) * sat
    rgb = rgb * np.array(mul, np.float32) + np.array(add, np.float32)
    out = rgba.copy()
    out[..., :3] = rgb.clip(0, 255).astype(np.uint8)
    return out


def paste(base, top, x, y):
    """Alpha-composites RGBA `top` onto RGBA `base` at (x, y)."""
    b = Image.fromarray(base)
    b.alpha_composite(Image.fromarray(top), (int(x), int(y)))
    return np.array(b)


def resize(rgba, w, h):
    return np.array(Image.fromarray(rgba).resize((int(w), int(h)), Image.LANCZOS))


# ----------------------------------------------------------------------------------------------- throwers
# hand: where the terd is held or leaves the mouth; feet: the ground line. Both as fractions of the sprite box.
def anchors(arr, hand_box):
    """hand = the centre of the given box (in fractions), nudged to the nearest opaque pixel."""
    return arr


monkey = sprite('monkey', keep=0.02)
manifest['monkey'].update(hand=[0.957, 0.261], feet=0.96, pivot=0.42, height=2.3)
boar = sprite('boar', keep=0.02)
manifest['boar'].update(hand=[0.956, 0.417], feet=0.975, pivot=0.47, height=2.45)
raccoon = sprite('raccoon', keep=0.02)
# a wedge of night sky between his tail and his arm came along with the cut
_r = raccoon.astype(np.int16)
_sky = (_r[..., 2] > _r[..., 0] + 22) & (_r[..., :3].sum(axis=2) < 300)
_sky[:, 130:] = False; _sky[:145] = False; _sky[250:] = False; _sky[:, :92] = False
raccoon[..., 3] = np.where(cv2.dilate(_sky.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0, 0, raccoon[..., 3])
raccoon = bleed(raccoon)
save('raccoon', raccoon)
manifest['raccoon'].update(hand=[0.957, 0.313], feet=0.97, pivot=0.48, height=2.3)
llama = sprite('llama', keep=0.02)
manifest['llama'].update(hand=[0.93, 0.39], feet=0.97, pivot=0.55, height=2.6)

# Each thrower becomes a two-piece cutout puppet: the throwing arm (the head and neck for the llama, who spits)
# is lifted onto a layer of its own that turns about the shoulder, so a wind-up and a throw can be animated
# from the one painted pose. Both layers keep the full sprite frame, so they share one placement.
def rig(name, arr, poly, pivot, hand, front=True, stub=24, extend=0, windup=1.3, swing=-0.6, loose=()):
    h, w = arr.shape[:2]
    # tails, ribbons and scarf ends go on layers of their own behind the body, so they can swish
    ties = []
    for i, (outline, joint, amp, rate) in enumerate(loose):
        lm = np.zeros((h, w), np.uint8)
        cv2.fillPoly(lm, [np.array(outline, np.int32)], 255)
        piece = arr.copy()
        piece[..., 3] = (arr[..., 3] * (cv2.GaussianBlur(lm, (5, 5), 0) / 255.0)).astype(np.uint8)
        save(f'{name}_tail{i}', bleed(piece), rig=True)
        ties.append({'name': f'{name}_tail{i}', 'pivot': [joint[0] / w, joint[1] / h], 'amp': amp, 'rate': rate})
        yy, xx = np.mgrid[0:h, 0:w]
        root = np.clip((15 - np.hypot(xx - joint[0], yy - joint[1])) / 6.0, 0, 1)      # the body keeps the root, so no gap opens
        gone = cv2.GaussianBlur(cv2.dilate(lm, np.ones((5, 5), np.uint8)), (5, 5), 0) / 255.0
        arr = arr.copy()
        arr[..., 3] = (arr[..., 3] * (1 - gone * (1 - root))).astype(np.uint8)
    m = np.zeros((h, w), np.uint8)
    cv2.fillPoly(m, [np.array(poly, np.int32)], 255)
    soft = cv2.GaussianBlur(m, (5, 5), 0).astype(np.float32) / 255
    part = arr.copy()
    part[..., 3] = (arr[..., 3] * soft).astype(np.uint8)
    body = arr.copy()
    # the body loses a slightly larger area than the part takes, so no hairline of the limb's edge stays behind
    wide = cv2.GaussianBlur(cv2.dilate(m, np.ones((11, 11), np.uint8)), (5, 5), 0).astype(np.float32) / 255
    if front:
        # the body keeps a round stub of the arm at the shoulder, so no gap opens when the arm turns
        yy, xx = np.mgrid[0:h, 0:w]
        keep = np.clip((stub + 4 - np.hypot(xx - pivot[0], yy - pivot[1])) / 8.0, 0, 1)
        body[..., 3] = (arr[..., 3] * (1 - wide * (1 - keep))).astype(np.uint8)
    else:
        # the part sits behind the body (neck behind scarf): give it extra length below the cut to tuck in
        body[..., 3] = (arr[..., 3] * (1 - np.maximum(soft, wide * (np.arange(h)[:, None] < pivot[1] - 34)))).astype(np.uint8)
        if extend:
            grown = np.zeros_like(m)
            grown[extend:] = m[:-extend]
            add = (grown > 0) & (m == 0) & (arr[..., 3] > 0)
            part = bleed(part, solid=200)
            part[..., 3] = np.where(add, 255, part[..., 3])
    save(name + '_part', bleed(part), rig=True)
    # scraps of a limb's or a tail's edge that no longer touch the body
    count, labels, stats, _ = cv2.connectedComponentsWithStats((body[..., 3] > 40).astype(np.uint8), 8)
    big = stats[1:, cv2.CC_STAT_AREA].max()
    solid = np.isin(labels, [i for i in range(1, count) if stats[i, cv2.CC_STAT_AREA] > 0.04 * big]).astype(np.uint8)
    body[..., 3] = np.where(cv2.dilate(solid, np.ones((3, 3), np.uint8)) > 0, body[..., 3], 0)
    save(name + '_body', bleed(body), rig=True)
    manifest[name]['rig'] = {'pivot': [pivot[0] / w, pivot[1] / h], 'front': front, 'windup': windup, 'swing': swing}
    manifest[name]['hand'] = [hand[0] / w, hand[1] / h]
    if ties:
        manifest[name]['rig']['loose'] = ties

rig('monkey', monkey, [(222, 172), (228, 148), (250, 122), (268, 100), (290, 84), (318, 80), (346, 84), (372, 66), (390, 64), (390, 82),
                       (354, 102), (350, 124), (320, 128), (300, 128), (280, 140), (262, 154), (245, 172)], (240, 158), (364, 80),
    loose=[([(6, 130), (20, 110), (55, 103), (85, 112), (95, 138), (90, 155), (76, 170), (70, 185), (74, 200), (82, 211), (100, 214), (122, 207),
             (129, 206), (120, 227), (90, 223), (60, 216), (25, 199), (8, 176)], (120, 215), 0.17, 2.6)])
rig('boar', boar, [(240, 178), (246, 150), (258, 128), (285, 112), (305, 100), (334, 100), (334, 136), (318, 142), (296, 152),
                   (270, 170), (255, 184)], (252, 160), (322, 116), windup=1.15, swing=-0.5,
    loose=[([(5, 75), (40, 55), (75, 60), (102, 88), (98, 104), (80, 114), (45, 130), (6, 130), (8, 112), (45, 94), (5, 90)], (98, 94), 0.16, 5.2),
           ([(0, 165), (20, 146), (50, 147), (63, 175), (61, 195), (85, 211), (81, 223), (50, 206), (43, 187), (3, 192)], (82, 215), 0.22, 3.4)])
rig('raccoon', raccoon, [(274, 190), (280, 162), (292, 140), (296, 118), (308, 102), (330, 92), (350, 86), (378, 88), (380, 122),
                         (350, 126), (340, 142), (322, 158), (300, 182), (286, 194)], (286, 168), (364, 104), windup=1.1, swing=-0.6,
    loose=[([(0, 140), (40, 134), (85, 136), (107, 158), (103, 180), (104, 205), (110, 235), (120, 246), (98, 263), (88, 286), (55, 277), (20, 248), (0, 205)],
            (100, 254), 0.12, 2.2)])
rig('llama', llama, [(164, 200), (158, 150), (140, 100), (150, 40), (165, 5), (215, 0), (245, 30), (280, 50), (300, 90), (305, 120),
                     (327, 140), (327, 160), (300, 172), (285, 185), (262, 200), (245, 232), (215, 222), (180, 208)],
    (205, 225), (316, 152), front=False, extend=26, windup=0.3, swing=-0.26,
    loose=[([(0, 125), (20, 113), (60, 116), (100, 144), (125, 163), (152, 171), (148, 181), (110, 190), (60, 170), (3, 172)], (146, 177), 0.13, 4.4),
           ([(5, 192), (40, 178), (90, 187), (125, 182), (150, 178), (140, 197), (110, 209), (60, 214), (10, 234), (0, 216)], (144, 184), 0.15, 5.0)])

# Eyelids: a closed-eye layer per face, laid over the painted eyes for a blink or a grin. (cx, cy, rx, ry, tilt) per eye.
def lids(name, shape, eyes, skin, line=(52, 28, 30)):
    big = 4
    im = Image.new('RGBA', (shape[1] * big, shape[0] * big), (*skin, 0))
    for cx, cy, rx, ry, tilt in eyes:
        eye = Image.new('RGBA', im.size, (*skin, 0))
        d = ImageDraw.Draw(eye)
        d.ellipse([(cx - rx) * big, (cy - ry) * big, (cx + rx) * big, (cy + ry) * big], fill=(*skin, 255))
        dark = tuple(int(c * 0.86) for c in skin)
        d.chord([(cx - rx) * big, (cy - ry) * big, (cx + rx) * big, (cy + ry) * big], 20, 160, fill=(*dark, 255))
        d.arc([(cx - rx * 0.86) * big, (cy - ry * 0.75) * big, (cx + rx * 0.86) * big, (cy + ry * 0.62) * big], 15, 165, fill=(*line, 255), width=int(2.6 * big))
        im.alpha_composite(eye.rotate(tilt, center=(cx * big, cy * big), resample=Image.BICUBIC))
    save(name + '_lids', bleed(np.array(im.resize((shape[1], shape[0]), Image.LANCZOS)), solid=200))

lids('monkey', monkey.shape, [(205, 82, 15, 16, 0), (231, 80, 8, 13, 0)], (226, 158, 104))
lids('raccoon', raccoon.shape, [(214, 102, 27, 17, 0), (250, 90, 9, 12, 0)], (74, 58, 74), (20, 12, 22))
lids('boar', boar.shape, [(186, 85, 19, 15, 0), (217, 73, 10, 13, 0)], (168, 92, 52))

# ----------------------------------------------------------------------------------------------- toilets
ta = refine(cut('toilet_a'))
ta[-9:, :, 3] = 0                                   # the sliver of plank it stands on
save('potty_a', trim(ta))
sprite('potty_b', 'toilet_b')
sprite('potty_c', 'toilet_c')

for nm, eyes in (('potty_a', [(35, 30, 11.5, 13.5, 0), (59, 31, 13.5, 14, 0)]), ('potty_b', [(32, 30, 12, 14, 0), (56, 31, 13.5, 14, 0)]),
                 ('potty_c', [(32, 32, 12, 14, 0), (55, 32, 13.5, 14, 0)])):
    lids(nm, (manifest[nm]['h'], manifest[nm]['w']), eyes, (218, 203, 203))

# the Toilet King: the reference hides his base behind battlements, so a pedestal from a common toilet
# (same porcelain, same painter) is scaled up and set under the bowl
king = refine(cut('king'), keep=0.05)
kh, kw = king.shape[:2]
fade = np.clip((kh - 4 - np.arange(kh)) / 10.0, 0, 1)[:, None]
king[..., 3] = (king[..., 3] * fade).astype(np.uint8)
king[int(kh * 0.6):, int(kw * 0.88):, 3] = 0       # a rock spire of the castle that came along
king = trim(king)
potty = trim(refine(cut('toilet_b')))
ph, pw = potty.shape[:2]
base = potty[int(ph * 0.62):, :, :]                 # bowl underside and foot
bw = int(king.shape[1] * 0.4)
base = resize(base, bw, base.shape[0] * bw / base.shape[1])
canvas = np.zeros((king.shape[0] + int(base.shape[0] * 0.62), king.shape[1], 4), np.uint8)
bx = int(king.shape[1] * 0.445 - bw / 2)
canvas = paste(canvas, base, bx, canvas.shape[0] - base.shape[0])
canvas = paste(canvas, king, 0, 0)
save('king', trim(canvas))

# the toilet paper roll from the title art becomes Rollo; he borrows a toilet's face so he reads as one of them
roll = refine(cut('tp_roll'), keep=0.05)
rh, rw = roll.shape[:2]
roll = trim(roll[: int(rh * 0.5)])                  # the roll itself, without the loose tail
face_src = trim(refine(cut('toilet_c')))
fh, fw = face_src.shape[:2]
face = face_src[int(fh * 0.1): int(fh * 0.58), int(fw * 0.08): int(fw * 0.78)].copy()
fy, fx = np.mgrid[0:face.shape[0], 0:face.shape[1]]
oval = 1 - ((fx - face.shape[1] / 2) / (face.shape[1] / 2)) ** 2 - ((fy - face.shape[0] / 2) / (face.shape[0] / 2)) ** 2
face[..., 3] = (face[..., 3] * np.clip(oval * 3.2, 0, 1)).astype(np.uint8)
size = max(roll.shape[:2])
sq = np.zeros((size, size, 4), np.uint8)
sq = paste(sq, roll, (size - roll.shape[1]) // 2, (size - roll.shape[0]) // 2)
fw2 = int(size * 0.5)
face = resize(face, fw2, face.shape[0] * fw2 / face.shape[1])
sq = paste(sq, face, int(size * 0.44), int(size * 0.4))
sq = trim(sq)
rr = rounded(sq, sq.shape[1] * 0.3)[..., 3].astype(np.float32) / 255
sq[..., 3] = (sq[..., 3] * rr).astype(np.uint8)
save('rollo', bleed(sq))

# ----------------------------------------------------------------------------------------------- terds
poop = sprite('poop', 'ico_poop')
sprite('poop_fly')
sprite('runs', 'runs_fly', keep=0.002)
sprite('puke', 'puke_fly', keep=0.002)
sprite('spit', 'spit_fly', keep=0.002)
sprite('splat_runs', 'ico_runs', keep=0.002)
sprite('splat_puke', 'ico_puke', keep=0.002)
sprite('splat_spit', 'ico_spit_teal', keep=0.002)
# the two late-game terds are the same painted poop, recoloured: a rock-hard grey one and a stinking green one
save('dung', tint(poop, mul=(0.74, 0.74, 0.8), sat=0.28, add=(6, 4, 2)))
save('pie', tint(poop, mul=(0.62, 0.95, 0.38), sat=0.75, add=(10, 22, 0)))

# ----------------------------------------------------------------------------------------------- effects
for nm in ('puff', 'cloud_a'):
    if nm in meta_cuts:
        sprite(nm, keep=0.02)

# ----------------------------------------------------------------------------------------------- blocks
G = 'ref-gameplay'
crate = opaque('crate', G, [805, 719, 887, 784])
plank = opaque('plank', G, [921, 508, 1065, 532])
post = opaque('post', G, [890, 686, 923, 788])
ice = opaque('ice', G, [1002, 447, 1056, 505])
opaque('ice_tall', G, [837, 534, 892, 616])
# stone: a block of the castle wall, tiled 2 x 2 so one stone face fills a block, with a soft bevel
st = np.array(ref('ref-volcano').crop((562, 902, 668, 975))).astype(np.float32)
st = st.mean(axis=2, keepdims=True) * 0.45 + st * 0.55      # a little greyer, so it is not mistaken for the dark castle behind
st = st * 1.6 + 34
h, w = st.shape[:2]
yy, xx = np.mgrid[0:h, 0:w]
edge = np.minimum.reduce([xx, yy, w - 1 - xx, h - 1 - yy]).astype(np.float32)
st *= (0.5 + 0.5 * np.clip(edge / 6.0, 0, 1))[..., None]
st += (np.clip(1 - yy / 7.0, 0, 1) * np.clip(edge / 2.0, 0, 1) * 60)[..., None]
save('stone', st)

# crack overlays for damaged blocks and porcelain: jagged dark lines with a light lip, on transparent
def cracks(seed, size=128, count=5):
    rng = np.random.default_rng(seed)
    im = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    for _ in range(count):
        x, y = rng.uniform(0.15, 0.85, 2) * size
        ang = rng.uniform(0, np.pi * 2)
        pts = [(x, y)]
        for _ in range(int(rng.integers(4, 8))):
            ang += rng.uniform(-0.9, 0.9)
            step = rng.uniform(0.07, 0.16) * size
            x, y = x + np.cos(ang) * step, y + np.sin(ang) * step
            pts.append((x, y))
        d.line([(px + 1.5, py + 1.5) for px, py in pts], fill=(255, 255, 255, 110), width=2)
        d.line(pts, fill=(38, 20, 30, 215), width=3)
    return np.array(im)

save('cracks_1', cracks(7, count=3))
save('cracks_2', cracks(11, count=7))

# the explosive one: the reference crate painted red, with the toilet face so it still reads as an enemy
red = tint(np.dstack([crate, np.full(crate.shape[:2], 255, np.uint8)]), mul=(1.18, 0.42, 0.36), sat=1.1, add=(30, 0, 0))
red = resize(red, 110, 150)
red = rounded(red, 10)
f2 = resize(face, 84, face.shape[0] * 84 / face.shape[1])
red = paste(red, f2, 13, 44)
save('spritz', red)

# ----------------------------------------------------------------------------------------------- ground, liquid, plates
WORLDS = [
    # name, clean plate, strip box, feet row, fade rows, liquid (ref, box), plate anchor row, featured x
    ('lagoon', [108, 818, 384, 1010], 850, (822, 834), ('ref-gameplay', [470, 850, 680, 985]), 822, 430),
    ('snow', [150, 905, 372, 1090], 938, (908, 924), ('ref-snow', [420, 960, 600, 1090]), 892, 470),
    ('sewer', [20, 866, 396, 1080], 890, (866, 876), ('ref-sewer', [440, 930, 610, 1090]), 840, 420),
    ('volcano', [140, 874, 330, 1090], 896, (876, 888), ('ref-volcano', [395, 1006, 470, 1048]), 905, 600),
]
for i, (name, box, feet, (f0, f1), (lref, lbox), anchor, focus) in enumerate(WORLDS):
    clean = Image.open(os.path.join(PLATES, name + '_clean.png')).convert('RGB')
    strip = np.array(clean.crop(tuple(box)))
    rows = np.arange(box[1], box[3], dtype=np.float32)
    alpha = (np.clip((rows - f0) / max(1, f1 - f0), 0, 1) * 255).astype(np.uint8)
    strip = np.dstack([strip, np.repeat(alpha[:, None], strip.shape[1], 1)])
    strip = bleed(strip, solid=250)
    save(f'strip_{i}', strip, feet=(feet - box[1]) / (box[3] - box[1]))
    opaque(f'liquid_{i}', lref, lbox, quality=88)
    plate = Image.open(os.path.join(PLATES, name + '.png')).convert('RGB')
    save(f'plate_{i}', np.array(plate), quality=84, anchor=anchor / plate.height, focus=focus / plate.width)

# ----------------------------------------------------------------------------------------------- set pieces
import set_pieces
set_pieces.build(ref, cut, bleed, refine, trim, save, tint, resize, rounded, paste, PLATES)

# ----------------------------------------------------------------------------------------------- interface
sprite('btn_pause'); sprite('btn_back')
sprite('star'); sprite('monkey_head', keep=0.05); ring = sprite('poop_ring', keep=0.02)
set_pieces.gadgets(ref, bleed, trim, save, resize, ring)
sprite('logo', keep=0.01)
T = 'ref-title'
play = np.array(ref(T).crop((198, 988, 927, 1236)))


# The buttons overlap each other in the painting, so part of every purple rim is missing. The painted faces are kept
# and set into rims drawn in the same colours: light along the top, dark underneath.
def rim_mask(size, box, radius):
    big = 3
    im = Image.new('L', (size[0] * big, size[1] * big), 0)
    ImageDraw.Draw(im).rounded_rectangle([v * big for v in box], radius=radius * big, fill=255)
    return np.array(im.resize(size, Image.LANCZOS)).astype(np.float32) / 255


def set_in_rim(face, box, radius, grow, drop):
    """face: painted crop; box: the button's face in it (x0 y0 x1 y1); grow: rim width; drop: extra depth below."""
    x0, y0, x1, y1 = box
    w, h = int(x1 - x0 + 2 * grow + 4), int(y1 - y0 + 2 * grow + drop + 4)
    ox, oy = grow + 2 - x0, grow + 2 - y0
    outer = rim_mask((w, h), [2, 2, w - 3, h - 3], radius + grow)
    lip = rim_mask((w, h), [2 + grow * 0.22, 2 + grow * 0.2, w - 3 - grow * 0.22, h - 3 - grow * 0.2 - drop * 0.6], radius + grow * 0.8)
    well = rim_mask((w, h), [grow - 1, grow - 1, w - grow, h - grow - drop + 1], radius + 3)
    inner = rim_mask((w, h), [grow + 2, grow + 2, w - grow - 3, h - grow - drop - 3], radius)
    v = np.linspace(0, 1, h)[:, None, None]
    top, mid, low, ink = (np.array(c, np.float32) for c in ((168, 72, 138), (92, 32, 82), (52, 16, 50), (34, 10, 34)))
    body = np.where(v < 0.35, top + (mid - top) * (v / 0.35), mid + (low - mid) * ((v - 0.35) / 0.65))
    out = np.zeros((h, w, 3), np.float32) + ink
    out = out * (1 - lip[..., None]) + body * lip[..., None]
    out = out * (1 - well[..., None]) + ink * well[..., None]
    pic = np.zeros((h, w, 3), np.float32)
    fh, fw = face.shape[:2]
    sx0, sy0 = max(0, int(-ox)), max(0, int(-oy))
    ex, ey = min(fw, int(w - ox)), min(fh, int(h - oy))
    pic[int(sy0 + oy):int(ey + oy), int(sx0 + ox):int(ex + ox)] = face[sy0:ey, sx0:ex, :3]
    out = out * (1 - inner[..., None]) + pic * inner[..., None]
    return np.dstack([out, outer * 255]).clip(0, 255).astype(np.uint8)


save('btn_play', bleed(set_in_rim(play, (21, 16, 707, 216), 98, 19, 10)))
for nm, box in (('btn_trophy', (4, 15, 156, 156)), ('btn_map', (13, 16, 170, 157)), ('btn_gear', (6, 16, 163, 157))):
    # the box is measured on the trimmed cut, so go back to the painting through its trim
    c = refine(cut(nm)); ys, xs = np.where(c[..., 3] > 10); fx, fy = max(xs.min() - 1, 0), max(ys.min() - 1, 0)
    save(nm, bleed(set_in_rim(c[fy:, fx:], box, 71, 12, 7)))

# ammo tray tiles: found by colour (teal when idle, orange when selected), cut as rounded rectangles
def tiles(refname, y0, y1):
    img = np.array(ref(refname))[y0:y1]
    hsv = cv2.cvtColor(img, cv2.COLOR_RGB2HSV)
    found = []
    for state, lo, hi in (('off', (80, 120, 90), (98, 255, 255)), ('on', (5, 170, 170), (22, 255, 255))):
        m = cv2.inRange(hsv, np.array(lo), np.array(hi))
        m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
        n, _, stats, _ = cv2.connectedComponentsWithStats(m, 8)
        for i in range(1, n):
            x, y, w, h, area = stats[i]
            if area > 25000 and w > 200 and h > 200:
                found.append((x, state, (x, y + y0, x + w, y + y0 + h)))
    return [(s, b) for _, s, b in sorted(found)]

KINDS = ['poop', 'runs', 'puke', 'spit']
for refname, y0, y1 in (('ref-gameplay', 1030, 1310), ('ref-volcano', 1095, 1370), ('ref-sewer', 1095, 1375), ('ref-snow', 1095, 1375)):
    for k, (state, (x0, ty0, x1, ty1)) in enumerate(tiles(refname, y0, y1)):
        name = f'tile_{KINDS[k]}_{state}'
        if name in manifest:
            continue
        pad = 7 if state == 'off' else 2
        arr = np.array(ref(refname).crop((x0 - pad, ty0 - pad, x1 + pad, ty1 + pad)))
        save(name, rounded(arr, arr.shape[1] * 0.17), quality=88)

# ----------------------------------------------------------------------------------------------- title art, blank tiles
def inpaint(cache, img, mask):
    path = os.path.join(LAB, cache + '.png')
    if os.path.exists(path):
        return np.array(Image.open(path).convert('RGB'))
    from simple_lama_inpainting import SimpleLama
    global _lama
    try: _lama
    except NameError: _lama = SimpleLama()
    out = np.array(_lama(Image.fromarray(img), Image.fromarray(mask)).crop((0, 0, img.shape[1], img.shape[0])))
    Image.fromarray(out).save(path)
    return out

# title: the logo and the buttons become live layers, so they are taken off the painting; the water at the
# bottom is then stretched downward (nearer water, bigger ripples) so the art fills a tall phone screen
title = np.array(ref(T))
mask = np.zeros(title.shape[:2], np.uint8)
lm = meta_cuts['logo']; lx0, ly0, lx1, ly1 = lm['box']
la = np.array(Image.open(os.path.join(CUTS, 'alpha', 'logo.png')).convert('L'))
mask[ly0:ly1, lx0:lx1] = cv2.dilate((la > 20).astype(np.uint8) * 255, np.ones((21, 21), np.uint8))
for x0, y0, x1, y1 in ([184, 974, 942, 1252], [228, 1206, 448, 1386], [452, 1206, 674, 1386], [680, 1206, 900, 1386]):
    mask[y0:y1, x0:x1] = 255
bg = inpaint('title_bg_clean', title, mask)
split = 1040
water = Image.fromarray(bg[split:]).resize((bg.shape[1], int((bg.shape[0] - split) * 2.9)), Image.BICUBIC)
tall = np.concatenate([bg[:split], np.array(water)], 0)
save('title_bg', tall, quality=84, art=split / tall.shape[0])

# blank tray tiles for the two extra terds (icon and label come from the page)
for state, (refname, k) in (('off', ('ref-gameplay', 1)), ('on', ('ref-gameplay', 0))):
    (st_, (x0, ty0, x1, ty1)) = tiles(refname, 1030, 1310)[k]
    pad = 7 if state == 'off' else 2
    arr = np.array(ref(refname).crop((x0 - pad, ty0 - pad, x1 + pad, ty1 + pad)))
    m = np.zeros(arr.shape[:2], np.uint8)
    m[int(arr.shape[0] * 0.09): int(arr.shape[0] * 0.92), int(arr.shape[1] * 0.1): int(arr.shape[1] * 0.9)] = 255
    blank = inpaint(f'tile_blank_{state}', arr, m)
    save(f'tile_blank_{state}', rounded(blank, blank.shape[1] * 0.17), quality=88)

import storm
storm.build(ref, save, trim, bleed, manifest, OUT, PLATES)

json.dump(manifest, open(os.path.join(OUT, 'manifest.json'), 'w'), indent=1)
total = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT) if f.endswith('.webp'))
print(f'{len(manifest)} sprites, {total / 1024:.0f} KB')

# contact sheet for review
names = [n for n in manifest if not n.startswith('plate_')]
cell, cols = 220, 8
rows = (len(names) + cols - 1) // cols
sheet = Image.new('RGB', (cols * cell, rows * cell), (40, 40, 40))
for i, n in enumerate(names):
    im = Image.open(os.path.join(OUT, n + '.webp')).convert('RGBA')
    im.thumbnail((cell - 14, cell - 30))
    bg = Image.new('RGBA', (cell, cell), (70, 160, 110, 255) if (i + i // cols) % 2 else (150, 80, 150, 255))
    bg.alpha_composite(im, ((cell - im.width) // 2, (cell - 20 - im.height) // 2))
    ImageDraw.Draw(bg).text((4, cell - 16), f'{n} {manifest[n]["w"]}x{manifest[n]["h"]}', fill=(255, 255, 255, 255))
    sheet.paste(bg.convert('RGB'), ((i % cols) * cell, (i // cols) * cell))
sheet.save(os.path.join(LAB, 'assets_sheet.png'))
