#!/usr/bin/env node
// A look at the live site from a clean browser, which leaves nothing behind:
//   node tools/live-look.mjs [https://terds.ruv.io]
// Twice: as an ordinary browser tab, and as a page that is told what an iPhone's Home Screen app is told (a view the
// size of the screen, a page 62 points shorter, see web/fill.js). Each time it starts the game, wins the first level
// with its stored throws, and looks at the stars, the Settings line and the height of the page. It reads today's
// board and posts nothing. A proxy named in HTTPS_PROXY is used. Captures go to artifacts/visual/v14-live/.
import fs from 'node:fs'; import path from 'node:path';
import { chromium } from 'playwright-core';
import { chromeArgs, ROOT } from './lib/browser.mjs';
import { dayNumber } from '../web/src/levels/endless.js';

const site = (process.argv[2] || 'https://terds.ruv.io').replace(/\/+$/, '');
const outDir = path.join(ROOT, 'artifacts/visual/v14-live');
fs.rmSync(outDir, { recursive: true, force: true }); fs.mkdirSync(outDir, { recursive: true });
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: chromeArgs('webgl'), ...(proxy ? { proxy: { server: proxy } } : {}) });
const steps = [], check = (name, ok, info = '') => { steps.push({ name, ok: !!ok }); console.log(ok ? '  ok  ' : '  FAIL', name, ok ? '' : (typeof info === 'string' ? info : JSON.stringify(info)).slice(0, 400)); };
let n = 0, release = null, build = null;

async function visit(tag, phone) {
  const context = await browser.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 1, hasTouch: true });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript((phone) => {
    globalThis.__TERD_TEST__ = true; globalThis.__TERD_BACKEND__ = 'webgl';
    if (!phone) return;
    Object.defineProperty(navigator, 'standalone', { get: () => true });
    Object.defineProperty(globalThis.screen, 'width', { get: () => 402 }); Object.defineProperty(globalThis.screen, 'height', { get: () => 874 });
    Object.defineProperty(globalThis, 'innerHeight', { get: () => 812 });
    const style = document.createElement('style'); style.textContent = ':root{--edge-t:62px!important;--edge-b:34px!important}';
    const head = new MutationObserver(() => { if (document.head) { document.head.appendChild(style); head.disconnect(); } });
    head.observe(document, { childList: true, subtree: true });                 // in place before the page's first script decides
  }, phone);
  const until = async (fn, ms) => { const t0 = Date.now(); for (;;) { try { const v = await page.evaluate(fn); if (v) return v; } catch { /* loading */ } if (Date.now() - t0 > ms) return null; await page.waitForTimeout(200); } };
  await page.goto(site + '/', { timeout: 120000 });
  build = await until(async () => { if (!globalThis.__terd) return null; await globalThis.__terd.ready; return globalThis.terdSite && globalThis.terdSite.build; }, 180000);
  check(`${tag}: the live site starts`, !!build, build);
  release = await page.evaluate(async () => (await fetch('./', { method: 'HEAD', cache: 'no-store' })).headers.get('x-terds-release'));
  await page.waitForFunction(() => { const f = globalThis.terdFill.state(); return f.sure || (!f.on && performance.now() > 1400); }, null, { timeout: 20000 });
  const look = () => page.evaluate(() => {
    const seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !el.closest('[hidden]'); };
    const stars = [...document.querySelectorAll('img.star')].filter(seen), press = [...document.querySelectorAll('#app button, #app .tile, #app .sheet, #hint')].filter(seen);
    const fill = globalThis.terdFill ? globalThis.terdFill.state() : null, info = document.getElementById('screen-info');
    return { fill, info: info && !info.hidden ? info.textContent : null, app: Math.round(document.getElementById('app').getBoundingClientRect().height), lowest: press.length ? Math.max(...press.map((el) => el.getBoundingClientRect().bottom)) : 0,
      stars: { n: stars.length, drawn: stars.filter((s) => s.complete && s.naturalWidth > 0).length, lit: stars.filter((s) => s.classList.contains('on')).length, old: document.querySelectorAll('use[href="#i-star"], #i-star').length } };
  });
  let s = await look();
  if (phone) {
    check(`${tag}: the page is as tall as the screen, decided once`, s.fill && s.fill.on && s.fill.sure && s.fill.gap === 62 && s.fill.fills === 1 && s.app === 874, s.fill);
    check(`${tag}: Settings says so`, s.info === `Screen 402 x 874, page 402 x 812, edges 62 0 34 0. Home Screen app: filled 62 more, and the page does not scroll. Build ${build}.`, s.info);
  } else {
    check(`${tag}: an ordinary tab is left alone`, s.fill && !s.fill.on && s.fill.why === 'tab' && s.app === 874, s.fill);
    check(`${tag}: Settings says what it measured`, /^Screen \d+ x \d+, page 402 x 874, edges 0 0 0 0\. Browser: a browser tab\. Build [0-9a-f]{12}\.$/.test(s.info || ''), s.info);
  }
  const result = await page.evaluate(() => { globalThis.__terd.goto(0); globalThis.__terd.skipIntro(); globalThis.__terd.replay(globalThis.__terd.solution()); globalThis.__terd.frame(460); return globalThis.__terd.state().result; });
  await page.waitForTimeout(1800);
  await page.evaluate(() => globalThis.__terd.frame(30)); await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(outDir, `${String(++n).padStart(2, '0')}-${tag}-result.png`) });
  s = await look();
  check(`${tag}: the first level is won, and its stars are pictures that loaded`, result && result.won && s.stars.n === 6 && s.stars.drawn === 6 && s.stars.lit === result.stars * 2 && s.stars.old === 0, { result, stars: s.stars });
  if (phone) check(`${tag}: nothing that can be pressed is in the added part`, s.lowest <= 812.5, s.lowest);
  const board = await page.evaluate(async (day) => { const b = globalThis.__terd.board(); const r = await fetch(`./api/daily?day=${day}&sim=${b.sim}`, { cache: 'no-store' }); return { status: r.status, body: await r.json(), sim: b.sim }; }, dayNumber(new Date()));
  check(`${tag}: today's board answers`, board.status === 200 && board.body.ok === true && Array.isArray(board.body.rows), board);
  check(`${tag}: no errors (${errors.length})`, errors.length === 0, errors.join(' | '));
  await context.close();
}
await visit('tab', false);
await visit('iphone-numbers', true);
await browser.close();
const failed = steps.filter((s) => !s.ok).length;
console.log(`live look at ${site}: ${steps.length - failed}/${steps.length} checks, build ${build}, release ${release}; captures in artifacts/visual/v14-live/`);
process.exit(failed ? 1 : 0);
