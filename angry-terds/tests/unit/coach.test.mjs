// The Coach (ADR-026): thinking leaves no trace, advice is what the physics found, and a second opinion from
// Claude is tried before it is believed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWasm } from '../../tools/solve.mjs';
import { STAGES } from '../../web/src/levels/levels.js';
import { Session } from '../../web/src/sim/session.js';
import { rngOf, tryThrow, SETTLE_BEFORE_SHOT } from '../../web/src/sim/solver.js';
import { askCoach, coachPrompt, describe, jsonIn, lineFor, outcome, shotFrom, think, thinkNow } from '../../web/src/coach.js';

const core = await loadWasm();
const stage = (id) => STAGES.flat().find((l) => l.id === id);
const ready = (id) => { const s = new Session(core, stage(id)); for (let i = 0; i < SETTLE_BEFORE_SHOT; i += 1) s.step(); return s; };
const state = (s) => ({ phase: s.phase, ammoLeft: s.ammoLeft, score: s.score, frame: s.frame, tape: s.tape.length, foes: s.enemiesAlive, bodies: [...s.core.bodies] });
/** A stand-in for the page's `sample`. `answer` may be a function of the options (to use the tools it is lent). */
function standIn(answer, limits = { tools: false }) {
  const calls = [];
  const reply = async (input, opts) => { calls.push({ input, opts }); const a = typeof answer === 'function' ? await answer(opts) : answer; if (a && a.code) throw a; return a; };
  const sample = async (input, opts) => ({ text: JSON.stringify(await reply(input, opts)), truncated: false });
  sample.json = reply; sample.limits = async () => limits;
  return { sample, calls };
}

test('a think leaves the game exactly as it was and names a throw that does what it says', () => {
  for (const id of ['w1-1', 'w2-4', 'w3-10', 'w4-6']) {
    const s = ready(id), before = state(s);
    const best = thinkNow(s, { rng: rngOf(5) });
    assert.deepEqual(state(s), before, `${id}: nothing moved`);
    assert.ok(best && best.out && best.all.length >= 1 && best.all[0] === best, `${id}: a best throw, first in its list`);
    assert.ok(best.all.every((t, i) => !i || t.value <= best.all[i - 1].value), 'best first');
    // the outcome it reports is the outcome of really making that throw
    const again = tryThrow(s, best);
    assert.deepEqual(again, best.out, `${id}: tried again, the same`);
    assert.equal(typeof lineFor(best, s.currentKind), 'string');
    assert.ok(lineFor(best, s.currentKind).length < 90 && !/undefined|NaN/.test(lineFor(best, s.currentKind)), lineFor(best, s.currentKind));
  }
});

test('on the first stages the Coach finds a throw that takes a toilet, and following it wins the stage', () => {
  let hits = 0, won = 0;
  for (const id of ['w1-1', 'w1-2', 'w1-3', 'w1-4', 'w1-5']) {
    const s = ready(id);
    if (thinkNow(s, { rng: rngOf(11) }).out.kills > 0) hits += 1;
    // a player who does what the Coach says, throw after throw
    for (let n = 0; n < 9 && !s.result; n += 1) {
      const best = thinkNow(s, { rng: rngOf(11 + n) });
      if (!best) break;
      s.fire(best.angle, best.power);
      for (let i = 0; i < 1500 && s.phase === 'flight'; i += 1) { if (i === best.tapFrame) s.tap(); s.step(); }
      for (let i = 0; i < 2400 && !s.result && !(s.phase === 'aim' && s.core.settled); i += 1) s.step();   // a player waits for things to come to rest
      for (let i = 0; i < SETTLE_BEFORE_SHOT && !s.result; i += 1) s.step();
    }
    if (s.result && s.result.won) won += 1;
  }
  assert.ok(hits >= 4 && won >= 4, `${hits} of 5 first throws take a toilet, ${won} of 5 stages are won by following the Coach`);
});

