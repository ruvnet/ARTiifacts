"""World 4, "Stormwater Park": the title painting's water park in a thunderstorm at dusk. Everything is cut or
graded from the reference paintings. Called by build_assets.py, after the title art and world 0's set pieces."""
import os
import numpy as np, cv2
from PIL import Image

W, H = 1134, 1096            # the plate's size, like the other worlds'
HORIZON = 790                # the far sea's edge
ANCHOR = 890                 # the waterline behind the play area
FOCUS = 760                  # keeps the big toilet tower and the volcano on a narrow screen
FALLS = [(912, 226, 978, 374), (898, 402, 984, 606), (274, 438, 308, 500)]     # waterfalls, never mistaken for sky
OPEN_MIDDLE = [(365, 0), (850, 0), (835, 150), (850, 400), (835, 520), (850, 600), (900, 660), (900, 758), (370, 758), (385, 560), (345, 420), (365, 250)]
# outlines, on the title painting, of everything that is not scenery: llama and spit, monkey and poop, raccoon, paper
ANIMALS = [
    [(0, 585), (55, 590), (70, 520), (75, 430), (135, 430), (170, 490), (195, 425), (250, 440), (262, 540), (290, 560),
     (295, 700), (320, 730), (380, 800), (400, 900), (0, 900)],
    [(215, 900), (215, 800), (265, 690), (325, 610), (330, 520), (370, 440), (420, 395), (560, 390), (630, 470),
     (735, 505), (740, 470), (790, 425), (880, 430), (950, 510), (955, 625), (880, 670), (830, 690), (780, 900)],
    [(720, 900), (720, 760), (850, 640), (940, 625), (1070, 660), (1085, 780), (1110, 800), (1110, 900)],
    [(1005, 595), (1135, 590), (1135, 705), (1005, 705)],
]


