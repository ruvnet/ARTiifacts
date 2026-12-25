// Replays (ADR-023): a game is the list of its throws. Recorded by Session, played back by replay.js, and carried
// in share codes whose bytes come from strangers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWasm, replay, rngOf } from '../../tools/solve.mjs';
import { STAGES } from '../../web/src/levels/levels.js';
import { Session } from '../../web/src/sim/session.js';
import { runTape, validTape, TapePlayer, TAPE_MAX } from '../../web/src/sim/replay.js';
import { Writer, Reader, pack, unpack, checksum } from '../../web/src/share/bytes.js';
import { packReplay, unpackReplay } from '../../web/src/share/replay-code.js';

const core = await loadWasm();
const stage = (id) => STAGES.flat().find((l) => l.id === id);
/** A stored solution played with the solver's own timing, and the tape the session kept of it. */
const solved = (id) => { const l = stage(id), s = replay(core, l, l.solution); return { level: l, session: s, tape: s.tape.map((t) => ({ ...t })) }; };

test('a session keeps a tape of its throws, to four places', () => {
  const s = new Session(core, stage('w1-1'));
  for (let i = 0; i < 60; i += 1) s.step();
  assert.ok(s.fire(0.123456, 0.987654));
  for (let i = 0; i < 12; i += 1) s.step();
  assert.equal(s.tap(), true);
  assert.deepEqual(s.tape, [{ f: 60, k: s.level.ammo[0], a: 1235, p: 9877, t: 12 }]);
  assert.equal(s.tap(), false, 'one tap per throw');
  assert.equal(s.tape[0].t, 12);
});

test('playing a tape back gives the same game, frame for frame', () => {
  for (const id of ['w1-1', 'w2-6r', 'w3-4t', 'w1-10', 'w2-10', 'w3-10', 'w4-10t']) {
    const { level, session, tape } = solved(id);
    assert.ok(session.result?.won, `${id} solution wins`);
    assert.ok(validTape(tape), `${id} tape is well formed`);
    const again = runTape(core, level, tape);
    assert.ok(again.ok, `${id} tape fits its stage`);
    assert.deepEqual(again.session.result, session.result, `${id} same result`);
    assert.equal(again.session.frame, session.frame, `${id} same length`);
  }
});

test('a tape that does not fit its stage is refused, and never runs for long', () => {
  const { tape } = solved('w1-1');
  const other = runTape(core, stage('w4-10'), [{ ...tape[0], k: 3 }]);
  assert.equal(other.ok, false, 'that stage has no such terd');
  const early = runTape(core, stage('w1-1'), [{ ...tape[0], f: 10 }, { ...tape[0], f: 12 }]);
  assert.equal(early.ok, false, 'a second throw while the first is still flying');
  const unfinished = runTape(core, stage('w4-10'), [{ f: 60, k: stage('w4-10').ammo[0], a: 15000, p: 3000, t: -1 }]);
  assert.ok(unfinished.ok && !unfinished.session.result?.won && unfinished.session.frame < 60 + 60 * 41, 'it gives up after a while');
});

test('tapes from outside are checked before they are played', () => {
  const good = { f: 60, k: 0, a: 4000, p: 8000, t: -1 };
  assert.ok(validTape([]) && validTape([good, { ...good, f: 300 }]));
  for (const bad of [null, {}, 'x', [null], [{ ...good, f: -1 }], [{ ...good, k: 6 }], [{ ...good, a: 40000 }], [{ ...good, p: 10001 }], [{ ...good, t: -2 }], [{ ...good, f: 1.5 }],
    [good, good], [{ ...good, f: TAPE_MAX.frame + 1 }], Array.from({ length: TAPE_MAX.shots + 1 }, (_, i) => ({ ...good, f: 60 + i }))]) {
    assert.equal(validTape(bad), false, JSON.stringify(bad)?.slice(0, 60));
  }
  const player = new TapePlayer([good]);
  assert.equal(player.done, false);
});

test('bytes: what is written is read back, and reading past the end throws', () => {
  const bytes = new Writer().u8(200).u16(65535).u32(4000000000).i16(-12345).varint(0).varint(300).varint(2 ** 28).bytes([1, 2, 3]).done();
  const r = new Reader(bytes);
  assert.deepEqual([r.u8(), r.u16(), r.u32(), r.i16(), r.varint(), r.varint(), r.varint(), [...r.bytes(3)], r.left], [200, 65535, 4000000000, -12345, 0, 300, 2 ** 28, [1, 2, 3], 0]);
  assert.throws(() => r.u8(), RangeError);
  assert.throws(() => new Reader(Uint8Array.of(255, 255, 255, 255, 255, 255)).varint(), RangeError);
  assert.equal(checksum(Uint8Array.of(1, 2, 3)), checksum([1, 2, 3]));
});

test('codes: a changed, cut or foreign code is refused', () => {
  const bytes = Uint8Array.from({ length: 40 }, (_, i) => (i * 37) % 256), code = pack('ATX1', bytes);
  assert.match(code, /^ATX1\.[A-Za-z0-9_-]+$/);
  assert.deepEqual([...unpack('ATX1', code)], [...bytes]);
  assert.deepEqual([...unpack('ATX1', `  ${code.slice(0, 20)}\n ${code.slice(20)} `)], [...bytes], 'spaces and line breaks from pasting are ignored');
  const swapped = code.slice(0, 12) + (code[12] === 'A' ? 'B' : 'A') + code.slice(13);
  for (const bad of [swapped, code.slice(0, -3), code.replace('ATX1', 'ATL1'), 'ATX1.', 'ATX1.!!!!', '', null, undefined, 42, 'ATX1.' + 'A'.repeat(20000)]) assert.equal(unpack('ATX1', bad), null, String(bad).slice(0, 30));
  assert.equal(unpack('ATX1', code, 16), null, 'longer than allowed');
});

test('a replay code carries the stage, the score it claims and the throws', () => {
  const { session, tape } = solved('w3-10');
  const refs = [{ stage: 'w3-10' }, { daily: 358 }, { endless: { seed: 123456, n: 7 } }, { custom: 'ATL1.AAAA' }];
  for (const ref of refs) {
    const code = packReplay({ ref, score: session.score, stars: session.result.stars, tape });
    const back = unpackReplay(code);
    assert.deepEqual(back, { ref, score: session.score, stars: session.result.stars, tape }, JSON.stringify(ref));
  }
  assert.equal(unpackReplay(packReplay({ ref: { stage: 'w3-10' }, score: 1, stars: 1, tape }).replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'))), null);
});

test('replay codes made of random bytes never get through as a game', () => {
  const rng = rngOf(99);
  let read = 0;
  for (let i = 0; i < 3000; i += 1) {
    const bytes = Uint8Array.from({ length: 1 + Math.floor(rng() * 60) }, () => Math.floor(rng() * 256));
    if (i % 3 === 0) bytes[0] = 1;                                   // the right format number, so the rest gets read
    const back = unpackReplay(pack('ATR1', bytes));
    if (back) { read += 1; assert.ok(validTape(back.tape) && Number.isInteger(back.score)); }
  }
  assert.ok(read < 3000);
});
