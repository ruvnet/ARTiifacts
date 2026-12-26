// The Daily board's server side (deploy/daily.js) against a real SQLite database standing in for D1, and its reading
// of replay codes held against the game's own (web/src/share/replay-code.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker from '../../deploy/worker.js';
import { daily, readCode, whoOf, dayNow } from '../../deploy/daily.js';
import { packReplay, unpackReplay } from '../../web/src/share/replay-code.js';
import { Writer, pack } from '../../web/src/share/bytes.js';
import { d1 } from '../../tools/lib/d1.mjs';

const SCHEMA = fs.readFileSync(new URL('../../deploy/schema.sql', import.meta.url), 'utf8');
const SITE = 'https://terds.ruv.io', SIM = '0a1b2c3d';
const TAPE = [{ f: 90, k: 0, a: 12000, p: 1500, t: -1 }, { f: 400, k: 1, a: -3000, p: 9000, t: 30 }];
const keyOf = (n) => n.toString(16).padStart(32, '0');
const codeOf = (day, score, tape = TAPE, stars = 2) => packReplay({ ref: { daily: day }, score, stars, tape });

function world({ rate = null } = {}) {
  const w = { db: d1(SCHEMA), waits: [], today: dayNow() };
  w.env = { DB: w.db, SIMS: SIM + ', ffffffff', ...(rate ? { RATE: rate } : {}) };
  w.ctx = { waitUntil: (p) => w.waits.push(p) };
  w.ask = async (path, init = {}) => {
    const res = await daily(new Request(SITE + path, init), w.env, w.ctx, new URL(SITE + path));
    await Promise.all(w.waits.splice(0));
    return { status: res.status, headers: res.headers, body: await res.json() };
  };
  w.post = (body, headers = {}) => {
    const all = { 'content-type': 'application/json', origin: SITE, ...headers };
    for (const name of Object.keys(all)) if (all[name] == null) delete all[name];
    return w.ask('/api/daily', { method: 'POST', headers: all, body: typeof body === 'string' ? body : JSON.stringify(body) });
  };
  w.top = (day = w.today, sim = SIM) => w.ask(`/api/daily?day=${day}&sim=${sim}`);
  w.rows = () => w.db.raw.prepare('SELECT day, sim, who, score FROM daily ORDER BY day, score DESC').all();
  return w;
}

// ---------------------------------------------------------------- reading a code
test('board: the server reads a Daily code as the game does', () => {
  const code = codeOf(359, 12340);
  assert.deepEqual(readCode(code), { day: 359, score: 12340, stars: 2, shots: 2, frames: 400 });
  const game = unpackReplay(code);
  assert.equal(game.ref.daily, 359); assert.equal(game.score, 12340); assert.equal(game.tape.length, 2);
  const long = Array.from({ length: 40 }, (_, i) => ({ f: i * 1350, k: i % 6, a: (i % 2 ? -1 : 1) * 31416, p: 10000, t: 1200 }));
  assert.deepEqual(readCode(codeOf(1, 9999999, long, 3)), { day: 1, score: 9999999, stars: 3, shots: 40, frames: 52650 });
});

test('board: codes of anything but a Daily game are not rows', () => {
  for (const ref of [{ stage: 'w1-1' }, { endless: { seed: 7, n: 2 } }, { custom: 'ATL1.abc' }]) assert.equal(readCode(packReplay({ ref, score: 5, stars: 1, tape: TAPE })), null);
  assert.equal(readCode(packReplay({ ref: { daily: 3 }, score: 5, stars: 1, tape: [] })), null, 'a game with no throw');
  for (const junk of [null, undefined, 5, {}, '', 'ATR1.', 'ATR1.AAAA', 'ATL1.' + codeOf(1, 5).slice(5), codeOf(1, 5) + ' ', ' ' + codeOf(1, 5), codeOf(1, 5).replace('.', '..'), 'ATR1.' + 'A'.repeat(2000)]) assert.equal(readCode(junk), null, String(junk).slice(0, 30));
});