test('it works a throw at a time, stops at a win, and puts remembered throws first', () => {
  const s = ready('w1-1'), run = think(s, { rng: rngOf(3), limit: 8 });
  let steps = 0, last = null;
  for (let step = run.next(); !step.done; step = run.next()) { steps += 1; last = step.value; assert.ok(last.tried === steps && last.of <= 8); }
  assert.ok(steps >= 1 && steps <= 8);
  if (last.best && last.best.out.won) assert.ok(steps <= last.of, 'a win ends it');
  // a prior that likes lobs has them tried first
  const order = [], lobFirst = think(ready('w1-3'), { rng: rngOf(3), limit: 6, prior: (c) => { order.push(c.angle); return c.angle; } });
  const first = lobFirst.next().value;
  assert.ok(order.length > 6 && first.tried === 1);
  const best = thinkNow(ready('w1-3'), { rng: rngOf(3), limit: 1, prior: (c) => c.angle });
  assert.equal(best.angle, Math.max(...order), 'the one tried is the one the prior likes most');
  // nothing to think about once the game is over or mid-flight
  const flying = ready('w1-1'); flying.fire(0.5, 0.5);
  assert.equal(thinkNow(flying, { rng: rngOf(1) }), null);
});

test('the stage in words holds only the game\'s own names and numbers', () => {
  const text = describe(ready('w3-10'));
  assert.match(text, /IN HAND: Classic Turd \(tap in flight: a boost forward\)\. AFTER THAT: /);
  assert.match(text, /TOILETS LEFT \(all must go\): .*Sir Flush at \(-?\d+\.\d, \d+\.\d\), health 100%/);
  assert.match(text, /THE KING'S MOVE: He bats terds away with plungers/);
  assert.match(text, /BLOCKS IN THE WAY: \d+ wood, \d+ glass, \d+ stone\./);
  assert.match(describe(ready('w1-5t')), /TODAY'S TWIST: \w+/);
  assert.ok(!/undefined|NaN|\[object/.test(text), text);
  const last = ready('w1-1'); while (last.ammoLeft > 1) { last.fire(1.5, 0.05); for (let i = 0; i < 600 && last.phase === 'flight'; i += 1) last.step(); }
  if (last.phase === 'aim') assert.match(describe(last), /this is the last throw/);
});

test('the prompt lists the tried throws with what the physics said, and offers the tool only where there is one', () => {
  const s = ready('w2-4'), best = thinkNow(s, { rng: rngOf(5) });
  const plainAsk = coachPrompt(s, best.all, false), withTool = coachPrompt(s, best.all, true);
  assert.match(plainAsk, /1\. -?\d+ degrees at \d+% power, (no tap|tap after \d\.\d\d s): /);
  assert.ok(plainAsk.split('\n').filter((l) => /^\d\. /.test(l)).length === Math.min(6, best.all.length));
  assert.ok(!/try_throw/.test(plainAsk) && /try_throw up to 5 times/.test(withTool) && /"throw":/.test(withTool) && !/"throw":/.test(plainAsk));
  assert.match(coachPrompt(s, [], false), /\(none worked\)/);
});

test('a throw from Claude\'s words is clamped to what the sling can do', () => {
  assert.deepEqual(shotFrom({ angle: 45, power: 80, tap: 0.5 }), { angle: 0.7854, power: 0.8, tapFrame: 30, at: 'toilet' });
  assert.deepEqual(shotFrom({ angle: 999, power: -5 }), { angle: Math.round((85 / 180) * Math.PI * 1e4) / 1e4, power: 0.1, tapFrame: -1, at: 'toilet' });
  assert.equal(shotFrom({ angle: '30', power: '55', tap: null }).tapFrame, -1);
  for (const bad of [null, 7, 'throw', [], {}, { angle: 30 }, { power: 50 }, { angle: 'up', power: 50 }, { angle: NaN, power: 50 }]) assert.equal(shotFrom(bad), null);
  assert.deepEqual(jsonIn('Sure! {"pick": 2, "say": "Go on."} Good luck.'), { pick: 2, say: 'Go on.' });
  for (const bad of ['', 'no json', '{broken', '[1,2]', null, '}{']) assert.equal(jsonIn(bad), null);
  assert.equal(outcome(null), 'it cannot be thrown');
  assert.equal(outcome({ won: false, kills: 2, gain: 9000 }), '2 toilets down');
  assert.equal(outcome({ won: false, kills: 0, gain: 0 }), 'nothing');
});

test('a second opinion: the pick is one of the tried throws, the words are plain, the game is left alone', async () => {
  const s = ready('w2-4'), before = state(s), tried = thinkNow(s, { rng: rngOf(5) }).all;
  const { sample, calls } = standIn({ pick: 2, say: 'Lob it, kid. <b>Trust</b> the\narc.' });
  const stop = new AbortController(), advice = await askCoach(sample, s, tried, { signal: stop.signal });
  assert.equal(advice.shot, tried[Math.min(1, tried.length - 1)]);
  assert.equal(advice.say, 'Lob it, kid. b Trust /b the arc.');
  assert.equal(advice.own, false);
  assert.deepEqual(state(s), before);
  assert.equal(calls.length, 1); assert.equal(calls[0].opts.cache, false); assert.equal(calls[0].opts.signal, stop.signal); assert.ok(!('tools' in calls[0].opts));
  // a pick that is no pick falls back to the physics' best; nonsense is no advice
  for (const pick of [0, 99, -1, 1.5, '2', null, undefined]) assert.equal((await askCoach(standIn({ pick, say: 'x' }).sample, s, tried)).shot, tried[0], String(pick));
  for (const junk of [null, 'go', 42]) await assert.rejects(askCoach(standIn(junk).sample, s, tried), (e) => e.code === 'no_advice');
  await assert.rejects(askCoach(standIn({ pick: 1, say: 'x' }).sample, s, []), (e) => e.code === 'no_advice');
  await assert.rejects(askCoach(standIn({ code: 'rate_limited', message: 'x' }).sample, s, tried), (e) => e.code === 'rate_limited');
  assert.deepEqual(state(s), before);
});

test('where Claude is lent the tool, its tries run on the physics, are counted, and its own throw must hold up', async () => {
  const s = ready('w1-1'), before = state(s), tried = thinkNow(s, { rng: rngOf(5) }).all, seen = [];
  const good = { angle: tried[0].angle * 180 / Math.PI, power: tried[0].power * 100, tap: tried[0].tapFrame == null || tried[0].tapFrame < 0 ? null : tried[0].tapFrame / 60 };
  // Claude tries seven throws (two beyond its allowance, one malformed), then proposes its own
  const { sample, calls } = standIn(async (opts) => {
    const tool = opts.tools[0];
    for (let i = 0; i < 7; i += 1) seen.push(await tool.execute(i === 1 ? { angle: 'x' } : { angle: 20 + i * 8, power: 70, tap: null }));
    return { pick: null, throw: good, say: 'Mine is better.' };
  }, { tools: true });
  const advice = await askCoach(sample, s, tried);
  assert.equal(calls[0].opts.tools[0].name, 'try_throw'); assert.ok(!('cache' in calls[0].opts), 'no cache with tools');
  assert.ok(seen[0].result && typeof seen[0].toilets_left === 'number' && seen[1].error && seen[5].error && seen[6].error, JSON.stringify(seen));
  assert.equal(advice.own, true); assert.ok(advice.shot.out && advice.shot.value >= tried[0].value * 0.8);
  assert.deepEqual(state(s), before, 'every try was undone');
  // an own throw that does nothing loses to what the physics already knew
  const weak = await askCoach(standIn({ pick: 1, throw: { angle: 85, power: 10, tap: null }, say: 'Straight up!' }, { tools: true }).sample, s, tried);
  assert.equal(weak.own, false); assert.equal(weak.shot, tried[0]);
  // a page that cannot say what it can lend lends nothing
  const { sample: odd, calls: oddCalls } = standIn({ pick: 1, say: 'x' }); odd.limits = async () => { throw new Error('nope'); };
  await askCoach(odd, s, tried); assert.ok(!('tools' in oddCalls[0].opts));
});
