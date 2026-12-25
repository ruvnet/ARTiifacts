// The moving background (web/src/render/warpfield.js): the painting may only shift inside its regions, a little, and
// must stand still along their edges, or a seam would show.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WARPS, warpAt } from '../../web/src/render/warpfield.js';

const out = { x: 0, y: 0 };

test('five worlds, each with at least five moving regions', () => {
  assert.equal(WARPS.length, 5);
  for (const regions of WARPS) { assert.ok(regions.length >= 5); for (const r of regions) assert.ok(r.rect[2] > r.rect[0] && r.rect[3] > r.rect[1] && r.edge > 0); }
});

test('nothing moves along the edge of a region or outside them all', () => {
  for (const regions of WARPS) for (const r of regions) {
    const [x0, y0, x1, y1] = r.rect;
    for (const [x, y] of [[x0, (y0 + y1) / 2], [x1, (y0 + y1) / 2], [(x0 + x1) / 2, y0], [(x0 + x1) / 2, y1]]) { warpAt([r], x, y, 12.3, out); assert.deepEqual([out.x, out.y], [0, 0]); }
  }
});

test('the middle of every region moves over time, never by more than a few times its amplitude, and changes smoothly', () => {
  for (const regions of WARPS) for (const r of regions) {
    const x = (r.rect[0] + r.rect[2]) / 2 + 3, y = (r.rect[1] + r.rect[3]) / 2 + 3; let lo = 9e9, hi = -9e9;
    for (let t = 0; t < 12; t += 0.05) { warpAt([r], x, y, t, out); const m = out.x + out.y; lo = Math.min(lo, m); hi = Math.max(hi, m); assert.ok(Math.abs(out.x) <= r.amp * 2 && Math.abs(out.y) <= r.amp * 2, r.type); }
    assert.ok(hi - lo > r.amp * 0.3, `${r.type} moves ${hi - lo}`);
    warpAt([r], x, y, 5, out); const a = [out.x, out.y]; warpAt([r], x + 1, y, 5, out);
    assert.ok(Math.hypot(out.x - a[0], out.y - a[1]) < 1, `${r.type} does not fold the picture`);
  }
});
