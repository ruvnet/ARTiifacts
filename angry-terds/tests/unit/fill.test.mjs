// web/fill.js: the script that fills the screen of an iPhone Home Screen app whose page iOS made shorter than the
// screen. Run here in a stand-in for a page: a screen, a view, insets, a store and a clock the test controls.
//
// The stand-in ANSWERS. That is the point of it: the first version of the script was tested against a page whose
// height never changed, shipped, and made an iPhone flicker, because an iPhone answers a taller document with a
// taller page height. So a device here is a rule for what the page reads back, given what the script has done to
// it, and every device (the one the iPhone turned out to be, and ones made up to be worse) has to end with a page
// that holds still.
// The same file runs in real browsers in tests/visual/fill.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SRC = fs.readFileSync(process.env.TERD_FILL_SRC || new URL('../../web/fill.js', import.meta.url), 'utf8');   // TERD_FILL_SRC: an older copy, to see these tests fail on it
// an iPhone 16 Pro as its Home Screen app reports it: the page 62 short of the screen, under a 62 point status bar
const PHONE = { standalone: true, sw: 402, sh: 874, iw: 402, ih: 812, top: 62, bottom: 34 };

/**
 * A page on a device.
 *   view    how tall the view really is: a document no taller than it cannot be scrolled
 *   layout  how tall the page is laid out when nothing has been done to it (what 100% comes to)
 *   reads   what the page reads back as its height: 'follows' (as much of the document as the view shows, which is
 *           what the iPhone does), 'stays' (the layout height, whatever the document does), or a function of the
 *           stand-in for a device with ideas of its own
 *   lag     how long the device takes to answer a change, in ms. It says so with a resize event.
 */
function world({ standalone = true, sw = 402, sh = 874, iw = 402, layout = 812, view = 874, reads = 'follows', lag = 30, top = 62, right = 0, bottom = 34, left = 0, rest = 0, store = {}, storage = 'open', insets = null, wide = null } = {}) {
  const w = { vars: new Map(), classes: new Set(), on: {}, docOn: {}, timers: [], now: 0, scrolls: [], said: [], store, typing: null, toggles: 0, fills: 0, view, layout, iw, due: null };
  const style = { setProperty: (k, v) => w.vars.set(k, v), removeProperty: (k) => w.vars.delete(k) };
  const toggle = (name, on) => { const had = w.classes.has(name); if (on) w.classes.add(name); else w.classes.delete(name); if (name === 'fill' && had !== !!on) { w.toggles += 1; if (on) w.fills += 1; } };
  const root = { style, classList: { toggle }, scrollTop: 0 };
  w.filled = () => w.classes.has('fill');
  w.doc = () => (w.vars.has('--fill-h') ? parseFloat(w.vars.get('--fill-h')) : w.layout);
  const target = () => (typeof reads === 'function' ? reads(w) : reads === 'stays' ? w.layout : Math.min(w.view, w.doc()));
  const win = {
    navigator: { standalone }, screen: { width: sw, height: sh }, innerWidth: iw, innerHeight: target(), scrollY: rest,
    performance: { now: () => w.now },
    document: {
      documentElement: root, body: { appendChild() {}, scrollTop: 0 }, visibilityState: 'visible',
      get activeElement() { return w.typing; },
      createElement: () => ({ style: {} }),
      addEventListener: (type, fn) => { w.docOn[type] = fn; },
    },
    getComputedStyle: () => { const e = insets ? insets(w) : { top, right, bottom, left }; return { paddingTop: e.top + 'px', paddingRight: (e.right || 0) + 'px', paddingBottom: e.bottom + 'px', paddingLeft: (e.left || 0) + 'px' }; },
    // a view shows `view` of the document: the rest can be scrolled to, and no further (`rest` is what it calls its resting place)
    scrollTo: (x, y) => { win.scrollY = Math.max(rest, Math.min(y, rest + Math.max(0, w.doc() - w.view))); w.scrolls.push(y); },
    setTimeout: (fn, ms) => { w.timers.push({ fn, at: w.now + ms, id: w.timers.length + 1 }); return w.timers.length; },
    clearTimeout: (id) => { const t = w.timers.find((x) => x.id === id); if (t) t.fn = null; },
    addEventListener: (type, fn) => { w.on[type] = fn; },
    localStorage: {
      getItem: (k) => { if (storage === 'closed') throw new Error('SecurityError'); return k in w.store ? w.store[k] : null; },
      setItem: (k, v) => { if (storage === 'closed') throw new Error('SecurityError'); w.store[k] = String(v); },
    },
  };
  w.win = win;
  /** Lets `ms` of the page's time pass, in steps of 10: timers run, and the device answers what was done to the page. */
  w.pass = (ms) => {
    for (const end = w.now + ms; w.now < end;) {
      w.now += 10;
      for (const t of [...w.timers]) if (t.fn && t.at <= w.now) { const fn = t.fn; t.fn = null; fn(); }
      const ih = target(), width = wide ? wide(w) : w.iw;
      if (ih === win.innerHeight && width === win.innerWidth) w.due = null;
      else if (!w.due) w.due = w.now + lag;
      else if (w.now >= w.due) { win.innerHeight = ih; win.innerWidth = width; w.due = null; if (w.on.resize) w.on.resize(); }
    }
  };
  /** The phone is turned, or the app comes back another size: new numbers, announced by a resize. */
  w.turn = (to) => { Object.assign(w, to); };
  vm.runInNewContext(SRC, win);
  w.fill = win.terdFill;
  w.fill.onchange = (s) => w.said.push(s);
  return w;
}
const stays = { reads: 'stays' };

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

