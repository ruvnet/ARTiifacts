// The site's service worker (web/site/sw.js), run here in a stand-in for a worker's world: a store, a network and
// tabs that the test controls. The same file runs unchanged behind the real Worker in tests/visual/offline.mjs; this
// suite covers what a browser will not do on request: storage that is closed or full, and a damaged download.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';

const SRC = fs.readFileSync(new URL('../../web/site/sw.js', import.meta.url), 'utf8');
const ORIGIN = 'https://terds.test';
const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');
const SITE = { 'index.html': '<!doctype html><title>terds</title>', 'app.js': 'let app = 1;', 'three.js': 'let three = 3;', 'core.wasm': 'not really wasm', 'art/poop.webp': 'RIFF....WEBP' };

/** A worker's world. `served` is what the network answers per path: text, or a function of the cache mode asked for. */
function world({ root = '/', files = SITE, served = files, storage = 'open', tabs = 1 } = {}) {
  assert.ok(SRC.includes("'/*__BUILD__*/'") && SRC.includes('/*__FILES__*/{}'), 'the placeholders tools/site.mjs fills in');
  const rows = Object.fromEntries(Object.entries(files).map(([path, body]) => [path, [Buffer.byteLength(body), sha(body)]]));
  const code = SRC.replace('/*__BUILD__*/', 'testbuild001').replace('/*__FILES__*/{}', JSON.stringify(rows));
  const w = { root, stores: new Map(), asked: [], on: {}, storage, tabs, served: { ...served }, skipped: 0, claimed: 0 };
  const caches = {
    async open(name) {
      if (w.storage === 'closed') throw new Error('SecurityError: the operation is insecure');
      if (!w.stores.has(name)) w.stores.set(name, new Map());
      const kept = w.stores.get(name);
      return {
        async match(key) { const res = kept.get(key); return res ? res.clone() : undefined; },
        async put(key, res) { if (w.storage === 'full') throw new Error('QuotaExceededError'); kept.set(key, res); },
      };
    },
    async keys() { return [...w.stores.keys()]; },
    async delete(name) { return w.stores.delete(name); },
  };
  const self = {
    location: { href: ORIGIN + root + 'sw.js', origin: ORIGIN },
    addEventListener(type, fn) { w.on[type] = fn; },
    clients: { async claim() { w.claimed++; }, async matchAll() { return Array.from({ length: w.tabs }, () => ({})); } },
    async skipWaiting() { w.skipped++; },
  };
  class Request { constructor(url, init = {}) { this.url = new URL(url, ORIGIN).href; this.cache = init.cache || 'default'; this.method = init.method || 'GET'; } }
  const fetch = async (request) => {
    const path = new URL(request.url).pathname.slice(root.length);
    w.asked.push(path + ' ' + request.cache);
    const body = typeof w.served[path] === 'function' ? w.served[path](request.cache) : w.served[path];
    if (body === undefined) return new Response('no such file', { status: 404 });
    return new Response(body, { status: 200, headers: { 'content-type': path.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream', 'content-security-policy': "default-src 'self'", 'x-content-type-options': 'nosniff', 'x-terds-release': 'abc', 'x-served-by': 'somewhere' } });
  };
  new Function('self', 'caches', 'fetch', 'Request', code)(self, caches, fetch, Request);
  /** Fire an event at the worker and wait for everything it asked the browser to wait for. */
  w.fire = async (type, fields = {}) => {
    const waits = []; let answer;
    w.on[type]({ ...fields, waitUntil: (p) => { waits.push(p); }, respondWith: (p) => { answer = p; } });
    const res = answer === undefined ? undefined : await answer.then((r) => ({ ok: r }), (e) => ({ failed: e }));
    await Promise.all(waits);
    return res;
  };
  w.get = (path, init = {}) => w.fire('fetch', { request: { method: init.method || 'GET', url: (init.origin || ORIGIN) + path } });
  w.store = () => w.stores.get('terds-testbuild001') || new Map();
  return w;
}

test('sw: installing stores the start of the game, each file checked against the list', async () => {
  const w = world();
  await w.fire('install');
  assert.deepEqual([...w.store().keys()].sort(), ['/app.js', '/core.wasm', '/index.html', '/three.js']);
  assert.equal(await w.store().get('/app.js').clone().text(), SITE['app.js']);
  assert.ok(w.asked.every((line) => line.endsWith(' no-cache')), w.asked.join());
});

test('sw: installing fails as a whole when a start file is not the one the list names', async () => {
  const w = world({ served: { ...SITE, 'core.wasm': 'something else' } });
  await assert.rejects(w.fire('install'), /core\.wasm: not this build's file/);
});

test('sw: taking over drops the stores of other builds, leaves strangers alone, and claims the page', async () => {
  const w = world();
  w.stores.set('terds-oldbuild0000', new Map()); w.stores.set('someone-elses', new Map());
  await w.fire('install'); await w.fire('activate');
  assert.deepEqual([...w.stores.keys()].sort(), ['someone-elses', 'terds-testbuild001']);
  assert.equal(w.claimed, 1);
});

test('sw: a stored file is answered from the store, with no word to the network', async () => {
  const w = world();
  await w.fire('install'); w.asked.length = 0;
  const res = await w.get('/app.js');
  assert.equal(await res.ok.text(), SITE['app.js']);
  assert.equal((await w.get('/')).ok.headers.get('content-type'), 'text/html; charset=utf-8');   // the root is the page
  assert.deepEqual(w.asked, []);
});

test('sw: a file not yet stored is fetched, checked, answered and kept', async () => {
  const w = world();
  const res = await w.get('/art/poop.webp');
  assert.equal(await res.ok.text(), SITE['art/poop.webp']);
  assert.deepEqual(w.asked, ['art/poop.webp no-cache']);
  assert.ok(w.store().has('/art/poop.webp'));
  await w.get('/art/poop.webp');
  assert.equal(w.asked.length, 1, 'the second ask is answered from the store');
});

test('sw: a stored page keeps the policy it was sent with, and nothing else of the server\'s', async () => {
  const w = world();
  await w.fire('install');
  const page = (await w.get('/index.html')).ok;
  assert.equal(page.headers.get('content-security-policy'), "default-src 'self'");
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(page.headers.get('x-terds-release'), 'abc');
  assert.equal(page.headers.get('content-length'), String(Buffer.byteLength(SITE['index.html'])));
  assert.equal(page.headers.get('x-served-by'), null);
});

test('sw: what is not this build\'s file is left to the browser', async () => {
  const w = world();
  assert.equal(await w.get('/app.js', { method: 'POST' }), undefined);
  assert.equal(await w.get('/app.js', { origin: 'https://elsewhere.test' }), undefined);
  assert.equal(await w.get('/sw.js'), undefined);
  assert.equal(await w.get('/files.json'), undefined);
  assert.equal(await w.get('/art/../app.js%00'), undefined);
  assert.equal(await w.get('/%E0%A4%A'), undefined);                        // not decodable
  assert.equal(await w.get('/__proto__'), undefined);
  assert.equal(await w.get('/constructor'), undefined);
  assert.deepEqual(w.asked, []);
});

test('sw: a site hosted below the root keeps to its folder', async () => {
  const w = world({ root: '/play/' });
  assert.equal(await (await w.get('/play/')).ok.text(), SITE['index.html']);
  assert.equal(await (await w.get('/play/art/poop.webp')).ok.text(), SITE['art/poop.webp']);
  assert.equal(await w.get('/app.js'), undefined);
  assert.equal(await w.get('/playapp.js'), undefined);
  assert.deepEqual([...w.store().keys()].sort(), ['/play/art/poop.webp', '/play/index.html']);
});

test('sw: a damaged copy in the browser\'s cache is asked for again past that cache, and only then given up', async () => {
  const w = world({ served: { ...SITE, 'app.js': (mode) => (mode === 'reload' ? SITE['app.js'] : 'let app = 1; // cut sh') } });
  assert.equal(await (await w.get('/app.js')).ok.text(), SITE['app.js']);
  assert.deepEqual(w.asked, ['app.js no-cache', 'app.js reload']);
  const bad = world({ served: { ...SITE, 'app.js': 'another release' } });
  const res = await bad.get('/app.js');
  assert.match(String(res.failed), /app\.js: not this build's file/);
  assert.equal(bad.store().has('/app.js'), false, 'a file that is not this build\'s never enters the store');
  const gone = world({ served: { 'index.html': SITE['index.html'] } });
  assert.match(String((await gone.get('/app.js')).failed), /app\.js: 404/);
});

test('sw: when the device\'s storage is closed, the network answers all the same', async () => {
  const w = world({ storage: 'closed' });
  assert.equal(await (await w.get('/app.js')).ok.text(), SITE['app.js']);
  assert.equal(await (await w.get('/')).ok.text(), SITE['index.html']);
  assert.equal(w.stores.size, 0);
});

test('sw: when the device\'s storage is full, the file is answered and simply not kept', async () => {
  const w = world({ storage: 'full' });
  assert.equal(await (await w.get('/art/poop.webp')).ok.text(), SITE['art/poop.webp']);   // w.fire also waits for the failed write: it must not reject
  assert.equal(w.store().has('/art/poop.webp'), false);
  assert.equal(await (await w.get('/art/poop.webp')).ok.text(), SITE['art/poop.webp']);
  assert.equal(w.asked.length, 2, 'asked for again, since nothing could be kept');
});

test('sw: a tap switches at once; a page that is only loading switches only when no other tab is open', async () => {
  const w = world();
  await w.fire('message', { data: 'terds:update' });
  assert.equal(w.skipped, 1);
  w.tabs = 2; await w.fire('message', { data: 'terds:update-if-alone' });
  assert.equal(w.skipped, 1, 'another tab is open: its game is not handed a new release');
  w.tabs = 1; await w.fire('message', { data: 'terds:update-if-alone' });
  assert.equal(w.skipped, 2);
  w.tabs = 0; await w.fire('message', { data: 'terds:update-if-alone' });
  assert.equal(w.skipped, 3);
  const said = [];
  await w.fire('message', { data: 'terds:build', source: { postMessage: (m) => said.push(m) } });
  assert.deepEqual(said, [{ terds: 'testbuild001' }]);
  await w.fire('message', { data: { terds: 'update' } }); await w.fire('message', { data: 'anything else' });
  assert.equal(w.skipped, 3);
});
