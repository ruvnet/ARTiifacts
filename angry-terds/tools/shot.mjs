#!/usr/bin/env node
// One-frame screenshot of the gallery (or any local page) in headless Chrome.
//   node tools/shot.mjs "m=creatures&f=createAnimal&k=0,1,2&yaw=-0.6&t=1" artifacts/art/animals.png --w 1100 --h 420
//   node tools/shot.mjs "/dist/index.html" artifacts/menu.png --w 390 --h 780 --backend webgpu
// Flags: --w --h --dpr --backend webgl|webgpu (default webgl) --wait <ms after ready>
// Exit code 1 when the page logged an error.
import fs from 'node:fs';
import path from 'node:path';
import { startServer, launch, openPage, errorsOf, imageStats, ROOT } from './lib/browser.mjs';

const argv = process.argv.slice(2);
const flags = {}; const pos = [];
for (let i = 0; i < argv.length; i++) { if (argv[i].startsWith('--')) flags[argv[i].slice(2)] = argv[++i]; else pos.push(argv[i]); }
if (pos.length < 2) { console.error('usage: node tools/shot.mjs "<gallery query | /path>" <out.png> [--w 900 --h 500 --dpr 1 --backend webgl|webgpu --wait 0]'); process.exit(2); }
const backend = flags.backend || 'webgl';
const target = pos[0].startsWith('/') ? pos[0] : `/tools/gallery.html?${pos[0]}&backend=${backend}`;
const out = path.resolve(ROOT, pos[1]);
fs.mkdirSync(path.dirname(out), { recursive: true });

const srv = await startServer();
const browser = await launch(backend);
let code = 0;
try {
  const { page, logs } = await openPage(browser, { width: +(flags.w || 900), height: +(flags.h || 500), dpr: +(flags.dpr || 1) });
  await page.goto(srv.origin + target, { waitUntil: 'load' });
  const info = await page.evaluate(async () => (window.__ready ? await window.__ready : (window.__terd ? await window.__terd.ready : null)));
  if (flags.wait) await page.waitForTimeout(+flags.wait);
  const png = await page.screenshot();
  fs.writeFileSync(out, png);
  const stats = await imageStats(page, png);
  const errs = errorsOf(logs);
  const warns = [...new Set(logs.filter((l) => l.type === 'warning').map((l) => l.text.slice(0, 160)))].slice(0, 6);
  console.log(JSON.stringify({ out: path.relative(ROOT, out), info, stats, errors: errs.map((e) => e.text.slice(0, 600)), warnings: warns }, null, 1));
  if (errs.length || (info && info.error)) code = 1;
} catch (e) { console.error('shot failed: ' + (e && e.stack || e)); code = 1; }
finally { await browser.close(); await srv.close(); }
process.exit(code);
