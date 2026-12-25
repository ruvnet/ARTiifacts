// Sprite layout maths (web/src/render/layout2d.js): nine-slice block faces and the background plate mapping.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nineSlice, plateMapping, stripWindow } from '../../web/src/render/layout2d.js';

const near = (a, b, eps = 1e-9, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} expected ${b}, got ${a}`);

test('nineSlice: 16 vertices, 18 triangles, corners keep their texture border', () => {
  const g = nineSlice(2, 1, 0.2, 0.1, 0.25);
  assert.equal(g.positions.length, 16 * 3);
  assert.equal(g.uvs.length, 16 * 2);
  assert.equal(g.indices.length, 18 * 3);
  const xs = [...new Set(Array.from({ length: 16 }, (_, i) => g.positions[i * 3]))].sort((a, b) => a - b);
  assert.deepEqual(xs.map((x) => +x.toFixed(6)), [-1, -0.8, 0.8, 1]);
  const us = [...new Set(Array.from({ length: 16 }, (_, i) => +g.uvs[i * 2].toFixed(6)))].sort((a, b) => a - b);
  assert.deepEqual(us, [0, 0.1, 0.9, 1]);
  const vs = [...new Set(Array.from({ length: 16 }, (_, i) => +g.uvs[i * 2 + 1].toFixed(6)))].sort((a, b) => a - b);
  assert.deepEqual(vs, [0, 0.25, 0.75, 1]);
});

test('nineSlice: a border larger than the block shrinks instead of folding over', () => {
  const g = nineSlice(0.3, 2, 0.4, 0.2, 0.1);
  const xs = Array.from({ length: 16 }, (_, i) => g.positions[i * 3]);
  for (let row = 0; row < 4; row++) for (let c = 1; c < 4; c++) assert.ok(xs[row * 4 + c] >= xs[row * 4 + c - 1], 'columns stay in order');
  near(Math.max(...xs), 0.15, 1e-6); near(Math.min(...xs), -0.15, 1e-6);   // positions are 32-bit floats
});

const tall = { camX: 0, camY: 6, camZ: 54, depth: 14, viewTop: 22, viewBottom: -9, halfW: 8.5, plateW: 1196, plateH: 1040, anchorRow: 822, focusPx: 430, parallax: 0.25, refX: 0 };

test('plateMapping: the anchor row lands on the ground line and the plate never shows past its top', () => {
  const m = plateMapping(tall);
  const groundAtDepth = tall.camY * (1 - (tall.camZ + tall.depth) / tall.camZ);
  const t = (groundAtDepth - tall.viewBottom) / (tall.viewTop - tall.viewBottom);
  near(m.offsetY + m.repeatY * t, 1 - tall.anchorRow / tall.plateH, 1e-9, 'anchor v');
  assert.ok(m.offsetY + m.repeatY <= 1 + 1e-9, 'top of the view is inside the plate');
});

test('plateMapping: a tall screen fits the plate by height, a wide one may crop the sky but never stretches', () => {
  const m = plateMapping(tall);
  near(m.offsetY + m.repeatY, 1, 1e-9, 'tall: the first plate row sits at the top of the view');
  const wide = plateMapping({ ...tall, halfW: 30, viewTop: 9, viewBottom: -2.5, camY: 3, camZ: 22 });
  assert.ok(wide.offsetY + wide.repeatY < 1, 'wide: part of the sky is cropped');
  assert.ok(wide.scale >= wide.fit && wide.scale <= wide.fit * 1.9 + 1e-9, 'wide: scale is capped, the mirrored repeat fills the rest');
});

test('plateMapping: the plate pans with a fraction of the camera movement', () => {
  const a = plateMapping(tall), b = plateMapping({ ...tall, camX: 4 });
  const centre = (m) => m.offsetX + m.repeatX / 2;
  near(centre(b) - centre(a), (4 * tall.parallax) / (a.scale * tall.plateW), 1e-9, 'pan');
  near(centre(a), tall.focusPx / tall.plateW, 1e-9, 'the featured part of the painting is centred at rest');
});

test('stripWindow: a ledge shows a piece of the ground tile, grass on top, at the tile scale', () => {
  const s = stripWindow(2, 1, { tileW: 4, tileH: 2, top: 0.1 });
  near(s.u1 - s.u0, 0.5); near(s.v1, 0.9); near(s.v1 - s.v0, 0.5);
  const big = stripWindow(2, 5, { tileW: 4, tileH: 2, top: 0.1 });
  near(big.v0, 0, 1e-9, 'a ledge taller than the tile uses all of it'); near(big.v1, 0.9);
});
