"""Set pieces cut from the reference paintings: cliffs, islands, the Ferris wheel, the cable car, castle dressing,
ice shards, TNT. Called by build_assets.py, which passes its helpers in."""
import os
import numpy as np, cv2
from PIL import Image

PX = 90.0                      # painting pixels per world unit for cliffs and islands
FEET = (850, 938, 890, 896)    # the row the cast stands on
CLIFFS = {                     # outlines on the clean plates, tightened to the paint by GrabCut
    0: ('lagoon', [(0, 826), (60, 824), (150, 828), (250, 826), (335, 832), (350, 822), (400, 817), (437, 842), (453, 866), (447, 893),
                   (430, 903), (426, 925), (414, 958), (418, 966), (433, 990), (424, 1008), (455, 1000), (492, 984), (482, 1005), (532, 1012), (500, 1028), (0, 1028)]),
    1: ('snow', [(0, 952), (110, 950), (150, 926), (230, 924), (300, 926), (360, 930), (391, 941), (399, 960), (400, 985), (390, 1030),
                 (384, 1052), (410, 1052), (424, 1078), (424, 1092), (0, 1092)]),
    2: ('sewer', [(0, 872), (150, 868), (300, 872), (380, 878), (420, 890), (428, 905), (428, 962), (416, 976), (411, 985), (410, 1066),
                  (440, 1076), (448, 1094), (0, 1094)]),
    3: ('volcano', [(0, 884), (100, 890), (150, 880), (250, 880), (315, 876), (345, 890), (365, 882), (426, 898), (429, 930), (414, 962),
                    (398, 988), (372, 1000), (362, 1040), (356, 1090), (0, 1090)]),
}


def polygon_mask(shape, pts, blur=3):
    m = np.zeros(shape[:2], np.uint8)
    cv2.fillPoly(m, [np.array(pts, np.int32)], 255, cv2.LINE_AA)
    return cv2.GaussianBlur(m, (blur, blur), 0) if blur else m


