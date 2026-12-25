// The Royal Decree: Claude, as the Toilet King, sets the rules of one challenge for this player: which stage, which
// twist, what there is to throw, his own move, and a condition for winning. He chooses from lists; the game builds the
// stage from its own data, tries it on the physics, and bends any rule that cannot be kept until it can. Nothing in
// his answer is trusted: choices are looked up, numbers are clamped, and his words are shown as plain text.
import { TERD_INFO } from './sim/constants.js';
import { TWISTS, applyTwist } from './levels/variants.js';
import { plain } from './ask.js';

const TERDS = { poop: 0, spit: 1, runs: 2, puke: 3, dung: 4, pie: 5 };
const MOVES = ['none', 'swat', 'blow', 'throw', 'summon', 'shield'];
const known = (table, word) => { const key = String(word ?? '').toLowerCase(); return Object.hasOwn(table, key) ? table[key] : undefined; };
const whole = (v, lo, hi, or) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : or);

/** The player's record in a few numbers. Only numbers and names of the game's own. */
export function playerRecord(save, worlds, levels) {
  const per = worlds.map(() => 0);
  levels.forEach((l, i) => { per[l.world] += save.stars[i] || 0; });
  const beaten = levels.filter((_, i) => (save.stars[i] || 0) > 0).length;
  return { per, beaten, of: levels.length, endless: save.endless?.stage || 0, streak: save.daily?.streak || 0 };
}

/** What Claude is told and asked. No text of the player's is in it. */
export function decreePrompt(record, worlds) {
  const stars = worlds.map((name, w) => `${name} ${record.per[w]} of 30`).join(', ');
  return `You are the Toilet King in Angry Terds, a slingshot physics game with toilet humour in which animals fling poop at toilets. You are vain, pompous and easily offended. Write today's Royal Decree: one challenge for this player. Reply with only one JSON object and no other text.

THE PLAYER'S RECORD. Stars: ${stars}. Stages beaten: ${record.beaten} of ${record.of}. Best Endless run: stage ${record.endless}. Daily streak: ${record.streak}.
A weak record deserves a gentle decree, a strong one a cruel decree.

YOU CHOOSE, from these lists only:
"world": ${worlds.map((name, w) => `${w} ${name}`).join(', ')}.
"stage": 1 to 10. Stage 10 of every world is your own throne room.
"twist": "none", "moon" (low gravity), "heavy" (strong gravity), "head" (headwind), "tail" (tailwind), "rubber" (terds bounce), "boom" (every terd explodes), "giant" (bigger terds), "glass" (everything is glass), "dark" (lights out).
"ammo": 3 to 6 of "poop" (tap: boost), "spit" (splits in three), "runs" (sprays), "puke" (acid), "dung" (heavy, slams down), "pie" (explodes), in the order they are thrown.
"king": your move if the stage is a throne room: "none", "swat", "blow", "throw" (plungers), "summon" (guards) or "shield".
"rule": {"kind": "throws", "most": 1 to 6} to demand a win in at most that many throws, or {"kind": "score", "least": points} to demand a score (a good game is 20000 to 80000), or {"kind": "none"}.
"title": the name of the decree, at most 28 characters.
"words": the decree itself as you would proclaim it, at most 150 characters, pompous and silly, no line breaks.

The game will try your decree on its physics. If it cannot be done, your court will quietly soften it.
{"world": 0, "stage": 4, "twist": "moon", "ammo": ["poop", "spit", "poop"], "king": "none", "rule": {"kind": "throws", "most": 2}, "title": "...", "words": "..."}`;
}

/**
 * A decree from Claude's answer: { title, words, world, n, twist, ammo, king, rule }, every choice looked up in the
 * game's own lists. Null if the answer is no decree at all. What is missing or odd falls back to something mild.
 */
