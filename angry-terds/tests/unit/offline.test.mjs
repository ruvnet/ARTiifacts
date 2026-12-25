// web/src/offline.js: the page's side of offline play. The service worker itself is tested in a real browser
// (tests/visual/offline.mjs); here: the order files are stored in, the words for Settings, and the bookkeeping,
// against stand-ins for the browser's Cache Storage and service worker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createOffline, offlineWords, pathIn, storeOrder } from '../../web/src/offline.js';

const GROUPS = {
  start: [['core.wasm', 900], ['art/logo.webp', 40], ['art/poop.webp', 6]], w0: [['art/plate_0.webp', 100]], w1: [['art/plate_1.webp', 140]], w4: [['art/plate_4.webp', 90]],
  k0: [['art/monkey_body.webp', 23]], k1: [['art/llama_body.webp', 19]], gear: [['art/pad.webp', 5]], castle: [['art/king.webp', 35]],
};
const PATHS = ['index.html', 'app.js', 'three.js', 'core.wasm', 'manifest.webmanifest', 'icons/icon-192.png', 'audio/sfx.mp3', 'audio/title.mp3', 'audio/world0.mp3', 'audio/world1.mp3', 'audio/world4.mp3', 'audio/boss.mp3',
  ...Object.values(GROUPS).flat().map(([p]) => p).filter((p) => p !== 'core.wasm')];

test('offline: files are stored in the order the game will want them, each once, none left out', () => {
  const order = storeOrder(GROUPS, PATHS);
  assert.deepEqual([...order].sort(), [...new Set(PATHS)].sort());
  const at = (p) => order.indexOf(p);
  assert.ok(at('art/logo.webp') < at('audio/sfx.mp3') && at('audio/sfx.mp3') < at('art/plate_0.webp'), 'the title, the sounds, then the first world');
  assert.ok(at('art/plate_0.webp') < at('art/monkey_body.webp') && at('art/monkey_body.webp') < at('art/plate_1.webp'), 'the first world and the cast before the second world');
  assert.ok(at('audio/world1.mp3') === at('art/plate_1.webp') + 1 && at('audio/world4.mp3') === at('art/plate_4.webp') + 1, 'a world\'s music right after its pictures');
  assert.ok(at('icons/icon-192.png') > at('art/plate_4.webp') && at('index.html') > at('art/plate_4.webp'), 'what belongs to no group comes last');
  assert.deepEqual(storeOrder({}, ['b', 'a']), ['a', 'b']);
  assert.deepEqual(storeOrder({ start: [['x.webp', 1]] }, []), [], 'a file the build does not have is not asked for');
});

test('offline: the line in Settings', () => {
  const base = { have: 0, total: 134, bytes: 0, totalBytes: 8.4 * 1048576, update: false };
  assert.equal(offlineWords({ ...base, phase: 'ready' }), 'Saved on this device (8.4 MB). Plays with no connection.');
  assert.equal(offlineWords({ ...base, phase: 'saving', bytes: 4.2 * 1048576 }), 'Saving for offline play: 50%');
  assert.equal(offlineWords({ ...base, phase: 'saving' }), 'Saving for offline play: 0%');
  assert.equal(offlineWords({ ...base, phase: 'held' }), 'Tap to save the game for offline play (8.4 MB).');
  assert.equal(offlineWords({ ...base, phase: 'failed', have: 120 }), 'Offline play: 120 of 134 files saved. Tap to fetch the rest.');
  assert.equal(offlineWords({ ...base, phase: 'none' }), 'Offline play is not available in this browser.');
  assert.equal(offlineWords({ ...base, phase: 'ready', update: true }), 'A new version is ready. Tap to switch to it.', 'a waiting release comes first');
  assert.equal(offlineWords({ ...base, phase: 'ready', update: true, stale: true }), 'A new version has taken over. Tap to load it.', 'and one that has already taken over comes before that');
  assert.equal(offlineWords(null), '', 'inside Claude there is no line');
});

test('offline: a stored address is read as a path inside the site, wherever the site lives', () => {
  assert.equal(pathIn('https://terds.ruv.io/art/poop.webp', '/'), 'art/poop.webp');
  assert.equal(pathIn('https://terds.ruv.io/', '/'), 'index.html');
  assert.equal(pathIn('https://example.org/games/terds/audio/sfx.mp3', '/games/terds/'), 'audio/sfx.mp3');
  assert.equal(pathIn('https://example.org/other/app.js', '/games/terds/'), null);
});

// ---- the bookkeeping, with a browser made of maps
function browser({ kept = [], saver = false, controller = true, fail = [] } = {}) {
  const store = new Set(kept.map((p) => 'https://terds.ruv.io/' + p)), asked = [], persisted = [], reloads = [];
  const env = {
    location: { href: 'https://terds.ruv.io/', reload: () => reloads.push(1) }, document: { hidden: false },
    navigator: { serviceWorker: { ready: Promise.resolve(), controller: controller ? {} : null }, connection: { saveData: saver }, storage: { persist: async () => { persisted.push(1); return true; } } },
    caches: { open: async () => ({ keys: async () => [...store].map((url) => ({ url })) }) },
    fetch: async (url) => { asked.push(url); if (fail.includes(url)) throw new TypeError('Failed to fetch'); store.add('https://terds.ruv.io' + url); return { ok: true, arrayBuffer: async () => new ArrayBuffer(0) }; },
    matchMedia: () => ({ matches: false }),
  };
  return { env, store, asked, persisted, reloads };
}
const SIZES = Object.fromEntries(PATHS.map((p, i) => [p, 100 + i]));
const site = () => ({ build: 'abc123', sizes: SIZES, waiting: false, update: () => true });

