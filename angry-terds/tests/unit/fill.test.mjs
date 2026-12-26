// web/fill.js: the script that fills the screen of an iPhone Home Screen app whose page iOS made shorter than the
// screen. Run here in a stand-in for a page: a screen, a page size, insets, a store and a clock the test controls.
// The same file runs in a real browser in tests/visual/fill.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SRC = fs.readFileSync(new URL('../../web/fill.js', import.meta.url), 'utf8');
// an iPhone 16 Pro as its Home Screen app reports it: the page 62 short of the screen, under a 62 point status bar
const PHONE = { standalone: true, sw: 402, sh: 874, iw: 402, ih: 812, top: 62, bottom: 34 };

/** A page. `tall`: how tall the view really is (a page no taller than it cannot be scrolled). */
function world({ standalone = true, sw = 402, sh = 874, iw = 402, ih = 812, top = 62, right = 0, bottom = 34, left = 0, tall = 874, rest = 0, store = {}, storage = 'open' } = {}) {
  const w = { vars: new Map(), classes: new Set(), on: {}, docOn: {}, timers: [], now: 0, scrolls: [], said: [], store, typing: null };
  const style = { setProperty: (k, v) => w.vars.set(k, v), removeProperty: (k) => w.vars.delete(k) };
  const root = { style, classList: { toggle: (name, on) => (on ? w.classes.add(name) : w.classes.delete(name)) }, scrollTop: 0 };
  const pageHeight = () => (w.vars.has('--fill-h') ? parseFloat(w.vars.get('--fill-h')) : win.innerHeight);
  const win = {
    navigator: { standalone }, screen: { width: sw, height: sh }, innerWidth: iw, innerHeight: ih, scrollY: rest, insets: { top, right, bottom, left },
    document: {
      documentElement: root, body: { appendChild() {}, scrollTop: 0 }, visibilityState: 'visible',
      get activeElement() { return w.typing; },
      createElement: () => ({ style: {} }),
      addEventListener: (type, fn) => { w.docOn[type] = fn; },
    },
    getComputedStyle: () => ({ paddingTop: win.insets.top + 'px', paddingRight: win.insets.right + 'px', paddingBottom: win.insets.bottom + 'px', paddingLeft: win.insets.left + 'px' }),
    // a view shows `tall` of the page: the rest can be scrolled to, and no further (`rest` is what it calls its resting place)
    scrollTo: (x, y) => { win.scrollY = Math.max(rest, Math.min(y, rest + pageHeight() - tall)); w.scrolls.push(y); },
    setTimeout: (fn, ms) => { w.timers.push({ fn, at: w.now + ms, id: w.timers.length + 1 }); return w.timers.length; },
    clearTimeout: (id) => { const t = w.timers.find((x) => x.id === id); if (t) t.fn = null; },
    addEventListener: (type, fn) => { w.on[type] = fn; },
    localStorage: {
      getItem: (k) => { if (storage === 'closed') throw new Error('SecurityError'); return k in w.store ? w.store[k] : null; },
      setItem: (k, v) => { if (storage === 'closed') throw new Error('SecurityError'); w.store[k] = String(v); },
    },
  };
  w.win = win;
  w.tall = (h) => { tall = h; };
  /** Lets `ms` of the page's time pass. */
  w.pass = (ms) => { w.now += ms; for (const t of [...w.timers]) if (t.fn && t.at <= w.now) { const fn = t.fn; t.fn = null; fn(); } };
  vm.runInNewContext(SRC, win);
  w.fill = win.terdFill;
  w.fill.onchange = (s) => w.said.push(s);
  return w;
}

test('fillFor: an iPhone Home Screen app that is short by its status bar gets the whole screen', () => {
  const { fillFor } = world().fill, plain = (o) => ({ ...o });
  assert.deepEqual(plain(fillFor(PHONE)), { gap: 62, full: 874, why: 'short' });
  assert.deepEqual(plain(fillFor({ ...PHONE, sw: 430, sh: 932, iw: 430, ih: 873, top: 59 })), { gap: 59, full: 932, why: 'short' }, 'an iPhone 15 Pro Max');
  assert.deepEqual(plain(fillFor({ ...PHONE, sw: 874, sh: 402 })), { gap: 62, full: 874, why: 'short' }, 'whichever way round the screen is reported');
  assert.equal(fillFor({ ...PHONE, top: 61 }).gap, 62, 'a point of rounding is not a reason to leave the band');
});

