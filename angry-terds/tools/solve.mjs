#!/usr/bin/env node
// Level gate and solver. Everything runs through Session so it matches the game.
// A solution is a list of throws { angle, power, tapFrame, wait }: each is made 60 frames (plus `wait`, if any) after
// aiming becomes possible, and tapped `tapFrame` frames later (null = never).
// All commands take --only w1-4,w2-3t (stage ids) or --mode 0|1|2 (originals, Remixes, Twists); default: all 120 stages.
//   node tools/solve.mjs            stability plus stored-solution replay (exit 1 on failure)
//   node tools/solve.mjs --search   search solutions on every CPU core, rewrite web/src/levels/solved.js
//   node tools/solve.mjs --rate     random-shot win rate only (layout tuning)
//   node tools/solve.mjs --report              write artifacts/levels/report.md and preview.html
//   node tools/solve.mjs --fixture             re-solve the solution in tests/fixtures/level-basic.json
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { loadCore } from '../web/src/sim/core.js';
import { STAGES } from '../web/src/levels/levels.js';
import { replay, stability, winRate } from '../web/src/sim/solver.js';

export { rngOf, replay, stability, search, thresholds, winRate } from '../web/src/sim/solver.js';


export async function loadWasm() {
  return loadCore(readFileSync(new URL('../web/wasm/terd_core.wasm', import.meta.url)));
}

// ---------------------------------------------------------------- CLI

function validate(core, stages) {
  let failures = 0;
  for (const level of stages) {
    const rest = stability(core, level);
    const result = level.solution?.length ? replay(core, level, level.solution).result : null;
    const ok = !rest.problems.length && result?.won && result.score >= level.stars[0];
    if (!ok) failures += 1;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${level.id} drift ${rest.drift.toFixed(4)} score ${result?.score ?? '-'}`
      + ` stars ${result?.stars ?? 0} ${rest.problems.join(', ')}`);
  }
  console.log(`${stages.length - failures}/${stages.length} stages pass`);
  return failures === 0;
}

/** --only w1-4,w2-3t picks stages by id; --mode 1 one version of all levels; nothing means all 120. */
export function chosen(argv) {
  const value = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : null);
  const only = value('--only')?.split(','), mode = value('--mode');
  const all = mode == null ? STAGES.flat() : STAGES[Number(mode)];
  return only ? STAGES.flat().filter((l) => only.includes(l.id)) : all;
}

async function main(argv) {
  const core = await loadWasm();
  if (argv.includes('--search')) {
    const { runSearch } = await import('./lib/level-search-cli.mjs');
    return runSearch(chosen(argv));
  }
  if (argv.includes('--rate')) {
    for (const level of chosen(argv)) {
      const rest = stability(core, level);
      console.log(`${level.id} win ${(100 * winRate(core, level)).toFixed(1)}% ${rest.problems.join(', ')}`);
    }
    return true;
  }
  if (argv.includes('--report')) {
    const { writeReport } = await import('./lib/level-report.mjs');
    writeReport(core, chosen(argv));
    return true;
  }
  if (argv.includes('--fixture')) {
    const { solveFixture } = await import('./lib/level-search-cli.mjs');
    return solveFixture(core);
  }
  return validate(core, chosen(argv));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  // No top-level await: the command modules import this file back.
  main(process.argv.slice(2)).then((ok) => { process.exitCode = ok ? 0 : 1; });
}
