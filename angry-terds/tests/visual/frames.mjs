#!/usr/bin/env node
// The title screen in frames of every size: a profile card, a small window, phones and tablets both ways, a desktop.
// At each size the buttons must be inside the frame, apart from each other, their words inside their faces, and the
// menu as large as its box allows (see rules.titleLayout and ui.fitMenu).
//   node tests/visual/frames.mjs [--tag v12-frames]      captures and report.json in artifacts/visual/<tag>/
import fs from 'node:fs'; import path from 'node:path';
import { startServer, launch, openPage, errorsOf, ROOT } from '../../tools/lib/browser.mjs';

const arg = (name, def) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : def; };
const tag = arg('tag', 'v12-frames'), outDir = path.join(ROOT, 'artifacts/visual', tag);
fs.rmSync(outDir, { recursive: true, force: true }); fs.mkdirSync(outDir, { recursive: true });

// [width, height, what it stands for]. Every size is tried twice: with the usual buttons, and with DECREE beside
// BUILD and CODE, as where Claude is there to write decrees (three in a row is the tightest fit).
const FRAMES = [
  [367, 245, 'the profile card on a phone'], [300, 200, 'a smaller card'], [240, 160, 'a thumbnail'], [480, 320, 'a small window'], [600, 400, 'a card on a desktop'],
  [320, 320, 'a square frame'], [400, 400, 'a square frame'], [245, 367, 'an upright card'], [200, 300, 'an upright thumbnail'],
  [320, 568, 'a small phone'], [360, 640, 'a phone'], [390, 780, 'a phone'], [430, 932, 'a large phone'],
  [568, 320, 'a small phone held sideways'], [667, 375, 'a phone held sideways'], [844, 390, 'a phone held sideways'],
  [768, 1024, 'a tablet'], [1024, 768, 'a tablet held sideways'], [1280, 800, 'a laptop'], [1920, 1080, 'a desktop']
];
const FULL = new Set(['360x640', '390x780', '430x932', '844x390', '1280x800', '1920x1080']);   // where nothing is scaled down

const srv = await startServer(), browser = await launch('webgl');
const report = { tag, backend: 'webgl', frames: [], steps: [], consoleErrors: [] };
const check = (name, ok, info = '') => { report.steps.push({ name, ok: !!ok, info }); if (!ok) console.log('  FAIL', name, info); };

