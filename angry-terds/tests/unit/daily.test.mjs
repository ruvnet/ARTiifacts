// The Daily board's server side (deploy/daily.js) against a real SQLite database standing in for D1, and its reading
// of replay codes held against the game's own (web/src/share/replay-code.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker from '../../deploy/worker.js';
import { daily, readCode, runOf, whoOf, dayNow, forget } from '../../deploy/daily.js';
import { packReplay, unpackReplay } from '../../web/src/share/replay-code.js';
import { Writer, pack } from '../../web/src/share/bytes.js';
import { d1 } from '../../tools/lib/d1.mjs';

const SCHEMA = fs.readFileSync(new URL('../../deploy/schema.sql', import.meta.url), 'utf8');
const SITE = 'https://terds.ruv.io', SIM = '0a1b2c3d';
const TAPE = [{ f: 90, k: 0, a: 12000, p: 1500, t: -1 }, { f: 400, k: 1, a: -3000, p: 9000, t: 30 }];
/** A game of its own for player n: the first throw made n frames later. */
const tapeOf = (n) => [{ ...TAPE[0], f: 90 + n }, TAPE[1]];
const keyOf = (n) => n.toString(16).padStart(32, '0');
const codeOf = (day, score, tape = TAPE, stars = 2) => packReplay({ ref: { daily: day }, score, stars, tape });

