// Levels that players build, and that Ask Claude builds: a short list of pieces from a fixed catalogue, on a grid.
// A build is plain data. toLevel() turns it into a level like any other. A code carries it to someone else, together
// with the builder's own winning game, which is the proof that it can be beaten. Codes come from strangers: nothing in
// one is trusted until it has been checked here and played back by the physics.
import { MAT, TERD } from '../sim/constants.js';
import { ball, blade, box, bucketHead, drain, fan, fix, flush, geyser, hang, isle, king, ledge, level, pad, potty, ring, rollo, roof, spare, spritz, star, tnt } from './kit.js';
import { TWISTS, applyTwist } from './variants.js';
import { overlaps } from './geometry.js';
import { Writer, Reader, pack, unpack, checksum } from '../share/bytes.js';
import { validTape } from '../sim/replay.js';
import { WORLD_NAMES } from './levels.js';

export const LEVEL_PREFIX = 'ATL1';
export const GRID = 0.05;
/** Where pieces may be: x of the middle, y of the bottom edge. */
export const AREA = Object.freeze({ x0: -1.9, x1: 6.2, y0: 0, y1: 7.5 });
export const MOST = Object.freeze({ pieces: 48, toilets: 7, kings: 1, throws: 7, powder: 6, bumpers: 5, blades: 2, geysers: 2, fans: 1, drains: 2, bubbles: 3, ledges: 3, weights: 3 });
/** A build may be set in any world the game has. */
export const WORLDS = WORLD_NAMES.length;
/** The order is part of the code format: add at the end only. */
export const TWIST_KEYS = Object.freeze(['', 'moon', 'heavy', 'head', 'tail', 'rubber', 'boom', 'giant', 'glass', 'dark']);
/** Ground plans: islands as [from, to]. The cliff of the thrower is always there. */
export const GROUNDS = Object.freeze([
  { name: 'One island', isles: [[-1.9, 4.3]] },
  { name: 'Two islands', isles: [[-1.9, 0.9], [2.3, 4.9]] },
  { name: 'Three rocks', isles: [[-1.9, -0.3], [0.9, 2.5], [3.7, 5.3]] },
  { name: 'Long shore', isles: [[-0.4, 5.6]] },
]);
const MOVES = ['none', 'swat', 'blow', 'throw', 'summon', 'shield'];
const MATS = [MAT.wood, MAT.glass, MAT.stone];
const X0 = -3.2;

/**
 * The catalogue. w, h: size. stands: it needs something under it. holds: others may stand on it. kinds: how many
 * variants (materials, moves, directions). put(parts, x, bottom, v): adds it to the lists of a level.
 * The order is part of the code format: add at the end only.
 */
