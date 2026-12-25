// Every level comes three ways. The original; a Remix, the set mirrored and re-equipped with other terds; and a
// Twist, the original set with one rule of the world changed. All of them are plain level data, so the solver, the
// tests and the game treat them alike.
import { ENEMY, ENEMY_INFO, MAT, SHAPE, STATIC, TERD } from '../sim/constants.js';
import { fix } from './kit.js';

export const MODES = ['Original', 'Remix', 'Twist'];

/** What a Twist can change. The core reads gravity, wind, bounce, boom and size; `glass` changes the set, `dark` the light. */
export const TWISTS = {
  moon: { name: 'Moon Flush', tip: 'Low gravity. Everything floats.', icon: 'moon', gravity: 0.5 },
  heavy: { name: 'Heavy Day', tip: 'Strong gravity. Throw harder.', icon: 'weight', gravity: 1.45 },
  head: { name: 'Headwind', tip: 'The wind blows your throws back.', icon: 'wind', wind: -4 },
  tail: { name: 'Tailwind', tip: 'The wind carries your throws along.', icon: 'wind', wind: 4 },
  rubber: { name: 'Rubber Terds', tip: 'They bounce, and bounce, and bounce.', icon: 'ball', bounce: 1.8 },
  boom: { name: 'Explosive Diet', tip: 'Every terd goes bang.', icon: 'bomb', boom: true },
  giant: { name: 'Super Size', tip: 'Terds are half as big again.', icon: 'big', size: 1.5 },
  glass: { name: 'Glass House', tip: 'Everything is made of glass.', icon: 'glass', glass: true },
  dark: { name: 'Lights Out', tip: 'You can only see so far.', icon: 'moon', dark: true },
};
const TWIST_OF = [
  'moon', 'rubber', 'boom', 'giant', 'glass', 'dark', 'tail', 'boom', 'moon', 'rubber',
  'giant', 'dark', 'rubber', 'head', 'heavy', 'boom', 'moon', 'giant', 'dark', 'tail',
  'dark', 'moon', 'glass', 'rubber', 'boom', 'head', 'rubber', 'dark', 'giant', 'moon',
  'glass', 'giant', 'tail', 'boom', 'heavy', 'dark', 'moon', 'rubber', 'glass', 'giant',
  'moon', 'rubber', 'boom', 'giant', 'dark', 'rubber', 'tail', 'boom', 'moon', 'giant',
];

const LETTER = { t: TERD.turd, s: TERD.spit, r: TERD.squirt, p: TERD.hurl, d: TERD.boulder, c: TERD.cowpie };
/** The terds of each Remix, in throwing order: t poop, s spit, r runs, p puke, d dung, c cow pie. */
const REMIX_AMMO = [
  'stts', 'trts', 'ttrt', 'stst', 'trst', 'tpts', 'strtt', 'trtst', 'ttrst', 'tsrttst',
  'stt', 'trtp', 'stst', 'trtt', 'trtt', 'srtt', 'tstt', 'trtt', 'sttp', 'tpttrpt',
  'stctt', 'trtst', 'ctst', 'tcstt', 'ttctt', 'trtct', 'cttst', 'tcrtt', 'tctst', 'tccttct',
  'cdt', 'tdtc', 'ctds', 'dtct', 'ctdt', 'tctdt', 'dtsct', 'tcstd', 'dcttc', 'dctd',
  'tsrt', 'ctst', 'dtc', 'trtsc', 'tstc', 'dtcs', 'strtt', 'dcstt', 'tptcs', 'tdtctst',
];

// ---------------------------------------------------------------- mirroring
const MID = 1.3;                                          // the middle of the strip sets are built in
const flipPhase = (a) => fix(Math.PI - a);

