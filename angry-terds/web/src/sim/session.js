// Renderer-free game rules: ammo, phases, win, lose and stars.
import { CLASS, EVT, GRAVITY, STRIDE_BODY, STRIDE_EVENT, launchVelocity } from './constants.js';

const AFTER_SPENT_FRAMES = 60;
const WIN_AFTER_KILL_FRAMES = 120;
const LOSE_TIMEOUT_FRAMES = 480;
const UNUSED_AMMO_BONUS = 10000;
const PICKUP_REACH = 0.45;
export const STAR_POINTS = 5000;
/** Angle and power of a throw are kept to this many parts of one, so that a recorded game replays exactly. */
export const AIM_PARTS = 1e4;

/** Stable 32-bit seed from a level id. */
function seedOf(text = '') {
  let hash = 2166136261;
  for (const char of text) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return hash >>> 0;
}

function loadLevel(core, level) {
  const twist = level.twist ?? {};
  core.reset({ ...level.bounds, gravityY: GRAVITY * (twist.gravity ?? 1) });
  core.setRules(twist);
  core.setSeed(seedOf(level.id));
  if (level.edge != null) core.setEdge(level.edge);
  for (const s of level.statics ?? []) core.addStatic(s.x, s.y, s.w, s.h, s.a ?? 0);
  for (const b of level.bumpers ?? []) core.addBumper(b.k, b.x, b.y, b.w, b.h, b.a ?? 0);
  for (const m of level.movers ?? []) core.addMover(m);
  for (const r of level.rotors ?? []) core.addRotor(r);
  for (const j of level.jets ?? []) core.addJet(j);
  for (const p of level.portals ?? []) core.addPortal(p);
  const tie = (id, t) => { if (t) core.addTie(id, t.x, t.y, t.snap); };
  for (const b of level.blocks) tie(core.addBlock(b.m, b.s, b.x, b.y, b.w, b.h, b.a ?? 0), b.tie);
  for (const e of level.enemies) {
    const id = core.addEnemy(e.k, e.x, e.y);
    tie(id, e.tie);
    if (e.boss) core.setBoss(id, e.boss);
  }
}

/** Id of the first block of a level: ids count up in load order. */
export const firstPieceId = (level) => 1 + ['statics', 'bumpers', 'movers', 'rotors'].reduce((n, k) => n + (level[k]?.length ?? 0), 0);

export class Session {
  phase = 'aim';
  ammoIndex = 0;
  result = null;
  /** Points from pickups. */
  extra = 0;
  /** Every throw of this game, for replays: f = the frame it was made at, k = the terd, a and p = angle and power in
   *  AIM_PARTS, t = frames from the throw to the tap (-1 = none). See replay.js. */
  tape = [];
  #lastKillFrame = 0;
  /** Frame at which the current shot stopped being live, or null. */
  #idleSince = null;

  constructor(core, level) {
    this.core = core;
    this.level = level;
    this.ammo = [...level.ammo];
    /** Things to catch in flight: { k: 'terd', kind } is one more throw, { k: 'star' } is points. */
    this.pickups = (level.pickups ?? []).map((p) => ({ ...p, taken: false }));
    loadLevel(core, level);
  }

  get ammoLeft() { return this.ammo.length - this.ammoIndex; }
  get currentKind() { return this.ammo[this.ammoIndex] ?? -1; }
  get score() { return this.core.score + this.extra + (this.result?.bonus ?? 0); }
  get enemiesAlive() { return this.core.enemiesAlive; }
  get frame() { return this.core.frame; }

  /** Returns the projectile id, or 0 when firing is not allowed. */
  fire(angleRad, power01) {
    if (this.phase !== 'aim' || this.ammoLeft <= 0) return 0;
    const kind = this.currentKind;
    const a = Math.round(angleRad * AIM_PARTS), p = Math.round(Math.min(1, Math.max(0, power01 || 0)) * AIM_PARTS);
    const { vx, vy } = launchVelocity(kind, a / AIM_PARTS, p / AIM_PARTS);
    const { x, y } = this.level.launcher;
    const id = this.core.launch(kind, x, y, vx, vy);
    if (!id) return 0;
    this.tape.push({ f: this.frame, k: kind, a, p, t: -1 });
    this.ammoIndex += 1;
    this.phase = 'flight';
    this.#idleSince = null;
    return id;
  }

  tap() {
    if (this.phase !== 'flight' || !this.core.ability()) return false;
    const last = this.tape.at(-1);
    if (last && last.t < 0) last.t = this.frame - last.f;
    return true;
  }

