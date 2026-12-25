// Angry Terds: the service worker of the site (terds.ruv.io). It keeps the game on the device, so that it plays with
// no connection. tools/site.mjs fills in the build's name and its list of files: path -> [bytes, sha256].
//
// One store per build ("terds-<build>"). A file enters the store only if its bytes are the ones the list names, so a
// store never holds a mix of two releases. The page is always answered from the store of the build that is running:
//   first visit   the start of the game is stored while it loads; the page then asks for the rest in the background
//                 (web/src/offline.js) and says in Settings when all of it is here
//   later visits  everything comes from the store, with or without a connection
//   a new release its worker stores the new start beside the old one and waits. The running game is not touched. The
//                 next visit starts it (web/site/start.js), and the old store is dropped
const BUILD = '/*__BUILD__*/';
const FILES = /*__FILES__*/{};
const STORE = 'terds-' + BUILD;
const START = ['index.html', 'app.js', 'three.js', 'core.wasm'];           // without these there is no page
const ROOT = new URL('./', self.location.href).pathname;                   // the folder the site lives in, usually "/"
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
// What a stored answer keeps of the server's: its type, and for the page the policy it was sent with. A page served
// from the store must be held to the same Content-Security-Policy as one served by the Worker.
const KEEP = ['content-type', 'content-security-policy', 'cross-origin-opener-policy', 'x-content-type-options', 'referrer-policy', 'permissions-policy', 'etag', 'x-terds-release'];

/**
 * One file of this build from the network, kept only if it is the one the list names.
 * Asked for with "no-cache" first: the browser checks its own copy with the server, so an older release's copy is
 * never taken. If what comes back is not this build's file, it is asked for once more with "reload", past the
 * browser's cache altogether: a copy damaged on the way would otherwise be confirmed by the server for ever.
 */
async function fresh(path) {
  const [bytes, sha] = FILES[path];
  for (const mode of ['no-cache', 'reload']) {
    const res = await fetch(new Request(ROOT + path, { cache: mode }));
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    const body = await res.arrayBuffer();
    if (body.byteLength === bytes && hex(await crypto.subtle.digest('SHA-256', body)) === sha) {
      const headers = new Headers({ 'content-length': String(bytes) });
      for (const name of KEEP) { const value = res.headers.get(name); if (value) headers.set(name, value); }
      if (!headers.has('content-type')) headers.set('content-type', 'application/octet-stream');
      return new Response(body, { status: 200, headers });
    }
  }
  throw new Error(`${path}: not this build's file`);
}
/** The path of a request inside the site, or null if the request is not for one of this build's files. */
function pathOf(request) {
  if (request.method !== 'GET') return null;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(ROOT)) return null;
  let path;
  try { path = decodeURIComponent(url.pathname.slice(ROOT.length)); } catch { return null; }
  if (path === '' || path.endsWith('/')) path += 'index.html';
  return Object.hasOwn(FILES, path) ? path : null;
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const store = await caches.open(STORE);
    await Promise.all(START.filter((path) => Object.hasOwn(FILES, path)).map(async (path) => store.put(ROOT + path, await fresh(path))));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('terds-') && name !== STORE) await caches.delete(name);
    await self.clients.claim();                                             // the page that registered this worker is served by it from now on
  })());
});

self.addEventListener('fetch', (event) => {
  const path = pathOf(event.request);
  if (!path) return;                                                        // not ours: the browser deals with it as usual
  event.respondWith((async () => {
    let store = null;
    try {
      store = await caches.open(STORE);
      const kept = await store.match(ROOT + path);
      if (kept) return kept;
    } catch (e) { store = null; }                                           // the device's storage is closed to us or full: the network still answers
    const res = await fresh(path);                                          // fails like a lost connection if it cannot be had: the page's loader tries again
    if (store) event.waitUntil(store.put(ROOT + path, res.clone()).catch(() => {}));
    return res;
  })());
});

// The page asks a waiting worker to take over (a new release), or asks what this worker is.
//   terds:update           the player tapped "switch": take over now. Other tabs load again at their next title.
//   terds:update-if-alone  a page that is still loading offers the switch: taken only if no other tab is open, so
//                          that a game running in another tab is never handed a different release mid-level
self.addEventListener('message', (event) => {
  if (event.data === 'terds:update') self.skipWaiting();
  if (event.data === 'terds:update-if-alone') {
    event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((tabs) => { if (tabs.length <= 1) return self.skipWaiting(); }).catch(() => {}));
  }
  if (event.data === 'terds:build' && event.source) event.source.postMessage({ terds: BUILD });
});