function world({ rate = null, reads = null } = {}) {
  forget();
  const w = { db: d1(SCHEMA), waits: [], today: dayNow(), asked: 0 };
  const prepare = w.db.prepare.bind(w.db);
  w.db.prepare = (sql) => { w.asked += 1; return prepare(sql); };                // how many statements the module made
  w.env = { DB: w.db, SIMS: SIM + ', ffffffff', ...(rate ? { RATE: rate } : {}), ...(reads ? { READS: reads } : {}) };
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
  w.count = (day = w.today, sim = SIM) => w.db.raw.prepare('SELECT n FROM boards WHERE day = ? AND sim = ?').get(day, sim)?.n ?? 0;
  /** Puts a row in the database behind the module's back. */
  w.plant = (day, who, score, code, at = 1, sim = SIM) => w.db.raw.prepare('INSERT INTO daily (day, sim, who, score, code, run, at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(day, sim, who, score, code, 'run-of-' + who, at);
  return w;
}

// ---------------------------------------------------------------- reading a code
test('board: the server reads a Daily code as the game does', () => {
  const code = codeOf(359, 12340), { throws, ...said } = readCode(code);
  assert.deepEqual(said, { day: 359, score: 12340, stars: 2, shots: 2, frames: 400 });
  assert.equal(throws.length, 7 + 8, 'the throws alone: 7 bytes for the first, 8 for the second (its frame takes two)');
  const game = unpackReplay(code);
  assert.equal(game.ref.daily, 359); assert.equal(game.score, 12340); assert.equal(game.tape.length, 2);
  const long = Array.from({ length: 40 }, (_, i) => ({ f: i * 1350, k: i % 6, a: (i % 2 ? -1 : 1) * 31416, p: 10000, t: 1200 }));
  const { throws: all, ...most } = readCode(codeOf(1, 9999999, long, 3));
  assert.deepEqual(most, { day: 1, score: 9999999, stars: 3, shots: 40, frames: 52650 });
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

test('board: a game has one spelling: a number written with spare bytes is not read, though the game reads it', () => {
  const head = (w) => w.u8(1).u8(1).u32(10).u32(500).u8(2).u8(1);
  const plain = pack('ATR1', head(new Writer()).varint(90).u8(0).i16(100).u16(5000).varint(0).done());
  const spare = {
    'the frame, 90 as two bytes': pack('ATR1', head(new Writer()).u8(90 | 128).u8(0).u8(0).i16(100).u16(5000).varint(0).done()),
    'the frame, 90 as three bytes': pack('ATR1', head(new Writer()).u8(90 | 128).u8(128).u8(0).u8(0).i16(100).u16(5000).varint(0).done()),
    'the tap, none as two bytes': pack('ATR1', head(new Writer()).varint(90).u8(0).i16(100).u16(5000).u8(128).u8(0).done()),
  };
  assert.ok(readCode(plain));
  for (const [name, code] of Object.entries(spare)) {
    assert.deepEqual(unpackReplay(code)?.tape, unpackReplay(plain).tape, name + ': the game reads the same throws');
    assert.equal(readCode(code), null, name + ': the server does not take that spelling');
  }
  // and a number that needs its second byte is read
  assert.equal(readCode(pack('ATR1', head(new Writer()).varint(300).u8(0).i16(100).u16(5000).varint(200).done())).frames, 300);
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

test('board: a game is known by its throws alone, not by what its code claims for them', async () => {
  const a = readCode(codeOf(359, 5000, TAPE, 2)), b = readCode(codeOf(359, 9999, TAPE, 3)), c = readCode(codeOf(360, 5000, TAPE, 2)), d = readCode(codeOf(359, 5000, tapeOf(1), 2));
  assert.equal(await runOf(a.throws), await runOf(b.throws), 'another score and other stars, the same throws');
  assert.equal(await runOf(a.throws), await runOf(c.throws), 'another day (a board is a day\'s, so the day is not part of it)');
  assert.notEqual(await runOf(a.throws), await runOf(d.throws), 'a throw one frame later is another game');
  assert.match(await runOf(a.throws), /^[0-9a-f]{32}$/);
});

// ---------------------------------------------------------------- posting and reading
test('board: a post is kept under a hash of the device\'s key', async () => {
  const w = world(), code = codeOf(w.today, 5000);
  const res = await w.post({ key: keyOf(1), sim: SIM, code });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ok: true, who: await whoOf(keyOf(1)), best: 5000 });
  assert.match(res.body.who, /^[0-9a-f]{20}$/);
  assert.equal(res.headers.get('cache-control'), 'no-store'); assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  const top = await w.top();
  assert.equal(top.status, 200); assert.equal(top.body.day, w.today);
  assert.deepEqual(top.body.rows.map((r) => [r.who, r.code]), [[res.body.who, code]]);
  assert.deepEqual(Object.keys(top.body.rows[0]).sort(), ['at', 'code', 'who'], 'a row is sent as who, code and when: nothing else');
  assert.ok(!JSON.stringify(w.db.raw.prepare('SELECT * FROM daily').all()).includes(keyOf(1)), 'the key itself is nowhere in the database');
  assert.equal(w.count(), 1, 'and the board counts its rows');
});

test('board: a device betters its own row, never worsens it, and never touches another\'s', async () => {
  const w = world();
  await w.post({ key: keyOf(1), sim: SIM, code: codeOf(w.today, 5000, tapeOf(1)) });
  await w.post({ key: keyOf(2), sim: SIM, code: codeOf(w.today, 7000, tapeOf(2)) });
  let res = await w.post({ key: keyOf(1), sim: SIM, code: codeOf(w.today, 4000, tapeOf(3)) });
  assert.equal(res.body.best, 5000, 'a worse game changes nothing');
  assert.deepEqual((await w.top()).body.rows.map((r) => readCode(r.code).score), [7000, 5000]);
  res = await w.post({ key: keyOf(1), sim: SIM, code: codeOf(w.today, 9000, tapeOf(4)) });
  assert.equal(res.body.best, 9000);
  res = await w.post({ key: keyOf(1), sim: SIM, code: codeOf(w.today, 9000, tapeOf(4)) });
  assert.deepEqual([res.status, res.body.best], [200, 9000], 'the same game again');
  assert.deepEqual(w.rows().map((r) => r.score), [9000, 7000]);
  assert.deepEqual((await w.top()).body.rows.map((r) => readCode(r.code).score), [9000, 7000]);
  assert.equal(w.count(), 2, 'a bettered row is still one row');
});

test('board: thirty rows at most, best first, the earlier of two equal scores first', async () => {
  const w = world();
  for (let i = 0; i < 34; i += 1) w.plant(w.today, 'w' + String(i).padStart(19, '0'), 1000 + (i % 17) * 10, codeOf(w.today, 1000 + (i % 17) * 10, tapeOf(i)), 5000 - i);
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
  assert.deepEqual([w.rows(), w.asked], [[], 0], 'nothing was kept, nothing was even asked of the database');
  w.env.SIMS = '';
  assert.deepEqual([(await w.top()).status, (await w.top()).body.why], [400, 'rules'], 'and with no release named there is no board at all');
  w.env.SIMS = '12345678';
  assert.equal((await w.post({ key: keyOf(1), sim: '12345678', code: codeOf(w.today, 5000) })).status, 200);
});

test('board: the same throws are on a board once, whatever a copy claims for them and however it is spelled', async () => {
  const w = world(), code = codeOf(w.today, 5000);
  assert.equal((await w.post({ key: keyOf(1), sim: SIM, code })).status, 200);
  const why = async (c) => { const r = await w.post({ key: keyOf(2), sim: SIM, code: c }); return [r.status, r.body.why]; };
  assert.deepEqual(await why(code), [409, 'taken'], 'the code itself under another key');
  assert.deepEqual(await why(codeOf(w.today, 5000, TAPE, 3)), [409, 'taken'], 'the same throws with other stars');
  assert.deepEqual(await why(codeOf(w.today, 6000, TAPE, 2)), [409, 'taken'], 'the same throws with a higher score');
  // the same bytes spelled another way (the last letter's spare bits set) are not read at all
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', last = letters.indexOf(code.at(-1));
  for (const twin of [1, 2, 3].map((bit) => code.slice(0, -1) + letters[last ^ bit]).filter((t) => unpackReplay(t)?.score === 5000)) assert.deepEqual([await why(twin), readCode(twin)], [[400, 'code'], null], 'another spelling of the same bytes');
  assert.equal((await w.post({ key: keyOf(1), sim: SIM, code })).status, 200, 'the same device may send its own game again');
  assert.equal((await w.post({ key: keyOf(2), sim: 'ffffffff', code })).status, 200, 'and another board is another matter');
  // what the server cannot see: the same game with a throw added after the win is other throws. The page drops it:
  // a row whose game is over before its last throw does not hold up (web/src/main.js, tests/visual/board.mjs).
  assert.deepEqual(await why(codeOf(w.today, 5000, [...TAPE, { f: 900, k: 0, a: 1, p: 1, t: -1 }])), [200, undefined]);
  assert.deepEqual(w.rows().filter((r) => r.sim === SIM).map((r) => r.score), [5000, 5000]);
});

test('board: the player\'s calendar may be a day from the server\'s, not more', async () => {
  const w = world();
  for (const off of [-1, 0, 1]) assert.equal((await w.post({ key: keyOf(3), sim: SIM, code: codeOf(w.today + off, 100) })).status, 200, String(off));
  for (const off of [-2, 2, 400]) assert.deepEqual((await w.post({ key: keyOf(3), sim: SIM, code: codeOf(w.today + off, 100) })).body, { ok: false, why: 'day' }, String(off));
  assert.equal((await w.top(w.today + 2)).status, 400, 'nor is a day that far ahead read');
  const old = await w.top(0), before = w.asked;
  assert.deepEqual([old.status, old.body.rows], [200, []], 'any day that has been may be asked for');
  await w.top(w.today - 31);
  assert.equal(w.asked, before, 'but a day whose rows were dropped long ago is not asked of the database');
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
  assert.deepEqual([w.rows(), w.asked], [[], 0], 'nothing of it is kept, and the database is not asked');
  assert.equal((await w.post(good, { origin: null })).status, 200, 'a post with no Origin header (not a browser) is read like any other');
});

test('board: bad questions get plain answers', async () => {
  const w = world();
  for (const path of ['/api/daily', '/api/daily?day=5', '/api/daily?day=x&sim=' + SIM, '/api/daily?day=-1&sim=' + SIM, '/api/daily?day=1.5&sim=' + SIM, '/api/daily?day=5&sim=XYZ', '/api/daily?day=99999999&sim=' + SIM]) assert.deepEqual([(await w.ask(path)).status, path], [400, path]);
  assert.equal((await w.ask('/api/other')).status, 404);
  assert.equal((await w.ask('/api/daily/x')).status, 404);
  const put = await w.ask('/api/daily', { method: 'PUT' });
  assert.equal(put.status, 405); assert.equal(put.headers.get('allow'), 'GET, POST');
});

test('board: posts from one address are slowed when the limiter says so', async () => {
  const seen = [], w = world({ rate: { async limit({ key }) { seen.push(key); return { success: seen.length < 3 }; } } });
  const post = (n) => w.post({ key: keyOf(n), sim: SIM, code: codeOf(w.today, 100 + n, tapeOf(n)) }, { 'cf-connecting-ip': '203.0.113.9' });
  assert.equal((await post(1)).status, 200); assert.equal((await post(2)).status, 200);
  const third = await post(3);
  assert.deepEqual([third.status, third.body.why, third.headers.get('retry-after')], [429, 'slow', '60']);
  assert.deepEqual(seen, ['203.0.113.9', '203.0.113.9', '203.0.113.9']);
  assert.equal((await w.top()).body.rows.length, 2, 'reading has a limiter of its own');
  await w.post({ key: keyOf(9), sim: SIM, code: 'junk' }, { 'cf-connecting-ip': '203.0.113.9' });
  assert.equal(seen.length, 3, 'a post that is refused for its form does not use up a turn');
  assert.ok(!JSON.stringify(w.db.raw.prepare('SELECT * FROM daily').all()).includes('203.0.113'), 'no address is kept');
});

test('board: a board is answered from memory for a few seconds, and only a real question to the database counts as a read', async () => {
  const seen = [], w = world({ reads: { async limit({ key }) { seen.push(key); return { success: seen.length < 3 }; } } });
  const real = Date.now;
  let skew = 0;
  Date.now = () => real() + skew;
  try {
    const ask = (day) => w.ask(`/api/daily?day=${day}&sim=${SIM}`, { headers: { 'cf-connecting-ip': '198.51.100.7' } });
    await w.post({ key: keyOf(1), sim: SIM, code: codeOf(w.today, 500) });
    const before = w.asked;
    assert.equal((await ask(w.today)).body.rows.length, 1);
    assert.equal(w.asked, before + 1, 'the first question goes to the database');
    for (let i = 0; i < 20; i += 1) assert.equal((await ask(w.today)).body.rows.length, 1);
    assert.deepEqual([w.asked, seen.length], [before + 1, 1], 'twenty more are answered from memory and use no turn');
    await w.post({ key: keyOf(2), sim: SIM, code: codeOf(w.today, 700, tapeOf(2)) });
    const after = w.asked;
    assert.equal((await ask(w.today)).body.rows.length, 2, 'a post is seen at once where it was made');
    assert.equal(w.asked, after + 1);
    w.plant(w.today, 'p'.repeat(20), 900, codeOf(w.today, 900, tapeOf(3)));
    assert.equal((await ask(w.today)).body.rows.length, 2, 'a change behind the module\'s back is not, for a few seconds');
    skew = 6000;
    const late = await ask(w.today);
    assert.deepEqual([late.status, late.body.why, seen.length], [429, 'slow', 3], 'then the database is asked again: the third real question from this address is one too many');
    forget();
    assert.equal(seen.length, 3);
  } finally { Date.now = real; }
});

test('board: a day that is over everywhere is remembered for minutes', async () => {
  const w = world(), real = Date.now;
  let skew = 0;
  Date.now = () => real() + skew;
  try {
    w.plant(w.today - 5, 'o'.repeat(20), 100, codeOf(w.today - 5, 100));
    assert.equal((await w.top(w.today - 5)).body.rows.length, 1);
    const before = w.asked;
    skew = 60000;
    assert.equal((await w.top(w.today - 5)).body.rows.length, 1);
    assert.equal(w.asked, before, 'a minute later, still from memory');
    skew = 301000;
    await w.top(w.today - 5);
    assert.equal(w.asked, before + 1, 'after five minutes it is asked for again');
  } finally { Date.now = real; }
});

test('board: a full day takes no new players, and still lets those on it better their rows', async () => {
  const w = world();
  w.db.raw.prepare('INSERT INTO boards (day, sim, n) VALUES (?, ?, ?)').run(w.today, SIM, 1999);
  assert.equal((await w.post({ key: keyOf(1), sim: SIM, code: codeOf(w.today, 500, tapeOf(1)) })).status, 200, 'the last free place');
  assert.equal(w.count(), 2000);
  const asked = w.asked, late = await w.post({ key: keyOf(2), sim: SIM, code: codeOf(w.today, 900, tapeOf(2)) });
  assert.deepEqual([late.status, late.body.why], [503, 'full']);
  assert.ok(w.asked - asked <= 3, `a full board is known from its count, not by counting rows (${w.asked - asked} statements)`);
  const again = await w.post({ key: keyOf(1), sim: SIM, code: codeOf(w.today, 800, tapeOf(3)) });
  assert.deepEqual([again.status, again.body.best, w.count()], [200, 800, 2000]);
  assert.equal((await w.post({ key: keyOf(2), sim: 'ffffffff', code: codeOf(w.today, 900, tapeOf(2)) })).status, 200, 'another board is not full');
});

test('board: old days are dropped when a new board gets its first row', async () => {
  const w = world();
  w.plant(w.today - 31, 'old0'.repeat(5), 10, 'c'); w.plant(w.today - 30, 'kept'.repeat(5), 10, 'c');
  w.db.raw.prepare('INSERT INTO boards (day, sim, n) VALUES (?, ?, 1), (?, ?, 1)').run(w.today - 31, SIM, w.today - 30, SIM);
  await w.post({ key: keyOf(1), sim: SIM, code: codeOf(w.today, 500) });
  assert.deepEqual(w.rows().map((r) => r.who).sort(), [await whoOf(keyOf(1)), 'kept'.repeat(5)].sort());
  assert.deepEqual(w.db.raw.prepare('SELECT day FROM boards ORDER BY day').all().map((r) => r.day), [w.today - 30, w.today], 'and their counts with them');
  w.plant(w.today - 70, 'older'.repeat(4), 10, 'c');
  await w.post({ key: keyOf(2), sim: SIM, code: codeOf(w.today, 600, tapeOf(2)) });
  assert.ok(w.rows().some((r) => r.who === 'older'.repeat(4)), 'the second row of the day does not look again');
});

test('board: two posts at the same instant: the same throws under two keys, and one device twice', async () => {
  const w = world();
  w.db.lag = 15;
  const code = codeOf(w.today, 5000);
  const both = await Promise.all([w.post({ key: keyOf(1), sim: SIM, code }), w.post({ key: keyOf(2), sim: SIM, code })]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409], 'one is kept, the other is told the throws are taken (not that the board is down)');
  assert.equal(both.find((r) => r.status === 409).body.why, 'taken');
  assert.deepEqual([w.rows().length, w.count()], [1, 1], 'and the count was not raised for the one refused');
  const twice = await Promise.all([w.post({ key: keyOf(3), sim: SIM, code: codeOf(w.today, 600, tapeOf(3)) }), w.post({ key: keyOf(3), sim: SIM, code: codeOf(w.today, 900, tapeOf(4)) })]);
  assert.deepEqual(twice.map((r) => r.status), [200, 200]);
  assert.deepEqual(w.rows().map((r) => r.score).sort((a, b) => b - a), [5000, 900], 'one device, one row, the better game');
  assert.equal(w.count(), 2);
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
  forget();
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
