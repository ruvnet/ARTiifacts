// Thin wrapper over the terd-core C ABI. No imports are given to the module.
import { GRAVITY, STRIDE_BODY, STRIDE_EVENT } from './constants.js';

/** A cached Float32Array over wasm memory, rebuilt when memory grows or data moves. */
function floatView(memory) {
  let view = new Float32Array(0);
  return (ptr, length) => {
    if (view.buffer !== memory.buffer || view.byteOffset !== ptr || view.length !== length) {
      view = new Float32Array(memory.buffer, ptr, length);
    }
    return view;
  };
}

/**
 * @param {ArrayBuffer|Uint8Array|Response} source  a Response is compiled while it is still downloading, where the
 * browser can do that and the server names the type; otherwise its bytes are used.
 */
export async function loadCore(source) {
  if (typeof Response === 'function' && source instanceof Response) {
    if (WebAssembly.instantiateStreaming) {
      const spare = source.clone();
      try { const made = await WebAssembly.instantiateStreaming(source, {}); return new Core(made.instance.exports, made.module); } catch (e) { source = spare; }
    }
    source = await source.arrayBuffer();
  }
  const { instance, module } = await WebAssembly.instantiate(source, {});
  return new Core(instance.exports, module);
}

export class Core {
  #x;
  #bodyView;
  #eventView;
  #predictView;

  #module;

  constructor(exports, module = null) {
    this.#x = exports; this.#module = module;
    this.#bodyView = floatView(exports.memory);
    this.#eventView = floatView(exports.memory);
    this.#predictView = floatView(exports.memory);
  }

  get version() { return this.#x.tc_version(); }

  /**
   * A second world of the same physics, with nothing in common with this one but the code. Throws can be tried out
   * on it for seconds on end while this one stays on screen untouched.
   */
  async twin() { return new Core((await WebAssembly.instantiate(this.#module, {})).exports, this.#module); }

  reset({ gravityY = GRAVITY, minX, maxX, maxY }) { this.#x.tc_reset(gravityY, minX, maxX, maxY); }
  setSeed(n) { this.#x.tc_set_seed(n >>> 0); }

  /** What a Twist changes: wind in m/s^2, bounce and size of terds (1 = normal), boom = every terd explodes. */
  setRules({ wind = 0, bounce = 1, boom = false, size = 1 } = {}) { this.#x.tc_set_rules(wind, bounce, boom ? 1 : 0, size); }

  addStatic(x, y, w, h, a = 0) { return this.#x.tc_add_static(x, y, w, h, a); }
  addBlock(mat, shape, x, y, w, h, a = 0) { return this.#x.tc_add_block(mat, shape, x, y, w, h, a); }
  addEnemy(kind, x, y) { return this.#x.tc_add_enemy(kind, x, y); }

  /** Makes enemy `id` a boss with a move of its own (BOSS in constants.js). */
  setBoss(id, move) { return this.#x.tc_set_boss(id, move) === 1; }
  /** Keeps a copy of the whole world; restore() puts it back, as often as wanted. For trying throws out. */
  snapshot() { this.#x.tc_snapshot(); }
  restore() { return this.#x.tc_restore() === 1; }

  /** Ends the ground at x: whatever goes past it falls into the liquid. */
  setEdge(x) { this.#x.tc_set_edge(x); }
  addBumper(kind, x, y, w, h, a = 0) { return this.#x.tc_add_bumper(kind, x, y, w, h, a); }
  /** A platform or basket on an ellipse of rx by ry around cx, cy; rate in radians per second. */
  addMover({ k, w, h, cx, cy, rx = 0, ry = 0, rate, phase = 0 }) {
    return this.#x.tc_add_mover(k, w, h, cx, cy, rx, ry, rate, phase);
  }
  /** A bar that spins about its middle. */
  addRotor({ w, h, x, y, rate, phase = 0 }) { return this.#x.tc_add_rotor(w, h, x, y, rate, phase); }
  /** A box of moving water, steam or air around x, y; on for `duty` of every `period` seconds, 0 = always on. */
  addJet({ x, y, w, h, ax = 0, ay = 0, period = 0, duty = 1 }) { this.#x.tc_add_jet(x, y, w, h, ax, ay, period, duty); }
  /** Two drains that lead to each other. */
  addPortal({ ax, ay, bx, by, r }) { this.#x.tc_add_portal(ax, ay, bx, by, r); }
  /** Hangs or balances a body on a fixed point; a hit of `snap` N*s or more frees it, 0 = never. */
  addTie(id, x, y, snap = 0) { return this.#x.tc_add_tie(id, x, y, snap) === 1; }

  launch(kind, x, y, vx, vy) { return this.#x.tc_launch(kind, x, y, vx, vy); }
  ability() { return this.#x.tc_ability() === 1; }
  step() { this.#x.tc_step(); }

  get bodyCount() { return this.#x.tc_bodies_len(); }
  get bodies() { return this.#bodyView(this.#x.tc_bodies_ptr(), this.bodyCount * STRIDE_BODY); }
  get eventCount() { return this.#x.tc_events_len(); }
  get events() { return this.#eventView(this.#x.tc_events_ptr(), this.eventCount * STRIDE_EVENT); }

  get score() { return this.#x.tc_score(); }
  get enemiesAlive() { return this.#x.tc_enemies_alive(); }
  get activeProjectile() { return this.#x.tc_active_projectile(); }
  get settled() { return this.#x.tc_settled() === 1; }
  get frame() { return this.#x.tc_frame(); }

  /** x,y pairs of the free flight; valid until the next predict call. */
  predict(x, y, vx, vy, steps, every) {
    const ptr = this.#x.tc_predict(x, y, vx, vy, steps, every);
    return this.#predictView(ptr, this.#x.tc_predict_len() * 2);
  }
}
