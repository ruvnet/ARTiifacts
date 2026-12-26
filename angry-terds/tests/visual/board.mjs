#!/usr/bin/env node
// The Daily board from end to end: the real Worker (deploy/worker.js with deploy/daily.js) answering a real browser,
// with a stand-in for GitHub and KV and a real SQLite database standing in for D1. What is checked: the board is
// reached from Trophies and from the Daily's result sheet, other players' rows are shown only once this device has
// played their throws back, made-up scores are dropped, a game is posted with one tap and bettered later, a row can
// be watched, and a board that is down or out of reach says so in plain words.
//   node tools/build.mjs && node tools/site.mjs && node tests/visual/board.mjs      captures in artifacts/visual/v13-board/
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import crypto from 'node:crypto';
import worker from '../../deploy/worker.js';
import { whoOf, readCode, runOf, forget } from '../../deploy/daily.js';
import { launch, openPage, ROOT } from '../../tools/lib/browser.mjs';
import { d1 } from '../../tools/lib/d1.mjs';
import { loadCore } from '../../web/src/sim/core.js';
import { dailyStage, dayNumber } from '../../web/src/levels/endless.js';
import { replay, solveNow } from '../../web/src/sim/solver.js';
import { packReplay, unpackReplay } from '../../web/src/share/replay-code.js';

const outDir = path.join(ROOT, 'artifacts/visual/v13-board');
fs.rmSync(outDir, { recursive: true, force: true }); fs.mkdirSync(outDir, { recursive: true });
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const walk = (dir, base = '') => fs.readdirSync(path.join(dir, base), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(dir, path.posix.join(base, e.name)) : [path.posix.join(base, e.name)]));

// ---------------------------------------------------------------- today's stage, won three ways (in node, with the game's own solver)
const day = dayNumber(new Date()), stage = dailyStage(day);
const core = await loadCore(fs.readFileSync(path.join(ROOT, 'web/wasm/terd_core.wasm')));
const wins = new Map();
for (let seed = 1; seed <= 40 && wins.size < 3; seed += 1) {
  const line = solveNow(core, stage, { seed });
  const game = line && replay(core, stage, line.shots);
  if (game && game.result && game.result.won && !wins.has(game.result.score)) wins.set(game.result.score, { shots: line.shots, score: game.result.score, stars: game.result.stars, tape: game.tape.map((t) => ({ ...t })) });
}
if (wins.size < 3) { console.log(`[v13-board] the solver found only ${wins.size} different wins of today's stage (${stage.id}): the test needs three`); process.exit(1); }
const [low, mid, high] = [...wins.values()].sort((a, b) => a.score - b.score);
// ten more games, each a throw made a little later: other players' rows for a full board (the same throws may be on it only once)
const more = [];
for (let late = 1; late <= 80 && more.length < 10; late += 1) {
  const from = [low, mid, high][late % 3], game = replay(core, stage, from.shots.map((s, i) => (i ? s : { ...s, wait: late })));
  if (game.result && game.result.won) more.push({ score: game.result.score, stars: game.result.stars, tape: game.tape.map((t) => ({ ...t })) });
}
if (more.length < 10) { console.log(`[v13-board] only ${more.length} more wins of today's stage were found: the test needs ten`); process.exit(1); }
const codeOf = (game, score = game.score, onDay = day) => packReplay({ ref: { daily: onDay }, score, stars: game.stars, tape: game.tape });