export const PIECES = Object.freeze([
  { key: 'crate', group: 'blocks', w: 0.9, h: 0.9, kinds: 3, stands: true, holds: true, put: (L, x, y, v) => L.blocks.push(box(MATS[v], x, y, 0.9, 0.9)) },
  { key: 'plank', group: 'blocks', w: 2.2, h: 0.4, kinds: 3, stands: true, holds: true, put: (L, x, y, v) => L.blocks.push(box(MATS[v], x, y, 2.2, 0.4)) },
  { key: 'beam', group: 'blocks', w: 1.4, h: 0.4, kinds: 3, stands: true, holds: true, put: (L, x, y, v) => L.blocks.push(box(MATS[v], x, y, 1.4, 0.4)) },
  { key: 'post', group: 'blocks', w: 0.4, h: 1.4, kinds: 3, stands: true, holds: true, put: (L, x, y, v) => L.blocks.push(box(MATS[v], x, y, 0.4, 1.4)) },
  { key: 'ball', group: 'blocks', w: 0.9, h: 0.9, kinds: 3, stands: true, holds: false, put: (L, x, y, v) => L.blocks.push(ball(MATS[v], x, y, 0.9)) },
  { key: 'roof', group: 'blocks', w: 1.6, h: 0.8, kinds: 3, stands: true, holds: false, put: (L, x, y, v) => L.blocks.push(roof(MATS[v], x, y, 1.6, 0.8)) },
  { key: 'powder', group: 'blocks', w: 0.8, h: 0.8, kinds: 1, stands: true, holds: true, put: (L, x, y) => L.blocks.push(tnt(x, y)) },
  { key: 'potty', group: 'toilets', w: 0.8, h: 0.9, kinds: 1, stands: true, holds: false, put: (L, x, y) => L.enemies.push(potty(x, y)) },
  { key: 'rollo', group: 'toilets', w: 0.84, h: 0.84, kinds: 1, stands: true, holds: false, put: (L, x, y) => L.enemies.push(rollo(x, y)) },
  { key: 'spritz', group: 'toilets', w: 0.5, h: 0.95, kinds: 1, stands: true, holds: false, put: (L, x, y) => L.enemies.push(spritz(x, y)) },
  { key: 'buckethead', group: 'toilets', w: 0.8, h: 1.05, kinds: 1, stands: true, holds: false, put: (L, x, y) => L.enemies.push(bucketHead(x, y)) },
  { key: 'king', group: 'toilets', w: 1.3, h: 1.5, kinds: 6, stands: true, holds: false, put: (L, x, y, v) => L.enemies.push(v ? king(MOVES[v])(x, y) : flush(x, y)) },
  { key: 'ring', group: 'gear', w: 1.1, h: 1.1, kinds: 1, put: (L, x, y) => L.bumpers.push(ring(x, fix(y + 0.55))) },
  { key: 'pad', group: 'gear', w: 1.4, h: 0.44, kinds: 1, stands: true, holds: false, put: (L, x, y) => L.bumpers.push(pad(x, y)) },
  { key: 'blade', group: 'gear', w: 2.4, h: 2.4, kinds: 3, put: (L, x, y, v) => L.rotors.push(...blade(x, fix(y + 1.2), 2.4, v === 1 ? -1.3 : 1.3, v === 2 ? 2 : 1)) },
  { key: 'geyser', group: 'gear', w: 1.1, h: 3.2, kinds: 2, wet: true, put: (L, x, y, v) => L.jets.push(v ? geyser(x, 3.2, 1.1, 42, 3, 0.55) : geyser(x, 3.2)) },
  { key: 'fan', group: 'gear', w: 3.0, h: 2.2, kinds: 2, air: true, put: (L, x, y, v) => L.jets.push(fan(x, fix(y + 1.1), 3.0, 2.2, v ? 9 : -9)) },
  { key: 'drain', group: 'gear', w: 1.24, h: 1.24, kinds: 1, put: (L, x, y) => L.drainEnds.push({ x, y: fix(y + 0.62) }) },
  { key: 'star', group: 'bubbles', w: 0.7, h: 0.7, kinds: 1, air: true, put: (L, x, y) => L.pickups.push(star(x, fix(y + 0.35))) },
  { key: 'spare', group: 'bubbles', w: 0.7, h: 0.7, kinds: 6, air: true, put: (L, x, y, v) => L.pickups.push(spare(x, fix(y + 0.35), v)) },
  { key: 'ledge', group: 'gear', w: 1.8, h: 0.4, kinds: 1, holds: true, fixed: true, put: (L, x, y) => L.statics.push(ledge(x, y, 1.8, 0.4)) },
  { key: 'weight', group: 'gear', w: 0.9, h: 0.9, kinds: 1, put: (L, x, y) => L.blocks.push(hang(ball(MAT.stone, x, y, 0.9), fix(y + 2.3))) },
]);
export const TYPE = Object.freeze(Object.fromEntries(PIECES.map((p, i) => [p.key, i])));
const COUNTED = { toilets: (p) => PIECES[p.t].group === 'toilets', kings: (p) => p.t === TYPE.king, powder: (p) => p.t === TYPE.powder, bumpers: (p) => p.t === TYPE.ring || p.t === TYPE.pad,
  blades: (p) => p.t === TYPE.blade, geysers: (p) => p.t === TYPE.geyser, fans: (p) => p.t === TYPE.fan, drains: (p) => p.t === TYPE.drain, bubbles: (p) => PIECES[p.t].group === 'bubbles',
  ledges: (p) => p.t === TYPE.ledge, weights: (p) => p.t === TYPE.weight };

export const snap = (v) => fix(Math.round(v / GRID) * GRID);
export const emptyBuild = () => ({ world: 0, ground: 0, twist: 0, ammo: [TERD.turd, TERD.turd, TERD.spit], pieces: [] });

