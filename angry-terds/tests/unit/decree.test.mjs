// The Royal Decree (ADR-027): Claude chooses from lists, the game builds the stage from its own data and bends any
// rule that the physics shows cannot be kept.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadWasm } from '../../tools/solve.mjs';
import { LEVELS, STAGES, WORLD_NAMES } from '../../web/src/levels/levels.js';
import { TWISTS } from '../../web/src/levels/variants.js';
import { replay, rngOf, solveNow, stability } from '../../web/src/sim/solver.js';
import { askDecree, decreeFrom, decreePrompt, decreeStage, fair, kept, playerRecord, ruleLine, terms } from '../../web/src/decree.js';

const core = await loadWasm();
const GOOD = { world: 1, stage: 4, twist: 'moon', ammo: ['poop', 'spit', 'dung', 'poop'], king: 'none', rule: { kind: 'throws', most: 2 }, title: 'The Low Gravity Fast', words: 'We, Flush the First, decree: two throws and not a wipe more!' };
const base = (d) => STAGES[0][d.world * 10 + d.n - 1];
const standIn = (answer) => { const calls = []; const sample = async () => ({ text: '' }); sample.json = async (input, opts) => { calls.push({ input, opts }); if (answer && answer.code) throw answer; return answer; }; return { sample, calls }; };

test('the record is a handful of numbers', () => {
  const save = { stars: LEVELS.map((_, i) => (i < 13 ? 3 : i < 15 ? 1 : 0)), endless: { stage: 7 }, daily: { streak: 3 } };
  assert.deepEqual(playerRecord(save, WORLD_NAMES, LEVELS), { per: [30, 11, 0, 0, 0], beaten: 15, of: 50, endless: 7, streak: 3 });
  assert.deepEqual(playerRecord({ stars: [] }, WORLD_NAMES, LEVELS), { per: [0, 0, 0, 0, 0], beaten: 0, of: 50, endless: 0, streak: 0 });
});

test('the prompt offers only what the game has, and holds nothing a player typed', () => {
  const prompt = decreePrompt({ per: [30, 11, 0, 0, 0], beaten: 15, of: 50, endless: 7, streak: 3 }, WORLD_NAMES);
  for (const [w, name] of WORLD_NAMES.entries()) assert.ok(prompt.includes(`${w} ${name}`) && prompt.includes(`${name} ${[30, 11, 0, 0, 0][w]} of 30`));
  for (const key of Object.keys(TWISTS)) assert.ok(prompt.includes(`"${key}"`), key);
  for (const word of ['poop', 'spit', 'runs', 'puke', 'dung', 'pie', 'swat', 'blow', 'throw', 'summon', 'shield']) assert.ok(prompt.includes(`"${word}"`), word);
  // the example at its end is a decree the game takes as it stands
  const example = JSON.parse(prompt.trim().split('\n').at(-1));
  assert.ok(decreeFrom(example, WORLD_NAMES.length));
});

test('a decree is looked up in the game\'s lists, clamped, and its words made plain', () => {
  const d = decreeFrom(GOOD, 4);
  assert.deepEqual(d, { title: 'The Low Gravity Fast', words: GOOD.words, world: 1, n: 4, twist: 'moon', ammo: [0, 1, 4, 0], king: 0, rule: { kind: 'throws', most: 2 } });
  const odd = decreeFrom({ world: 99, stage: -4, twist: 'constructor', ammo: ['banana', 'poop'], king: 'toString', rule: { kind: 'score', least: 1e12 }, title: '<b>x</b>'.repeat(20), words: 'a\nb<script>' }, 4);
  assert.deepEqual(odd, { title: 'b x /b b x /b b x /b b x /b', words: 'a b script', world: 3, n: 1, twist: '', ammo: null, king: 0, rule: { kind: 'score', least: 200000 } });
  assert.equal(decreeFrom({ ...GOOD, rule: { kind: 'throws', most: 'few' } }, 4).rule.kind, 'none');
  assert.equal(decreeFrom({ ...GOOD, rule: 'win' }, 4).rule.kind, 'none');
  assert.equal(decreeFrom({ ...GOOD, title: '', words: null }, 4).title, 'A Royal Decree');
  assert.equal(decreeFrom({ ...GOOD, ammo: Array(40).fill('pie') }, 4).ammo.length, 6);
  for (const bad of [null, undefined, 'decree', 7, [], {}, { world: 1 }, { stage: 3 }, { world: 'x', stage: 'y' }]) assert.equal(decreeFrom(bad, 4), null, JSON.stringify(bad));
});

