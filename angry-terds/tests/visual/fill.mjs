#!/usr/bin/env node
// Filling the screen of an iPhone Home Screen app (web/fill.js), and the stars as plain pictures, in real browsers.
//   node tests/visual/fill.mjs      captures and report.json in artifacts/visual/v14-fill/
// No browser here reproduces what iOS does (a page 62 points shorter than the view it is drawn in), so the page is
// told it: the view is the size of the screen, and the screen, the insets and the page's height are those an
// iPhone 16 Pro reports. The height ANSWERS, as the iPhone's did: once the document is made taller, the page reads
// taller, and says so with a resize event. (The first version of this suite held the height still. The script it
// passed made an iPhone flicker.) A second device keeps reading short, whatever is done.
// What this covers: the fill is decided once and holds still; the layout once filled; that a view which really is
// short gets its own height back. What it cannot cover: whether iOS draws the added part.
// Where a WebKit build is installed the iPhone case runs in it as well (the engine of iPhones).
import fs from 'node:fs'; import path from 'node:path';
import { launch, startServer, ROOT } from '../../tools/lib/browser.mjs';

const outDir = path.join(ROOT, 'artifacts/visual/v14-fill');
fs.rmSync(outDir, { recursive: true, force: true }); fs.mkdirSync(outDir, { recursive: true });
const srv = await startServer(), url = srv.origin + '/dist/index.html';
const report = { tag: 'v14-fill', backend: 'webgl', webkit: false, steps: [], shots: [], consoleErrors: [] };
const check = (name, ok, info = '') => { report.steps.push({ name, ok: !!ok, info: typeof info === 'string' ? info : JSON.stringify(info) }); if (!ok) console.log('  FAIL', name, typeof info === 'string' ? info : JSON.stringify(info)); };
let n = 0;

/**
 * A page that is told what an iPhone tells it. `view`: the real size of the view. `claim`: the height the page
 * reads before anything is done to it. `reads`: 'follows' (once the document is taller, the page reads as much of
 * it as the view shows: the iPhone) or 'stays' (it reads `claim` whatever is done).
 */
