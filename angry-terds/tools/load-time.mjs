#!/usr/bin/env node
// How long the page takes to load on a phone-like connection and processor.
//   node tools/load-time.mjs [folder] [--net 4g|slow4g|cable] [--cpu 4] [--linger 2]
// Serves the folder with gzip (as a CDN would), throttles network and CPU through the DevTools protocol, and reports
// when something is first painted, when PLAY can be pressed, when level 1 is on screen, and the bytes moved by then.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib';
import { launch, ROOT } from './lib/browser.mjs';

const NETS = { '4g': [9e6, 85], slow4g: [1.6e6, 150], cable: [40e6, 20] };
const flag = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
const dir = path.resolve(process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : path.join(ROOT, 'dist'));
const [bps, rtt] = NETS[flag('net', '4g')], cpu = Number(flag('cpu', 4)), runs = Number(flag('runs', 1)), linger = Number(flag('linger', 2));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.json': 'application/json' };
const ZIP = new Set(['.html', '.js', '.wasm', '.json']), cache = new Map();

const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(dir, rel), ext = path.extname(file);
  if (!file.startsWith(dir) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
  if (!cache.has(file)) cache.set(file, ZIP.has(ext) ? zlib.gzipSync(fs.readFileSync(file), { level: 6 }) : fs.readFileSync(file));
  const body = cache.get(file);
  res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'content-length': body.length, 'cache-control': 'no-store', ...(ZIP.has(ext) ? { 'content-encoding': 'gzip' } : {}) }).end(body);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await launch('webgl'), out = [];
for (let k = 0; k < runs; k++) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true }), page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
  let bytes = 0, requests = 0; const errors = [];
  cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; requests++; });
  page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => { globalThis.__TERD_BACKEND__ = 'webgl'; });
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: rtt, downloadThroughput: bps / 8, uploadThroughput: bps / 16 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  const t0 = Date.now(), at = () => (Date.now() - t0) / 1000;
  await page.goto(`http://127.0.0.1:${server.address().port}/index.html`, { waitUntil: 'commit' });
  await page.waitForSelector('#btn-play:not([disabled])', { timeout: 240000, state: 'attached' });
  const play = at(), playBytes = bytes, playReq = requests;
  const paint = await page.evaluate(() => performance.getEntriesByType('paint').find((p) => p.name === 'first-contentful-paint')?.startTime ?? null);
  await page.waitForTimeout(linger * 1000);                      // somebody looks at the title before pressing PLAY
  const pressed = at();
  await page.evaluate(() => document.getElementById('btn-play').click());
  await page.waitForFunction(() => !document.getElementById('hud').hidden && !document.querySelector('#loader:not([hidden])'), null, { timeout: 120000 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  out.push({ firstPaint: +(paint / 1000).toFixed(2), playReady: +play.toFixed(2), kbToPlay: Math.round(playBytes / 1024), requests: playReq, levelAfterPlay: +(at() - pressed).toFixed(2), errors: errors.slice(0, 3) });
  await ctx.close();
}
console.log(path.relative(ROOT, dir) || 'dist', flag('net', '4g'), `cpu ${cpu}x`); for (const o of out) console.log(' ', JSON.stringify(o));
await browser.close(); server.close();