// ---------------------------------------------------------------- where things rest
const span = (p) => { const d = PIECES[p.t]; return { x0: p.x - d.w / 2, x1: p.x + d.w / 2, y0: p.y, y1: p.y + d.h }; };

/**
 * The heights at which a piece of this type can stand at x, highest first: the tops of what is under it, where its
 * middle is over what carries it. A plank across two crates stands; a plank with one end on a crate does not.
 */
export function restsAt(build, t, x, skip = -1) {
  const half = PIECES[t].w / 2, under = new Map();
  const carry = (top, from, to) => {
    const a = Math.max(from, x - half), b = Math.min(to, x + half), had = under.get(top);
    if (b - a >= 0.1) under.set(top, had ? [Math.min(had[0], a), Math.max(had[1], b)] : [a, b]);
  };
  for (const [from, to] of GROUNDS[build.ground].isles) carry(0, from, to);
  build.pieces.forEach((p, i) => {
    if (i === skip || !PIECES[p.t].holds) return;
    const s = span(p);
    carry(fix(s.y1), s.x0, s.x1);
  });
  return [...under].filter(([, [a, b]]) => x >= a + 0.04 && x <= b - 0.04).map(([top]) => top).sort((p, q) => q - p);
}

/** True if a piece would be in the way of another one. Wind and bubbles only fill air. */
function clashes(build, piece, skip = -1) {
  const d = PIECES[piece.t];
  if (d.air || d.wet) return false;
  const a = span(piece), slack = 0.005;
  return build.pieces.some((p, i) => {
    if (i === skip || PIECES[p.t].air || PIECES[p.t].wet) return false;
    const b = span(p);
    return Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > slack && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > slack;
  });
}

/**
 * Where a piece put down at (x, y) ends up: on the highest free thing under the finger, or failing that on the
 * lowest free thing above it; in the air if it floats. Null where it cannot go: over open water, or into another piece.
 */
export function place(build, t, x, y, skip = -1) {
  const d = PIECES[t], px = snap(Math.min(AREA.x1, Math.max(AREA.x0, x)));
  if (!d.stands) {
    const at = { t, x: px, y: d.wet ? 0 : snap(Math.min(AREA.y1 - d.h, Math.max(d.fixed ? 0.4 : 0.2, y - d.h / 2))) };
    return clashes(build, at, skip) ? null : { x: at.x, y: at.y };
  }
  const free = restsAt(build, t, px, skip).filter((top) => top + d.h <= AREA.y1 && !clashes(build, { t, x: px, y: top }, skip));
  const below = free.filter((top) => top <= y + 0.25);
  const at = below.length ? below[0] : free.at(-1);
  return at == null ? null : { x: px, y: at };
}

/** Every standing piece let down onto what is under it, lowest first. Pieces with nothing under them are dropped. */
export function settle(build) {
  const order = build.pieces.map((p, i) => ({ p, i })).sort((a, b) => a.p.y - b.p.y || a.i - b.i);
  const out = { ...build, pieces: [] };
  for (const { p } of order.filter(({ p }) => !PIECES[p.t].stands)) out.pieces.push({ ...p, x: snap(p.x), y: snap(p.y) });
  for (const { p } of order.filter(({ p }) => PIECES[p.t].stands)) {
    const x = snap(p.x), tops = restsAt(out, p.t, x);
    // on the highest thing that is not above where it was meant to be; else on the lowest
    const top = tops.find((h) => h <= p.y + 0.3) ?? tops.at(-1);
    if (top != null && top + PIECES[p.t].h <= AREA.y1) out.pieces.push({ ...p, x, y: top });
  }
  return out;
}

// ---------------------------------------------------------------- from a build to a level
/** A name for a build that nobody has to type: the same build always gets the same one. */
export function nameOf(build) {
  const n = checksum(bytesOf(build)), first = ['Soggy', 'Wobbly', 'Royal', 'Leaky', 'Mighty', 'Stinky', 'Frozen', 'Rusty', 'Golden', 'Haunted', 'Crooked', 'Grand'];
  const second = ['Fortress', 'Outhouse', 'Palace', 'Tower', 'Throne', 'Hideout', 'Plumbing', 'Bathhouse', 'Castle', 'Privy', 'Lagoon', 'Citadel'];
  return `${first[n % first.length]} ${second[(n >>> 8) % second.length]}`;
}

