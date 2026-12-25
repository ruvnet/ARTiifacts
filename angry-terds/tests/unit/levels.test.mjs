// Level data gate (ADR-008, ADR-020, ADR-028): schema, phone layout, rest stability and stored-solution replay, for the 50 levels
// and their Remixes and Twists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS as ORIGINALS, STAGES, TWISTS, WORLD_NAMES, PAGE_NAMES, PAGE, EDGE } from '../../web/src/levels/levels.js';
import { mirror } from '../../web/src/levels/variants.js';
import { loadWasm, stability, replay } from '../../tools/solve.mjs';
import { casualRate } from '../../tools/casual.mjs';
import { extent, overlaps } from '../../tools/lib/level-geometry.mjs';
import { GRAVITY, MIN_SPEED, TERD_INFO } from '../../web/src/sim/constants.js';

const core = await loadWasm();
const LEVELS = STAGES.flat();                              // every check below runs on all 150 stages unless it says otherwise
const inRange = (v, lo, hi) => v >= lo - 1e-9 && v <= hi + 1e-9;

test('50 levels, ten to a world, each with a Remix and a Twist of its own', () => {
  assert.deepEqual(WORLD_NAMES, ['Flush Falls', 'Porcelain Peak', 'Sludge Fair', 'Mount Flushmore', 'Stormwater Bay']);
  const expected = [0, 1, 2, 3, 4].flatMap((w) => Array.from({ length: 10 }, (_, n) => `w${w + 1}-${n + 1}`));
  assert.deepEqual(ORIGINALS.map((l) => l.id), expected);
  assert.deepEqual(ORIGINALS.map((l) => l.world), [0, 1, 2, 3, 4].flatMap((w) => Array(10).fill(w)));
  assert.equal(new Set(ORIGINALS.map((l) => l.name)).size, 50);
  assert.equal(PAGE_NAMES.length * PAGE, 50);
  assert.deepEqual(STAGES.map((s) => s.length), [50, 50, 50]);
  assert.equal(new Set(LEVELS.map((l) => l.id)).size, 150);
});

test('boulder and cow pie are late-game only', () => {
  for (const l of LEVELS) if (l.world < 2) assert.ok(l.ammo.every((k) => k < 4), l.id);
});

test('every world ends with the King, and he turns up nowhere else', () => {
  ORIGINALS.forEach((l, i) => assert.equal(l.enemies.some((e) => e.k === 3), i % 10 === 9, l.id));
});

test('a Remix is the set seen from the other side, with other terds', () => {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  ORIGINALS.forEach((l, i) => {
    const r = STAGES[1][i];
    assert.ok(!same(l.ammo, r.ammo), `${l.id} has the same terds`);
    if (l.flips !== false) assert.ok(!same(l.blocks, r.blocks), `${l.id} has the same set`);
    assert.equal(r.enemies.length, l.enemies.length, l.id);
    const twice = mirror(mirror(l)), round = (v) => JSON.parse(JSON.stringify(v), (k, x) => (typeof x === 'number' ? Math.round((x + 0) * 1000) / 1000 + 0 : x));
    assert.deepEqual(round(twice.blocks), round(l.blocks), `${l.id} mirrored twice`);
  });
});

test('a mirrored lift is where the original is, on the other side, at any time', () => {
  const at = (m, t) => [m.cx + m.rx * Math.cos(m.phase + m.rate * t), m.cy + m.ry * Math.sin(m.phase + m.rate * t)];
  for (const l of ORIGINALS) (l.movers ?? []).forEach((m, i) => { for (const t of [0, 1.7, 9]) { const [x, y] = at(m, t), [X, Y] = at(mirror(l).movers[i], t); assert.ok(Math.abs(2 * (l.mid ?? 1.3) - x - X) < 1e-2 && Math.abs(y - Y) < 1e-2, l.id); } });
});

test('a Twist changes one rule and leaves the terds alone; all nine are used, neighbours differ', () => {
  STAGES[2].forEach((t, i) => {
    assert.ok(TWISTS[t.twist.key], t.id); assert.deepEqual(t.ammo, ORIGINALS[i].ammo, t.id);
    if (i) assert.notEqual(t.twist.key, STAGES[2][i - 1].twist.key, t.id);
  });
  assert.equal(new Set(STAGES[2].map((t) => t.twist.key)).size, Object.keys(TWISTS).length);
});

