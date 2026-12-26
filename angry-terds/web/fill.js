// The page's first script of its own, before boot.js. Plain script, inlined into index.html by tools/build.mjs.
//
// An iPhone can give a Home Screen app a page that is shorter than the screen. iOS sizes the page as if the status
// bar took room at the top, then draws the page under the status bar anyway, so as many points are left over at the
// bottom: a flat band in the page's background colour (WebKit bug 313800; launched sideways, bug 336512). Nothing
// sized from the page reaches the band: 100%, 100vh, 100dvh and position: fixed with inset 0 all end above it.
//
// What this script does about it. When the page is short by exactly the status bar it lies under, and it reaches the
// bottom edge of the screen (the home indicator's inset says so), the document is made as tall as the screen and the
// game is laid out over all of it (html.fill in the page's styles). Controls keep out of the added part: it counts
// as the bottom inset. So if iOS will not draw there after all, nothing is lost: what shows is what showed before.
// One more check: a page that fills its view cannot be scrolled. If the taller page scrolls, the view is not as
// tall as the screen, something was added below what can be seen, and the page goes back to its own height.
//
// None of this could be tried on an iPhone before it shipped. Settings shows what it measured (say()).
(() => {
  const win = globalThis, doc = win.document, root = doc.documentElement, nav = win.navigator || {};
  const TOP = 'angry-terds-top';                    // kept on the device once this app has been seen lying under the status bar
  const WHY = { tab: 'a browser tab', window: 'a window narrower than the screen', fits: 'the page fits', odd: 'the page is far too short', edge: 'the page stops above the bottom edge',
    bar: 'the page is not under the status bar', end: 'which end is short is not known yet', scrolls: 'the page scrolls when made taller', short: 'filled' };

  /**
   * What to do with a screen like this. Sizes are CSS pixels: the screen (sw, sh: an iPhone reports the upright
   * numbers either way up), the page (iw, ih) and the insets at the page's top and bottom edges. `atTop`: this app
   * was seen lying under the status bar before, so a short page sits at the top of the screen sideways too.
   * Returns { gap, full, why }: gap 0 leaves the page alone; otherwise the page should be `full` tall, `gap` more.
   */
  function fillFor({ standalone, sw, sh, iw, ih, top, bottom, atTop }) {
    const no = (why) => ({ gap: 0, full: 0, why });
    if (!standalone) return no('tab');
    const long = Math.max(sw, sh), across = Math.min(sw, sh);
    const upright = Math.abs(iw - across) <= 1, sideways = Math.abs(iw - long) <= 1;
    if (upright === sideways) return no('window');
    const full = upright ? long : across, gap = Math.round(full - ih);
    if (gap < 12) return no('fits');
    if (gap > 140) return no('odd');
    if (!(bottom > 0)) return no('edge');
    if (upright ? Math.abs(gap - top) > 2 : !atTop) return no(upright ? 'bar' : 'end');
    return { gap, full, why: 'short' };
  }

  const state = { on: false, gap: 0, full: 0, why: 'tab', sure: false, seen: null };
  const refused = new Set();
  let probe = null, testing = 0, runs = 0, rest = 0, last = null;      // rest: where the page sits when nothing has moved it

  // The insets as the system gives them (--edge-*, see the page's styles), read off a box nobody sees.
  function edges() {
    if (!probe) {
      probe = doc.createElement('div');
      probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;padding:var(--edge-t,0px) var(--edge-r,0px) var(--edge-b,0px) var(--edge-l,0px)';
      (doc.body || root).appendChild(probe);
    }
    const c = win.getComputedStyle(probe), n = (v) => parseFloat(v) || 0;
    return { top: n(c.paddingTop), right: n(c.paddingRight), bottom: n(c.paddingBottom), left: n(c.paddingLeft) };
  }
  const kept = () => { try { return win.localStorage.getItem(TOP) === '1'; } catch { return false; } };
  const keep = () => { try { win.localStorage.setItem(TOP, '1'); } catch { /* private mode: it is learned again next time */ } };
  function read() {
    const s = win.screen || {}, e = edges();
    return { standalone: nav.standalone === true, sw: s.width || 0, sh: s.height || 0, iw: win.innerWidth || 0, ih: win.innerHeight || 0, ...e, atTop: kept() };
  }
  const scrolled = () => Math.max(win.scrollY || 0, root.scrollTop || 0, doc.body ? doc.body.scrollTop || 0 : 0, win.visualViewport ? win.visualViewport.pageTop || 0 : 0);
  const typing = () => { const a = doc.activeElement; return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable === true); };

  function set(want, why) {
    const on = want.gap > 0, changed = state.on !== on || state.gap !== want.gap || state.why !== why;
    if (on) { root.style.setProperty('--fill-h', want.full + 'px'); root.style.setProperty('--fill-gap', want.gap + 'px'); }
    else { root.style.removeProperty('--fill-h'); root.style.removeProperty('--fill-gap'); }
    root.classList.toggle('fill', on);
    state.on = on; state.gap = want.gap; state.full = want.full; state.why = why;
    if (!on) state.sure = false;
    if (changed && typeof api.onchange === 'function') api.onchange(api.state());
  }
  // Can the taller page be scrolled? Asked a moment after it was made taller: the answer comes from the view itself.
  // The page is only ever moved back if the question moved it. Where it rests is not assumed to be called 0.
  function test(key, upright) {
    if (testing) return;
    const run = ++runs;
    testing = run;
    rest = scrolled();
    win.scrollTo(0, rest + state.gap);
    win.setTimeout(() => {
      if (testing !== run) return;
      const moved = scrolled() - rest;
      testing = 0;
      if (moved > 1) win.scrollTo(0, rest);
      if (!state.on) return;
      if (moved > 1) { refused.add(key); set({ gap: 0, full: 0 }, 'scrolls'); return; }
      const news = !state.sure;
      state.sure = true;
      if (upright) keep();
      if (news && typeof api.onchange === 'function') api.onchange(api.state());
    }, 260);
  }
  function check() {
    const m = read(), want = fillFor(m), key = m.iw + 'x' + m.ih + '+' + want.gap;
    state.seen = m;
    if (want.gap && refused.has(key)) { set({ gap: 0, full: 0 }, 'scrolls'); return; }
    if (want.gap && state.on && state.gap === want.gap && state.full === want.full) return;
    set(want, want.why);
    last = want.gap ? { key, upright: m.iw < m.ih } : null;
    if (last) test(last.key, last.upright);
  }
  // The first answer can come before the page has been shown at all, when a view has nothing to scroll yet. Asked
  // again once it has: costs nothing where the page fills its view, and catches the view that does not.
  const again = () => { if (state.on && last) test(last.key, last.upright); };
  // Sizes settle a little after the event that announces them, and after coming back from another app with no event at all.
  let timer = 0;
  const soon = () => { check(); win.clearTimeout(timer); timer = win.setTimeout(check, 380); };

  const api = win.terdFill = {
    fillFor, check,
    /** For whoever shows it or tests it: is the page filled, by how much, why or why not, and what was measured. */
    state: () => ({ on: state.on, gap: state.gap, full: state.full, why: state.why, sure: state.sure, seen: state.seen ? { ...state.seen } : null }),
    /** One line for Settings: what the screen and the page measure, and what was done about it. */
    say() {
      const m = state.seen;
      if (!m) return '';
      const end = state.on ? `filled ${state.gap} more${state.sure ? '' : ' (checking)'}` : WHY[state.why] || state.why;
      return `Screen ${m.sw} x ${m.sh}, page ${m.iw} x ${m.ih}, edges ${[m.top, m.right, m.bottom, m.left].map((v) => Math.round(v)).join(' ')}. ${m.standalone ? 'Home Screen app' : 'Browser'}: ${end}.${rest ? ` Rests at ${Math.round(rest)}.` : ''}`;
    },
    onchange: null,
  };

  for (const type of ['resize', 'orientationchange', 'pageshow', 'load', 'focus']) win.addEventListener(type, soon);
  doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'visible') soon(); });
  if (win.visualViewport) win.visualViewport.addEventListener('resize', soon);
  // A filled page has nowhere to scroll to. If something moves it anyway (a text field coming into view), it goes
  // back once nobody is typing.
  const pin = () => { if (state.on && !testing && !typing() && Math.abs(scrolled() - rest) > 0.5) win.scrollTo(0, rest); };
  win.addEventListener('scroll', pin, { passive: true });
  doc.addEventListener('focusout', () => win.setTimeout(pin, 150));
  check();
  for (const ms of [300, 1200, 3000]) win.setTimeout(check, ms);
  win.addEventListener('load', () => win.setTimeout(again, 400));
  win.setTimeout(again, 2000);
})();
