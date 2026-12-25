// Stages made on the spot, for Endless and the Daily stage. A seed picks a ground plan, two or three buildings, a
// feature for the gap and something for the sky. Every seed the game uses comes from bank.js, where
// tools/bank.mjs has checked that the stage stands still and that a shaky hand can win it.
import { MAT, TERD } from '../sim/constants.js';
import { BANK } from './bank.js';
import { applyTwist, TWISTS } from './variants.js';
import {
  EDGE, ball, blade, boat, box, bucketHead, drain, fan, fix, frame, geyser, hang, isle, ledge, level, lift, on, pad, potty, ring, rollo, roof, spare, spritz, star, tnt,
} from './kit.js';

/** mulberry32: small, seeded, the same everywhere. */
export function rngOf(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- buildings
// Each takes a place x, dice and a difficulty (0..2) and returns blocks, enemies and its height. All fit in 2 units.
const { wood, glass, stone } = MAT;
const pick = (r, list) => list[Math.floor(r() * list.length)];
const guard = (r, hard, x, bottom) => (hard > 0 && r() < 0.18 + hard * 0.12 ? bucketHead(x, bottom) : potty(x, bottom));

function crown(r, hard, x, bottom, out) {
  const d = r();
  if (d < 0.3) out.enemies.push(rollo(x, bottom));
  else if (d < 0.5) { out.blocks.push(box(glass, x, bottom, 0.7, 0.6)); out.enemies.push(potty(x, bottom + 0.6)); }
  else if (d < 0.65) out.blocks.push(roof(glass, x, bottom, 1.6, 0.9));
  else if (d < 0.8) out.blocks.push(box(glass, x - 0.4, bottom, 0.5, 0.8), box(glass, x + 0.4, bottom, 0.5, 0.8));
}
const BUILDINGS = {
  hut(x, r, hard) {
    const m = pick(r, [wood, glass]), out = { blocks: frame(m, x, 0, 1.4, 1.2), enemies: [guard(r, hard, x, 0)] };
    crown(r, hard, x, 1.6, out);
    return out;
  },
  tower(x, r, hard) {
    const low = pick(r, [wood, hard ? stone : wood]), high = pick(r, [wood, glass]), out = { blocks: [...frame(low, x, 0, 1.5, 1.3), ...frame(high, x, 1.7, 1.3, 1.15)], enemies: [guard(r, hard, x, 1.7)] };
    if (r() < 0.45) out.enemies.push(potty(x)); else if (r() < 0.6) out.blocks.push(tnt(x));
    if (r() < 0.5) crown(r, hard, x, 3.25, out);
    return out;
  },
  pedestal(x, r, hard) {
    const h = 0.7 + r() * 0.7, m = pick(r, [wood, wood, stone]), out = { blocks: [box(m, x, 0, 0.9, fix(h)), box(glass, x, fix(h), 0.8, 0.7)], enemies: [guard(r, hard, x, fix(h) + 0.7)] };
    if (r() < 0.5) out.blocks.push(box(wood, x - 0.75, 0, 0.4, 1.5));
    return out;
  },
  powder(x, r, hard) {
    const out = { blocks: [...frame(pick(r, [wood, hard ? stone : wood]), x, 0, 1.5, 1.2), tnt(x)], enemies: [guard(r, hard, x, 1.6)] };
    if (r() < 0.4) out.blocks.push(box(glass, x - 0.72, 1.6, 0.4, 1.1));
    return out;
  },
  bunker(x, r, hard) {
    const out = { blocks: [box(stone, x - 0.75, 0, 0.4, 1.2), box(stone, x + 0.75, 0, 0.4, 1.2), box(hard > 1 ? stone : wood, x, 1.2, 1.95, 0.4)], enemies: [potty(x)] };
    if (r() < 0.6) out.enemies.push(r() < 0.5 ? spritz(x, 1.6) : guard(r, hard, x, 1.6)); else out.blocks.push(tnt(x, 1.6, 0.7));
    return out;
  },
  dominoes(x, r) {
    const h = fix(1.7 + r() * 0.5), out = { blocks: [box(wood, x - 0.75, 0, 0.4, h), box(wood, x + 0.75, 0, 0.4, h)], enemies: [potty(x)] };
    return out;
  },
  scaffold(x, r, hard) {
    const out = { blocks: [...frame(glass, x, 0, 1.4, 1.1), ...frame(glass, x, 1.5, 1.4, 1.1), ...frame(glass, x, 3.0, 1.3, 1.1)], enemies: [guard(r, hard, x, 1.5), potty(x, 3.0)] };
    return out;
  },
};
const BY_TIER = [['hut', 'pedestal', 'tower', 'dominoes', 'powder'], ['hut', 'tower', 'powder', 'bunker', 'pedestal', 'scaffold'], ['tower', 'powder', 'bunker', 'scaffold', 'hut', 'pedestal']];

// ---------------------------------------------------------------- what fills the gap between two islands, and the sky
const MID = 1.25;
const GAP = {
  geyser: (r) => ({ jets: [geyser(MID, 5.2, 1.1, 42, r() < 0.5 ? 0 : 2.8)] }),
  boat: (r, hard) => { const m = boat(MID, 0.35, 0.8); return { movers: [m], riders: [on(m, r() < 0.75 || !hard ? potty : bucketHead)] }; },
  lift: (r) => { const m = lift(MID, 2.0, 0, 0.9, 0.7, r() * 6, 1.2); return { movers: [m], riders: [on(m, potty)] }; },
  bridge: (r) => ({ blocks: [box(pick(r, [glass, wood]), MID, 0, 2.4, 0.4)], enemies: [potty(MID - 0.5, 0.4), potty(MID + 0.5, 0.4)] }),
  blade: (r) => ({ rotors: blade(MID, 2.9, 2.2, 1.2 + r() * 0.5) }),
};
const SKY = {
  ring: (r) => ({ bumpers: [ring(fix(MID - 0.6 + r() * 1.2), 5.4, 1.1)] }),
  weight: (r, tall) => {
    const at = tall.reduce((a, b) => (a.h < b.h ? a : b)), low = Math.max(at.h + 0.5, 3.0);
    return low > 4 ? {} : { statics: [ledge(at.x, 5.9, 1.9, 0.6)], blocks: [hang(r() < 0.5 ? ball(stone, at.x, fix(low), 1.0) : box(stone, at.x, fix(low), 0.9, 0.9), 5.95, 2)] };
  },
  star: (r) => ({ pickups: [star(fix(-0.6 + r() * 3), 5.6)] }),
  spare: (r) => ({ pickups: [spare(fix(0.2 + r() * 2), 5.8)] }),
  wind: () => ({ jets: [fan(1.3, 5.4, 6.2, 2.8, -16)] }),
};

const ADJECTIVE = ['Soggy', 'Clogged', 'Royal', 'Leaky', 'Wobbly', 'Gassy', 'Rusty', 'Backed-Up', 'Slippery', 'Steaming', 'Double-Ply', 'Unflushed', 'Overflowing', 'Squeaky', 'Dripping', 'Suspicious'];
const NOUN = ['Bottom', 'Bowl', 'Throne', 'Cistern', 'Plunge', 'Gasket', 'Lagoon', 'U-Bend', 'Manor', 'Drain', 'Powder Room', 'Outhouse', 'Ballcock', 'Stall', 'Pipeworks', 'Business'];

/** The stage of a seed. tier 0 is gentle, 1 brings in the newer pieces, 2 is stone and Bucketheads. */
export function generate(seed, tier, world = 0) {
  const r = rngOf(seed * 7 + tier * 1000003);
  const parts = { statics: [], blocks: [], enemies: [], bumpers: [], movers: [], rotors: [], jets: [], pickups: [], portals: [] };
  const add = (some) => { for (const key of Object.keys(some)) (parts[key === 'riders' ? 'enemies' : key]).push(...some[key]); };
  const build = (x) => {
    const made = BUILDINGS[pick(r, BY_TIER[tier])](x, r, tier);
    add(made);
    return { x, h: Math.max(...made.blocks.map((b) => b.y + b.h / 2), ...made.enemies.map((e) => e.y + 0.55)) };
  };
  const plan = r(), tall = [];
  if (plan < 0.34) {
    add({ statics: [isle(-1.95, 4.45)] });
    for (const x of tier === 0 || r() < 0.5 ? [0.2, 3.1] : [-0.85, 1.25, 3.35]) tall.push(build(x));
    if (r() < 0.6 && tall.length === 2) add({ bumpers: [pad(-1.2, 0, 1.2)] });
  } else {
    add({ statics: [isle(-1.95, 0.15), isle(2.35, 4.45)] });
    tall.push(build(-0.9), build(3.4));
    add(GAP[pick(r, tier === 0 ? ['geyser', 'boat', 'bridge'] : ['geyser', 'boat', 'lift', 'bridge', 'blade'])](r, tier));
  }
  if (r() < 0.45 + tier * 0.2) add(SKY[pick(r, tier === 0 ? ['star', 'spare', 'ring'] : ['ring', 'weight', 'star', 'spare', 'wind'])](r, tall));
  // a drain in front that leads above the last building, if it is low enough
  if (tier > 0 && r() < 0.4 && !parts.jets.length && !parts.rotors.length && tall.at(-1).h < 4 && !parts.statics.some((s) => s.y > 4)) add({ portals: [drain(-0.9, fix(Math.max(tall[0].h + 0.8, 3)), 3.2, 5.7)] });
  // toilets come first, planks after: at least two, at most five
  parts.enemies = parts.enemies.slice(0, 5);
  const pool = tier === 0 ? [TERD.turd, TERD.turd, TERD.spit, TERD.squirt] : [TERD.turd, TERD.turd, TERD.spit, TERD.squirt, TERD.hurl, TERD.boulder, TERD.cowpie];
  const ammo = Array.from({ length: Math.min(5, 3 + Math.ceil(parts.enemies.length / 2) + (tier === 0 ? 1 : 0)) }, () => pick(r, pool));
  if (!ammo.includes(TERD.turd)) ammo[0] = TERD.turd;
  const name = `${pick(r, ADJECTIVE)} ${pick(r, NOUN)}`;
  // riders of moving things must follow the blocks, as in every level: the game counts pieces in load order
  const stage = level(`x${tier}-${seed}`, name, world, ammo, { ...parts, hint: '', stars: [0, 0], solution: [] });
  return tier > 0 && r() < 0.25 + tier * 0.15 ? applyTwist(stage, pick(r, Object.keys(TWISTS).filter((k) => k !== 'heavy'))) : stage;
}

/** Stage n of the bank for a tier, with the star scores found when it was checked. */
export function banked(tier, n, world) {
  const list = BANK[tier], [seed, best] = list[((n % list.length) + list.length) % list.length];
  return { ...generate(seed, tier, world), stars: [best * 45, best * 75], mode: 3 };
}

// ---------------------------------------------------------------- endless runs
export const HEARTS = 3;
const tierOf = (n) => (n <= 4 ? 0 : n <= 10 ? 1 : 2);
/** Stage n (from 1) of a run. A run's seed shuffles the bank, so no two runs are alike and nothing repeats early. */
export function endlessStage(run, n) {
  const tier = tierOf(n), size = BANK[tier].length, first = [1, 5, 11][tier], r = rngOf(run * 31 + tier);
  // a full-cycle walk through the bank: a stride that shares no factor with its size
  const start = Math.floor(r() * size), strides = [7, 11, 13, 17, 19, 23, 29, 31].filter((k) => size % k), stride = strides[Math.floor(r() * strides.length)];
  return banked(tier, start + (n - first) * stride, (Math.floor((n - 1) / 3) + (run % 4)) % 4);
}

/** What a finished stage does to a run: { seed, n, hearts, score }. Every fifth stage gives a heart back. */
export function afterStage(run, won, score) {
  if (!won) return { ...run, hearts: run.hearts - 1 };
  const n = run.n + 1;
  return { ...run, n, score: run.score + score, hearts: Math.min(HEARTS, run.hearts + (run.n % 5 === 0 ? 1 : 0)) };
}

// ---------------------------------------------------------------- the stage of the day
const DAY = 86400000;
/** Days since 1 January 2026 on the player's own calendar. */
export const dayNumber = (date) => Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(2026, 0, 1)) / DAY);
/** The same stage for everyone on the same date: harder at the weekend. */
export function dailyStage(day) {
  const weekday = (((day + 4) % 7) + 7) % 7;                                   // 1 January 2026 was a Thursday
  return banked(weekday === 0 || weekday === 6 ? 2 : 1, day * 5 + 3, ((day % 4) + 4) % 4);
}
/** Days in a row, given the last day played and the streak then. */
export const streakOn = (day, last, streak) => (last === day ? streak : last === day - 1 ? streak + 1 : 1);
