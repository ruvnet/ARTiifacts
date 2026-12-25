// Shared ids and numbers. Physics values mirror crates/terd-core/src/tuning.rs.
const ids = (...names) => Object.freeze(Object.fromEntries(names.map((name, i) => [name, i])));

export const TERD = ids('turd', 'spit', 'squirt', 'hurl', 'boulder', 'cowpie', 'glob', 'droplet');
export const ENEMY = ids('potty', 'tp', 'spray', 'toilet', 'cabin', 'bucket');
/** A plunger is what a King throws; levels are not built from it. */
export const MAT = ids('wood', 'glass', 'stone', 'tnt', 'plunger');
export const SHAPE = ids('box', 'ball', 'triangle');
/** Kinds of CLASS.static bodies. */
export const STATIC = ids('ledge', 'bumper', 'pad', 'platform', 'basket', 'rotor');
export const CLASS = ids('static', 'block', 'enemy', 'projectile');
export const EVT = Object.freeze({
  IMPACT: 1, DAMAGE: 2, BREAK: 3, KILL: 4, EXPLOSION: 5, SPLAT: 6, ABILITY: 7, ZONE: 8, SPENT: 9, SPLASH: 10, SNAP: 11, WARP: 12, BOSS: 13,
});
/** `power`: a King's breath blows or his shield is up. `soon`: that is about to change, or he is winding up. */
export const BODY_FLAG = Object.freeze({ sleeping: 1, abilityUsed: 2, spent: 4, active: 8, power: 16, soon: 32 });
/** What a King does when he fights back: one move per world. */
export const BOSS = ids('none', 'swat', 'blow', 'throw', 'summon', 'shield');
/** The second number of a BOSS event. Breath: rest, warn, act. Throw: warn (he winds up), act (he lets go).
 *  Swat and guards: act. Shield: bit 0 = up, bit 1 = about to change; `stopped` = it took a hit. */
export const BOSS_DID = Object.freeze({ rest: 0, warn: 1, act: 2, stopped: 4 });
/** EXPLOSION source code of an enemy is this plus its kind; terds use their own kind. */
export const SOURCE_ENEMY_BASE = 10;
export const SOURCE_TNT = 20;
/** Things that fall past a level's edge vanish into the liquid at this height. */
export const SINK_Y = -2.3;

const terd = (name, radius, maxSpeed, ability) => Object.freeze({ name, radius, maxSpeed, ability });
export const TERD_INFO = Object.freeze([
  // max speeds tuned by the lead for the compact, phone-first level layout (launcher at x = -4.5, targets within 11 m)
  terd('Classic Turd', 0.30, 13, 'boost'),
  terd('Loogie', 0.22, 15, 'split3'),
  terd('The Squirts', 0.28, 13, 'spray'),
  terd('Hurl', 0.28, 12.5, 'acid'),
  terd('Dung Boulder', 0.46, 11.5, 'slam'),
  terd('Cow Pie', 0.36, 12, 'bomb'),
  terd('Spit Glob', 0.16, 0, null),
  terd('Droplet', 0.10, 0, null),
]);

export const ENEMY_INFO = Object.freeze([
  Object.freeze({ name: 'Potty', w: 0.80, h: 0.90 }),
  Object.freeze({ name: 'Rollo', radius: 0.42, w: 0.84, h: 0.84 }),
  Object.freeze({ name: 'Spritz', w: 0.50, h: 0.95 }),
  Object.freeze({ name: 'Sir Flush', w: 1.30, h: 1.50 }),
  Object.freeze({ name: 'Cable Car', w: 2.60, h: 1.90 }),
  Object.freeze({ name: 'Buckethead', w: 0.80, h: 1.05 }),
]);

export const STRIDE_BODY = 16;
export const STRIDE_EVENT = 8;
export const DT = 1 / 60;
export const GRAVITY = -9.81;
export const MAX_PULL = 2.2;
export const MIN_SPEED = 4;

/** Velocity for a launchable terd (kinds 0..5); power is clamped to 0..1. */
export function launchVelocity(kind, angleRad, power01) {
  const power = Math.min(1, Math.max(0, power01 || 0));
  const speed = MIN_SPEED + (TERD_INFO[kind].maxSpeed - MIN_SPEED) * power;
  return { vx: Math.cos(angleRad) * speed, vy: Math.sin(angleRad) * speed };
}