export function decreeFrom(raw, worlds) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const world = whole(raw.world, 0, worlds - 1, null), n = whole(raw.stage, 1, 10, null);
  if (world == null || n == null) return null;
  const twistKey = String(raw.twist ?? '').toLowerCase(), twist = Object.hasOwn(TWISTS, twistKey) ? twistKey : '';
  const ammo = (Array.isArray(raw.ammo) ? raw.ammo : []).map((k) => known(TERDS, k)).filter((k) => k != null).slice(0, 6);
  const king = Math.max(0, MOVES.indexOf(String(raw.king ?? 'none').toLowerCase()));
  const r = raw.rule && typeof raw.rule === 'object' ? raw.rule : {};
  const rule = r.kind === 'throws' && whole(r.most, 1, 6, null) != null ? { kind: 'throws', most: whole(r.most, 1, 6, 3) }
    : r.kind === 'score' && whole(r.least, 1000, 200000, null) != null ? { kind: 'score', least: Math.round(whole(r.least, 1000, 200000, 20000) / 100) * 100 } : { kind: 'none' };
  return { title: plain(raw.title, 28) || 'A Royal Decree', words: plain(raw.words, 150), world, n, twist, ammo: ammo.length >= 3 ? ammo : null, king, rule };
}

/** The stage a decree asks for, built from the game's own stage `base` (the original of that world and number). */
export function decreeStage(base, decree) {
  let stage = { ...base, id: 'decree', name: decree.title, mode: 0 };
  if (decree.twist) stage = applyTwist(stage, decree.twist);
  if (decree.ammo) stage.ammo = [...decree.ammo];
  if (decree.king && base.enemies.some((e) => e.boss)) stage.enemies = stage.enemies.map((e) => (e.boss ? { ...e, boss: decree.king } : e));
  stage.hint = ruleLine(decree.rule) || stage.hint;
  return stage;
}

/** The rule in the game's own words; empty for no rule. */
export function ruleLine(rule) {
  if (rule.kind === 'throws') return `By royal decree: win with ${rule.most === 1 ? 'a single throw' : `at most ${rule.most} throws`}.`;
  if (rule.kind === 'score') return `By royal decree: win with ${rule.least.toLocaleString('en-US')} points or more.`;
  return '';
}
/** Whether a finished game kept the rule. */
export const kept = (rule, result) => !!result && result.won && (rule.kind === 'throws' ? result.ammoUsed <= rule.most : rule.kind === 'score' ? result.score >= rule.least : true);

/**
 * Bends a rule to what a winning game shows can be done: `line` is { shots, score } from the solver. Returns
 * { rule, softened }: the rule to play by, and whether it had to give.
 */
export function fair(rule, line) {
  if (rule.kind === 'throws' && line.shots.length > rule.most) return { rule: { kind: 'throws', most: Math.min(7, line.shots.length) }, softened: true };
  if (rule.kind === 'score' && line.score < rule.least) return { rule: { kind: 'score', least: Math.max(1000, Math.floor((line.score * 0.9) / 100) * 100) }, softened: true };
  return { rule, softened: false };
}

/** What the decree changes, in a few words each, for the sheet: the twist, the terds, the King's move. */
export function terms(decree, base) {
  const out = [];
  if (decree.twist) out.push(TWISTS[decree.twist].name);
  if (decree.ammo) out.push(decree.ammo.map((k) => TERD_INFO[k].name).join(', '));
  if (decree.king && base.enemies.some((e) => e.boss)) out.push(`The King ${['', 'swats', 'blows', 'throws plungers', 'calls guards', 'shields himself'][decree.king]}`);
  return out;
}

/**
 * Asks Claude for a decree. Resolves what decreeFrom() makes of the answer. Rejects { code } from the platform, or
 * { code: 'no_decree' } when the answer was none.
 */
export async function askDecree(sample, record, worlds, { signal } = {}) {
  const raw = await sample.json(decreePrompt(record, worlds), { cache: false, signal });
  const decree = decreeFrom(raw, worlds.length);
  if (!decree) throw { code: 'no_decree', message: 'no usable decree in the answer' };
  return decree;
}
