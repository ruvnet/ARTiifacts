import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadCore } from '../../web/src/sim/core.js';
import { Session } from '../../web/src/sim/session.js';
import { EVT, STRIDE_EVENT } from '../../web/src/sim/constants.js';

const read = (path) => readFileSync(new URL(path, import.meta.url));
const wasm = read('../../web/wasm/terd_core.wasm');
const level = JSON.parse(read('../fixtures/level-basic.json'));

const open = async (overrides = {}) => new Session(await loadCore(wasm), { ...level, ...overrides });

/** Steps until the phase leaves 'flight', tapping after `tapFrame` steps. */
function finishShot(session, tapFrame = null, limit = 1500) {
  let tapped = false;
  for (let i = 0; i < limit && session.phase === 'flight'; i += 1) {
    if (i === tapFrame) tapped = session.tap();
    session.step();
  }
  return tapped;
}

function playSolution(session, solution) {
  for (const shot of solution) {
    if (session.phase !== 'aim') break;
    session.fire(shot.angle, shot.power);
    finishShot(session, shot.tapFrame ?? null);
  }
  for (let i = 0; i < 600 && !session.result; i += 1) session.step();
  return session.result;
}

test('a session loads the level and waits for aim', async () => {
  const session = await open();
  session.step();
  assert.equal(session.phase, 'aim');
  assert.deepEqual(session.ammo, [0, 0, 0]);
  assert.notEqual(session.ammo, level.ammo, 'ammo is a copy');
  assert.equal(session.ammoLeft, 3);
  assert.equal(session.currentKind, 0);
  assert.equal(session.enemiesAlive, 2);
  assert.equal(session.result, null);
});

test('fire only works in aim and moves to flight, then back', async () => {
  const session = await open();
  assert.equal(session.tap(), false, 'no ability while aiming');
  assert.ok(session.fire(1.2, 0.1) > 0);
  assert.equal(session.phase, 'flight');
  assert.equal(session.fire(0.5, 1), 0);
  assert.equal(session.ammoIndex, 1);
  finishShot(session);
  assert.equal(session.phase, 'aim');
  assert.equal(session.ammoLeft, 2);
});

test('the next throw is ready once the terd has popped, a second at the most after its first hit', async () => {
  const session = await open();
  session.fire(0.2, 0.2);
  let splatFrame = null, popFrame = null;
  while (session.phase === 'flight' && session.frame < 900) {
    const count = session.step();
    for (let i = 0; i < count; i += 1) {
      if (session.core.events[i * STRIDE_EVENT] === EVT.SPLAT) splatFrame ??= session.frame;
      if (session.core.events[i * STRIDE_EVENT] === EVT.EXPLOSION) popFrame = session.frame;
    }
  }
  const wait = session.frame - splatFrame;
  assert.ok(popFrame !== null && session.frame >= popFrame, 'it popped first');
  assert.ok(wait >= 45 && wait <= 62, `waited ${wait} frames`);
});

test('tap fires the ability exactly once', async () => {
  const session = await open();
  session.fire(0.6, 0.8);
  session.step();
  assert.equal(session.tap(), true);
  assert.equal(session.tap(), false);
});

test('running out of ammo with enemies standing loses', async () => {
  const session = await open({ ammo: [0, 0] });
  for (let shot = 0; shot < 2; shot += 1) {
    session.fire(Math.PI * 0.95, 0.2);
    finishShot(session);
  }
  assert.equal(session.phase, 'lost');
  assert.deepEqual(
    { won: session.result.won, stars: session.result.stars, used: session.result.ammoUsed, bonus: session.result.bonus },
    { won: false, stars: 0, used: 2, bonus: 0 },
  );
  assert.equal(session.fire(0.5, 1), 0);
});

test('the fixture 3-shot solution wins', async () => {
  assert.equal(level.solution.length, 3);
  const session = await open();
  const result = playSolution(session, level.solution);
  assert.equal(result.won, true);
  assert.equal(session.phase, 'won');
  assert.equal(result.ammoUsed, 3);
  assert.equal(result.bonus, 0);
  assert.ok(result.score >= 6000, 'two potty kills');
  assert.equal(result.score, session.score);
});

// Re-solved by the level solver after the lead lowered max launch speeds and Retune 1 changed block hp.
const QUICK = [{ angle: 0.731, power: 0.871 }, { angle: 0.613, power: 0.571 }];

test('winning early pays 10000 per unused terd', async () => {
  const session = await open();
  const result = playSolution(session, QUICK);
  assert.equal(result.won, true);
  assert.equal(result.ammoUsed, 2);
  assert.equal(result.bonus, 10000);
  assert.equal(result.score, session.core.score + 10000);
  assert.equal(session.score, result.score);
});

test('star thresholds', async () => {
  const stars = async (thresholds) => playSolution(await open({ stars: thresholds }), level.solution).stars;
  assert.equal(await stars([1e9, 2e9]), 1);
  assert.equal(await stars([1, 2e9]), 2);
  assert.equal(await stars([1, 2]), 3);
});

test('replaying a solution is deterministic', async () => {
  const a = playSolution(await open(), level.solution);
  const b = playSolution(await open(), level.solution);
  assert.deepEqual(a, b);
});
