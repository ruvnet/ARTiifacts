// deploy/worker.js: the Worker behind terds.ruv.io, run here against a stand-in for GitHub and for KV.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import worker from '../../deploy/worker.js';

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const SITE = { 'index.html': '<!doctype html><title>Angry Terds</title>', 'app.js': 'export const terd = 1;\n', 'art/poop.webp': Buffer.from([82, 73, 70, 70, 1, 2, 3, 4]), 'core.wasm': Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]) };
const files = Object.fromEntries(Object.entries(SITE).map(([p, v]) => [p, { bytes: Buffer.byteLength(v), sha256: sha(v) }]));
const COMMIT = 'a'.repeat(40);
let worlds = 0;

// The Worker remembers a list it has checked for as long as it runs. Every test gets a list of its own (same files,
// another number in it), so none of them starts with one already remembered.
function world(make = (LIST) => ({ ...SITE, 'files.json': LIST })) {
  const LIST = JSON.stringify({ files, release: ++worlds }), origin = make(LIST), list = sha(LIST);
  const kv = new Map(), asked = [], waits = [];
  const env = {
    REPO: 'ruvnet/angry-terds', SITE_SHA: COMMIT, MANIFEST_SHA256: list,
    FILES: {
      async get(key, opts) { const v = kv.get(key); if (v === undefined) return null; return opts && opts.type === 'arrayBuffer' ? Uint8Array.from(Buffer.from(v)).buffer : Buffer.from(v).toString(); },
      async put(key, value) { kv.set(key, Buffer.from(typeof value === 'string' ? value : new Uint8Array(value))); },
    },
  };
  globalThis.fetch = async (url) => {
    asked.push(url);
    const prefix = `https://raw.githubusercontent.com/ruvnet/angry-terds/${COMMIT}/site/`;
    assert.ok(url.startsWith(prefix), 'only the pinned commit of the one repository is ever asked: ' + url);
    const rel = decodeURIComponent(url.slice(prefix.length));
    return Object.hasOwn(origin, rel) ? new Response(origin[rel]) : new Response('404: Not Found', { status: 404 });
  };
  const ctx = { waitUntil: (p) => waits.push(p) };
  const ask = async (path, init) => { const r = await worker.fetch(new Request('https://terds.ruv.io' + path, init), env, ctx); await Promise.all(waits.splice(0)); return r; };
  return { ask, kv, asked, env, origin, list };
}

test('worker: the page at /, with its type, its tag, and the policy that nothing loads from elsewhere', async () => {
  const w = world(), r = await w.ask('/');
  assert.equal(r.status, 200);
  assert.equal(await r.text(), SITE['index.html']);
  assert.equal(r.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(r.headers.get('etag'), `"${sha(SITE['index.html']).slice(0, 32)}"`);
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  assert.doesNotMatch(r.headers.get('content-security-policy'), /https?:|\*/, 'no outside host is allowed');
  assert.equal(r.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('x-terds-release'), COMMIT.slice(0, 12));
});

test('worker: files have their types; wasm must be application/wasm to compile while it downloads', async () => {
  const w = world();
  assert.equal((await w.ask('/core.wasm')).headers.get('content-type'), 'application/wasm');
  assert.equal((await w.ask('/app.js')).headers.get('content-type'), 'text/javascript; charset=utf-8');
  const pic = await w.ask('/art/poop.webp');
  assert.equal(pic.headers.get('content-type'), 'image/webp');
  assert.deepEqual([...new Uint8Array(await pic.arrayBuffer())], [...SITE['art/poop.webp']]);
  assert.equal(pic.headers.get('content-security-policy'), null, 'the policy rides on pages only');
});

test('worker: a file comes from GitHub once, then from KV', async () => {
  const w = world();
  await w.ask('/app.js');
  assert.deepEqual(w.asked.map((u) => u.split('/site/')[1]), ['files.json', 'app.js']);
  assert.ok(w.kv.has('file:' + sha(SITE['app.js'])) && w.kv.has('list:' + w.list));
  await w.ask('/app.js'); await w.ask('/app.js');
  assert.equal(w.asked.length, 2, 'not asked again');
});

test('worker: only listed paths exist, and an unknown path never reaches GitHub', async () => {
  const w = world();
  await w.ask('/');
  const before = w.asked.length;
  for (const path of ['/nope.js', '/files.jsonx', '/../../etc/passwd', '/__proto__', '/constructor', '/art/', '/%E0%A4%A', '/site/app.js', '/.git/config']) {
    const r = await w.ask(path);
    assert.equal(r.status, 404, path);
  }
  assert.equal(w.asked.length, before);
});

test('worker: the release\'s own list is served at /files.json, so anyone can check a release', async () => {
  const w = world(), r = await w.ask('/files.json'), text = await r.text();
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(sha(text), w.list, 'exactly the list the release names');
  assert.deepEqual(Object.keys(JSON.parse(text).files).sort(), Object.keys(SITE).sort());
  assert.equal(r.headers.get('x-terds-release'), COMMIT.slice(0, 12));
});

test('worker: the site may live in a folder of a larger repository (SITE_PATH)', async () => {
  const w = world(); w.env.REPO = 'ruvnet/ARTiifacts'; w.env.SITE_PATH = 'angry-terds/site';
  const seen = [];
  globalThis.fetch = async (url) => { seen.push(url); const rel = url.split('/angry-terds/site/')[1]; return Object.hasOwn(w.origin, rel) ? new Response(w.origin[rel]) : new Response('404', { status: 404 }); };
  assert.equal((await w.ask('/app.js')).status, 200);
  assert.deepEqual(seen, [`https://raw.githubusercontent.com/ruvnet/ARTiifacts/${COMMIT}/angry-terds/site/files.json`, `https://raw.githubusercontent.com/ruvnet/ARTiifacts/${COMMIT}/angry-terds/site/app.js`]);
});

test('worker: plain http is sent on to https, path and query kept, before anything else is looked at', async () => {
  const w = world();
  const r = await worker.fetch(new Request('http://terds.ruv.io/art/poop.webp?x=1'), w.env, { waitUntil() {} });
  assert.equal(r.status, 301); assert.equal(r.headers.get('location'), 'https://terds.ruv.io/art/poop.webp?x=1');
  assert.equal(w.asked.length, 0, 'GitHub is not asked');
  assert.equal((await worker.fetch(new Request('http://terds.ruv.io/'), w.env, { waitUntil() {} })).headers.get('location'), 'https://terds.ruv.io/');
});

test('worker: reading only. Anything but GET and HEAD is refused', async () => {
  const w = world();
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) { const r = await w.ask('/', { method }); assert.equal(r.status, 405); assert.equal(r.headers.get('allow'), 'GET, HEAD'); }
  const head = await w.ask('/app.js', { method: 'HEAD' });
  assert.equal(head.status, 200); assert.equal(await head.text(), ''); assert.ok(head.headers.get('etag'));
});

