import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadCore } from '../../web/src/sim/core.js';
import {
  CLASS, ENEMY, EVT, MAT, SHAPE, TERD, TERD_INFO, ENEMY_INFO,
  STRIDE_BODY, STRIDE_EVENT, DT, MAX_PULL, MIN_SPEED, launchVelocity,
} from '../../web/src/sim/constants.js';

const wasm = readFileSync(new URL('../../web/wasm/terd_core.wasm', import.meta.url));
const BOUNDS = { minX: -11, maxX: 12, maxY: 13 };

async function fresh() {
  const core = await loadCore(wasm);
  core.reset(BOUNDS);
  return core;
}

function bodyById(core, id) {
  for (let i = 0; i < core.bodyCount; i += 1) {
    const row = core.bodies.subarray(i * STRIDE_BODY, (i + 1) * STRIDE_BODY);
    if (row[0] === id) return Array.from(row);
  }
  return null;
}

function eventsOf(core, type) {
  const found = [];
  for (let i = 0; i < core.eventCount; i += 1) {
    const row = core.events.subarray(i * STRIDE_EVENT, (i + 1) * STRIDE_EVENT);
    if (row[0] === type) found.push(Array.from(row));
  }
  return found;
}

test('wasm module needs zero imports', () => {
  assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(wasm)), []);
});

test('body buffer has stride 16 with documented fields', async () => {
  const core = await fresh();
  const block = core.addBlock(MAT.wood, SHAPE.box, 3, 0.5, 2, 1, 0);
  const potty = core.addEnemy(ENEMY.potty, 6, 0.45);
  core.step();
  assert.equal(core.bodyCount, 2);
  assert.equal(core.bodies.length, 2 * STRIDE_BODY);
  const [id, cls, kind, shape, x, y, angle, hw, hh, hp] = bodyById(core, block);
  assert.deepEqual([id, cls, kind, shape, hw, hh, hp], [block, CLASS.block, MAT.wood, SHAPE.box, 1, 0.5, 1]);
  assert.ok(Math.abs(x - 3) < 0.01 && Math.abs(y - 0.5) < 0.01 && Math.abs(angle) < 0.01);
  assert.equal(bodyById(core, potty)[1], CLASS.enemy);
  assert.equal(core.enemiesAlive, 1);
  assert.equal(core.frame, 1);
});

test('event buffer has stride 8 and SPLAT fields', async () => {
  const core = await fresh();
  const id = core.launch(TERD.turd, -5, 0.6, 4, 0);
  assert.equal(core.activeProjectile, id);
  let splat = null;
  for (let i = 0; i < 60 && !splat; i += 1) {
    core.step();
    assert.equal(core.events.length, core.eventCount * STRIDE_EVENT);
    splat = eventsOf(core, EVT.SPLAT)[0] ?? null;
  }
  const [, , y, kind, nx, ny, strength, hit] = splat;
  assert.ok(y < 0.2, `contact near the ground, got ${y}`);
  assert.equal(kind, TERD.turd);
  assert.ok(Math.abs(nx) < 0.05 && ny > 0.95, `normal points up: ${nx},${ny}`);
  assert.ok(strength >= 0 && strength <= 1);
  assert.equal(hit, 0);
});

test('predict matches flight through the ABI', async () => {
  const core = await fresh();
  const path = Array.from(core.predict(-7, 1.6, 8, 10, 60, 6));
  assert.equal(path.length, 20);
  const id = core.launch(TERD.turd, -7, 1.6, 8, 10);
  for (let frame = 1; frame <= 60; frame += 1) core.step();
  const body = bodyById(core, id);
  assert.ok(Math.hypot(body[4] - path[18], body[5] - path[19]) < 1e-3);
});

test('views survive wasm memory growth', async () => {
  const core = await fresh();
  core.addBlock(MAT.wood, SHAPE.box, 0, 0.25, 0.5, 0.5, 0);
  core.step();
  const before = core.bodies.buffer;
  for (let i = 0; i < 1500; i += 1) core.addBlock(MAT.wood, SHAPE.box, -10 + (i % 40) * 0.55, 1 + Math.floor(i / 40) * 0.55, 0.5, 0.5, 0);
  core.step();
  assert.notEqual(core.bodies.buffer, before, 'memory grew');
  assert.equal(core.bodies.length, 1501 * STRIDE_BODY);
  assert.ok(Math.abs(core.bodies[4]) < 1e-3, 'first row still reads the first block');
});

test('two identical runs give identical floats and score', async () => {
  const run = async () => {
    const core = await fresh();
    core.setSeed(42);
    core.addBlock(MAT.glass, SHAPE.box, 3, 0.6, 0.2, 1.2, 0);
    core.addEnemy(ENEMY.spray, 4, 0.475);
    core.launch(TERD.squirt, -7, 1.6, 14, 5);
    const trace = [];
    for (let frame = 0; frame < 240; frame += 1) {
      if (frame === 25) core.ability();
      core.step();
      trace.push(...core.bodies);
    }
    return { trace, score: core.score };
  };
  const [a, b] = [await run(), await run()];
  assert.ok(a.trace.length > 1000);
  assert.deepEqual(a, b);
});

test('reusing one instance resets to the same result', async () => {
  const core = await fresh();
  const play = () => {
    core.reset(BOUNDS);
    core.addEnemy(ENEMY.tp, 3, 0.42);
    core.launch(TERD.turd, -7, 1.6, 13, 5);
    for (let i = 0; i < 180; i += 1) core.step();
    return [core.score, ...core.bodies];
  };
  assert.deepEqual(play(), play());
});

test('constants and launchVelocity mapping', () => {
  assert.equal(STRIDE_BODY, 16);
  assert.equal(STRIDE_EVENT, 8);
  assert.equal(DT, 1 / 60);
  assert.equal(MAX_PULL, 2.2);
  assert.equal(MIN_SPEED, 4);
  assert.equal(TERD_INFO.length, 8);
  assert.equal(ENEMY_INFO.length, 6);
  const slow = launchVelocity(TERD.turd, 0, 0);
  assert.deepEqual([slow.vx, slow.vy], [4, 0]);
  const full = launchVelocity(TERD.turd, Math.PI / 2, 1);
  assert.ok(Math.abs(full.vx) < 1e-9 && Math.abs(full.vy - 13) < 1e-9);
  const half = launchVelocity(TERD.spit, 0, 0.5);
  assert.equal(half.vx, 9.5);
  assert.equal(launchVelocity(TERD.turd, 0, 7).vx, 13, 'power is clamped');
  assert.equal(launchVelocity(TERD.turd, 0, NaN).vx, 4);
});

test('non-finite input is rejected at the boundary', async () => {
  const core = await fresh();
  assert.equal(core.addBlock(MAT.wood, SHAPE.box, NaN, 1, 1, 1, 0), 0);
  assert.equal(core.launch(TERD.turd, 0, 1, Infinity, 0), 0);
  core.step();
  assert.equal(core.bodyCount, 0);
});