async function open(browser, { view, claim = null, reads = 'follows', screen = [402, 874], edges = [0, 0, 0, 0], app = true, seen = false, site = true, dpr = 1 }) {
  const ctx = await browser.newContext({ viewport: { width: view[0], height: view[1] }, deviceScaleFactor: dpr, hasTouch: true }), page = await ctx.newPage(), errors = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  await page.addInitScript(([claim, screen, edges, app, seen, site, reads, viewH]) => {
    globalThis.__TERD_TEST__ = true; globalThis.__TERD_BACKEND__ = 'webgl';
    if (app) Object.defineProperty(navigator, 'standalone', { get: () => true });
    Object.defineProperty(globalThis.screen, 'width', { get: () => screen[0] }); Object.defineProperty(globalThis.screen, 'height', { get: () => screen[1] });
    // The device's answer. It comes a moment after the document changed, with a resize event, as on the phone.
    globalThis.__fill = { changes: 0, reads: claim };
    if (claim) Object.defineProperty(globalThis, 'innerHeight', { get: () => globalThis.__fill.reads });
    let was = false;
    new MutationObserver(() => {                                            // watches the whole document: its root element does not exist yet
      const root = document.documentElement, on = !!root && root.classList.contains('fill');
      if (on === was) return;
      was = on; globalThis.__fill.changes += 1;
      if (!claim || reads !== 'follows') return;
      setTimeout(() => { globalThis.__fill.reads = root.classList.contains('fill') ? Math.min(viewH, parseFloat(root.style.getPropertyValue('--fill-h')) || claim) : claim; dispatchEvent(new Event('resize')); }, 30);
    }).observe(document, { attributes: true, subtree: true, attributeFilter: ['class'] });
    if (seen) localStorage.setItem('angry-terds-top', '1');
    if (site) globalThis.terdSite = { build: 'filltest0000', sizes: {} };   // the site's start script is what makes Settings show the screen line
    // the insets, in place before the page's first script runs: it decides at its first look
    const style = document.createElement('style');
    style.textContent = `:root{--edge-t:${edges[0]}px!important;--edge-r:${edges[1]}px!important;--edge-b:${edges[2]}px!important;--edge-l:${edges[3]}px!important}`;
    const head = new MutationObserver(() => { if (document.head) { document.head.appendChild(style); head.disconnect(); } });
    head.observe(document, { childList: true, subtree: true });
  }, [claim, screen, edges, app, seen, site, reads, view[1]]);
  await page.goto(url);
  await page.evaluate(async () => { await globalThis.__terd.ready; });
  // until the script has its answer: all of it shows, or the page was asked to scroll, or it was never filled
  await page.waitForFunction(() => { const f = globalThis.terdFill.state(); return f.sure || (!f.on && performance.now() > 1400); }, null, { timeout: 20000 });
  await page.waitForTimeout(150);
  const shot = async (name) => { await page.evaluate(() => globalThis.__terd.frame(30)); await page.waitForTimeout(250); const f = `${String(++n).padStart(2, '0')}-${name}.png`, buf = await page.screenshot(); fs.writeFileSync(path.join(outDir, f), buf); report.shots.push(f); return buf; };
  /** What the page is: the fill state, the boxes that matter and the lowest edge of anything that can be pressed. */
  const look = () => page.evaluate(() => {
    const box = (el) => { const r = el.getBoundingClientRect(); return { top: Math.round(r.top * 10) / 10, bottom: Math.round(r.bottom * 10) / 10, h: Math.round(r.height * 10) / 10 }; };
    const seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[hidden]'); };
    const press = [...document.querySelectorAll('#app button, #app .tile, #app input, #app .sheet, #hint')].filter(seen);
    const stars = [...document.querySelectorAll('img.star')].filter(seen);
    const canvas = document.querySelector('#stage canvas');
    return {
      fill: globalThis.terdFill.state(), say: globalThis.terdFill.say(), cls: document.documentElement.className, scrollY: globalThis.scrollY, changes: globalThis.__fill.changes,
      app: box(document.getElementById('app')), canvas: canvas ? [canvas.clientWidth, canvas.clientHeight] : null,
      lowest: press.length ? Math.max(...press.map((el) => el.getBoundingClientRect().bottom)) : 0, pressable: press.length,
      highest: press.length ? Math.min(...press.map((el) => el.getBoundingClientRect().top)) : 0,
      body: getComputedStyle(document.body).backgroundColor, trayPad: getComputedStyle(document.getElementById('tray')).paddingBottom,
      stars: { n: stars.length, drawn: stars.filter((s) => s.complete && s.naturalWidth > 0).length, lit: stars.filter((s) => s.classList.contains('on')).length, old: document.querySelectorAll('use[href="#i-star"], #i-star, #star-img').length },
      info: (() => { const p = document.getElementById('screen-info'); return p.hidden ? null : p.textContent; })(),
    };
  });
  return { page, errors, shot, look, close: () => ctx.close() };
}
// how much a band of a capture varies: a flat band (nothing drawn there) is 0
async function spread(page, png, y0, y1) {
  return page.evaluate(async ([b64, y0, y1]) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const k = img.height / globalThis.terdFill.state().full || 1, d = g.getImageData(0, Math.round(y0 * k), img.width, Math.max(1, Math.round((y1 - y0) * k))).data;
    let lo = 255, hi = 0; for (let i = 0; i < d.length; i += 4) { const v = (d[i] + d[i + 1] + d[i + 2]) / 3; if (v < lo) lo = v; if (v > hi) hi = v; }
    return Math.round(hi - lo);
  }, [png.toString('base64'), y0, y1]);
}
const rgb = (hex) => { const v = parseInt(hex.slice(1), 16); return `rgb(${v >> 16}, ${(v >> 8) & 255}, ${v & 255})`; };
const win = (page) => page.evaluate(() => { globalThis.__terd.replay(globalThis.__terd.solution()); globalThis.__terd.frame(460); return globalThis.__terd.state().result; });

