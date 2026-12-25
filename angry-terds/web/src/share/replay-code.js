// A replay as a code: which stage, the score and stars it claims, and the throws. Whoever reads one plays it back
// (sim/replay.js) and believes only what the physics gives.
import { Writer, Reader, pack, unpack } from './bytes.js';
import { validTape } from '../sim/replay.js';

export const REPLAY_PREFIX = 'ATR1';
const FORMAT = 1, MAX_BYTES = 1200, MAX_LEVEL_CODE = 700;
const STAGE = 0, DAILY = 1, ENDLESS = 2, CUSTOM = 3;
const text = (w, s) => { w.u16(s.length); for (const c of s) w.u8(c.charCodeAt(0)); };
const readText = (r, max) => { const n = r.u16(); if (n > max) throw new RangeError('text too long'); return String.fromCharCode(...r.bytes(n)); };

/** ref is one of { stage: 'w3-10t' }, { daily: day }, { endless: { seed, n } }, { custom: level code }. */
export function packReplay({ ref, score, stars, tape }) {
  const w = new Writer().u8(FORMAT);
  if (ref.stage != null) { w.u8(STAGE); text(w, ref.stage); }
  else if (ref.daily != null) w.u8(DAILY).u32(ref.daily);
  else if (ref.endless) w.u8(ENDLESS).u32(ref.endless.seed).u16(ref.endless.n);
  else { w.u8(CUSTOM); text(w, ref.custom); }
  w.u32(score).u8(stars).u8(tape.length);
  let last = 0;
  for (const s of tape) { w.varint(s.f - last).u8(s.k).i16(s.a).u16(s.p).varint(s.t + 1); last = s.f; }
  return pack(REPLAY_PREFIX, w.done());
}

/** The replay in a code, or null if it is not one. */
export function unpackReplay(code) {
  const bytes = unpack(REPLAY_PREFIX, code, MAX_BYTES);
  if (!bytes) return null;
  try {
    const r = new Reader(bytes);
    if (r.u8() !== FORMAT) return null;
    const kind = r.u8();
    let ref;
    if (kind === STAGE) { ref = { stage: readText(r, 12) }; if (!/^w\d-\d{1,2}[rt]?$/.test(ref.stage)) return null; }
    else if (kind === DAILY) ref = { daily: r.u32() };
    else if (kind === ENDLESS) ref = { endless: { seed: r.u32(), n: r.u16() } };
    else if (kind === CUSTOM) { ref = { custom: readText(r, MAX_LEVEL_CODE) }; if (!/^[A-Za-z0-9._-]+$/.test(ref.custom)) return null; }
    else return null;
    const score = r.u32(), stars = r.u8(), count = r.u8(), tape = [];
    let last = 0;
    for (let i = 0; i < count; i += 1) {
      const f = last + r.varint();
      tape.push({ f, k: r.u8(), a: r.i16(), p: r.u16(), t: r.varint() - 1 });
      last = f;
    }
    return r.left === 0 && stars <= 3 && validTape(tape) ? { ref, score, stars, tape } : null;
  } catch (e) {
    return null;
  }
}
