// The Daily board's page side (web/src/board.js): names, the key a device keeps, what it makes of the server's rows,
// and the order rows are confirmed in. The last tests run it against the real server module and a real database.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createBoard, rowsFrom, withMine, sameThrows, nameOf, whoOf, confirmRows, boardWords, BoardError, BOARD_KEY, BOARD_ROWS } from '../../web/src/board.js';
import { packReplay } from '../../web/src/share/replay-code.js';
import { daily, dayNow, forget, whoOf as serverWhoOf } from '../../deploy/daily.js';
import { d1 } from '../../tools/lib/d1.mjs';

const SIM = '0a1b2c3d', SITE = { build: 'test' };
const TAPE = [{ f: 90, k: 0, a: 12000, p: 1500, t: -1 }];
const codeOf = (day, score, tape = TAPE) => packReplay({ ref: { daily: day }, score, stars: 2, tape });
const who = (n) => n.toString(16).padStart(20, '0');
const memory = (seed = {}) => { const m = new Map(Object.entries(seed)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, map: m }; };
const answer = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => { if (body === undefined) throw new SyntaxError('not json'); return body; } });

test('board page: a player\'s name comes from the hash alone, from the game\'s own words', () => {
  assert.equal(nameOf('0'.repeat(20)), 'Brave Monkey 10');
  assert.equal(nameOf(who(1)), nameOf(who(1)));
  const names = new Set();
  for (let i = 0; i < 4000; i += 1) { const name = nameOf((i * 2654435761 >>> 0).toString(16).padStart(8, '0') + 'abcd'); assert.match(name, /^[A-Z][a-z]+ [A-Z][a-z]+ [1-9][0-9]$/); names.add(name); }
  assert.ok(names.size > 3000, `names seldom collide (${names.size} of 4000)`);
  assert.match(nameOf('not hex at all'), /^Brave Monkey 10$/, 'and junk gets a name too, not an error');
});

test('board page: the page and the server know a device by the same hash', async () => {
  for (const key of ['0'.repeat(32), 'f'.repeat(32), '0123456789abcdef0123456789abcdef']) assert.equal(await whoOf(key), await serverWhoOf(key));
  assert.match(await whoOf('0'.repeat(32)), /^[0-9a-f]{20}$/);
});

test('board page: only well-formed rows of the day are taken from what the server sends, best first', () => {
  const day = 359, good = [{ who: who(1), code: codeOf(day, 500) }, { who: who(2), code: codeOf(day, 900) }, { who: who(3), code: codeOf(day, 700) }];
  const junk = [null, 5, 'row', {}, { who: who(4) }, { who: 'XYZ', code: codeOf(day, 999) }, { who: who(1), code: codeOf(day, 9999) }, { who: who(5), code: codeOf(day + 1, 999) },
    { who: who(6), code: packReplay({ ref: { stage: 'w1-1' }, score: 999, stars: 1, tape: TAPE }) }, { who: who(7), code: codeOf(day, 0) }, { who: who(8), code: codeOf(day, 999, []) },
    { who: who(9), code: codeOf(day, 999).slice(0, -2) }, { who: who(10), code: '<img src=x onerror=alert(1)>' }, { who: who(11), code: 12345 }];
  const rows = rowsFrom({ rows: [...good.slice(0, 1), ...junk, ...good.slice(1)] }, day);
  assert.deepEqual(rows.map((r) => [r.who, r.score, r.state]), [[who(2), 900, 'wait'], [who(3), 700, 'wait'], [who(1), 500, 'wait']]);
  assert.deepEqual(rows[0].tape, TAPE); assert.equal(rows[0].name, nameOf(who(2))); assert.equal(rows[0].code, good[1].code);
  for (const nothing of [null, undefined, {}, { rows: 'x' }, { rows: null }, 'text', 7]) assert.deepEqual(rowsFrom(nothing, day), []);
  const many = Array.from({ length: 500 }, (_, i) => ({ who: who(100 + i), code: codeOf(day, 10 + i) }));
  assert.equal(rowsFrom({ rows: many }, day).length, 60, 'and never more than sixty are even looked at');
});

