// Plays, checks and solves stages without a screen. The tools (tools/solve.mjs), the tests, the level editor, the
// Coach and Ask Claude all go through this, so they agree with the game: everything runs through Session.
// A solution is a list of throws { angle, power, tapFrame, wait }: each is made 60 frames (plus `wait`, if any) after
// aiming becomes possible, and tapped `tapFrame` frames later (null = never).
import { Session, firstPieceId } from './session.js';
import { BOSS, CLASS, EVT, MAT, MIN_SPEED, STRIDE_BODY, STRIDE_EVENT, TERD_INFO } from './constants.js';

export const SETTLE_BEFORE_SHOT = 60;
const REST_FRAMES = 300;
const MAX_DRIFT = 0.03;
const TAIL_LIMIT = 1200;

/** mulberry32: a small seeded generator, so searches are reproducible. */
export function rngOf(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const stepMany = (session, n) => {
  for (let i = 0; i < n; i += 1) session.step();
};

function playShot(session, shot) {
  if (!session.fire(shot.angle, shot.power)) return;
  for (let i = 0; session.phase === 'flight' && i < 2000; i += 1) {
    if (i === shot.tapFrame) session.tap();
    session.step();
  }
}

/** The canonical firing policy. With `finish`, steps on until the session ends. */
export function replay(core, level, shots, finish = true) {
  const session = new Session(core, level);
  for (const shot of shots) {
    if (session.result || session.phase !== 'aim') break;
    stepMany(session, SETTLE_BEFORE_SHOT + (shot.wait ?? 0));
    playShot(session, shot);
  }
  for (let i = 0; finish && !session.result && i < TAIL_LIMIT; i += 1) session.step();
  return session;
}

function positions(core) {
  const out = new Map();
  const bodies = core.bodies;
  for (let i = 0; i < bodies.length; i += STRIDE_BODY) {
    if (bodies[i + 1] !== CLASS.static) out.set(bodies[i], [bodies[i + 4], bodies[i + 5]]);
  }
  return out;
}

function harmfulEvents(core) {
  const bad = [EVT.BREAK, EVT.KILL, EVT.DAMAGE];
  let count = 0;
  for (let i = 0; i < core.eventCount; i += 1) {
    if (bad.includes(core.events[i * STRIDE_EVENT])) count += 1;
  }
  return count;
}

function maxDrift(before, after) {
  let worst = 0;
  for (const [id, [x, y]] of before) {
    const now = after.get(id);
    worst = Math.max(worst, now ? Math.hypot(now[0] - x, now[1] - y) : Infinity);
  }
  return worst;
}

/** Loads a level and lets it rest with no shots. `worst` is the place, in blocks then enemies, of what moved most. */
export function stability(core, level) {
  const session = new Session(core, level);
  // Ids count up in load order. Riders of a moving basket are meant to move.
  const first = firstPieceId(level);
  const start = new Map([...level.blocks, ...level.enemies]
    .map((p, i) => [first + i, p]).filter(([, p]) => !p.rides).map(([id, p]) => [id, [p.x, p.y]]));
  let harm = 0;
  for (let i = 0; i < REST_FRAMES; i += 1) {
    session.step();
    harm += harmfulEvents(core);
  }
  const end = positions(core), drift = maxDrift(start, end);
  // the piece that moved most: the first thing to take out of a build that will not stand
  let worst = 0, far = 0;
  for (const [id, [x, y]] of start) { const now = end.get(id), d = now ? Math.hypot(now[0] - x, now[1] - y) : Infinity; if (d > far) { far = d; worst = id; } }
  const problems = [];
  if (harm) problems.push(`${harm} damage events at rest`);
  if (!(drift < MAX_DRIFT)) problems.push(`drift ${drift.toFixed(3)} m`);
  if (!core.settled) problems.push('not settled');
  return { drift, problems, worst: worst - first };
}

// ---------------------------------------------------------------- search

const round = (v, places = 4) => Number(v.toFixed(places));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const TAPPABLE_FRAMES = [8, 90];

/** A King who blows or shields must be caught at the right moment: there a throw may wait a while first. */
const timed = (level) => level.enemies.some((e) => e.boss === BOSS.blow || e.boss === BOSS.shield);

function randomShot(rng, waits) {
  const tap = rng() < 0.6 ? Math.floor(TAPPABLE_FRAMES[0] + rng() * (TAPPABLE_FRAMES[1] - 8)) : null;
  const shot = { angle: round(-0.15 + rng() * 1.45), power: round(0.3 + rng() * 0.7), tapFrame: tap };
  return waits ? { ...shot, wait: 30 * Math.floor(rng() * 9) } : shot;
}

function nudge(shot, rng, scale) {
  const tap = shot.tapFrame === null ? null : clamp(shot.tapFrame + Math.round((rng() - 0.5) * 16 * scale), 1, 140);
  return {
    ...shot,
    angle: round(clamp(shot.angle + (rng() - 0.5) * 0.14 * scale, -0.2, 1.45)),
    power: round(clamp(shot.power + (rng() - 0.5) * 0.14 * scale, 0.2, 1)),
    tapFrame: tap,
  };
}

/** Plays a prefix and rates it: finished wins by final score, partial games by progress. */
function evaluate(core, level, shots) {
  const session = replay(core, level, shots, false);
  const lastShot = shots.length === level.ammo.length;
  if (session.enemiesAlive === 0 || lastShot) {
    for (let i = 0; !session.result && i < TAIL_LIMIT; i += 1) session.step();
  }
  const won = session.result?.won === true;
  const killed = level.enemies.length - session.enemiesAlive;
  const value = won ? 1e6 + session.score : killed * 20000 + session.score;
  return { shots, won, score: session.score, value };
}

function exploreShot(core, level, prefix, rng, budget) {
  const tried = [];
  const attempt = (shot) => tried.push(evaluate(core, level, [...prefix, shot]));
  for (let i = 0; i < budget; i += 1) attempt(randomShot(rng, timed(level)));
  const seeds = [...tried].sort((a, b) => b.value - a.value).slice(0, 4);
  for (const seed of seeds) {
    for (let i = 0; i < budget / 10; i += 1) attempt(nudge(seed.shots.at(-1), rng, i % 2 ? 1 : 0.35));
  }
  return tried.sort((a, b) => b.value - a.value);
}

/** Beam search, shot by shot. Returns the best winning game or null. */
export function search(core, level, seed, { budget = 160, width = 3, deadline = 40000 } = {}) {
  const rng = rngOf(seed);
  const started = performance.now();
  let beam = [{ shots: [] }];
  let best = null;
  for (let depth = 0; depth < level.ammo.length && beam.length; depth += 1) {
    const share = Math.ceil((depth === 0 ? budget * 2 : budget) / beam.length);
    const tried = beam.flatMap((b) => exploreShot(core, level, b.shots, rng, share)).sort((a, b) => b.value - a.value);
    const win = tried.find((t) => t.won);
    if (win && (!best || win.score > best.score)) best = win;
    beam = tried.filter((t) => !t.won).slice(0, width);
    // A further shot loses a 10000 bonus, so stop once a win is out of reach of later ones.
    if (best && (depth >= 1 || performance.now() - started > deadline)) break;
  }
  return best;
}

export const thresholds = (score) => [0.5, 0.78].map((f) => Math.round((score * f) / 100) * 100);

/** Share of 200 seeded random games that win. */
export function winRate(core, level, games = 200, seed = 1234) {
  const rng = rngOf(seed);
  let wins = 0;
  for (let g = 0; g < games; g += 1) {
    const shots = level.ammo.map(() => ({
      angle: 0.1 + rng() * 1.2,
      power: 0.3 + rng() * 0.7,
      tapFrame: rng() < 0.5 ? 10 + Math.floor(rng() * 61) : null,
    }));
    if (replay(core, level, shots).result?.won) wins += 1;
  }
  return wins / games;
}


// ---------------------------------------------------------------- trying throws out, and solving fast
// For the Coach, the level editor and Ask Claude, on a phone: only throws that are aimed at something are tried, each
// from a snapshot of the game as it stands.

/** What one throw does from where the game stands. The game is put back as it was. Null if no throw can be made. */
export function tryThrow(session, shot, limit = 1500) {
  const mark = session.mark(), foes = session.enemiesAlive, had = session.score;
  let out = null;
  if (session.fire(shot.angle, shot.power)) {
    for (let i = 0; session.phase === 'flight' && i < limit; i += 1) {
      if (i === shot.tapFrame) session.tap();
      session.step();
    }
    // with nobody left, see it through to the result and its score
    for (let i = 0; session.enemiesAlive === 0 && !session.result && i < TAIL_LIMIT; i += 1) session.step();
    out = { won: session.result?.won === true, kills: foes - session.enemiesAlive, left: session.enemiesAlive, gain: session.score - had, score: session.score };
  }
  session.back(mark);
  return out;
}

/** How good the outcome of tryThrow is: a win beats everything, then toilets, then points. */
export const worth = (out) => (out ? (out.won ? 1e6 : 0) + out.kills * 20000 + out.gain : -1);

/** What is worth aiming at right now: every toilet, every crate of powder, everything that hangs on a chain. */
export function targets(session) {
  const { level } = session, bodies = session.core.bodies, first = firstPieceId(level), tied = new Set(), out = [];
  [...level.blocks, ...level.enemies].forEach((p, i) => { if (p.tie && p.tie.snap > 0) tied.add(first + i); });
  for (let i = 0; i < bodies.length; i += STRIDE_BODY) {
    const cls = bodies[i + 1], kind = bodies[i + 2];
    const what = cls === CLASS.enemy ? 'toilet' : cls === CLASS.block && kind === MAT.tnt ? 'powder' : tied.has(bodies[i]) ? 'weight' : null;
    if (what) out.push({ what, id: bodies[i], kind, x: bodies[i + 4], y: bodies[i + 5] });
  }
  return out;
}

const speedOf = (kind, power) => MIN_SPEED + (TERD_INFO[kind].maxSpeed - MIN_SPEED) * power;

/**
 * The flat throw and the lob that pass closest to a point at this power: up to two of { angle, miss, frames }, frames
 * being how long the terd flies to get there. It asks the game's own preview, so gravity, wind and steady jets count.
 */
export function aims(core, launcher, kind, target, power) {
  const speed = speedOf(kind, power), EVERY = 2, tried = [];
  for (let angle = -0.2; angle <= 1.45; angle += 0.03) {
    const path = core.predict(launcher.x, launcher.y, Math.cos(angle) * speed, Math.sin(angle) * speed, 150, EVERY);
    let miss = 99, at = 0;
    for (let i = 0; i < path.length; i += 2) {
      const d = Math.hypot(path[i] - target.x, path[i + 1] - target.y);
      if (d < miss) { miss = d; at = i / 2; }
    }
    tried.push({ angle: round(angle), miss, frames: at * EVERY });
  }
  const dips = tried.filter((t, i) => t.miss < 0.45 && (i === 0 || t.miss <= tried[i - 1].miss) && (i === tried.length - 1 || t.miss < tried[i + 1].miss));
  return dips.length > 1 ? [dips[0], dips.at(-1)] : dips;
}

/** When to tap a terd of this kind that reaches its target after `frames`: the taps worth trying, null = no tap. */
function tapsFor(kind, frames) {
  const near = (before) => Math.max(2, frames - before);
  switch (TERD_INFO[kind]?.ability) {
    case 'boost': return [null, 6];
    case 'split3': return [null, Math.max(2, Math.round(frames * 0.55))];
    case 'spray': return [near(14), null];
    case 'slam': return [null, near(6)];
    case 'bomb': return [near(2), null];
    default: return [null];
  }
}

/** Throws worth trying from here with the terd in hand: at every target, flat and lobbed, at three strengths. */
export function candidates(session, rng, limit = 16) {
  const { core, level } = session, kind = session.currentKind, out = [];
  if (kind < 0) return out;
  for (const target of targets(session)) {
    for (const power of [1, 0.8, 0.62]) {
      for (const aim of aims(core, level.launcher, kind, target, power)) {
        for (const tapFrame of tapsFor(kind, aim.frames)) out.push({ angle: aim.angle, power, tapFrame, at: target.what });
      }
    }
  }
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out.slice(0, limit);
}

/**
 * Looks for a winning game a throw at a time, trying only aimed throws. A generator: every next() tries one throw and
 * yields { tried, depth, found }, so a page can spread the work over its frames. Returns { shots, score } or null.
 */
export function* quickSolve(core, level, { width = 2, perShot = 14, seed = 7 } = {}) {
  const rng = rngOf(seed), waits = timed(level) ? [0, 90, 180] : [0];
  let beam = [{ shots: [] }], best = null, tried = 0;
  for (let depth = 0; depth < 9 && beam.length && !best; depth += 1) {
    const next = [];
    for (const node of beam) {
      for (const wait of waits) {
        const session = replay(core, level, node.shots, false);
        if (session.result || session.phase !== 'aim' || session.ammoLeft <= 0) continue;
        stepMany(session, SETTLE_BEFORE_SHOT + wait);
        for (const c of candidates(session, rng, perShot)) {
          const out = tryThrow(session, c);
          tried += 1;
          if (out) {
            const shot = { angle: c.angle, power: c.power, tapFrame: c.tapFrame, ...(wait ? { wait } : {}) };
            const entry = { shots: [...node.shots, shot], value: worth(out), won: out.won, score: out.score };
            if (out.won && (!best || entry.score > best.score)) best = entry;
            next.push(entry);
          }
          yield { tried, depth, found: !!best };
        }
      }
    }
    beam = next.filter((n) => !n.won).sort((a, b) => b.value - a.value).slice(0, width);
  }
  if (!best) return null;
  // the canonical replay has the last word
  const check = replay(core, level, best.shots);
  return check.result?.won ? { shots: best.shots, score: check.score } : null;
}

/**
 * quickSolve a few milliseconds at a time, so that a page stays alive while it runs: resolves like solveNow, or null
 * when `budget` milliseconds were not enough. Rejects with { code: 'cancelled' } when `signal` is aborted. `core`
 * must not be the one that is on screen: every step loads the level into it anew.
 */
export async function solveInSlices(core, level, { signal = null, budget = 9000, slice = 7, onStep = null, ...options } = {}) {
  const run = quickSolve(core, level, options), started = performance.now();
  for (;;) {
    const until = performance.now() + slice;
    let step;
    do { step = run.next(); } while (!step.done && performance.now() < until);
    if (step.done) return step.value;
    if (signal && signal.aborted) throw { code: 'cancelled', message: 'stopped' };
    if (performance.now() - started >= budget) return null;
    if (onStep) onStep(step.value);
    await new Promise((resolve) => { setTimeout(resolve, 0); });
  }
}

/** quickSolve run to its end in one go, for tools and tests. */
export function solveNow(core, level, options) {
  const run = quickSolve(core, level, options);
  for (;;) {
    const step = run.next();
    if (step.done) return step.value;
  }
}
