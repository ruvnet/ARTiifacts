// The --search and --fixture commands of tools/solve.mjs.
import { readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { STAGES } from '../../web/src/levels/levels.js';
import { SOLVED } from '../../web/src/levels/solved.js';
import { loadWasm, search, thresholds, replay, rngOf } from '../solve.mjs';

const SOLVED_URL = new URL('../../web/src/levels/solved.js', import.meta.url);
const ORDER = STAGES[0].flatMap((_, i) => STAGES.map((mode) => mode[i]));

const shotText = (s) => `{ angle: ${s.angle}, power: ${s.power}, tapFrame: ${s.tapFrame}${s.wait ? `, wait: ${s.wait}` : ''} }`;
const entry = (id, e) => `  '${id}': { stars: [${e.stars}], solution: [${e.solution.map(shotText).join(', ')}] },`;

function save(table) {
  const lines = ORDER.filter((l) => table[l.id]).map((l) => entry(l.id, table[l.id]));
  writeFileSync(SOLVED_URL, ['// Written by `node tools/solve.mjs --search`; do not edit by hand.',
    '// stars: the scores for two and three stars. solution: a winning game the tests replay.', 'export const SOLVED = {', ...lines, '};', ''].join('\n'));
}

/** Every CPU core takes the next stage off the list until none is left. */
export async function runSearch(stages) {
  const table = { ...SOLVED }, queue = [...stages];
  let ok = true;
  const run = () => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { search: true } });
    const next = () => { const stage = queue.shift(); if (stage) worker.postMessage(stage.id); else { worker.terminate(); resolve(); } };
    worker.on('message', ({ id, best, seconds }) => {
      if (best) table[id] = { stars: thresholds(best.score), solution: best.shots }; else { delete table[id]; ok = false; }
      console.log(best ? `${id} best ${best.score} shots ${best.shots.length} (${seconds} s)` : `${id} NO SOLUTION (${seconds} s)`);
      save(table); next();
    });
    worker.on('error', reject);
    next();
  });
  await Promise.all(Array.from({ length: Math.min(availableParallelism(), queue.length) }, run));
  return ok;
}

if (!isMainThread && workerData?.search) {
  const core = await loadWasm();
  parentPort.on('message', (id) => {
    const at = ORDER.findIndex((l) => l.id === id), started = performance.now();
    const best = search(core, ORDER[at], 1000 + at);
    parentPort.postMessage({ id, best: best && { score: best.score, shots: best.shots }, seconds: ((performance.now() - started) / 1000).toFixed(0) });
  });
}

const FIXTURE_URL = new URL('../../tests/fixtures/level-basic.json', import.meta.url);

/** Rewrites only the lines of the fixture's `solution` array. */
function saveFixture(shots) {
  const lines = shots.map((s) => `    { "angle": ${s.angle}, "power": ${s.power}, "tapFrame": null }`).join(',\n');
  const text = readFileSync(FIXTURE_URL, 'utf8');
  writeFileSync(FIXTURE_URL, text.replace(/"solution": \[[\s\S]*?\]/, () => `"solution": [\n${lines}\n  ]`));
}

/** Three turds, all needed: the win must come on the third shot. */
export function solveFixture(core) {
  const fixture = JSON.parse(readFileSync(FIXTURE_URL));
  const rng = rngOf(7);
  for (let i = 0; i < 40000; i += 1) {
    const shots = [0, 1, 2].map(() => ({
      angle: Number((0.3 + rng() * 0.9).toFixed(3)), power: Number((0.2 + rng() * 0.8).toFixed(3)), tapFrame: null,
    }));
    const result = replay(core, fixture, shots).result;
    if (result?.won && result.ammoUsed === 3 && result.score >= 6000) {
      saveFixture(shots);
      console.log(JSON.stringify(shots), result.score);
      return true;
    }
  }
  console.log('no 3-shot solution found');
  return false;
}
