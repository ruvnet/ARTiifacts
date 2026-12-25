// Shared headless-Chrome harness for visual checks.
// Serves the repo over http, maps the pinned three.js CDN URLs to node_modules so tests need no network,
// and exposes helpers to open a page, run steps and take screenshots.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { ROOT, THREE_VERSION, CDN_PREFIX } from './config.mjs';

export { ROOT, THREE_VERSION, CDN_PREFIX };

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.map': 'application/json'
};

export function startServer(root = process.env.TERD_ROOT || ROOT) {   // TERD_ROOT: a folder holding another build as dist/, to test a staged copy
  const server = http.createServer((req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      let rel = decodeURIComponent(url.pathname);
      if (rel.endsWith('/')) rel += 'index.html';
      const file = path.join(root, rel);
      if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end('not found: ' + rel); return; }
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    } catch (e) { res.writeHead(500).end(String(e)); }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    resolve({ server, port, origin: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(r)) });
  }));
}

// backend: 'webgl' (software WebGL2 via SwiftShader) or 'webgpu' (Dawn on SwiftShader, best effort).
export function chromeArgs(backend = 'webgl') {
  const base = ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--mute-audio',
    '--autoplay-policy=no-user-gesture-required', '--force-color-profile=srgb', '--ignore-gpu-blocklist',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-webgl'];
  if (backend === 'webgpu') base.push('--enable-unsafe-webgpu', '--enable-features=Vulkan,WebGPU', '--use-vulkan=swiftshader', '--use-webgpu-adapter=swiftshader');
  return base;
}

export async function launch(backend = 'webgl') {
  return chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: chromeArgs(backend) });
}

// Opens a page with console capture and the CDN mapped to node_modules.
export async function openPage(browser, { width = 390, height = 780, dpr = 1, touch = false, testMode = true, reducedMotion = 'no-preference' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch, reducedMotion });
  const page = await context.newPage();
  const logs = [];
  page.on('console', (m) => { const t = m.type(); if (t === 'error' || t === 'warning') logs.push({ type: t, text: m.text() }); });
  page.on('pageerror', (e) => logs.push({ type: 'pageerror', text: String(e && e.stack || e) }));
  page.on('requestfailed', (r) => logs.push({ type: 'requestfailed', text: r.url() + ' ' + (r.failure() && r.failure().errorText) }));
  await page.route(CDN_PREFIX + '**', (route) => {
    const rel = route.request().url().slice(CDN_PREFIX.length).split('?')[0];
    const file = path.join(ROOT, 'node_modules', 'three', rel);
    if (fs.existsSync(file)) route.fulfill({ path: file, contentType: 'text/javascript; charset=utf-8' });
    else route.fulfill({ status: 404, body: 'missing ' + rel });
  });
  // Any other external request is blocked so a test can never depend on the network.
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => {
    if (route.request().url().startsWith(CDN_PREFIX)) return route.fallback();
    return route.abort();
  });
  if (testMode) await page.addInitScript(() => { window.__TERD_TEST__ = true; });
  return { page, context, logs };
}

export function errorsOf(logs) {
  return logs.filter((l) => l.type === 'error' || l.type === 'pageerror');
}

// Cheap image statistics from a PNG screenshot buffer, computed in the page to avoid native deps.
export async function imageStats(page, pngBuffer) {
  const b64 = pngBuffer.toString('base64');
  return page.evaluate(async (data) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + data;
    await img.decode();
    const w = Math.min(256, img.width), h = Math.round(img.height * (w / img.width));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data;
    const hist = new Map(); let sum = 0, sum2 = 0, edges = 0; const lum = new Float32Array(w * h);
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      const key = (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | (d[i + 2] >> 4);
      hist.set(key, (hist.get(key) || 0) + 1);
      const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; lum[p] = l; sum += l; sum2 += l * l;
    }
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const p = y * w + x; const gx = lum[p + 1] - lum[p - 1], gy = lum[p + w] - lum[p - w];
      if (Math.abs(gx) + Math.abs(gy) > 40) edges++;
    }
    const n = w * h; let entropy = 0, dominant = 0;
    for (const v of hist.values()) { const q = v / n; entropy -= q * Math.log2(q); if (q > dominant) dominant = q; }
    const mean = sum / n; const contrast = Math.sqrt(Math.max(0, sum2 / n - mean * mean));
    return { colorEntropyBits: +entropy.toFixed(2), dominantColorShare: +dominant.toFixed(3), edgeDensity: +(edges / n).toFixed(3), meanLuma: +mean.toFixed(1), lumaStdDev: +contrast.toFixed(1), distinctColors: hist.size };
  }, b64);
}
