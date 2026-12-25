// Generated stages: the bank, endless runs, the stage of the day; and which pictures a stage asks for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BANK } from '../../web/src/levels/bank.js';
import { HEARTS, afterStage, banked, dailyStage, dayNumber, endlessStage, generate, streakOn } from '../../web/src/levels/endless.js';
import { STAGES } from '../../web/src/levels/levels.js';
import { needs } from '../../web/src/levels/needs.js';
import { loadWasm } from '../../tools/solve.mjs';
import { RATE, rate, unfit } from '../../tools/bank.mjs';

const core = await loadWasm();

test('the bank: 120 checked stages per difficulty, no seed twice', () => {
  assert.deepEqual(BANK.map((l) => l.length), [120, 120, 120]);
  for (const list of BANK) { assert.equal(new Set(list.map(([s]) => s)).size, 120); assert.ok(list.every(([, best]) => best > 50)); }
});

test('a seed always makes the same stage, different seeds make different ones', () => {
  assert.deepEqual(generate(BANK[1][5][0], 1), generate(BANK[1][5][0], 1));
  const plans = BANK.flatMap((list, tier) => list.map(([seed]) => JSON.stringify([generate(seed, tier).blocks, generate(seed, tier).enemies])));
  assert.equal(new Set(plans).size, 360);
});

test('every stage in the bank stands still, fits the strip and overlaps nowhere', () => {
  BANK.forEach((list, tier) => { for (const [seed] of list) assert.equal(unfit(core, generate(seed, tier)), null, `tier ${tier} seed ${seed}`); });
});

test('a sample of the bank is won about as often as when it was picked', () => {
  BANK.forEach((list, tier) => { for (let k = 0; k < 120; k += 17) assert.ok(rate(core, generate(list[k][0], tier), 24).won >= RATE[tier][0], `tier ${tier} seed ${list[k][0]}`); });
});

test('the difficulties differ: stone, Bucketheads and Twists come later', () => {
  const share = (tier, fn) => BANK[tier].filter(([seed]) => fn(generate(seed, tier))).length / 120;
  assert.equal(share(0, (s) => s.twist), 0); assert.ok(share(1, (s) => s.twist) > 0.2); assert.ok(share(2, (s) => s.twist) > 0.35);
  assert.equal(share(0, (s) => s.enemies.some((e) => e.k === 5)), 0); assert.ok(share(2, (s) => s.enemies.some((e) => e.k === 5)) > 0.3);
  assert.ok(share(0, (s) => s.ammo.every((k) => k < 3)) === 1);
});

test('a run: no stage twice in the first forty, worlds change every three stages, two runs differ', () => {
  const ids = (run) => Array.from({ length: 40 }, (_, i) => endlessStage(run, i + 1).id);
  assert.equal(new Set(ids(1234)).size, 40); assert.notDeepEqual(ids(1234), ids(99));
  const worlds = Array.from({ length: 12 }, (_, i) => endlessStage(8, i + 1).world);
  assert.deepEqual(worlds, [0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3]);
  const s = endlessStage(5, 1); assert.ok(s.stars[0] > 0 && s.stars[1] > s.stars[0]);
});

test('hearts: a loss costs one and the stage stays, a win moves on, every fifth stage gives one back', () => {
  let run = { seed: 1, n: 1, hearts: HEARTS, score: 0 };
  run = afterStage(run, false, 0); assert.deepEqual([run.n, run.hearts, run.score], [1, 2, 0]);
  for (let i = 0; i < 4; i++) run = afterStage(run, true, 100); assert.deepEqual([run.n, run.hearts, run.score], [5, 2, 400]);
  run = afterStage(run, true, 100); assert.deepEqual([run.n, run.hearts], [6, 3]);
  for (let i = 0; i < 5; i++) run = afterStage(run, true, 1); assert.equal(run.hearts, 3, 'never more than three');
});

test('the stage of the day: same for the same date, harder at the weekend, no repeat within weeks', () => {
  const day = dayNumber(new Date(2026, 11, 25, 23, 30)); assert.equal(day, 358); assert.equal(dayNumber(new Date(2026, 0, 1, 0, 5)), 0);
  assert.equal(dailyStage(day).id, dailyStage(day).id);
  assert.ok(dailyStage(dayNumber(new Date(2026, 11, 26))).id.startsWith('x2-'), 'a Saturday'); assert.ok(dailyStage(day).id.startsWith('x1-'), 'a Friday');
  assert.equal(new Set(Array.from({ length: 20 }, (_, i) => dailyStage(day + i).id)).size, 20);
  assert.equal(streakOn(10, 9, 4), 5); assert.equal(streakOn(10, 8, 4), 1); assert.equal(streakOn(10, 10, 4), 4);
});

test('every picture group a stage can ask for is built', () => {
  const boot = readFileSync(new URL('../../dist/index.html', import.meta.url), 'utf8'), files = JSON.parse(boot.match(/const FILES = (\{.*?\});/s)[1]);
  const asked = new Set([...STAGES.flat(), ...BANK.flatMap((list, tier) => list.map(([seed]) => banked(tier, list.findIndex(([s]) => s === seed), seed % 4)))].flatMap(needs));
  for (const name of asked) assert.ok(files[name]?.length, name);
  assert.ok(needs(STAGES[0][0]).length === 2, `the first level needs its world and its monkey: ${needs(STAGES[0][0])}`);
});
