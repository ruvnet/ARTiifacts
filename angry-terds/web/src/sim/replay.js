// A game is the list of its throws: the physics does the rest, the same way every time. Session keeps the list
// (its `tape`); this plays one back, on a bare session for checking a score, or through the game for watching.
import { Session, AIM_PARTS } from './session.js';

/** What a tape from outside may hold at most. */
export const TAPE_MAX = Object.freeze({ shots: 40, frame: 60 * 60 * 15, tap: 60 * 20 });
/** Frames a replay goes on after its last throw before it is given up as unfinished. */
const TAIL = 60 * 40;

const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

/** True if this is a list of throws a session could have made. Says nothing about which stage it fits. */
export function validTape(tape) {
  if (!Array.isArray(tape) || tape.length > TAPE_MAX.shots) return false;
  let last = -1;
  for (const s of tape) {
    const ok = s && whole(s.f, last + 1, TAPE_MAX.frame) && whole(s.k, 0, 5) && whole(s.a, -31416, 31416)
      && whole(s.p, 0, AIM_PARTS) && whole(s.t, -1, TAPE_MAX.tap);
    if (!ok) return false;
    last = s.f;
  }
  return true;
}

/** Makes the throws and taps of a tape when their frames come. Call act() before every step. */
export class TapePlayer {
  #next = 0;
  #tapAt = -1;
  /** The tape asked for a throw the game could not make: it is not a recording of this stage. */
  failed = false;

  constructor(tape) { this.tape = tape; }

  /** Nothing left to do. */
  get done() { return this.failed || (this.#next >= this.tape.length && this.#tapAt < 0); }

  /**
   * The frame after which a game that has not ended by itself is given up as unfinished. A game can still be won
   * long after its last throw (a slow collapse, a puddle of acid), so the end of the tape is not the end of the game.
   */
  get end() { return (this.tape.at(-1)?.f ?? 0) + TAIL; }

  /** True once there is nothing more to wait for: the tape did not fit, or the game it holds was never finished. */
  over(session) { return !session.result && (this.failed || session.frame >= this.end); }

  /** Frames until the next throw, for hurrying through the aiming. Infinity after the last. */
  wait(session) {
    const shot = this.tape[this.#next];
    return shot && this.#tapAt < 0 ? shot.f - session.frame : this.#tapAt >= 0 ? 0 : Infinity;
  }

  /** `fire(angle, power)`, `tap()` and `select(kind)` act on the session, directly or through the game. */
  act(session, { fire, tap, select }) {
    const shot = this.tape[this.#next];
    if (!this.failed && shot && session.frame >= shot.f) {
      const ready = session.frame === shot.f && session.phase === 'aim' && (session.currentKind === shot.k || select(shot.k));
      if (!ready || !fire(shot.a / AIM_PARTS, shot.p / AIM_PARTS)) { this.failed = true; return; }
      this.#tapAt = shot.t < 0 ? -1 : session.frame + shot.t;
      this.#next += 1;
    }
    if (this.#tapAt >= 0 && session.frame >= this.#tapAt) { this.#tapAt = -1; tap(); }
  }
}

/**
 * Plays a tape on a stage from the start, as fast as the machine goes. Returns { session, ok }: ok is false if the
 * tape does not fit the stage. session.result is null if the game was not finished.
 */
export function runTape(core, stage, tape) {
  const session = new Session(core, stage), player = new TapePlayer(tape);
  const hands = { fire: (a, p) => session.fire(a, p), tap: () => session.tap(), select: (k) => session.select(k) };
  while (!session.result && !player.over(session)) {
    player.act(session, hands);
    session.step();
  }
  return { session, ok: !player.failed };
}
