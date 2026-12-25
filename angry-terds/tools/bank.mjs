#!/usr/bin/env node
// Fills web/src/levels/bank.js: tries seeds of the stage generator and keeps those that stand still, overlap nowhere,
// fit the strip and are won often enough by the casual player. Uses every CPU core.
//   node tools/bank.mjs [stages per tier]
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { generate } from '../web/src/levels/endless.js';
import { loadWasm, stability } from './solve.mjs';
import { casual } from './casual.mjs';
import { extent, overlaps } from './lib/level-geometry.mjs';

export const RATE = [[0.55, 1], [0.4, 0.97], [0.27, 0.9]], GAMES = 24;

/** Why a stage cannot be used, or null. */
export function unfit(core, stage) {
  if (stage.enemies.length < 2) return 'too few toilets';
  if (overlaps(stage).length) return 'overlap';
  const all = [...stage.blocks.map(extent.block), ...stage.enemies.map(extent.enemy), ...stage.movers.map(extent.mover), ...stage.bumpers.map(extent.bumper), ...stage.rotors.map(extent.rotor), ...stage.portals.flatMap(extent.drains)];
  if (all.some((e) => e.x0 < -2 || e.x1 > 4.6 || e.y1 > 7)) return 'too big';
  return stability(core, stage).problems.length ? 'unstable' : null;
}

/** Plays the casual player; returns the share won and the best score. */
export function rate(core, stage, games = GAMES) {
  let won = 0, best = 0;
  for (let g = 0; g < games; g += 1) { const r = casual(core, stage, 500 + g * 17); if (r?.won) { won += 1; best = Math.max(best, r.score); } }
  return { won: won / games, best };
}

if (!isMainThread && workerData?.bank) {
  const core = await loadWasm();
  parentPort.on('message', ({ seed, tier }) => {
    const stage = generate(seed, tier), why = unfit(core, stage);
    if (why) { parentPort.postMessage({ seed, tier, why }); return; }
    const { won, best } = rate(core, stage), [lo, hi] = RATE[tier];
    parentPort.postMessage({ seed, tier, won, best: Math.round(best / 100), why: won < lo ? 'too hard' : won > hi ? 'too easy' : null });
  });
} else if (isMainThread && process.argv[1]?.endsWith('bank.mjs')) {
  const wanted = Number(process.argv[2]) || 120, seen = new Set(), kept = [[], [], []], why = {}, next = [1, 1, 1];
  const job = () => { const tier = [0, 1, 2].find((t) => kept[t].length < wanted); return tier == null ? null : { tier, seed: next[tier]++ }; };
  await Promise.all(Array.from({ length: availableParallelism() }, () => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { bank: true } });
    const feed = () => { const j = job(); if (j) worker.postMessage(j); else { worker.terminate(); resolve(); } };
    worker.on('message', (m) => { if (m.why) why[`${m.tier} ${m.why}`] = (why[`${m.tier} ${m.why}`] ?? 0) + 1; else {
      // small stages can come out the same from two seeds: one of them is enough
      const { blocks, enemies } = generate(m.seed, m.tier), plan = JSON.stringify([blocks, enemies]);
      if (!seen.has(plan)) { seen.add(plan); kept[m.tier].push([m.seed, m.best]); }
    } feed(); });
    worker.on('error', reject); feed();
  })));
  for (const list of kept) { list.sort((a, b) => a[0] - b[0]); list.length = Math.min(list.length, wanted); }
  writeFileSync(new URL('../web/src/levels/bank.js', import.meta.url), ['// Written by `node tools/bank.mjs`; do not edit by hand.', '// Checked seeds of the stage generator, per difficulty: [seed, best casual score / 100].', 'export const BANK = [', ...kept.map((l) => `  [${l.map((e) => `[${e}]`).join(', ')}],`), '];', ''].join('\n'));
  console.log(`kept ${kept.map((l) => l.length).join(', ')}; tried ${next.map((n) => n - 1).join(', ')}; left out ${JSON.stringify(why)}`);
}
