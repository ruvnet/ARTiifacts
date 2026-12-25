// Controls and motion helpers with no renderer in them: drag range, pointer smoothing, keyboard aim,
// the marching arc, shatter cuts, plate overlays and ambient wrap.
import test from 'node:test';
import assert from 'node:assert/strict';

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg || ''} expected ${b} +/- ${eps}, got ${a}`);

test('drag range: a longer pull on phones, capped on big screens', async () => {
  const { dragRange } = await import('../../web/src/aim.js');
  near(dragRange(390, 780, 250, 420), 164, 1, 'phone');
  assert.equal(dragRange(1600, 900, 800, 450), 240);
  assert.equal(dragRange(240, 320, 200, 100), 110);
});

test('drag range: starting near an edge shrinks the range so full power stays reachable', async () => {
  const { dragRange } = await import('../../web/src/aim.js');
  const edge = dragRange(390, 780, 60, 400);          // only 52 px of room to pull left
  assert.ok(edge < 100 && edge >= 70, 'left edge: ' + edge);
  const low = dragRange(390, 780, 300, 760);          // only 12 px of room to pull down
  assert.equal(low, 70);
  assert.equal(dragRange(390, 780, 250, 420), dragRange(390, 780, 260, 430), 'no change with room to spare');
});

test('drag range: a flat pull and a 45 degree pull reach full power wherever the drag starts', async () => {
  const { dragRange } = await import('../../web/src/aim.js');
  for (const [w, h] of [[390, 780], [844, 390], [1280, 720]]) {
    for (let sx = 20; sx < w; sx += 37) for (let sy = 20; sy < h; sy += 41) {
      const r = dragRange(w, h, sx, sy);
      if (r <= 70) continue;                                   // the floor: too close to an edge for any real range
      assert.ok(r <= sx - 8 + 1e-9, `flat pull from ${sx},${sy} on ${w}x${h}: range ${r}`);
      assert.ok(r * Math.SQRT1_2 <= h - sy - 8 + 1e-9, `45 degree pull from ${sx},${sy} on ${w}x${h}: range ${r}`);
    }
  }
});

test('release: a twitch of the finger as it lifts does not move the shot, even when frames run in between', async () => {
  const { createFollower } = await import('../../web/src/aim.js');
  const f = createFollower();
  let t = 0;
  f.push(300, 300, t); f.settle(t);
  for (let i = 1; i <= 30; i++) { t = i * 16; f.push(300 - i * 4, 300 + i * 2, t); f.settle(t); }      // drag to (180, 360)
  for (let i = 0; i < 12; i++) { t += 16; f.settle(t); }                                               // hold still
  const held = { ...f.settle(t) };
  f.push(187, 354, t + 4); t += 16; f.settle(t);              // the finger starts to lift: one frame passes
  f.push(188, 353, t + 3); t += 16; f.settle(t);              // and another, about 10 px in all
  const moved = { ...f.settle(t) };
  assert.ok(Math.hypot(moved.x - held.x, moved.y - held.y) > 2, 'the arc on screen did follow the twitch a little');
  const shot = f.release(t);
  near(shot.x, held.x, 0.05, 'x'); near(shot.y, held.y, 0.05, 'y');
});

test('release: a deliberate move fires exactly where the finger let go', async () => {
  const { createFollower } = await import('../../web/src/aim.js');
  const f = createFollower();
  f.push(300, 300, 0); f.settle(0);
  f.push(260, 320, 5); f.push(200, 350, 9);                    // a quick flick, released before the next frame
  let shot = f.release(9);
  near(shot.x, 200, 1e-9, 'flick x'); near(shot.y, 350, 1e-9, 'flick y');
  // a steady fast drag, released while still moving
  const g = createFollower();
  let t = 0;
  g.push(300, 300, t); g.settle(t);
  for (let i = 1; i <= 20; i++) { t = i * 16; g.push(300 - i * 8, 300 + i * 3, t); g.settle(t); }
  shot = g.release(t);
  near(shot.x, 140, 1e-9, 'drag x'); near(shot.y, 360, 1e-9, 'drag y');
});

test('release: after holding still the shot is what the arc showed; a bare tap goes nowhere', async () => {
  const { createFollower } = await import('../../web/src/aim.js');
  const f = createFollower();
  let t = 0;
  f.push(300, 300, t); f.settle(t);
  for (let i = 1; i <= 10; i++) { t = i * 16; f.push(300 - i * 10, 300 + i * 5, t); f.settle(t); }
  for (let i = 0; i < 20; i++) { t += 16; f.settle(t); }
  const arc = { ...f.settle(t) }, shot = f.release(t);
  near(shot.x, arc.x, 0.01); near(shot.y, arc.y, 0.01); near(shot.x, 200, 0.05);
  const tap = createFollower();
  tap.push(120, 500, 0);
  const p = tap.release(0);
  assert.deepEqual([p.x, p.y], [120, 500]);
});

test('pointer smoothing: the first sample snaps, a slow drag is followed closely', async () => {
  const { createFollower } = await import('../../web/src/aim.js');
  const f = createFollower();
  let p = f.push(100, 200, 0);
  assert.deepEqual([p.x, p.y], [100, 200]);
  for (let i = 1; i <= 30; i++) p = f.push(100 - i * 2, 200 + i, i * 16);
  near(p.x, 40, 6, 'x'); near(p.y, 230, 3, 'y');
});

test('pointer smoothing: a jerk as the finger lifts is mostly ignored', async () => {
  const { createFollower } = await import('../../web/src/aim.js');
  const f = createFollower();
  f.push(300, 300, 0);
  for (let i = 1; i <= 20; i++) f.push(300 - i * 5, 300 + i * 3, i * 16);
  const before = f.push(200, 360, 480);               // held still for a moment
  const after = f.push(206, 352, 486);                // 10 px jump in the last 6 ms
  assert.ok(Math.hypot(after.x - before.x, after.y - before.y) < 3, 'moved ' + Math.hypot(after.x - before.x, after.y - before.y));
});

test('pointer smoothing: a fast flick never lags by more than the limit, and it settles when held', async () => {
  const { createFollower, FOLLOW_MAX_LAG } = await import('../../web/src/aim.js');
  const f = createFollower();
  f.push(300, 300, 0);
  const flick = f.push(150, 380, 4);                  // 170 px in 4 ms
  near(Math.hypot(flick.x - 150, flick.y - 380), FOLLOW_MAX_LAG, 0.01, 'lag');
  const held = f.settle(204);                          // nothing moved for 200 ms
  near(held.x, 150, 0.5, 'x'); near(held.y, 380, 0.5, 'y');
});

test('keyboard aim: steps stay inside the forward arc and the power range', async () => {
  const { nudgeAim, MIN_ANGLE, MAX_ANGLE, KEY_MIN_POWER } = await import('../../web/src/aim.js');
  const a = nudgeAim(0.7, 0.6, 0.05, 0.1);
  near(a.angle, 0.75, 1e-9); near(a.power, 0.7, 1e-9);
  assert.equal(nudgeAim(1.7, 0.95, 0.5, 0.5).angle, MAX_ANGLE);
  assert.equal(nudgeAim(1.7, 0.95, 0.5, 0.5).power, 1);
  assert.equal(nudgeAim(-1.1, 0.25, -0.5, -0.5).angle, MIN_ANGLE);
  assert.equal(nudgeAim(-1.1, 0.25, -0.5, -0.5).power, KEY_MIN_POWER);
});

test('pull band: the knob follows the finger out to the range ring, never past it', async () => {
  const { pullBand } = await import('../../web/src/aim.js');
  const half = pullBand(200, 300, 140, 380, 200);
  near(half.x, 140, 1e-9); near(half.y, 380, 1e-9); near(half.power, 0.5, 1e-9);
  const far = pullBand(200, 300, -100, 700, 200);
  near(Math.hypot(far.x - 200, far.y - 300), 200, 1e-6); assert.equal(far.power, 1);
});

test('marching arc: dots slide from one predicted point to the next and fade at both ends', async () => {
  const { marchDot } = await import('../../web/src/aim.js');
  const pts = new Float32Array([0, 0, 2, 4, 4, 6, 6, 6]);
  const out = { x: 0, y: 0, s: 0 };
  assert.ok(marchDot(pts, 4, 0, 0, out)); near(out.x, 0, 1e-6); near(out.y, 0, 1e-6); near(out.s, 0, 1e-6, 'first dot grows in');
  assert.ok(marchDot(pts, 4, 1, 0.5, out)); near(out.x, 3, 1e-6); near(out.y, 5, 1e-6); assert.ok(out.s > 0.5);
  assert.ok(marchDot(pts, 4, 2, 0.9, out)); assert.ok(out.s < 0.2, 'last dot shrinks away');
  assert.equal(marchDot(pts, 4, 3, 0.5, out), false, 'no segment after the last point');
});

test('shatter: the cuts tile the sprite exactly, with no gaps or overlaps', async () => {
  const { shards } = await import('../../web/src/render/layout2d.js');
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const list = shards(3, 2, rnd);
  assert.equal(list.length, 6);
  let area = 0;
  for (const s of list) {
    assert.ok(s.u1 > s.u0 && s.v1 > s.v0);
    assert.ok(s.u0 >= 0 && s.u1 <= 1 && s.v0 >= 0 && s.v1 <= 1);
    area += (s.u1 - s.u0) * (s.v1 - s.v0);
  }
  near(area, 1, 1e-9, 'area');
  assert.notEqual(list[0].u1, 1 / 3, 'cuts are uneven');
});

test('plate overlays: a painted rectangle lands on the same pixels of the background quad', async () => {
  const { plateRect } = await import('../../web/src/render/layout2d.js');
  const whole = plateRect({ repeatX: 1, offsetX: 0, repeatY: 1, offsetY: 0 }, 1000, 800, [0, 0, 1000, 800], 0);
  near(whole.cx, 0.5, 1e-9); near(whole.cy, 0.5, 1e-9); near(whole.w, 1, 1e-9); near(whole.h, 1, 1e-9);
  // the view shows the middle half of the painting: things look twice as big, the top row is at 75% of the height
  const zoom = { repeatX: 0.5, offsetX: 0.25, repeatY: 0.5, offsetY: 0.25 };
  const r = plateRect(zoom, 1000, 800, [400, 200, 600, 400], 0);
  near(r.cx, 0.5, 1e-9); near(r.w, 0.4, 1e-9); near(r.h, 0.5, 1e-9); near(r.cy, 0.75, 1e-9);
  // first mirrored copy to the right: the rectangle appears reflected about the painting's right edge
  const m = plateRect({ repeatX: 3, offsetX: 0, repeatY: 1, offsetY: 0 }, 1000, 800, [100, 0, 300, 800], 1);
  near(m.cx, (2 - 0.2) / 3, 1e-9); near(m.w, 0.2 / 3, 1e-9); assert.equal(m.flip, true);
});

test('ambient wrap: a drifting particle re-enters on the other side of the view', async () => {
  const { wrapAround } = await import('../../web/src/render/layout2d.js');
  near(wrapAround(5, 0, 20), 5, 1e-9);
  near(wrapAround(11, 0, 20), -9, 1e-9);
  near(wrapAround(-31, 0, 20), 9, 1e-9);
  near(wrapAround(103, 100, 4), 99, 1e-9);
});
