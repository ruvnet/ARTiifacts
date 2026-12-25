// The parts levels are built from. A level is plain data; these helpers only save typing.
// The thrower stands on a cliff that ends at EDGE; the sets stand on islands past it, over water, ice, slime or lava.
// Whatever is knocked off an island sinks, which counts. Everything fits in about eleven units, so a phone held
// upright shows it large, and sets grow upward instead of sideways.
import { BOSS, ENEMY, MAT, SHAPE, STATIC, TERD } from '../sim/constants.js';

export const { wood, glass, stone } = MAT;
export const { turd, spit, squirt, hurl, boulder, cowpie } = TERD;
export const EDGE = -3.2;

export const fix = (v) => Number(v.toFixed(4));
// All helpers take the bottom edge, so stacks are written the way they are built.
export const piece = (m, s, x, y, w, h) => ({ m, s, x, y: fix(y), w, h, a: 0 });
export const box = (m, x, bottom, w, h) => piece(m, SHAPE.box, x, bottom + h / 2, w, h);
export const ball = (m, x, bottom, d) => piece(m, SHAPE.ball, x, bottom + d / 2, d, d);
export const roof = (m, x, bottom, w, h) => piece(m, SHAPE.triangle, x, bottom + h / 3, w, h);
export const tnt = (x, bottom = 0, size = 0.8) => box(MAT.tnt, x, bottom, size, size);
export const foe = (k, x, bottom, half) => ({ k, x, y: fix(bottom + half) });
export const potty = (x, bottom = 0) => foe(ENEMY.potty, x, bottom, 0.45);
export const rollo = (x, bottom = 0) => foe(ENEMY.tp, x, bottom, 0.42);
export const spritz = (x, bottom = 0) => foe(ENEMY.spray, x, bottom, 0.475);
export const flush = (x, bottom = 0) => foe(ENEMY.toilet, x, bottom, 0.75);
/** The King, who fights back: `move` is 'swat', 'blow', 'throw', 'summon' or 'shield'. */
export const king = (move) => (x, bottom = 0) => ({ ...flush(x, bottom), boss: BOSS[move] });
export const cabin = (x, bottom = 0) => foe(ENEMY.cabin, x, bottom, 0.95);
export const bucketHead = (x, bottom = 0) => foe(ENEMY.bucket, x, bottom, 0.525);
export const ledge = (x, bottom, w, h, a = 0) => ({ x, y: fix(bottom + h / 2), w, h, a });
/** An island from x0 to x1 with its top at ground level. */
export const isle = (x0, x1) => ledge(fix((x0 + x1) / 2), -1.6, fix(x1 - x0), 1.6);
/** Two posts and a lintel; the lintel's top is at bottom + h + 0.4. */
export const frame = (m, x, bottom, span, h) => [
  box(m, x - span / 2, bottom, 0.4, h), box(m, x + span / 2, bottom, 0.4, h), box(m, x, bottom + h, span + 0.4, 0.4),
];
/** Hangs a piece on a chain from (its x, top). A terd that hits with `snap` N*s or more breaks the chain. */
export const hang = (p, top, snap = 3) => ({ ...p, tie: { x: p.x, y: top, snap } });
export const ring = (x, y, w = 1.1) => ({ k: STATIC.bumper, x, y, w, h: w });
/** A plunger, dome up: a trampoline. */
export const pad = (x, bottom = 0, w = 1.4) => ({ k: STATIC.pad, x, y: fix(bottom + 0.22), w, h: 0.44 });
/** n bars of length `len` that spin about (x, y); two make a turnstile. */
export const blade = (x, y, len, rate, n = 1, phase = 0) =>
  Array.from({ length: n }, (_, i) => ({ w: len, h: 0.36, x, y, rate, phase: fix(phase + (i * Math.PI) / n) }));
/** A geyser from the liquid up to `top`; with a period it only blows for `duty` of every `period` seconds. */
export const geyser = (x, top, w = 1.1, ay = 42, period = 0, duty = 0.55) => ({ x, y: fix((top - 1.6) / 2), w, h: fix(top + 1.6), ax: 0, ay, period, duty: period ? duty : 1 });
/** Wind in a box of w by h around (x, y): ax below zero blows back at the thrower. */
export const fan = (x, y, w, h, ax) => ({ x, y, w, h, ax, ay: 0, period: 0, duty: 1 });
/** Wind in gusts: it blows for `duty` of every `period` seconds, then drops. A storm does that. */
export const gust = (x, y, w, h, ax, period = 3.2, duty = 0.5) => ({ ...fan(x, y, w, h, ax), period, duty });
/** A pair of drains: in at one, out of the other, a good deal slower. */
export const drain = (ax, ay, bx, by, r = 0.62) => ({ ax, ay, bx, by, r });
/** Catch it in flight: one more throw. */
export const spare = (x, y, kind = TERD.turd) => ({ k: 'terd', kind, x, y });
/** Catch it in flight: 5,000 points. */
export const star = (x, y) => ({ k: 'star', x, y });
/** A plank that travels on an ellipse, and somebody standing on it. */
export const lift = (cx, cy, rx, ry, rate, phase = 0, w = 1.3) => ({ k: STATIC.platform, w, h: 0.35, cx, cy, rx, ry, rate, phase });
/** A rubber ring that drifts to and fro on the water, big enough for one. */
export const boat = (cx, rx, rate, phase = 0, w = 1.3) => ({ k: STATIC.platform, skin: 'boat', w, h: 0.5, cx, cy: -1.3, rx, ry: 0, rate, phase });
export const BASKET = { w: 1.12, h: 0.56 };
/** A Ferris wheel of n baskets; `riders` lists the baskets with a potty in them. The baskets must be the first movers. */
export const wheel = (cx, cy, r, rate, riders, n = 6, phase = Math.PI / 6) => {
  const movers = Array.from({ length: n }, (_, i) => ({ k: STATIC.basket, ...BASKET, cx, cy, rx: r, ry: r, rate, phase: fix(phase + (i * 2 * Math.PI) / n) }));
  const enemies = riders.map((i) => {
    const a = movers[i].phase;
    return { ...potty(fix(cx + r * Math.cos(a)), cy + r * Math.sin(a) - BASKET.h / 2 + 0.18), rides: true };
  });
  return { wheel: { cx, cy, r, phase }, movers, enemies };
};
/** Somebody standing on lift m at the start. */
export const on = (m, make, dx = 0) => ({ ...make(fix(m.cx + m.rx * Math.cos(m.phase) + dx), m.cy + m.ry * Math.sin(m.phase) + m.h / 2), rides: true });

export const level = (id, name, world, ammo, parts) => ({
  id, name, world, ammo,
  launcher: { x: -4, y: 1.6 },
  bounds: { minX: -9.5, maxX: 9.5, maxY: 12 },
  edge: EDGE,
  statics: [], blocks: [], enemies: [],
  ...parts,
});