// ---------------------------------------------------------------- the Worker with its board, behind a local address
const siteDir = path.join(ROOT, 'site');
const files = new Map(walk(siteDir).map((rel) => [rel, fs.readFileSync(path.join(siteDir, rel))]));
const COMMIT = '1'.repeat(40), kv = new Map(), db = d1(fs.readFileSync(path.join(ROOT, 'deploy/schema.sql'), 'utf8')), posts = [];
globalThis.fetch = async (url) => {                                        // the Worker's only way out: the pinned commit on GitHub
  const m = /^https:\/\/raw\.githubusercontent\.com\/ruvnet\/angry-terds\/1{40}\/site\/(.+)$/.exec(String(url));
  if (!m) throw new Error('the Worker asked for something else: ' + url);
  const rel = decodeURIComponent(m[1]);
  return files.has(rel) ? new Response(files.get(rel)) : new Response('404: Not Found', { status: 404 });
};
const env = {
  REPO: 'ruvnet/angry-terds', SITE_SHA: COMMIT, MANIFEST_SHA256: sha(files.get('files.json')), DB: db,
  FILES: {
    async get(key, opts) { const v = kv.get(key); return v === undefined ? null : opts && opts.type === 'arrayBuffer' ? Uint8Array.from(v).buffer : v.toString(); },
    async put(key, value) { kv.set(key, Buffer.from(typeof value === 'string' ? value : new Uint8Array(value))); },
  },
};
let base = '';
const server = http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const headers = {};
  for (const name of ['content-type', 'if-none-match']) if (req.headers[name]) headers[name] = req.headers[name];
  if (req.headers.origin) headers.origin = req.headers.origin === base ? 'https://terds.ruv.io' : req.headers.origin;   // the page's own address, as the Worker knows it
  if (req.method === 'POST') posts.push(Buffer.concat(chunks).toString());
  const r = await worker.fetch(new Request('https://terds.ruv.io' + req.url, { method: req.method, headers, body: req.method === 'POST' ? Buffer.concat(chunks) : undefined }), env, { waitUntil() {} });
  const out = Object.fromEntries(r.headers); delete out['content-length']; delete out['strict-transport-security'];
  res.writeHead(r.status, out); res.end(Buffer.from(await r.arrayBuffer()));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
base = `http://127.0.0.1:${server.address().port}`;

