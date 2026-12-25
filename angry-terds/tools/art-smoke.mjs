#!/usr/bin/env node
// Smoke test for the art modules (web/src/render/{creatures,animals,terds,foes,world,world-extra,vfx}.js).
//   node tools/art-smoke.mjs                      full run on the WebGL2 backend, writes artifacts/art/smoke.json
//   node tools/art-smoke.mjs --backend webgpu     same on the WebGPU backend (writes smoke-webgpu.json)
//   node tools/art-smoke.mjs --allow-missing 1    do not fail when a module file does not exist yet
//   node tools/art-smoke.mjs --cast 0,1:1,2:2     also save combined "cast" shots, theme[:variant] (artifacts/art/cast-*.png);
//                                                 variant 0 holding, 1 wound back, 2 lineup of all six throwers;
//                                                 a third field (0:1:z) zooms in on the thrower
//   Flags: --w 1000 --h 600 --castw 1000 --casth 600 --alloc 0 (skip the allocation sampling) --out <json>
//          --cast-only 1 (shots only) --budget 0.5 (scale every budget: shows headroom, and proves failures exit 1)
// What it checks: every factory kind is created, every contract method is called over a scripted 180-frame
// timeline, per-item draw calls and triangles are measured (item alone, no shadow pass) against the budgets of
// docs/ART_BRIEF.md, update paths must not touch Math.random / Date.now / performance.now, block outlines must
// match their colliders, and a heap sampling profile of 180 pure update frames is attributed to the modules.
// Exit code 1 on any error (exception, console error, budget, contract shape, forbidden API).
import fs from 'node:fs';
import path from 'node:path';
import { startServer, launch, openPage, errorsOf, ROOT } from './lib/browser.mjs';

const argv = process.argv.slice(2);
const flags = {};
for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) flags[argv[i].slice(2)] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : '1';
const backend = flags.backend || 'webgl';
const allowMissing = flags['allow-missing'] === '1';
const out = path.resolve(ROOT, flags.out || (flags['cast-only'] === '1' ? 'artifacts/art/cast.json' : backend === 'webgl' ? 'artifacts/art/smoke.json' : `artifacts/art/smoke-${backend}.json`));
const W = +(flags.w || 1000), H = +(flags.h || 600);
const castOnly = flags['cast-only'] === '1';                  // shots only: skips the timeline, budgets and allocation probe
const RENDER = path.join(ROOT, 'web/src/render');
const ENTRY = ['creatures', 'foes', 'world', 'vfx'];            // contract modules: missing is an error
const OPTIONAL = ['world-extra'];                               // extra themes split out by the world leaf
const SOURCES = ['creatures', 'animals', 'terds', 'foes', 'world', 'world-extra', 'vfx'];

const errors = [], warnings = [];
const present = [...ENTRY, ...OPTIONAL].filter((m) => fs.existsSync(path.join(RENDER, m + '.js')));
const missing = ENTRY.filter((m) => !present.includes(m));
if (missing.length) (allowMissing ? warnings : errors).push('missing module(s): ' + missing.map((m) => m + '.js').join(', '));