test('board page: there is no board without the site, without rules to name, or without a network', () => {
  assert.equal(createBoard(undefined, { sim: SIM, ask: async () => answer(200, {}) }), null, 'inside Claude');
  assert.equal(createBoard(SITE, { sim: '', ask: async () => answer(200, {}) }), null);
  assert.equal(createBoard(SITE, { sim: 'nothex!!', ask: async () => answer(200, {}) }), null);
  assert.equal(createBoard(SITE, { sim: SIM, ask: null }), null);
});

test('board page: a device makes its key at its first post, keeps it, and never sends it to read', async () => {
  const calls = [], storage = memory();
  const board = createBoard(SITE, { sim: SIM, storage, bytes: (n) => Uint8Array.from({ length: n }, (_, i) => i + 1), ask: async (url, init) => { calls.push([url, init]); return init.method === 'POST' ? answer(200, { ok: true, who: who(77), best: 500 }) : answer(200, { ok: true, rows: [] }); } });
  assert.equal(await board.me(), null, 'nobody yet');
  await board.load(359);
  assert.equal(calls[0][0], './api/daily?day=359&sim=' + SIM); assert.equal(calls[0][1].method, undefined); assert.equal(calls[0][1].cache, 'no-store');
  assert.equal(storage.map.size, 0, 'reading makes no key');
  assert.deepEqual(await board.post(codeOf(359, 500)), { who: who(77), best: 500 });
  const key = storage.map.get(BOARD_KEY);
  assert.equal(key, '0102030405060708090a0b0c0d0e0f10');
  assert.deepEqual(JSON.parse(calls[1][1].body), { key, sim: SIM, code: codeOf(359, 500) }); assert.equal(calls[1][1].headers['content-type'], 'application/json');
  assert.equal(await board.me(), who(77));
  await board.post(codeOf(359, 600));
  assert.equal(JSON.parse(calls[2][1].body).key, key, 'the same key the next time');
  const later = createBoard(SITE, { sim: SIM, storage, ask: async () => answer(200, { ok: true, rows: [] }) });
  assert.equal(await later.me(), await whoOf(key), 'and on the next visit it knows who it is from the stored key');
});

test('board page: where storage is closed the key lasts the visit, and a bad stored key is not used', async () => {
  const sent = [], closed = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  const board = createBoard(SITE, { sim: SIM, storage: closed, ask: async (url, init) => { sent.push(JSON.parse(init.body).key); return answer(200, { ok: true, who: who(1), best: 1 }); } });
  await board.post(codeOf(1, 5)); await board.post(codeOf(1, 6));
  assert.match(sent[0], /^[0-9a-f]{32}$/); assert.equal(sent[0], sent[1]);
  const odd = createBoard(SITE, { sim: SIM, storage: memory({ [BOARD_KEY]: '<script>' }), ask: async (url, init) => { sent.push(JSON.parse(init.body).key); return answer(200, { ok: true, who: who(1), best: 1 }); } });
  await odd.post(codeOf(1, 5));
  assert.match(sent[2], /^[0-9a-f]{32}$/);
});

