// Pure aim mapping: a drag on the screen becomes a launch angle and power.
// Pull back to shoot forward: the launch direction is opposite the drag. Screen y grows downward.
export const MIN_ANGLE = -1.15;      // about 66 degrees below the horizon
export const MAX_ANGLE = 1.72;       // just past straight up
// A pull shorter than this share of the range throws nothing: letting go inside that ring calls the throw off.
// A fifth of the range is a ring a thumb finds again without looking.
export const FIRE_THRESHOLD = 0.2;
const TAU = Math.PI * 2;

export function aimFromDrag(dx, dy, maxPx, prevAngle) {
  const len = Math.hypot(dx, dy);
  const power = Math.min(1, len / maxPx);
  let angle = prevAngle;
  if (len > 3) {
    angle = Math.atan2(dy, -dx);
    // Outside the forward arc: snap to whichever limit is nearer, going around the circle.
    if (angle > MAX_ANGLE) angle = angle - MAX_ANGLE < MIN_ANGLE + TAU - angle ? MAX_ANGLE : MIN_ANGLE;
    else if (angle < MIN_ANGLE) angle = MIN_ANGLE - angle < angle + TAU - MAX_ANGLE ? MIN_ANGLE : MAX_ANGLE;
  }
  return { angle, power };
}

export const shouldFire = (power) => power >= FIRE_THRESHOLD;

// ---- controls -------------------------------------------------------------------------------------------------
const clampTo = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * How far the finger travels for full power, in pixels. Longer than a thumb's twitch so power is easy to judge,
 * and shorter when the drag starts close to the left or bottom edge: a pull straight back (a flat throw) and a
 * pull 45 degrees down (a 45 degree lob) must both reach full power before the finger meets the edge of the screen.
 * Never under 70 px: closer to an edge than that there is no room for a usable range.
 */
export function dragRange(w, h, sx, sy) {
  const base = clampTo(Math.min(w, h) * 0.42, 110, 240);
  const room = Math.min(sx - 8, (h - sy - 8) * Math.SQRT2);
  return Math.max(70, Math.min(base, room));
}

export const FOLLOW_TAU_MS = 32;     // smoothing time of the aim point
export const FOLLOW_MAX_LAG = 12;    // the aim point is never further than this from the finger, in pixels
export const REWIND_MS = 50;         // on release, look this far back for where the aim was before the finger lifted
export const REWIND_MAX_JUMP = 14;   // a move of up to this many pixels in that time is a lift-off twitch, not an aim

/**
 * Steadies the aim.
 * While the finger is down the aim point chases it with a short time constant, so the arc does not jitter, and it
 * never trails the finger by more than a few pixels. On release there are two cases. If the finger hardly moved in
 * the last 50 ms, whatever it did then is the twitch of lifting off the glass: the shot is taken from where the aim
 * point was before it. If it moved further, it was still aiming: the shot is taken from where it let go.
 * Time is whatever clock the caller uses, in milliseconds; settle() is expected once per frame.
 */
export function createFollower(tau = FOLLOW_TAU_MS, maxLag = FOLLOW_MAX_LAG) {
  let x = 0, y = 0, rx = 0, ry = 0, t = 0, has = false;
  const out = { x: 0, y: 0 }, shot = { x: 0, y: 0 };
  // the last few frames: time, aim point, finger
  const HIST = 12, hist = Array.from({ length: HIST }, () => ({ t: 0, x: 0, y: 0, rx: 0, ry: 0 }));
  let count = 0, head = 0;
  const record = (now) => {
    if (count && hist[(head + HIST - 1) % HIST].t >= now) return;      // one entry per moment
    const e = hist[head];
    e.t = now; e.x = x; e.y = y; e.rx = rx; e.ry = ry;
    head = (head + 1) % HIST; if (count < HIST) count++;
  };
  const chase = (now) => {
    const k = 1 - Math.exp(-Math.max(0, now - t) / tau);
    x += (rx - x) * k; y += (ry - y) * k; t = now;
  };
  const leash = () => {
    const lag = Math.hypot(rx - x, ry - y);
    if (lag > maxLag) { const f = maxLag / lag; x = rx - (rx - x) * f; y = ry - (ry - y) * f; }
    out.x = x; out.y = y;
    return out;
  };
  return {
    reset() { has = false; count = 0; head = 0; },
    /** A new finger position: first catch up with the old one for the time that passed, then aim for the new one. */
    push(px, py, now) {
      if (!has) { has = true; x = rx = px; y = ry = py; t = now; out.x = x; out.y = y; return out; }
      chase(now); rx = px; ry = py;
      return leash();
    },
    /** Once per frame: keep closing in on the finger, and remember where things stood. */
    settle(now) {
      if (!has) return out;
      chase(now); leash(); record(now);
      return out;
    },
    /** The point the shot is taken from when the finger lifts (see above). */
    release(now) {
      shot.x = rx; shot.y = ry;
      if (!has || !count) return shot;
      // the newest remembered frame that is at least REWIND_MS old, or the oldest there is
      let pick = hist[(head + HIST - count) % HIST];
      for (let i = 1; i <= count; i++) { const e = hist[(head + HIST - i) % HIST]; if (e.t <= now - REWIND_MS) { pick = e; break; } }
      if (Math.hypot(rx - pick.rx, ry - pick.ry) <= REWIND_MAX_JUMP) { shot.x = pick.x; shot.y = pick.y; }
      return shot;
    }
  };
}

export const KEY_MIN_POWER = 0.2;
/** Keyboard aiming: one step of angle and power, kept inside the forward arc and a power that fires. */
export function nudgeAim(angle, power, dAngle, dPower) {
  return { angle: clampTo(angle + dAngle, MIN_ANGLE, MAX_ANGLE), power: clampTo(power + dPower, KEY_MIN_POWER, 1) };
}

/** The on-screen pull band: from where the drag began to the finger, held at the range ring. */
export function pullBand(sx, sy, px, py, maxPx) {
  const dx = px - sx, dy = py - sy, len = Math.hypot(dx, dy), f = len > maxPx ? maxPx / len : 1;
  return { x: sx + dx * f, y: sy + dy * f, power: Math.min(1, len / maxPx) };
}

/**
 * The dotted arc marches toward the target: dot i sits `phase` (0..1) of the way from predicted point i to
 * point i + 1. The first dot grows in and the last one shrinks away, so the loop has no pop.
 * pts: flat x, y pairs; count: how many points are usable. Writes { x, y, s } and returns false past the end.
 */
export function marchDot(pts, count, i, phase, out) {
  if (i + 1 >= count) return false;
  const a = i * 2, b = a + 2;
  out.x = pts[a] + (pts[b] - pts[a]) * phase;
  out.y = pts[a + 1] + (pts[b + 1] - pts[a + 1]) * phase;
  let s = 1 - ((i + phase) / count) * 0.5;
  if (i === 0) s *= phase;
  if (i === count - 2) s *= 1 - phase;
  out.s = s;
  return true;
}
