#!/usr/bin/env node
// Asks a live copy of the site for every file once and compares it with site/ here: status, type, bytes, SHA-256.
//   node tools/site-check.mjs https://terds.ruv.io
// It also warms the Worker's store after a release, so that no visitor waits for the origin.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
import { ROOT } from './lib/config.mjs';

const base = (process.argv[2] || '').replace(/\/+$/, '');
if (!/^https?:\/\//.test(base)) { console.error('usage: node tools/site-check.mjs https://terds.ruv.io'); process.exit(2); }
const dir = path.join(ROOT, 'site'), list = JSON.parse(fs.readFileSync(path.join(dir, 'files.json'), 'utf8')).files;
const TYPES = { html: 'text/html', js: 'text/javascript', json: 'application/json', webmanifest: 'application/manifest+json', wasm: 'application/wasm', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', mp3: 'audio/mpeg' };
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const paths = Object.keys(list), bad = [];
let bytes = 0, release = '';
const one = async (rel) => {
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(`${base}/${rel}`, { headers: { 'cache-control': 'no-cache' } });
      const buf = Buffer.from(await r.arrayBuffer()), type = (r.headers.get('content-type') || '').split(';')[0];
      release ||= r.headers.get('x-terds-release') || '';
      if (r.status !== 200) throw new Error(`status ${r.status}`);
      if (sha(buf) !== list[rel].sha256) throw new Error(`other bytes (${buf.length} of ${list[rel].bytes})`);
      if (TYPES[rel.split('.').pop()] && type !== TYPES[rel.split('.').pop()]) throw new Error(`type ${type}`);
      bytes += buf.length; return;
    } catch (e) { if (attempt >= 3) { bad.push(`${rel}: ${e.message}`); return; } await new Promise((r) => setTimeout(r, 1500 * attempt)); }
  }
};
for (let i = 0; i < paths.length; i += 6) await Promise.all(paths.slice(i, i + 6).map(one));
const page = await fetch(base + '/'), html = Buffer.from(await page.arrayBuffer());
if (page.status !== 200 || sha(html) !== list['index.html'].sha256) bad.push('/: not the page');
const missing = await fetch(base + '/no-such-file.js');
if (missing.status !== 404) bad.push(`/no-such-file.js: status ${missing.status}, expected 404`);
console.log(`${base}: ${paths.length - bad.length}/${paths.length} files match site/ (${(bytes / 1048576).toFixed(2)} MB)${release ? ', release ' + release : ''}`);
console.log(`  page headers: cache-control "${page.headers.get('cache-control')}", csp ${page.headers.get('content-security-policy') ? 'yes' : 'NO'}, hsts ${page.headers.get('strict-transport-security') ? 'yes' : 'no'}`);
for (const b of bad) console.log('  FAIL ' + b);
process.exit(bad.length ? 1 : 0);