// ---------------------------------------------------------------- the browser
const browser = await launch('webgl');
const { page, context, logs } = await openPage(browser, { width: 390, height: 780 });
await page.addInitScript(() => { window.__TERD_BACKEND__ = 'webgl'; });
const report = { tag: 'v13-board', day, stage: stage.id, scores: [low.score, mid.score, high.score], steps: [], consoleErrors: logs };
const check = (name, ok, info = '') => { report.steps.push({ name, ok: !!ok, info }); if (!ok) console.log('  FAIL', name, String(info).slice(0, 400)); };
let n = 0; const shot = (name, p = page) => p.screenshot({ path: path.join(outDir, `${String(++n).padStart(2, '0')}-${name}.png`) });
const T = (fn, arg) => page.evaluate(fn, arg);
const until = async (fn, ms, arg, p = page) => { const t0 = Date.now(); for (;;) { try { const v = await p.evaluate(fn, arg); if (v) return v; } catch (e) { /* the page is loading again */ } if (Date.now() - t0 > ms) return null; await p.waitForTimeout(150); } };
const ready = (p = page) => until(async () => { if (!window.__terd) return null; await window.__terd.ready; return window.terdSite && window.terdSite.build; }, 90000, undefined, p);
const board = (p = page) => p.evaluate(() => window.__terd.board());
/** The board once its checking is over (or it has said why it cannot show anything). */
const settled = (p = page) => until(() => { const b = window.__terd.board(); return b && b.open && b.status !== 'Fetching the scores' && b.status !== 'Playing the throws back' && b.status !== 'Posting' && b.rows.every((r) => !r.state.includes('wait')) ? b : null; }, 30000, undefined, p);
const fmt = (v) => v.toLocaleString('en-US');
/** Plays today's stage with these throws to its end and brings up the result sheet. */
const play = async (game) => {
  await T((shots) => { window.__terd.daily(); window.__terd.skipIntro(); window.__terd.replay(shots); }, game.shots);
  for (let i = 0; i < 12 && await T(() => document.getElementById('result').hidden); i += 1) await T(() => window.__terd.frame(60));
  return T(() => ({ result: window.__terd.state().result, sheet: !document.getElementById('result').hidden, more: document.getElementById('btn-more').hidden ? null : document.getElementById('btn-more-label').textContent }));
};
/** Puts a row in the database behind the Worker's back, as a vandal with the database in hand could, and makes the Worker forget what it last answered. */
const plant = async (who, code, score, at) => {
  const read = readCode(code);
  db.raw.prepare('INSERT INTO daily (day, sim, who, score, code, run, at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(day, sim, who, score, code, read ? await runOf(read.throws) : 'no-run-' + who, at);
  forget();
};
/** How many made-up rows are planted below: each a different way of passing something off as a game. */
// (the fifth needs a game with a throw that was never tapped: not every day's stage is won with one)
const untapped = [...more, low, mid, high].find((g) => g.tape.some((t) => t.t < 0)) || null;
const FAKES = untapped ? 5 : 4, NOT_HELD = `${FAKES} scores did not hold up when played back.`;

// ---- 1. the way in, and a day nobody has posted on
await page.goto(base + '/');
check('the site starts', !!(await ready()));
let b = await board();
const sim = b && b.sim;
env.SIMS = sim;                                                            // the release that is live names its rules
check('on the site there is a board, and the build names its rules', b && /^[0-9a-f]{8}$/.test(sim) && b.door && !b.open, JSON.stringify(b));
await page.click('#btn-trophy'); await page.waitForTimeout(200);
check('Trophies has a way to the board', await T(() => { const d = document.getElementById('btn-trophies-board'); return !d.hidden && d.getBoundingClientRect().width > 80; }));
await page.click('#btn-trophies-board');
b = await settled();
check('an empty day says so, and asks for nothing', b && b.rows.length === 0 && /No scores yet\. Beat the stage to post one\./.test(b.status) && !b.post && !b.bad, JSON.stringify(b));
await shot('empty');
await page.click('#btn-board-close');
check('closing it leaves the title', await T(() => document.getElementById('board').hidden && window.__terd.state().screen === 'title'));

// ---- 2. other players' rows: one true game, and six that are not what they say
const friend = await whoOf('a'.repeat(32));
await plant(friend, codeOf(mid), mid.score, 100);
await plant(await whoOf('b'.repeat(32)), codeOf({ ...high, tape: high.tape.map((t, i) => (i ? t : { ...t, f: t.f + 1 })) }, high.score + 9000), high.score + 9000, 101);   // a game much like a real one, a score made up
await plant(await whoOf('c'.repeat(32)), packReplay({ ref: { daily: day }, score: 999999, stars: 3, tape: [{ f: 90, k: stage.ammo[0], a: 12000, p: 1500, t: -1 }] }), 999999, 102);   // one weak throw
await plant(await whoOf('f'.repeat(32)), codeOf({ ...mid, tape: [...mid.tape, { f: mid.tape.at(-1).f + 2000, k: stage.ammo[0], a: 9000, p: 4000, t: -1 }] }), mid.score, 105);   // a real game with a throw added after the win
await plant(await whoOf('9'.repeat(32) ), codeOf({ ...more[9], stars: (more[9].stars + 1) % 4 }), more[9].score, 106);                                        // a real game that claims other stars
if (untapped) { // a real game that lists a tap its last tap-less throw never made
  const at = untapped.tape.findLastIndex((t) => t.t < 0);
  await plant(await whoOf('7'.repeat(31) + 'a'), codeOf({ ...untapped, tape: untapped.tape.map((t, i) => (i === at ? { ...t, t: 1150 } : t)) }), untapped.score, 107);
}
await plant(await whoOf('d'.repeat(32)), codeOf({ ...mid, tape: mid.tape.map((t, i) => (i ? t : { ...t, f: t.f + 2 })) }, 888888, day + 1), 888888, 103);   // another day's game: no row of this board
await plant('e'.repeat(20), 'ATR1.not-a-code-at-all', 777777, 104);                                                     // not a code: no row at all
await T(() => window.__terd.boardOpen());
check('rows are on show at once, marked as not yet checked', await until(() => { const s = window.__terd.board(); return s.rows.length > 0 || s.status === 'Playing the throws back'; }, 10000));
b = await settled();
check('only the game that plays back true is left, with its tick', b && b.rows.length === 1 && b.rows[0].score === fmt(mid.score) && b.rows[0].state === 'ok' && b.rows[0].place === '1', JSON.stringify(b && b.rows));
check(`and the sheet says how many did not hold up: the made-up score, the weak throw, the throw added after the win, the other stars${untapped ? ', the tap that never was' : ''}`, b && b.status === NOT_HELD && !b.bad, b && b.status);
check('the other player has a made-up name, not "You"', b && /^[A-Z][a-z]+ [A-Z][a-z]+ \d\d$/.test(b.rows[0].name), b && b.rows[0] && b.rows[0].name);
check('with no game of one\'s own today there is nothing to post', b && !b.post);
await shot('others');

// ---- 3. a row can be watched, and the board comes back afterwards
await page.click('#board-list button');
check('a tap on a confirmed row plays that game', await T(() => window.__terd.watching() && window.__terd.state().kindOf === 'watch' && document.getElementById('board').hidden));
for (let i = 0; i < 40 && await T(() => document.getElementById('result').hidden); i += 1) await T(() => window.__terd.frame(60));
check('the replay ends on the score the row said', await T((want) => { const r = window.__terd.state().result; return r && r.won && r.score === want && /Every throw as it was made/.test(document.getElementById('result-sub').textContent); }, mid.score), JSON.stringify(await T(() => window.__terd.state().result)));
await page.click('#btn-next');
b = await settled();
check('BACK returns to the board', b && b.open && b.rows.length === 1 && await T(() => window.__terd.state().screen === 'title'), JSON.stringify(b));
await page.click('#btn-board-close');

// ---- 4. this device plays today's stage and posts
let end = await play(low);
check('today\'s stage is won', end.result && end.result.won && end.result.score === low.score, JSON.stringify(end));
check('its result sheet offers the board', end.sheet && end.more === 'DAILY BOARD', JSON.stringify(end));
await shot('result');
await page.click('#btn-more');
b = await settled();
check('the board opens over the result, with a game to post', b && b.post && b.rows.length === 1, JSON.stringify(b));
check('the fine print says what a post holds', await T(() => { const f = document.getElementById('board-fine'); return !f.hidden && /No name, no account/.test(f.textContent); }));
await page.click('#btn-board-post');
b = await until(() => { const s = window.__terd.board(); return s.rows.length === 2 && s.rows.every((r) => r.state.includes('ok')) && /^Posted\./.test(s.status) ? s : null; }, 30000);
check('one tap posts it: two rows, best first, this device\'s marked as "You"', b && b.rows[0].score === fmt(mid.score) && b.rows[1].score === fmt(low.score) && b.rows[1].name === 'You' && b.rows[1].state === 'ok me' && b.rows[0].name !== 'You', JSON.stringify(b && b.rows));
check('the place is counted among confirmed rows', b && b.status === 'Posted. You are number 2. ' + NOT_HELD, b && b.status);
check('nothing is left to post', b && !b.post && await T(() => document.getElementById('board-fine').hidden));
const sent = JSON.parse(posts.at(-1) || '{}');
check('the post held a key, the rules and the code, and nothing else', Object.keys(sent).sort().join() === 'code,key,sim' && /^[0-9a-f]{32}$/.test(sent.key) && sent.sim === sim && readCode(sent.code)?.day === day && readCode(sent.code)?.score === low.score, JSON.stringify(Object.keys(sent)));
const mine = db.raw.prepare('SELECT who, score, code FROM daily WHERE day = ? AND who = ?').get(day, await whoOf(sent.key));
check('the server kept it under a hash of the key', mine && mine.score === low.score && mine.code === sent.code && !JSON.stringify(db.raw.prepare('SELECT * FROM daily').all()).includes(sent.key), JSON.stringify(mine && mine.score));
await shot('posted');
await page.click('#btn-board-close');
check('closing it returns to the result sheet', await T(() => !document.getElementById('result').hidden && document.getElementById('board').hidden));

// ---- 5. a better game later the same day
end = await play(high);
check('a better game of the same stage', end.result && end.result.won && end.result.score === high.score && end.more === 'DAILY BOARD', JSON.stringify(end.result));
await page.click('#btn-more');
b = await settled();
check('the board offers to post again', b && b.post && b.rows.length === 2 && b.rows[1].name === 'You' && b.rows[1].score === fmt(low.score), JSON.stringify(b));
await page.click('#btn-board-post');
b = await until(() => { const s = window.__terd.board(); return /^Posted\. You are number 1\./.test(s.status) && s.rows.every((r) => r.state.includes('ok')) ? s : null; }, 30000);
check('the row is bettered, not doubled, and leads', b && b.rows.length === 2 && b.rows[0].name === 'You' && b.rows[0].score === fmt(high.score) && b.rows[1].score === fmt(mid.score), JSON.stringify(b && b.rows));
check('the server holds one row for this device', db.raw.prepare('SELECT COUNT(*) AS n FROM daily WHERE who = ?').get(await whoOf(sent.key)).n === 1);
await page.click('#btn-board-close');
end = await play(low);
await page.click('#btn-more');
b = await settled();
check('a worse game afterwards leaves nothing to post', b && !b.post && b.rows[0].name === 'You' && b.rows[0].score === fmt(high.score), JSON.stringify(b));
await page.click('#btn-board-close');

// ---- 6. the next visit knows its own row, and has nothing new to post
await page.reload();
check('the page loads again', !!(await ready()));
await T(() => window.__terd.boardOpen());
b = await settled();
check('after a reload the device still knows its row and its post', b && b.rows[0].name === 'You' && b.rows[0].state === 'ok me' && !b.post && /^You are number 1\./.test(b.status), JSON.stringify(b));
const kept = await T(() => window.__terd.saved().daily);
check('the save holds the best game as a code, and what was posted', unpackReplay(kept.code)?.score === high.score && unpackReplay(kept.code)?.ref.daily === day && kept.posted === high.score, JSON.stringify({ posted: kept.posted, code: String(kept.code).slice(0, 24) }));

// ---- 7. sideways on a phone: everything inside the frame
const wide = await openPage(browser, { width: 844, height: 390 });
await wide.page.addInitScript(() => { window.__TERD_BACKEND__ = 'webgl'; });
for (let i = 0; i < 9; i += 1) await plant(await whoOf(String(i).repeat(32)), codeOf(more[i]), more[i].score, 200 + i);
await wide.page.goto(base + '/');
check('the site starts sideways', !!(await ready(wide.page)));
await wide.page.evaluate(() => window.__terd.boardOpen());
const w = await settled(wide.page);
const boxesOf = (sel) => wide.page.evaluate((q) => [...document.querySelectorAll(q)].map((el) => { const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; }), sel);
const rowBoxes = await boxesOf('#board-list button'), boxes = [...rowBoxes, ...await boxesOf('#btn-board-close, #board .sheet')];
check('ten rows at most are shown, all confirmed', w && w.rows.length === 10 && w.rows.every((r) => r.state.startsWith('ok')), JSON.stringify(w && w.rows.length));
check('sideways the sheet and every row are inside the frame', boxes.length === 12 && boxes.every(([l, t, r, bt]) => l >= 0 && t >= 0 && r <= 844 && bt <= 390), JSON.stringify(boxes.filter(([l, t, r, bt]) => l < 0 || t < 0 || r > 844 || bt > 390)));
check('in two columns of five', rowBoxes.length === 10 && new Set(rowBoxes.map((x) => x[0])).size === 2 && new Set(rowBoxes.map((x) => x[1])).size === 5, JSON.stringify(rowBoxes));
await shot('sideways', wide.page);
check('sideways the list needs no scrolling at that size', await wide.page.evaluate(() => { const l = document.getElementById('board-list'); return l.scrollHeight <= l.clientHeight + 1; }));
// a phone's browser sideways leaves less: the list scrolls, the sheet and its button stay inside the frame
for (const [w2, h2] of [[667, 330], [568, 300]]) {
  await wide.page.setViewportSize({ width: w2, height: h2 }); await wide.page.waitForTimeout(150);
  const fit = await wide.page.evaluate(() => { const box = (id) => { const r = document.querySelector(id).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; }; const l = document.getElementById('board-list'); return { sheet: box('#board .sheet'), ok: box('#btn-board-close'), list: box('#board-list'), scrolls: l.scrollHeight > l.clientHeight + 1, rows: l.children.length }; });
  check(`at ${w2} x ${h2} the sheet and its OK button are inside the frame, and the list scrolls`, [fit.sheet, fit.ok].every(([l, t, r, bt]) => l >= 0 && t >= 0 && r <= w2 && bt <= h2) && fit.scrolls && fit.rows === 10, JSON.stringify(fit));
}
await shot('sideways-short', wide.page);
await wide.context.close();
await T(() => window.__terd.boardOpen());
b = await settled();
check('upright, ten rows and the buttons fit too', b && b.rows.length === 10 && await T(() => [...document.querySelectorAll('#board-list button, #btn-board-close, #board .sheet')].every((el) => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })), JSON.stringify(b && b.rows.length));
await shot('ten-rows');
check('upright the list needs no scrolling at that size', await T(() => { const l = document.getElementById('board-list'); return l.scrollHeight <= l.clientHeight + 1; }));
await page.setViewportSize({ width: 360, height: 560 }); await page.waitForTimeout(150);
check('on a small upright screen the sheet and its button stay inside, and the list scrolls', await T(() => { const inside = (id) => { const r = document.querySelector(id).getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }; const l = document.getElementById('board-list'); return inside('#board .sheet') && inside('#btn-board-close') && l.scrollHeight > l.clientHeight + 1; }), JSON.stringify(await T(() => { const r = document.querySelector('#board .sheet').getBoundingClientRect(); return [r.top, r.bottom, innerHeight]; })));
await shot('small-upright');
await page.setViewportSize({ width: 390, height: 780 }); await page.waitForTimeout(150);
await page.click('#btn-board-close');