/** The set seen from the other side. Launcher and cliff stay where they are. A long-range stage names its own middle. */
export function mirror(level) {
  const out = { ...level }, mid = level.mid ?? MID;
  const flip = (x) => fix(2 * mid - x), at = (p) => ({ ...p, x: flip(p.x) }), tilted = (p) => ({ ...at(p), a: -(p.a ?? 0) });
  const each = (key, fn) => { if (level[key]) out[key] = level[key].map(fn); };
  const tied = (p) => (p.tie ? { ...p, tie: { ...p.tie, x: flip(p.tie.x) } } : p);
  each('statics', tilted); each('bumpers', tilted);
  each('blocks', (p) => tied(tilted(p))); each('enemies', (p) => tied(at(p)));
  each('movers', (m) => ({ ...m, cx: flip(m.cx), phase: flipPhase(m.phase), rate: -m.rate }));
  each('rotors', (r) => ({ ...at(r), phase: flipPhase(r.phase), rate: -r.rate }));
  each('jets', at); each('pickups', at); each('decor', at);
  each('portals', (p) => ({ ...p, ax: flip(p.ax), bx: flip(p.bx) }));
  each('cables', (c) => ({ x0: flip(c.x1), y0: c.y1, x1: flip(c.x0), y1: c.y0 }));
  if (level.wheel) out.wheel = { ...level.wheel, cx: flip(level.wheel.cx), phase: flipPhase(level.wheel.phase) };
  return out;
}

// ---------------------------------------------------------------- remix
const square = (b) => b.s === SHAPE.box && Math.abs(b.w - b.h) < 0.05 && b.w >= 0.7 && b.w <= 0.95;

/** A potty puts a bucket on. He is taller with it, so only where there is headroom. */
function promote(level, wanted) {
  const grow = ENEMY_INFO[ENEMY.bucket].h - ENEMY_INFO[ENEMY.potty].h;
  const roomy = (e) => level.blocks.every((b) => b.tie || Math.abs(b.x - e.x) >= (b.w + 0.8) / 2 || b.y < e.y || b.y - b.h / 2 >= e.y + 0.45 + grow + 0.02);
  const candidates = level.enemies.filter((e) => e.k === ENEMY.potty && !e.tie && roomy(e));
  const chosen = new Set(candidates.slice(0, wanted));
  return level.enemies.map((e) => (chosen.has(e) ? { ...e, k: ENEMY.bucket, y: fix(e.y + grow / 2) } : e));
}

function remix(level, index) {
  const set = level.flips === false ? { ...level } : mirror(level);
  // one crate turns out to be full of TNT, and small wooden and glass pieces change places
  let powder = set.blocks.some((b) => b.m === MAT.tnt) ? 0 : 1;
  set.blocks = set.blocks.map((b) => {
    if (powder && b.m === MAT.wood && square(b) && !b.tie) { powder -= 1; return { ...b, m: MAT.tnt }; }
    if (b.m <= MAT.glass && b.s === SHAPE.box && b.w < 1 && b.h < 1 && !b.tie) return { ...b, m: b.m === MAT.wood ? MAT.glass : MAT.wood };
    return b;
  });
  set.enemies = promote(set, index < 5 ? 0 : 1);
  return { ...set, id: level.id + 'r', mode: 1, ammo: [...REMIX_AMMO[index]].map((c) => LETTER[c]), hint: level.flips === false ? 'Same place, other terds.' : 'Same mess, other way round.' };
}

// ---------------------------------------------------------------- twist
export function applyTwist(level, key) {
  const { glass, ...rules } = TWISTS[key];
  const set = { ...level, twist: { key, ...rules }, hint: `${rules.name}! ${rules.tip}` };
  if (glass) set.blocks = level.blocks.map((b) => (b.m === MAT.wood || (b.m === MAT.stone && !b.tie) ? { ...b, m: MAT.glass } : b));
  return set;
}
const twist = (level, index) => ({ ...applyTwist(level, TWIST_OF[index]), id: level.id + 't', mode: 2 });

/** The level at `index` in its Remix (1) or Twist (2). */
export const variant = (level, index, mode) => (mode === 1 ? remix(level, index) : mode === 2 ? twist(level, index) : { ...level, mode: 0 });