def smooth(x, lo, hi):
    t = np.clip((x - lo) / float(hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def luma(rgb):
    return rgb[..., :3].astype(np.float32) @ np.array([0.3, 0.59, 0.11], np.float32)


def over(base, rgb, alpha, x=0, y=0):
    """Composites float `rgb` with `alpha` (0..1) onto `base` in place at (x, y), clipped to the base."""
    h, w = alpha.shape
    x0, y0, x1, y1 = max(x, 0), max(y, 0), min(x + w, base.shape[1]), min(y + h, base.shape[0])
    a = alpha[y0 - y:y1 - y, x0 - x:x1 - x, None]
    base[y0:y1, x0:x1] = base[y0:y1, x0:x1] * (1 - a) + rgb[y0 - y:y1 - y, x0 - x:x1 - x] * a


# ----------------------------------------------------------------------------------------------- the clean plate
def far_sea(title):
    """The title's foreground water laid out as a sea: small ripples at the horizon, larger ones nearer."""
    patch = title[1150:1386, 955:1135].astype(np.float32)
    rows = H - HORIZON
    t = (np.arange(rows, dtype=np.float32) + 0.5) / rows
    zoom = 0.22 + 0.78 * t
    xx = (np.arange(W, dtype=np.float32)[None, :] - W / 2) / zoom[:, None]
    yy = np.repeat((np.sqrt(t) * 470)[:, None], W, 1).astype(np.float32)
    lay = lambda x, y: cv2.remap(patch, x.astype(np.float32), y.astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
    sea = lay(xx, yy) * 0.6 + lay(xx * 0.63 + 311, yy * 0.81 + 67) * 0.4         # two scales break the mirroring
    sea = sea * 0.62 + sea.mean(axis=(0, 1)) * 0.38
    haze = (1 - smooth(t, 0.0, 0.45))[:, None, None] * 0.7
    return sea * (1 - haze) + np.array([120, 185, 195], np.float32) * haze


def inpainted(cache, image):
    """The painting above the waterline without its cast; the sea is laid first so the fill has a floor."""
    if os.path.exists(cache):
        return np.array(Image.open(cache).convert('RGB'))
    from simple_lama_inpainting import SimpleLama
    mask = np.zeros(image.shape[:2], np.uint8)
    for poly in ANIMALS:
        cv2.fillPoly(mask, [np.array(poly, np.int32)], 255)
    mask = cv2.dilate(mask, np.ones((17, 17), np.uint8))
    mask[HORIZON + 40:] = 0
    out = SimpleLama()(Image.fromarray(image), Image.fromarray(mask)).crop((0, 0, image.shape[1], image.shape[0]))
    out.save(cache)
    return np.array(out)


def sky_key(rgb, low, high):
    """Alpha of what stands in front of a clear painted sky: distance from the sky colour of each row."""
    f = rgb.astype(np.float32)
    edges = np.concatenate([f[:, :6], f[:, -6:]], axis=1)
    sky = cv2.GaussianBlur(np.median(edges, axis=1)[:, None, :], (1, 31), 0)
    return smooth(np.linalg.norm(f - sky, axis=2), low, high)


def shore(lagoon):
    """The lagoon's far shore: palms, green hills and beach, cut from its sky."""
    crop = lagoon[655:792, 598:815].astype(np.float32)
    a = sky_key(lagoon[655:792, 598:815], 38, 80)
    rows = np.arange(crop.shape[0], dtype=np.float32)[:, None]
    a = np.where(rows > 95, 1.0, a) * smooth(rows, 22, 62)
    a *= 1 - smooth(rows, 122, 137)
    cols = np.arange(crop.shape[1], dtype=np.float32)[None, :]
    return crop, a * smooth(cols, 0, 34) * (1 - smooth(cols, 184, 216))


def volcano(title):
    """The title's far volcano with its smoke and rock pinnacles, to stand on the new horizon."""
    crop = title[378:522, 622:802].astype(np.float32)
    yy, xx = np.mgrid[0:crop.shape[0], 0:crop.shape[1]].astype(np.float32)
    outline = [(0, 82), (22, 58), (48, 78), (70, 52), (60, 12), (96, 4), (140, 30), (132, 56), (148, 96), (158, 144), (0, 144)]
    m = np.zeros(crop.shape[:2], np.uint8)
    cv2.fillPoly(m, [np.array(outline, np.int32)], 255)
    a = cv2.GaussianBlur(m, (0, 0), 3) / 255.0
    a *= 1 - smooth(crop[..., 1] - crop[..., 0], 45, 90) * (yy < 100)        # the daylight sky around the smoke
    return crop, a * (1 - smooth(yy, 112, 142)) * smooth(xx, 0, 16) * (1 - smooth(xx, 138, 158))


def scaled(crop, a, zoom, flip=False):
    size = (int(crop.shape[1] * zoom), int(crop.shape[0] * zoom))
    c, m = cv2.resize(crop, size, interpolation=cv2.INTER_CUBIC), cv2.resize(a.astype(np.float32), size)
    return (c[:, ::-1], m[:, ::-1]) if flip else (c, m)


def place(base, used, c, m, x, y):
    """over(), remembering where scenery now stands so that the sky is not painted across it."""
    over(base, c, m, x, y)
    over(used, np.ones(m.shape + (1,), np.float32), m, x, y)


def distant_islands(base, used, title, lagoon):
    """Hides the soft inpainting behind a volcano island and layers of shore standing on the horizon."""
    crop, a = volcano(title)
    c, m = scaled(crop, a, 1.55)
    place(base, used, c, m, 430, HORIZON - int(c.shape[0]) - 8)
    crop, a = shore(lagoon)
    foot = lambda img: HORIZON + 14 - img.shape[0]
    for x, zoom, flip in ((250, 1.25, True), (500, 1.05, False), (690, 1.3, True)):
        c, m = scaled(crop, a, zoom, flip)
        place(base, used, c, m, x, foot(c))


def near_banks(base, used, lagoon):
    """Two nearer jungle banks at the sides, where the cast had covered the bases of the towers."""
    crop, a = shore(lagoon)
    for x, y, zoom, flip in ((-60, 505, 2.0, True), (40, 575, 1.7, False), (-130, 600, 2.3, False), (-50, 650, 1.9, True),
                              (840, 615, 1.6, True), (900, 635, 1.9, False)):
        c, m = scaled(crop, a, zoom, flip)
        place(base, used, c, m, x, y)


def day_plate(title, lagoon, cache):
    """The empty water park in daylight."""
    sea = far_sea(title)
    pre = np.zeros((H, W, 3), np.float32)
    pre[:HORIZON] = title[:HORIZON, :W]
    pre[HORIZON:] = sea
    base = inpainted(cache, pre.clip(0, 255).astype(np.uint8)).astype(np.float32)
    ramp = smooth(np.arange(H, dtype=np.float32), HORIZON - 4, HORIZON + 8)[HORIZON - 4:, None]
    over(base, pre[HORIZON - 4:], np.repeat(ramp, W, 1), 0, HORIZON - 4)
    used = np.zeros((H, W, 1), np.float32)
    distant_islands(base, used, title, lagoon)
    near_banks(base, used, lagoon)
    return base, used


# ----------------------------------------------------------------------------------------------- storm
def open_sky(day):
    """Where the plate shows sky: smooth cyan joined to the top edge, and the painting's small white clouds."""
    img = day.clip(0, 255).astype(np.uint8)
    hsv = cv2.cvtColor(img, cv2.COLOR_RGB2HSV)
    cyan = ((hsv[..., 0] > 78) & (hsv[..., 0] < 104) & (hsv[..., 2] > 170) & (hsv[..., 1] > 30)).astype(np.uint8)
    cyan[HORIZON - 30:] = 0
    for x0, y0, x1, y1 in ((812, 14, 1004, 112), (298, 378, 368, 418)):     # the painting's own white clouds
        cyan[y0:y1, x0:x1] |= ((hsv[y0:y1, x0:x1, 1] < 80) | (hsv[y0:y1, x0:x1, 0] > 78)).astype(np.uint8)
    cyan[945:, :] = 0
    cv2.ellipse(cyan, (1009, 142), (71, 75), 0, 0, 360, 0, -1)              # the big toilet's lid
    for x0, y0, x1, y1 in FALLS:
        cyan[y0 - 8:y1 + 8, x0 - 6:x1 + 6] = 0
    cv2.fillPoly(cyan, [np.array(OPEN_MIDDLE, np.int32)], 1)                # nothing real stands here
    n, labels = cv2.connectedComponents(cyan, 8)
    top = np.unique(labels[0:4])
    sky = np.isin(labels, top[top > 0]).astype(np.uint8) * 255
    sky = cv2.morphologyEx(sky, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    return cv2.GaussianBlur(sky, (5, 5), 0).astype(np.float32) / 255


def dusk_sky():
    rows = np.arange(H, dtype=np.float32)
    t = smooth(rows, 60, HORIZON)[:, None, None]
    top, low = np.array([42, 54, 71], np.float32), np.array([110, 143, 150], np.float32)
    return np.repeat(top + (low - top) * t, W, 1)


def puffs(lagoon):
    """The lagoon's two clouds as (alpha, shade) pairs, faded where the crop cuts them."""
    out = []
    for (x0, y0, x1, y1), right in (((268, 170, 462, 298), 10), ((1062, 186, 1196, 284), 70)):
        crop = lagoon[y0:y1, x0:x1].astype(np.float32)
        red = crop[..., 0]
        sky = np.percentile(red, 12)
        a = smooth(red, sky + 22, sky + 110)
        a = cv2.morphologyEx(a.astype(np.float32), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        yy, xx = np.mgrid[0:a.shape[0], 0:a.shape[1]].astype(np.float32)
        a *= smooth(xx, 0, 14) * smooth(a.shape[1] - 1 - xx, 0, right)
        a *= smooth(yy, 0, 9) * smooth(a.shape[0] - 1 - yy, 0, 14)
        out.append((a, smooth(luma(crop), 150, 250)))
    return out


def cloud_mass(size, lumps, shapes):
    """Lumps of (puff, x, y, zoom, flip) joined into one dark cloud with a lighter upper rim: rgb, alpha."""
    w, h = size
    alpha, shade = np.zeros((h, w), np.float32), np.zeros((h, w, 1), np.float32)
    for k, x, y, zoom, flip in lumps:
        a, s = shapes[k]
        s, a = scaled(s.astype(np.float32), a, zoom, flip)
        over(shade, s[..., None], a, x, y)
        over(alpha[..., None], np.ones(a.shape + (1,), np.float32), a, x, y)
    lifted = np.zeros_like(alpha)
    lifted[11:] = alpha[:-11]
    rim = cv2.GaussianBlur(np.clip(alpha - lifted, 0, 1), (0, 0), 3)[..., None]
    body, light = np.array([30, 38, 54], np.float32), np.array([66, 80, 102], np.float32)
    rgb = body + (light - body) * np.clip(shade - 0.25, 0, 1)
    rgb += (np.array([118, 140, 160], np.float32) - rgb) * rim * 0.75
    return rgb, alpha


BANK = [  # clouds across the top third: puff, x, y, zoom, mirrored
    (0, -90, 150, 1.9, False), (0, 200, 190, 1.5, False), (1, 420, 120, 2.0, False), (0, 640, 200, 1.7, True),
    (0, 880, 150, 1.8, True), (1, -60, -20, 2.3, True), (0, 150, -50, 2.4, False), (0, 520, -40, 2.5, True),
    (0, 830, -60, 2.3, True), (1, 330, 40, 2.1, True), (1, 720, 50, 2.0, False), (0, 40, 70, 1.7, True),
    (1, 300, 330, 0.9, False), (0, 690, 345, 0.8, False),
]


def graded(rgb, mul, sat, keep_warm=0.0, lift=(4, 8, 14)):
    """Cooler, dimmer, less saturated; orange keeps more of itself by `keep_warm`."""
    f = rgb[..., :3].astype(np.float32)
    hsv = cv2.cvtColor(f.clip(0, 255).astype(np.uint8), cv2.COLOR_RGB2HSV).astype(np.float32)
    warm = (smooth(hsv[..., 1], 130, 190) * (1 - smooth(hsv[..., 0], 18, 28)))[..., None] * keep_warm
    grey = luma(f)[..., None]
    out = (grey + (f - grey) * sat) * np.array(mul, np.float32) + np.array(lift, np.float32)
    kept = (grey + (f - grey) * 0.95) * np.array([0.86, 0.74, 0.7], np.float32)
    return out * (1 - warm) + kept * warm


def storm_plate(day, used, shapes):
    park = graded(day, (0.47, 0.56, 0.66), 0.74, keep_warm=0.85)
    white = smooth(luma(day), 175, 235)[..., None] * smooth(-(day[..., 2] - day[..., 0]), -55, -15)[..., None]
    park += white * np.array([20, 22, 24], np.float32)                    # the towers stay readable
    far = smooth(np.arange(H, dtype=np.float32), 420, HORIZON)[:, None] * (1 - smooth(np.arange(H), HORIZON, HORIZON + 60))[:, None]
    mist = (far * np.repeat((1 - smooth(np.abs(np.arange(W) - 570), 230, 330))[None], H, 0))[..., None] * 0.3
    park = park * (1 - mist) + np.array([96, 126, 136], np.float32) * mist
    sky = dusk_sky()
    rgb, alpha = cloud_mass((W, H), BANK, shapes)
    over(sky, rgb, alpha * 0.93)
    a = open_sky(day)[..., None] * (1 - used)
    return (park * (1 - a) + sky * a).clip(0, 255).astype(np.uint8)


# ----------------------------------------------------------------------------------------------- tiles and pieces
def recolour(rgb, stops):
    """Maps brightness onto a ramp of (level, colour) stops."""
    y = luma(rgb)
    levels = [s[0] for s in stops]
    return np.stack([np.interp(y, levels, [s[1][c] for s in stops]) for c in range(3)], axis=-1)


def liquid(title):
    crop = title[1232:1372, 942:1132].astype(np.float32)
    lo, mid, hi = np.percentile(luma(crop), (8, 55, 86))
    out = recolour(crop, [(lo, (31, 76, 85)), (mid, (40, 95, 104)), (hi, (52, 118, 126)), (224, (84, 146, 154)), (252, (190, 220, 224))])
    return out.clip(0, 255).astype(np.uint8)


def jet(title):
    strip = title[424:500, 909:973].astype(np.float32)
    lo, mid = np.percentile(luma(strip), (5, 50))
    out = recolour(strip, [(lo, (52, 112, 124)), (mid, (86, 154, 164)), (215, (150, 204, 210)), (252, (232, 246, 248))])
    h, w = out.shape[:2]
    u = np.abs((np.arange(w) + 0.5) / w - 0.5) * 2
    a = np.broadcast_to(smooth(1 - u, 0, 0.3)[None, :] * 255, (h, w))
    return np.dstack([out, a]).clip(0, 255).astype(np.uint8)


def wet(rgba):
    """World 0's ground after rain: darker, cooler, with a cold sheen where the light catches it."""
    out = graded(rgba, (0.53, 0.64, 0.74), 0.82, keep_warm=0.25, lift=(3, 7, 13))
    y = luma(rgba)
    detail = y - cv2.GaussianBlur(y, (0, 0), 3)
    sheen = (smooth(detail, 8, 36) * smooth(y, 90, 180))[..., None]
    out += sheen * np.array([42, 62, 80], np.float32)
    return np.dstack([out.clip(0, 255), rgba[..., 3]]).astype(np.uint8)


def dark_cloud(shapes):
    lumps = [(0, 4, 34, 0.95, False), (0, 122, 40, 0.9, True), (0, 70, 10, 1.1, False), (1, 24, 62, 0.95, True), (0, 118, 68, 0.75, False)]
    rgb, a = cloud_mass((324, 180), lumps, shapes)
    a = cv2.GaussianBlur(a, (0, 0), 1.6) * 0.96
    return np.dstack([rgb, a * 255]).clip(0, 255).astype(np.uint8)


def build(ref, save, trim, bleed, manifest, out_dir, plates_dir):
    title = np.array(ref('ref-title'))
    lagoon = np.array(Image.open(os.path.join(plates_dir, 'lagoon_clean.png')).convert('RGB'))
    shapes = puffs(lagoon)
    day, used = day_plate(np.array(Image.open(os.path.join(plates_dir, '..', 'title_bg_clean.png')).convert('RGB')), lagoon,
                    os.path.join(plates_dir, 'storm_clean.png'))
    save('plate_4', storm_plate(day, used, shapes), quality=84, anchor=ANCHOR / H, focus=FOCUS / W)
    save('liquid_4', liquid(title), quality=88)
    save('jet_4', jet(title), quality=86)
    save('cloud_dark', trim(bleed(dark_cloud(shapes), solid=200)))
    for kind, quality in (('cliff', 90), ('isle', 90), ('strip', 90)):
        src = np.array(Image.open(os.path.join(out_dir, f'{kind}_0.webp')).convert('RGBA'))
        info = {k: v for k, v in manifest[f'{kind}_0'].items() if k not in ('w', 'h')}
        save(f'{kind}_4', wet(src), quality=quality, **info)