test('board: a code that the game would refuse, the server refuses too', () => {
  const head = (w, shots) => w.u8(1).u8(1).u32(10).u32(500).u8(2).u8(shots);
  const shot = (w, f, k, a, p, t) => w.varint(f).u8(k).i16(a).u16(p).varint(t + 1);
  const cases = {
    'fine': (w) => shot(head(w, 1), 90, 0, 100, 5000, -1),
    'frame not rising': (w) => shot(shot(head(w, 2), 90, 0, 100, 5000, -1), 0, 0, 100, 5000, -1),
    'frame past a quarter of an hour': (w) => shot(head(w, 1), 54001, 0, 100, 5000, -1),
    'no such terd': (w) => shot(head(w, 1), 90, 6, 100, 5000, -1),
    'angle too wide': (w) => shot(head(w, 1), 90, 0, 31417, 5000, -1),
    'angle too wide the other way': (w) => shot(head(w, 1), 90, 0, -31417, 5000, -1),
    'more than full power': (w) => shot(head(w, 1), 90, 0, 100, 10001, -1),
    'tap too late': (w) => shot(head(w, 1), 90, 0, 100, 5000, 1201),
    'four stars': (w) => shot(w.u8(1).u8(1).u32(10).u32(500).u8(4).u8(1), 90, 0, 100, 5000, -1),
    'more throws than it holds': (w) => shot(head(w, 2), 90, 0, 100, 5000, -1),
    'fewer throws than it holds': (w) => shot(shot(head(w, 1), 90, 0, 100, 5000, -1), 9, 0, 100, 5000, -1),
    'a format from the future': (w) => shot(w.u8(2).u8(1).u32(10).u32(500).u8(2).u8(1), 90, 0, 100, 5000, -1),
    'forty-one throws': (w) => { head(w, 41); for (let i = 0; i < 41; i += 1) shot(w, i ? 10 : 0, 0, 100, 5000, -1); return w; },
  };
  for (const [name, build] of Object.entries(cases)) {
    const code = pack('ATR1', build(new Writer()).done());
    const ours = readCode(code), theirs = unpackReplay(code);
    assert.equal(!!ours, name === 'fine', name);
    assert.equal(!!ours, !!(theirs && theirs.ref.daily != null && theirs.tape.length), name + ': the two readings agree');
  }
});

test('board: ten thousand damaged codes, and the server never accepts one the game would not', () => {
  const base = codeOf(359, 4321), alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let seed = 12345, kept = 0;
  const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed % n; };
  for (let i = 0; i < 10000; i += 1) {
    const at = 5 + rnd(base.length - 5), how = rnd(3);
    const code = how === 0 ? base.slice(0, at) + alphabet[rnd(64)] + base.slice(at + 1) : how === 1 ? base.slice(0, at) + base.slice(at + 1) : base.slice(0, at) + alphabet[rnd(64)] + base.slice(at);
    const ours = readCode(code), theirs = unpackReplay(code);
    if (ours) { kept += 1; assert.ok(theirs && theirs.ref.daily === ours.day && theirs.score === ours.score && theirs.tape.length === ours.shots, code); }
  }
  assert.ok(kept < 200, `the checksum lets few damaged codes through (${kept})`);   // a change that happens to leave the same bytes
});

// ---------------------------------------------------------------- posting and reading
test('board: a post is kept under a hash of the device\'s key, and comes back with its place', async () => {
  const w = world(), code = codeOf(w.today, 5000);
  const res = await w.post({ key: keyOf(1), sim: SIM, code });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ok: true, who: await whoOf(keyOf(1)), best: 5000, rank: 1 });
  assert.match(res.body.who, /^[0-9a-f]{20}$/);
  assert.equal(res.headers.get('cache-control'), 'no-store'); assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  const top = await w.top();
  assert.equal(top.status, 200); assert.equal(top.body.day, w.today);
  assert.deepEqual(top.body.rows.map((r) => [r.who, r.code]), [[res.body.who, code]]);
  assert.ok(!JSON.stringify(w.db.raw.prepare('SELECT * FROM daily').all()).includes(keyOf(1)), 'the key itself is nowhere in the database');
});

test('board: a device betters its own row, never worsens it, and never touches another\'s', async () => {
  const w = world();
  await w.post({ key: keyOf(1), sim: SIM, code: codeOf(w.today, 5000) });
  await w.post({ key: keyOf(2), sim: SIM, code: codeOf(w.today, 7000) });
  let res = await w.post({ key: keyOf(1), sim: SIM, code: codeOf(w.today, 4000) });
  assert.deepEqual([res.body.best, res.body.rank], [5000, 2], 'a worse game changes nothing');
  res = await w.post({ key: keyOf(1), sim: SIM, code: codeOf(w.today, 9000) });
  assert.deepEqual([res.body.best, res.body.rank], [9000, 1]);
  res = await w.post({ key: keyOf(1), sim: SIM, code: codeOf(w.today, 9000) });
  assert.deepEqual([res.body.best, res.body.rank], [9000, 1], 'the same game again');
  assert.deepEqual(w.rows().map((r) => r.score), [9000, 7000]);
  const top = await w.top();
  assert.deepEqual(top.body.rows.map((r) => readCode(r.code).score), [9000, 7000]);
});

