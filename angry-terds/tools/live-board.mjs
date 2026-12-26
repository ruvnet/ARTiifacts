#!/usr/bin/env node
// The live Daily board, checked from a clean browser through to a real post:
//   node tools/live-board.mjs [https://terds.ruv.io]
// It wins today's stage with throws the game's own solver found, posts that game with the POST button, and reads the
// board back. Before that it posts one well-formed row with a made-up score under another key, to see the live page
// drop it. It LEAVES TWO ROWS on the live board and prints the hashes they are kept under, so that whoever ran it
// can take them off again (deploy/README.md):  DELETE FROM daily WHERE who IN ('...', '...'); and set the board's count right.
// A proxy named in HTTPS_PROXY is used. Captures go to artifacts/visual/v13-live/.
import fs from 'node:fs'; import path from 'node:path';
import { chromium } from 'playwright-core';
import { chromeArgs, ROOT } from './lib/browser.mjs';
import { loadCore } from '../web/src/sim/core.js';
import { dailyStage, dayNumber } from '../web/src/levels/endless.js';
import { replay, solveNow } from '../web/src/sim/solver.js';
import { packReplay, unpackReplay } from '../web/src/share/replay-code.js';
import { whoOf } from '../web/src/board.js';

const site = (process.argv[2] || 'https://terds.ruv.io').replace(/\/+$/, '');
const outDir = path.join(ROOT, 'artifacts/visual/v13-live');
fs.rmSync(outDir, { recursive: true, force: true }); fs.mkdirSync(outDir, { recursive: true });

// today's stage, won by the solver (the browser below runs on this machine's calendar too)
const day = dayNumber(new Date()), stage = dailyStage(day);
const core = await loadCore(fs.readFileSync(path.join(ROOT, 'web/wasm/terd_core.wasm')));
let win = null;
for (let seed = 1; seed <= 40 && !win; seed += 1) {
  const line = solveNow(core, stage, { seed }), game = line && replay(core, stage, line.shots);
  if (game && game.result && game.result.won) win = { shots: line.shots, score: game.result.score, stars: game.result.stars, tape: game.tape.map((t) => ({ ...t })) };
}
if (!win) { console.log(`no win of today's stage (${stage.id}) was found`); process.exit(1); }

const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: chromeArgs('webgl'), ...(proxy ? { proxy: { server: proxy } } : {}) });
const context = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 1 });
const page = await context.newPage(), errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.addInitScript(() => { window.__TERD_TEST__ = true; window.__TERD_BACKEND__ = 'webgl'; });
const steps = [], check = (name, ok, info = '') => { steps.push({ name, ok: !!ok, info }); console.log(ok ? '  ok  ' : '  FAIL', name, ok ? '' : String(info).slice(0, 300)); };
const T = (fn, arg) => page.evaluate(fn, arg);
const until = async (fn, ms, arg) => { const t0 = Date.now(); for (;;) { try { const v = await T(fn, arg); if (v) return v; } catch (e) { /* loading */ } if (Date.now() - t0 > ms) return null; await page.waitForTimeout(200); } };
const settled = () => until(() => { const b = window.__terd.board(); return b && b.open && !['Fetching the scores', 'Playing the throws back', 'Posting'].includes(b.status) && b.rows.every((r) => !r.state.includes('wait')) ? b : null; }, 40000);
let n = 0; const shot = (name) => page.screenshot({ path: path.join(outDir, `${String(++n).padStart(2, '0')}-${name}.png`) });

await page.goto(site + '/', { timeout: 120000 });
const build = await until(async () => { if (!window.__terd) return null; await window.__terd.ready; return window.terdSite && window.terdSite.build; }, 180000);
check('the live site starts', !!build, build);
let b = await T(() => window.__terd.board());
check('it has a board and names its rules', b && /^[0-9a-f]{8}$/.test(b.sim) && b.door, JSON.stringify(b));
const sim = b.sim, release = await T(async () => (await fetch('./', { method: 'HEAD', cache: 'no-store' })).headers.get('x-terds-release'));

await T(() => window.__terd.boardOpen());
b = await settled();
check('the board answers', b && !b.bad, JSON.stringify(b));
const before = b ? b.rows.length : -1;
await page.click('#btn-board-close');