test('fillFor: everything else is left alone, and says why', () => {
  const { fillFor } = world().fill, why = (o) => { const r = fillFor({ ...PHONE, ...o }); assert.equal(r.gap, 0, JSON.stringify(o)); assert.equal(r.full, 0); return r.why; };
  assert.equal(why({ standalone: false }), 'tab', 'a browser tab, or the game inside Claude');
  assert.equal(why({ ih: 874 }), 'fits');
  assert.equal(why({ ih: 870 }), 'fits', 'a few points are not a band');
  assert.equal(why({ ih: 500 }), 'odd', 'far too short to be the status bar');
  assert.equal(why({ iw: 320 }), 'window', 'beside another app on an iPad');
  assert.equal(why({ bottom: 0 }), 'edge', 'nothing says the page reaches the bottom of the screen');
  assert.equal(why({ top: 0 }), 'bar', 'the page starts below the status bar: it already ends at the bottom');
  assert.equal(why({ top: 47 }), 'bar', 'short by something other than the status bar');
  assert.equal(why({ sw: 500, sh: 500, iw: 500, ih: 440, top: 60 }), 'window', 'a square screen has no upright');
});

test('fillFor: sideways the status bar is gone, so it goes by what was seen upright', () => {
  const { fillFor } = world().fill, side = { standalone: true, sw: 430, sh: 932, iw: 932, ih: 371, top: 0, bottom: 21 };
  assert.deepEqual({ ...fillFor({ ...side, atTop: true }) }, { gap: 59, full: 430, why: 'short' });
  assert.equal(fillFor({ ...side, atTop: false }).why, 'end', 'never seen upright: the band may be at the top, where nothing can be added');
  assert.equal(fillFor({ ...side, atTop: true, bottom: 0 }).why, 'edge');
  assert.equal(fillFor({ ...side, atTop: true, ih: 430 }).why, 'fits');
});

test('a short page is made as tall as the screen at once, and confirmed when it cannot be scrolled', () => {
  const w = world();
  assert.ok(w.classes.has('fill'), 'filled by the time the script has run: nothing is laid out at the short height first');
  assert.equal(w.vars.get('--fill-h'), '874px'); assert.equal(w.vars.get('--fill-gap'), '62px');
  assert.deepEqual({ on: w.fill.state().on, gap: w.fill.state().gap, full: w.fill.state().full, sure: w.fill.state().sure }, { on: true, gap: 62, full: 874, sure: false });
  assert.match(w.fill.say(), /^Screen 402 x 874, page 402 x 812, edges 62 0 34 0\. Home Screen app: filled 62 more \(checking\)\.$/);
  assert.deepEqual(w.scrolls, [62], 'it tries to scroll to the added part');
  w.pass(260);
  assert.equal(w.win.scrollY, 0);
  assert.equal(w.fill.state().sure, true);
  assert.ok(w.classes.has('fill'));
  assert.deepEqual(w.scrolls, [62], 'it did not move, so nothing moves it back');
  assert.equal(w.store['angry-terds-top'], '1', 'seen under the status bar: remembered for when the phone is sideways');
  assert.match(w.fill.say(), /Home Screen app: filled 62 more\.$/);
  assert.equal(w.said.at(-1).sure, true, 'whoever shows it is told');
  w.pass(5000);
  assert.ok(w.classes.has('fill') && w.fill.state().sure, 'later looks find it as it should be and leave it');
  assert.equal(w.scrolls.filter((y) => y === 62).length, 2, 'asked once more when the page has been shown, and never after that');
  assert.ok(w.scrolls.every((y) => y === 62), 'a page that did not move is not moved back');
  assert.equal(w.said.filter((s) => s.sure).length, 1, 'and nobody is told twice');
});

test('a view that had nothing to scroll at first is asked again once the page has been shown', () => {
  const w = world({ tall: 874 });                                           // at first the view answers as if the page fitted
  w.pass(260);
  assert.equal(w.fill.state().sure, true);
  w.tall(812);                                                              // shown: it is 812 tall after all
  w.on.load(); w.pass(400);
  assert.equal(w.win.scrollY, 62);
  w.pass(260);
  assert.ok(!w.classes.has('fill')); assert.equal(w.fill.state().why, 'scrolls'); assert.equal(w.win.scrollY, 0);
});