test('schema, limits and valid kinds', () => {
  for (const l of LEVELS) {
    assert.deepEqual(l.launcher, { x: -4, y: 1.6 }, l.id);
    // a long-range stage has room to the right of its far islands
    assert.deepEqual(l.bounds, { minX: -9.5, maxX: l.wide ? 14 : 9.5, maxY: 12 }, l.id);
    // a King who fights back takes longer to beat: up to seven throws there. A long-range stage may have six
    assert.ok(inRange(l.ammo.length, 3, l.enemies.some((e) => e.boss) ? 7 : l.wide ? 6 : 5) && l.ammo.every((k) => [0, 1, 2, 3, 4, 5].includes(k)), `${l.id} ammo`);
    assert.equal(l.edge, EDGE, l.id);
    assert.ok(l.blocks.length <= 34, `${l.id} blocks`);
    assert.ok(inRange(l.enemies.length, 1, 6), `${l.id} enemies`);
    assert.ok(l.enemies.every((e) => [0, 1, 2, 3, 4, 5].includes(e.k)), `${l.id} enemy kind`);
    assert.ok((l.movers ?? []).every((m) => [3, 4].includes(m.k) && Math.hypot(m.rx, m.ry) * Math.abs(m.rate) < 1.6), `${l.id} movers are slow enough to ride`);
    assert.ok((l.bumpers ?? []).every((b) => [1, 2].includes(b.k)), `${l.id} bumpers`);
    assert.ok((l.rotors ?? []).every((r) => Math.abs(r.rate) <= 1.7 && r.w <= 2.8), `${l.id} blades`);
    assert.ok((l.portals ?? []).length <= 2, `${l.id} drains: two colours`);
    assert.ok((l.pickups ?? []).every((p) => p.k === 'star' || (p.k === 'terd' && p.kind < 6)), `${l.id} pickups`);
    assert.ok(l.blocks.every((b) => [0, 1, 2, 3].includes(b.m) && [0, 1, 2].includes(b.s)), `${l.id} block kind`);
  }
});

test('pieces are chunky', () => {
  for (const l of LEVELS) {
    for (const p of [...l.blocks, ...l.statics, ...(l.movers ?? [])]) assert.ok(Math.min(p.w, p.h) >= 0.35, `${l.id} thin piece`);
    for (const b of l.blocks) {
      assert.ok(Math.max(b.w, b.h) <= 3.2, `${l.id} long piece`);
      if (b.s === 1) assert.ok(inRange(b.w, 0.8, 1.3), `${l.id} ball size`);
    }
  }
});

test('a phone held upright shows the whole set large: targets in a strip under 6.5 units wide', () => {
  for (const l of LEVELS.filter((l) => !l.wide)) {
    for (const piece of [...l.blocks.map(extent.block), ...l.enemies.map(extent.enemy), ...(l.movers ?? []).map(extent.mover), ...(l.bumpers ?? []).map(extent.bumper), ...(l.rotors ?? []).map(extent.rotor), ...(l.portals ?? []).flatMap(extent.drains)]) {
      assert.ok(inRange(piece.x0, -2, 4.6) && inRange(piece.x1, -2, 4.6), `${l.id} x ${JSON.stringify(piece)}`);
      const afloat = (l.movers ?? []).some((m) => m.skin === 'boat' && Math.abs(m.cx - (piece.x0 + piece.x1) / 2) <= m.rx + 0.01);      // rings lie on the water, below the islands
      assert.ok(piece.y0 >= (afloat ? -1.6 : -1e-9) && piece.y1 <= 7, `${l.id} y ${JSON.stringify(piece)}`);
    }
    for (const s of l.statics.map(extent.static)) {
      assert.ok(s.x0 >= -2 && s.x1 <= 4.6, `${l.id} static ${JSON.stringify(s)}`);
      assert.ok(s.x0 - EDGE >= 1.2, `${l.id} leaves open water before the first island`);
    }
  }
});

test('long-range stages: only late in the last world, growing wider, with every toilet in reach of the terds they give', () => {
  const far = ORIGINALS.filter((l) => l.wide), reach = (l) => Math.max(...[...l.blocks.map(extent.block), ...l.enemies.map(extent.enemy), ...l.statics.map(extent.static)].map((p) => p.x1));
  assert.deepEqual(far.map((l) => l.id), ['w5-4', 'w5-5', 'w5-6', 'w5-7', 'w5-8', 'w5-9', 'w5-10']);
  for (const stage of LEVELS.filter((l) => l.wide)) {
    for (const piece of [...stage.blocks.map(extent.block), ...stage.enemies.map(extent.enemy), ...(stage.movers ?? []).map(extent.mover), ...(stage.bumpers ?? []).map(extent.bumper), ...(stage.rotors ?? []).map(extent.rotor), ...(stage.portals ?? []).flatMap(extent.drains)]) {
      assert.ok(inRange(piece.x0, -2, 9.4) && inRange(piece.x1, -2, 9.4) && piece.y1 <= 7.2, `${stage.id} ${JSON.stringify(piece)}`);
    }
    for (const s of stage.statics.map(extent.static)) assert.ok(s.x0 >= -2 && s.x1 <= 9.4 && s.x0 - EDGE >= 1.2, `${stage.id} static ${JSON.stringify(s)}`);
    assert.ok(Math.abs(stage.mid - (reach(STAGES[0].find((l) => l.id === stage.id.replace(/[rt]$/, ''))) - 1.9) / 2) < 0.45, `${stage.id} is mirrored about its own middle`);
  }
  // further and further out, and at least 2.4 units further than any stage before them
  far.forEach((l, i) => { assert.ok(reach(l) >= 6.9, `${l.id} reaches ${reach(l)}`); if (i) assert.ok(reach(l) >= reach(far[i - 1]) - 0.05, `${l.id} is no nearer than the one before`); });
  assert.ok(reach(far.at(-1)) >= 9);
  // fair: every toilet can be reached, at full strength, by at least two of the throws the stage gives
  for (const stage of LEVELS.filter((l) => l.wide)) {
    for (const e of stage.enemies) {
      const can = stage.ammo.filter((kind) => {
        const speed = MIN_SPEED + (TERD_INFO[kind].maxSpeed - MIN_SPEED);
        for (let a = 0.2; a <= 1.2; a += 0.05) { const vx = Math.cos(a) * speed, vy = Math.sin(a) * speed, t = (e.x - stage.launcher.x) / vx, y = stage.launcher.y + vy * t + 0.5 * GRAVITY * (stage.twist?.gravity ?? 1) * t * t; if (y >= e.y - 0.4) return true; }
        return false;
      }).length;
      assert.ok(can >= 2, `${stage.id}: only ${can} throws reach the toilet at x = ${e.x}`);
    }
  }
});

