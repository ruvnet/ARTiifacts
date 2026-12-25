#!/usr/bin/env node
// The picture for link previews, web/site/og.jpg: the title screen of the built page at 1200 x 630, as it is.
//   node tools/build.mjs && node tools/shot-og.mjs && node tools/site.mjs
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
import { startServer, launch, openPage, ROOT } from './lib/browser.mjs';
const srv = await startServer(), browser = await launch('webgl');
const { page } = await openPage(browser, { width: 1200, height: 630, dpr: 1, touch: false });
await page.addInitScript(() => { window.__TERD_BACKEND__ = 'webgl'; });
await page.goto(srv.origin + '/dist/index.html');
await page.evaluate(async () => { try { return await window.__terd.ready; } catch (e) { return String(e); } });
await page.waitForTimeout(3200);                                           // the buttons have popped in, the logo is at rest
const png = path.join(ROOT, 'artifacts', 'og.png'), jpg = path.join(ROOT, 'web/site/og.jpg');
fs.mkdirSync(path.dirname(png), { recursive: true });
await page.screenshot({ path: png });
await browser.close(); await srv.close();
execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', png, '-q:v', '3', jpg]);
fs.rmSync(png);
console.log(`web/site/og.jpg ${(fs.statSync(jpg).size / 1024).toFixed(0)} KB`);
