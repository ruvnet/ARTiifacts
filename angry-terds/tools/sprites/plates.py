#!/usr/bin/env python3
"""Makes clean background plates: removes HUD, characters, projectiles, aim dots and gameplay structures
from the reference scenes with LaMa inpainting.
Usage: plates.py <style_dir> <plates.json> <cuts_dir> <out_dir> [only=name,name]
"""
import json, sys, os
import numpy as np, cv2
from PIL import Image
from simple_lama_inpainting import SimpleLama

style_dir, spec_path, cuts_dir, out_dir = sys.argv[1:5]
only = None
for a in sys.argv[5:]:
    if a.startswith('only='): only = set(a[5:].split(','))
os.makedirs(out_dir, exist_ok=True)
spec = json.load(open(spec_path))
cuts = json.load(open(os.path.join(cuts_dir, 'cuts.json')))
lama = SimpleLama()
for name, s in spec.items():
    if only and name not in only: continue
    src = Image.open(os.path.join(style_dir, s['ref'] + '.png')).convert('RGB')
    W, H = src.size
    mask = np.zeros((H, W), np.uint8)
    for sp in s.get('sprites', []):
        x0, y0, x1, y1 = cuts[sp]['box']
        a = np.array(Image.open(os.path.join(cuts_dir, 'alpha', sp + '.png')))
        a = cv2.dilate((a > 20).astype(np.uint8) * 255, np.ones((s.get('grow', 19),) * 2, np.uint8))
        mask[y0:y1, x0:x1] = np.maximum(mask[y0:y1, x0:x1], a)
    for x0, y0, x1, y1 in s.get('rects', []):
        mask[y0:y1, x0:x1] = 255
    for poly in s.get('polys', []):
        cv2.fillPoly(mask, [np.array(poly, np.int32)], 255)
    # the dotted aim arc: small near-white blobs inside a wide band around a rough hand-drawn path
    if s.get('arcs'):
        band = np.zeros((H, W), np.uint8)
        for arc in s['arcs']:
            cv2.polylines(band, [np.array(arc, np.int32)], False, 255, thickness=s.get('arc_width', 110))
        hsv = cv2.cvtColor(np.array(src), cv2.COLOR_RGB2HSV)
        white = ((hsv[..., 2] > 228) & (hsv[..., 1] < 46) & (band > 0)).astype(np.uint8)
        n, labels, stats, _ = cv2.connectedComponentsWithStats(white, 8)
        dots = np.zeros((H, W), np.uint8)
        for i in range(1, n):
            x, y, w, h, area = stats[i]
            if 6 <= area <= 260 and w <= 22 and h <= 22 and 0.5 <= w / max(h, 1) <= 2.0:
                dots[labels == i] = 255
        mask = np.maximum(mask, cv2.dilate(dots, np.ones((13, 13), np.uint8)))
    x0, y0, x1, y1 = s['crop']
    img = src.crop((x0, y0, x1, y1)); m = Image.fromarray(mask[y0:y1, x0:x1])
    out = lama(img, m).crop((0, 0, x1 - x0, y1 - y0))
    # open sky where a HUD panel was painted out can keep a faint patch: blur it away under a feathered mask
    if s.get('smooth'):
        o = np.array(out).astype(np.float32)
        soft = np.zeros(o.shape[:2], np.float32)
        for sx0, sy0, sx1, sy1 in s['smooth']:
            soft[max(0, sy0 - y0 - 14): sy1 - y0 + 14, max(0, sx0 - x0 - 14): sx1 - x0 + 14] = 1
        soft = cv2.GaussianBlur(soft, (0, 0), 16)[..., None]
        o = o * (1 - soft) + cv2.GaussianBlur(o, (0, 0), 22) * soft
        out = Image.fromarray(o.clip(0, 255).astype(np.uint8))
    out.save(os.path.join(out_dir, name + '_clean.png'))      # before the water fill: ground textures are cut from this
    # below the far shore the scene's own cliff and island are replaced by clean water (or ice, or lava):
    # a clean patch of it, mirrored so it tiles without seams, blended in over a short ramp
    wf = s.get('fill')
    if wf:
        o = np.array(out).astype(np.float32)
        px0, py0, px1, py1 = wf['patch']
        patch = np.array(src.crop((px0, py0, px1, py1))).astype(np.float32)
        tile = np.concatenate([patch, patch[:, ::-1]], axis=1)
        reps = int(np.ceil(o.shape[1] / tile.shape[1])) + 1
        strip = np.concatenate([tile] * reps, axis=1)[:, :o.shape[1]]
        row = wf['row'] - y0
        need = o.shape[0] - row
        vt = np.concatenate([strip, strip[::-1]], axis=0)
        fill = np.concatenate([vt] * (int(np.ceil(need / vt.shape[0])) + 1), axis=0)[:need]
        ramp = np.clip(np.arange(need, dtype=np.float32) / wf.get('ramp', 26), 0, 1)[:, None, None]
        o[row:] = o[row:] * (1 - ramp) + fill * ramp
        out = Image.fromarray(o.clip(0, 255).astype(np.uint8))
    out.save(os.path.join(out_dir, name + '.png'))
    # debug: the mask over the source
    dbg = np.array(img).copy(); dbg[np.array(m) > 0] = (dbg[np.array(m) > 0] * 0.35 + np.array([255, 0, 255]) * 0.65).astype(np.uint8)
    Image.fromarray(dbg).save(os.path.join(out_dir, name + '_mask.png'))
    print(name, out.size, flush=True)
