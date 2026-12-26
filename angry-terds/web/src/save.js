// Progress and settings. localStorage is a convenience only: it may be missing or throw, and the game runs fine without it.
// In memory a save has lists in level order (stars, best; more[0] and more[1] hold the same for Remix and Twist).
// In storage every level is kept under its id, so levels can be added in between without mixing up anyone's stars.
const KEY = 'angry-terds-save-v2', KEY_V1 = 'angry-terds-save-v1';
/** The ids the 15 levels of the first save format have now, in their old order. */
const V1 = ['w1-1', 'w1-2', 'w1-3', 'w1-5', 'w2-1', 'w2-2', 'w2-3', 'w2-4', 'w3-1', 'w3-2', 'w3-3', 'w3-4', 'w4-1', 'w4-2', 'w4-10'];

const whole = (v, hi = 1e9) => Math.max(0, Math.min(hi, v | 0));
// A seed is the clock's seconds when a run began: past a billion since 2001, so it is not held under `whole`'s ceiling.
const seedOf = (v) => (Number.isFinite(+v) ? +v >>> 0 : 0);
const zeros = (n) => new Array(n).fill(0);
/** A replay code as it is kept in a save: its shape only. Whoever uses it reads it with unpackReplay, which checks the rest. */
const codeOf = (v) => (typeof v === 'string' && v.length <= 1800 && /^ATR1\.[A-Za-z0-9_-]+$/.test(v) ? v : '');

/** The stars and best scores of one version of the levels: 0 the originals, 1 Remix, 2 Twist. */
export const recordOf = (save, mode) => (mode ? save.more[mode - 1] : save);

/** What goes into storage, and across a reload of the page. */
export function packSave(save, ids) {
  const levels = {};
  ids.forEach((id, i) => {
    const row = [0, 1, 2].flatMap((mode) => { const r = recordOf(save, mode); return [r.stars[i], r.best[i]]; });
    if (row.some(Boolean)) levels[id] = row;
  });
  const { sound, music, haptics, player, tutorial, prefer, endless, daily } = save;
  return { v: 2, levels, open: ids[save.unlocked - 1], sound, music, haptics, player, tutorial, prefer, endless, daily };
}

function fromV1(data) {
  const levels = {};
  V1.forEach((id, i) => { levels[id] = [data.stars?.[i], data.best?.[i], 0, 0, 0, 0]; });
  return { ...data, levels, open: V1[Math.min(V1.length, Math.max(1, data.unlocked | 0)) - 1] };
}

export function loadSave(ids, seed = null) {
  const n = ids.length;
  const save = { v: 2, stars: zeros(n), best: zeros(n), more: [{ stars: zeros(n), best: zeros(n) }, { stars: zeros(n), best: zeros(n) }], unlocked: 1,
    endless: { stage: 0, score: 0, run: null }, daily: { last: -1, streak: 0, stars: 0, best: 0, code: '', posted: 0, sim: '' },
    sound: true, music: true, haptics: true, player: false, tutorial: 0, prefer: 'auto' };
  let data = seed;
  if (!data) {
    try { const raw = localStorage.getItem(KEY) || localStorage.getItem(KEY_V1); if (raw) data = JSON.parse(raw); } catch (e) { data = null; }
  }
  if (data && data.v === 1) data = fromV1(data);
  else if (!data || data.v !== 2) return save;
  ids.forEach((id, i) => {
    const row = data.levels && data.levels[id];
    if (Array.isArray(row)) for (let mode = 0; mode < 3; mode++) { const r = recordOf(save, mode); r.stars[i] = whole(row[mode * 2], 3); r.best[i] = whole(row[mode * 2 + 1]); }
  });
  save.unlocked = Math.max(1, ids.indexOf(data.open) + 1);
  // a level that was beaten opens the next one, whatever has been put in between since
  save.stars.forEach((s, i) => { if (s) save.unlocked = Math.max(save.unlocked, Math.min(n, i + 2)); });
  const e = data.endless, d = data.daily;
  if (e) {
    save.endless.stage = whole(e.stage); save.endless.score = whole(e.score);
    if (e.run && e.run.hearts > 0 && e.run.n > 0) save.endless.run = { seed: seedOf(e.run.seed), n: whole(e.run.n), hearts: whole(e.run.hearts, 3), score: whole(e.run.score) };
  }
  // code: the best game of day `last` as a replay code, for the Daily board; posted: the score of it the board has;
  // sim: the rules (the build's fingerprint) that game was played under
  if (d) save.daily = { last: Number.isFinite(d.last) ? d.last | 0 : -1, streak: whole(d.streak), stars: whole(d.stars, 3), best: whole(d.best), code: codeOf(d.code), posted: whole(d.posted), sim: /^[0-9a-f]{8}$/.test(d.sim) ? d.sim : '' };
  save.sound = data.sound !== false;
  save.music = data.music !== false;
  save.haptics = data.haptics !== false;
  save.player = data.player === true;
  save.tutorial = data.tutorial | 0;
  save.prefer = data.prefer === 'webgl' ? 'webgl' : 'auto';
  return save;
}

export function storeSave(save, ids) {
  try { localStorage.setItem(KEY, JSON.stringify(packSave(save, ids))); } catch (e) { /* private mode or blocked storage: keep playing */ }
}