// ------------------------------------------------------------------ the iPhone case, in one engine
async function phone(browser, tag) {
  const t = (name) => `${tag}: ${name}`;
  const p = await open(browser, { view: [402, 874], claim: 812, edges: [62, 0, 34, 0] });
  let s = await p.look();
  check(t('a page 62 short of the screen, under a 62 point status bar, is filled'), s.fill.on && s.fill.gap === 62 && s.fill.full === 874 && s.cls.includes('fill'), s.fill);
  check(t('the page then read 874, and that was taken as the answer'), s.fill.sure && s.fill.shown && s.cls.includes('shown') && s.fill.seen.ih === 874, s.fill);
  check(t('the page was never asked to scroll'), s.scrollY === 0, s.scrollY);
  check(t('the game covers the whole screen'), s.app.top === 0 && s.app.bottom === 874 && s.canvas && s.canvas[1] === 874, { app: s.app, canvas: s.canvas });
  let png = await p.shot(`${tag}-title`);
  check(t('title: every button keeps out of the added part'), s.pressable >= 7 && s.lowest <= 812.5, { lowest: s.lowest, n: s.pressable });
  check(t('title: nothing sits under the status bar'), s.highest >= 62, s.highest);
  check(t('title: the picture is drawn in the added part'), (await spread(p.page, png, 814, 872)) > 12, await spread(p.page, png, 814, 872));
  check(t('title: the page\'s own colour is the water\'s, should iOS draw nothing there'), s.body === rgb('#2cc3c7'), s.body);
  check(t('Settings says what was measured, before and after'), s.info === 'Screen 402 x 874, page 402 x 812, 874 once filled, edges 62 0 34 0. Home Screen app: filled 62 more. Build filltest0000.', s.info);

  await p.page.evaluate(() => { globalThis.__terd.goto(0); globalThis.__terd.skipIntro(); });
  png = await p.shot(`${tag}-level`); s = await p.look();
  check(t('level: the tray and the hint keep out of the added part'), s.pressable >= 3 && s.lowest <= 812.5 && s.trayPad === '70px', { lowest: s.lowest, pad: s.trayPad });
  check(t('level: the pause button is below the status bar'), s.highest >= 62, s.highest);
  check(t('level: the scene is drawn in the added part'), (await spread(p.page, png, 814, 872)) > 12, await spread(p.page, png, 814, 872));
  check(t('level: the page shows the colour of the water under the tray'), s.body === rgb('#2e5f77'), s.body);
  check(t('level: three stars wait under the score, as pictures'), s.stars.n === 3 && s.stars.drawn === 3 && s.stars.lit === 0 && s.stars.old === 0, s.stars);

  const result = await win(p.page);
  await p.page.waitForTimeout(1600);
  await p.shot(`${tag}-result`); s = await p.look();
  check(t('result: the sheet keeps out of the added part'), s.lowest <= 812.5, s.lowest);
  check(t('result: the stars are pictures, and as many are lit as were won'), result && result.won && s.stars.n === 6 && s.stars.drawn === 6 && s.stars.lit === result.stars * 2, { stars: s.stars, won: result && result.stars });
  check(t('result: behind a sheet the page shows that colour dimmed'), s.body !== rgb('#2e5f77') && s.body !== rgb('#49d0ee'), s.body);

  await p.page.evaluate(() => { globalThis.__terd.goto(30); globalThis.__terd.skipIntro(); });
  await p.shot(`${tag}-world4`); s = await p.look();
  check(t('another world, another colour at its foot'), s.body === rgb('#774a39'), s.body);
  await p.page.evaluate(() => globalThis.__terd.levels());
  await p.shot(`${tag}-map`); s = await p.look();
  check(t('map: the buttons keep out of the added part'), s.pressable >= 5 && s.lowest <= 812.5, { lowest: s.lowest, n: s.pressable });
  check(t('map: stars on the stages are pictures'), s.stars.n >= 4 && s.stars.drawn === s.stars.n && s.stars.old === 0, s.stars);
  check(t('map: the page shows the map\'s own colour'), s.body === rgb('#258096'), s.body);
  // the flicker: on the phone the first version changed the page about 25 times a second, for as long as it was open
  await p.page.evaluate(() => { for (let i = 0; i < 12; i += 1) setTimeout(() => dispatchEvent(new Event(['resize', 'focus', 'pageshow'][i % 3])), i * 120); });
  await p.page.waitForTimeout(2600);
  s = await p.look();
  check(t('the fill was decided once: the page changed once, and held still through everything after'), s.changes === 1 && s.fill.on && s.fill.fills === 1 && !s.fill.frozen, { changes: s.changes, fill: s.fill });
  check(t(`no errors (${p.errors.length})`), p.errors.length === 0, p.errors.join(' | ')); report.consoleErrors.push(...p.errors);
  await p.close();
}