test('where the page rests is not assumed to be called 0', () => {
  const w = world({ tall: 874, rest: 62 });                                 // a view that calls its resting place 62
  assert.deepEqual(w.scrolls, [124], 'asked to go the gap further than where it is');
  w.pass(260);
  assert.equal(w.fill.state().sure, true);
  assert.equal(w.win.scrollY, 62, 'it did not move, and was not sent anywhere');
  assert.match(w.fill.say(), /filled 62 more\. Rests at 62\.$/, 'and Settings says so, for whoever has to work out what iOS did');
  w.win.scrollY = 80; w.on.scroll();
  assert.equal(w.win.scrollY, 62, 'moved later, it is put back where it rested');
});

test('a page that scrolls once it is taller goes back to its own height, and is not tried again', () => {
  const w = world({ tall: 812 });                                           // the view really is 812 tall
  assert.ok(w.classes.has('fill'));
  assert.equal(w.win.scrollY, 62, 'the added part can be scrolled to: it is below what can be seen');
  w.pass(260);
  assert.ok(!w.classes.has('fill'));
  assert.ok(!w.vars.has('--fill-h') && !w.vars.has('--fill-gap'));
  assert.equal(w.win.scrollY, 0, 'and the page is back where it was');
  assert.equal(w.fill.state().why, 'scrolls');
  assert.match(w.fill.say(), /Home Screen app: the page scrolls when made taller\.$/);
  assert.equal(w.store['angry-terds-top'], undefined, 'nothing is remembered from a try that failed');
  const tries = w.scrolls.filter((y) => y === 62).length;
  w.pass(5000); w.on.resize(); w.pass(1000);
  assert.ok(!w.classes.has('fill') && w.scrolls.filter((y) => y === 62).length === tries, 'the same sizes are not tried twice');
  w.win.innerHeight = 815; w.win.insets.top = 59;                           // another size is another question
  w.on.resize();
  assert.ok(w.classes.has('fill'));
});

test('a browser tab, and the game inside Claude, are never touched', () => {
  const w = world({ standalone: false });
  w.pass(5000);
  assert.ok(!w.classes.has('fill') && w.vars.size === 0 && w.scrolls.length === 0);
  assert.equal(w.fill.state().why, 'tab');
  assert.match(w.fill.say(), /Browser: a browser tab\.$/);
});

test('it follows the page: a band that goes away is given back, one that appears is filled', () => {
  const w = world({ ih: 874, top: 62 });                                    // a phone that lays the page out right
  w.pass(5000);
  assert.ok(!w.classes.has('fill')); assert.equal(w.fill.state().why, 'fits');
  w.win.innerHeight = 812; w.on.pageshow();                                 // back from another app, 62 short
  assert.ok(w.classes.has('fill'));
  w.pass(400);
  assert.equal(w.fill.state().sure, true);
  w.win.innerHeight = 874; w.on.resize();
  assert.ok(!w.classes.has('fill') && !w.vars.has('--fill-h'));
  assert.equal(w.fill.state().sure, false);
  w.win.innerHeight = 812;
  w.pass(380);                                                              // no event at all: the look that follows every event finds it
  assert.ok(w.classes.has('fill'));
});

test('sideways it fills only once the app has been seen under the status bar', () => {
  const side = { sw: 430, sh: 932, iw: 932, ih: 371, top: 0, bottom: 21, tall: 430 };
  const first = world(side);
  first.pass(5000);
  assert.ok(!first.classes.has('fill')); assert.equal(first.fill.state().why, 'end');
  const later = world({ ...side, store: { 'angry-terds-top': '1' } });
  assert.ok(later.classes.has('fill')); assert.equal(later.vars.get('--fill-h'), '430px'); assert.equal(later.vars.get('--fill-gap'), '59px');
  later.pass(260);
  assert.equal(later.fill.state().sure, true);
});

test('a filled page that gets moved is put back, unless somebody is typing', () => {
  const w = world();
  w.pass(300);
  w.win.scrollY = 40; w.typing = { tagName: 'INPUT' };
  w.on.scroll();
  assert.equal(w.win.scrollY, 40, 'the keyboard brought a field into view: left alone');
  w.typing = null;
  w.docOn.focusout(); w.pass(150);
  assert.equal(w.win.scrollY, 0);
  w.win.scrollY = 12; w.on.scroll();
  assert.equal(w.win.scrollY, 0);
});

test('a device that will not store anything still gets its screen filled', () => {
  const w = world({ storage: 'closed' });
  w.pass(300);
  assert.ok(w.classes.has('fill')); assert.equal(w.fill.state().sure, true);
});
