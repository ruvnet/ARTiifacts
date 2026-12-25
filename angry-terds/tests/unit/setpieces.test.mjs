// The moving and hanging parts of the sets, through the same wrapper the game uses; the background warp; the voices.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWasm } from '../../tools/solve.mjs';
import { Session, STAR_POINTS } from '../../web/src/sim/session.js';
import { CLASS, ENEMY, EVT, MAT, STATIC, STRIDE_BODY, STRIDE_EVENT, SINK_Y } from '../../web/src/sim/constants.js';
import { STAGES } from '../../web/src/levels/levels.js';
const LEVELS = STAGES.flat();
import { CALLS, call } from '../../tools/audio/throat.mjs';

const core = await loadWasm();
const bodiesOf = () => { const out = []; for (let i = 0; i < core.bodies.length; i += STRIDE_BODY) out.push([...core.bodies.subarray(i, i + STRIDE_BODY)]); return out; };
const drain = (n) => {
  const out = [];
  for (let k = 0; k < n; k++) { core.step(); for (let i = 0; i < core.eventCount; i++) out.push([...core.events.subarray(i * STRIDE_EVENT, (i + 1) * STRIDE_EVENT)]); }
  return out;
};
const fresh = () => core.reset({ minX: -9.5, maxX: 9.5, maxY: 12 });

test('static bodies carry their kind, so the renderer can tell a ledge from a basket', () => {
  fresh();
  core.addStatic(0, -0.8, 4, 1.6); core.addBumper(STATIC.bumper, 3, 3, 1, 1); core.addMover({ k: STATIC.basket, w: 1.1, h: 0.56, cx: 0, cy: 4, rx: 2, ry: 2, rate: 0.3 });
  core.step();
  assert.deepEqual(bodiesOf().map((b) => [b[1], b[2]]), [[CLASS.static, STATIC.ledge], [CLASS.static, STATIC.bumper], [CLASS.static, STATIC.basket]]);
});

test('a mover keeps time with the frame counter', () => {
  fresh();
  core.addMover({ k: STATIC.platform, w: 1.3, h: 0.35, cx: 1, cy: 2, rx: 1.5, ry: 0, rate: 0.8, phase: 0.5 });
  drain(90);
  assert.ok(Math.abs(bodiesOf()[0][4] - (1 + 1.5 * Math.cos(0.5 + 0.8 * (89 / 60)))) < 0.02);
});

test('what falls past the edge sinks, and an enemy that sinks is a kill', () => {
  fresh(); core.setEdge(-3);
  core.addEnemy(ENEMY.potty, 0, 0.5);
  const events = drain(120), splash = events.filter((e) => e[0] === EVT.SPLASH);
  assert.equal(splash.length, 1); assert.ok(Math.abs(splash[0][2] - SINK_Y) < 1e-5);
  assert.equal(events.filter((e) => e[0] === EVT.KILL).length, 1); assert.equal(core.enemiesAlive, 0);
});

test('TNT goes off with its own source code', () => {
  fresh();
  core.addBlock(MAT.tnt, 0, 2, 0.4, 0.8, 0.8);
  core.launch(0, 0, 0.6, 11, 1);
  assert.ok(drain(60).some((e) => e[0] === EVT.EXPLOSION && e[4] === 20));
});

test('every stage loads its movers, rings, blades and chains; riders are still aboard after ten seconds', () => {
  for (const level of LEVELS) {
    const session = new Session(core, level);
    session.step();
    const n = level.statics.length + (level.bumpers ?? []).length + (level.movers ?? []).length + (level.rotors ?? []).length + level.blocks.length + level.enemies.length;
    assert.equal(core.bodyCount, n, level.id);
    for (let i = 0; i < 600; i++) session.step();
    assert.equal(core.enemiesAlive, level.enemies.length, level.id);
    assert.equal(core.bodyCount, n, `${level.id} lost a piece at rest`);
  }
});

