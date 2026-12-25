#!/usr/bin/env node
// Writes artifacts/final-evidence.md from the reports the test tools leave behind. Run after the final test runs.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './lib/config.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const runs = (args.runs || 'v6-portrait,v6-landscape,v6-portrait-webgpu,v5-loading').split(',');
const lines = ['# Final evidence', '', `Written by tools/evidence.mjs. Build: dist/, page ${(fs.statSync(path.join(ROOT, 'dist/index.html')).size / 1024).toFixed(0)} KB plus its files.`, ''];
lines.push('## Unit and core tests', '', `- cargo test --release: ${args.cargo || 'see log'}`, `- node --test tests/unit/*.test.mjs: ${args.unit || 'see log'}`, `- node tools/solve.mjs: ${args.solve || 'see log'}`, '');
lines.push('## Visual validation of gameplay (headless Chrome, stepped clock, real pointer input)', '', '| run | viewport | backend | checks | captures | draw calls | console errors |', '|---|---|---|---|---|---|---|');
for (const tag of runs) {
  const file = path.join(ROOT, 'artifacts/visual', tag, 'report.json');
  if (!fs.existsSync(file)) { lines.push(`| ${tag} | not run | | | | | |`); continue; }
  const r = JSON.parse(fs.readFileSync(file, 'utf8'));
  const pass = r.steps.filter((s) => s.ok).length;
  const dc = (r.render || []).map((d) => d.drawCalls).join(' / ');
  lines.push(`| ${tag} | ${r.viewport.join(' x ')} | ${r.backend} | ${pass}/${r.steps.length} | ${r.shots.length} | ${dc} | ${r.consoleErrors.length} |`);
}
const first = path.join(ROOT, 'artifacts/visual', runs[0], 'report.json');
if (fs.existsSync(first)) {
  const r = JSON.parse(fs.readFileSync(first, 'utf8'));
  lines.push('', `### Checks of ${runs[0]}`, '', ...r.steps.map((s) => `- ${s.ok ? 'pass' : 'FAIL'}: ${s.name}`));
  if (r.levelResults) lines.push('', '### Stored solutions replayed in the browser', '', '| level | won | stars | score |', '|---|---|---|---|', ...r.levelResults.map((l) => `| ${l.id} ${r.levels ? r.levels[l.i].split(' ').slice(1).join(' ') : ''} | ${l.won ? 'yes' : 'NO'} | ${l.stars} | ${l.score} |`));
}
lines.push('', '## Other checks', '', ...(args.notes ? args.notes.split('|').map((n) => '- ' + n) : []), '');
lines.push('## Not verified', '', '- Play on a physical phone (touch feel, frame rate, WebGPU on iOS and Android).', '- The audio mix by ear (it was checked by offline analysis only).', '- Long sessions (memory over many level loads was not profiled).', ...(args.not ? args.not.split('|').map((n) => '- ' + n) : []), '');
fs.writeFileSync(path.join(ROOT, 'artifacts/final-evidence.md'), lines.join('\n'));
console.log('artifacts/final-evidence.md written');