def snug(rgb, pts, band=9):
    """The polygon, with its edge moved onto the painted outline within `band` pixels."""
    m = polygon_mask(rgb.shape, pts, 0)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * band + 1,) * 2)
    sure, maybe = cv2.erode(m, k), cv2.dilate(m, k)
    g = np.where(sure > 127, cv2.GC_FGD, np.where(m > 127, cv2.GC_PR_FGD, np.where(maybe > 127, cv2.GC_PR_BGD, cv2.GC_BGD))).astype(np.uint8)
    # the crop's own border cannot be eroded away: what touches it stays
    cv2.grabCut(cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR), g, None, np.zeros((1, 65)), np.zeros((1, 65)), 4, cv2.GC_INIT_WITH_MASK)
    out = np.where((g == cv2.GC_FGD) | (g == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)
    out = cv2.morphologyEx(out, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    return cv2.GaussianBlur(cv2.erode(out, np.ones((3, 3), np.uint8)), (3, 3), 0)


def rotate(rgba, degrees, scale=1.0):
    """Turns counter-clockwise on a canvas that fits."""
    pre = rgba.astype(np.float32)
    pre[..., :3] *= pre[..., 3:] / 255
    h, w = rgba.shape[:2]
    m = cv2.getRotationMatrix2D((w / 2, h / 2), degrees, scale)
    c, s = abs(m[0, 0]), abs(m[0, 1])
    W, H = int(h * s + w * c) + 2, int(h * c + w * s) + 2
    m[0, 2] += W / 2 - w / 2; m[1, 2] += H / 2 - h / 2
    out = cv2.warpAffine(pre, m, (W, H), flags=cv2.INTER_CUBIC)
    a = out[..., 3:].clip(0, 255)
    out[..., :3] = np.where(a > 1, out[..., :3] * 255 / np.maximum(a, 1), 0)
    out[..., 3:] = a
    return out.clip(0, 255).astype(np.uint8)


def build(ref, cut, bleed, refine, trim, save, tint, resize, rounded, paste, plates_dir):
    # ---- cliffs and the islands made of them
    for i, (name, pts) in CLIFFS.items():
        plate = np.array(Image.open(os.path.join(plates_dir, name + '_clean.png')).convert('RGB'))
        x1 = max(p[0] for p in pts) + 8
        y0, y1 = min(p[1] for p in pts) - 6, max(p[1] for p in pts)
        crop = plate[y0:y1, 0:x1].copy()
        a = snug(crop, [(x, y - y0) for x, y in pts])
        if i == 0:                                                         # sea showing between the leaves
            c = crop.astype(np.int16)
            sea_px = (c[..., 2] > c[..., 0] + 40) & (c[..., 1] > c[..., 0] + 30)
            a = np.where(cv2.dilate(sea_px.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0, 0, a).astype(np.uint8)
        sea = np.dstack([crop, a])
        sea = bleed(sea)
        feet = (FEET[i] - y0) / (y1 - y0)
        # where the walkable top ends, measured at the feet line
        edge = {0: 440, 1: 392, 2: 424, 3: 424}[i]
        save(f'cliff_{i}', sea, quality=90, feet=feet, edge=edge / x1, unit=PX)
        take = {0: 300, 1: 240, 2: 306, 3: 278}[i]                       # the right end, and itself mirrored
        right = sea[:, x1 - take:]
        blend = 26
        half = np.concatenate([right[:, ::-1], right[:, blend:]], axis=1)
        for k in range(blend):                                            # a soft join in the middle
            t = k / blend
            half[:, take - blend + k] = (right[:, ::-1][:, take - blend + k] * (1 - t) + right[:, k] * t).astype(np.uint8)
        save(f'isle_{i}', bleed(half), quality=90, feet=feet, edge=(x1 - edge) / half.shape[1], unit=PX)

    # ---- the Ferris wheel
    sewer = np.array(ref('ref-sewer'))
    cx, cy = 879.0, 543.0
    # the rim: a clean arc with two bulbs, unrolled and repeated all the way round
    R, n = 512, 2048
    ang0, step = np.deg2rad(2.4), np.deg2rad(20.0)                         # clockwise from the right, two bulbs long
    yy, xx = np.mgrid[0:R, 0:R].astype(np.float32)
    dx, dy = xx - R / 2 + 0.5, yy - R / 2 + 0.5
    r, th = np.hypot(dx, dy), np.arctan2(dy, dx)
    r_in, r_out = 204.0, 238.0
    scale = (R / 2 - 4) / r_out                                            # rim outer edge touches the sprite's edge
    rp = r / scale
    def sample(phase):
        # local angle inside the clean arc; the ring drifts outward a little along it, as painted
        t = np.mod(th + phase, step)
        a = ang0 + t
        rr = rp + 1.2 * np.rad2deg(t) / 5 - 2
        return cv2.remap(sewer, (cx + rr * np.cos(a)).astype(np.float32), (cy + rr * np.sin(a)).astype(np.float32), cv2.INTER_CUBIC), t
    one, t = sample(0.0)
    edge = 0.12
    w = np.clip(np.minimum(t, step - t) / (step * edge), 0, 1)[..., None]
    two, _ = sample(step / 2)                                              # hides the seam under the arc's own middle
    rim = (one * w + two * (1 - w)).astype(np.uint8)
    a = np.clip((rp - r_in) * scale + 0.5, 0, 1) * np.clip((r_out - rp) * scale + 0.5, 0, 1)
    wheel = np.dstack([rim, (a * 255).astype(np.uint8)])
    # six spokes from one clean one: hub end (851, 487), rim end (806, 377)
    p0, p1, half_w = np.array([852.0, 489.0]), np.array([804.0, 372.0]), 17.0
    axis = (p1 - p0) / np.linalg.norm(p1 - p0); side = np.array([-axis[1], axis[0]]); length = np.linalg.norm(p1 - p0)
    base = np.array(wheel)
    under = np.zeros_like(base)
    for k in range(6):
        ang = np.deg2rad(30 + 60 * k)
        u = (dx * np.cos(ang) + dy * np.sin(ang)) / scale - 50.0           # along the spoke from the hub's rim
        v = (-dx * np.sin(ang) + dy * np.cos(ang)) / scale
        s = np.clip(u / (r_in + 10 - 50.0), 0, 1) * length
        v = v + 1.5
        px = p0[0] + axis[0] * s + side[0] * v; py = p0[1] + axis[1] * s + side[1] * v
        col = cv2.remap(sewer, px.astype(np.float32), py.astype(np.float32), cv2.INTER_CUBIC)
        wood = col[..., 0].astype(np.int16) > col[..., 2].astype(np.int16) + 6
        m = wood * np.clip((half_w - 3.5 - np.abs(v - 1.5)) * scale + 0.5, 0, 1) * ((u > -14) & (u < r_in + 10 - 50.0))
        under = np.where(m[..., None] > 0, np.dstack([col, (m * 255).astype(np.uint8)]), under)
    top = base[..., 3:].astype(np.float32) / 255
    ua = under[..., 3:].astype(np.float32) / 255
    oa = top + ua * (1 - top)
    rgb = (base[..., :3] * top + under[..., :3] * ua * (1 - top)) / np.maximum(oa, 1e-3)
    wheel = np.dstack([rgb, oa * 255]).clip(0, 255).astype(np.uint8)
    save('wheel', bleed(wheel), quality=88, rim=(r_in + r_out) / 2 / r_out * (R / 2 - 4) / R)
    # the hub with its golden poop stays upright while the wheel turns
    box = (816, 480, 942, 606)
    hub = np.array(ref('ref-sewer').crop(box))
    m = np.zeros(hub.shape[:2], np.uint8)
    cv2.circle(m, (int((cx - box[0]) * 16), int((cy + 0.5 - box[1]) * 16)), int(60.0 * 16), 255, -1, cv2.LINE_AA, 4)
    save('wheel_hub', bleed(np.dstack([hub, m])))
    # one leg; the other is its mirror image
    leg_pts = [(838, 604), (866, 600), (864, 612), (760, 812), (767, 822), (770, 857), (688, 857), (707, 822), (718, 819)]
    lx0, ly0 = 684, 596
    leg = np.array(ref('ref-sewer').crop((lx0, ly0, 872, 860)))
    save('wheel_leg', trim(bleed(np.dstack([leg, polygon_mask(leg.shape, [(x - lx0, y - ly0) for x, y in leg_pts])]))), unit=95)
    # the basket's front, cut below its passenger, with both handles
    bx0, by0 = 808, 742
    bucket = np.array(ref('ref-sewer').crop((bx0, by0, 932, 838)))
    pts = [(811, 748), (816, 745), (823, 751), (828, 786), (830, 786), (909, 786), (914, 752), (921, 747), (927, 751), (925, 786),
           (926, 798), (921, 826), (905, 834), (870, 836), (832, 834), (816, 826), (811, 799), (812, 788)]
    bm = polygon_mask(bucket.shape, [(x - bx0, y - by0) for x, y in pts])
    c = bucket.astype(np.int16)
    bm = np.where(cv2.dilate(((c[..., 1] > c[..., 0] + 25) & (c[..., 2] > c[..., 0] + 25)).astype(np.uint8), np.ones((3, 3), np.uint8)) > 0, 0, bm).astype(np.uint8)
    save('bucket', bleed(np.dstack([bucket, bm])), unit=95)

    # ---- the cable car: levelled, without its cable and the ice below it
    cab = cut('cabin')
    ox, oy = 715, 220
    pts = [(560 / 1.0, 0)]
    g = lambda X, Y: (560 + X / 1.4 - ox, 200 + Y / 1.4 - oy)
    outline = [g(*p) for p in [(300, 214), (308, 180), (335, 166), (440, 172), (460, 184), (458, 160), (478, 152), (476, 128), (424, 116), (405, 96), (405, 60),
                               (430, 36), (500, 48), (582, 74), (602, 96), (600, 130), (580, 152), (548, 146), (530, 136), (518, 142), (522, 168), (580, 214),
                               (660, 234), (705, 266), (736, 330), (728, 362), (712, 420), (680, 500), (678, 526), (640, 582), (610, 636), (596, 632), (586, 592),
                               (572, 616), (560, 616), (552, 574), (486, 556), (420, 534), (356, 510), (300, 484), (288, 480), (272, 548), (262, 486), (250, 470), (243, 512), (234, 456),
                               (222, 430), (234, 372), (246, 340)]]
    m = polygon_mask(cab.shape, outline, 3)
    cab[..., 3] = np.minimum(cab[..., 3], m)
    cab = trim(rotate(refine(cab, keep=0.02), 15.5))
    save('cabin', cab, quality=92)
    pillar = np.array(ref('ref-snow').crop((790, 738, 868, 892)))          # the solid lower half of the ice pillar
    save('ice_pillar', pillar)
    for k in 'abcd':
        save('shard_' + k, trim(refine(cut('shard_' + k), keep=0.3)))

    # ---- the castle's dressing
    save('banner', trim(refine(cut('banner'), keep=0.05)))
    save('bowl', trim(refine(cut('bowl'), keep=0.05)))
    lava = ref('ref-volcano')
    flame = np.array(lava.crop((542, 752, 604, 842))).astype(np.float32)
    heat = ((flame[..., 0] * 0.35 + flame[..., 1] * 0.65) - 150) / 70
    fy, fx = np.mgrid[0:flame.shape[0], 0:flame.shape[1]]
    oval = 1 - ((fx - 31) / 31.0) ** 2
    fall = np.clip((flame.shape[0] - fy) / 14.0, 0, 1)
    fa = np.clip(heat, 0, 1) * np.clip(oval * 2.2, 0, 1) * fall
    save('flame', bleed(np.dstack([flame, fa * 255]).astype(np.uint8), solid=150))
    gx0, gy0 = 736, 846
    gate = np.array(lava.crop((gx0, gy0, 952, 1028)))
    arch = [(740, 1028), (744, 950), (752, 910), (775, 880), (805, 860), (845, 853), (885, 860), (915, 880), (936, 910), (944, 950), (948, 1028)]
    save('gate', bleed(np.dstack([gate, polygon_mask(gate.shape, [(x - gx0, y - gy0) for x, y in arch])])))
    chain = np.array(lava.crop((677, 890, 706, 998)))
    save('chain', bleed(np.dstack([chain, chain_mask(chain)])))

    # ---- TNT: the reference crate painted red, banded with the wheel's bulbs' yellow
    crate = np.array(ref('ref-gameplay').crop((805, 719, 887, 784)))
    red = tint(np.dstack([crate, np.full(crate.shape[:2], 255, np.uint8)]), mul=(1.2, 0.4, 0.34), sat=1.15, add=(34, 0, 0))
    red = resize(red, 132, 132)
    band = np.zeros_like(red)
    from PIL import ImageDraw, ImageFont
    im = Image.fromarray(red); d = ImageDraw.Draw(im)
    d.rectangle([0, 42, 131, 92], fill=(58, 24, 40, 255)); d.rectangle([0, 46, 131, 88], fill=(255, 226, 150, 255))
    font = None
    for path in ('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'):
        if os.path.exists(path):
            font = ImageFont.truetype(path, 38); break
    d.text((66, 67), 'TNT', fill=(90, 22, 30, 255), anchor='mm', font=font, stroke_width=1, stroke_fill=(90, 22, 30, 255))
    save('tnt', np.array(im)[..., :3])


def gadgets(ref, bleed, trim, save, resize, sprite_poop_ring):
    """Pieces of the later levels: the King's plunger as a trampoline, falling water and lava stood on its head as
    geysers, the wheel's iron hub as the rim of a drain, the front of the rubber ring as a boat."""
    # ---- the plunger's cup and collar
    x0, y0 = 1000, 236
    cup = np.array(ref('ref-volcano').crop((x0, y0, 1132, 344)))
    P = lambda X, Y: (995 + X / 4 - x0, 235 + Y / 4 - y0)
    side = [P(*q) for q in [(494, 170), (484, 215), (462, 250), (430, 290), (392, 320), (362, 337), (358, 362), (346, 382), (322, 396), (262, 400), (200, 390), (172, 372), (164, 345), (168, 330),
                            (130, 306), (100, 272), (80, 232), (56, 200), (52, 165)]]
    lip = [P(273 + 221 * np.cos(a), 165 - 124 * np.sin(a)) for a in np.linspace(np.pi, 0, 40)]
    save('pad', trim(bleed(np.dstack([cup, polygon_mask(cup.shape, side + lip)]))))

    # ---- strips of falling water and lava; the edges fade so a column of any width can be made of them
    for name, src, box in (('jet_0', 'ref-title', (909, 424, 973, 500)), ('jet_2', 'ref-sewer', (199, 452, 246, 552)), ('jet_3', 'ref-volcano', (64, 456, 128, 600))):
        strip = np.array(ref(src).crop(box)).astype(np.float32)
        if name == 'jet_3':
            strip = np.clip(strip * 1.06 + 6, 0, 255)
        h, w = strip.shape[:2]
        u = np.abs((np.arange(w) + 0.5) / w - 0.5) * 2
        a = np.clip((1 - u) / 0.3, 0, 1)
        a = a * a * (3 - 2 * a)
        save(name, np.dstack([strip, np.broadcast_to(a[None, :] * 255, (h, w))]).clip(0, 255).astype(np.uint8), quality=86)

    # ---- the drain: iron rim, and water going round and down
    hub = np.array(ref('ref-sewer').crop((816, 480, 942, 606)))
    n = 168
    big = cv2.resize(hub, (n, n), interpolation=cv2.INTER_CUBIC)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    dx, dy = (xx - n * 63 / 126) / n * 126, (yy - n * 63.5 / 126) / n * 126
    r, th = np.hypot(dx, dy), np.arctan2(dy, dx)
    ring = np.clip((r - 43.5) / 0.9, 0, 1) * np.clip((60.0 - r) / 0.9, 0, 1)
    # both are kept grey and light, so the game can dye every pair in a colour of its own
    grey = lambda rgb, gain, lift: np.repeat((rgb.astype(np.float32) @ np.array([0.3, 0.59, 0.11], np.float32) * gain + lift)[..., None], 3, 2).clip(0, 255)
    save('drain_rim', bleed(np.dstack([grey(big, 1.5, 46), ring * 255]).astype(np.uint8)))
    water = np.array(ref('ref-title').crop((909, 424, 973, 500)))
    wh, ww = water.shape[:2]
    turn = np.mod(th / (2 * np.pi) * 4 + np.log(np.maximum(r, 2)) * 1.05, 2)             # four arms, light and dark, winding inward
    fold = np.where(turn > 1, 2 - turn, turn)
    down = np.mod(np.log(np.maximum(r, 2)) * 1.3, 2); down = np.where(down > 1, 2 - down, down)
    swirl = cv2.remap(water, (fold * (ww - 3) + 1).astype(np.float32), (down * (wh - 3) + 1).astype(np.float32), cv2.INTER_LINEAR).astype(np.float32)
    depth = np.clip((r - 6) / 34, 0, 1)[..., None] ** 0.8
    swirl = swirl * depth + np.array([6, 38, 62], np.float32) * (1 - depth)
    swirl = swirl * (0.72 + 0.28 * np.clip(fold * 1.6, 0, 1))[..., None]
    save('drain_swirl', bleed(np.dstack([grey(swirl, 1.35, 0), np.clip((46.5 - r) / 1.2, 0, 1) * 255]).clip(0, 255).astype(np.uint8)))

    # ---- the front of the rubber ring
    img = sprite_poop_ring
    h, w = img.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    front = h * 0.655 + h * 0.13 * np.sqrt(np.clip(1 - ((xx - w / 2) / (w * 0.5)) ** 2, 0, 1))        # its near rim, below the poop
    buoy = img.copy()
    buoy[..., 3] = np.minimum(buoy[..., 3], np.clip((yy - front) * 90, 0, 255).astype(np.uint8))
    save('buoy', trim(bleed(buoy)))


def chain_mask(rgb):
    """The gold links against the grey wall."""
    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
    m = ((hsv[..., 0] < 32) & (hsv[..., 1] > 110) & (hsv[..., 2] > 70)).astype(np.uint8) * 255
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    n, labels, stats, _ = cv2.connectedComponentsWithStats(m, 8)
    for i in range(1, n):
        if stats[i, cv2.CC_STAT_AREA] < 40:
            m[labels == i] = 0
    return cv2.GaussianBlur(m, (3, 3), 0)