// a well-formed row with a made-up score, under a key of its own: the server takes it, no page may show it
const fakeKey = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, '0')).join('');
// (its first throw comes a frame later than the real game's: the very same throws would be refused as a copy)
const fake = packReplay({ ref: { daily: day }, score: win.score + 9000, stars: 3, tape: win.tape.map((t, i) => (i ? t : { ...t, f: t.f + 1 })) });
const planted = await T(async (body) => { const r = await fetch('./api/daily', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; }, { key: fakeKey, sim, code: fake });
check('the server takes a well-formed row with a made-up score (it cannot know)', planted.status === 200 && planted.body.ok, JSON.stringify(planted));

// win today's stage and post it with the button
await T((shots) => { window.__terd.daily(); window.__terd.skipIntro(); window.__terd.replay(shots); }, win.shots);
for (let i = 0; i < 14 && await T(() => document.getElementById('result').hidden); i += 1) await T(() => window.__terd.frame(60));
const end = await T(() => ({ result: window.__terd.state().result, more: document.getElementById('btn-more').hidden ? null : document.getElementById('btn-more-label').textContent }));
check('today\'s stage is won with the solver\'s score', end.result && end.result.won && end.result.score === win.score, JSON.stringify(end));
check('the result sheet offers the board', end.more === 'DAILY BOARD', end.more);
await page.waitForTimeout(6000);                                             // the Worker answers a board from memory for five seconds: let the made-up row reach every part of it
await page.click('#btn-more');
b = await settled();
check('the made-up row is not shown, and the sheet says one did not hold up', b && b.post && b.rows.length === before && /1 score did not hold up when played back\./.test(b.status), JSON.stringify(b));
await shot('before-post');
await page.click('#btn-board-post');
// (the sheet says "Posted." at once and "You are number ..." when the board has been read again and played back)
b = await until(() => { const s = window.__terd.board(); return /^Posted\. You are number \d+\./.test(s.status) && s.rows.length > 0 && s.rows.every((r) => r.state.includes('ok')) ? s : null; }, 40000);
const mine = b && b.rows.find((r) => r.name === 'You');
check('one tap posts it, and the row comes back confirmed as "You"', mine && mine.state === 'ok me' && mine.score === win.score.toLocaleString('en-US') && b.rows.length === before + 1, JSON.stringify(b));
await shot('posted');
const key = await T((at) => localStorage.getItem(at), 'angry-terds-board-key');
const who = { posted: await whoOf(key), fake: await whoOf(fakeKey) };
// the Worker answers a board from memory for a few seconds, so the new row may take that long to show everywhere
const held = (await until(async ([d, s, mine]) => { const rows = (await (await fetch(`./api/daily?day=${d}&sim=${s}`, { cache: 'no-store' })).json()).rows; return rows.some((r) => r.who === mine) ? rows : null; }, 15000, [day, sim, who.posted])) || [];
const rows = held.map((r) => r.who);
check('the server holds both rows under the hashes of their keys', rows.includes(who.posted) && rows.includes(who.fake), JSON.stringify(rows));
// the posted game, read back from the board and sent again under a third key with other stars claimed: a copy, refused, no row
const theirs = unpackReplay((held.find((r) => r.who === who.posted) || {}).code || '');
const copy = theirs && await T(async (body) => { const r = await fetch('./api/daily', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; },
  { key: Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, '0')).join(''), sim, code: packReplay({ ...theirs, stars: (theirs.stars + 1) % 4 }) });
check('a copy of the posted game under another key, with other stars claimed for it, is refused', copy && copy.status === 409 && copy.body.why === 'taken', JSON.stringify(copy));
check('no errors on the page', errors.length === 0, errors.slice(0, 2).join(' | '));

const passed = steps.filter((s) => s.ok).length;
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify({ site, build, release, sim, day, stage: stage.id, score: win.score, who, steps }, null, 1));
console.log(`[v13-live] ${passed}/${steps.length} checks passed at ${site} (release ${release}, build ${build}, rules ${sim}, day ${day})`);
console.log(`rows left on the live board: ${JSON.stringify(who)}`);
await browser.close();
process.exit(passed === steps.length ? 0 : 1);
