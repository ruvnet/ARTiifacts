// The Coach: looks at the stage as it stands, tries aimed throws on the real physics, and suggests the best one.
// Every trial is undone before the next (sim/solver.js tryThrow), so thinking leaves no trace in the game.
// A second opinion can be asked of Claude (the page's `sample`, on the player's own account): Claude gets the stage
// in words and the throws the physics has already judged, and may try throws of its own where the page can lend it
// that tool. Whatever it answers is a throw to be tried, never a throw to be believed: the physics has the last word.
import { CLASS, ENEMY_INFO, MAT, STRIDE_BODY, TERD_INFO } from './sim/constants.js';
import { candidates, targets, tryThrow, worth } from './sim/solver.js';
import { plain } from './ask.js';

const DEG = 180 / Math.PI;
const ABILITY = { boost: 'a boost forward', split3: 'splits in three', spray: 'sprays droplets ahead', acid: 'leaves a puddle of acid where it lands', slam: 'slams straight down', bomb: 'explodes' };
const KING = ['', 'He swats away what comes down on him from above.', 'He blows a headwind in bursts.', 'He bats terds away with plungers; heavy or boosted ones get through.',
  'Hurt him and he calls guards.', 'His shield goes up and down; nothing hurts him while it is up.'];
/** How a memory of earlier throws ranks a candidate: higher is tried sooner. Without a memory every throw is equal. */
const noMemory = () => 0;

/**
 * One think. A generator: every next() tries one throw and yields { tried, of, best }; it returns the best, or null
 * when there was nothing to try. `prior(candidate)` may put likelier throws first; a win ends the think early.
 */
export function* think(session, { rng, limit = 14, prior = noMemory } = {}) {
  if (session.phase !== 'aim' || session.result || session.currentKind < 0) return null;
  const pool = candidates(session, rng, 40).map((c, i) => ({ c, i, rank: prior(c) }));
  pool.sort((a, b) => b.rank - a.rank || a.i - b.i);
  const list = pool.slice(0, limit).map((p) => p.c), all = [];
  let best = null;
  for (const [i, shot] of list.entries()) {
    const out = tryThrow(session, shot), value = worth(out);
    if (out) all.push({ ...shot, out, value });
    if (out && (!best || value > best.value)) best = all.at(-1);
    yield { tried: i + 1, of: list.length, best };
    if (out && out.won) break;
  }
  if (best) best.all = all.sort((a, b) => b.value - a.value);
  return best;
}

/** The whole think in one go, for tools and tests. */
export function thinkNow(session, options) {
  const run = think(session, options);
  for (;;) { const step = run.next(); if (step.done) return step.value; }
}

/** What a throw did when the physics tried it, in a few words. */
export function outcome(out) {
  if (!out) return 'it cannot be thrown';
  if (out.won) return 'that wins';
  if (out.kills > 1) return `${out.kills} toilets down`;
  if (out.kills === 1) return 'one toilet down';
  return out.gain > 0 ? `no toilet down, ${out.gain.toLocaleString('en-US')} points of damage` : 'nothing';
}

/** The Coach's own words for a throw: where, how, when to tap, and what the physics says it does. */
export function lineFor(shot, kind) {
  const ability = TERD_INFO[kind]?.ability, deg = shot.angle * DEG;
  const how = deg > 52 ? 'Lob it' : deg < 20 ? 'Flat and hard' : 'A middling arc';
  const where = shot.at === 'powder' ? ' at the powder' : shot.at === 'weight' ? ' at the chain' : '';
  const tap = shot.tapFrame == null || shot.tapFrame < 0 ? (ability ? ' No tap.' : '') : shot.tapFrame <= 8 ? ' Tap at once.' : ability === 'bomb' || ability === 'slam' || ability === 'spray' ? ' Tap just before it lands.' : ' Tap half-way.';
  const then = shot.out.won ? ' That should do it.' : shot.out.kills > 0 ? ` ${outcome(shot.out)[0].toUpperCase()}${outcome(shot.out).slice(1)}.` : ' It softens them up.';
  return `${how}${where}.${tap}${then}`;
}

