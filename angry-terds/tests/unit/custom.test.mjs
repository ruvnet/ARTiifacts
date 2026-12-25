// Levels that players and Ask Claude build (ADR-024): the catalogue, placing, repair, codes from strangers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWasm } from '../../tools/solve.mjs';
import { stability, solveNow, replay, rngOf } from '../../web/src/sim/solver.js';
import { runTape } from '../../web/src/sim/replay.js';
import { pack } from '../../web/src/share/bytes.js';
import { needs } from '../../web/src/levels/needs.js';
import {
  AREA, GROUNDS, MOST, PIECES, TYPE, TWIST_KEYS, WORLDS, emptyBuild, fromWords, nameOf, packLevel, place, problems, proven, restsAt, settle, snap, starsFor,
  toLevel, unpackLevel, wellFormed,
} from '../../web/src/levels/custom.js';

const core = await loadWasm();
/** Puts pieces down the way the editor does: [key, x, y under the finger, variant]. */
function built(list, base = {}) {
  const b = { ...emptyBuild(), ...base };
  for (const [key, x, y = 0, v = 0] of list) {
    const at = place(b, TYPE[key], x, y);
    assert.ok(at, `${key} at ${x} has a place`);
    b.pieces.push({ t: TYPE[key], ...at, v });
  }
  return b;
}
const fort = () => built([['crate', 0, 0], ['crate', 1.6, 0, 1], ['plank', 0.8, 2], ['potty', 0.8, 5], ['powder', 2.5, 0], ['king', 3.6, 0, 1], ['ring', -1, 3], ['star', 0.5, 4.2]]);

test('the catalogue: every piece is chunky, has its variants and builds into a level', () => {
  assert.ok(PIECES.length <= 255 && TWIST_KEYS.length === 10 && GROUNDS.length === 4);
  for (const [i, d] of PIECES.entries()) {
    assert.equal(TYPE[d.key], i);
    assert.ok(Math.min(d.w, d.h) >= 0.35 && d.kinds >= 1, d.key);
    for (let v = 0; v < d.kinds; v += 1) {
      const ground = d.wet ? 1 : 0, x = d.wet ? 1.6 : 1, b = { ...emptyBuild(), ground, pieces: [{ t: i, x, y: d.stands || d.wet ? 0 : 2, v }] };
      const level = toLevel(d.key === 'drain' ? { ...b, pieces: [...b.pieces, { t: i, x: 3, y: 3, v }] } : b);
      const made = level.blocks.length + level.enemies.length + level.statics.length - GROUNDS[ground].isles.length + (level.bumpers?.length ?? 0) + (level.rotors?.length ?? 0) + (level.jets?.length ?? 0) + (level.portals?.length ?? 0) + (level.pickups?.length ?? 0);
      assert.ok(made >= 1, `${d.key} ${v} makes something`);
      assert.ok(needs(level).length >= 2, `${d.key} knows its pictures`);
    }
  }
  assert.equal(toLevel({ ...emptyBuild(), pieces: [{ t: TYPE.king, x: 1, y: 0, v: 3 }] }).enemies[0].boss, 3);
  assert.equal(toLevel({ ...emptyBuild(), pieces: [{ t: TYPE.king, x: 1, y: 0, v: 0 }] }).enemies[0].boss, undefined);
});

test('pieces come to rest on what is under the finger, and never inside each other', () => {
  const b = fort();
  const at = (key) => b.pieces.find((p) => p.t === TYPE[key]);
  assert.deepEqual([at('plank').y, at('potty').y], [0.9, 1.3], 'the plank lies on both crates, the potty on the plank');
  assert.equal(place(b, TYPE.powder, 0.8, 0), null, 'no room between the crates');
  assert.deepEqual(place(b, TYPE.crate, 1.7, 5), { x: 1.7, y: 1.3 }, 'a crate dropped from above lands on the plank');
  assert.equal(place(b, TYPE.crate, 1.45, 5), null, 'but not half inside the potty that stands there');
  assert.equal(place(b, TYPE.crate, -1.0, 5)?.y, 0, 'a crate past the end of the plank goes to the ground beside it');
  assert.equal(place({ ...emptyBuild(), ground: 1 }, TYPE.crate, 1.6, 3), null, 'open water');
  assert.deepEqual(restsAt(b, TYPE.potty, 0.8), [1.3, 0]);
  assert.deepEqual(place(b, TYPE.ring, 9, 99), { x: AREA.x1, y: snap(AREA.y1 - 1.1) }, 'kept inside the area');
  assert.ok(wellFormed(b) && problems(b).length === 0, problems(b).join(' '));
});