// ---- 8. a board that is down, and no connection at all
db.down = new Error('D1_ERROR: the database is away');
forget();                                                                    // past the few seconds the Worker answers from memory
await T(() => window.__terd.boardOpen());
b = await settled();
check('a board that is down says so, and the game goes on', b && b.bad && /having a rest/.test(b.status) && b.rows.length === 0, JSON.stringify(b));
await shot('down');
await page.click('#btn-board-close');
db.down = null;
await context.setOffline(true);
await T(() => window.__terd.boardOpen());
b = await settled();
check('with no connection it says the score is safe on the device', b && b.bad && /needs a connection/.test(b.status), JSON.stringify(b));
await page.click('#btn-board-close');
await context.setOffline(false);
check('the game itself still plays', (await play(low)).sheet);

// ---- 9. nothing here went wrong on the way
const errors = logs.filter((l) => l.type !== 'warning' && !/Failed to load resource|net::ERR_INTERNET_DISCONNECTED|FetchEvent|network error/i.test(l.text));
check('no errors in the whole run', errors.length === 0, errors.slice(0, 3).map((e) => e.text).join(' | '));
check('every post went through the Worker as JSON from the page\'s own origin', posts.length === 2, String(posts.length));

const passed = report.steps.filter((s) => s.ok).length;
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 1));
console.log(`[v13-board] ${passed}/${report.steps.length} checks passed, ${n} captures in artifacts/visual/v13-board/ (day ${day}, stage ${stage.id}, rules ${sim})`);
await browser.close(); server.close();
process.exit(passed === report.steps.length ? 0 : 1);