const chrome = await launch('webgl');
await phone(chrome, 'chrome');

// ------------------------------------------------------------------ a device that keeps reading short
{
  const p = await open(chrome, { view: [402, 874], claim: 812, reads: 'stays', edges: [62, 0, 34, 0] });
  let s = await p.look();
  check('a page that still reads 812 once filled: the fill stays, and the page was asked whether it scrolls', s.fill.on && s.fill.sure && !s.fill.shown && s.scrollY === 0 && s.fill.seen.ih === 812, s.fill);
  check('its controls keep out of the added part', s.pressable >= 7 && s.lowest <= 812.5 && s.app.bottom === 874, { lowest: s.lowest, app: s.app });
  check('Settings says so', s.info === 'Screen 402 x 874, page 402 x 812, edges 62 0 34 0. Home Screen app: filled 62 more, and the page does not scroll. Build filltest0000.', s.info);
  await p.page.evaluate(() => { globalThis.__terd.goto(0); globalThis.__terd.skipIntro(); });
  await p.shot('reserve-level'); s = await p.look();
  check('level: the tray and the hint keep out of it too', s.lowest <= 812.5 && s.trayPad === '70px', { lowest: s.lowest, pad: s.trayPad });
  await p.page.waitForTimeout(2200);                                        // past the second time it asks
  s = await p.look();
  check('and it holds still', s.changes === 1 && s.fill.on && s.scrollY === 0, { changes: s.changes, y: s.scrollY });
  check(`no errors (${p.errors.length})`, p.errors.length === 0, p.errors.join(' | ')); report.consoleErrors.push(...p.errors);
  await p.close();
}

// ------------------------------------------------------------------ sideways
{
  const side = { view: [874, 402], claim: 343, edges: [0, 59, 21, 59] };
  let p = await open(chrome, { ...side, seen: true });
  let s = await p.look();
  check('sideways, 59 short, seen upright before: filled, and all of it shows', s.fill.on && s.fill.gap === 59 && s.fill.full === 402 && s.fill.shown && s.app.bottom === 402, s.fill);
  await p.page.evaluate(() => { globalThis.__terd.goto(0); globalThis.__terd.skipIntro(); });
  await p.shot('side-level'); s = await p.look();
  check('sideways: the tray keeps out of the added part', s.lowest <= 343.5 && s.trayPad === '67px', { lowest: s.lowest, pad: s.trayPad });
  await win(p.page); await p.page.waitForTimeout(1600);
  await p.shot('side-result'); s = await p.look();
  check('sideways: the result sheet fits what is left', s.lowest <= 343.5 && s.highest >= 0 && s.changes === 1, { lowest: s.lowest, highest: s.highest, changes: s.changes });
  check(`sideways: no errors (${p.errors.length})`, p.errors.length === 0, p.errors.join(' | ')); report.consoleErrors.push(...p.errors);
  await p.close();
  p = await open(chrome, side);
  s = await p.look();
  check('sideways, never seen upright: left alone, and Settings says why', !s.fill.on && s.fill.why === 'end' && s.changes === 0 && s.app.bottom === 402 && /which end is short is not known yet\. Build filltest0000\.$/.test(s.info || ''), { fill: s.fill, info: s.info });
  await p.close();
}