test('board: thirty rows at most, best first, the earlier of two equal scores first', async () => {
  const w = world();
  for (let i = 0; i < 34; i += 1) w.db.raw.prepare('INSERT INTO daily (day, sim, who, score, code, at) VALUES (?, ?, ?, ?, ?, ?)').run(w.today, SIM, 'w' + String(i).padStart(19, '0'), 1000 + (i % 17) * 10, codeOf(w.today, 1000 + (i % 17) * 10, [{ ...TAPE[0], f: 90 + i }]), 5000 - i);
  const rows = (await w.top()).body.rows;
  assert.equal(rows.length, 30);
  const scores = rows.map((r) => readCode(r.code).score);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
  assert.ok(rows[0].at < rows[1].at && readCode(rows[0].code).score === readCode(rows[1].code).score, 'of two equal scores the earlier one leads');
});

test('board: a board belongs to one day and one set of rules', async () => {
  const w = world();
  await w.post({ key: keyOf(1), sim: SIM, code: codeOf(w.today, 5000) });
  await w.post({ key: keyOf(1), sim: 'ffffffff', code: codeOf(w.today, 6000) });
  await w.post({ key: keyOf(1), sim: SIM, code: codeOf(w.today - 1, 7000) });
  assert.deepEqual((await w.top()).body.rows.map((r) => readCode(r.code).score), [5000]);
  assert.deepEqual((await w.top(w.today, 'ffffffff')).body.rows.map((r) => readCode(r.code).score), [6000]);
  assert.deepEqual((await w.top(w.today - 1)).body.rows.map((r) => readCode(r.code).score), [7000]);
  assert.deepEqual((await w.top(w.today + 1)).body.rows, []);
});

test('board: only the rules of a release that SIMS names have a board', async () => {
  const w = world();
  const post = await w.post({ key: keyOf(1), sim: '12345678', code: codeOf(w.today, 5000) });
  assert.deepEqual([post.status, post.body.why], [400, 'rules']);
  const read = await w.top(w.today, '12345678');
  assert.deepEqual([read.status, read.body.why], [400, 'rules']);
  assert.deepEqual(w.rows(), [], 'nothing was kept, nothing was even asked of the database');
  w.env.SIMS = '';
  assert.deepEqual([(await w.top()).status, (await w.top()).body.why], [400, 'rules'], 'and with no release named there is no board at all');
  w.env.SIMS = '12345678';
  assert.equal((await w.post({ key: keyOf(1), sim: '12345678', code: codeOf(w.today, 5000) })).status, 200);
});

test('board: the very same throws are on a board once', async () => {
  const w = world(), code = codeOf(w.today, 5000);
  assert.equal((await w.post({ key: keyOf(1), sim: SIM, code })).status, 200);
  const copy = await w.post({ key: keyOf(2), sim: SIM, code });
  assert.deepEqual([copy.status, copy.body.why], [409, 'taken'], 'a copy under another key');
  // the same bytes spelled another way (the last letter's spare bits set) are not another game
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', last = letters.indexOf(code.at(-1));
  const twins = [1, 2, 3].map((bit) => code.slice(0, -1) + letters[last ^ bit]).filter((twin) => unpackReplay(twin) && unpackReplay(twin).score === 5000);
  for (const twin of twins) assert.deepEqual([(await w.post({ key: keyOf(2), sim: SIM, code: twin })).body.why, readCode(twin)], ['code', null], 'another spelling of the same bytes');
  assert.equal((await w.post({ key: keyOf(1), sim: SIM, code })).status, 200, 'the same device may send its own game again');
  assert.equal((await w.post({ key: keyOf(2), sim: SIM, code: codeOf(w.today, 5000, [{ ...TAPE[0], f: 91 }]) })).status, 200, 'a game of one\'s own with the same score is a row');
  assert.equal((await w.post({ key: keyOf(2), sim: 'ffffffff', code })).status, 200, 'and another board is another matter');
  assert.deepEqual(w.rows().map((r) => r.score), [5000, 5000, 5000]);
});

