// Sprite layout maths with no renderer in it, so it can be unit tested.

/**
 * A rectangle (w x h, centred) cut in nine so its painted border keeps its size while the middle stretches.
 * border: border width in world units; bu, bv: the border as a fraction of the texture.
 * Returns flat arrays for a BufferGeometry: 16 vertices in 4 rows from the bottom, 18 triangles.
 */
export function nineSlice(w, h, border, bu, bv) {
  const b = Math.min(border, w / 2, h / 2);
  const xs = [-w / 2, -w / 2 + b, w / 2 - b, w / 2], ys = [-h / 2, -h / 2 + b, h / 2 - b, h / 2];
  const us = [0, bu, 1 - bu, 1], vs = [0, bv, 1 - bv, 1];
  const positions = new Float32Array(48), uvs = new Float32Array(32), indices = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
    const i = r * 4 + c;
    positions[i * 3] = xs[c]; positions[i * 3 + 1] = ys[r]; positions[i * 3 + 2] = 0;
    uvs[i * 2] = us[c]; uvs[i * 2 + 1] = vs[r];
  }
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    const i = r * 4 + c;
    indices.push(i, i + 1, i + 5, i, i + 5, i + 4);
  }
  return { positions, uvs, indices };
}

/**
 * Texture transform for the background painting, drawn on a quad that always fills the view at `depth` behind
 * the play plane. The painting keeps its shape: it is scaled so its rows above the anchor row reach the top of
 * the view (never past the first row), its anchor row sits on the ground line as seen from the camera, and it
 * pans sideways with a fraction of the camera movement. On wide screens the scale may grow up to 1.9 times to
 * cover the width; beyond that the mirrored repeat of the texture fills the sides.
 * Lengths are world units except plateW, plateH, anchorRow and focusPx (painting pixels).
 * Returns { repeatX, offsetX, repeatY, offsetY, scale, fit } with scale in units per painting pixel.
 */
export function plateMapping({ camX, camY, camZ, depth, viewTop, viewBottom, halfW, plateW, plateH, anchorRow, focusPx, parallax, refX }) {
  const ground = camY * (1 - (camZ + depth) / camZ);            // where y = 0 of the play plane appears at that depth
  const fit = (viewTop - ground) / anchorRow;                    // rows 0..anchorRow span ground..viewTop
  const cover = (2 * halfW) / plateW;
  const scale = Math.max(fit, Math.min(cover, fit * 1.9));
  const rowTop = anchorRow - (viewTop - ground) / scale, rowBottom = anchorRow + (ground - viewBottom) / scale;
  const vTop = 1 - rowTop / plateH, vBottom = 1 - rowBottom / plateH;
  const centre = (focusPx + ((camX - refX) * parallax) / scale) / plateW;
  const half = halfW / scale / plateW;
  return { repeatX: 2 * half, offsetX: centre - half, repeatY: vTop - vBottom, offsetY: vBottom, scale, fit };
}

/**
 * Which part of a ground tile a ledge of w x h world units shows: full width scale, starting just under the
 * tile's soft top edge (`top`, a fraction from the top). Returns texture coordinates { u0, u1, v0, v1 }.
 */
export function stripWindow(w, h, { tileW, tileH, top }) {
  const v1 = 1 - top;
  const v0 = Math.max(0, v1 - h / tileH);
  return { u0: 0, u1: w / tileW, v0, v1 };
}

/**
 * Cuts for shattering a sprite into cols x rows pieces of itself. The cut lines are nudged off the even grid so
 * the pieces do not look machine made. Returns texture rectangles { u0, u1, v0, v1 } that tile the sprite exactly.
 */
export function shards(cols, rows, rnd = Math.random) {
  const cut = (n) => { const a = [0]; for (let i = 1; i < n; i++) a.push((i + (rnd() - 0.5) * 0.5) / n); a.push(1); return a; };
  const xs = cut(cols), ys = cut(rows), out = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push({ u0: xs[c], u1: xs[c + 1], v0: ys[r], v1: ys[r + 1] });
  return out;
}

/**
 * Where a rectangle of the background painting (pixels, x0 y0 x1 y1 from the top left) appears on the background
 * quad for a given plateMapping result, as a centre and size in fractions of the quad (0..1, y up).
 * copy 0 is the painting itself; -1 and 1 are its mirrored repeats to the left and right (flip is true for those).
 */
export function plateRect(map, plateW, plateH, rect, copy = 0) {
  const u0 = rect[0] / plateW, u1 = rect[2] / plateW, flip = (copy & 1) !== 0;
  const ua = copy + (flip ? 1 - u1 : u0), ub = copy + (flip ? 1 - u0 : u1);
  const vTop = 1 - rect[1] / plateH, vBottom = 1 - rect[3] / plateH;
  return {
    cx: ((ua + ub) / 2 - map.offsetX) / map.repeatX, w: (ub - ua) / map.repeatX,
    cy: ((vTop + vBottom) / 2 - map.offsetY) / map.repeatY, h: (vTop - vBottom) / map.repeatY, flip
  };
}

/** Keeps a drifting value inside a window of `span` centred on `centre`: out one side, back in on the other. */
export function wrapAround(v, centre, span) {
  const lo = centre - span / 2, m = (v - lo) % span;
  return lo + (m < 0 ? m + span : m);
}