test('board page: every way the board can fail has its own plain words', async () => {
  const kindOf = async (ask, post = false) => { const board = createBoard(SITE, { sim: SIM, storage: memory(), ask }); try { await (post ? board.post(codeOf(1, 5)) : board.load(1)); return 'fine'; } catch (e) { assert.ok(e instanceof BoardError); return e.kind; } };
  assert.equal(await kindOf(async () => { throw new TypeError('Failed to fetch'); }), 'offline');
  assert.equal(await kindOf(async () => answer(429, { ok: false, why: 'slow' }), true), 'slow');
  assert.equal(await kindOf(async () => answer(503, { ok: false, why: 'full' }), true), 'full');
  assert.equal(await kindOf(async () => answer(503, { ok: false, why: 'down' })), 'down');
  assert.equal(await kindOf(async () => answer(502, undefined)), 'down', 'an answer that is not the board\'s');
  assert.equal(await kindOf(async () => answer(200, undefined)), 'down');
  assert.equal(await kindOf(async () => answer(200, { rows: [] })), 'refused', 'an answer without its ok');
  assert.equal(await kindOf(async () => answer(400, { ok: false, why: 'code' }), true), 'refused');
  assert.equal(await kindOf(async () => answer(409, { ok: false, why: 'taken' }), true), 'taken');
  assert.equal(await kindOf(async () => answer(400, { ok: false, why: 'rules' })), 'rules');
  assert.equal(await kindOf(async () => answer(200, { ok: true, who: 'me', best: 5 }), true), 'down', 'a post answered with a who that is not a hash');
  assert.equal(await kindOf(async () => answer(200, { ok: true, who: who(1), best: '5' }), true), 'down');
  const said = ['offline', 'slow', 'full', 'down', 'taken', 'rules', 'refused'].map((kind) => boardWords(new BoardError(kind)));
  assert.ok(said.every((words) => words.length > 20) && new Set(said).size === said.length, 'each has words of its own');
  assert.equal(boardWords(new Error('other')), boardWords(new BoardError('down')));
  assert.equal(boardWords(null), boardWords(new BoardError('down')));
});

test('board page: right after a post the device\'s own game is among the rows, whatever the server\'s memory still says', () => {
  const day = 359, other = { who: who(2), code: codeOf(day, 700) }, mine = { who: who(1), code: codeOf(day, 900, [{ ...TAPE[0], f: 95 }]) };
  const view = (rows) => rows.map((r) => [r.who, r.score, r.state]);
  assert.deepEqual(view(withMine(rowsFrom({ rows: [other] }, day), mine, day)), [[who(1), 900, 'wait'], [who(2), 700, 'wait']], 'not there yet: put in, unchecked like any row');
  const stale = rowsFrom({ rows: [other, { who: who(1), code: codeOf(day, 300) }] }, day);
  assert.deepEqual(view(withMine(stale, mine, day)), [[who(1), 900, 'wait'], [who(2), 700, 'wait']], 'there as it was before it was bettered: replaced');
  const fresh = rowsFrom({ rows: [other, mine] }, day);
  assert.equal(withMine(fresh, mine, day), fresh, 'there already: nothing to do');
  const ahead = rowsFrom({ rows: [{ who: who(1), code: codeOf(day, 950) }] }, day);
  assert.equal(withMine(ahead, mine, day), ahead, 'a better row of this device is left alone');
  assert.equal(withMine(fresh, null, day), fresh); assert.equal(withMine(fresh, { who: who(1), code: 'junk' }, day), fresh);
  assert.equal(withMine(fresh, { who: who(1), code: codeOf(day + 1, 999) }, day), fresh, 'a game of another day is no row of this board');
});