// ---------------------------------------------------------------- the stage in words, for a second opinion
const at = (x, y) => `(${x.toFixed(1)}, ${y.toFixed(1)})`;
const terdName = (kind) => `${TERD_INFO[kind].name} (tap in flight: ${ABILITY[TERD_INFO[kind].ability] || 'nothing'})`;
const throwLine = (s) => `${Math.round(s.angle * DEG)} degrees at ${Math.round(s.power * 100)}% power, ${s.tapFrame == null || s.tapFrame < 0 ? 'no tap' : `tap after ${(s.tapFrame / 60).toFixed(2)} s`}`;

/** What is on the stage right now, in plain lines. Only numbers and names of the game's own: nothing a player typed. */
export function describe(session) {
  const { level, core } = session, bodies = core.bodies, lines = [];
  const rest = session.ammo.slice(session.ammoIndex + 1).map((k) => TERD_INFO[k].name);
  lines.push(`IN HAND: ${terdName(session.currentKind)}. AFTER THAT: ${rest.length ? rest.join(', ') : 'nothing, this is the last throw'}.`);
  const toilets = [], blocks = { wood: 0, glass: 0, stone: 0 };
  for (let i = 0; i < bodies.length; i += STRIDE_BODY) {
    const cls = bodies[i + 1], kind = bodies[i + 2];
    if (cls === CLASS.enemy) toilets.push(`${ENEMY_INFO[kind]?.name || 'Toilet'} at ${at(bodies[i + 4], bodies[i + 5])}, health ${Math.round(bodies[i + 9] * 100)}%`);
    else if (cls === CLASS.block && kind <= MAT.stone) blocks[['wood', 'glass', 'stone'][kind]] += 1;
  }
  lines.push(`TOILETS LEFT (all must go): ${toilets.join('; ')}.`);
  const extra = targets(session).filter((t) => t.what !== 'toilet').map((t) => `${t.what === 'powder' ? 'powder crate (explodes)' : 'weight on a chain (falls when the chain is hit)'} at ${at(t.x, t.y)}`);
  if (extra.length) lines.push(`ALSO: ${extra.join('; ')}.`);
  lines.push(`BLOCKS IN THE WAY: ${blocks.wood} wood, ${blocks.glass} glass, ${blocks.stone} stone.`);
  const boss = level.enemies.find((e) => e.boss);
  if (boss && KING[boss.boss]) lines.push(`THE KING'S MOVE: ${KING[boss.boss]}`);
  if (level.twist && level.twist.name) lines.push(`TODAY'S TWIST: ${level.twist.name}. ${level.twist.tip || ''}`);
  return lines.join('\n');
}

/** The prompt for a second opinion: the stage, and the throws the physics has already judged from here. */
export function coachPrompt(session, tried, canTry) {
  const list = tried.slice(0, 6).map((s, i) => `${i + 1}. ${throwLine(s)}: ${outcome(s.out)}`).join('\n');
  return `You are the Coach in Angry Terds, a slingshot physics game with toilet humour: animals fling poop at toilets. The player asks what to throw next. Reply with only one JSON object and no other text.

THE STAGE. The thrower stands at x = -4, y = 1.6 and throws to the right. Metres; y is up; the ground is y = 0. A throw has an angle in degrees above the horizon (-10 to 85), a power in percent (10 to 100) and, if wanted, a tap some time after the throw that sets off the terd's trick.
${describe(session)}

THROWS THE GAME HAS ALREADY TRIED ON ITS OWN PHYSICS FROM EXACTLY HERE, best first:
${list || '(none worked)'}
${canTry ? '\nYou may call try_throw up to 5 times to test throws of your own on the same physics before you answer. Each call is one throw from exactly this position; nothing carries over.\n' : ''}
Think about the throws that are left after this one, not only this one. Then answer:
{"pick": the number of a listed throw${canTry ? ', or null if you prefer your own' : ''}, ${canTry ? '"throw": {"angle": degrees, "power": percent, "tap": seconds after the throw or null} or null, ' : ''}"say": "one line to the player, at most 90 characters, in the voice of a gruff but kind sports coach"}`;
}

