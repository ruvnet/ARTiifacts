// Axis-aligned extents of level pieces: for layout tests, the preview, and the level editor.
import { ENEMY_INFO } from '../sim/constants.js';

const box = (x, y, w, h, below = h / 2) => ({ x0: x - w / 2, x1: x + w / 2, y0: y - below, y1: y - below + h });

function rotated({ x, y, w, h, a = 0 }) {
  const c = Math.abs(Math.cos(a));
  const s = Math.abs(Math.sin(a));
  return box(x, y, w * c + h * s, w * s + h * c);
}

export const extent = Object.freeze({
  block: (b) => (b.s === 2 ? box(b.x, b.y, b.w, b.h, b.h / 3) : b.s === 1 ? box(b.x, b.y, b.w, b.w) : rotated(b)),
  enemy: (e) => box(e.x, e.y, ENEMY_INFO[e.k].w, ENEMY_INFO[e.k].h),
  static: (s) => rotated(s),
  bumper: (b) => rotated(b),
  /** The circle a blade sweeps. */
  rotor: (r) => box(r.x, r.y, Math.hypot(r.w, r.h), Math.hypot(r.w, r.h)),
  drains: (p) => [box(p.ax, p.ay, p.r * 2, p.r * 2), box(p.bx, p.by, p.r * 2, p.r * 2)],
  /** Everything a mover sweeps, with room for a passenger on top. */
  mover: (m) => ({ x0: m.cx - (m.rx ?? 0) - m.w / 2, x1: m.cx + (m.rx ?? 0) + m.w / 2, y0: m.cy - (m.ry ?? 0) - m.h / 2, y1: m.cy + (m.ry ?? 0) + m.h / 2 + 0.95 }),
});

const intersects = (a, b, slack = 0.005) =>
  Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > slack && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > slack;

/** Pairs of upright pieces whose bounding boxes intersect. Tilted statics are left to the rest test. */
export function overlaps(level) {
  const items = [
    ...level.statics.filter((s) => !s.a).map((s, i) => [`static ${i}`, extent.static(s)]),
    ...(level.bumpers ?? []).map((b, i) => [`bumper ${i}`, extent.bumper(b)]),
    ...(level.rotors ?? []).map((r, i) => [`static rotor ${i}`, extent.rotor(r)]),
    ...(level.portals ?? []).flatMap((p, i) => extent.drains(p).map((e, k) => [`drain ${i}${'ab'[k]}`, e])),
    ...level.blocks.map((b, i) => [`block ${i}`, extent.block(b)]),
    ...level.enemies.map((e, i) => [`enemy ${i}`, extent.enemy(e)]),
  ];
  const found = [];
  items.forEach(([name, a], i) => {
    for (const [other, b] of items.slice(i + 1)) {
      if (intersects(a, b) && !(name.startsWith('static') && other.startsWith('static'))) found.push(`${name} / ${other}`);
    }
  });
  return found;
}