  /**
   * Remembers this moment of the game, to try a throw out and come back: back(mark) undoes everything since.
   * The core keeps one copy of its world, so only the newest mark can be gone back to.
   */
  mark() {
    this.core.snapshot();
    return {
      phase: this.phase, ammoIndex: this.ammoIndex, ammo: [...this.ammo], result: this.result, extra: this.extra,
      taken: this.pickups.map((p) => p.taken), kill: this.#lastKillFrame, idle: this.#idleSince, shots: this.tape.length, tap: this.tape.at(-1)?.t,
    };
  }

  back(mark) {
    this.core.restore();
    this.phase = mark.phase; this.ammoIndex = mark.ammoIndex; this.ammo = [...mark.ammo]; this.result = mark.result; this.extra = mark.extra;
    this.pickups.forEach((p, i) => { p.taken = mark.taken[i]; });
    this.#lastKillFrame = mark.kill; this.#idleSince = mark.idle;
    this.tape.length = mark.shots;
    if (mark.shots) this.tape[mark.shots - 1].t = mark.tap;
  }

  /** Distinct terd kinds still to throw, in firing order, with how many of each. */
  remaining() {
    const out = [];
    for (let i = this.ammoIndex; i < this.ammo.length; i += 1) {
      const kind = this.ammo[i];
      const entry = out.find((e) => e.kind === kind);
      if (entry) entry.count += 1; else out.push({ kind, count: 1 });
    }
    return out;
  }

  /** Brings the first remaining terd of this kind to the front. Only while aiming. */
  select(kind) {
    if (this.phase !== 'aim') return false;
    const from = this.ammo.indexOf(kind, this.ammoIndex);
    if (from < 0) return false;
    if (from !== this.ammoIndex) {
      const [picked] = this.ammo.splice(from, 1);
      this.ammo.splice(this.ammoIndex, 0, picked);
    }
    return true;
  }

  step() {
    this.core.step();
    const count = this.core.eventCount;
    this.#noteKills(count);
    if (this.phase === 'flight' && this.pickups.length) this.#collect();
    if (!this.result) this.#advance();
    return count;
  }

  #noteKills(count) {
    const events = this.core.events;
    for (let i = 0; i < count; i += 1) {
      if (events[i * STRIDE_EVENT] === EVT.KILL) this.#lastKillFrame = this.core.frame;
    }
  }

  /** Anything thrown that passes close enough takes a pickup with it. */
  #collect() {
    const bodies = this.core.bodies;
    for (let i = 0; i < bodies.length; i += STRIDE_BODY) {
      if (bodies[i + 1] !== CLASS.projectile) continue;
      for (const p of this.pickups) {
        if (p.taken || Math.hypot(bodies[i + 4] - p.x, bodies[i + 5] - p.y) > PICKUP_REACH + bodies[i + 7]) continue;
        p.taken = true;
        if (p.k === 'terd') this.ammo.push(p.kind); else this.extra += STAR_POINTS;
      }
    }
  }

  #advance() {
    const quiet = this.frame - this.#lastKillFrame >= WIN_AFTER_KILL_FRAMES;
    if (this.enemiesAlive === 0 && (this.core.settled || quiet)) {
      this.#end(true);
    } else if (this.phase === 'flight') {
      this.#advanceFlight();
    }
  }

  #advanceFlight() {
    if (this.core.activeProjectile !== 0) {
      this.#idleSince = null;
      return;
    }
    this.#idleSince ??= this.frame;
    const idle = this.frame - this.#idleSince;
    if (this.ammoLeft > 0) {
      if (idle >= AFTER_SPENT_FRAMES || !this.#hasProjectiles()) this.phase = 'aim';
    } else if (this.enemiesAlive > 0 && (this.core.settled || idle >= LOSE_TIMEOUT_FRAMES)) {
      this.#end(false);
    }
  }

  #hasProjectiles() {
    const bodies = this.core.bodies;
    for (let i = 0; i < bodies.length; i += STRIDE_BODY) {
      if (bodies[i + 1] === CLASS.projectile) return true;
    }
    return false;
  }

  #end(won) {
    const bonus = won ? UNUSED_AMMO_BONUS * this.ammoLeft : 0;
    const score = this.core.score + this.extra + bonus;
    const [two, three] = this.level.stars;
    const stars = won ? 1 + Number(score >= two) + Number(score >= three) : 0;
    this.phase = won ? 'won' : 'lost';
    this.result = { won, score, stars, ammoUsed: this.ammoIndex, bonus };
  }
}
