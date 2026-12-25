#!/usr/bin/env python3
"""Cuts sprites out of the reference images in docs/style.

For every named box in boxes.json: crop it, ask a matting model for the alpha of the main subject,
trim to the visible pixels and save a PNG with transparency. The untrimmed alpha is kept too (alpha/<name>.png,
same size as the box) so plates.py can remove the same pixels from the background plates.
Usage: matte.py <style_dir> <boxes.json> <out_dir> [model] [only=name,name]
"""
import json, sys, os
from PIL import Image
from rembg import new_session, remove

style_dir, boxes_path, out_dir = sys.argv[1:4]
model = sys.argv[4] if len(sys.argv) > 4 else 'isnet-general-use'
only = None
for a in sys.argv[5:]:
    if a.startswith('only='): only = set(a[5:].split(','))
os.makedirs(os.path.join(out_dir, 'alpha'), exist_ok=True)
session = new_session(model)
boxes = json.load(open(boxes_path))
meta_path = os.path.join(out_dir, 'cuts.json')
meta = json.load(open(meta_path)) if os.path.exists(meta_path) else {}
cuts = []
for ref, items in boxes.items():
    src = Image.open(os.path.join(style_dir, ref + '.png')).convert('RGB')
    for name, (x0, y0, x1, y1) in items.items():
        if only and name not in only: continue
        crop = src.crop((x0, y0, x1, y1))
        cut = remove(crop, session=session, post_process_mask=True)
        cut.getchannel('A').save(os.path.join(out_dir, 'alpha', name + '.png'))
        bbox = cut.getchannel('A').point(lambda a: 255 if a > 24 else 0).getbbox() or (0, 0, cut.width, cut.height)
        cut = cut.crop(bbox)
        cut.save(os.path.join(out_dir, name + '.png'))
        meta[name] = {'ref': ref, 'box': [x0, y0, x1, y1], 'trim': list(bbox)}
        cuts.append((name, cut))
        print(name, cut.size, flush=True)
json.dump(meta, open(meta_path, 'w'), indent=1)
cell, cols = 300, 5
rows = (len(cuts) + cols - 1) // cols
sheet = Image.new('RGB', (cols * cell, max(1, rows) * cell), (255, 0, 255))
for i, (name, cut) in enumerate(cuts):
    t = cut.copy(); t.thumbnail((cell - 12, cell - 12))
    bg = Image.new('RGB', (cell, cell), (200, 60, 200) if (i + i // cols) % 2 else (60, 200, 90))
    bg.paste(t, ((cell - t.width) // 2, (cell - t.height) // 2), t)
    sheet.paste(bg, ((i % cols) * cell, (i // cols) * cell))
sheet.save(os.path.join(out_dir, '_sheet.png'))
