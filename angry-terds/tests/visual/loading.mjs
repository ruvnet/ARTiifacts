#!/usr/bin/env node
// The loading screen and the loading order, on a throttled connection and with files that go missing.
//   node tests/visual/loading.mjs      captures and report.json in artifacts/visual/v5-loading/
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http';
import { launch, ROOT } from '../../tools/lib/browser.mjs';
import { LEVELS, STAGES } from '../../web/src/levels/levels.js';
import { endlessStage } from '../../web/src/levels/endless.js';
import { needs } from '../../web/src/levels/needs.js';

const dir = path.join(process.env.TERD_ROOT || ROOT, 'dist'), outDir = path.join(ROOT, 'artifacts/visual/v5-loading');   // TERD_ROOT: a staged copy of a build
fs.rmSync(outDir, { recursive: true, force: true }); fs.mkdirSync(outDir, { recursive: true });
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.webp': 'image/webp', '.mp3': 'audio/mpeg' };
let broken = null; const asked = [];
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).slice(1) || 'index.html', file = path.join(dir, rel);
  asked.push(rel);
  if ((broken && broken(rel)) || !fs.existsSync(file)) { res.writeHead(rel === 'favicon.ico' ? 204 : 503).end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)], 'cache-control': 'no-store' }); fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}/index.html`, browser = await launch('webgl');
const report = { tag: 'v5-loading', viewport: [390, 780], backend: 'webgl', steps: [], shots: [], consoleErrors: [] };
const check = (name, ok, info = '') => { report.steps.push({ name, ok: !!ok, info }); if (!ok) console.log('  FAIL', name, info); };
let n = 0;
async function open({ kbps = 0, w = 390, h = 780, save = null, reduced = 'no-preference', hot = null, bench = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, reducedMotion: reduced }), page = await ctx.newPage(), errors = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/503|Failed to load resource/.test(m.text())) errors.push(m.text()); }); page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript((save) => { globalThis.__TERD_BACKEND__ = 'webgl'; if (save) localStorage.setItem('angry-terds-save-v2', JSON.stringify(save)); }, save);
  // what a reload hands back to the page, what the Workshop kept, and a count of the frames in which the loading
  // screen is gone (or going) while neither a stage nor the Workshop is there yet
  if (hot) await page.addInitScript(([hot, bench]) => {
    globalThis.claude = { hot: { ready: (cb) => cb(hot), snapshot() {} } };
    if (bench) localStorage.setItem('angry-terds-shop-v1', JSON.stringify(bench));
    globalThis.__early = 0;
    const tick = () => {
      const l = document.getElementById('loader'), hud = document.getElementById('hud'), ed = document.getElementById('editor');
      if (l && hud && ed && (l.hidden || l.classList.contains('bye')) && hud.hidden && ed.hidden) globalThis.__early += 1;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, [hot, bench]);
  if (kbps) { const c = await ctx.newCDPSession(page); await c.send('Network.enable'); await c.send('Network.emulateNetworkConditions', { offline: false, latency: 60, downloadThroughput: kbps * 125, uploadThroughput: 1e5 }); }
  asked.length = 0;
  await page.goto(origin, { waitUntil: 'commit' });
  return { page, errors, shot: async (name) => { const f = `${String(++n).padStart(2, '0')}-${name}.png`; fs.writeFileSync(path.join(outDir, f), await page.screenshot()); report.shots.push(f); }, close: () => ctx.close() };
}
const look = (page) => page.evaluate(() => { const l = document.getElementById('loader'); return { shown: !l.hidden, cls: l.className, pct: parseInt(document.getElementById('ld-pct').textContent, 10), play: document.getElementById('btn-play')?.disabled === false, hud: !document.getElementById('hud')?.hidden, what: document.getElementById('ld-what').textContent }; });
const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 60000 });
const beaten = (n) => ({ v: 2, open: LEVELS[n].id, levels: Object.fromEntries(LEVELS.slice(0, n).map((l) => [l.id, [3, 30000, 0, 0, 0, 0]])), sound: true, music: true, haptics: true, tutorial: 1 });

{ // a slow first visit
  const v = await open({ kbps: 4000 });
  await v.page.waitForSelector('#ld-pct'); const first = await look(v.page); await v.page.waitForTimeout(250); await v.shot('first-moment');
  check('the loading screen is up before the game has arrived', first.shown && !first.play && first.pct < 30, JSON.stringify(first));
  const seen = [first.pct]; for (let i = 0; i < 80; i++) { const s = await look(v.page); if (!s.shown || s.cls.includes('bye')) break; seen.push(s.pct); if (i === 9) await v.shot('half-way'); await v.page.waitForTimeout(110); }
  check('the bar moves in many small steps and never back', new Set(seen).size >= 10 && seen.every((p, i) => !i || p >= seen[i - 1]), seen.join(' '));
  await until(v.page, () => document.getElementById('loader')?.hidden); await v.shot('title');
  const s = await look(v.page); check('it clears onto a title that can be played', s.play && !s.shown);
  const firstWorld = asked.findIndex((f) => /^art\/plate_/.test(f)), before = asked.slice(0, firstWorld);
  check('only the title\'s own files are fetched before it', firstWorld > 0 && !before.some((f) => /^audio|cliff|monkey_body|cabin|wheel|king/.test(f)) && before.length < 45, `${before.length} files`);
  check('the pictures inside the loading screen are not downloaded again', !asked.some((f) => ['art/logo.webp', 'art/poop.webp', 'art/potty_a.webp', 'art/splat_runs.webp'].includes(f)));
  check('no errors', v.errors.length === 0, v.errors.join(' | ')); await v.close();
}
{ // PLAY before the world is there: the loading window opens over the title, then the level starts
  const v = await open({ kbps: 2500 });
  await until(v.page, () => document.getElementById('btn-play')?.disabled === false); await v.page.evaluate(() => document.getElementById('btn-play').click());
  await v.page.waitForTimeout(450); const s = await look(v.page); await v.shot('level-window');
  check('an impatient PLAY opens the loading window for that level', s.shown && s.cls.includes('over') && (await v.page.textContent('#ld-title')) === 'Level 1', JSON.stringify(s));
  await until(v.page, () => document.getElementById('loader')?.hidden && !document.getElementById('hud')?.hidden); await v.shot('level-1');
  check('then the level is there, without errors', v.errors.length === 0, v.errors.join(' | ')); await v.close();
}
for (const [w, i] of [[1, 10], [2, 20], [3, 30], [4, 40]]) { // someone who comes back further on: only that world is needed
  const v = await open({ save: beaten(i) });
  await until(v.page, () => document.getElementById('btn-play')?.disabled === false); await v.page.evaluate(() => document.getElementById('btn-play').click());
  await until(v.page, () => document.getElementById('loader')?.hidden && !document.getElementById('hud')?.hidden);
  const first = asked.findIndex((f) => /art\/plate_\d/.test(f));
  check(`a player in world ${w + 1} gets world ${w + 1} first`, asked[first] === `art/plate_${w}.webp`, asked[first]);
  await v.page.waitForTimeout(500); check(`world ${w + 1}: no errors`, v.errors.length === 0, v.errors.slice(0, 3).join(' | ')); await v.close();
}
{ // a stage must get by with the groups it asked for: every other picture is refused
  const stages = [...['w1-1', 'w1-6', 'w1-7', 'w2-4', 'w2-9', 'w3-1', 'w4-9', 'w5-1', 'w5-7', 'w5-9'].map((id) => [0, id]), [1, 'w1-10'], [2, 'w1-5'], [2, 'w3-2'], [1, 'w5-6'], [2, 'w5-5']].map(([mode, id]) => { const i = LEVELS.findIndex((l) => l.id === id); return { stage: STAGES[mode][i], go: `__terd.goto(${i}, ${mode})` }; });
  for (const n of [6, 13, 16, 22]) stages.push({ stage: endlessStage(3, n), go: `__terd.endless({ seed: 3, n: ${n}, hearts: 3, score: 0 })` });
  // a King's plunger and the guards he calls are drawn long after the stage has started
  for (const [id, throwIt] of [['w3-10', '__terd.fire(48, 0.5)'], ['w4-10', '__terd.fire(34, 0.72)'], ['w5-10', '__terd.fire(40, 0.95)']]) { const i = LEVELS.findIndex((l) => l.id === id); stages.push({ stage: STAGES[0][i], go: `__terd.goto(${i}, 0)`, then: `__terd.skipIntro(); ${throwIt}`, wait: 4200 }); }
  const files = JSON.parse(fs.readFileSync(path.join(dir, 'index.html'), 'utf8').match(/const FILES = (\{.*?\});/s)[1]), wrong = [];
  for (const { stage, go, then, wait } of stages) {
    const allowed = new Set(['start', ...needs(stage)].flatMap((g) => files[g].map(([p]) => p)));
    broken = (f) => f.startsWith('art/') && !allowed.has(f);
    const v = await open(); await until(v.page, () => document.getElementById('btn-play')?.disabled === false); await v.page.evaluate(go);
    await v.page.waitForFunction(() => document.getElementById('loader')?.hidden && !document.getElementById('hud')?.hidden, null, { timeout: 15000 }).catch(() => v.errors.push('never started')); await v.page.waitForTimeout(900);
    if (then) { await v.page.evaluate(then); await v.page.waitForTimeout(wait); }
    if (v.errors.length) wrong.push(`${stage.id}: ${v.errors[0]}`); await v.close();
  }
  broken = null; check(`${stages.length} different stages draw nothing outside the picture groups they asked for`, wrong.length === 0, wrong.join(' | '));
}
{ // files that fail
  broken = (f) => f === 'art/title_bg.webp'; const v = await open();
  await until(v.page, () => document.getElementById('loader')?.classList.contains('stuck')); await v.page.waitForTimeout(200); await v.shot('blocked');
  check('a picture that will not come: the screen says so and offers to try again', await v.page.isVisible('#ld-again') && asked.filter((f) => f === 'art/title_bg.webp').length === 3, (await look(v.page)).what);
  broken = null; await v.page.click('#ld-again'); await until(v.page, () => document.getElementById('btn-play')?.disabled === false && document.getElementById('loader')?.hidden);
  check('trying again works without a reload', true); await v.close();
  let count = 0; broken = (f) => f === 'core.wasm' && count++ < 2; const u = await open();
  await until(u.page, () => document.getElementById('btn-play')?.disabled === false); check('the physics core is asked for again on its own when it fails twice', count === 3, String(count)); broken = null; await u.close();
}
{ // a republish reloads the page under the player: the loading screen stays until they are back where they were
  const v = await open({ kbps: 2500, hot: { save: beaten(12), screen: 'play', kind: 'level', level: 12, id: 'w2-3', mode: 0 } });
  await until(v.page, () => document.getElementById('loader')?.hidden && !document.getElementById('hud')?.hidden);
  check('a reload during a level comes back into that level', (await v.page.textContent('#lvl-num')) === 'LEVEL 13' && await v.page.isHidden('#title'), await v.page.textContent('#lvl-num'));
  check('and the loading screen does not let go before the level is there', (await v.page.evaluate(() => globalThis.__early)) === 0, String(await v.page.evaluate(() => globalThis.__early)));
  await v.shot('reloaded-level'); check('reload into a level: no errors', v.errors.length === 0, v.errors.join(' | ')); await v.close();
  const bench = { build: { world: 2, ground: 0, twist: 1, ammo: [0, 4], pieces: [{ t: 0, x: 0.9, y: 0, v: 2 }, { t: 7, x: 0.9, y: 0.9, v: 0 }] }, proof: null, name: 'Left On The Bench' };
  const u = await open({ kbps: 2500, hot: { save: beaten(3), screen: 'build', kind: 'custom', level: -1, mode: 0 }, bench });
  await until(u.page, () => document.getElementById('loader')?.hidden && !document.getElementById('editor')?.hidden);
  check('a reload in the Workshop comes back to the bench as it was left', (await u.page.textContent('#ed-name')) === 'Left On The Bench' && (await u.page.evaluate(() => window.__terd.bench().build.pieces.length)) === 2, await u.page.textContent('#ed-name'));
  check('and the loading screen holds until the Workshop is there', (await u.page.evaluate(() => globalThis.__early)) === 0, String(await u.page.evaluate(() => globalThis.__early)));
  await u.page.waitForTimeout(400); await u.shot('reloaded-workshop'); check('reload into the Workshop: no errors', u.errors.length === 0, u.errors.join(' | ')); await u.close();
  const t = await open({ kbps: 2500, hot: { save: beaten(3), screen: 'title', kind: 'watch', level: -1, mode: 0 } });
  await until(t.page, () => document.getElementById('loader')?.hidden && document.getElementById('btn-play')?.disabled === false);
  check('a reload anywhere else comes back to the title', !(await t.page.isHidden('#title')) && (await t.page.isHidden('#hud')) && t.errors.length === 0, t.errors.join(' | ')); await t.close();
}
{ // wide screen and reduced motion
  const v = await open({ kbps: 4000, w: 844, h: 390 }); await v.page.waitForSelector('#ld-pct'); await v.page.waitForTimeout(500); await v.shot('wide'); await v.close();
  const c = await open({ reduced: 'reduce' }); await c.page.waitForSelector('#ld-pct');
  check('reduced motion: nothing on the loading screen animates', await c.page.evaluate(() => [...document.querySelectorAll('#loader *')].every((e) => getComputedStyle(e).animationName === 'none')));
  await until(c.page, () => document.getElementById('btn-play')?.disabled === false && document.getElementById('loader')?.hidden); await c.close();
}
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 1));
console.log(`[v5-loading] ${report.steps.filter((s) => s.ok).length}/${report.steps.length} checks passed, ${report.shots.length} captures`);
await browser.close(); server.close();
process.exitCode = report.steps.every((s) => s.ok) ? 0 : 1;