// ---------------------------------------------------------------- static scan (comments stripped)
const FORBIDDEN = [
  [/\bMath\.random\b/, 'Math.random'], [/\bDate\.now\b/, 'Date.now'], [/\bperformance\.now\b/, 'performance.now'],
  [/\b(Raw)?ShaderMaterial\b/, 'ShaderMaterial'], [/\bonBeforeCompile\b/, 'onBeforeCompile'], [/\bEffectComposer\b/, 'EffectComposer'],
  [/from\s+['"]three['"]/, "bare 'three' import"], [/\bTHREE\.Points\b/, 'THREE.Points'], [/\bPCFSoftShadowMap\b/, 'PCFSoftShadowMap'], [/\brenderAsync\b/, 'renderAsync']
];
const scan = {};
for (const name of SOURCES) {
  const file = path.join(RENDER, name + '.js');
  if (!fs.existsSync(file)) continue;
  const src = fs.readFileSync(file, 'utf8');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
  scan[name] = { lines: src.split('\n').length, bytes: src.length };
  for (const [re, label] of FORBIDDEN) if (re.test(code)) errors.push(`${name}.js uses ${label}`);
  if (/\u2014/.test(src)) warnings.push(`${name}.js contains an em dash`);
}

// ---------------------------------------------------------------- browser run
const srv = await startServer();
const browser = await launch(backend);
let report = null, alloc = null;
const shots = [];
try {
  const { page, context, logs } = await openPage(browser, { width: W, height: H, dpr: 1 });
  await page.goto(`${srv.origin}/tools/art-smoke.html?backend=${backend}&mods=${present.join(',')}${castOnly ? '&only=cast' : ''}${flags.budget ? '&budget=' + flags.budget : ''}`, { waitUntil: 'load' });
  report = await page.evaluate(async () => window.__smoke.ready);

  if (flags.alloc !== '0' && !castOnly) {
    // Allocation probe: warm the update paths up so the optimizing compiler has seen them, then sample 180 frames.
    await page.evaluate(() => window.__smoke.warm(2400));
    const cdp = await context.newCDPSession(page);
    await cdp.send('HeapProfiler.enable');
    await cdp.send('HeapProfiler.startSampling', { samplingInterval: 128, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    await page.evaluate(() => window.__smoke.steps(180));
    const { profile } = await cdp.send('HeapProfiler.stopSampling');
    const byFile = {}, sites = new Map();
    let total = 0;
    const walk = (node, owner) => {
      const cf = node.callFrame || {};
      const m = /\/web\/src\/render\/([\w-]+)\.js/.exec(cf.url || '');
      const here = m ? { file: m[1], fn: cf.functionName || '(anonymous)', line: (cf.lineNumber | 0) + 1 } : owner;
      if (node.selfSize > 0) {
        total += node.selfSize;
        const file = here ? here.file : /art-smoke/.test(cf.url || '') ? '(harness)' : '(other)';
        byFile[file] = (byFile[file] || 0) + node.selfSize;
        if (here) { const key = `${here.file}.js:${here.line} ${here.fn}`; sites.set(key, (sites.get(key) || 0) + node.selfSize); }
      }
      for (const c of node.children || []) walk(c, here);
    };
    walk(profile.head, null);
    const perFrame = {};
    for (const [k, v] of Object.entries(byFile)) perFrame[k] = Math.round(v / 180);
    alloc = { frames: 180, sampledBytes: total, bytesPerFrameByFile: perFrame, topSites: [...sites.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([site, bytes]) => ({ site, bytesPerFrame: Math.round(bytes / 180) })) };
    await cdp.detach();
  }
  report = await page.evaluate(() => window.__smoke.finish());
  for (const e of errorsOf(logs)) errors.push('console: ' + e.text.slice(0, 500));
  await context.close();

  // combined cast shots, one fresh page per theme and variant
  if (flags.cast) {
    for (const spec of String(flags.cast).split(',')) {
      const [theme, variant = '0', zoom = ''] = spec.split(':');
      const cw = +(flags.castw || 1000), ch = +(flags.casth || 600);
      const c = await openPage(browser, { width: cw, height: ch, dpr: 1 });
      await c.page.goto(`${srv.origin}/tools/art-smoke.html?backend=${backend}&mods=${present.join(',')}&only=cast`, { waitUntil: 'load' });
      await c.page.evaluate(async () => window.__smoke.ready);
      await c.page.evaluate(([t, v, z]) => window.__smoke.cast(t, v, z), [+theme, +variant, zoom ? 1 : 0]);
      const save = async (tag) => {
        const info = await c.page.evaluate(() => window.__smoke.castDraw());
        const file = path.resolve(ROOT, `artifacts/art/cast-${theme}${['', '-aim', '-lineup'][+variant] || ''}${zoom ? '-zoom' : ''}${cw < ch ? '-portrait' : ''}${backend === 'webgl' ? '' : '-' + backend}${tag}.png`);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, await c.page.screenshot());
        shots.push({ file: path.relative(ROOT, file), ...info });
      };
      await save('');
      // effects fired after the first render, then two later frames: exercises pooled instancing across renders
      await c.page.evaluate(() => { window.__smoke.castFx(); window.__smoke.castRun(8); });
      await save('-fx');
      await c.page.evaluate(() => window.__smoke.castRun(34));
      await save('-fx2');
      const r2 = await c.page.evaluate(() => window.__smoke.report);
      for (const e of r2.errors) errors.push('cast ' + spec + ': ' + e);
      for (const e of errorsOf(c.logs)) errors.push('cast ' + spec + ' console: ' + e.text.slice(0, 500));
      await c.context.close();
    }
  }
} catch (e) {
  errors.push('runner: ' + (e && e.stack || e));
} finally {
  await browser.close(); await srv.close();
}

if (report) {
  errors.push(...report.errors);
  warnings.push(...report.warnings);
  for (const f of report.forbidden) errors.push('wall clock or Math.random inside an update path: ' + f);
  for (const f of report.lateObjects || []) warnings.push('a three.js object is created inside the per-frame update loop: ' + f);
}
// Allocation verdict. V8 boxes every double written to a closure variable (12 bytes each), so clean code still
// shows a few hundred bytes per frame; the probe is informational and only warns on gross per-frame garbage.
if (alloc) {
  for (const [file, bytes] of Object.entries(alloc.bytesPerFrameByFile)) {
    if (file.startsWith('(')) continue;
    if (bytes > 8192) warnings.push(`${file}.js allocates about ${bytes} bytes per frame in the update loop (see alloc.topSites)`);
  }
}

const result = { ok: errors.length === 0, backend: report ? report.backend : backend, present, missing, errors, warnings, scan, outputPass: report ? report.outputPass : null, alloc, items: report ? report.items : [], shots };
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(result, null, 1));

const pad = (s, n) => String(s).padEnd(n);
console.log(`art smoke on ${result.backend}: ${result.items.length} items, ${errors.length} error(s), ${warnings.length} warning(s)`);
console.log(pad('item', 30) + pad('draws', 8) + pad('tris', 9) + pad('budget', 14) + 'bbox w x h x d');
for (const it of result.items) {
  const b = it.bbox ? `${it.bbox.w} x ${it.bbox.h} x ${it.bbox.d}` : it.type === 'vfx' ? `${it.instancedMeshes} InstancedMesh, particle capacity ${it.particleCapacity}, decal capacity ${it.decalCapacity}, stain meshes ${it.stainMeshes}, after clear ${it.afterClearDrawn}` : '';
  console.log(pad((it.ok ? '  ' : '! ') + it.label, 30) + pad(it.drawCalls ?? '', 8) + pad(it.triangles ?? '', 9) + pad((it.budget || []).map((v) => (v === null || v === Infinity ? '-' : v)).join('/'), 14) + b);
}
if (alloc) console.log('allocation, bytes per frame by file: ' + JSON.stringify(alloc.bytesPerFrameByFile));
for (const w of warnings) console.log('warning: ' + w);
for (const e of errors) console.log('ERROR: ' + e);
for (const s of shots) console.log('shot: ' + JSON.stringify(s));
console.log('wrote ' + path.relative(ROOT, out));
process.exit(errors.length ? 1 : 0);