test('board page: a row holds up only if playing it back makes exactly the throws it lists', async () => {
  const a = [{ f: 90, k: 0, a: 12000, p: 1500, t: -1 }, { f: 400, k: 1, a: -3000, p: 9000, t: 30 }];
  assert.ok(sameThrows(a, a.map((t) => ({ ...t }))));
  assert.ok(sameThrows([], []));
  assert.equal(sameThrows(a, a.slice(0, 1)), false, 'the game was over before the last throw listed');
  assert.equal(sameThrows(a.slice(0, 1), a), false);
  for (const key of ['f', 'k', 'a', 'p', 't']) assert.equal(sameThrows(a, [a[0], { ...a[1], [key]: a[1][key] + 1 }]), false, key);
  assert.equal(sameThrows(a, [{ ...a[0], t: 700 }, a[1]]), false, 'a tap that is listed and never did anything');
  // and with the real physics: a game played back gives back its own throws, a tap added to it does not
  const fs = await import('node:fs'), { loadCore } = await import('../../web/src/sim/core.js'), { runTape } = await import('../../web/src/sim/replay.js');
  const { STAGES } = await import('../../web/src/levels/levels.js'), { replay } = await import('../../web/src/sim/solver.js');
  const core = await loadCore(fs.readFileSync(new URL('../../web/wasm/terd_core.wasm', import.meta.url))), stage = STAGES[0][0];
  const game = replay(core, stage, stage.solution), tape = game.tape.map((t) => ({ ...t }));
  assert.ok(game.result.won && tape.length > 0);
  const again = runTape(core, stage, tape);
  assert.ok(again.ok && again.session.result.score === game.result.score && sameThrows(again.session.tape, tape), 'an honest game');
  const padded = [...tape, { f: tape.at(-1).f + 3000, k: stage.ammo[0], a: 9000, p: 4000, t: -1 }], more = runTape(core, stage, padded);
  assert.ok(more.session.result.won && more.session.result.score === game.result.score && !sameThrows(more.session.tape, padded), 'the same game with a throw added after the win: same score, not the same throws');
  const untapped = tape.findLastIndex((t) => t.t < 0);
  if (untapped >= 0) {
    const tapped = tape.map((t, i) => (i === untapped ? { ...t, t: 1150 } : t)), run = runTape(core, stage, tapped);
    assert.ok(!(run.ok && run.session.result && run.session.result.won && run.session.result.score === game.result.score && sameThrows(run.session.tape, tapped)), 'a tap added that does nothing is seen');
  }
});

// ---------------------------------------------------------------- confirming rows
const rowsOf = (scores) => scores.map((score, i) => ({ who: who(i + 1), score, code: 'c' + i, state: 'wait' }));
/** Runs confirmRows to its end with a clock and a queue the test owns. Returns every show() and the codes played. */
function confirmed(rows, { bad = [], cost = 10, ...opts } = {}) {
  const shows = [], played = [], queue = [];
  let clock = 0;
  const run = confirmRows(rows, { holds: (r) => { played.push(r.code); clock += cost; if (bad.includes('throw:' + r.code)) throw new Error('boom'); return !bad.includes(r.code); },
    show: (s) => shows.push({ rows: s.rows.map((r) => r.code + ':' + r.state), dropped: s.dropped, unchecked: s.unchecked, done: s.done }), later: (fn) => queue.push(fn), now: () => clock, ...opts });
  let turns = 0;
  while (queue.length && turns++ < 1000) queue.shift()();
  return { shows, played, run, last: shows.at(-1) };
}

test('board page: rows are confirmed best first, one a turn, and a row that does not hold up is taken out', () => {
  const { shows, played, last } = confirmed(rowsOf([900, 800, 700, 600]), { bad: ['c1'], want: 3 });
  assert.deepEqual(shows[0], { rows: ['c0:wait', 'c1:wait', 'c2:wait'], dropped: 0, unchecked: 0, done: false }, 'shown at once, unconfirmed');
  assert.deepEqual(played, ['c0', 'c1', 'c2', 'c3'], 'the row that takes the place of the dropped one is checked too');
  assert.deepEqual(last, { rows: ['c0:ok', 'c2:ok', 'c3:ok'], dropped: 1, unchecked: 0, done: true });
});

test('board page: only as many rows as are shown are played, and a row that throws does not hold', () => {
  const { played, last } = confirmed(rowsOf([9, 8, 7, 6, 5, 4]), { want: 2, bad: ['throw:c0'] });
  assert.deepEqual(played, ['c0', 'c1', 'c2']);
  assert.deepEqual(last, { rows: ['c1:ok', 'c2:ok'], dropped: 1, unchecked: 0, done: true });
  assert.equal(BOARD_ROWS, 10);
});