/** The level a build stands for. Stars and the solution come later, from a game that beat it. */
export function toLevel(build, extra = {}) {
  const parts = { statics: GROUNDS[build.ground].isles.map(([from, to]) => isle(from, to)), blocks: [], enemies: [], bumpers: [], rotors: [], jets: [], pickups: [], drainEnds: [] };
  build.pieces.forEach((p, i) => {
    const had = [parts.blocks.length, parts.enemies.length];
    PIECES[p.t].put(parts, p.x, p.y, p.v);
    // each block and toilet remembers which piece of the build it is
    if (parts.blocks.length > had[0]) parts.blocks[had[0]] = { ...parts.blocks[had[0]], piece: i };
    if (parts.enemies.length > had[1]) parts.enemies[had[1]] = { ...parts.enemies[had[1]], piece: i };
  });
  const { drainEnds, ...lists } = parts;
  if (drainEnds.length === 2) lists.portals = [drain(drainEnds[0].x, drainEnds[0].y, drainEnds[1].x, drainEnds[1].y)];
  const plain = { ...level('custom', build.name || nameOf(build), build.world, [...build.ammo], lists), hint: '', mode: 4, stars: [0, 0], solution: [], ...extra };
  const key = TWIST_KEYS[build.twist];
  return key ? { ...applyTwist(plain, key), hint: `${TWISTS[key].name}! ${TWISTS[key].tip}` } : plain;
}

// ---------------------------------------------------------------- is it a proper build?
const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

/** True if this is a build at all: the right fields, known pieces, everything on the grid and inside the area. */
export function wellFormed(build) {
  if (!build || !whole(build.world, 0, WORLDS - 1) || !whole(build.ground, 0, GROUNDS.length - 1) || !whole(build.twist, 0, TWIST_KEYS.length - 1)) return false;
  if (!Array.isArray(build.ammo) || !whole(build.ammo.length, 1, MOST.throws) || !build.ammo.every((k) => whole(k, 0, 5))) return false;
  if (!Array.isArray(build.pieces) || build.pieces.length > MOST.pieces) return false;
  return build.pieces.every((p) => p && whole(p.t, 0, PIECES.length - 1) && whole(p.v, 0, PIECES[p.t].kinds - 1)
    && Number.isFinite(p.x) && Number.isFinite(p.y) && snap(p.x) === p.x && snap(p.y) === p.y
    && p.x >= AREA.x0 && p.x <= AREA.x1 && p.y >= AREA.y0 && p.y + PIECES[p.t].h <= AREA.y1 + 1e-6);
}

/** What the layout itself gets wrong: the pieces that have nothing under them, and how many pairs overlap. */
function faults(build) {
  const hanging = build.pieces.filter((p, i) => PIECES[p.t].stands && !restsAt(build, p.t, p.x, i).some((top) => Math.abs(top - p.y) < 0.03)).map((p) => PIECES[p.t].key);
  // pieces that only fill air (wind, bubbles) or water may share their space; everything else may only touch
  const solid = { ...build, pieces: build.pieces.filter((p) => !PIECES[p.t].air && !PIECES[p.t].wet) };
  return { hanging, pairs: overlaps(toLevel(solid)).filter((pair) => !/^static \d+ \/ static/.test(pair)).length };
}

/** What is wrong with a well-formed build, in words for the builder. Empty if nothing is. The physics has the last word (solver.js). */
export function problems(build) {
  const out = [], count = (key) => build.pieces.filter(COUNTED[key]).length;
  if (count('toilets') < 1) out.push('Put in at least one toilet.');
  for (const key of Object.keys(COUNTED)) if (count(key) > MOST[key]) out.push(`Too many ${key}: ${MOST[key]} at most.`);
  if (count('drains') === 1) out.push('A drain needs a second one to lead to.');
  const wet = build.pieces.filter((p) => PIECES[p.t].wet && GROUNDS[build.ground].isles.some(([from, to]) => p.x > from - 0.3 && p.x < to + 0.3));
  if (wet.length) out.push('A geyser needs open water under it.');
  const { hanging, pairs } = faults(build);
  for (const key of hanging) out.push(`A ${key} hangs in the air.`);
  if (pairs) out.push(pairs === 1 ? 'Two pieces are in each other\'s way.' : `${pairs} pairs of pieces are in each other's way.`);
  return [...new Set(out)];
}