test('what is wrong with a build is said in words', () => {
  const none = emptyBuild();
  assert.match(problems(none).join(' '), /at least one toilet/);
  const many = { ...emptyBuild(), pieces: Array.from({ length: MOST.toilets + 1 }, (_, i) => ({ t: TYPE.spritz, x: snap(-1.5 + i * 0.7), y: 0, v: 0 })) };
  assert.match(problems(many).join(' '), /Too many toilets/);
  const one = { ...emptyBuild(), pieces: [{ t: TYPE.potty, x: 1, y: 0, v: 0 }, { t: TYPE.drain, x: 3, y: 3, v: 0 }] };
  assert.match(problems(one).join(' '), /second one/);
  const air = { ...emptyBuild(), pieces: [{ t: TYPE.potty, x: 1, y: 2, v: 0 }] };
  assert.match(problems(air).join(' '), /hangs in the air/);
  const both = { ...emptyBuild(), pieces: [{ t: TYPE.potty, x: 1, y: 0, v: 0 }, { t: TYPE.crate, x: 1.3, y: 0, v: 0 }] };
  assert.match(problems(both).join(' '), /each other's way/);
  const dry = { ...emptyBuild(), pieces: [{ t: TYPE.potty, x: 1, y: 0, v: 0 }, { t: TYPE.geyser, x: 2, y: 0, v: 0 }] };
  assert.match(problems(dry).join(' '), /open water/);
  for (const bad of [null, {}, { ...none, world: WORLDS }, { ...none, ammo: [] }, { ...none, ammo: [6] }, { ...none, pieces: [{ t: 99, x: 0, y: 0, v: 0 }] },
    { ...none, pieces: [{ t: 0, x: 0.013, y: 0, v: 0 }] }, { ...none, pieces: [{ t: 0, x: 0, y: 0, v: 3 }] }, { ...none, pieces: [{ t: 0, x: 40, y: 0, v: 0 }] }]) assert.equal(wellFormed(bad), false, JSON.stringify(bad)?.slice(0, 70));
});

test('builds that pass the rules stand still in the physics', () => {
  const rng = rngOf(5), keys = ['crate', 'crate', 'plank', 'beam', 'post', 'ball', 'roof', 'powder', 'potty', 'rollo', 'spritz', 'buckethead', 'king', 'pad', 'ring', 'ledge', 'weight', 'star'];
  let made = 0, stood = 0;
  const fell = [];
  for (let n = 0; n < 40; n += 1) {
    const b = { ...emptyBuild(), ground: Math.floor(rng() * GROUNDS.length), world: n % WORLDS };
    for (let i = 0; i < 14; i += 1) {
      const key = i === 0 ? 'potty' : keys[Math.floor(rng() * keys.length)], t = TYPE[key];
      const at = place(b, t, AREA.x0 + rng() * (AREA.x1 - AREA.x0), rng() * 5);
      if (at) b.pieces.push({ t, ...at, v: Math.floor(rng() * PIECES[t].kinds) });
    }
    if (!wellFormed(b) || problems(b).length) continue;
    made += 1;
    const rest = stability(core, toLevel(b));
    if (rest.problems.length === 0) stood += 1; else fell.push(`${packLevel(b)} ${rest.problems.join(', ')}`);
  }
  assert.ok(made >= 25, `${made} random builds passed the rules`);
  assert.ok(stood >= made * 0.9, `${stood} of ${made} stand: ${fell.slice(0, 3).join(' | ')}`);
});

test('a code carries a build and the game that beat it, and the proof is played, not believed', () => {
  const b = built([['crate', 1.5, 0], ['potty', 1.5, 3], ['powder', 2.4, 0]]), level = toLevel(b);
  const found = solveNow(core, level);
  assert.ok(found, 'the little build can be beaten');
  const game = replay(core, level, found.shots), proof = { score: game.score, tape: game.tape.map((t) => ({ ...t })) };
  const code = packLevel(b, proof), back = unpackLevel(code);
  assert.match(code, /^ATL1\.[A-Za-z0-9_-]+$/);
  assert.ok(code.length < 120, `${code.length} characters`);
  assert.deepEqual(back, { build: b, proof });
  const stage = proven(core, back.build, back.proof, runTape);
  assert.ok(stage && stage.best === game.score);
  assert.deepEqual(stage.stars, starsFor(game.score));
  assert.equal(stage.name, nameOf(b));
  assert.equal(proven(core, back.build, { score: 999999, tape: [{ ...proof.tape[0], a: 15000, p: 10000, t: -1 }] }, runTape), null, 'a made-up proof does not win');
  assert.equal(proven(core, back.build, null, runTape), null);
  assert.deepEqual(unpackLevel(packLevel(b)), { build: b, proof: null });
});

test('codes from strangers: changed, cut, random or rule-breaking ones are refused', () => {
  const good = packLevel(fort());
  assert.ok(unpackLevel(good));
  for (let i = 5; i < good.length; i += 3) {
    const other = good.slice(0, i) + (good[i] === 'A' ? 'B' : 'A') + good.slice(i + 1);
    assert.equal(unpackLevel(other), null, `character ${i} changed`);
  }
  assert.equal(unpackLevel(good.slice(0, -2)), null);
  // the right checksum on bytes that break the rules: two pieces in one place, a toilet in the air, an unknown piece
  const raw = (pieces) => pack('ATL1', Uint8Array.from([1, 0, 0, 0, 1, 0, pieces.length, ...pieces.flat(), 0, 0, 0, 0, 0]));
  assert.ok(unpackLevel(raw([[TYPE.potty, 84, 0, 0]])), 'a potty on the ground is fine');
  for (const pieces of [[[TYPE.potty, 84, 0, 0], [TYPE.crate, 86, 0, 0]], [[TYPE.potty, 84, 40, 0]], [[200, 84, 0, 0]], [[TYPE.crate, 84, 0, 9]], [[TYPE.potty, 250, 0, 0]], []]) assert.equal(unpackLevel(raw(pieces)), null, JSON.stringify(pieces));
  const rng = rngOf(11);
  let through = 0;
  for (let i = 0; i < 4000; i += 1) {
    const bytes = Uint8Array.from({ length: 6 + Math.floor(rng() * 80) }, () => Math.floor(rng() * 256));
    bytes[0] = 1;
    const back = unpackLevel(pack('ATL1', bytes));
    if (back) { through += 1; assert.ok(wellFormed(back.build) && problems(back.build).length === 0); }
  }
  assert.ok(through < 40, `${through} of 4000 random codes read as builds, and those are proper builds`);
});

test('a build from loose words: unknown things left out, numbers clamped, pieces let down, clashes taken out', () => {
  const made = fromWords({ world: 2, twist: 'moon', ammo: ['poop', 'spit', 'dung', 'banana'], pieces: [{ t: 'crate', m: 'stone', x: 1.03, y: 0 }, { t: 'crate', x: 1.2, y: 0 },
    { t: 'plank', m: 'glass', x: 1.1, y: 3 }, { t: 'potty', x: 1.1, y: 9 }, { t: 'king', move: 'swat', x: 4, y: 0 }, { t: 'dragon', x: 1 }, { t: 'geyser', x: 1, y: 0 }, { t: 'drain', x: 0, y: 3 },
    { t: 'potty', x: 99, y: -5 }, null, 7, { t: '<img src=x onerror=alert(1)>', x: 1, y: 1 }] });
  assert.ok(made && wellFormed(made) && problems(made).length === 0);
  assert.deepEqual([made.world, made.twist, made.ammo], [2, 1, [0, 1, 4]]);
  const keys = made.pieces.map((p) => PIECES[p.t].key);
  assert.deepEqual([...keys].sort(), ['crate', 'king', 'plank', 'potty'], 'the potty far out over the water went too');
  assert.equal(made.pieces.find((p) => p.t === TYPE.king).v, 1);
  assert.equal(made.pieces.find((p) => p.t === TYPE.crate).v, 2, 'the stone crate stayed, the one inside it went');
  assert.equal(stability(core, toLevel(made)).problems.length, 0);
  for (const junk of [null, 5, 'x', [], {}, { pieces: 7 }, { pieces: [] }, { pieces: [{ t: 'crate', x: 1 }] }, { pieces: [{ t: 'potty', x: 'NaN' }] }, { pieces: Array.from({ length: 5000 }, () => ({ t: 'potty', x: 1, y: 0 })) }]) {
    const out = fromWords(junk);
    assert.ok(out === null || (wellFormed(out) && problems(out).length === 0), JSON.stringify(junk)?.slice(0, 50));
  }
  assert.ok(fromWords({ pieces: Array.from({ length: 5000 }, () => ({ t: 'potty', x: 1, y: 0 })) }), 'five thousand potties in one place leave one');
});

test('settling lets a floating pile down in order', () => {
  const b = settle({ ...emptyBuild(), pieces: [{ t: TYPE.potty, x: 1, y: 6, v: 0 }, { t: TYPE.crate, x: 1, y: 3, v: 0 }, { t: TYPE.crate, x: 1, y: 1.5, v: 1 }, { t: TYPE.star, x: 2, y: 4, v: 0 }] });
  assert.deepEqual(b.pieces.map((p) => [PIECES[p.t].key, p.y]), [['star', 4], ['crate', 0], ['crate', 0.9], ['potty', 1.8]]);
});
