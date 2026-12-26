#!/usr/bin/env node
// The site as terds.ruv.io serves it: the real Worker (deploy/worker.js) answering a real browser, with a stand-in for
// GitHub and for KV. What is checked: the first visit stores the whole game, it then plays with no connection, a new
// release is fetched beside the old one and taken on the next visit, and a damaged file is never stored.
//   node tools/build.mjs && node tools/site.mjs && node tests/visual/offline.mjs      captures in artifacts/visual/v12-offline/
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import crypto from 'node:crypto';
import worker from '../../deploy/worker.js';
import { launch, ROOT } from '../../tools/lib/browser.mjs';

const outDir = path.join(ROOT, 'artifacts/visual/v12-offline');
fs.rmSync(outDir, { recursive: true, force: true }); fs.mkdirSync(outDir, { recursive: true });
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const walk = (dir, base = '') => fs.readdirSync(path.join(dir, base), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(dir, path.posix.join(base, e.name)) : [path.posix.join(base, e.name)]));

// ---------------------------------------------------------------- two releases
const siteDir = path.join(ROOT, 'site');
const one = new Map(walk(siteDir).map((rel) => [rel, fs.readFileSync(path.join(siteDir, rel))]));
const buildOf = (map) => /const BUILD = '([0-9a-z]+)'/.exec(map.get('sw.js').toString())[1];
const listOf = (map) => JSON.stringify({ files: Object.fromEntries([...map].filter(([rel]) => rel !== 'files.json').map(([rel, buf]) => [rel, { bytes: buf.length, sha256: sha(buf) }])) });
/** The next release: the game's script changed, so the page and the worker's list name another build. */
function next(map, name) {
  const two = new Map(map), was = buildOf(map);
  two.set('app.js', Buffer.concat([map.get('app.js'), Buffer.from(`\n// release ${name}\n`)]));
  // its page asks for its own script: the address names the script's bytes (tools/site.mjs)
  const version = sha(two.get('app.js')).slice(0, 12);
  if (!/app\.js\?v=[0-9a-f]{12}"/.test(map.get('index.html').toString())) throw new Error('the page does not ask for its script by version');
  two.set('index.html', Buffer.from(map.get('index.html').toString().replaceAll(was, name).replace(/app\.js\?v=[0-9a-f]{12}"/g, `app.js?v=${version}"`)));
  let sw = map.get('sw.js').toString().replaceAll(was, name);
  const files = JSON.parse(/const FILES = (\{.*\});/.exec(sw)[1]);
  for (const rel of ['app.js', 'index.html']) files[rel] = [two.get(rel).length, sha(two.get(rel))];
  sw = sw.replace(/const FILES = \{.*\};/, () => `const FILES = ${JSON.stringify(files)};`);
  two.set('sw.js', Buffer.from(sw));
  return two;
}
const release = (map, commit) => { map.set('files.json', Buffer.from(listOf(map))); return { map, commit, list: sha(map.get('files.json')), build: buildOf(map) }; };
const first = release(one, '1'.repeat(40)), second = release(next(one, 'secondbuild2'), '2'.repeat(40)), third = release(next(second.map, 'thirdbuild03'), '3'.repeat(40)), fourth = release(next(third.map, 'fourthbuild4'), '4'.repeat(40));
const releases = new Map([[first.commit, first], [second.commit, second], [third.commit, third], [fourth.commit, fourth]]);

// ---------------------------------------------------------------- the Worker, behind a local address
const kv = new Map(), hits = [], origin = [];
let live = first, tamper = null, holdWorker = 0;
const toGitHub = /^https:\/\/raw\.githubusercontent\.com\/ruvnet\/angry-terds\/([0-9a-f]{40})\/site\/(.+)$/;
globalThis.fetch = async (url) => {                                        // the Worker's only way out: the pinned commit on GitHub
  const m = toGitHub.exec(String(url));
  if (!m) throw new Error('the Worker asked for something else: ' + url);
  origin.push(m[1].slice(0, 1) + ':' + m[2]);
  const rls = releases.get(m[1]), rel = decodeURIComponent(m[2]);
  return rls && rls.map.has(rel) ? new Response(rls.map.get(rel)) : new Response('404: Not Found', { status: 404 });
};
const env = () => ({
  REPO: 'ruvnet/angry-terds', SITE_SHA: live.commit, MANIFEST_SHA256: live.list,
  FILES: {
    async get(key, opts) { const v = kv.get(key); return v === undefined ? null : opts && opts.type === 'arrayBuffer' ? Uint8Array.from(v).buffer : v.toString(); },
    async put(key, value) { kv.set(key, Buffer.from(typeof value === 'string' ? value : new Uint8Array(value))); },
  },
});
const server = http.createServer(async (req, res) => {
  hits.push(req.method + ' ' + req.url);
  if (holdWorker && req.url === '/sw.js') await new Promise((done) => setTimeout(done, holdWorker));   // a slow line: the new worker arrives after the game is up
  const headers = req.headers['if-none-match'] && req.url !== tamper ? { 'if-none-match': req.headers['if-none-match'] } : {};   // a damaged answer is a whole one
  const r = await worker.fetch(new Request('https://terds.ruv.io' + req.url, { method: req.method, headers }), env(), { waitUntil() {} });
  let body = Buffer.from(await r.arrayBuffer());
  if (tamper && req.url === tamper && body.length > 20) { body = Buffer.from(body); body[20] ^= 255; }      // damaged on the way
  const out = Object.fromEntries(r.headers); delete out['content-length']; delete out['strict-transport-security'];
  res.writeHead(r.status, out); res.end(body);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

// ---------------------------------------------------------------- the browser
const browser = await launch('webgl'), ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 1 });
const page = await ctx.newPage(), errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', (e) => errors.push(String(e)));
await page.addInitScript(() => { window.__TERD_BACKEND__ = 'webgl'; });
const report = { tag: 'v12-offline', steps: [], builds: [first.build, second.build, third.build, fourth.build], consoleErrors: errors };
const check = (name, ok, info = '') => { report.steps.push({ name, ok: !!ok, info }); if (!ok) console.log('  FAIL', name, String(info).slice(0, 300)); };
let n = 0; const shot = (name) => page.screenshot({ path: path.join(outDir, `${String(++n).padStart(2, '0')}-${name}.png`) });
const T = (fn, arg) => page.evaluate(fn, arg);
const until = async (fn, ms, arg) => { const t0 = Date.now(); for (;;) { try { const v = await T(fn, arg); if (v) return v; } catch (e) { /* the page is loading again */ } if (Date.now() - t0 > ms) return null; await page.waitForTimeout(250); } };
const ready = () => until(async () => { if (!window.__terd) return null; await window.__terd.ready; return window.terdSite.build; }, 60000);
const stored = () => T(async () => { const out = {}; for (const name of await caches.keys()) out[name] = (await (await caches.open(name)).keys()).length; return out; });

// ---- 1. the first visit: the game loads from the network and the worker stores all of it
await page.goto(base + '/');
check('the site starts', (await ready()) === first.build, await T(() => window.terdSite && window.terdSite.build));
check('where there is no Claude, there is no DECREE and no Ask Claude', await T(() => document.getElementById('btn-decree').hidden && !window.claude));
{ // the page asks for its script at an address that names the script's own bytes
  const src = await T(() => document.querySelector('script[type="module"][src]').getAttribute('src')), want = './app.js?v=' + sha(first.map.get('app.js')).slice(0, 12);
  check('the page asks for its script by version', src === want && (await T((href) => !!document.querySelector(`link[rel="modulepreload"][href="${href}"]`), want)), `${src} for ${want}`);
}
let state = await until(() => { const s = window.__terd.offline(); return s && s.phase === 'ready' ? s : null; }, 120000);
check('the whole game is stored on the first visit, without being asked', state && state.have === state.total && state.total >= 130, JSON.stringify(state || await T(() => window.__terd.offline())));
check('the page is served by the worker from now on', await T(() => !!navigator.serviceWorker.controller));
const kept = await T(async (name) => {
  const text = await (await fetch('files.json', { cache: 'no-store' })).text(), list = JSON.parse(text).files, store = await caches.open(name), bad = [], have = new Set();
  const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  for (const req of await store.keys()) {
    const rel = new URL(req.url).pathname.slice(1), body = await (await store.match(req)).arrayBuffer();
    have.add(rel);
    if (!list[rel] || hex(await crypto.subtle.digest('SHA-256', body)) !== list[rel].sha256) bad.push(rel);
  }
  // the Worker's own modules (_worker/) are part of a release, served like any file, and not something a device keeps
  const own = Object.keys(list).filter((rel) => rel.startsWith('_worker/'));
  return { bad, n: have.size, missing: Object.keys(list).filter((rel) => !have.has(rel) && rel !== 'sw.js' && !own.includes(rel)), own, ownKept: own.filter((rel) => have.has(rel)), list: hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))) };
}, 'terds-' + first.build);
check('every stored file is byte for byte the release\'s', kept.bad.length === 0 && kept.missing.length === 0, JSON.stringify(kept).slice(0, 300));
check('and the release\'s list is there to check against, the one the Worker is pinned to', kept.list === first.list, kept.list);
check('the release carries the Worker\'s own two modules, and the device does not store them', kept.own.join() === '_worker/daily.js,_worker/worker.js' && kept.ownKept.length === 0 && (await T(async () => (await fetch('_worker/daily.js', { cache: 'no-store' })).text())) === fs.readFileSync(path.join(ROOT, 'deploy/daily.js'), 'utf8'), JSON.stringify([kept.own, kept.ownKept]));
// a page answered from the device is held to the same policy as one answered by the Worker
const policy = await T(async (name) => { const page = await (await caches.open(name)).match('/index.html'); return { csp: page.headers.get('content-security-policy'), sniff: page.headers.get('x-content-type-options'), type: page.headers.get('content-type') }; }, 'terds-' + first.build);
check('the stored page keeps the policy it was sent with', /default-src 'self'/.test(policy.csp || '') && policy.sniff === 'nosniff' && /^text\/html/.test(policy.type), JSON.stringify(policy).slice(0, 160));
await page.click('#btn-settings'); await page.waitForTimeout(400);
check('Settings says so', /^Saved on this device \(\d+(\.\d)? MB\)\. Plays with no connection\.$/.test(await page.textContent('#btn-offline')), await page.textContent('#btn-offline'));
await shot('settings-saved'); await page.click('#btn-settings-close');
check('nothing was refused by the page\'s policy, nothing failed', errors.length === 0, errors.slice(0, 3).join(' | '));

// ---- 2. no connection: the page comes back, and stages of the first and the last world play
await ctx.setOffline(true);
const before = hits.length;
await page.reload();
check('with no connection the game starts again', (await ready()) === first.build);
await page.waitForTimeout(2600); await shot('offline-title');
for (const [index, what] of [[0, 'the first level'], [49, 'the Storm King'], [29, 'a King of the third world']]) {
  await T((i) => { window.__terd.goto(i); window.__terd.skipIntro(); }, index);
  const playing = await until(() => { const s = window.__terd.state(); return s.mode !== 'menu' && !window.terdBoot.busy && document.getElementById('loader').hidden ? s : null; }, 30000);
  check(`offline: ${what} loads and can be played`, !!playing, JSON.stringify(await T(() => window.__terd.state())).slice(0, 200));
  if (index === 49) { await page.waitForTimeout(1500); await shot('offline-storm-king'); }
}
const ammo = (await T(() => window.__terd.state())).ammoLeft;
await T(() => window.__terd.fire(40, 0.9)); await page.waitForTimeout(2500);
check('offline: a terd is thrown', (await T(() => window.__terd.state())).ammoLeft === ammo - 1, JSON.stringify(await T(() => window.__terd.state())).slice(0, 200));
const tune = await T(async () => (await window.terdBoot.file('audio/world4.mp3')).size);
check('offline: the storm world\'s music is here too', tune === first.map.get('audio/world4.mp3').length, String(tune));
// (the browser's own look for a newer worker is not held back by the test's "no connection", and is all that gets out)
const out = hits.slice(before).filter((h) => h !== 'GET /sw.js');
check('offline: nothing reached the server', out.length === 0, out.join(' '));
check('offline: nothing failed', errors.length === 0, errors.slice(0, 3).join(' | '));

// ---- 3. a new release that arrives after the game is up: Settings offers it, a tap takes it
await ctx.setOffline(false);
live = second; holdWorker = 9000;
await page.reload();
check('the visit after a release is answered from the device, by the build it has', (await ready()) === first.build, await T(() => window.terdSite.build));
const waiting = await until(() => window.terdSite.waiting === true, 60000);
check('the new release is fetched in the background and waits: the running game is not touched', !!waiting && (await T(() => window.terdSite.build)) === first.build, JSON.stringify(await stored()));
let stores = await stored();
check('both builds are stored side by side meanwhile', stores['terds-' + first.build] >= 130 && stores['terds-' + second.build] >= 4, JSON.stringify(stores));
await page.click('#btn-settings'); await page.waitForTimeout(400);
check('Settings offers it', (await page.textContent('#btn-offline')) === 'A new version is ready. Tap to switch to it.', await page.textContent('#btn-offline'));
await shot('settings-new-version');
holdWorker = 0;
await page.click('#btn-offline');                                           // the tap takes it: the page loads again as the new build
const took = await until(async (b) => { if (!window.__terd || window.terdSite.build !== b) return null; await window.__terd.ready; return true; }, 60000, second.build);
check('a tap switches to the new release', !!took, await T(() => window.terdSite && window.terdSite.build));
state = await until(() => { const s = window.__terd.offline(); return s && s.phase === 'ready' ? s : null; }, 120000);
stores = await stored();
check('the new build is stored whole and the old store is gone', state && state.have === state.total && Object.keys(stores).length === 1 && stores['terds-' + second.build] >= 130, JSON.stringify([state, stores]).slice(0, 300));
check('the page runs the new script', (await T(async () => (await (await fetch('app.js')).text()).endsWith('// release secondbuild2\n'))) === true);
await ctx.setOffline(true); await page.reload();
check('and the new release plays with no connection too', (await ready()) === second.build);
await ctx.setOffline(false);

// ---- 3b. a release that arrives while the game is still loading is taken at once, or else on the visit after
live = third;
await page.reload();
let on = await until((b) => window.terdSite && (window.terdSite.build === b || window.terdSite.waiting === true) && window.terdSite.build, 60000, third.build);
if (on !== third.build) { console.log('  note: the third release arrived after the game was up; the next visit takes it'); await ready(); await page.reload(); }
on = await until(async (b) => { if (!window.__terd || window.terdSite.build !== b) return null; await window.__terd.ready; return b; }, 60000, third.build);
check('without a tap, the next start of the game runs the newest release', on === third.build, await T(() => window.terdSite && window.terdSite.build));
state = await until(() => { const s = window.__terd.offline(); return s && s.phase === 'ready' ? s : null; }, 120000);
check('and stores it whole again', !!state && Object.keys(await stored()).join() === 'terds-' + third.build, JSON.stringify(await stored()));

// ---- 3c. two tabs: a tab that opens later never switches the release under a game that is running in the first
await T(() => { window.__terd.goto(0); window.__terd.skipIntro(); });
await until(() => window.__terd.state().mode !== 'menu' && !window.terdBoot.busy, 30000);
live = fourth;
const other = await ctx.newPage(), otherErrors = [];
other.on('pageerror', (e) => otherErrors.push(String(e)));
await other.addInitScript(() => { window.__TERD_BACKEND__ = 'webgl'; });
await other.goto(base + '/');
const O = (fn, arg) => other.evaluate(fn, arg);
const untilO = async (fn, ms, arg) => { const t0 = Date.now(); for (;;) { try { const v = await O(fn, arg); if (v) return v; } catch (e) { /* loading again */ } if (Date.now() - t0 > ms) return null; await other.waitForTimeout(250); } };
const seen = await untilO(async () => { if (!window.__terd) return null; await window.__terd.ready; return window.terdSite.waiting === true ? window.terdSite.build : null; }, 60000);
check('a second tab finds the new release but does not take it while the first tab is open', seen === third.build && (await T(() => window.terdSite.build)) === third.build && (await T(() => window.terdSite.stale)) === false, JSON.stringify([seen, await stored()]));
check('the game in the first tab goes on untouched', (await T(() => window.__terd.state().mode)) === 'level' && !(await T(() => window.terdSite.stale)));
// the player asks for it in the second tab: that tab loads again as the new release
await other.click('#btn-settings'); await other.waitForTimeout(400); await other.click('#btn-offline');
const switched = await untilO(async (b) => { if (!window.__terd || window.terdSite.build !== b) return null; await window.__terd.ready; return true; }, 60000, fourth.build);
// (if it ever does not: what the tab knew, and where the new worker stands)
const whyNot = switched ? '' : JSON.stringify(await O(async () => { const reg = await navigator.serviceWorker.getRegistration(), st = (w) => (w ? w.state : null); return { build: window.terdSite && window.terdSite.build, waiting: window.terdSite && window.terdSite.waiting, line: document.getElementById('btn-offline').textContent, settings: !document.getElementById('settings').hidden, workers: reg ? [st(reg.installing), st(reg.waiting), st(reg.active)] : null, offline: window.__terd.offline() }; }).catch((e) => String(e)));
check('a tap in the second tab switches that tab', !!switched, whyNot);
// the first tab is told, keeps its game, and follows at its next title
const told = await until(() => window.terdSite.stale === true, 20000);
check('the first tab is told and keeps its game for now', !!told && (await T(() => window.terdSite.build)) === third.build && (await T(() => window.__terd.state().mode)) === 'level');
check('its line in Settings says so, and it stores nothing more for the build that is gone', (await T(() => window.__terd.offline().words)) === 'A new version has taken over. Tap to load it.' && !(Object.keys(await stored()).includes('terds-' + third.build)), JSON.stringify([await T(() => window.__terd.offline().words), await stored()]));
await T(() => window.__terd.menu());                                        // back to the title: the moment to follow
const followed = await until(async (b) => { if (!window.__terd || window.terdSite.build !== b) return null; await window.__terd.ready; return true; }, 60000, fourth.build);
check('at its next title the first tab loads the new release too', !!followed, await T(() => window.terdSite && window.terdSite.build));
check('the second tab ran without errors', otherErrors.length === 0, otherErrors.slice(0, 2).join(' | '));
await other.close();
state = await until(() => { const s = window.__terd.offline(); return s && s.phase === 'ready' ? s : null; }, 120000);
check('and one store is left, the new build\'s, whole', !!state && Object.keys(await stored()).join() === 'terds-' + fourth.build, JSON.stringify(await stored()));
const latest = fourth;

// ---- 4. a file damaged on the way is refused by the worker's own check and never stored
const gone = await T(async (name) => { const store = await caches.open(name); return store.delete('/art/poop.webp'); }, 'terds-' + latest.build);
tamper = '/art/poop.webp';
const refused = await T(async () => { try { const r = await fetch('art/poop.webp'); return 'answered ' + r.status; } catch (e) { return 'refused'; } });
const inStore = () => T(async (name) => !!(await (await caches.open(name)).match('/art/poop.webp')), 'terds-' + latest.build);
check('a damaged file is refused', gone && refused === 'refused' && !(await inStore()), JSON.stringify([gone, refused]));
tamper = null;
const again = await T(async () => { try { const r = await fetch('art/poop.webp'); return r.status; } catch (e) { return String(e); } });
check('and stored once it arrives whole', again === 200 && await until(async (name) => !!(await (await caches.open(name)).match('/art/poop.webp')), 5000, 'terds-' + latest.build), String(again));
// the refusal above is logged by the browser as a failed request: that one line is expected, nothing else is
const others = errors.filter((e) => !/poop\.webp|Failed to load resource|FetchEvent|network error/i.test(e));
{ // A browser that kept an older release's script under the plain address (what an iPhone's Safari did, which put
  // "the game needs WebGL2" on the screen): the page of this release must not be handed that copy.
  const old = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 1, serviceWorkers: 'block' }), tab = await old.newPage(), said = [];
  let plain = 0;
  tab.on('pageerror', (e) => said.push(String(e)));
  await tab.addInitScript(() => { window.__TERD_BACKEND__ = 'webgl'; });
  await tab.route((url) => url.pathname === '/app.js' && !url.search, (route) => { plain += 1; return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: "throw new Error('a kept copy of an older script ran');\n" }); });
  await tab.goto(base + '/');
  const up = await tab.waitForFunction(() => document.getElementById('btn-play')?.disabled === false && document.getElementById('loader').hidden, null, { timeout: 60000 }).then(() => true, () => false);
  check('a kept copy of an older script is never asked for, and the game starts', up && plain === 0 && said.length === 0, `plain address asked ${plain} times; ${said.join(' | ').slice(0, 200)}`);
  await old.close();
}
check('no other errors in the whole run', others.length === 0, others.slice(0, 3).join(' | '));
check('the Worker asked GitHub for each file once per release, never twice', new Set(origin).size === origin.length, `${origin.length} asks for ${new Set(origin).size} files`);

const passed = report.steps.filter((s) => s.ok).length;
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 1));
console.log(`[v12-offline] ${passed}/${report.steps.length} checks passed, ${n} captures in artifacts/visual/v12-offline/`);
await browser.close(); server.close();
process.exit(passed === report.steps.length ? 0 : 1);