for (const [W, H, what] of FRAMES) for (const three of [false, true]) {
  const id = `${W}x${H}${three ? '+decree' : ''}`;
  const { page, logs } = await openPage(browser, { width: W, height: H, dpr: 1, touch: false });
  await page.addInitScript(() => { window.__TERD_BACKEND__ = 'webgl'; });
  await page.goto(srv.origin + '/dist/index.html');
  await page.evaluate(async () => { try { return await window.__terd.ready; } catch (e) { return String(e.stack || e); } });
  if (three) await page.evaluate(() => { document.getElementById('btn-decree').hidden = false; });
  await page.waitForTimeout(2600);                                        // the buttons pop in one after the other
  const m = await page.evaluate(() => {
    const title = document.getElementById('title'), box = title.querySelector('.menu'), inner = title.querySelector('.menu-in');
    const R = (r) => [r.left, r.top, r.right, r.bottom].map((v) => Math.round(v * 10) / 10);
    const btns = [...inner.querySelectorAll('button:not([hidden])')].map((el) => ({ id: el.id, r: el.getBoundingClientRect(), face: el.querySelector('.face'), label: el.querySelector('b'), small: el.querySelector('small') }));
    const out = btns.filter(({ r }) => r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5).map((b) => b.id);
    const over = [];
    for (let i = 0; i < btns.length; i++) for (let j = i + 1; j < btns.length; j++) {
      const a = btns[i].r, c = btns[j].r;
      if (a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1) over.push(btns[i].id + '+' + btns[j].id);
    }
    const wider = (el, face) => el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > face.getBoundingClientRect().width + 0.5;
    const spill = btns.filter(({ face, label, small }) => face && (wider(label, face) || wider(small, face))).map((b) => b.id);
    const k = parseFloat(getComputedStyle(title).getPropertyValue('--menu-k')) || 1, b = box.getBoundingClientRect(), n = inner.getBoundingClientRect();
    // The picture drifts slowly by design (art-drift: up to 4.5% larger, a little to the left), by the wall clock. This
    // suite checks where it is laid out, so the drift is stopped first: on a slow machine it had moved the left edge
    // 3.5 px out of the frame by the time of the reading, and the check for "on the left" failed for no fault.
    const picture = document.getElementById('title-art');
    for (const move of picture.getAnimations()) move.cancel();
    const art = picture.getBoundingClientRect(), logo = document.getElementById('title-logo').getBoundingClientRect(), play = document.getElementById('btn-play').getBoundingClientRect();
    const small = [...inner.querySelectorAll('.row2 small')].filter((el) => getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0).length;
    return { wide: title.classList.contains('wide'), small, k, box: R(b), menu: R(n), own: [inner.offsetWidth, inner.offsetHeight], art: R(art), logo: R(logo), play: R(play), out, over, spill, count: btns.length };
  });
  report.frames.push({ id, what, ...m });
  const [bl, bt, br, bb] = m.box, [ml, mt, mr, mb] = m.menu;
  check(`${id}: every button is inside the frame`, m.out.length === 0, m.out.join(' '));
  check(`${id}: no two buttons overlap`, m.over.length === 0, m.over.join(' '));
  check(`${id}: every word is inside its button`, m.spill.length === 0, m.spill.join(' '));
  check(`${id}: all the buttons are there`, m.count === (three ? 9 : 8), String(m.count));
  check(`${id}: the menu is inside its box`, ml >= bl - 1 && mr <= br + 1 && mt >= bt - 1 && mb <= bb + 1, JSON.stringify([m.box, m.menu]));
  check(`${id}: and as large as the box allows`, m.k === 1 || Math.abs((mr - ml) - (br - bl)) < 1.5 || Math.abs((mb - mt) - (bb - bt)) < 1.5, JSON.stringify([m.k, m.box, m.menu]));
  check(`${id}: the logo is on the picture, inside the frame`, m.logo[0] >= m.art[0] - 1 && m.logo[2] <= m.art[2] + 1 && m.logo[0] >= -1 && m.logo[2] <= W + 1, JSON.stringify([m.logo, m.art]));
  if (m.wide) check(`${id}: the picture is on the left, the buttons beside it`, m.art[0] >= -2 && bl >= m.art[0] + (m.art[2] - m.art[0]) * 0.9 - 1 && br <= W + 1, JSON.stringify([m.art, m.box]));
  if (FULL.has(`${W}x${H}`)) check(`${id}: nothing is scaled down on ${what}`, m.k === 1, String(m.k));
  if (`${W}x${H}` === '390x780' || `${W}x${H}` === '844x390') check(`${id}: the small print is shown on ${what}`, three || m.small >= 4, String(m.small));
  if (W === 367 && H === 245) check(`${id}: on the profile card PLAY is a third of the frame wide`, m.play[2] - m.play[0] >= W * 0.33, String(m.play[2] - m.play[0]));
  if (!three || FULL.has(`${W}x${H}`) || W < 500) await page.screenshot({ path: path.join(outDir, `${id.replace('+', '-')}.png`) });
  for (const e of errorsOf(logs)) report.consoleErrors.push(`${id}: ${e.text.slice(0, 200)}`);
  await page.close();
}
check('no console errors at any size', report.consoleErrors.length === 0, report.consoleErrors.slice(0, 3).join(' | '));

const passed = report.steps.filter((s) => s.ok).length;
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 1));
console.log(`[${tag}] ${passed}/${report.steps.length} checks passed at ${FRAMES.length} frame sizes, captures in artifacts/visual/${tag}/`);
await browser.close(); await srv.close();
process.exit(passed === report.steps.length ? 0 : 1);