test('board page: when the time for checking runs out, what was not checked is not shown', () => {
  const { played, last } = confirmed(rowsOf([9, 8, 7, 6, 5]), { want: 5, cost: 40, budget: 100 });
  assert.deepEqual(played, ['c0', 'c1', 'c2'], 'three rows of 40 ms use up 100 ms');
  assert.deepEqual(last, { rows: ['c0:ok', 'c1:ok', 'c2:ok'], dropped: 0, unchecked: 2, done: true });
});

test('board page: a row confirmed once is not played again, and stop() ends the checking', () => {
  const known = new Map([['c0', true], ['c1', false]]);
  const again = confirmed(rowsOf([9, 8, 7]), { known });
  assert.deepEqual(again.played, ['c2']);
  assert.deepEqual(again.last.rows, ['c0:ok', 'c2:ok']);
  assert.deepEqual([known.get('c2'), again.last.dropped], [true, 1]);
  const shows = [], queue = [];
  const run = confirmRows(rowsOf([9, 8]), { holds: () => true, show: (s) => shows.push(s.done), later: (fn) => queue.push(fn), now: () => 0 });
  queue.shift()(); run.stop();
  while (queue.length) queue.shift()();
  assert.deepEqual(shows, [false, false], 'nothing more is shown after stop()');
  assert.deepEqual(confirmed([], {}).last, { rows: [], dropped: 0, unchecked: 0, done: true }, 'an empty board is done at once');
});

// ---------------------------------------------------------------- the page against the real server
test('board page: two devices post through the real server module, and each reads the other\'s row', async () => {
  forget();
  const db = d1(fs.readFileSync(new URL('../../deploy/schema.sql', import.meta.url), 'utf8')), env = { DB: db, SIMS: SIM + ',ffffffff' }, ctx = { waitUntil() {} }, today = dayNow();
  const ask = async (url, init = {}) => {
    const full = new URL(url, 'https://terds.ruv.io/');
    return daily(new Request(full, { method: init.method, headers: { ...(init.headers || {}), origin: 'https://terds.ruv.io' }, body: init.body }), env, ctx, full);
  };
  const one = createBoard(SITE, { sim: SIM, storage: memory(), ask }), two = createBoard(SITE, { sim: SIM, storage: memory(), ask });
  assert.deepEqual(await one.load(today), []);
  const other = [{ ...TAPE[0], f: 91 }];                                       // a game of the second device's own
  const first = await one.post(codeOf(today, 500)), second = await two.post(codeOf(today, 800, other));
  assert.deepEqual([first.best, second.best, first.who, second.who], [500, 800, await one.me(), await two.me()]);
  assert.deepEqual((await one.post(codeOf(today, 400))).best, 500, 'a worse game leaves the row alone');
  const rows = await one.load(today);
  assert.deepEqual(rows.map((r) => [r.who, r.score]), [[await two.me(), 800], [await one.me(), 500]]);
  assert.notEqual(await one.me(), await two.me());
  assert.deepEqual(await createBoard(SITE, { sim: 'ffffffff', storage: memory(), ask }).load(today), [], 'a build with other rules sees a board of its own');
  await assert.rejects(one.post(packReplay({ ref: { stage: 'w1-1' }, score: 5, stars: 1, tape: TAPE })), (e) => e.kind === 'refused');
  await assert.rejects(two.post(codeOf(today, 500)), (e) => e.kind === 'taken', 'the first device\'s very game, sent by the second');
  await assert.rejects(two.post(codeOf(today, 99999)), (e) => e.kind === 'taken', 'and the same throws with a higher score claimed for them');
  await assert.rejects(createBoard(SITE, { sim: '12345678', storage: memory(), ask }).load(today), (e) => e.kind === 'rules', 'a build no release names');
  db.down = new Error('D1 is away');
  assert.equal((await one.load(today)).length, 2, 'for a few seconds the server still answers from memory');
  forget();                                                                    // the seconds pass
  await assert.rejects(one.load(today), (e) => e.kind === 'down');
});
