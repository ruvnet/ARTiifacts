// Only the site has this script (tools/site.mjs puts it first in the page). A Claude artifact cannot run a service
// worker, so the artifact's page does not carry it.
// It names the build, starts the service worker that keeps the game for offline play (sw.js), and, when a newer
// release was fetched during an earlier visit, switches to it now, before the game has started.
(() => {
  const site = globalThis.terdSite = { build: '/*__BUILD__*/', sizes: /*__SIZES__*/{}, reg: null, waiting: false };
  const sw = navigator.serviceWorker;
  if (!sw || !globalThis.isSecureContext) return;
  const once = (key) => { try { if (sessionStorage.getItem(key)) return false; sessionStorage.setItem(key, '1'); return true; } catch { return false; } };
  let asked = false;
  /** Lets a newer release that is waiting take over, and loads the page again once it has. */
  site.update = () => {
    const next = site.reg && site.reg.waiting;
    if (!next) return false;
    asked = true; next.postMessage('terds:update');
    return true;
  };
  sw.addEventListener('controllerchange', () => { if (asked) location.reload(); });
  const begin = () => sw.register('./sw.js').then((reg) => {
    site.reg = reg;
    const look = () => {
      site.waiting = !!(reg.waiting && sw.controller);
      // A newer release is here and the game has not started yet: take it now, while nothing is lost by loading
      // again. At most once per visit. Once the game is up, it only says so in Settings (web/src/offline.js).
      if (site.waiting && !site.started && once('terds-switched-' + site.build)) site.update();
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
