// The page's first script of its own, before boot.js. Plain script, inlined into index.html by tools/build.mjs.
//
// An iPhone can give a Home Screen app a page that is shorter than the screen. iOS sizes the page as if the status
// bar took room at the top, then draws the page under the status bar anyway, so as many points are left over at the
// bottom: a flat band in the page's background colour (WebKit bug 313800; launched sideways, bug 336512). Nothing
// sized from the page reaches the band: 100%, 100vh, 100dvh and position: fixed with inset 0 all end above it.
//
// What this script does about it. When the page is short by exactly the status bar it lies under, and it reaches the
// bottom edge of the screen (the home indicator's inset says so), the document is made as tall as the screen and the
// game is laid out over all of it (html.fill in the page's styles).
//
// THE RULE THAT MATTERS: the decision is made once, from what the page measures BEFORE it is filled, and it stands
// until the phone is turned or the window changes. A filled page is never judged by what it measures while filled.
// The first version of this script did judge it, and an iPhone answers a taller page with a taller height: the
// script read "the page fits", took the fill away, the height dropped, it filled again, and the screen flickered
// for as long as the app was open. Whatever a device answers, this version can only ever fill once per frame, and a
// counter turns the whole thing off for the visit if it is ever asked to fill the same frame again and again.
//
// Controls keep out of the added part either way (it counts as the bottom inset), so nothing that can be pressed is
// lost if iOS will not draw there. After filling, the script looks for one of two answers:
//   the page now reads as tall as the screen   taken as "the view shows it" (html.shown). That is what the iPhone
//                                              answered. Nothing more is asked of the page.
//   it still reads short                       the page is asked to scroll by the added height. If it moves, the view
//                                              is not as tall as the screen: the fill is taken away for good.
// Settings shows what was measured (say()).
(() => {
  const win = globalThis, doc = win.document, root = doc.documentElement, nav = win.navigator || {};
  const TOP = 'angry-terds-top';                    // kept on the device once this app has been seen lying under the status bar
  const WHY = { tab: 'a browser tab', window: 'a window narrower than the screen', fits: 'the page fits', odd: 'the page is far too short', edge: 'the page stops above the bottom edge',
    bar: 'the page is not under the status bar', end: 'which end is short is not known yet', scrolls: 'the page scrolls when made taller', unsteady: 'the height would not hold still, so it is left alone',
    turned: 'measuring again after a turn' };

  /**
   * What to do with a screen like this. Sizes are CSS pixels: the screen (sw, sh: an iPhone reports the upright
   * numbers either way up), the page (iw, ih) and the insets at the page's top and bottom edges. `atTop`: this app
   * was seen lying under the status bar before, so a short page sits at the top of the screen sideways too.
   * Returns { gap, full, why }: gap 0 leaves the page alone; otherwise the page should be `full` tall, `gap` more.
   * Only ever asked about a page that is not filled.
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

  // on: filled. sure: an answer came back. shown: the answer was that all of it shows. was: the height the decision was made from.
  const state = { on: false, gap: 0, full: 0, why: 'tab', sure: false, shown: false, was: 0, seen: null };
  const refused = new Set(), fills = [];
  let frame = null, probe = null, looks = 0, runs = 0, asking = 0, rest = 0, quiet = 0, agree = null, frozen = false;
  const now = () => (win.performance && win.performance.now ? win.performance.now() : Date.now());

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
  const tell = () => { if (typeof api.onchange === 'function') api.onchange(api.state()); };
  // A frame is what a decision is good for: the same kind of page, as wide as it was. Turning the phone is another frame.
  const sameFrame = (m) => !!frame && frame.app === m.standalone && Math.abs(frame.iw - m.iw) <= 8;
  // Its name leaves the height out on purpose: a frame that was refused, or is being counted, stays the same frame
  // however its height reads from one look to the next.
  const nameOf = (m) => `${m.standalone ? 'app' : 'tab'}:${Math.round(m.iw / 8)}`;

  function paint() {
    if (state.on) { root.style.setProperty('--fill-h', state.full + 'px'); root.style.setProperty('--fill-gap', state.gap + 'px'); }
    else { root.style.removeProperty('--fill-h'); root.style.removeProperty('--fill-gap'); }
    root.classList.toggle('fill', state.on);
    root.classList.toggle('shown', state.on && state.shown);
  }
  function idle(why) {
    const changed = state.on || state.why !== why;
    if (state.on) { runs += 1; asking = 0; }                                // whatever was being asked about the fill no longer matters
    state.on = false; state.gap = 0; state.full = 0; state.sure = false; state.shown = false; state.why = why; frame = null;
    paint();
    if (changed) tell();
  }
  // The page reads as tall as the screen now: the view took the taller document.
  function show(m) {
    if (!state.on || state.shown) return;
    state.shown = true; state.sure = true;
    paint();
    if (m.iw < m.ih) keep();
    tell();
  }
  // Can the taller page be scrolled? Only asked of a page that still reads short. The page is moved back only if the
  // question moved it; where it rests is measured, not assumed to be called 0.
  function ask(run, name, upright) {
    if (run !== runs || !state.on || state.shown || asking) return;
    asking = run;
    win.scrollTo(0, rest + state.gap);
    win.setTimeout(() => {
      if (asking !== run) return;
      asking = 0;
      const moved = scrolled() - rest;
      if (moved > 1) win.scrollTo(0, rest);
      if (run !== runs || !state.on) return;
      if (moved > 1) { refused.add(name); idle('scrolls'); return; }
      if (state.sure) return;
      state.sure = true;
      if (upright) keep();
      tell();
    }, 260);
  }
  function fill(m, want) {
    // The counter: a frame that is filled a third time within four seconds, or seven fills within a minute, mean
    // the page is being fought over. Nothing here does that, so something on the device does: leave the page alone
    // for the rest of the visit.
    const t = now(), name = nameOf(m);
    fills.push({ t, name });
    if (fills.filter((f) => f.name === name && t - f.t < 4000).length > 2 || fills.filter((f) => t - f.t < 60000).length > 6) { frozen = true; idle('unsteady'); return; }
    frame = { app: m.standalone, iw: m.iw };
    rest = scrolled();
    state.on = true; state.gap = want.gap; state.full = want.full; state.why = 'short'; state.sure = false; state.shown = false; state.was = m.ih;
    paint();
    tell();
    const run = ++runs, upright = m.iw < m.ih;
    const grown = () => { if (run === runs && state.on && !state.shown) { const again = read(); state.seen = again; if (sameFrame(again) && again.ih >= state.full - 1) show(again); } };
    for (const ms of [90, 220, 420]) win.setTimeout(grown, ms);
    win.setTimeout(() => { grown(); ask(run, name, upright); }, 640);
    // a view that has shown nothing yet has nothing to scroll: asked once more when the page is up
    win.setTimeout(() => ask(run, name, upright), 2400);
  }
  function check() {
    const m = read();
    state.seen = m;
    looks += 1;
    if (frozen) return;
    if (state.on) {
      if (!sameFrame(m)) {                                                  // turned, or the window changed: measure afresh, once it has settled
        idle('turned'); quiet = now() + 450; agree = null;
        win.setTimeout(check, 470); win.setTimeout(check, 700);
        return;
      }
      if (m.ih >= state.full - 1) show(m);
      return;                                                               // a filled page is never judged by what it measures while filled
    }
    if (now() < quiet) return;
    const want = fillFor(m);
    if (!want.gap) { agree = null; if (state.why !== want.why) { state.why = want.why; tell(); } return; }
    const name = nameOf(m);
    if (refused.has(name)) { if (state.why !== 'scrolls') { state.why = 'scrolls'; tell(); } return; }
    // The very first look fills at once, so that nothing is laid out at the short height. Any later one needs a
    // second look that agrees: after a turn, or coming back from another app, the numbers take a moment to settle.
    if (looks > 1 && !(agree && agree.name === name && agree.ih === m.ih && now() - agree.t >= 100)) {
      if (!agree || agree.name !== name || agree.ih !== m.ih) agree = { name, ih: m.ih, t: now() };
      win.setTimeout(check, 140);
      return;
    }
    agree = null;
    fill(m, want);
  }
  // Sizes settle a little after the event that announces them, and after coming back from another app with no event at all.
  let timer = 0;
  const soon = () => { check(); win.clearTimeout(timer); timer = win.setTimeout(check, 380); };

  const api = win.terdFill = {
    fillFor, check,
    /** For whoever shows it or tests it: is the page filled, by how much, why or why not, and what was measured. */
    state: () => ({ on: state.on, gap: state.gap, full: state.full, why: state.why, sure: state.sure, shown: state.shown, was: state.was, frozen, fills: fills.length, seen: state.seen ? { ...state.seen } : null }),
    /** One line for Settings: what the screen and the page measure, and what was done about it. */
    say() {
      const m = state.seen;
      if (!m) return '';
      const tall = state.on ? `${state.was}${m.ih !== state.was ? `, ${m.ih} once filled` : ''}` : String(m.ih);
      const end = !state.on ? WHY[state.why] || state.why : `filled ${state.gap} more${state.shown ? '' : state.sure ? ', and the page does not scroll' : ', checking'}`;
      return `Screen ${m.sw} x ${m.sh}, page ${m.iw} x ${tall}, edges ${[m.top, m.right, m.bottom, m.left].map((v) => Math.round(v)).join(' ')}. ${m.standalone ? 'Home Screen app' : 'Browser'}: ${end}.${rest ? ` Rests at ${Math.round(rest)}.` : ''}`;
    },
    onchange: null,
  };

  for (const type of ['resize', 'orientationchange', 'pageshow', 'load', 'focus']) win.addEventListener(type, soon);
  doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'visible') soon(); });
  if (win.visualViewport) win.visualViewport.addEventListener('resize', soon);
  // A filled page has nowhere to scroll to. If a text field coming into view moved it, it goes back once nobody is
  // typing. Never on a scroll event: two things pulling at one page is how a screen starts to shake.
  const settle = () => { if (state.on && !asking && !typing() && Math.abs(scrolled() - rest) > 0.5) win.scrollTo(0, rest); };
  doc.addEventListener('focusout', () => win.setTimeout(settle, 150));
  check();
  for (const ms of [300, 1200, 3000]) win.setTimeout(check, ms);
})();