test('every piece that rests on the ground rests on an island, not on the water', () => {
  for (const l of LEVELS) {
    const isles = l.statics.map(extent.static).filter((s) => Math.abs(s.y1) < 1e-6);
    for (const p of [...l.blocks.map(extent.block), ...l.enemies.filter((e) => !e.rides).map(extent.enemy)]) {
      if (p.y0 > 1e-3) continue;
      const held = isles.reduce((sum, s) => sum + Math.max(0, Math.min(s.x1, p.x1) - Math.max(s.x0, p.x0)), 0);
      assert.ok(held > 0.3 * (p.x1 - p.x0) - 1e-6, `${l.id} floats ${JSON.stringify(p)}`);
    }
  }
});

test('sets are varied: every kind of piece turns up, and the new ones more than once', () => {
  const has = (fn) => ORIGINALS.filter(fn).length;
  assert.ok(has((l) => l.wheel) >= 2, 'wheels');
  assert.ok(has((l) => (l.movers ?? []).some((m) => m.k === 3 && !m.skin)) >= 5, 'lifts');
  assert.ok(has((l) => (l.movers ?? []).some((m) => m.skin === 'boat')) >= 2, 'boats');
  assert.ok(has((l) => [...l.blocks, ...l.enemies].some((p) => p.tie)) >= 7, 'chains');
  assert.ok(has((l) => l.bumpers?.some((b) => b.k === 1)) >= 3, 'rings');
  assert.ok(has((l) => l.bumpers?.some((b) => b.k === 2)) >= 2, 'plungers');
  assert.ok(has((l) => l.jets?.some((j) => j.ay)) >= 3, 'geysers');
  assert.ok(has((l) => l.jets?.some((j) => j.ax)) >= 1, 'wind');
  assert.ok(has((l) => l.portals) >= 3, 'drains');
  assert.ok(has((l) => l.rotors) >= 2, 'blades');
  assert.ok(has((l) => l.pickups) >= 12, 'things to catch');
  assert.ok(has((l) => l.blocks.some((b) => b.m === 3)) >= 14, 'TNT');
  assert.ok(has((l) => l.enemies.some((e) => e.k === 5)) >= 8, 'Bucketheads');
  assert.equal(has((l) => l.enemies.some((e) => e.k === 4)), 1, 'cable car');
  assert.ok(has((l) => l.statics.filter((q) => Math.abs(q.y + q.h / 2) < 1e-6).length > 1) >= 8, 'more than one island');
});

test('nothing overlaps at load', () => {
  for (const l of LEVELS) assert.deepEqual(overlaps(l), [], l.id);
});

test('hints are short and have no em dash', () => {
  for (const l of LEVELS) {
    assert.ok(!/[\u2013\u2014]/.test(`${l.name}${l.hint ?? ''}${l.twist?.tip ?? ''}`), l.id);
    assert.ok((l.hint ?? '').length <= 80, l.id);
  }
});

test('every level is stable at rest', () => {
  for (const l of LEVELS) {
    const result = stability(core, l);
    assert.deepEqual(result.problems, [], `${l.id} ${JSON.stringify(result)}`);
  }
});

test('every stored solution wins and earns at least two stars', () => {
  for (const l of LEVELS) {
    const [two, three] = l.stars;
    assert.ok(two > 0 && two < three, `${l.id} thresholds`);
    assert.ok(l.solution.length >= 1 && l.solution.length <= l.ammo.length, `${l.id} solution`);
    const result = replay(core, l, l.solution).result;
    assert.equal(result?.won, true, `${l.id} did not win`);
    assert.ok(result.score >= two, `${l.id} score ${result.score} < ${two}`);
  }
});

test('fun and easy: a shaky hand that simply aims at toilets wins the first three levels nearly always and every stage often', () => {
  STAGES.forEach((stages, mode) => stages.forEach((l, i) => {
    const { rate } = casualRate(core, l, mode ? 24 : 40), floor = !mode && i < 3 ? 0.75 : mode ? 0.25 : 0.33;
    assert.ok(rate >= floor, `${l.id} casual win rate ${Math.round(rate * 100)}%`);
  }));
});