test('the iPhone: its page reads taller once the document is, and the fill stays', () => {
  const w = world();                                                        // reads 'follows': what the phone did
  assert.ok(w.filled(), 'filled by the time the script has run: nothing is laid out at the short height first');
  assert.equal(w.vars.get('--fill-h'), '874px'); assert.equal(w.vars.get('--fill-gap'), '62px');
  assert.ok(!w.classes.has('shown'), 'the device has not answered yet');
  assert.match(w.fill.say(), /^Screen 402 x 874, page 402 x 812, edges 62 0 34 0\. Home Screen app: filled 62 more, checking\.$/);
  w.pass(100);
  assert.equal(w.win.innerHeight, 874, 'the device has answered: the page reads as tall as the screen');
  assert.ok(w.filled(), 'and that is not a reason to take the fill away (the first version did, and flickered)');
  assert.ok(w.classes.has('shown'), 'it is taken as the answer: the view took the taller page, and nothing more is asked');
  assert.equal(w.fill.state().sure, true);
  assert.equal(w.store['angry-terds-top'], '1', 'seen under the status bar: remembered for when the phone is sideways');
  assert.match(w.fill.say(), /^Screen 402 x 874, page 402 x 812, 874 once filled, edges 62 0 34 0\. Home Screen app: filled 62 more\.$/);
  w.pass(20000);
  for (let i = 0; i < 50; i += 1) { w.on.resize(); w.on.focus(); w.on.pageshow(); w.pass(40); }
  assert.equal(w.toggles, 1, 'filled once, and never touched again');
  assert.deepEqual(w.scrolls, [], 'a page that answered is not asked to scroll');
  assert.equal(w.said.filter((s) => s.shown).length, 1, 'whoever shows it is told once');
});

test('no device makes it flicker: whatever a page reads back, the fill is decided once', async (t) => {
  // each device is a rule for what the page reads back. The last ones are made up to be as unhelpful as possible.
  const devices = {
    'answers at once': { lag: 0 },
    'answers after a third of a second': { lag: 330 },
    'answers after two seconds': { lag: 2000 },
    'never answers': stays,
    'drops its bottom inset once filled': { insets: (w) => ({ top: 62, bottom: w.filled() ? 0 : 34 }) },
    'drops its top inset once filled': { insets: (w) => ({ top: w.filled() ? 0 : 62, bottom: 34 }) },
    'reads a point more or less from one look to the next': { reads: (w) => Math.min(w.view, w.doc()) + (Math.floor(w.now / 10) % 3) - 1 },
    'reads short and tall in turn, whatever is done': { reads: (w) => (Math.floor(w.now / 50) % 2 ? 874 : 812), lag: 0 },
    'reads the opposite of what it is given': { reads: (w) => (w.filled() ? 812 : 874), lag: 0 },
    'reads short only while it is not filled, and says so late': { reads: (w) => (w.filled() ? 874 : 812), lag: 500 },
    // a short view whose page reads a different height at every look: once refused it must stay refused
    'scrolls, and reads another height each time': { view: 812, reads: (w) => 812 - (Math.floor(w.now / 130) % 5), lag: 0 },
    'scrolls, and answers late': { view: 812, reads: 'stays', lag: 400 },
  };
  for (const [name, device] of Object.entries(devices)) {
    await t.test(name, () => {
      const w = world(device);
      w.pass(6000);
      const early = w.toggles;
      for (let i = 0; i < 200; i += 1) { if (i % 7 === 0) w.on.resize(); if (i % 13 === 0) w.on.focus(); w.pass(100); }
      assert.ok(early <= 2, `${early} changes in the first six seconds`);
      assert.equal(w.toggles, early, 'and none after that');
      assert.ok(w.fills <= 1, `filled ${w.fills} times`);
      assert.equal(w.win.scrollY, 0, 'and the page is where it rests');
    });
  }
});