test('board: the player\'s calendar may be a day from the server\'s, not more', async () => {
  const w = world();
  for (const off of [-1, 0, 1]) assert.equal((await w.post({ key: keyOf(3), sim: SIM, code: codeOf(w.today + off, 100) })).status, 200, String(off));
  for (const off of [-2, 2, 400]) assert.deepEqual((await w.post({ key: keyOf(3), sim: SIM, code: codeOf(w.today + off, 100) })).body, { ok: false, why: 'day' }, String(off));
  assert.equal((await w.top(w.today + 2)).status, 400, 'nor is a day that far ahead read');
  assert.equal((await w.top(0)).status, 200, 'any day that has been may be read');
});

test('board: what is not a well-formed post is refused, with the reason', async () => {
  const w = world(), good = { key: keyOf(1), sim: SIM, code: codeOf(w.today, 5000) };
  const why = async (body, headers) => { const r = await w.post(body, headers); return [r.status, r.body.why]; };
  assert.deepEqual(await why(good, { origin: 'https://elsewhere.example' }), [403, 'elsewhere']);
  assert.deepEqual(await why(good, { 'content-type': 'text/plain' }), [415, 'type']);
  assert.deepEqual(await why('{"key":', {}), [400, 'form']);
  assert.deepEqual(await why('null', {}), [400, 'form']);
  assert.deepEqual(await why({ ...good, key: 'short' }), [400, 'form']);
  assert.deepEqual(await why({ ...good, key: keyOf(1).toUpperCase().replace(/0/g, 'G') }), [400, 'form']);
  assert.deepEqual(await why({ ...good, key: 5 }), [400, 'form']);
  assert.deepEqual(await why({ ...good, sim: 'nope' }), [400, 'form']);
  assert.deepEqual(await why({ ...good, sim: '12345678' }), [400, 'rules']);
  assert.deepEqual(await why({ ...good, code: packReplay({ ref: { stage: 'w1-1' }, score: 5, stars: 1, tape: TAPE }) }), [400, 'code']);
  // a letter changed: in the middle the bytes change and the checksum fails; at the end the change may fall on bits no byte uses, and then the spelling is not the one the game writes
  for (const at of [12, 20, good.code.length - 1]) for (const letter of ['A', 'B', 'Q', '_']) if (good.code[at] !== letter) assert.deepEqual(await why({ ...good, code: good.code.slice(0, at) + letter + good.code.slice(at + 1) }), [400, 'code'], `letter ${at} to ${letter}`);
  assert.deepEqual(await why({ ...good, code: codeOf(w.today, 0) }), [400, 'code']);
  assert.deepEqual(await why({ ...good, code: codeOf(w.today, 10000000) }), [400, 'code']);
  assert.deepEqual(await why({ ...good, pad: 'x'.repeat(5000) }), [413, 'long']);
  assert.deepEqual(w.rows(), [], 'and nothing of it is kept');
  assert.equal((await w.post(good, { origin: undefined })).status, 200, 'a post with no Origin header (not a browser) is read like any other');
});

test('board: bad questions get plain answers', async () => {
  const w = world();
  for (const path of ['/api/daily', '/api/daily?day=5', '/api/daily?day=x&sim=' + SIM, '/api/daily?day=-1&sim=' + SIM, '/api/daily?day=1.5&sim=' + SIM, '/api/daily?day=5&sim=XYZ', '/api/daily?day=99999999&sim=' + SIM]) assert.deepEqual([(await w.ask(path)).status, path], [400, path]);
  assert.equal((await w.ask('/api/other')).status, 404);
  assert.equal((await w.ask('/api/daily/x')).status, 404);
  const put = await w.ask('/api/daily', { method: 'PUT' });
  assert.equal(put.status, 405); assert.equal(put.headers.get('allow'), 'GET, POST');
});

test('board: posts from one address are slowed when the limiter says so, and nothing else is', async () => {
  const seen = [], w = world({ rate: { async limit({ key }) { seen.push(key); return { success: seen.length < 3 }; } } });
  const post = (n) => w.post({ key: keyOf(n), sim: SIM, code: codeOf(w.today, 100 + n) }, { 'cf-connecting-ip': '203.0.113.9' });
  assert.equal((await post(1)).status, 200); assert.equal((await post(2)).status, 200);
  const third = await post(3);
  assert.deepEqual([third.status, third.body.why, third.headers.get('retry-after')], [429, 'slow', '60']);
  assert.deepEqual(seen, ['203.0.113.9', '203.0.113.9', '203.0.113.9']);
  assert.equal((await w.top()).body.rows.length, 2, 'reading is not limited');
  await w.post({ key: keyOf(9), sim: SIM, code: 'junk' }, { 'cf-connecting-ip': '203.0.113.9' });
  assert.equal(seen.length, 3, 'a post that is refused for its form does not use up a turn');
  assert.ok(!JSON.stringify(w.db.raw.prepare('SELECT * FROM daily').all()).includes('203.0.113'), 'no address is kept');
});