const flat = (more) => ({ id: 't', bounds: { minX: -9.5, maxX: 9.5, maxY: 12 }, launcher: { x: -4, y: 1.6 }, statics: [], blocks: [], enemies: [{ k: ENEMY.potty, x: 7, y: 0.45 }], ammo: [0, 0], stars: [1, 2], ...more });
const fly = (s, n) => { for (let i = 0; i < n && !s.result; i++) s.step(); };

test('a spare terd caught in flight is one more throw, a star is 5,000 points, each only once', () => {
  const s = new Session(core, flat({ pickups: [{ k: 'terd', kind: 3, x: -2.6, y: 2.1 }, { k: 'star', x: -1.4, y: 2.2 }] }));
  s.fire(0.5, 0.6); fly(s, 40);
  assert.deepEqual(s.pickups.map((p) => p.taken), [true, true]);
  assert.deepEqual(s.ammo, [0, 0, 3]); assert.equal(s.ammoLeft, 2); assert.ok(s.score >= STAR_POINTS && s.score < STAR_POINTS + 100);
  const level = flat({ pickups: [{ k: 'star', x: -2, y: 5 }] }), miss = new Session(core, level);
  miss.fire(0, 0.5); fly(miss, 30); assert.equal(miss.pickups[0].taken, false); assert.equal(level.pickups[0].taken, undefined, 'level data stays as it is');
});

test('the rules of a Twist reach the core, and the next level starts without them', () => {
  const speed = (twist) => { const s = new Session(core, flat({ twist })); s.fire(0.4, 0.5); fly(s, 30); const b = bodiesOf().find((q) => q[1] === CLASS.projectile); return { vx: b[10], vy: b[11], r: b[7] }; };
  const plain = speed(undefined), moon = speed({ gravity: 0.5 }), windy = speed({ wind: -4 }), giant = speed({ size: 1.5 });
  assert.ok(Math.abs(moon.vy - plain.vy - 9.81 * 0.5 * 0.5) < 0.1); assert.ok(Math.abs(plain.vx - windy.vx - 2) < 0.05); assert.ok(Math.abs(giant.r - plain.r * 1.5) < 1e-3);
  assert.deepEqual(speed(undefined), plain);
});

test('drains swap a terd over and say so', () => {
  const s = new Session(core, flat({ portals: [{ ax: -2, ay: 1.8, bx: 3, by: 5, r: 0.62 }] }));
  s.fire(0.1, 0.8); let seen = null;
  for (let i = 0; i < 30 && !seen; i++) { const n = s.step(); for (let k = 0; k < n; k++) if (core.events[k * STRIDE_EVENT] === EVT.WARP) seen = [...core.events.subarray(k * STRIDE_EVENT, k * STRIDE_EVENT + 5)]; }
  assert.deepEqual(seen.slice(3), [3, 5]);
});

test('voices: finite, loud enough, no clicks at either end, and three different monkey throws', () => {
  for (const [name, [gain, syllables]] of Object.entries(CALLS)) {
    const x = call(syllables, 22050, 5);
    let peak = 0; for (const v of x) { assert.ok(Number.isFinite(v), name); peak = Math.max(peak, Math.abs(v)); }
    assert.ok(peak > 0.25 && peak < 3, `${name} peak ${peak}`); assert.ok(gain > 0 && gain <= 1, name);
    assert.ok(Math.abs(x[0]) < 0.02 && Math.abs(x[x.length - 1]) < 0.02, `${name} clicks`);
    assert.ok(x.length / 22050 < 1.6, `${name} is too long`);
  }
  for (const n of ['voice_monkey_throw', 'voice_monkey_throw_2', 'voice_monkey_throw_3', 'voice_monkey_happy', 'voice_monkey_idle', 'voice_monkey_sad', 'voice_monkey_pick']) assert.ok(CALLS[n], n);
});