// ---------------------------------------------------------------- codes
function bytesOf(build) {
  const w = new Writer().u8(1).u8(build.world).u8(build.ground).u8(build.twist).u8(build.ammo.length);
  for (const k of build.ammo) w.u8(k);
  w.u8(build.pieces.length);
  for (const p of build.pieces) w.u8(p.t).u8(Math.round((p.x - X0) / GRID)).u8(Math.round(p.y / GRID)).u8(p.v);
  return w.done();
}

/** The code of a build. `proof` is { score, tape } of a game that beat it; without one a code cannot be played by others. */
export function packLevel(build, proof = null) {
  const w = new Writer().bytes(bytesOf(build)), tape = proof?.tape ?? [];
  w.u32(proof?.score ?? 0).u8(tape.length);
  let last = 0;
  for (const s of tape) { w.varint(s.f - last).u8(s.k).i16(s.a).u16(s.p).varint(s.t + 1); last = s.f; }
  return pack(LEVEL_PREFIX, w.done());
}

/** { build, proof } from a code, or null if it is not the code of a proper build. proof is null if it carries none. */
export function unpackLevel(code) {
  const bytes = unpack(LEVEL_PREFIX, code, 700);
  if (!bytes) return null;
  try {
    const r = new Reader(bytes);
    if (r.u8() !== 1) return null;
    const build = { world: r.u8(), ground: r.u8(), twist: r.u8(), ammo: [...r.bytes(Math.min(r.u8(), MOST.throws + 1))], pieces: [] };
    const count = r.u8();
    if (count > MOST.pieces) return null;
    for (let i = 0; i < count; i += 1) build.pieces.push({ t: r.u8(), x: fix(X0 + r.u8() * GRID), y: fix(r.u8() * GRID), v: r.u8() });
    const score = r.u32(), shots = r.u8(), tape = [];
    let last = 0;
    for (let i = 0; i < shots; i += 1) { const f = last + r.varint(); tape.push({ f, k: r.u8(), a: r.i16(), p: r.u16(), t: r.varint() - 1 }); last = f; }
    if (r.left !== 0 || !wellFormed(build) || problems(build).length || !validTape(tape)) return null;
    return { build, proof: tape.length ? { score, tape } : null };
  } catch (e) {
    return null;
  }
}

/** Stars for a build come from the game that proved it: half of that score for two, three quarters for three. */
export const starsFor = (score) => [0.5, 0.75].map((f) => Math.round((score * f) / 100) * 100);

/**
 * Plays the proof of a build on the physics. Returns the level, with its stars, if that game really wins; else null.
 * `runTape` is replay.js's, handed in so that this file stays free of the simulation.
 */
export function proven(core, build, proof, runTape) {
  if (!proof?.tape?.length) return null;
  const stage = toLevel(build), { session, ok } = runTape(core, stage, proof.tape);
  return ok && session.result?.won ? { ...stage, stars: starsFor(session.score), best: session.score } : null;
}

/** How high a build reaches, in metres above the ground. */
export const tallest = (build) => build.pieces.reduce((top, p) => Math.max(top, p.y + PIECES[p.t].h), 0);

/**
 * A proof from a list of throws that a solver found (solver.js's shots, not a tape): the game is played through
 * once for its tape, and the tape is then checked the way a stranger's would be. Null if it does not win after all.
 */
export function proofFrom(core, build, shots, replay, runTape) {
  const session = replay(core, toLevel(build), shots);
  if (!session.result?.won) return null;
  const proof = { score: session.result.score, tape: session.tape.map((t) => ({ ...t })) };
  return proven(core, build, proof, runTape) ? proof : null;
}

/**
 * The physics has the last word on whether a build stands. While it does not, the piece that moves most is taken out
 * and the rest let down again. Returns the build that stands, or null if `tries` pieces later it still does not.
 * `stability` is solver.js's, handed in so that this file stays free of the simulation.
 */
