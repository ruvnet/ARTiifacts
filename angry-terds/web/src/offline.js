// Offline play, on the site only (terds.ruv.io). Inside Claude there is no service worker and no `terdSite`:
// createOffline() returns null there and nothing else in this file runs.
//
// The service worker (web/site/sw.js) keeps every file of this build that the page asks for, after checking it against
// the build's list. This side asks for the files the player has not needed yet, in the background and in the order the
// game will want them, and has the words for Settings. What is kept is read from the browser's Cache Storage itself,
// so the answer survives a reload and is true even if the worker was stopped in between.

const sum = (rows) => rows.reduce((n, [, bytes]) => n + bytes, 0);
const mb = (bytes) => (bytes / 1048576).toFixed(bytes < 10485760 ? 1 : 0);

/**
 * The order the rest of the game is stored in: what the next minutes of play need comes first.
 * groups: the loader's groups, name -> [[path, bytes]] (terdBoot.files). paths: every file of the build.
 */
export function storeOrder(groups, paths) {
  const all = new Set(paths), out = [], take = (path) => { if (all.has(path)) { all.delete(path); out.push(path); } };
  const group = (name) => { for (const [path] of groups[name] || []) take(path); };
  for (const path of ['app.js', 'three.js', 'core.wasm']) take(path);       // the worker stored these already; listed for the count
  group('start'); take('audio/sfx.mp3'); take('audio/title.mp3');
  group('w0'); take('audio/world0.mp3');
  for (const name of Object.keys(groups).filter((g) => /^k\d+$/.test(g)).sort()) group(name);
  group('gear'); group('castle'); take('audio/boss.mp3');
  for (const name of Object.keys(groups).filter((g) => /^w\d+$/.test(g)).sort()) { group(name); take(`audio/world${name.slice(1)}.mp3`); }
  for (const name of Object.keys(groups)) group(name);                      // a group this list does not know yet
  for (const path of [...all].sort()) take(path);                           // and whatever belongs to no group: icons, the manifest
  return out;
}

/** The line in Settings. state: { phase, have, total, bytes, totalBytes, update, build } */
export function offlineWords(state) {
  if (!state) return '';
  if (state.stale) return 'A new version has taken over. Tap to load it.';
  if (state.update) return 'A new version is ready. Tap to switch to it.';
  const size = `${mb(state.totalBytes)} MB`;
  switch (state.phase) {
    case 'ready': return `Saved on this device (${size}). Plays with no connection.`;
    case 'saving': return `Saving for offline play: ${Math.floor((state.totalBytes ? state.bytes / state.totalBytes : 0) * 100)}%`;
    case 'held': return `Tap to save the game for offline play (${size}).`;
    case 'failed': return `Offline play: ${state.have} of ${state.total} files saved. Tap to fetch the rest.`;
    case 'none': return 'Offline play is not available in this browser.';
    default: return 'Offline play: getting ready.';
  }
}

/** The path of a stored address inside the site, given the folder the site lives in. */
export const pathIn = (address, root) => { const p = new URL(address).pathname; return p.startsWith(root) ? decodeURIComponent(p.slice(root.length)) || 'index.html' : null; };

/**
 * site: globalThis.terdSite ({ build, sizes: path -> bytes, reg, waiting, update() }), set by web/site/start.js.
 * onChange(state) is called whenever the line in Settings should change.
 */
export function createOffline(site, { boot = globalThis.terdBoot, onChange = () => {}, env = globalThis } = {}) {
  if (!site || !site.build) return null;
  const sw = env.navigator && env.navigator.serviceWorker, stores = env.caches;
  const rows = Object.entries(site.sizes || {}), paths = rows.map(([path]) => path);
  const state = { phase: sw && stores ? 'idle' : 'none', have: 0, total: paths.length, bytes: 0, totalBytes: sum(rows), update: !!site.waiting, stale: !!site.stale, build: site.build };
  const root = new URL('./', env.location.href).pathname, name = 'terds-' + site.build;
  const order = storeOrder((boot && boot.files) || {}, paths);
  const tell = () => { try { onChange(state); } catch (e) { /* the line in Settings is not worth a crash */ } };
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  let running = false;

  /** What the store of this build holds now. */
  async function kept() {
    const store = await stores.open(name), have = new Set();
    for (const request of await store.keys()) { const path = pathIn(request.url, root); if (path) have.add(path); }
    return have;
  }
  function count(have) {
    state.have = paths.filter((path) => have.has(path)).length;
    state.bytes = sum(rows.filter(([path]) => have.has(path)));
  }
  /** Looks at what is kept, without fetching anything. */
  async function look() {
    if (state.phase === 'none' || state.stale) return state;
    try { count(await kept()); if (state.have >= state.total && state.total) state.phase = 'ready'; } catch (e) { /* storage is closed to us: the line stays as it is */ }
    tell();
    return state;
  }
  /**
   * Fetches what is missing, one file at a time, behind whatever the game itself is loading.
   * asked: the player tapped the line, so a data saver setting no longer holds it back.
   */
  async function save({ asked = false } = {}) {
    if (state.phase === 'none' || state.stale || running) return state;   // stale: this page's build has been replaced; its store is gone and stays gone
    running = true;
    try {
      const saver = !!(env.navigator.connection && env.navigator.connection.saveData);
      let have = await kept(); count(have);
      if (state.have >= state.total) { state.phase = 'ready'; return state; }
      if (saver && !asked) { state.phase = 'held'; return state; }
      state.phase = 'saving'; tell();
      await sw.ready;                                                       // the worker is installed and active
      for (let tries = 0; !sw.controller && tries < 50; tries++) await wait(100);   // and has taken this page over
      if (!sw.controller) { state.phase = 'failed'; return state; }
      for (const path of order) {
        if (have.has(path)) continue;
        while ((boot && boot.busy) || env.document.hidden) await wait(400); // a stage's own pictures go first
        if (state.stale) return state;
        try {
          const res = await env.fetch(root + path, { priority: 'low' });
          if (!res.ok) throw new Error(String(res.status));
          await res.arrayBuffer();                                          // read to the end: the worker keeps its copy
          have.add(path); count(have); tell();
        } catch (e) { /* counted below: whatever is missing at the end is asked for again on the next tap or visit */ }
      }
      have = await kept(); count(have);
      state.phase = state.have >= state.total ? 'ready' : 'failed';
      // An installed game asks the browser not to clear its files when space runs short. A tab does not ask unprompted.
      const installed = typeof env.matchMedia === 'function' && (env.matchMedia('(display-mode: standalone)').matches || env.matchMedia('(display-mode: fullscreen)').matches);
      if (state.phase === 'ready' && (installed || asked) && env.navigator.storage && env.navigator.storage.persist) env.navigator.storage.persist().catch(() => {});
      return state;
    } catch (e) {
      state.phase = 'failed';
      return state;
    } finally { running = false; tell(); }
  }
  site.onchange = () => { state.update = !!site.waiting; state.stale = !!site.stale; tell(); };
  return {
    state, look, save,
    /** The line in Settings was tapped. */
    tap() {
      if (state.stale) { env.location.reload(); return 'reload'; }
      if (state.update && site.update && site.update()) return 'update';
      save({ asked: true }); return 'save';
    },
    words: () => offlineWords(state),
  };
}
