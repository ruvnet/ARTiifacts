// Trying throws out and solving fast (ADR-024): what the Coach, the level editor and Ask Claude stand on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWasm } from '../../tools/solve.mjs';
import { STAGES } from '../../web/src/levels/levels.js';
import { Session } from '../../web/src/sim/session.js';
import { replay, tryThrow, worth, targets, aims, candidates, quickSolve, solveNow, solveInSlices, rngOf, SETTLE_BEFORE_SHOT } from '../../web/src/sim/solver.js';
import { runTape } from '../../web/src/sim/replay.js';
import { TYPE, proofFrom, proven, toLevel } from '../../web/src/levels/custom.js';

const core = await loadWasm();
const stage = (id) => STAGES.flat().find((l) => l.id === id);
const ready = (id) => { const s = new Session(core, stage(id)); for (let i = 0; i < SETTLE_BEFORE_SHOT; i += 1) s.step(); return s; };
const run = (s, n) => { for (let i = 0; i < n; i += 1) s.step(); return [...s.core.bodies]; };

test('a throw that was only tried leaves no trace', () => {
  const plain = run(ready('w3-10'), 200);
  const s = ready('w3-10'), before = { phase: s.phase, ammoLeft: s.ammoLeft, score: s.score, frame: s.frame, tape: s.tape.length };
  const out = tryThrow(s, { angle: 0.8, power: 0.7, tapFrame: 20 });
  assert.ok(out && Number.isFinite(out.gain) && Number.isInteger(out.kills));
  assert.deepEqual({ phase: s.phase, ammoLeft: s.ammoLeft, score: s.score, frame: s.frame, tape: s.tape.length }, before);
  assert.deepEqual(run(s, 200), plain, 'and the game goes on exactly as if nothing had been tried');
});

test('trying the winning throw says it wins, with the score the real game gives', () => {
  const level = stage('w1-1r'), [shot] = level.solution;
  assert.equal(level.solution.length, 1);
  const out = tryThrow(ready('w1-1r'), shot), real = replay(core, level, level.solution);
  assert.ok(out.won && real.result.won);
  assert.equal(out.score, real.score);
  assert.ok(worth(out) > 1e6 && worth(null) < 0);
});

test('a pickup taken during a trial is given back', () => {
  const id = STAGES.flat().find((l) => (l.pickups ?? []).some((p) => p.k === 'terd')).id, s = ready(id), ammo = s.ammo.length;
  for (let deg = 20; deg <= 70; deg += 2) for (const power of [0.7, 0.85, 1]) tryThrow(s, { angle: (deg * Math.PI) / 180, power, tapFrame: null });
  assert.equal(s.ammo.length, ammo);
  assert.ok(s.pickups.every((p) => !p.taken) && s.extra === 0);
});

test('what to aim at: toilets, powder and weights on chains, where they are now', () => {
  const s = ready('w2-10'), found = targets(s);
  assert.equal(found.filter((t) => t.what === 'toilet').length, 3);
  assert.equal(found.filter((t) => t.what === 'powder').length, 2);
  const hung = targets(ready(STAGES.flat().find((l) => l.blocks.some((b) => b.tie?.snap > 0)).id));
  assert.ok(hung.some((t) => t.what === 'weight'));
});

test('aims pass close to their target, flat and lobbed', () => {
  const s = ready('w1-1'), [toilet] = targets(s), found = aims(s.core, s.level.launcher, s.currentKind, toilet, 0.8);
  assert.ok(found.length >= 1 && found.length <= 2);
  for (const a of found) assert.ok(a.miss < 0.45 && a.frames > 0 && a.angle >= -0.2 && a.angle <= 1.45, JSON.stringify(a));
  if (found.length === 2) assert.ok(found[1].angle > found[0].angle + 0.1, 'the second is the lob');
  assert.deepEqual(aims(s.core, s.level.launcher, s.currentKind, { x: 30, y: 30 }, 0.5), [], 'nothing reaches that far');
});

test('candidates are few, aimed and well formed', () => {
  const s = ready('w4-10'), list = candidates(s, rngOf(3), 16);
  assert.ok(list.length > 4 && list.length <= 16);
  for (const c of list) assert.ok(Number.isFinite(c.angle) && c.power > 0 && c.power <= 1 && (c.tapFrame === null || Number.isInteger(c.tapFrame)), JSON.stringify(c));
  assert.deepEqual(candidates(s, rngOf(3), 16), list, 'the same seed gives the same list');
});