test('worker: a copy the browser already has is answered with 304', async () => {
  const w = world(), etag = (await w.ask('/app.js')).headers.get('etag');
  const again = await w.ask('/app.js', { headers: { 'if-none-match': etag } });
  assert.equal(again.status, 304); assert.equal(await again.text(), '');
  assert.equal((await w.ask('/app.js', { headers: { 'if-none-match': 'W/' + etag + ', "other"' } })).status, 304);
  assert.equal((await w.ask('/app.js', { headers: { 'if-none-match': '"other"' } })).status, 200);
});

test('worker: a file that is not the one the release lists is neither served nor kept', async () => {
  const w = world((LIST) => ({ ...SITE, 'files.json': LIST, 'app.js': 'export const terd = 2; // tampered\n' }));
  const r = await w.ask('/app.js');
  assert.equal(r.status, 502);
  assert.doesNotMatch(await r.text(), /tampered|terd = 2/);
  assert.ok(!w.kv.has('file:' + sha(SITE['app.js'])));
  // same size, other bytes
  const flipped = Buffer.from(SITE['art/poop.webp']); flipped[5] ^= 1;
  const w2 = world((LIST) => ({ ...SITE, 'files.json': LIST, 'art/poop.webp': flipped }));
  assert.equal((await w2.ask('/art/poop.webp')).status, 502);
  assert.equal([...w2.kv.keys()].filter((k) => k.startsWith('file:')).length, 0);
});

test('worker: a list that is not the one the release names stops everything', async () => {
  const other = JSON.stringify({ files: { ...files, 'evil.js': { bytes: 1, sha256: sha('x') } } });
  const w = world(() => ({ ...SITE, 'files.json': other, 'evil.js': 'x' }));
  assert.equal((await w.ask('/')).status, 502);
  assert.equal((await w.ask('/evil.js')).status, 502);
  assert.equal(w.kv.size, 0);
});

test('worker: a store that cannot be written to does not stop the site: the checked list and file are served all the same', async () => {
  const w = world();
  w.env.FILES.put = async () => { throw new Error('KV PUT failed: 429 Too Many Requests'); };
  const page = await w.ask('/');
  assert.equal(page.status, 200); assert.equal(await page.text(), SITE['index.html']);
  assert.equal((await w.ask('/app.js')).status, 200);
  assert.equal(w.kv.size, 0);
});

test('worker: GitHub being away gives a plain 502 that says to try again, never a stack trace', async () => {
  const w = world(() => ({}));
  const r = await w.ask('/');
  assert.equal(r.status, 502); assert.equal(r.headers.get('retry-after'), '20'); assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.match(await r.text(), /Try again/);
});
