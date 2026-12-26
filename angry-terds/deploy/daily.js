// terds.ruv.io: the Daily board, GET and POST /api/daily.
//
// A row is one player's best game of one day's stage, kept as the replay code the game itself makes ("ATR1..."):
// the day, the score it claims and every throw. This Worker does not play the game. It checks that a code is well
// formed and keeps it. Whoever shows a row plays its throws back first and believes only what the physics gives
// (web/src/board.js and main.js), so a made-up score can be stored here but no honest copy of the game shows it.
//
// No names and no accounts. A player is a random key made on their own device; only a hash of it is kept, so that
// the same device can better its own row and nobody else's. Addresses are not stored.
//
// A board belongs to a day and to the rules of the game that made the run ("sim", a fingerprint of the physics and
// the stages that tools/build.mjs works out). Two builds whose rules differ never share a board: neither could
// confirm the other's runs. Only the rules of releases that are named in SIMS have a board, so nobody can open
// boards of their own to fill the database with.
//
// What a vandal can still do: post well-formed codes with made-up scores. They are stored (2,000 rows a day at
// most for all of a release's players), every copy of the game drops them, and if there are enough of them the real
// rows of that day no longer reach anyone. deploy/README.md has the one statement that clears a day.
//
// Bindings: DB (D1, see deploy/schema.sql), SIMS (the fingerprints that have a board, separated by commas), and
// RATE if there is one (a rate limit, keyed by address).
// This file is written without template strings, so that it can be handed to Cloudflare from a script as it is.

const DAY0 = Date.UTC(2026, 0, 1), DAY_MS = 86400000;
const TOP = 30;                    // rows one board is given
const MAX_ROWS = 2000;             // rows kept for one day under one set of rules
const KEEP_DAYS = 30;              // older days are dropped
const MAX_BODY = 4096;             // bytes of a post
const MAX_RUN = 1200;              // bytes of a run, as in the game (web/src/share/replay-code.js)
const MAX_SCORE = 9999999;
const CODE = /^ATR1\.[A-Za-z0-9_-]{22,1700}$/, KEY = /^[0-9a-f]{32}$/, SIM = /^[0-9a-f]{8}$/;

const json = (data, status, more) => new Response(JSON.stringify(data), {
  status: status || 200,
  headers: Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }, more || {}),
});
/** A refusal the game can read: { ok: false, why }. */
const refuse = (status, why, more) => json({ ok: false, why: why }, status, more);
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

/** The day the server is on, counted like the game counts its own (web/src/levels/endless.js), but in UTC. */
export const dayNow = (now) => Math.floor(((now === undefined ? Date.now() : now) - DAY0) / DAY_MS);

/** The name a device's key goes by on the board: the same hash the game works out for "that row is yours". */
export async function whoOf(key) {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('terds-board:' + key))).slice(0, 20);
}

/** True if these rules have a board: SIMS names them. */
const known = (env, sim) => SIM.test(sim) && String(env.SIMS || '').split(',').some((s) => s.trim() === sim);