test('the fast solver wins stages a throw at a time, and its answer wins the real game', () => {
  for (const id of ['w1-1', 'w2-3', 'w3-7r', 'w1-10', 'w4-10t']) {
    const level = stage(id), found = solveNow(core, level);
    assert.ok(found && found.shots.length <= level.ammo.length, `${id} solved`);
    const real = replay(core, level, found.shots);
    assert.ok(real.result?.won && real.score === found.score, `${id} wins for real`);
  }
});

test('it works in small steps and says how far it is', () => {
  const steps = quickSolve(core, stage('w1-2'));
  let n = 0, last = null;
  for (let step = steps.next(); !step.done; step = steps.next()) { n += 1; last = step.value; assert.ok(last.tried === n && last.depth >= 0); }
  assert.ok(n > 5 && last.found === true);
});

test('a twin of the physics is a world of its own', async () => {
  const twin = await core.twin();
  assert.equal(twin.version, core.version);
  const here = ready('w1-3'), still = [...core.bodies];
  const there = new Session(twin, stage('w2-7'));
  for (let i = 0; i < 300; i += 1) there.step();
  there.fire(0.5, 0.8); for (let i = 0; i < 200; i += 1) there.step();
  assert.deepEqual([...core.bodies], still, 'what the twin did left this one as it was');
  assert.equal(here.frame, SETTLE_BEFORE_SHOT);
  // and the same game played on either gives the same numbers
  const a = replay(core, stage('w1-2'), stage('w1-2').solution), b = replay(twin, stage('w1-2'), stage('w1-2').solution);
  assert.ok(a.result.won && a.result.score === b.result.score && a.frame === b.frame);
  assert.ok((await twin.twin()).version === core.version, 'a twin can have a twin');
});

test('solving in slices gives the answer of solving in one go, stops when told and gives up in time', async () => {
  const twin = await core.twin(), level = stage('w1-4');
  const whole = solveNow(core, level);
  let steps = 0;
  const sliced = await solveInSlices(twin, level, { slice: 2, onStep: (s) => { steps += 1; assert.ok(s.tried > 0); } });
  assert.ok(whole && sliced);
  assert.deepEqual(sliced, whole);
  assert.ok(steps > 1, `${steps} pauses for the page to breathe`);
  // no time at all: it has to give up after its first slice, unless that slice already found the answer
  const hard = stage('w4-10');
  assert.equal(await solveInSlices(twin, hard, { budget: 0, slice: 1 }), null);
  // stopped from outside
  const stop = new AbortController();
  const pending = solveInSlices(twin, hard, { signal: stop.signal, slice: 1 });
  stop.abort();
  await assert.rejects(pending, (e) => e.code === 'cancelled');
});

test('what the solver finds for a build is a proof a stranger can check', async () => {
  const twin = await core.twin();
  const build = { world: 0, ground: 0, twist: 0, ammo: [0, 0, 1], pieces: [{ t: TYPE.crate, x: 0.9, y: 0, v: 2 }, { t: TYPE.crate, x: 2.7, y: 0, v: 2 }, { t: TYPE.plank, x: 1.8, y: 0.9, v: 1 }, { t: TYPE.potty, x: 1.8, y: 1.3, v: 0 }, { t: TYPE.powder, x: 1.8, y: 0, v: 0 }] };
  const line = await solveInSlices(twin, toLevel(build));
  assert.ok(line && line.shots.length >= 1);
  const proof = proofFrom(twin, build, line.shots, replay, runTape);
  assert.ok(proof && proof.score === line.score && proof.tape.length === line.shots.length);
  const stageOf = proven(core, build, proof, runTape);
  assert.ok(stageOf && stageOf.best === proof.score && stageOf.stars[1] <= proof.score, 'the other world agrees to the point');
  // throws that do not win are no proof
  assert.equal(proofFrom(twin, build, [{ angle: 1.5, power: 0.1, tapFrame: -1 }], replay, runTape), null);
  assert.equal(proofFrom(twin, build, [], replay, runTape), null);
});