test('the stage of a decree is the game\'s own stage with the twist, the terds and the King\'s move changed', () => {
  const d = decreeFrom(GOOD, 4), stage = decreeStage(base(d), d);
  assert.equal(stage.id, 'decree'); assert.equal(stage.name, 'The Low Gravity Fast'); assert.equal(stage.twist.key, 'moon');
  assert.deepEqual(stage.ammo, [0, 1, 4, 0]); assert.equal(stage.hint, 'By royal decree: win with at most 2 throws.');
  assert.deepEqual(stage.enemies, base(d).enemies);
  assert.notEqual(stage.ammo, d.ammo, 'a copy, not the decree\'s own list');
  // a throne room: the King gets the move the decree names; anywhere else the choice is ignored
  const throne = decreeFrom({ ...GOOD, world: 0, stage: 10, king: 'shield', twist: 'none', ammo: null }, 4), room = decreeStage(base(throne), throne);
  assert.equal(room.enemies.find((e) => e.boss).boss, 5); assert.deepEqual(room.ammo, base(throne).ammo); assert.equal(room.twist, undefined);
  const plainStage = decreeFrom({ ...GOOD, king: 'shield' }, 4);
  assert.ok(decreeStage(base(plainStage), plainStage).enemies.every((e) => !e.boss));
  assert.deepEqual(terms(throne, base(throne)), ['The King shields himself']);
  assert.deepEqual(terms(d, base(d)), ['Moon Flush', 'Classic Turd, Loogie, Dung Boulder, Classic Turd']);
  // every stage a decree can name stands still under every twist it can name
  let n = 0;
  for (let w = 0; w < 4; w += 1) for (const stageN of [1, 6, 10]) for (const twist of ['', 'moon', 'glass', 'giant']) {
    const made = decreeStage(STAGES[0][w * 10 + stageN - 1], { ...d, world: w, n: stageN, twist, ammo: null, king: 2 });
    assert.equal(stability(core, made).problems.length, 0, `${made.id} w${w} ${stageN} ${twist}`); n += 1;
  }
  assert.equal(n, 48);
});

test('a rule is kept or not by the game that was played, and bent to what a winning game shows can be done', () => {
  assert.equal(ruleLine({ kind: 'throws', most: 1 }), 'By royal decree: win with a single throw.');
  assert.equal(ruleLine({ kind: 'score', least: 45000 }), 'By royal decree: win with 45,000 points or more.');
  assert.equal(ruleLine({ kind: 'none' }), '');
  const won = { won: true, ammoUsed: 3, score: 41000 };
  assert.ok(kept({ kind: 'throws', most: 3 }, won) && !kept({ kind: 'throws', most: 2 }, won));
  assert.ok(kept({ kind: 'score', least: 41000 }, won) && !kept({ kind: 'score', least: 41100 }, won));
  assert.ok(kept({ kind: 'none' }, won) && !kept({ kind: 'none' }, { ...won, won: false }) && !kept({ kind: 'none' }, null));
  const line = { shots: [{}, {}, {}], score: 30040 };
  assert.deepEqual(fair({ kind: 'throws', most: 2 }, line), { rule: { kind: 'throws', most: 3 }, softened: true });
  assert.deepEqual(fair({ kind: 'throws', most: 4 }, line), { rule: { kind: 'throws', most: 4 }, softened: false });
  assert.deepEqual(fair({ kind: 'score', least: 90000 }, line), { rule: { kind: 'score', least: 27000 }, softened: true });
  assert.deepEqual(fair({ kind: 'score', least: 30000 }, line), { rule: { kind: 'score', least: 30000 }, softened: false });
  assert.deepEqual(fair({ kind: 'none' }, line), { rule: { kind: 'none' }, softened: false });
});

test('a decree the court has made fair can really be won by its rule', () => {
  const rng = rngOf(77), pick = (list) => list[Math.floor(rng() * list.length)];
  let solved = 0;
  for (let i = 0; i < 6; i += 1) {
    const d = decreeFrom({ world: Math.floor(rng() * 4), stage: 1 + Math.floor(rng() * 9), twist: pick(['none', 'moon', 'rubber', 'boom', 'tail']), ammo: null, king: 'none',
      rule: pick([{ kind: 'throws', most: 1 }, { kind: 'score', least: 150000 }]), title: 't', words: 'w' }, 4);
    const stage = decreeStage(base(d), d), line = solveNow(core, stage);
    if (!line) continue;
    solved += 1;
    const { rule } = fair(d.rule, line), played = replay(core, stage, line.shots);
    assert.ok(kept(rule, played.result), `${base(d).id} ${d.twist}: ${JSON.stringify(rule)} against ${played.result.ammoUsed} throws, ${played.result.score}`);
  }
  assert.ok(solved >= 4, `${solved} of 6 random decrees were solved`);
});

test('asking: one fresh call that can be stopped; an answer that is no decree is refused; failures keep their code', async () => {
  const { sample, calls } = standIn(GOOD), stop = new AbortController();
  const d = await askDecree(sample, { per: [3, 0, 0, 0, 0], beaten: 1, of: 50, endless: 0, streak: 0 }, WORLD_NAMES, { signal: stop.signal });
  assert.equal(d.title, 'The Low Gravity Fast');
  assert.equal(calls.length, 1); assert.equal(calls[0].opts.cache, false); assert.equal(calls[0].opts.signal, stop.signal);
  for (const junk of [null, 'no', [], { title: 'x' }]) await assert.rejects(askDecree(standIn(junk).sample, { per: [0, 0, 0, 0, 0], beaten: 0, of: 50, endless: 0, streak: 0 }, WORLD_NAMES), (e) => e.code === 'no_decree');
  await assert.rejects(askDecree(standIn({ code: 'rate_limited' }).sample, { per: [0, 0, 0, 0, 0], beaten: 0, of: 50, endless: 0, streak: 0 }, WORLD_NAMES), (e) => e.code === 'rate_limited');
});