/** The text of a request's body, or null if it is longer than max bytes. Stops reading there: nothing long is held. */
async function bodyText(request, max) {
  if (!request.body) return '';
  const reader = request.body.getReader(), parts = [];
  let size = 0;
  for (;;) {
    const step = await reader.read();
    if (step.done) break;
    size += step.value.byteLength;
    if (size > max) { try { await reader.cancel(); } catch (e) { /* gone already */ } return null; }
    parts.push(step.value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { all.set(part, at); at += part.byteLength; }
  return new TextDecoder().decode(all);
}

/**
 * What the replay code of a Daily game says: { day, score, stars, shots, frames }, or null if it is not one.
 * The same reading as unpackReplay and validTape in the game, without playing anything
 * (tests/unit/daily.test.mjs holds the two to each other).
 */
export function readCode(code) {
  if (typeof code !== 'string' || !CODE.test(code)) return null;
  let raw;
  try { raw = atob(code.slice(5).replace(/-/g, '+').replace(/_/g, '/')); } catch (e) { return null; }
  // One game, one spelling: the bytes written out again must give the very same text. (The last letter of such a
  // code has bits that no byte uses; without this, flipping one would pass a copy off as another game.)
  if (btoa(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') !== code.slice(5)) return null;
  const n = raw.length - 4;                                                // the last four bytes are the checksum
  if (n < 12 || n > MAX_RUN) return null;
  const at = (i) => raw.charCodeAt(i);
  let hash = 2166136261;                                                   // FNV-1a, as in web/src/share/bytes.js
  for (let i = 0; i < n; i += 1) hash = Math.imul(hash ^ at(i), 16777619);
  if ((hash >>> 0) !== ((at(n) | (at(n + 1) << 8) | (at(n + 2) << 16) | (at(n + 3) << 24)) >>> 0)) return null;
  let p = 0, short = false;
  const u8 = () => { if (p >= n) { short = true; return 0; } p += 1; return at(p - 1); };
  const u16 = () => { const lo = u8(); return lo | (u8() << 8); };
  const u32 = () => { const lo = u16(); return (lo | (u16() << 16)) >>> 0; };
  const varint = () => {
    let value = 0, scale = 1;
    for (let i = 0; i < 5; i += 1) { const b = u8(); value += (b & 127) * scale; if (b < 128) return value; scale *= 128; }
    short = true; return 0;
  };
  const format = u8(), kind = u8();
  if (format !== 1 || kind !== 1) return null;                             // format 1, and a game of the Daily stage
  const day = u32(), score = u32(), stars = u8(), shots = u8();
  if (short || stars > 3 || shots < 1 || shots > 40) return null;
  let frame = -1;
  for (let i = 0; i < shots; i += 1) {
    const f = (i ? frame : 0) + varint(), terd = u8();
    let angle = u16(); if (angle > 32767) angle -= 65536;
    const power = u16(), tap = varint() - 1;
    if (short || f <= frame || f > 54000 || terd > 5 || angle < -31416 || angle > 31416 || power > 10000 || tap > 1200) return null;
    frame = f;
  }
  return p === n ? { day: day, score: score, stars: stars, shots: shots, frames: frame } : null;
}

/** The best rows of one day under one set of rules. */
async function top(url, env, today) {
  const text = url.searchParams.get('day') || '', sim = url.searchParams.get('sim') || '';
  const day = /^\d{1,6}$/.test(text) ? Number(text) : -1;
  if (day < 0 || day > today + 1 || !SIM.test(sim)) return refuse(400, 'form');
  if (!known(env, sim)) return refuse(400, 'rules');
  const found = await env.DB.prepare('SELECT who, code, at FROM daily WHERE day = ? AND sim = ? ORDER BY score DESC, at ASC LIMIT ' + TOP).bind(day, sim).all();
  return json({ ok: true, day: day, rows: (found && found.results) || [] });
}

/** One game, posted by the device that played it. Kept if it is that device's best of the day. */
async function post(request, env, ctx, today) {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return refuse(403, 'elsewhere');   // only the game's own page posts
  if (!/^application\/json\b/i.test(request.headers.get('content-type') || '')) return refuse(415, 'type');
  if (Number(request.headers.get('content-length') || 0) > MAX_BODY) return refuse(413, 'long');
  const text = await bodyText(request, MAX_BODY);
  if (text === null) return refuse(413, 'long');
  let body;
  try { body = JSON.parse(text); } catch (e) { return refuse(400, 'form'); }
  if (!body || typeof body !== 'object' || typeof body.key !== 'string' || !KEY.test(body.key) || typeof body.sim !== 'string' || !SIM.test(body.sim)) return refuse(400, 'form');
  const run = readCode(body.code);
  if (!run || run.score < 1 || run.score > MAX_SCORE) return refuse(400, 'code');
  if (Math.abs(run.day - today) > 1) return refuse(400, 'day');            // the player's own calendar is at most a day from ours
  if (!known(env, body.sim)) return refuse(400, 'rules');                  // a copy of the game older or newer than the releases that have a board
  if (env.RATE) {
    const turn = await env.RATE.limit({ key: request.headers.get('cf-connecting-ip') || 'nobody' });
    if (turn && turn.success === false) return refuse(429, 'slow', { 'retry-after': '60' });
  }
  const who = await whoOf(body.key), now = Math.floor(Date.now() / 1000);
  const mine = await env.DB.prepare('SELECT score FROM daily WHERE day = ? AND sim = ? AND who = ?').bind(run.day, body.sim, who).first();
  // the very same throws under another key are a copy of somebody's row, not a game of one's own
  const same = await env.DB.prepare('SELECT who FROM daily WHERE day = ? AND sim = ? AND code = ?').bind(run.day, body.sim, body.code).first();
  if (same && same.who !== who) return refuse(409, 'taken');
  if (!mine) {
    const held = await env.DB.prepare('SELECT COUNT(*) AS n FROM daily WHERE day = ? AND sim = ?').bind(run.day, body.sim).first();
    if (held && held.n >= MAX_ROWS) return refuse(503, 'full', { 'retry-after': '3600' });
    // the first row of a new board: the moment, once a day, to drop the days nobody looks at any more
    if (!held || !held.n) ctx.waitUntil(env.DB.prepare('DELETE FROM daily WHERE day < ?').bind(today - KEEP_DAYS).run().catch(() => {}));
  }
  if (!mine || run.score > mine.score) {
    await env.DB.prepare('INSERT INTO daily (day, sim, who, score, code, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (day, sim, who) DO UPDATE SET score = excluded.score, code = excluded.code, at = excluded.at WHERE excluded.score > daily.score')
      .bind(run.day, body.sim, who, run.score, body.code, now).run();
  }
  const best = Math.max(run.score, mine ? mine.score : 0);
  const above = await env.DB.prepare('SELECT COUNT(*) AS n FROM daily WHERE day = ? AND sim = ? AND score > ?').bind(run.day, body.sim, best).first();
  return json({ ok: true, who: who, best: best, rank: ((above && above.n) || 0) + 1 });
}

/** Everything under /api/. Never throws: the game's files are served whether or not the board is up. */
export async function daily(request, env, ctx, url) {
  try {
    if (url.pathname !== '/api/daily') return refuse(404, 'path');
    if (!env.DB) return refuse(503, 'off', { 'retry-after': '3600' });
    const today = dayNow();
    if (request.method === 'GET') return await top(url, env, today);
    if (request.method === 'POST') return await post(request, env, ctx, today);
    return refuse(405, 'method', { allow: 'GET, POST' });
  } catch (e) {
    console.error('board: ' + (e && e.message ? e.message : String(e)));
    return refuse(503, 'down', { 'retry-after': '30' });
  }
}
