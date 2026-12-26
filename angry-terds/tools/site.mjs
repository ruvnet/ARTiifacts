#!/usr/bin/env node
// Builds site/: the game as a site of its own (terds.ruv.io), from a finished build.
//   node tools/site.mjs [--from <folder>]      default: dist/ (run tools/build.mjs first)
// site/ holds the build's files unchanged, plus what a site of its own needs and a claude.ai artifact cannot have:
//   sw.js                 keeps the whole game on the device, so it plays with no connection (web/site/sw.js)
//   manifest.webmanifest  and icons/: installs to the Home Screen
//   index.html            the build's page with the site's own lines in its head, and the script that starts sw.js
//   files.json            every file with its size and SHA-256. The Worker (deploy/worker.js) and the service
//                         worker serve a file only if it matches this list.
//   _worker/              the Worker's own modules (deploy/worker.js, deploy/daily.js), so that a release is one
//                         commit: the site and the script that serves it. They are listed in files.json ("worker"
//                         names them, the main module first) and are not part of what a device keeps for offline play.
// The game's own files (app.js, three.js, core.wasm, art, audio) are byte for byte those of the build.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROOT } from './lib/config.mjs';

const arg = (name, def) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : def; };
const from = path.resolve(arg('from', path.join(ROOT, 'dist'))), out = path.join(ROOT, 'site'), extra = path.join(ROOT, 'web/site');
if (!fs.existsSync(path.join(from, 'index.html'))) { console.error(`no build in ${from}: run node tools/build.mjs first`); process.exit(1); }
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const walk = (dir, base = '') => fs.readdirSync(path.join(dir, base), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(dir, path.posix.join(base, e.name)) : [path.posix.join(base, e.name)])).sort();

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const rel of walk(from)) { fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true }); fs.copyFileSync(path.join(from, rel), path.join(out, rel)); }

// ---------------------------------------------------------------- what only the site has
const SITE = { name: 'Angry Terds', short: 'Terds', url: 'https://terds.ruv.io/', theme: '#2f1233', background: '#19c3c9',
  about: 'Fling terds at the toilets. A slingshot physics game: 50 levels in five worlds, Remix and Twist versions of each, Endless, a Daily stage and a level Workshop.' };
let build = '';
if (fs.existsSync(extra)) {
  // icons and the picture for link previews are made once by tools/site-art.py and kept in web/site/
  for (const rel of walk(extra)) if (!/^(sw\.js|head\.html|start\.js)$/.test(rel)) { fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true }); fs.copyFileSync(path.join(extra, rel), path.join(out, rel)); }
  fs.writeFileSync(path.join(out, 'manifest.webmanifest'), JSON.stringify({
    name: SITE.name, short_name: SITE.short, description: SITE.about, start_url: './', scope: './', id: './', display: 'fullscreen', display_override: ['fullscreen', 'standalone'],
    orientation: 'any', background_color: SITE.background, theme_color: SITE.theme, categories: ['games', 'entertainment'],
    icons: [192, 512].flatMap((n) => [{ src: `icons/icon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose: 'any' }, { src: `icons/maskable-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose: 'maskable' }]),
  }, null, 1) + '\n');
  // the page: the site's lines in the head, and the script that starts the service worker, as the first script
  let html = fs.readFileSync(path.join(from, 'index.html'), 'utf8');
  const head = fs.readFileSync(path.join(extra, 'head.html'), 'utf8').replaceAll('{{url}}', SITE.url).replaceAll('{{about}}', SITE.about).replaceAll('{{theme}}', SITE.theme);
  const title = html.indexOf('</title>');
  if (title < 0) throw new Error('the page has no <title>');
  html = html.slice(0, title + 8) + '\n' + head.trim() + html.slice(title + 8);
  // The page asks for its script at an address that names the script's own bytes. A browser that kept the script of
  // an older release under the plain address cannot hand it to this page: that mix of two releases is what once put
  // "the game needs WebGL2" on a phone. The Worker and the service worker go by the path alone, so both answer the
  // same file whatever follows the question mark. (An artifact's files are released together: its page keeps the plain address.)
  const version = sha(fs.readFileSync(path.join(from, 'app.js'))).slice(0, 12);
  for (const plain of ['href="./app.js"', 'src="./app.js"']) {
    if (html.split(plain).length !== 2) throw new Error(`the page should have ${plain} exactly once`);
    html = html.replace(plain, plain.slice(0, -1) + '?v=' + version + '"');
  }
  // The service worker's list: every file except itself, the list and this page's own hash (the page is added below).
  // Order is the order the game needs them in when it stores the rest in the background: see web/src/offline.js.
  fs.writeFileSync(path.join(out, 'index.html'), html);                    // without the start script, to settle the other hashes
  // what the page stores for offline play, with sizes for its progress line (its own size here is the page before the start script went in)
  const sizes = Object.fromEntries(walk(out).filter((rel) => !/^(sw\.js|files\.json)$/.test(rel)).map((rel) => [rel, fs.statSync(path.join(out, rel)).size]));
  const rows = () => Object.fromEntries(walk(out).filter((rel) => !/^(sw\.js|files\.json)$/.test(rel)).map((rel) => { const buf = fs.readFileSync(path.join(out, rel)); return [rel, [buf.length, sha(buf)]]; }));
  const start = fs.readFileSync(path.join(extra, 'start.js'), 'utf8').replace('/*__SIZES__*/{}', JSON.stringify(sizes));
  const worker = fs.readFileSync(path.join(extra, 'sw.js'), 'utf8');
  const boot = html.indexOf('<script>');
  if (boot < 0) throw new Error('the page has no inline script to put the start script before');
  html = html.slice(0, boot) + `<script>\n${start.trim().replace(/<\/script/gi, '<\\/script')}\n</script>\n` + html.slice(boot);
  // The build's name: a hash of everything the site is made of (every file, this page with its start script, the
  // worker), taken before the name itself is written into the page and the worker. Same files, same name; any change,
  // another name, and so another store on the player's device.
  const other = rows(); delete other['index.html'];
  build = sha(JSON.stringify(other) + sha(html) + sha(worker)).slice(0, 12);
  fs.writeFileSync(path.join(out, 'index.html'), html.replace('/*__BUILD__*/', build));
  fs.writeFileSync(path.join(out, 'sw.js'), worker.replace('/*__BUILD__*/', build).replace('/*__FILES__*/{}', JSON.stringify(rows())));
}

// ---------------------------------------------------------------- the Worker's own modules
// Copied in after the service worker's list was made: a device does not store them, and a release that changes only
// the Worker keeps the build's name, so nobody's stored game is fetched again for it.
const MODULES = ['worker.js', 'daily.js'];
fs.mkdirSync(path.join(out, '_worker'), { recursive: true });
for (const name of MODULES) fs.copyFileSync(path.join(ROOT, 'deploy', name), path.join(out, '_worker', name));

// ---------------------------------------------------------------- the list
const list = {};
let total = 0;
for (const rel of walk(out)) { const buf = fs.readFileSync(path.join(out, rel)); list[rel] = { bytes: buf.length, sha256: sha(buf) }; total += buf.length; }
const text = JSON.stringify({ site: SITE.url, build: build || null, worker: MODULES.map((name) => '_worker/' + name), files: list }, null, 1) + '\n';
fs.writeFileSync(path.join(out, 'files.json'), text);
console.log(`site/ ${Object.keys(list).length} files, ${(total / 1048576).toFixed(2)} MB${build ? ', build ' + build : ', no offline parts (web/site/ is missing)'}\n  files.json sha256 ${sha(text)}`);