// ------------------------------------------------------------------ a view that really is short
{
  const p = await open(chrome, { view: [402, 812], claim: 812, reads: 'stays', edges: [62, 0, 34, 0] });    // the same numbers, but the view ends where the page does
  let s = await p.look();
  check('a view that really is 812 tall: the taller page scrolled, so it went back', !s.fill.on && s.fill.why === 'scrolls' && !s.cls.includes('fill'), s.fill);
  check('once on, once off, and not tried again', s.changes === 2, s.changes);
  check('and it is where it was: 812 tall, not scrolled', s.app.bottom === 812 && s.scrollY === 0 && s.canvas[1] === 812, { app: s.app, y: s.scrollY });
  check('Settings says so', /Home Screen app: the page scrolls when made taller\. Build filltest0000\.$/.test(s.info || ''), s.info);
  await p.page.evaluate(() => { globalThis.__terd.goto(0); globalThis.__terd.skipIntro(); });
  await p.shot('short-level'); s = await p.look();
  check('its layout is the ordinary one', s.trayPad === '42px' && s.lowest <= 812.5 && s.body === rgb('#49d0ee') && s.changes === 2, { pad: s.trayPad, lowest: s.lowest, body: s.body, changes: s.changes });
  check(`no errors (${p.errors.length})`, p.errors.length === 0, p.errors.join(' | ')); report.consoleErrors.push(...p.errors);
  await p.close();
}

// ------------------------------------------------------------------ everything that is not a Home Screen app
{
  let p = await open(chrome, { view: [402, 874], claim: 812, edges: [62, 0, 34, 0], app: false });
  let s = await p.look();
  check('a browser tab with the same numbers is never touched', !s.fill.on && s.fill.why === 'tab' && s.cls === '' && s.changes === 0 && s.body === rgb('#49d0ee'), { fill: s.fill, cls: s.cls });
  check('on the site, Settings still says what it measured', /^Screen 402 x 874, page 402 x 812, edges 62 0 34 0\. Browser: a browser tab\. Build filltest0000\.$/.test(s.info || ''), s.info);
  await p.close();
  p = await open(chrome, { view: [390, 780], screen: [390, 780], app: false, site: false });
  s = await p.look();
  check('inside Claude there is no such line, and nothing is touched', s.info === null && !s.fill.on && s.cls === '', { info: s.info, cls: s.cls });
  await p.page.evaluate(() => { globalThis.__terd.goto(0); globalThis.__terd.skipIntro(); });
  const result = await win(p.page); await p.page.waitForTimeout(1600);
  await p.shot('plain-result'); s = await p.look();
  check('the stars are pictures there too', result.won && s.stars.n === 6 && s.stars.drawn === 6 && s.stars.lit === result.stars * 2 && s.stars.old === 0, s.stars);
  await p.page.evaluate(() => globalThis.__terd.menu());
  await p.page.click('#btn-trophy'); await p.page.waitForTimeout(300);
  s = await p.look();
  check('and in the trophy list', s.stars.n >= 5 && s.stars.drawn === s.stars.n, s.stars);
  check(`no errors (${p.errors.length})`, p.errors.length === 0, p.errors.join(' | ')); report.consoleErrors.push(...p.errors);
  await p.close();
}
await chrome.close();

// ------------------------------------------------------------------ the iPhone case again in WebKit, where there is one
try {
  const { webkit } = await import('playwright-core');
  const wk = await webkit.launch();
  report.webkit = true;
  await phone(wk, 'webkit');
  await wk.close();
} catch (e) {
  if (report.webkit) throw e;
  console.log('  (no WebKit build here: the iPhone case ran in Chrome only)');
}

const failed = report.steps.filter((s) => !s.ok);
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 1));
console.log(`fill: ${report.steps.length - failed.length}/${report.steps.length} checks, ${report.shots.length} captures in artifacts/visual/v14-fill/${report.webkit ? ', WebKit too' : ''}`);
srv.close && srv.close();
process.exit(failed.length ? 1 : 0);
