// Lead-owned shell logic: aim mapping, save data, camera framing, pointer handling.
import test from 'node:test';
import assert from 'node:assert/strict';

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg || ''} expected ${b} +- ${eps}, got ${a}`);

test('aim: pulling back and down launches up and forward', async () => {
  const { aimFromDrag } = await import('../../web/src/aim.js');
  const a = aimFromDrag(-100, 60, 120, 0);
  near(a.angle, Math.atan2(60, 100), 1e-9, 'angle');
  near(a.power, Math.hypot(100, 60) / 120, 1e-9, 'power');
});

test('aim: power clamps at 1 and tiny drags keep the previous angle', async () => {
  const { aimFromDrag } = await import('../../web/src/aim.js');
  assert.equal(aimFromDrag(-500, 300, 120, 0).power, 1);
  const tiny = aimFromDrag(-1, 1, 120, 0.7);
  assert.equal(tiny.angle, 0.7);
  assert.ok(tiny.power < 0.05);
});

test('aim: a drag toward the target cannot fire backward', async () => {
  const { aimFromDrag, MIN_ANGLE, MAX_ANGLE } = await import('../../web/src/aim.js');
  const back = aimFromDrag(100, -5, 120, 0);       // would launch left and slightly down
  assert.ok(back.angle >= MIN_ANGLE && back.angle <= MAX_ANGLE, 'clamped into the forward arc');
  const up = aimFromDrag(30, 100, 120, 0);         // would launch up and a bit backward
  assert.equal(up.angle, MAX_ANGLE);
  const down = aimFromDrag(-20, -100, 120, 0);     // would launch steeply down
  assert.equal(down.angle, MIN_ANGLE);
});

test('aim: only a real pull fires', async () => {
  const { shouldFire } = await import('../../web/src/aim.js');
  assert.equal(shouldFire(0.05), false);
  assert.equal(shouldFire(0.19), false);
  assert.equal(shouldFire(0.2), true);
});

const IDS = ['w1-1', 'w1-2', 'w1-3', 'w1-4', 'w1-5', 'w2-1'];

test('save: defaults, and what is stored comes back', async () => {
  const { loadSave, packSave, recordOf } = await import('../../web/src/save.js');
  const fresh = loadSave(IDS, null);
  assert.deepEqual(fresh.stars, new Array(6).fill(0));
  assert.equal(fresh.unlocked, 1);
  assert.equal(fresh.sound, true);
  assert.deepEqual(fresh.more.map((m) => m.stars.length), [6, 6]);
  fresh.stars[1] = 2; fresh.best[1] = 1200; fresh.unlocked = 3; recordOf(fresh, 2).stars[1] = 3; recordOf(fresh, 2).best[1] = 900; fresh.music = false;
  fresh.endless = { stage: 9, score: 77, run: { seed: 5, n: 4, hearts: 2, score: 60 } }; fresh.daily = { last: 12, streak: 3, stars: 2, best: 10, code: 'ATR1.abc_-9', posted: 8, sim: '0a1b2c3d' };
  const again = loadSave(IDS, JSON.parse(JSON.stringify(packSave(fresh, IDS))));
  assert.deepEqual(again, fresh);
});

test('save: the Daily keeps its best game as a code for the board, and only something shaped like one', async () => {
  const { loadSave } = await import('../../web/src/save.js');
  const daily = (d) => loadSave(IDS, { v: 2, levels: {}, daily: d }).daily;
  assert.deepEqual(daily({ last: 5, streak: 2, stars: 3, best: 900 }), { last: 5, streak: 2, stars: 3, best: 900, code: '', posted: 0, sim: '' }, 'a save from before the board');
  assert.deepEqual(daily({ last: 5, streak: 2, stars: 3, best: 900, code: 'ATR1.QUJD', posted: 700, sim: '51145932' }), { last: 5, streak: 2, stars: 3, best: 900, code: 'ATR1.QUJD', posted: 700, sim: '51145932' });
  for (const junk of [5, null, {}, 'XYZ', '5114593', '51145932 ', '<b>']) assert.equal(daily({ last: 5, sim: junk }).sim, '', String(junk));
  for (const junk of [5, null, {}, ['ATR1.x'], 'ATL1.QUJD', 'ATR1.<b>', 'ATR1.a b', 'ATR1.', 'ATR1.' + 'A'.repeat(2000)]) assert.equal(daily({ last: 5, code: junk }).code, '', String(junk).slice(0, 20));
  assert.equal(daily({ last: 5, posted: -4 }).posted, 0); assert.equal(daily({ last: 5, posted: 'x' }).posted, 0);
});

test('save: nonsense is clamped, unknown versions are ignored', async () => {
  const { loadSave } = await import('../../web/src/save.js');
  const s = loadSave(IDS, { v: 2, open: 'w9-9', levels: { 'w1-1': [9, 1200.7, -2, 'x'], 'w8-8': [3, 3], 'w1-2': 'x' }, sound: false, endless: { stage: -4, run: { n: 3, hearts: 0 } } });
  assert.equal(s.stars[0], 3); assert.equal(s.best[0], 1200); assert.equal(s.more[0].stars[0], 0); assert.equal(s.more[0].best[0], 0);
  assert.equal(s.unlocked, 2, 'a beaten level opens the next'); assert.equal(s.sound, false);
  assert.equal(s.endless.stage, 0); assert.equal(s.endless.run, null, 'a run without hearts is over');
  // a run begun today: its seed is the clock's seconds, far past a billion, and must come back as it was saved
  const now = loadSave(IDS, { v: 2, levels: {}, endless: { stage: 3, score: 10, run: { seed: 1798156800, n: 4, hearts: 2, score: 900 } } });
  assert.deepEqual(now.endless.run, { seed: 1798156800, n: 4, hearts: 2, score: 900 });
  assert.equal(loadSave(IDS, { v: 2, levels: {}, endless: { run: { seed: 'x', n: 1, hearts: 1 } } }).endless.run.seed, 0, 'a seed that is no number is a seed all the same');
  assert.equal(loadSave(IDS, { v: 2, levels: {}, endless: { run: { seed: -5, n: 1, hearts: 1 } } }).endless.run.seed, 4294967291, 'and never negative');
  assert.equal(loadSave(IDS, { v: 7, open: 'w2-1' }).unlocked, 1);
});

test('save: progress from the 15-level game keeps its stars on the right levels, and nobody loses access', async () => {
  const { loadSave } = await import('../../web/src/save.js');
  const { LEVELS } = await import('../../web/src/levels/levels.js');
  const ids = LEVELS.map((l) => l.id), at = (name) => LEVELS.findIndex((l) => l.name === name);
  const old = { v: 1, stars: [3, 2, 1, 3, 1, 0], best: [100, 200, 300, 400, 500], unlocked: 6, sound: false, music: true, haptics: false, tutorial: 1 };
  const s = loadSave(ids, old);
  assert.equal(s.stars[at('Three Storey Throne')], 3); assert.equal(s.best[at('Three Storey Throne')], 400);
  assert.equal(s.stars[at('Thin Ice')], 1); assert.equal(s.stars[at('Plunger Party')], 0);
  assert.equal(s.unlocked, at('Frozen Thrones') + 1); assert.equal(s.sound, false); assert.equal(s.haptics, false); assert.equal(s.tutorial, 1);
  const king = loadSave(ids, { v: 1, stars: new Array(15).fill(1), best: [], unlocked: 15 });
  // with the old King beaten, the first stage of the world that came after him is open
  assert.equal(king.unlocked, at('The Toilet King') + 2); assert.equal(king.stars[at('The Toilet King')], 1);
});

test('save: vibration is on by default, stays on for saves made before it existed, and can be turned off', async () => {
  const { loadSave } = await import('../../web/src/save.js');
  assert.equal(loadSave(IDS, null).haptics, true);
  assert.equal(loadSave(IDS, { v: 1, stars: [], best: [], unlocked: 3 }).haptics, true);
  assert.equal(loadSave(IDS, { v: 1, stars: [], best: [], unlocked: 3, haptics: false }).haptics, false);
});

test('save: the old key is read when there is no new one, and is left as it was', async () => {
  const { loadSave, storeSave } = await import('../../web/src/save.js');
  const prev = globalThis.localStorage, box = new Map([['angry-terds-save-v1', JSON.stringify({ v: 1, stars: [2], best: [50], unlocked: 2 })]]);
  globalThis.localStorage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => { box.set(k, v); } };
  try {
    const s = loadSave(IDS); assert.equal(s.stars[0], 2);
    s.stars[1] = 3; storeSave(s, IDS);
    assert.equal(loadSave(IDS).stars[1], 3); assert.equal(JSON.parse(box.get('angry-terds-save-v1')).stars.length, 1);
  } finally { globalThis.localStorage = prev; }
});

test('save: storage that throws never breaks the game', async () => {
  const { loadSave, storeSave } = await import('../../web/src/save.js');
  const prev = globalThis.localStorage;
  globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  try {
    assert.equal(loadSave(IDS).unlocked, 1);
    assert.doesNotThrow(() => storeSave(loadSave(IDS), IDS));
  } finally { globalThis.localStorage = prev; }
});

test('PLAY moves on to Remixes and then Twists once every original is beaten; versions open with their original', async () => {
  const { nextUp, isOpen } = await import('../../web/src/rules.js');
  const save = { unlocked: 2, stars: [3, 0, 0], more: [{ stars: [1, 0, 0] }, { stars: [0, 0, 0] }] };
  assert.deepEqual(nextUp(save, 3), { index: 1, mode: 0 });
  assert.deepEqual([isOpen(save, 1, 0), isOpen(save, 2, 0), isOpen(save, 0, 1), isOpen(save, 1, 2)], [true, false, true, false]);
  Object.assign(save, { unlocked: 3, stars: [1, 1, 1] });
  assert.deepEqual(nextUp(save, 3), { index: 1, mode: 1 });
  save.more[0].stars = [1, 1, 1]; assert.deepEqual(nextUp(save, 3), { index: 0, mode: 2 });
  save.more[1].stars = [1, 1, 1]; assert.deepEqual(nextUp(save, 3), { index: 2, mode: 0 });
});

test('camera: portrait phone frames the whole level with the ground in the lower third', async () => {
  const { CameraRig } = await import('../../web/src/camera.js');
  const rig = new CameraRig();
  rig.resize(390, 780);
  rig.setOverview(-7.45, 7.0, 7.2); rig.toOverview(); rig.snap(); rig.update(0);
  const p = { x: 0, y: 0 };
  assert.ok(rig.worldToScreen(-7.45, 0, p).x >= -1, 'left edge visible');
  assert.ok(rig.worldToScreen(7.0, 0, p).x <= 391, 'right edge visible');
  near(rig.worldToScreen(0, 0, p).y / 780, 0.7, 0.035, 'ground line at about 70% of the height');
  assert.ok(rig.ppu > 24, `at least 24 px per unit, got ${rig.ppu}`);
});

test('camera: landscape fits the sky the arc needs', async () => {
  const { CameraRig } = await import('../../web/src/camera.js');
  const rig = new CameraRig();
  rig.resize(844, 390);
  rig.setOverview(-7.45, 7.0, 8); rig.toOverview(); rig.snap(); rig.update(0);
  const p = { x: 0, y: 0 };
  assert.ok(rig.worldToScreen(0, 8, p).y >= -2, 'top of the needed sky is on screen');
  assert.ok(rig.worldToScreen(-7.45, 0, p).x >= -1 && rig.worldToScreen(7.0, 0, p).x <= 845, 'full width visible');
  near(rig.worldToScreen(0, 0, p).y / 390, 0.81, 0.04, 'ground line near the bottom fifth');
});

test('camera: menu framing lifts the scene, shake decays and can be disabled', async () => {
  const { CameraRig } = await import('../../web/src/camera.js');
  const rig = new CameraRig();
  rig.resize(390, 780); rig.setOverview(-7, 7, 7); rig.toOverview(); rig.setMenuFraming(true); rig.snap(); rig.update(0);
  const p = { x: 0, y: 0 };
  assert.ok(rig.worldToScreen(0, 0, p).y / 780 < 0.6, 'ground line raised above the title buttons');
  rig.addTrauma(5); assert.equal(rig.trauma, 1, 'trauma is capped');
  for (let i = 0; i < 120; i++) rig.update(1 / 60);
  assert.equal(rig.trauma, 0, 'trauma decays to zero');
  rig.shake = false; rig.addTrauma(0.5); assert.equal(rig.trauma, 0);
});

test('input: one pointer at a time, every ending is handled, and a drag can be called off from outside it', async () => {
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), { hidden: false });
  const { bindInput } = await import('../../web/src/input.js');
  const freed = [], el = Object.assign(new EventTarget(), { setPointerCapture() {}, releasePointerCapture(id) { freed.push(id); } });
  const log = [];
  bindInput(el, { down: (x, y) => log.push(['down', x, y]), move: (x, y) => log.push(['move', x, y]), up: () => log.push(['up']), cancel: () => log.push(['cancel']), abort: () => log.push(['abort']) });
  const ev = (type, id, x = 0, y = 0, extra = {}) => Object.assign(new Event(type, { cancelable: true }), { pointerId: id, clientX: x, clientY: y, pointerType: 'touch', button: 0, buttons: 1, ...extra });
  el.dispatchEvent(ev('pointerdown', 1, 10, 20));
  el.dispatchEvent(ev('pointermove', 2, 50, 50));            // a pointer that is not down here moves nothing
  el.dispatchEvent(ev('pointermove', 1, 5, 30));
  el.dispatchEvent(ev('pointerup', 1, 5, 30));
  el.dispatchEvent(ev('lostpointercapture', 1));             // after an up this must not cancel again
  assert.deepEqual(log, [['down', 10, 20], ['move', 5, 30], ['up']]);
  log.length = 0;
  el.dispatchEvent(ev('pointerdown', 3, 1, 1));
  el.dispatchEvent(ev('pointercancel', 3));
  el.dispatchEvent(ev('pointerdown', 4, 2, 2));
  globalThis.window.dispatchEvent(new Event('blur'));
  el.dispatchEvent(ev('pointerdown', 5, 3, 3, { pointerType: 'mouse', button: 2 }));   // the right mouse button starts nothing
  assert.deepEqual(log, [['down', 1, 1], ['cancel'], ['down', 2, 2], ['cancel']]);
  // a second finger during a drag calls it off; what either finger does after that is nobody's
  log.length = 0;
  el.dispatchEvent(ev('pointerdown', 6, 10, 10));
  const second = ev('pointerdown', 7, 99, 99); el.dispatchEvent(second);
  el.dispatchEvent(ev('pointermove', 6, 40, 40)); el.dispatchEvent(ev('pointermove', 7, 41, 41));
  el.dispatchEvent(ev('pointerup', 6, 40, 40)); el.dispatchEvent(ev('pointerup', 7, 41, 41));
  assert.deepEqual(log, [['down', 10, 10], ['abort']]);
  assert.ok(second.defaultPrevented && freed.includes(6), 'the first finger is let go of');
  // the next touch is a drag like any other
  log.length = 0;
  el.dispatchEvent(ev('pointerdown', 8, 1, 2)); el.dispatchEvent(ev('pointerup', 8, 1, 2));
  assert.deepEqual(log, [['down', 1, 2], ['up']]);
  // the other mouse button during a drag: seen as a move with that button held, or as the menu it would open
  log.length = 0;
  el.dispatchEvent(ev('pointerdown', 9, 5, 5, { pointerType: 'mouse' }));
  el.dispatchEvent(ev('pointermove', 9, 6, 6, { pointerType: 'mouse', buttons: 1 }));
  el.dispatchEvent(ev('pointermove', 9, 7, 7, { pointerType: 'mouse', buttons: 3 }));
  el.dispatchEvent(ev('pointerup', 9, 7, 7, { pointerType: 'mouse' }));
  el.dispatchEvent(ev('pointerdown', 10, 5, 5, { pointerType: 'mouse' }));
  const menu = new Event('contextmenu', { cancelable: true }); el.dispatchEvent(menu);
  el.dispatchEvent(ev('pointerup', 10, 5, 5, { pointerType: 'mouse' }));
  assert.deepEqual(log, [['down', 5, 5], ['move', 6, 6], ['abort'], ['down', 5, 5], ['abort']]);
  assert.ok(menu.defaultPrevented, 'no browser menu over the stage');
  // a menu with no drag under way calls nothing off
  log.length = 0; el.dispatchEvent(new Event('contextmenu', { cancelable: true })); assert.deepEqual(log, []);
  // where nobody listens for a call-off, it ends like any other interrupted touch
  const plain = Object.assign(new EventTarget(), { setPointerCapture() {} }), seen = [];
  bindInput(plain, { down: () => seen.push('down'), move: () => {}, up: () => seen.push('up'), cancel: () => seen.push('cancel') });
  plain.dispatchEvent(ev('pointerdown', 1)); plain.dispatchEvent(ev('pointerdown', 2));
  assert.deepEqual(seen, ['down', 'cancel']);
});

test('session: the player can choose which terd to throw next', async () => {
  const fs = await import('node:fs');
  const { loadCore } = await import('../../web/src/sim/core.js');
  const { Session } = await import('../../web/src/sim/session.js');
  const core = await loadCore(fs.readFileSync(new URL('../../web/wasm/terd_core.wasm', import.meta.url)));
  const level = JSON.parse(fs.readFileSync(new URL('../fixtures/level-basic.json', import.meta.url), 'utf8'));
  const session = new Session(core, { ...level, ammo: [0, 1, 0, 5] });
  assert.equal(session.currentKind, 0);
  assert.deepEqual(session.remaining(), [{ kind: 0, count: 2 }, { kind: 1, count: 1 }, { kind: 5, count: 1 }]);
  assert.equal(session.select(5), true, 'cow pie moves to the front');
  assert.equal(session.currentKind, 5);
  assert.deepEqual(session.ammo, [5, 0, 1, 0], 'the rest keeps its order');
  assert.equal(session.select(3), false, 'cannot pick a terd the level does not have');
  assert.equal(session.select(5), true, 'picking the current one is a no-op that succeeds');
  const id = session.fire(0.6, 0.6);
  assert.ok(id > 0);
  assert.equal(session.select(1), false, 'no switching while a terd is in flight');
  assert.deepEqual(session.remaining(), [{ kind: 0, count: 2 }, { kind: 1, count: 1 }]);
});

// ---- style v2 shell rules (web/src/rules.js): live stars, map selection, map path
test('rules: live stars light at 40% of the two star score, then at each threshold', async () => {
  const { liveStars } = await import('../../web/src/rules.js');
  const th = [10000, 20000];
  assert.deepEqual([0, 3999, 4000, 9999, 10000, 19999, 20000, 99999].map((s) => liveStars(s, th)), [0, 0, 1, 1, 2, 2, 3, 3]);
});

test('rules: PLAY goes to the first unlocked level without stars, else the last unlocked one', async () => {
  const { firstUnbeaten } = await import('../../web/src/rules.js');
  assert.equal(firstUnbeaten({ unlocked: 1, stars: [0, 0, 0] }), 0);
  assert.equal(firstUnbeaten({ unlocked: 3, stars: [3, 0, 0] }), 1);
  assert.equal(firstUnbeaten({ unlocked: 3, stars: [3, 2, 1] }), 2, 'everything beaten: stay on the last unlocked level');
  assert.equal(firstUnbeaten({ unlocked: 9, stars: [1, 1, 1] }), 2, 'never past the last level');
});

test('rules: the map opens on the level just lost, or moves on after a win', async () => {
  const { mapSelection } = await import('../../web/src/rules.js');
  const save = { unlocked: 3, stars: [3, 0, 0] };
  assert.equal(mapSelection(1, save), 1, 'lost level 2: it stays selected');
  assert.equal(mapSelection(0, save), 1, 'won level 1: the next unbeaten level is selected');
  assert.equal(mapSelection(-1, save), 1, 'from the title: the next unbeaten level');
  const more = { unlocked: 4, stars: [3, 1, 1, 0], more: [{ stars: [2, 0, 0, 0] }, { stars: [0, 1, 1, 0] }] };
  assert.equal(mapSelection(0, more, 1), 1, 'Remix 1 done: the next open Remix'); assert.equal(mapSelection(1, more, 1), 1, 'Remix 2 lost: it stays');
  assert.equal(mapSelection(2, more, 2), 0, 'Twist 3 done: round to the first one left');
});

test('rules: map paths stay inside the map, climb on tall screens and run right on wide ones', async () => {
  const { mapPath } = await import('../../web/src/rules.js');
  for (const n of [1, 3, 4, 5]) {
    const { tall, wide } = mapPath(n);
    assert.equal(tall.length, n); assert.equal(wide.length, n);
    for (const [x, y] of [...tall, ...wide]) assert.ok(x >= 10 && x <= 90 && y >= 12 && y <= 88, `node inside the box: ${x},${y}`);
    for (let k = 1; k < n; k++) {
      assert.ok(tall[k][1] < tall[k - 1][1], 'tall: each level sits above the one before');
      assert.ok(wide[k][0] > wide[k - 1][0], 'wide: each level sits right of the one before');
      assert.ok(Math.hypot(tall[k][0] - tall[k - 1][0], (tall[k][1] - tall[k - 1][1]) * 1.6) >= 24, 'tall: nodes do not collide');
      assert.ok(Math.hypot((wide[k][0] - wide[k - 1][0]) * 2, wide[k][1] - wide[k - 1][1]) >= 30, 'wide: nodes do not collide');
    }
  }
});

// ---- title painting layout (web/src/rules.js): the painting is 1135 x 2043, its art in the top 1040 rows
test('rules: on a tall phone the title painting covers the screen and the logo sits where it was painted', async () => {
  const { titleLayout } = await import('../../web/src/rules.js');
  const t = titleLayout(390, 780);
  assert.equal(t.wide, false);
  assert.ok(t.artW >= 390 - 1e-9 && t.artW * (2043 / 1135) >= 780 - 1e-9, 'covers both ways');
  assert.ok(t.artLeft <= 0 && t.artLeft >= -0.08 * 390, 'crops only a little from each side');
  const s = t.artW / 1135;
  assert.ok(Math.abs(t.logo.left - (t.artLeft + 232 * s)) < 1e-9 && Math.abs(t.logo.width - 652 * s) < 1e-9);
  assert.ok(t.menuTop > 1040 * s - 40 * s && t.menuTop < 780 * 0.62, 'buttons start where the painted water starts');
  assert.ok(t.playW <= 390 * 0.84 + 1e-9);
});

test('rules: on a wide screen the art fits the height and the buttons move beside it', async () => {
  const { titleLayout } = await import('../../web/src/rules.js');
  const t = titleLayout(844, 390);
  assert.equal(t.wide, true);
  assert.ok(Math.abs(t.artW * (1040 / 1135) - 390) < 1e-6, 'the art part is exactly as tall as the screen');
  assert.ok(t.artLeft >= 0 && t.artLeft + t.artW <= 844 * 0.66, 'art on the left');
  assert.ok(t.menuLeft >= t.artLeft + t.artW * 0.9 && t.menuLeft + t.menuW <= 844 + 1e-9, 'menu on the right, on screen');
});

test('rules: in a small or squarish wide frame (a profile card, a tablet) the buttons keep their room and the art gives way', async () => {
  const { titleLayout, PLAY_MIN } = await import('../../web/src/rules.js');
  for (const [w, h] of [[367, 245], [300, 200], [240, 160], [480, 320], [600, 400], [320, 320], [1024, 768]]) {
    const t = titleLayout(w, h), s = t.artW / 1135, id = `${w}x${h}`;
    assert.equal(t.wide, true, id);
    assert.ok(t.menuW >= Math.min(300, w * 0.4) - 1e-9, `${id}: the buttons get 300 px, or 40% of a frame too small for that`);
    assert.ok(Math.abs(t.menuLeft + t.menuW - w) < 1e-9 && t.menuLeft >= t.artLeft + t.artW * 0.94 - 1e-9, `${id}: beside the art, up to the right edge`);
    assert.ok(t.artLeft >= 0 && 1040 * s <= h + 1e-9, `${id}: the art is on the left and never taller than the frame`);
    assert.ok(t.artW * (2043 / 1135) >= h, `${id}: the painting still reaches the bottom: water under the art, not a gap`);
    assert.ok(t.logo.left >= t.artLeft && t.logo.left + t.logo.width <= t.artLeft + t.artW && t.logo.top >= 0, `${id}: the logo stays on the art`);
    assert.ok(t.playW >= PLAY_MIN, id);
  }
  // the profile card on a phone, the case that was reported: before, the buttons had 116 px of 367
  const card = titleLayout(367, 245);
  assert.ok(Math.abs(card.menuW - 367 * 0.4) < 1e-9 && card.artW < 245 * (1135 / 1040));
  // wherever the art already left the buttons room, nothing moves
  for (const [w, h] of [[844, 390], [667, 375], [1280, 800], [1920, 1080]]) assert.ok(Math.abs(titleLayout(w, h).artW * (1040 / 1135) - h) < 1e-6, `${w}x${h}: the art fills the height`);
});

test('rules: the menu is laid out at a size its words fit at, and fitScale shows it smaller where its box is smaller', async () => {
  const { titleLayout, fitScale, PLAY_MIN } = await import('../../web/src/rules.js');
  assert.equal(PLAY_MIN, 240);
  for (const [w, h] of [[200, 300], [245, 367], [320, 568], [360, 640], [390, 780], [768, 1024], [240, 160], [568, 320], [844, 390], [1920, 1080]]) {
    const t = titleLayout(w, h);
    assert.ok(t.playW >= PLAY_MIN && t.playW <= Math.max(PLAY_MIN, w * 0.84), `${w}x${h}: ${t.playW}`);
  }
  assert.equal(titleLayout(390, 780).playW, Math.min(729 * (780 / 2043) * 1.04, 390 * 0.84), 'a phone keeps the size it had');
  // the small print under the modes: on a phone either way, not where PLAY is at its smallest
  assert.equal(titleLayout(390, 780).tight, false); assert.equal(titleLayout(844, 390).tight, false); assert.equal(titleLayout(430, 932).tight, false);
  for (const [w, h] of [[367, 245], [667, 375], [568, 320], [320, 740], [1024, 768]]) assert.equal(titleLayout(w, h).tight, true, `${w}x${h}`);
  assert.equal(fitScale(378, 390, 341, 342), 1, 'never larger than its own size');
  assert.ok(Math.abs(fitScale(147, 245, 271, 293) - 147 / 271) < 1e-12, 'the tighter side decides: here the width');
  assert.ok(Math.abs(fitScale(390, 120, 271, 300) - 0.4) < 1e-12, 'and here the height');
  assert.equal(fitScale(0, 0, 271, 300), 1, 'no box yet: left alone');
  assert.equal(fitScale(300, 300, 0, 0), 1, 'nothing measured yet: left alone');
});