test('board: a full day takes no new players, and still lets those on it better their rows', async () => {
  const w = world();
  w.db.raw.exec('BEGIN');
  const add = w.db.raw.prepare('INSERT INTO daily (day, sim, who, score, code, at) VALUES (?, ?, ?, ?, ?, ?)');
  for (let i = 0; i < 1999; i += 1) add.run(w.today, SIM, 'x' + String(i).padStart(19, '0'), 10, 'c' + i, 1);
  w.db.raw.exec('COMMIT');
  assert.equal((await w.post({ key: keyOf(1), sim: SIM, code: codeOf(w.today, 500) })).status, 200, 'the last free place');
  const late = await w.post({ key: keyOf(2), sim: SIM, code: codeOf(w.today, 900) });
  assert.deepEqual([late.status, late.body.why], [503, 'full']);
  const again = await w.post({ key: keyOf(1), sim: SIM, code: codeOf(w.today, 800) });
  assert.deepEqual([again.status, again.body.best, again.body.rank], [200, 800, 1]);
  assert.equal((await w.post({ key: keyOf(2), sim: 'ffffffff', code: codeOf(w.today, 900) })).status, 200, 'another board is not full');
});

test('board: old days are dropped when a new board gets its first row', async () => {
  const w = world();
  const add = w.db.raw.prepare('INSERT INTO daily (day, sim, who, score, code, at) VALUES (?, ?, ?, ?, ?, ?)');
  add.run(w.today - 31, SIM, 'old000000000', 10, 'c', 1); add.run(w.today - 30, SIM, 'kept00000000', 10, 'c', 1);
  await w.post({ key: keyOf(1), sim: SIM, code: codeOf(w.today, 500) });
  assert.deepEqual(w.rows().map((r) => r.who).sort(), [await whoOf(keyOf(1)), 'kept00000000'].sort());
  add.run(w.today - 70, SIM, 'older0000000', 10, 'c', 1);
  await w.post({ key: keyOf(2), sim: SIM, code: codeOf(w.today, 600) });
  assert.ok(w.rows().some((r) => r.who === 'older0000000'), 'the second row of the day does not look again');
});

test('board: a database that is down is a plain "not now", never an error thrown at the site', async () => {
  const w = world();
  w.db.down = new Error('D1_ERROR: too many requests');
  const read = await w.top(), write = await w.post({ key: keyOf(1), sim: SIM, code: codeOf(w.today, 500) });
  assert.deepEqual([read.status, read.body, read.headers.get('retry-after')], [503, { ok: false, why: 'down' }, '30']);
  assert.deepEqual([write.status, write.body.why], [503, 'down']);
  delete w.env.DB;
  assert.deepEqual([(await w.top()).status, (await w.top()).body.why], [503, 'off'], 'and a Worker without the binding says the board is off');
});

// ---------------------------------------------------------------- inside the Worker
test('board: the Worker hands /api/ to the board and everything else stays as it was', async () => {
  const db = d1(SCHEMA), env = { DB: db, SIMS: SIM, REPO: 'ruvnet/x', SITE_SHA: 'a'.repeat(40), MANIFEST_SHA256: 'b'.repeat(64), FILES: { async get() { return null; }, async put() {} } };
  const ctx = { waitUntil() {} }, today = dayNow();
  const post = await worker.fetch(new Request(SITE + '/api/daily', { method: 'POST', headers: { 'content-type': 'application/json', origin: SITE }, body: JSON.stringify({ key: keyOf(1), sim: SIM, code: codeOf(today, 777) }) }), env, ctx);
  assert.equal(post.status, 200); assert.equal((await post.json()).best, 777);
  const read = await worker.fetch(new Request(SITE + `/api/daily?day=${today}&sim=${SIM}`), env, ctx);
  assert.equal((await read.json()).rows.length, 1);
  const http = await worker.fetch(new Request('http://terds.ruv.io/api/daily?day=1&sim=' + SIM), env, ctx);
  assert.equal(http.status, 301);
  const elsewhere = await worker.fetch(new Request(SITE + '/app.js', { method: 'POST' }), env, ctx);
  assert.equal(elsewhere.status, 405, 'a file still takes no POST');
  assert.equal((await worker.fetch(new Request(SITE + '/api'), env, ctx)).status >= 400, true, '/api alone is not the board');
});