test('a device that keeps reading short: filled, and the page is asked whether it scrolls', () => {
  const w = world(stays);
  assert.ok(w.filled());
  w.pass(600);
  assert.deepEqual(w.scrolls, [], 'it waits a moment for an answer before it asks');
  assert.equal(w.fill.state().sure, false);
  w.pass(60);
  assert.deepEqual(w.scrolls, [62], 'asked to go the height of the added part');
  w.pass(260);
  assert.equal(w.win.scrollY, 0);
  assert.equal(w.fill.state().sure, true);
  assert.ok(w.filled() && !w.classes.has('shown'), 'it did not move: the fill stays');
  assert.equal(w.store['angry-terds-top'], '1');
  assert.match(w.fill.say(), /page 402 x 812, edges 62 0 34 0\. Home Screen app: filled 62 more, and the page does not scroll\.$/);
  w.pass(5000);
  assert.deepEqual(w.scrolls, [62, 62], 'asked once more when the page has been shown, and never after that');
  assert.equal(w.toggles, 1);
  assert.equal(w.said.filter((s) => s.sure).length, 1, 'and nobody is told twice');
});

test('a view that really is short: the taller page scrolls, so the fill is taken away for good', () => {
  const w = world({ ...stays, view: 812 });
  assert.ok(w.filled());
  w.pass(650);
  assert.equal(w.win.scrollY, 62, 'the added part can be scrolled to: it is below what can be seen');
  w.pass(260);
  assert.ok(!w.filled());
  assert.ok(!w.vars.has('--fill-h') && !w.vars.has('--fill-gap'));
  assert.equal(w.win.scrollY, 0, 'and the page is back where it was');
  assert.equal(w.fill.state().why, 'scrolls');
  assert.match(w.fill.say(), /Home Screen app: the page scrolls when made taller\.$/);
  assert.equal(w.store['angry-terds-top'], undefined, 'nothing is remembered from a try that failed');
  for (let i = 0; i < 40; i += 1) { w.on.resize(); w.on.pageshow(); w.pass(250); }
  assert.equal(w.toggles, 2, 'on once, off once, and never tried again in this visit');
});

test('a view that had nothing to scroll at first is asked again once the page has been shown', () => {
  const w = world(stays);                                                   // at first the view answers as if the page fitted
  w.pass(1000);
  assert.equal(w.fill.state().sure, true);
  w.turn({ view: 812 });                                                    // shown: it is 812 tall after all
  w.pass(1500);
  assert.equal(w.win.scrollY, 62);
  w.pass(260);
  assert.ok(!w.filled()); assert.equal(w.fill.state().why, 'scrolls'); assert.equal(w.win.scrollY, 0);
});

test('where the page rests is not assumed to be called 0', () => {
  const w = world({ ...stays, rest: 62 });                                  // a view that calls its resting place 62
  w.pass(650);
  assert.deepEqual(w.scrolls, [124], 'asked to go the gap further than where it is');
  w.pass(260);
  assert.equal(w.fill.state().sure, true);
  assert.equal(w.win.scrollY, 62, 'it did not move, and was not sent anywhere');
  assert.match(w.fill.say(), /and the page does not scroll\. Rests at 62\.$/, 'and Settings says so, for whoever has to work out what iOS did');
});

test('a browser tab, and the game inside Claude, are never touched', () => {
  const w = world({ standalone: false, layout: 812 });
  w.pass(5000);
  for (let i = 0; i < 20; i += 1) { w.on.resize(); w.pass(100); }
  assert.ok(!w.filled() && w.vars.size === 0 && w.scrolls.length === 0 && w.toggles === 0);
  assert.equal(w.fill.state().why, 'tab');
  assert.match(w.fill.say(), /Browser: a browser tab\.$/);
});