export function standing(core, build, stability, tries = 6) {
  let now = build;
  for (let n = 0; n <= tries; n += 1) {
    if (!wellFormed(now) || problems(now).length) return null;
    const stage = toLevel(now), rest = stability(core, stage);
    if (!rest.problems.length) return now;
    const moved = [...stage.blocks, ...stage.enemies][rest.worst];
    if (!moved || moved.piece == null) return null;
    now = settle({ ...now, pieces: now.pieces.filter((_, i) => i !== moved.piece) });
  }
  return null;
}

// ---------------------------------------------------------------- from words (Ask Claude) to a build
const NAMES = { poop: 0, turd: 0, spit: 1, loogie: 1, runs: 2, squirts: 2, squirt: 2, puke: 3, hurl: 3, dung: 4, boulder: 4, pie: 5, cowpie: 5 };
const MAT_NAMES = { wood: 0, glass: 1, ice: 1, stone: 2 };
/** A word looked up in a table of ours: "constructor" and the like are not in it. */
const known = (table, word) => { const key = String(word ?? '').toLowerCase(); return Object.hasOwn(table, key) ? table[key] : undefined; };

/**
 * A build from a loosely written description: the JSON Ask Claude was asked for, which may be wrong in any way.
 * Unknown pieces are left out, numbers are clamped and put on the grid, standing pieces are let down onto what is
 * under them, and whatever is still in the way of something else is taken out. Returns null if nothing usable is left.
 */
export function fromWords(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.pieces)) return null;
  const int = (v, lo, hi, or) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : or);
  const twist = Math.max(0, TWIST_KEYS.indexOf(String(raw.twist ?? '').toLowerCase()));
  const ammo = (Array.isArray(raw.ammo) ? raw.ammo : []).map((k) => known(NAMES, k)).filter((k) => k != null).slice(0, MOST.throws);
  let build = { world: int(raw.world, 0, WORLDS - 1, 0), ground: int(raw.ground, 0, GROUNDS.length - 1, 0), twist, ammo: ammo.length ? ammo : [0, 0, 1, 0], pieces: [] };
  for (const p of raw.pieces.slice(0, 200)) {
    const t = known(TYPE, p?.t ?? p?.type), x = Number(p?.x), y = Number(p?.y ?? 0);
    if (t == null || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    const d = PIECES[t];
    const v = t === TYPE.king ? Math.max(0, MOVES.indexOf(String(p.move ?? 'none').toLowerCase())) : t === TYPE.spare ? (known(NAMES, p.terd) ?? 0)
      : d.kinds === 3 && d.group === 'blocks' ? (known(MAT_NAMES, p.m ?? p.material) ?? 0) : int(p.v, 0, d.kinds - 1, 0);
    build.pieces.push({ t, x: snap(Math.min(AREA.x1, Math.max(AREA.x0, x))), y: snap(Math.min(AREA.y1 - d.h, Math.max(0, y))), v });
  }
  build = settle(build);
  // too many of a kind: the last ones go. Then whatever is in the way of something else, the later piece first.
  for (const key of Object.keys(COUNTED)) { let n = 0; build.pieces = build.pieces.filter((p) => !COUNTED[key](p) || (n += 1) <= MOST[key]); }
  if (build.pieces.filter(COUNTED.drains).length === 1) build.pieces = build.pieces.filter((p) => p.t !== TYPE.drain);
  build.pieces = build.pieces.filter((p) => !PIECES[p.t].wet || !GROUNDS[build.ground].isles.some(([from, to]) => p.x > from - 0.3 && p.x < to + 0.3));
  build.pieces = build.pieces.slice(0, MOST.pieces);
  // whatever is still in the way of something else goes, the later piece first
  const bad = (b) => { const f = faults(b); return f.pairs + f.hanging.length; };
  for (let guard = 0; guard < 60 && bad(build) > 0; guard += 1) {
    let at = -1;
    for (let i = build.pieces.length - 1; i >= 0 && at < 0; i -= 1) if (bad(settle({ ...build, pieces: build.pieces.filter((_, k) => k !== i) })) < bad(build)) at = i;
    if (at < 0) break;
    build = settle({ ...build, pieces: build.pieces.filter((_, i) => i !== at) });
  }
  return wellFormed(build) && !problems(build).length ? build : null;
}
