// Only the site has this script (tools/site.mjs puts it first in the page). A Claude artifact cannot run a service
// worker, so the artifact's page does not carry it.
// It names the build, starts the service worker that keeps the game for offline play (sw.js), and, when a newer
// release was fetched during an earlier visit, switches to it now, before the game has started.
(() => {
  const site = globalThis.terdSite = { build: '/*__BUILD__*/', sizes: /*__SIZES__*/{}, reg: null, waiting: false, started: false, stale: false };
  const sw = navigator.serviceWorker;
  if (!sw || !globalThis.isSecureContext) return;
  const once = (key) => { try { if (sessionStorage.getItem(key)) return false; sessionStorage.setItem(key, '1'); return true; } catch { return false; } };
  let asked = false, had = !!sw.controller;
  /** The player asked for the newer release that is waiting: it takes over, and this page loads again once it has. */
  site.update = () => {
    const next = site.reg && site.reg.waiting;
    if (!next) return false;
    asked = true; next.postMessage('terds:update');
    return true;
  };
  // Another worker has taken this page over. The first time on a first visit that is just the worker starting to
  // serve the page. After that it is a new release: load again at once if we asked for it or the game has not begun,
  // otherwise let the game finish what it is doing; it loads again at the next title (site.stale, see main.js).
  sw.addEventListener('controllerchange', () => {
    if (!had) { had = true; return; }
    if (asked || !site.started) { location.reload(); return; }
    site.stale = true;
    if (typeof site.onchange === 'function') site.onchange();
  });
  const begin = () => sw.register('./sw.js').then((reg) => {
    site.reg = reg;
    const look = () => {
      site.waiting = !!(reg.waiting && sw.controller);
      // A newer release is here and the game has not started yet: offer to take it now, while nothing is lost by
      // loading again. The worker agrees only if no other tab is open. At most once per visit. Once the game is up,
      // it only says so in Settings (web/src/offline.js).
      if (site.waiting && !site.started && once('terds-switched-' + site.build)) reg.waiting.postMessage('terds:update-if-alone');
      if (typeof site.onchange === 'function') site.onchange();
    };
    const watch = (worker) => { if (worker) worker.addEventListener('statechange', look); };
    reg.addEventListener('updatefound', () => watch(reg.installing));
    watch(reg.installing);                                                  // one that began installing before we looked
    look();
    // Ask on every visit whether there is a newer release. The browser does this by itself only now and then.
    if (reg.active) reg.update().catch(() => {});
  }).catch(() => {});
  if (document.readyState === 'complete') begin(); else addEventListener('load', begin, { once: true });
})();