test('a band that appears later is filled, after two looks that agree', () => {
  const w = world({ layout: 874 });                                         // a phone that lays the page out right
  w.pass(5000);
  assert.ok(!w.filled()); assert.equal(w.fill.state().why, 'fits');
  w.turn({ layout: 812 });                                                  // back from another app, 62 short
  w.pass(40);
  assert.equal(w.win.innerHeight, 812);
  assert.ok(!w.filled(), 'one look is not enough once the page is up: the numbers may still be moving');
  w.pass(200);
  assert.ok(w.filled());
  w.pass(200);
  assert.ok(w.classes.has('shown'));
  assert.equal(w.toggles, 1);
});

test('turning the phone: the fill is given up, measured again once the numbers settle, and taken again if still short', () => {
  const w = world();
  w.pass(1000);
  assert.ok(w.classes.has('shown'));
  // sideways the phone lays the page out right (as iPhones do after a turn): 874 wide, 402 tall
  w.turn({ iw: 874, layout: 402, view: 402 });
  w.pass(40);
  assert.ok(!w.filled(), 'another frame: what was decided upright does not hold');
  assert.equal(w.fill.state().why, 'turned');
  w.pass(1000);
  assert.ok(!w.filled()); assert.equal(w.fill.state().why, 'fits');
  // upright again, and short again
  w.turn({ iw: 402, layout: 812, view: 874 });
  w.pass(1000);
  assert.ok(w.filled() && w.classes.has('shown'));
  assert.equal(w.toggles, 3, 'on, off for the turn, on again: three changes for two turns of the phone');
  w.pass(10000);
  assert.equal(w.toggles, 3);
});

test('turning the phone again and again does not wear the fill out, unless it is done seven times in a minute', () => {
  const w = world();
  const round = () => { w.turn({ iw: 874, layout: 402, view: 402 }); w.pass(1500); w.turn({ iw: 402, layout: 812, view: 874 }); w.pass(1500); };
  w.pass(1000);
  for (let i = 0; i < 4; i += 1) { round(); assert.ok(w.filled(), `upright again after turn ${i + 1}: filled`); w.pass(12000); }
  assert.equal(w.fill.state().frozen, false);
  for (let i = 0; i < 8; i += 1) round();                                   // somebody spinning the phone
  assert.equal(w.fill.state().frozen, true, 'seven fills inside a minute: it stops');
  assert.ok(!w.filled());
});

test('a frame that is fought over is left alone for the rest of the visit', () => {
  // a device that answers every fill by changing its width, and every give-up by changing it back: each time the
  // page looks like a new frame, short again. Nothing real does this. The counter is for what nobody thought of.
  const w = world({ wide: (v) => (v.filled() ? 480 : 402), lag: 0 });
  w.pass(15000);
  assert.ok(!w.filled());
  assert.equal(w.fill.state().why, 'unsteady');
  assert.equal(w.fill.state().frozen, true);
  assert.ok(w.fills <= 2, `filled ${w.fills} times before it was stopped`);
  assert.ok(w.now >= 15000 && w.toggles <= 4, `${w.toggles} changes of the page in all`);
  const then = w.toggles;
  for (let i = 0; i < 50; i += 1) { w.on.resize(); w.pass(200); }
  assert.equal(w.toggles, then, 'and that is final');
  assert.match(w.fill.say(), /the height would not hold still, so it is left alone\.$/);
});

test('sideways it fills only once the app has been seen under the status bar', () => {
  const side = { sw: 430, sh: 932, iw: 932, layout: 371, view: 430, top: 0, bottom: 21 };
  const first = world(side);
  first.pass(5000);
  assert.ok(!first.filled()); assert.equal(first.fill.state().why, 'end');
  const later = world({ ...side, store: { 'angry-terds-top': '1' } });
  assert.ok(later.filled()); assert.equal(later.vars.get('--fill-h'), '430px'); assert.equal(later.vars.get('--fill-gap'), '59px');
  later.pass(300);
  assert.ok(later.classes.has('shown'));
});

test('a filled page that a text field moved is put back when nobody is typing, and never on a scroll event', () => {
  const w = world();
  w.pass(1000);
  assert.equal(w.on.scroll, undefined, 'it does not listen for scrolling at all: two things pulling at one page is how a screen shakes');
  w.win.scrollY = 40; w.typing = { tagName: 'INPUT' };
  w.docOn.focusout(); w.pass(150);
  assert.equal(w.win.scrollY, 40, 'the keyboard brought a field into view and somebody is typing in the next one: left alone');
  w.typing = null;
  w.docOn.focusout(); w.pass(150);
  assert.equal(w.win.scrollY, 0);
});

test('a device that will not store anything still gets its screen filled', () => {
  const w = world({ storage: 'closed' });
  w.pass(300);
  assert.ok(w.filled() && w.classes.has('shown'));
});