const num = (v, lo, hi) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : null);
/** A throw from Claude's words, clamped to what the sling can do; null if it is not one. */
export function shotFrom(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const angle = num(raw.angle, -10, 85), power = num(raw.power, 10, 100), tap = raw.tap == null ? null : num(raw.tap, 0, 8);
  if (angle == null || power == null) return null;
  return { angle: Math.round((angle / DEG) * 1e4) / 1e4, power: Math.round(power * 100) / 1e4, tapFrame: tap == null ? -1 : Math.round(tap * 60), at: 'toilet' };
}
/** The first JSON object in a text, or null. For answers that come as text. */
export function jsonIn(text) {
  const s = String(text ?? ''), from = s.indexOf('{'), to = s.lastIndexOf('}');
  if (from < 0 || to <= from) return null;
  try { const v = JSON.parse(s.slice(from, to + 1)); return v && typeof v === 'object' ? v : null; } catch (e) { return null; }
}

/**
 * Asks Claude which throw to make. `tried` is what think() found (best first). Resolves { shot, say, own }: a throw
 * that the physics has tried from here (shot.out says what it does), one line of plain text, and whether the throw was
 * Claude's own idea. Rejects { code } from the platform, or { code: 'no_advice' }. The session must stand still
 * while this runs: the caller freezes the game.
 */
export async function askCoach(sample, session, tried, { signal } = {}) {
  let canTry = false;
  try { canTry = typeof sample.limits === 'function' && !!(await sample.limits()).tools; } catch (e) { canTry = false; }
  let calls = 0;
  const tools = [{
    name: 'try_throw',
    description: 'Tries one throw on the game\'s physics from the current position and reports what it does. Nothing carries over between calls.',
    inputSchema: { type: 'object', properties: { angle: { type: 'number', description: 'degrees above the horizon, -10 to 85' }, power: { type: 'number', description: 'percent, 10 to 100' }, tap: { type: ['number', 'null'], description: 'seconds after the throw to tap, or null' } }, required: ['angle', 'power'] },
    execute: (input) => {
      calls += 1;
      if (signal && signal.aborted) return { error: 'stopped' };
      if (calls > 5) return { error: 'no more tries: answer now' };
      const shot = shotFrom(input);
      if (!shot) return { error: 'angle and power must be numbers' };
      const out = tryThrow(session, shot);
      return out ? { result: outcome(out), toilets_down: out.kills, toilets_left: out.left, points: out.gain, wins: out.won } : { error: 'that cannot be thrown now' };
    },
  }];
  const prompt = coachPrompt(session, tried, canTry);
  const raw = canTry ? jsonIn((await sample(prompt, { tools, signal })).text) : await sample.json(prompt, { cache: false, signal });
  if (!raw || typeof raw !== 'object') throw { code: 'no_advice', message: 'no usable advice in the answer' };
  const say = plain(raw.say, 90), listed = Number.isInteger(raw.pick) && raw.pick >= 1 && raw.pick <= Math.min(6, tried.length) ? tried[raw.pick - 1] : null;
  let own = canTry ? shotFrom(raw.throw) : null;
  if (own) { const out = tryThrow(session, own); own = out ? { ...own, out, value: worth(out) } : null; }
  // Claude's own throw stands only if the physics does not think clearly less of it than of what was listed
  const fallback = listed || tried[0] || null;
  const shot = own && (!fallback || own.value >= fallback.value * 0.8) ? own : fallback;
  if (!shot) throw { code: 'no_advice', message: 'nothing to suggest' };
  return { shot, say, own: shot === own };
}