test('offline: inside Claude there is no site, and nothing is created', () => {
  assert.equal(createOffline(undefined), null);
  assert.equal(createOffline(null), null);
  assert.equal(createOffline({}), null);
});

test('offline: what is missing is fetched once each, and then the game is saved', async () => {
  const b = browser({ kept: ['index.html', 'app.js', 'three.js', 'core.wasm'] }), seen = [];
  const off = createOffline(site(), { boot: { files: GROUPS, busy: false }, env: b.env, onChange: (s) => seen.push(s.phase + ' ' + s.have) });
  assert.equal((await off.look()).have, 4);
  const state = await off.save();
  assert.equal(state.phase, 'ready'); assert.equal(state.have, PATHS.length); assert.equal(state.bytes, state.totalBytes);
  assert.equal(b.asked.length, PATHS.length - 4, 'only what was missing');
  assert.equal(new Set(b.asked).size, b.asked.length, 'each once');
  assert.ok(b.asked.every((url) => url.startsWith('/')), 'asked for inside the site');
  assert.ok(seen.includes('saving 4') && seen.at(-1) === 'ready ' + PATHS.length);
  assert.equal(b.persisted.length, 0, 'a tab does not ask the browser to keep the files unprompted');
  assert.equal(off.words(), `Saved on this device (${(state.totalBytes / 1048576).toFixed(1)} MB). Plays with no connection.`);
  await off.save(); assert.equal(b.asked.length, PATHS.length - 4, 'saved already: nothing is fetched again');
});

test('offline: a data saver holds it back until the player taps the line', async () => {
  const b = browser({ kept: ['index.html'], saver: true });
  const off = createOffline(site(), { boot: { files: GROUPS, busy: false }, env: b.env });
  assert.equal((await off.save()).phase, 'held'); assert.equal(b.asked.length, 0);
  assert.match(off.words(), /^Tap to save the game for offline play/);
  assert.equal(off.tap(), 'save');
  for (let i = 0; i < 50 && off.state.phase !== 'ready'; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(off.state.phase, 'ready'); assert.equal(b.persisted.length, 1, 'asked for: the browser is asked to keep it');
});

test('offline: files that did not arrive are counted, said, and asked for again on a tap', async () => {
  const b = browser({ kept: ['index.html'], fail: ['/audio/boss.mp3', '/art/king.webp'] });
  const off = createOffline(site(), { boot: { files: GROUPS, busy: false }, env: b.env });
  const state = await off.save();
  assert.equal(state.phase, 'failed'); assert.equal(state.have, PATHS.length - 2);
  assert.equal(off.words(), `Offline play: ${PATHS.length - 2} of ${PATHS.length} files saved. Tap to fetch the rest.`);
  b.env.fetch = async (url) => { b.asked.push('again ' + url); b.store.add('https://terds.ruv.io' + url); return { ok: true, arrayBuffer: async () => new ArrayBuffer(0) }; };
  await off.save({ asked: true });
  assert.equal(off.state.phase, 'ready');
  assert.deepEqual(b.asked.filter((u) => u.startsWith('again')).sort(), ['again /art/king.webp', 'again /audio/boss.mp3']);
});

test('offline: a waiting release changes the line, and a tap takes it', async () => {
  const b = browser({ kept: PATHS }), s = site(); let took = 0; s.update = () => { took++; return true; };
  const off = createOffline(s, { boot: { files: GROUPS, busy: false }, env: b.env });
  await off.look(); assert.equal(off.state.phase, 'ready');
  s.waiting = true; s.onchange();
  assert.equal(off.words(), 'A new version is ready. Tap to switch to it.');
  assert.equal(off.tap(), 'update'); assert.equal(took, 1); assert.equal(b.asked.length, 0);
});

test('offline: when another tab has switched the release, this page stops storing and a tap loads it again', async () => {
  const b = browser({ kept: ['index.html'] }), s = site();
  const off = createOffline(s, { boot: { files: GROUPS, busy: false }, env: b.env });
  await off.look(); assert.equal(off.state.have, 1);
  s.stale = true; s.onchange();
  assert.equal(off.words(), 'A new version has taken over. Tap to load it.');
  await off.save({ asked: true });
  assert.equal(b.asked.length, 0, 'nothing is fetched into a store that has been replaced');
  assert.equal(off.tap(), 'reload'); assert.equal(b.reloads.length, 1);
});

test('offline: a browser without service workers gets a plain line and no errors', async () => {
  const env = { location: { href: 'https://terds.ruv.io/' }, document: { hidden: false }, navigator: {}, fetch: async () => { throw new Error('must not be called'); } };
  const off = createOffline(site(), { env });
  assert.equal(off.state.phase, 'none'); await off.look(); await off.save();
  assert.equal(off.words(), 'Offline play is not available in this browser.');
});
