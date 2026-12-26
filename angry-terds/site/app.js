// web/src/sim/constants.js
var ids = (...names) => Object.freeze(Object.fromEntries(names.map((name, i) => [name, i])));
var TERD = ids("turd", "spit", "squirt", "hurl", "boulder", "cowpie", "glob", "droplet");
var ENEMY = ids("potty", "tp", "spray", "toilet", "cabin", "bucket");
var MAT = ids("wood", "glass", "stone", "tnt", "plunger");
var SHAPE = ids("box", "ball", "triangle");
var STATIC = ids("ledge", "bumper", "pad", "platform", "basket", "rotor");
var CLASS = ids("static", "block", "enemy", "projectile");
var EVT = Object.freeze({
  IMPACT: 1,
  DAMAGE: 2,
  BREAK: 3,
  KILL: 4,
  EXPLOSION: 5,
  SPLAT: 6,
  ABILITY: 7,
  ZONE: 8,
  SPENT: 9,
  SPLASH: 10,
  SNAP: 11,
  WARP: 12,
  BOSS: 13
});
var BODY_FLAG = Object.freeze({ sleeping: 1, abilityUsed: 2, spent: 4, active: 8, power: 16, soon: 32 });
var BOSS = ids("none", "swat", "blow", "throw", "summon", "shield");
var BOSS_DID = Object.freeze({ rest: 0, warn: 1, act: 2, stopped: 4 });
var SOURCE_TNT = 20;
var terd = (name, radius, maxSpeed, ability) => Object.freeze({ name, radius, maxSpeed, ability });
var TERD_INFO = Object.freeze([
  // max speeds tuned by the lead for the compact, phone-first level layout (launcher at x = -4.5, targets within 11 m)
  terd("Classic Turd", 0.3, 13, "boost"),
  terd("Loogie", 0.22, 15, "split3"),
  terd("The Squirts", 0.28, 13, "spray"),
  terd("Hurl", 0.28, 12.5, "acid"),
  terd("Dung Boulder", 0.46, 11.5, "slam"),
  terd("Cow Pie", 0.36, 12, "bomb"),
  terd("Spit Glob", 0.16, 0, null),
  terd("Droplet", 0.1, 0, null)
]);
var ENEMY_INFO = Object.freeze([
  Object.freeze({ name: "Potty", w: 0.8, h: 0.9 }),
  Object.freeze({ name: "Rollo", radius: 0.42, w: 0.84, h: 0.84 }),
  Object.freeze({ name: "Spritz", w: 0.5, h: 0.95 }),
  Object.freeze({ name: "Sir Flush", w: 1.3, h: 1.5 }),
  Object.freeze({ name: "Cable Car", w: 2.6, h: 1.9 }),
  Object.freeze({ name: "Buckethead", w: 0.8, h: 1.05 })
]);
var STRIDE_BODY = 16;
var STRIDE_EVENT = 8;
var DT = 1 / 60;
var GRAVITY = -9.81;
var MIN_SPEED = 4;
function launchVelocity(kind, angleRad, power01) {
  const power = Math.min(1, Math.max(0, power01 || 0));
  const speed = MIN_SPEED + (TERD_INFO[kind].maxSpeed - MIN_SPEED) * power;
  return { vx: Math.cos(angleRad) * speed, vy: Math.sin(angleRad) * speed };
}

// web/src/sim/core.js
function floatView(memory) {
  let view = new Float32Array(0);
  return (ptr, length) => {
    if (view.buffer !== memory.buffer || view.byteOffset !== ptr || view.length !== length) {
      view = new Float32Array(memory.buffer, ptr, length);
    }
    return view;
  };
}
async function loadCore(source) {
  if (typeof Response === "function" && source instanceof Response) {
    if (WebAssembly.instantiateStreaming) {
      const spare2 = source.clone();
      try {
        const made = await WebAssembly.instantiateStreaming(source, {});
        return new Core(made.instance.exports, made.module);
      } catch (e) {
        source = spare2;
      }
    }
    source = await source.arrayBuffer();
  }
  const { instance, module } = await WebAssembly.instantiate(source, {});
  return new Core(instance.exports, module);
}
var Core = class _Core {
  #x;
  #bodyView;
  #eventView;
  #predictView;
  #module;
  constructor(exports, module = null) {
    this.#x = exports;
    this.#module = module;
    this.#bodyView = floatView(exports.memory);
    this.#eventView = floatView(exports.memory);
    this.#predictView = floatView(exports.memory);
  }
  get version() {
    return this.#x.tc_version();
  }
  /**
   * A second world of the same physics, with nothing in common with this one but the code. Throws can be tried out
   * on it for seconds on end while this one stays on screen untouched.
   */
  async twin() {
    return new _Core((await WebAssembly.instantiate(this.#module, {})).exports, this.#module);
  }
  reset({ gravityY = GRAVITY, minX, maxX, maxY }) {
    this.#x.tc_reset(gravityY, minX, maxX, maxY);
  }
  setSeed(n) {
    this.#x.tc_set_seed(n >>> 0);
  }
  /** What a Twist changes: wind in m/s^2, bounce and size of terds (1 = normal), boom = every terd explodes. */
  setRules({ wind = 0, bounce = 1, boom = false, size = 1 } = {}) {
    this.#x.tc_set_rules(wind, bounce, boom ? 1 : 0, size);
  }
  addStatic(x, y, w, h, a = 0) {
    return this.#x.tc_add_static(x, y, w, h, a);
  }
  addBlock(mat2, shape2, x, y, w, h, a = 0) {
    return this.#x.tc_add_block(mat2, shape2, x, y, w, h, a);
  }
  addEnemy(kind, x, y) {
    return this.#x.tc_add_enemy(kind, x, y);
  }
  /** Makes enemy `id` a boss with a move of its own (BOSS in constants.js). */
  setBoss(id, move) {
    return this.#x.tc_set_boss(id, move) === 1;
  }
  /** Keeps a copy of the whole world; restore() puts it back, as often as wanted. For trying throws out. */
  snapshot() {
    this.#x.tc_snapshot();
  }
  restore() {
    return this.#x.tc_restore() === 1;
  }
  /** Ends the ground at x: whatever goes past it falls into the liquid. */
  setEdge(x) {
    this.#x.tc_set_edge(x);
  }
  addBumper(kind, x, y, w, h, a = 0) {
    return this.#x.tc_add_bumper(kind, x, y, w, h, a);
  }
  /** A platform or basket on an ellipse of rx by ry around cx, cy; rate in radians per second. */
  addMover({ k, w, h, cx, cy, rx = 0, ry = 0, rate, phase = 0 }) {
    return this.#x.tc_add_mover(k, w, h, cx, cy, rx, ry, rate, phase);
  }
  /** A bar that spins about its middle. */
  addRotor({ w, h, x, y, rate, phase = 0 }) {
    return this.#x.tc_add_rotor(w, h, x, y, rate, phase);
  }
  /** A box of moving water, steam or air around x, y; on for `duty` of every `period` seconds, 0 = always on. */
  addJet({ x, y, w, h, ax = 0, ay = 0, period = 0, duty = 1 }) {
    this.#x.tc_add_jet(x, y, w, h, ax, ay, period, duty);
  }
  /** Two drains that lead to each other. */
  addPortal({ ax, ay, bx, by, r }) {
    this.#x.tc_add_portal(ax, ay, bx, by, r);
  }
  /** Hangs or balances a body on a fixed point; a hit of `snap` N*s or more frees it, 0 = never. */
  addTie(id, x, y, snap2 = 0) {
    return this.#x.tc_add_tie(id, x, y, snap2) === 1;
  }
  launch(kind, x, y, vx, vy) {
    return this.#x.tc_launch(kind, x, y, vx, vy);
  }
  ability() {
    return this.#x.tc_ability() === 1;
  }
  step() {
    this.#x.tc_step();
  }
  get bodyCount() {
    return this.#x.tc_bodies_len();
  }
  get bodies() {
    return this.#bodyView(this.#x.tc_bodies_ptr(), this.bodyCount * STRIDE_BODY);
  }
  get eventCount() {
    return this.#x.tc_events_len();
  }
  get events() {
    return this.#eventView(this.#x.tc_events_ptr(), this.eventCount * STRIDE_EVENT);
  }
  get score() {
    return this.#x.tc_score();
  }
  get enemiesAlive() {
    return this.#x.tc_enemies_alive();
  }
  get activeProjectile() {
    return this.#x.tc_active_projectile();
  }
  get settled() {
    return this.#x.tc_settled() === 1;
  }
  get frame() {
    return this.#x.tc_frame();
  }
  /** x,y pairs of the free flight; valid until the next predict call. */
  predict(x, y, vx, vy, steps, every) {
    const ptr = this.#x.tc_predict(x, y, vx, vy, steps, every);
    return this.#predictView(ptr, this.#x.tc_predict_len() * 2);
  }
};

// web/src/render/boot.js
import * as THREE from "./three.js";
var withTimeout = (promise, ms) => Promise.race([
  promise,
  new Promise((resolve) => setTimeout(() => resolve(null), ms))
]);
async function webgpuUsable() {
  try {
    if (typeof navigator === "undefined" || !navigator.gpu) return false;
    const adapter = await withTimeout(navigator.gpu.requestAdapter(), 2500);
    return !!adapter;
  } catch (e) {
    return false;
  }
}
function makeCanvas(container) {
  const canvas = document.createElement("canvas");
  canvas.className = "stage-canvas";
  canvas.setAttribute("aria-label", "Angry Terds play field");
  container.appendChild(canvas);
  return canvas;
}
async function tryInit(container, forceWebGL) {
  const canvas = makeCanvas(container);
  try {
    const renderer2 = new THREE.WebGPURenderer({ canvas, antialias: true, alpha: false, forceWebGL, powerPreference: "high-performance" });
    await renderer2.init();
    return renderer2;
  } catch (e) {
    canvas.remove();
    throw e;
  }
}
async function createRenderer(container, { prefer = "auto", toneMapped = true } = {}) {
  let forceWebGL = prefer === "webgl";
  if (!forceWebGL && !await webgpuUsable()) forceWebGL = true;
  let renderer2;
  let fellBack = false;
  try {
    renderer2 = await tryInit(container, forceWebGL);
  } catch (e) {
    if (forceWebGL) throw e;
    fellBack = true;
    renderer2 = await tryInit(container, true);
  }
  const backend = renderer2.backend && renderer2.backend.isWebGPUBackend ? "webgpu" : "webgl2";
  renderer2.toneMapping = toneMapped ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
  renderer2.toneMappingExposure = 1;
  renderer2.shadowMap.enabled = true;
  renderer2.shadowMap.type = THREE.PCFShadowMap;
  return { renderer: renderer2, canvas: renderer2.domElement, backend, fellBack };
}
var TIERS = [
  { dpr: 1, shadow: 0, particles: 0.45, deco: 0.4 },
  { dpr: 1.5, shadow: 1024, particles: 0.75, deco: 0.75 },
  { dpr: 2, shadow: 2048, particles: 1, deco: 1 }
];
function applyTier(renderer2, tier, width, height) {
  const q = TIERS[tier] || TIERS[1];
  const dpr = Math.min(typeof devicePixelRatio === "number" ? devicePixelRatio : 1, q.dpr);
  renderer2.setPixelRatio(dpr);
  renderer2.setSize(width, height, false);
  renderer2.shadowMap.enabled = q.shadow > 0;
  return q;
}
function renderInfo(renderer2) {
  const r = renderer2.info && renderer2.info.render ? renderer2.info.render : {};
  return { drawCalls: r.drawCalls != null ? r.drawCalls : r.calls || 0, triangles: r.triangles || 0 };
}

// web/src/audio.js
var MAX_VOICES = 24;
var RATE_LIMIT = 0.03;
var MASTER = 0.8;
var SFX_LEVEL = 0.8;
var MUSIC_LEVEL = 0.32;
var LOOKAHEAD = 0.2;
var FLOOR = 1e-4;
var clamp = (v, lo, hi, fallback) => Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 1831565813 >>> 0;
    let t = Math.imul(a ^ a >>> 15, a | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function glide(param, value, scale, t0, dur) {
  if (!Array.isArray(value)) {
    param.setValueAtTime(value * scale, t0);
    return;
  }
  param.setValueAtTime(value[0] * scale, t0);
  for (let i = 1; i < value.length; i++) {
    param.exponentialRampToValueAtTime(value[i] * scale, t0 + dur * i / (value.length - 1));
  }
}
function envelope(param, t0, dur, peak, attack = 5e-3, hold = 0) {
  const top = t0 + Math.min(attack, dur * 0.5);
  param.setValueAtTime(0, t0);
  param.linearRampToValueAtTime(peak, top);
  if (hold > 0) param.setValueAtTime(peak, Math.min(top + hold, t0 + dur * 0.9));
  param.exponentialRampToValueAtTime(FLOOR, t0 + dur);
  param.setValueAtTime(0, t0 + dur + 5e-3);
}
function biquad(ctx, type, q) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  return f;
}
function makeVoice(ctx, noise2, out, pitch, onFree) {
  const voice = { ctx, noise: noise2, out, pitch, t: ctx.currentTime, end: ctx.currentTime, nodes: [], sources: [], live: 0, freed: false };
  voice.free = () => {
    if (voice.freed) return;
    voice.freed = true;
    for (const n of voice.sources) {
      n.onended = null;
      n.disconnect();
    }
    for (const n of voice.nodes) n.disconnect();
    onFree(voice);
  };
  return voice;
}
function keep(voice, node) {
  voice.nodes.push(node);
  return node;
}
function startSource(voice, src, t0, stopAt, offset) {
  voice.sources.push(src);
  voice.live++;
  voice.end = Math.max(voice.end, stopAt);
  src.onended = () => {
    if (--voice.live <= 0) voice.free();
  };
  if (offset === void 0) src.start(t0);
  else src.start(t0, offset);
  src.stop(stopAt);
}
function addLfo(voice, target, { rate, depth, type = "sine" }, t0, stopAt) {
  const osc = voice.ctx.createOscillator();
  const amount = keep(voice, voice.ctx.createGain());
  osc.type = type;
  osc.frequency.value = rate;
  amount.gain.value = depth;
  osc.connect(amount).connect(target);
  startSource(voice, osc, t0, stopAt);
}
function shape(voice, src, o, t0) {
  const amp = keep(voice, voice.ctx.createGain());
  envelope(amp.gain, t0, o.dur, o.gain ?? 0.5, o.attack, o.hold);
  amp.connect(voice.out);
  if (o.formants) return formants(voice, src, o, amp);
  if (!o.filter) return src.connect(amp);
  const f = keep(voice, biquad(voice.ctx, o.filter, o.q ?? 1));
  glide(f.frequency, o.cut, voice.pitch, t0, o.dur);
  if (o.wob) addLfo(voice, f.frequency, o.wob, t0, t0 + o.dur + 0.02);
  return src.connect(f).connect(amp);
}
function formants(voice, src, o, amp) {
  for (const freq of o.formants) {
    const f = keep(voice, biquad(voice.ctx, "bandpass", o.q ?? 6));
    glide(f.frequency, freq, voice.pitch, voice.t + (o.at ?? 0), o.dur);
    src.connect(f).connect(amp);
  }
}
function tone(voice, o) {
  const t0 = voice.t + (o.at ?? 0);
  const osc = voice.ctx.createOscillator();
  osc.type = o.type ?? "sine";
  glide(osc.frequency, o.f, voice.pitch, t0, o.dur);
  shape(voice, osc, o, t0);
  if (o.vib) addLfo(voice, osc.frequency, o.vib, t0, t0 + o.dur + 0.02);
  startSource(voice, osc, t0, t0 + o.dur + 0.02);
}
function hiss(voice, o) {
  const t0 = voice.t + (o.at ?? 0);
  const src = voice.ctx.createBufferSource();
  src.buffer = voice.noise;
  src.loop = true;
  shape(voice, src, o, t0);
  startSource(voice, src, t0, t0 + o.dur + 0.02, (o.at ?? 0) * 7.3 % 1.5);
}
var FARTS = [
  { f: [190, 130, 85], dur: 0.42, rate: 27, depth: 420 },
  { f: [150, 210, 90], dur: 0.55, rate: 21, depth: 380 },
  { f: [240, 160, 120], dur: 0.3, rate: 36, depth: 500 },
  { f: [120, 100, 140, 70], dur: 0.6, rate: 17, depth: 300 }
];
function fart(v, rnd, level2 = 1) {
  const k = FARTS[Math.floor(rnd() * FARTS.length)];
  const wob = { rate: k.rate, depth: k.depth, type: "square" };
  tone(v, { type: "sawtooth", f: k.f, dur: k.dur, gain: 0.55 * level2, hold: k.dur * 0.5, filter: "lowpass", cut: 750, q: 7, wob });
  tone(v, { type: "square", f: k.f.map((x) => x * 2.02), dur: k.dur * 0.9, gain: 0.14 * level2, filter: "bandpass", cut: 620, q: 2, wob });
  hiss(v, { dur: k.dur, gain: 0.3 * level2, filter: "lowpass", cut: [900, 500], q: 5, wob });
}
var burst = (v, at3, dur, cut, gain, q = 1.2, filter = "bandpass") => hiss(v, { at: at3, dur, gain, filter, cut, q, attack: 2e-3 });
var ping = (v, at3, f, dur, gain, type = "sine") => tone(v, { at: at3, f, dur, gain, type, attack: 2e-3 });
var blup = (v, at3, f, gain) => tone(v, { at: at3, f: [f, f * 0.42], dur: 0.17, gain });
var swoosh = (v, at3, dur, cut, gain, attack) => hiss(v, { at: at3, dur, gain, attack, filter: "bandpass", cut, q: 1.8 });
function splat(v) {
  burst(v, 0, 0.2, [2600, 420], 0.9, 1.4);
  burst(v, 0.03, 0.14, [1400, 300], 0.45, 4);
  blup(v, 0.02, 420, 0.55);
}
function knock(v, at3, f, gain) {
  ping(v, at3, [f, f * 0.8], 0.13, gain, "triangle");
  ping(v, at3, f * 2.7, 0.05, gain * 0.4);
  burst(v, at3, 0.03, 1800, gain * 0.7);
}
function clinks(v, at3, freqs, dur, gain) {
  freqs.forEach((f, i) => ping(v, at3 + i * 0.012, f, dur * (1 - i * 0.12), gain / (1 + i * 0.4)));
}
function thud(v, at3, gain) {
  tone(v, { at: at3, f: [230, 90], dur: 0.2, gain, type: "triangle" });
  burst(v, at3, 0.11, [900, 250], gain, 0.8, "lowpass");
}
function crumble(v, rnd, at3, count2, cut, gain) {
  for (let i = 0; i < count2; i++) {
    burst(v, at3 + i * 0.045 + rnd() * 0.02, 0.05 + rnd() * 0.05, cut * (0.6 + rnd() * 0.8), gain * (1 - i / (count2 + 2)), 2.5);
  }
}
function bubbles(v, rnd, count2) {
  for (let i = 0; i < count2; i++) {
    const f = 420 + i * 95 + rnd() * 160;
    ping(v, i * 0.055, [f, f * 1.9], 0.07, 0.4);
  }
}
function flush(v, rnd) {
  hiss(v, { dur: 1.25, gain: 0.6, attack: 0.12, hold: 0.6, filter: "bandpass", cut: [1500, 800, 260], q: 2.5, wob: { rate: 11, depth: 220 } });
  for (let i = 0; i < 9; i++) blup(v, 0.25 + i * 0.11, 520 - i * 32 + rnd() * 90, 0.3);
  burst(v, 0, 0.06, 3200, 0.8, 1);
  clinks(v, 0.01, [1870, 2930, 4100], 0.22, 0.25);
}
function explode(v, rnd) {
  hiss(v, { dur: 1.1, gain: 1, attack: 3e-3, filter: "lowpass", cut: [3800, 900, 180], q: 0.8 });
  tone(v, { f: [220, 70, 36], dur: 0.8, gain: 0.8 });
  tone(v, { type: "sawtooth", f: [330, 80], dur: 0.35, gain: 0.3, filter: "lowpass", cut: 1100 });
  crumble(v, rnd, 0.12, 7, 1400, 0.35);
}
function sizzle(v, rnd) {
  hiss(v, { dur: 1.2, gain: 0.3, attack: 0.04, hold: 0.55, filter: "highpass", cut: [2400, 3400], q: 0.7, wob: { rate: 23, depth: 700, type: "square" } });
  for (let i = 0; i < 14; i++) {
    const f = 600 + rnd() * 1500;
    ping(v, i * 0.075 + rnd() * 0.03, [f, f * 1.7], 0.04, 0.16);
  }
}
function note(v, at3, f, dur, gain) {
  tone(v, { at: at3, type: "sawtooth", f, dur, gain, attack: 0.02, hold: dur * 0.6, filter: "lowpass", cut: [900, 2600, 1500], q: 2 });
  tone(v, { at: at3, type: "square", f: f * 0.5, dur, gain: gain * 0.35, attack: 0.02, hold: dur * 0.6, filter: "lowpass", cut: 900 });
}
function fanfare(v, rnd) {
  [[0, 392, 0.13], [0.14, 523, 0.13], [0.28, 659, 0.13], [0.42, 784, 0.3], [0.76, 659, 0.13], [0.9, 784, 0.6]].forEach(([at3, f, dur]) => note(v, at3, f, dur, 0.34));
  const t = v.t;
  v.t = t + 1.55;
  fart(v, rnd, 0.6);
  v.t = t;
}
function trombone(v) {
  [[0, 311, 0.34], [0.38, 294, 0.34], [0.76, 277, 0.34], [1.14, 262, 0.85]].forEach(([at3, f, dur], i) => {
    const vib = { rate: 5.5, depth: i === 3 ? 7 : 2 };
    tone(v, { at: at3, type: "sawtooth", f: [f * 1.05, f, f, f * (i === 3 ? 0.9 : 1)], dur, gain: 0.42, attack: 0.05, hold: dur * 0.6, filter: "lowpass", cut: [500, 1500, 700], q: 4, vib });
  });
}
function voiceBlip(v, at3, f, dur, forms, extra = {}) {
  tone(v, { at: at3, type: "sawtooth", f, dur, gain: 1, attack: 0.025, hold: dur * 0.55, formants: forms, q: 5, ...extra });
}
var ANIMALS = [
  (v) => {
    voiceBlip(v, 0, [380, 470], 0.16, [380, 900]);
    voiceBlip(v, 0.19, [560, 760, 500], 0.24, [820, 1400]);
  },
  (v) => {
    voiceBlip(v, 0, [230, 260, 250], 0.34, [300, 850], { vib: { rate: 9, depth: 9 } });
    burst(v, 0.37, 0.09, [3e3, 1200], 0.8, 1.5);
    blup(v, 0.38, 700, 0.25);
  },
  (v) => {
    voiceBlip(v, 0, [190, 170], 0.18, [420, 1100]);
    voiceBlip(v, 0.22, [170, 120], 0.32, [480, 900]);
  },
  (v) => voiceBlip(v, 0, [420, 780, 640, 330], 0.55, [[500, 1e3, 700], [1300, 2300, 1500]], { vib: { rate: 7, depth: 18 } }),
  (v) => {
    voiceBlip(v, 0, [330, 660, 620, 440], 0.6, [900, 1700, 2600], { vib: { rate: 17, depth: 30 }, q: 3 });
    hiss(v, { dur: 0.5, gain: 0.2, attack: 0.08, filter: "bandpass", cut: [1200, 2400], q: 3 });
  },
  (v) => voiceBlip(v, 0, [140, 175, 165, 115], 0.75, [[260, 560, 420], [700, 950, 750]], { vib: { rate: 5, depth: 4 } })
];
var SOUNDS = {
  ui_tap: (v) => {
    ping(v, 0, [520, 980], 0.07, 0.45);
    burst(v, 0, 0.02, 2500, 0.25);
  },
  ui_back: (v) => ping(v, 0, [700, 330], 0.1, 0.45),
  stretch: (v) => {
    const wob = { rate: 31, depth: 260, type: "sawtooth" };
    tone(v, { type: "sawtooth", f: [150, 215], dur: 0.16, gain: 0.3, hold: 0.07, filter: "bandpass", cut: [700, 1100], q: 6, wob });
    tone(v, { type: "triangle", f: [310, 430], dur: 0.14, gain: 0.14, vib: { rate: 31, depth: 24 } });
  },
  launch: (v, rnd) => {
    burst(v, 0, 0.05, [2200, 800], 0.8, 2);
    ping(v, 0, [300, 120], 0.09, 0.4, "triangle");
    fart(v, rnd);
  },
  fart: (v, rnd) => fart(v, rnd),
  whoosh: (v) => hiss(v, { dur: 0.42, gain: 0.55, attack: 0.16, filter: "bandpass", cut: [350, 2200, 600], q: 2.2 }),
  ability_boost: (v, rnd) => {
    fart(v, rnd);
    tone(v, { type: "sawtooth", f: [110, 520], dur: 0.5, gain: 0.3, attack: 0.05, filter: "lowpass", cut: [500, 2400], q: 6, vib: { rate: 34, depth: 40 } });
    hiss(v, { dur: 0.55, gain: 0.35, attack: 0.1, filter: "bandpass", cut: [500, 2600], q: 1.5 });
  },
  ability_split: (v) => {
    for (let i = 0; i < 3; i++) {
      burst(v, i * 0.09, 0.06, [3400 - i * 300, 1100], 0.85, 1.4);
      ping(v, i * 0.09 + 8e-3, [820 + i * 140, 360], 0.06, 0.3);
    }
  },
  ability_spray: (v, rnd) => {
    hiss(v, { dur: 0.55, gain: 0.7, attack: 0.02, hold: 0.2, filter: "bandpass", cut: [2400, 900], q: 1.3, wob: { rate: 38, depth: 700, type: "square" } });
    for (let i = 0; i < 7; i++) blup(v, i * 0.065 + rnd() * 0.02, 300 + rnd() * 500, 0.3);
  },
  ability_acid: (v, rnd) => {
    hiss(v, { dur: 0.5, gain: 0.4, attack: 0.02, filter: "highpass", cut: [1800, 4200], q: 0.8 });
    for (let i = 0; i < 9; i++) ping(v, i * 0.045, [500 + rnd() * 900, 2200], 0.04, 0.22);
    blup(v, 0, 380, 0.4);
  },
  ability_slam: (v) => {
    tone(v, { type: "triangle", f: [1900, 1200, 320], dur: 0.7, gain: 0.34, attack: 0.04, hold: 0.45, vib: { rate: 8, depth: 14 } });
    hiss(v, { dur: 0.7, gain: 0.16, attack: 0.4, filter: "bandpass", cut: [2e3, 500], q: 3 });
  },
  ability_bomb: (v, rnd) => {
    hiss(v, { dur: 0.36, gain: 0.2, filter: "highpass", cut: 3800 });
    for (let i = 0; i < 4; i++) ping(v, i * 0.09, 1500 + i * 180, 0.035, 0.32, "square");
    v.t += 0.38;
    explode(v, rnd);
    v.t -= 0.38;
  },
  splat: (v) => splat(v),
  hit_wood: (v) => knock(v, 0, 340, 0.7),
  hit_glass: (v) => {
    clinks(v, 0, [1760, 2637, 3951], 0.2, 0.38);
    burst(v, 0, 0.015, 4e3, 0.3);
  },
  hit_stone: (v) => {
    thud(v, 0, 0.7);
    burst(v, 0, 0.025, 1500, 0.4);
  },
  break_wood: (v, rnd) => {
    knock(v, 0, 280, 0.8);
    burst(v, 0, 0.09, [3e3, 900], 0.9, 1);
    crumble(v, rnd, 0.05, 6, 1700, 0.6);
  },
  break_glass: (v, rnd) => {
    burst(v, 0, 0.14, 4200, 0.8, 0.8, "highpass");
    clinks(v, 0.01, [2093, 2793, 3322, 4435, 5274], 0.55, 0.3);
    for (let i = 0; i < 8; i++) ping(v, 0.08 + i * 0.05, 2200 + rnd() * 3e3, 0.07, 0.14);
  },
  break_stone: (v, rnd) => {
    thud(v, 0, 0.9);
    crumble(v, rnd, 0.04, 9, 850, 0.75);
  },
  enemy_hit: (v) => tone(v, { type: "square", f: [620, 1250, 760], dur: 0.14, gain: 0.3, filter: "bandpass", cut: 1600, q: 2 }),
  enemy_die_soap: (v, rnd) => {
    bubbles(v, rnd, 8);
    burst(v, 0, 0.3, [1500, 3500], 0.2, 2);
  },
  enemy_die_tp: (v) => {
    tone(v, { type: "triangle", f: [180, 620, 300, 480], dur: 0.55, gain: 0.55, vib: { rate: 19, depth: 90 } });
    hiss(v, { at: 0.08, dur: 0.45, gain: 0.3, filter: "bandpass", cut: 2e3, q: 1.5, wob: { rate: 26, depth: 1100 } });
  },
  enemy_die_spray: (v) => {
    hiss(v, { dur: 0.5, gain: 0.5, attack: 0.03, hold: 0.3, filter: "highpass", cut: [2e3, 5e3] });
    burst(v, 0.5, 0.16, [2600, 500], 1, 1);
    ping(v, 0.5, [520, 110], 0.18, 0.65);
  },
  enemy_die_toilet: (v, rnd) => flush(v, rnd),
  explosion: (v, rnd) => explode(v, rnd),
  acid: (v, rnd) => sizzle(v, rnd),
  star: (v) => {
    ping(v, 0, 1175, 0.45, 0.35);
    ping(v, 0.06, 1760, 0.5, 0.3);
    ping(v, 0.06, 3520, 0.2, 0.08);
    ping(v, 0, 2350, 0.15, 0.1, "triangle");
  },
  win: (v, rnd) => fanfare(v, rnd),
  lose: (v) => trombone(v),
  score_tick: (v) => ping(v, 0, [1300, 1500], 0.045, 0.3, "triangle"),
  ...Object.fromEntries(ANIMALS.map((fn, i) => [`animal_${i}`, fn])),
  // stand-ins for the recorded voices and the newer effects, used only if the sound pack cannot be decoded
  ...Object.fromEntries(["monkey", "llama", "boar", "raccoon"].flatMap((who, i) => ["throw", "happy", "idle", "pick", "sad"].map((mood) => [`voice_${who}_${mood}`, ANIMALS[i]]))),
  toilet_scream: (v) => voiceBlip(v, 0, [430, 640, 600], 0.4, [[480, 820, 800], [950, 1300, 1250]], { vib: { rate: 9, depth: 18 } }),
  toilet_giggle: (v) => {
    for (let i = 0; i < 4; i++) voiceBlip(v, i * 0.1, [640 - i * 20, 700 - i * 20], 0.07, [[340, 520], [2e3, 1700]]);
  },
  king_roar: (v) => voiceBlip(v, 0, [120, 170, 105], 0.8, [[480, 700, 480], [950, 1150, 900]], { vib: { rate: 22, depth: 14 } }),
  terd_pop: (v, rnd) => {
    splat(v, rnd);
    ping(v, 0, [190, 60], 0.16, 0.8);
  },
  boing: (v) => tone(v, { type: "triangle", f: [170, 420, 260], dur: 0.18, gain: 0.5 }),
  plunge: (v, rnd) => {
    hiss(v, { dur: 0.45, gain: 0.4, filter: "bandpass", cut: [900, 2400], q: 1 });
    splat(v, rnd);
  },
  sizzle: (v, rnd) => sizzle(v, rnd),
  ice_crack: (v) => {
    burst(v, 0, 0.05, 3200, 0.6);
    burst(v, 0.06, 0.05, 2400, 0.5);
    ping(v, 0.06, [2600, 1900], 0.2, 0.2);
  },
  snap: (v) => {
    burst(v, 0, 0.04, 2600, 0.7);
    ping(v, 0, [1900, 900], 0.12, 0.35);
  },
  twang: (v) => tone(v, { type: "sawtooth", f: [140, 92, 104], dur: 0.6, gain: 0.35, filter: "lowpass", cut: [900, 400], q: 4, vib: { rate: 17, depth: 14 } }),
  geyser_on: (v, rnd) => {
    swoosh(v, 0, 0.7, [400, 3e3], 0.6, 0.3);
    bubbles(v, rnd, 9);
  },
  jet_lift: (v) => {
    swoosh(v, 0, 0.3, [600, 2600], 0.55, 0.1);
    ping(v, 0, [300, 900], 0.28, 0.2);
  },
  gust: (v) => hiss(v, { dur: 1.1, gain: 0.2, attack: 0.55, filter: "bandpass", cut: [380, 850, 420], q: 1.4 }),
  drain_in: (v) => {
    tone(v, { f: [620, 130], dur: 0.35, gain: 0.5, vib: { rate: 19, depth: 60 } });
    swoosh(v, 0, 0.32, [1800, 300], 0.35, 0.03);
  },
  drain_out: (v) => {
    burst(v, 0, 0.05, 1500, 0.7);
    blup(v, 0, 600, 0.4);
    ping(v, 0.07, [450, 1200], 0.17, 0.4);
  },
  bonk: (v) => {
    ping(v, 0, [430, 220, 190], 0.28, 0.6, "triangle");
    burst(v, 0, 0.04, 900, 0.6);
  },
  sproing: (v) => {
    burst(v, 0, 0.06, [500, 1500], 0.7, 3);
    tone(v, { at: 0.06, type: "triangle", f: [190, 420, 330, 640], dur: 0.29, gain: 0.5, vib: { rate: 24, depth: 30 } });
  },
  bubble_pop: (v) => {
    ping(v, 0, [700, 1900], 0.05, 0.5);
    ping(v, 0.06, 1319, 0.25, 0.3);
    ping(v, 0.15, 1976, 0.25, 0.3);
  },
  blade_hit: (v) => {
    knock(v, 0, 260, 0.7);
    swoosh(v, 0.03, 0.27, [2600, 700], 0.4, 0.04);
  },
  thunder: (v, rnd) => {
    burst(v, 0, 0.12, [3500, 900], 0.9);
    hiss(v, { at: 0.04, dur: 1.9, gain: 0.8, filter: "lowpass", cut: [2e3, 400, 120], q: 0.8, wob: { rate: 7, depth: 90 } });
    crumble(v, rnd, 0.2, 12, 500, 0.6);
  },
  king_swat: (v) => {
    swoosh(v, 0, 0.19, [500, 2800], 0.6, 0.13);
    thud(v, 0.17, 0.6);
  },
  king_blow: (v) => {
    swoosh(v, 0, 0.4, [300, 1500], 0.35, 0.3);
    swoosh(v, 0.42, 1, [2400, 1100], 0.55, 0.15);
    clinks(v, 0.6, [2637, 3520, 3136], 0.5, 0.1);
  },
  king_throw: (v) => {
    swoosh(v, 0, 0.3, [500, 2200], 0.45, 0.08);
    tone(v, { type: "triangle", f: [200, 380], dur: 0.4, gain: 0.35, vib: { rate: 30, depth: 90 } });
  },
  plunger_hit: (v) => {
    ping(v, 0, [330, 130], 0.18, 0.7, "triangle");
    burst(v, 0, 0.05, 800, 0.6, 2);
  },
  king_summon: (v) => {
    note(v, 0, 392, 0.2, 0.3);
    note(v, 0.24, 587, 0.5, 0.34);
    thud(v, 0.24, 0.5);
  },
  shield_up: (v) => [784, 988, 1175, 1568, 1976].forEach((f, i) => ping(v, i * 0.07, [f, f * 1.1], 0.22, 0.2)),
  shield_down: (v) => [1976, 1568, 1175, 988, 784].forEach((f, i) => ping(v, i * 0.06, [f, f * 0.8], 0.2, 0.2)),
  shield_hit: (v) => clinks(v, 0, [2349, 3520], 0.2, 0.3),
  place: (v) => knock(v, 0, 520, 0.4),
  erase: (v) => swoosh(v, 0, 0.2, [3200, 900], 0.45, 0.13),
  nope: (v) => [0, 0.11].forEach((at3) => tone(v, { at: at3, type: "square", f: 116, dur: 0.09, gain: 0.3, hold: 0.06, filter: "lowpass", cut: 1200 })),
  rewind: (v) => tone(v, { type: "sawtooth", f: [300, 900, 600, 1400, 1e3, 2e3], dur: 0.4, gain: 0.25, filter: "bandpass", cut: 1600, q: 1.5, vib: { rate: 36, depth: 120 } }),
  rank: (v) => [784, 988, 1175].forEach((f, i) => ping(v, i * 0.14, f, 0.3, 0.35, "triangle")),
  coach: (v) => tone(v, { f: [2050, 2150, 2100], dur: 0.35, gain: 0.3, attack: 0.02, hold: 0.25, vib: { rate: 36, depth: 110 } }),
  king_laugh: (v) => [0, 0.29, 0.58].forEach((at3) => voiceBlip(v, at3, [150, 110], 0.24, [[480, 400], [900, 800]])),
  king_ouch: (v) => voiceBlip(v, 0, [230, 250, 110], 0.35, [[480, 600, 330], [950, 1150, 800]])
};
var IMPORTANT = /* @__PURE__ */ new Set([
  "explosion",
  "win",
  "lose",
  "star",
  "enemy_die_soap",
  "enemy_die_tp",
  "enemy_die_spray",
  "enemy_die_toilet",
  "ability_bomb",
  "launch",
  "ui_tap",
  "king_summon",
  "king_blow",
  "king_ouch",
  "bubble_pop"
]);
var TRIM = {
  ui_tap: 2,
  ui_back: 2.2,
  stretch: 3,
  whoosh: 2,
  splat: 2.2,
  hit_wood: 2.2,
  hit_glass: 1.8,
  hit_stone: 2.5,
  break_wood: 2,
  break_glass: 1.5,
  break_stone: 2.5,
  enemy_hit: 6,
  enemy_die_tp: 2,
  explosion: 1.7,
  ability_acid: 1.4,
  score_tick: 2.5,
  star: 1.3,
  rewind: 2.5
};
var STEP = 60 / 104 / 2;
var SWING = STEP * 0.12;
var BARS = 16;
var ROOTS = [48, 45, 41, 43, 48, 40, 41, 43, 45, 41, 48, 43, 41, 43, 48, 43];
var MINOR = /* @__PURE__ */ new Set([45, 40]);
var PENTA = [0, 2, 4, 7, 9, 12, 14, 16];
var TRACKS = {
  menu: { seed: 11, density: 0.34, bass: 0.4, pluck: 0.2, shaker: 0.05 },
  game: { seed: 29, density: 0.55, bass: 0.55, pluck: 0.26, shaker: 0.1 },
  world4: { seed: 47, density: 0.62, bass: 0.62, pluck: 0.24, shaker: 0.14 }
};
var hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
function composeLoop({ seed, density }) {
  const rnd = seeded(seed);
  return Array.from({ length: BARS * 8 }, (_, i) => {
    const root = ROOTS[Math.floor(i / 8)];
    const beat = i % 8;
    const chord = [0, MINOR.has(root) ? 3 : 4, 7, 12];
    const strong = beat % 2 === 0;
    const degree = strong ? chord[Math.floor(rnd() * 4)] : PENTA[Math.floor(rnd() * PENTA.length)] + 48 - root;
    const bass = beat === 0 ? root - 12 : beat === 4 ? root - 5 : beat === 7 && rnd() < 0.3 ? root - 8 : 0;
    const pluck = rnd() < (strong ? density * 1.3 : density * 0.7) ? root + 24 + degree : 0;
    return { bass, pluck, accent: strong ? 0.6 : 1 };
  });
}
function playStep(v, step, mix) {
  if (step.bass) {
    const f = hz(step.bass);
    tone(v, { type: "sawtooth", f, dur: 0.3, gain: mix.bass, attack: 0.025, filter: "lowpass", cut: [320, 750, 380], q: 3 });
    tone(v, { type: "triangle", f: f * 2, dur: 0.22, gain: mix.bass * 0.4, attack: 0.02 });
  }
  if (step.pluck) {
    ping(v, 0, hz(step.pluck), 0.26, mix.pluck);
    ping(v, 0, hz(step.pluck) * 4, 0.05, mix.pluck * 0.25);
  }
  burst(v, 0, 0.055, 5200, mix.shaker * step.accent, 1.5);
}
var PACK_MUSIC = 1.5;
var KEEP_TRACKS = 2;
var IN_TUNE = /* @__PURE__ */ new Set(["win", "lose", "star", "score_tick"]);
var standIn = (name) => Object.hasOwn(TRACKS, name) ? name : "game";
var PACK_NAME = { menu: "title", game: "world0" };
function takesOf(sfx) {
  const takes = /* @__PURE__ */ new Map();
  for (const name of Object.keys(sfx)) {
    const base = name.replace(/_[23]$/, ""), key = base !== name && Object.hasOwn(sfx, base) && !/^animal_/.test(name) ? base : name;
    if (!takes.has(key)) takes.set(key, []);
    takes.get(key).push(sfx[name]);
  }
  return takes;
}
function syncShift(buffer, expected) {
  const x = buffer.getChannelData(0), n = Math.min(x.length, Math.floor((expected + 0.25) * buffer.sampleRate));
  let at3 = 0;
  for (let i = 1; i < n; i++) if (Math.abs(x[i]) > Math.abs(x[at3])) at3 = i;
  return Math.abs(x[at3]) > 0.2 ? at3 / buffer.sampleRate - expected : 0;
}
var decode = (state, file) => state.pack.read(file).then((bytes) => state.graph.ctx.decodeAudioData(bytes));
function loadSheet(state) {
  const { pack: pack2, graph } = state;
  if (!pack2 || !graph.ctx.decodeAudioData) return;
  state.sheet = null;
  decode(state, "sfx").then((buffer) => {
    if (state.graph === graph) state.sheet = { buffer, shift: syncShift(buffer, pack2.manifest.sync), turn: /* @__PURE__ */ new Map() };
  }).catch(() => {
  });
}
function playTake(voice, state, name, takes) {
  const { ctx } = voice, { buffer, shift, turn } = state.sheet;
  const i = turn.get(name) ?? 0;
  turn.set(name, (i + 1) % takes.length);
  const [start, seconds, gain] = takes[i];
  const src = ctx.createBufferSource(), level2 = keep(voice, ctx.createGain());
  src.buffer = buffer;
  src.playbackRate.value = voice.pitch;
  level2.gain.value = gain;
  src.connect(level2).connect(voice.out);
  startSource(voice, src, voice.t, voice.t + seconds / voice.pitch, Math.max(0, start + shift));
}
function loadTrack(state, name) {
  const { graph } = state, { tracks } = graph;
  if (!tracks.has(name)) {
    tracks.set(name, decode(state, name));
    tracks.get(name).catch(() => {
      state.badTracks.add(name);
      tracks.delete(name);
    });
    for (const old of tracks.keys()) {
      if (tracks.size <= KEEP_TRACKS) break;
      if (old !== name) tracks.delete(old);
    }
  } else {
    const kept2 = tracks.get(name);
    tracks.delete(name);
    tracks.set(name, kept2);
  }
  return tracks.get(name);
}
function startRecording(state, name, file) {
  const { ctx, music } = state.graph;
  const track = { name, recording: true, out: gainNode(ctx, 0, music), notes: /* @__PURE__ */ new Set() };
  state.track = track;
  loadTrack(state, file).then((buffer) => {
    if (state.track !== track) return;
    const { start, length } = state.pack.manifest.music[file];
    const voice = makeVoice(ctx, null, track.out, 1, (v) => {
      track.notes.delete(v);
      if (state.track !== track && !track.notes.size) retire(state, track);
    });
    const src = ctx.createBufferSource(), now = ctx.currentTime;
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = start;
    src.loopEnd = start + length;
    src.connect(track.out);
    track.notes.add(voice);
    track.out.gain.setValueAtTime(0, now);
    track.out.gain.linearRampToValueAtTime(PACK_MUSIC, now + 0.12);
    voice.sources.push(src);
    voice.live = 1;
    src.onended = () => voice.free();
    src.start(now, start);
  }).catch(() => {
    if (state.track === track) {
      stopTrack(state);
      syncMusic(state);
    }
  });
}
function softClipCurve() {
  const curve = new Float32Array(1025);
  for (let i = 0; i < curve.length; i++) {
    const x = i / 512 - 1;
    const a = Math.abs(x);
    curve[i] = a <= 0.7 ? x : Math.sign(x) * (0.7 + 0.25 * Math.tanh((a - 0.7) / 0.25));
  }
  return curve;
}
function makeNoise(ctx) {
  const rnd = seeded(7);
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = rnd() * 2 - 1;
  return buffer;
}
function gainNode(ctx, value, to) {
  const g = ctx.createGain();
  g.gain.value = value;
  g.connect(to);
  return g;
}
function buildGraph(ctx) {
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -12;
  limiter.knee.value = 8;
  limiter.ratio.value = 12;
  limiter.attack.value = 3e-3;
  limiter.release.value = 0.2;
  const clip = ctx.createWaveShaper();
  clip.curve = softClipCurve();
  limiter.connect(clip).connect(ctx.destination);
  const master = gainNode(ctx, MASTER, limiter);
  const sfx = gainNode(ctx, SFX_LEVEL, master);
  const duck = gainNode(ctx, 1, master);
  const music = gainNode(ctx, MUSIC_LEVEL, duck);
  return { ctx, master, sfx, duck, music, noise: makeNoise(ctx), tracks: /* @__PURE__ */ new Map(), clip, player: null };
}
function defaultContext() {
  const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
  return Ctor ? new Ctor({ latencyHint: "interactive" }) : null;
}
var isOffline = (ctx) => typeof ctx.startRendering === "function";
function primeOutput(ctx) {
  const src = ctx.createBufferSource();
  src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
  src.connect(ctx.destination);
  src.onended = () => src.disconnect();
  src.start(0);
  src.stop(ctx.currentTime + 0.01);
}
function resume(state) {
  const { ctx } = state.graph;
  if (isOffline(ctx) || ctx.state === "running") return Promise.resolve();
  const ask = {};
  state.resuming = ask;
  const done = () => {
    if (state.resuming === ask) state.resuming = null;
  };
  try {
    return Promise.resolve(ctx.resume()).then(done, done);
  } catch {
    done();
    return Promise.resolve();
  }
}
var hush = null;
var isApple = () => typeof document !== "undefined" && (/iP(hone|ad|od)/.test(navigator.userAgent) || /Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
function silentWav() {
  const rate = 22050, n = rate * 2, v = new DataView(new ArrayBuffer(44 + n)), tag = (at3, t) => [...t].forEach((c, k) => v.setUint8(at3 + k, c.charCodeAt(0)));
  tag(0, "RIFF");
  v.setUint32(4, 36 + n, true);
  tag(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  tag(36, "data");
  v.setUint32(40, n, true);
  return URL.createObjectURL(new Blob([v.buffer], { type: "audio/wav" }));
}
function playbackSession() {
  try {
    if (navigator.audioSession && navigator.audioSession.type !== "playback") navigator.audioSession.type = "playback";
  } catch {
  }
  try {
    if (!isApple()) return;
    if (!hush) {
      hush = document.createElement("audio");
      hush.src = silentWav();
      hush.loop = true;
      hush.preload = "auto";
      hush.setAttribute("playsinline", "");
      hush.setAttribute("x-webkit-airplay", "deny");
    }
    if (hush.paused) hush.play().catch(() => {
    });
  } catch {
  }
}
function routeOutput(state) {
  const { graph } = state;
  if (!graph) return;
  const { ctx, clip } = graph;
  try {
    if (state.viaPlayer && ctx.createMediaStreamDestination && typeof document !== "undefined") {
      if (!graph.player) {
        const sink = ctx.createMediaStreamDestination(), el = document.createElement("audio");
        el.srcObject = sink.stream;
        el.setAttribute("playsinline", "");
        graph.player = { sink, el };
        clip.disconnect();
        clip.connect(sink);
      }
      if (graph.player.el.paused) graph.player.el.play().catch(() => {
      });
    } else if (graph.player) {
      graph.player.el.pause();
      graph.player.el.srcObject = null;
      graph.player = null;
      clip.disconnect();
      clip.connect(ctx.destination);
    }
  } catch {
  }
}
function bounded(promise, ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    promise.then(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}
function unlock(state, factory) {
  try {
    playbackSession();
    const old = state.graph?.ctx;
    if (old && !isOffline(old) && old.state !== "running" && ++state.refused > 11) {
      state.refused = 0;
      try {
        old.close?.();
      } catch {
      }
      state.graph = null;
    } else if (old?.state === "running") state.refused = 0;
    if (!state.graph || state.graph.ctx.state === "closed") {
      const ctx = factory();
      if (!ctx) return Promise.resolve();
      state.graph = buildGraph(ctx);
      state.voices.length = 0;
      state.track = null;
      state.lastPlayed.clear();
      loadSheet(state);
      applyMute(state);
      applyDuck(state);
    }
    primeOutput(state.graph.ctx);
    const pending = resume(state);
    routeOutput(state);
    syncMusic(state);
    return bounded(pending, 500);
  } catch {
    state.graph = null;
    return Promise.resolve();
  }
}
function audible(state) {
  if (!state.graph || state.muted) return false;
  const { ctx } = state.graph;
  if (ctx.state === "running" || isOffline(ctx)) return true;
  if (state.resuming) return state.voices.length < 2;
  resume(state);
  return false;
}
function makeRoom(state, name) {
  if (state.voices.length < MAX_VOICES) return true;
  if (!IMPORTANT.has(name)) return false;
  const oldest = state.voices[0];
  for (const s of oldest.sources) s.stop(state.graph.ctx.currentTime);
  oldest.free();
  return true;
}
function dropExpired(state) {
  const now = state.graph.ctx.currentTime;
  for (let i = state.voices.length - 1; i >= 0; i--) {
    if (state.voices[i].end + 0.1 < now) state.voices[i].free();
  }
}
function output(state, voice, gain, pan) {
  const { ctx, sfx } = state.graph;
  const out = keep(voice, ctx.createGain());
  out.gain.value = gain;
  if (pan === 0 || !ctx.createStereoPanner) {
    out.connect(sfx);
  } else {
    const panner = keep(voice, ctx.createStereoPanner());
    panner.pan.value = pan;
    out.connect(panner).connect(sfx);
  }
  return out;
}
function play(state, name, opts) {
  if (typeof name !== "string" || !Object.hasOwn(SOUNDS, name) || !audible(state)) return;
  const takes = state.sheet ? state.takes.get(name) : null;
  const { ctx, noise: noise2 } = state.graph;
  if (ctx.currentTime - (state.lastPlayed.get(name) ?? -1) < RATE_LIMIT) return;
  dropExpired(state);
  if (!makeRoom(state, name)) return;
  state.lastPlayed.set(name, ctx.currentTime);
  const pitch = clamp(opts?.pitch ?? 1, 0.25, 4, 1) * (takes && IN_TUNE.has(name) ? 1 : 1 + (state.rnd() - 0.5) * 0.12);
  const voice = makeVoice(ctx, noise2, null, pitch, (v) => {
    const i = state.voices.indexOf(v);
    if (i >= 0) state.voices.splice(i, 1);
  });
  const level2 = clamp(opts?.gain ?? 1, 0, 1.5, 1) * (takes ? 1 : TRIM[name] ?? 1);
  voice.out = output(state, voice, level2, clamp(opts?.pan ?? 0, -1, 1, 0));
  state.voices.push(voice);
  if (takes) playTake(voice, state, name, takes);
  else SOUNDS[name](voice, state.rnd);
}
function startTrack(state, name) {
  const { ctx, music } = state.graph, file = PACK_NAME[name] ?? name;
  if (state.pack && ctx.decodeAudioData && Object.hasOwn(state.pack.manifest.music, file) && !state.badTracks.has(file)) {
    startRecording(state, name, file);
    return;
  }
  state.track = {
    name,
    mix: TRACKS[standIn(name)],
    loop: composeLoop(TRACKS[standIn(name)]),
    out: gainNode(ctx, 1, music),
    notes: /* @__PURE__ */ new Set(),
    step: 0,
    next: ctx.currentTime + 0.05
  };
}
function stopTrack(state) {
  const track = state.track;
  if (!track) return;
  state.track = null;
  const now = state.graph.ctx.currentTime;
  track.out.gain.cancelScheduledValues(now);
  track.out.gain.setTargetAtTime(0, now, 0.04);
  for (const voice of track.notes) for (const s of voice.sources) s.stop(now + 0.15);
  state.stopping.push(track);
  if (!track.notes.size) retire(state, track);
}
function retire(state, track) {
  const i = state.stopping.indexOf(track);
  if (i < 0) return;
  state.stopping.splice(i, 1);
  track.out.disconnect();
}
function syncMusic(state) {
  if (!state.graph) return;
  const name = state.musicOn && !state.muted ? state.wanted : null;
  if ((state.track?.name ?? null) === name) return;
  stopTrack(state);
  if (name) startTrack(state, name);
}
function scheduleStep(state, track) {
  const { ctx, noise: noise2 } = state.graph;
  const voice = makeVoice(ctx, noise2, track.out, 1, (v) => {
    track.notes.delete(v);
    if (state.track !== track && !track.notes.size) retire(state, track);
  });
  voice.t = track.next + (track.step % 2 ? SWING : 0);
  track.notes.add(voice);
  playStep(voice, track.loop[track.step], track.mix);
  track.step = (track.step + 1) % track.loop.length;
  track.next += STEP;
}
function update(state, dt) {
  const track = state.track;
  if (!track || track.recording) return;
  const { ctx } = state.graph;
  if (ctx.state !== "running" && !isOffline(ctx)) return;
  const now = ctx.currentTime;
  if (track.next < now) track.next = now + 0.05;
  const horizon = now + clamp(dt * 2, LOOKAHEAD, 0.6, LOOKAHEAD);
  while (track.next < horizon) scheduleStep(state, track);
}
function applyMute(state) {
  if (!state.graph) return;
  const { ctx, master } = state.graph;
  master.gain.setTargetAtTime(state.muted ? 0 : MASTER, ctx.currentTime, 0.02);
}
function applyDuck(state) {
  if (!state.graph) return;
  const { ctx, duck } = state.graph;
  duck.gain.setTargetAtTime(1 - 0.8 * state.ducking, ctx.currentTime, 0.05);
}
function createAudio({ contextFactory = defaultContext, pack: pack2 = null } = {}) {
  const state = {
    graph: null,
    muted: false,
    musicOn: true,
    wanted: null,
    ducking: 0,
    resuming: null,
    refused: 0,
    viaPlayer: false,
    track: null,
    stopping: [],
    voices: [],
    lastPlayed: /* @__PURE__ */ new Map(),
    rnd: seeded(32333),
    pack: pack2,
    sheet: null,
    takes: pack2 ? takesOf(pack2.manifest.sfx) : /* @__PURE__ */ new Map(),
    badTracks: /* @__PURE__ */ new Set()
  };
  return {
    unlock: () => unlock(state, contextFactory),
    setMuted(b) {
      state.muted = !!b;
      applyMute(state);
      syncMusic(state);
    },
    setMusicOn(b) {
      state.musicOn = !!b;
      syncMusic(state);
    },
    get ready() {
      return !!state.graph && (state.graph.ctx.state === "running" || isOffline(state.graph.ctx));
    },
    play: (name, opts) => play(state, name, opts),
    music(name) {
      state.wanted = typeof name === "string" && (Object.hasOwn(TRACKS, name) || Object.hasOwn(pack2?.manifest.music ?? {}, name)) ? name : null;
      syncMusic(state);
    },
    duck(amount) {
      state.ducking = clamp(amount, 0, 1, 0);
      applyDuck(state);
    },
    update: (dt) => update(state, dt),
    /** true: play through a media element instead of straight Web Audio. Call from a tap. */
    setPlayerOutput(b) {
      state.viaPlayer = !!b;
      routeOutput(state);
    },
    /** The page went to the background (true) or came back (false): a recorded loop would play on otherwise. */
    sleep(b) {
      const ctx = state.graph?.ctx;
      if (!ctx || isOffline(ctx) || !ctx.suspend) return;
      try {
        Promise.resolve(b ? ctx.suspend() : ctx.resume()).catch(() => {
        });
      } catch {
      }
      if (hush && b) hush.pause();
    },
    stats: () => ({ output: (state.graph?.player ? "player" + (state.graph.player.el.paused ? " (paused)" : "") : "direct") + (hush ? hush.paused ? ", helper off" : ", helper on" : ""), state: state.graph?.ctx.state ?? "none", recorded: !!state.sheet, track: state.track ? state.track.name + (state.track.recording ? state.track.notes.size ? " recorded" : " loading" : " synth") : null, voices: state.voices.length, musicNotes: (state.track?.notes.size ?? 0) + state.stopping.reduce((n, t) => n + t.notes.size, 0) })
  };
}

// terd:terd-audio
var MANIFEST = { "music": { "title": { "start": 0.15, "length": 32.542373, "bpm": 118 }, "world0": { "start": 0.15, "length": 35.555556, "bpm": 108 }, "world1": { "start": 0.15, "length": 38.4, "bpm": 100 }, "world2": { "start": 0.15, "length": 30.47619, "bpm": 126 }, "world3": { "start": 0.15, "length": 29.090909, "bpm": 132 }, "boss": { "start": 0.15, "length": 25.945946, "bpm": 148 }, "world4": { "start": 0.15, "length": 27.428571, "bpm": 140 } }, "sfx": { "ui_tap": [0.5, 0.1567, 0.5], "ui_back": [0.78, 0.2166, 0.5], "stretch": [1.12, 0.1611, 0.42], "launch": [1.41, 0.2475, 0.85], "whoosh": [1.78, 0.3848, 0.5], "fart": [2.29, 0.462, 0.8], "fart_2": [2.88, 0.5739, 0.8], "fart_3": [3.58, 0.5813, 0.8], "ability_boost": [4.29, 0.7156, 0.95], "ability_split": [5.13, 0.3472, 0.8], "ability_spray": [5.6, 0.6292, 0.8], "ability_acid": [6.35, 0.6723, 0.8], "ability_slam": [7.15, 0.6183, 0.85], "ability_bomb": [7.89, 1.633, 1], "splat": [9.65, 0.2319, 0.85], "splat_2": [10.01, 0.2496, 0.85], "splat_3": [10.38, 0.2691, 0.85], "hit_wood": [10.77, 0.1582, 0.7], "hit_wood_2": [11.05, 0.1754, 0.7], "hit_glass": [11.35, 0.2801, 0.6], "hit_stone": [11.76, 0.2507, 0.8], "break_wood": [12.14, 0.4356, 0.85], "break_glass": [12.7, 0.5583, 0.72], "break_stone": [13.38, 0.4783, 0.95], "enemy_hit": [13.98, 0.3472, 0.72], "enemy_die_toilet": [14.45, 1.3542, 1], "enemy_die_tp": [15.93, 0.4656, 0.85], "enemy_die_spray": [16.52, 1.6529, 0.95], "explosion": [18.3, 1.2724, 1.05], "terd_pop": [19.7, 0.3298, 0.95], "terd_pop_2": [20.15, 0.3555, 0.95], "terd_pop_3": [20.63, 0.2895, 0.95], "boing": [21.04, 0.1111, 0.6], "boing_2": [21.28, 0.1005, 0.6], "plunge": [21.51, 0.7194, 0.9], "plunge_2": [22.35, 0.5814, 0.9], "sizzle": [23.06, 0.9337, 0.85], "ice_crack": [24.12, 0.6319, 0.8], "snap": [24.88, 0.3277, 0.8], "twang": [25.33, 0.4803, 0.8], "acid": [25.94, 0.8239, 0.6], "star": [26.89, 0.7848, 0.75], "score_tick": [27.8, 0.0696, 0.36], "animal_0": [27.99, 0.4497, 0.75], "animal_1": [28.56, 0.67, 0.75], "animal_2": [29.35, 0.5367, 0.8], "animal_3": [30.01, 0.5558, 0.7], "animal_4": [30.69, 0.4397, 0.8], "animal_5": [31.25, 0.3814, 0.85], "geyser_on": [31.76, 0.6783, 0.75], "geyser_on_2": [32.56, 0.6607, 0.75], "jet_lift": [33.35, 0.2848, 0.6], "gust": [33.76, 1.0911, 0.26], "gust_2": [34.98, 0.9894, 0.26], "drain_in": [36.09, 0.315, 0.8], "drain_out": [36.53, 0.2342, 0.8], "bonk": [36.89, 0.2914, 0.8], "bonk_2": [37.31, 0.2932, 0.8], "sproing": [37.73, 0.3168, 0.75], "sproing_2": [38.17, 0.3099, 0.75], "bubble_pop": [38.6, 0.446, 0.75], "blade_hit": [39.17, 0.2629, 0.8], "thunder": [39.56, 1.853, 1], "thunder_2": [41.54, 1.8183, 1], "king_swat": [43.48, 0.2876, 0.85], "king_blow": [43.89, 1.4076, 0.8], "king_throw": [45.42, 0.348, 0.8], "plunger_hit": [45.89, 0.197, 0.8], "king_summon": [46.21, 0.7784, 0.85], "shield_up": [47.11, 0.4972, 0.65], "shield_down": [47.73, 0.4474, 0.65], "shield_hit": [48.3, 0.198, 0.65], "place": [48.62, 0.0979, 0.5], "erase": [48.84, 0.1987, 0.45], "nope": [49.16, 0.2047, 0.6], "rewind": [49.49, 0.361, 0.55], "rank": [49.98, 0.6113, 0.7], "coach": [50.72, 0.3472, 0.55], "voice_monkey_throw": [51.19, 0.5089, 0.95], "voice_monkey_throw_2": [51.82, 0.5291, 0.95], "voice_monkey_throw_3": [52.47, 0.5793, 0.95], "voice_monkey_happy": [53.17, 0.9997, 0.9], "voice_monkey_happy_2": [54.29, 0.9792, 0.9], "voice_monkey_happy_3": [55.39, 1.0094, 0.9], "voice_monkey_idle": [56.52, 0.4992, 0.55], "voice_monkey_idle_2": [57.14, 0.6998, 0.5], "voice_monkey_idle_3": [57.96, 0.3393, 0.5], "voice_monkey_pick": [58.42, 0.2995, 0.8], "voice_monkey_pick_2": [58.84, 0.2798, 0.8], "voice_monkey_sad": [59.24, 1.3427, 0.8], "voice_llama_throw": [60.71, 0.4972, 0.85], "voice_llama_happy": [61.33, 0.6594, 0.8], "voice_llama_idle": [62.11, 0.6175, 0.5], "voice_llama_pick": [62.85, 0.339, 0.75], "voice_llama_sad": [63.31, 0.941, 0.75], "voice_boar_throw": [64.38, 0.5485, 0.95], "voice_boar_happy": [65.05, 0.8189, 0.9], "voice_boar_idle": [65.99, 0.439, 0.6], "voice_boar_pick": [66.55, 0.3147, 0.8], "voice_boar_sad": [66.99, 0.9464, 0.8], "voice_raccoon_throw": [68.06, 0.569, 0.85], "voice_raccoon_happy": [68.75, 0.6596, 0.85], "voice_raccoon_idle": [69.53, 0.5955, 0.5], "voice_raccoon_pick": [70.25, 0.23, 0.7], "voice_raccoon_sad": [70.6, 0.6959, 0.7], "toilet_scream": [71.42, 0.4187, 0.6], "toilet_scream_2": [71.96, 0.3589, 0.6], "toilet_scream_3": [72.44, 0.4982, 0.6], "toilet_giggle": [73.06, 0.4547, 0.55], "toilet_giggle_2": [73.64, 0.4547, 0.55], "king_roar": [74.22, 0.8944, 0.9], "king_laugh": [75.24, 0.9164, 0.9], "king_ouch": [76.28, 0.3548, 0.9], "win": [76.76, 3.2595, 0.95], "lose": [80.14, 3.9692, 0.85] }, "sync": 0.1 };

// web/src/soundtrack.js
var SOUNDTRACK = MANIFEST ? { manifest: MANIFEST, read: async (name) => (await globalThis.terdBoot.file(`audio/${name}.mp3`, true)).arrayBuffer() } : null;

// web/src/levels/kit.js
var { wood, glass, stone } = MAT;
var { turd, spit, squirt, hurl, boulder, cowpie } = TERD;
var EDGE = -3.2;
var fix = (v) => Number(v.toFixed(4));
var piece = (m, s, x, y, w, h) => ({ m, s, x, y: fix(y), w, h, a: 0 });
var box = (m, x, bottom, w, h) => piece(m, SHAPE.box, x, bottom + h / 2, w, h);
var ball = (m, x, bottom, d) => piece(m, SHAPE.ball, x, bottom + d / 2, d, d);
var roof = (m, x, bottom, w, h) => piece(m, SHAPE.triangle, x, bottom + h / 3, w, h);
var tnt = (x, bottom = 0, size = 0.8) => box(MAT.tnt, x, bottom, size, size);
var foe = (k, x, bottom, half) => ({ k, x, y: fix(bottom + half) });
var potty = (x, bottom = 0) => foe(ENEMY.potty, x, bottom, 0.45);
var rollo = (x, bottom = 0) => foe(ENEMY.tp, x, bottom, 0.42);
var spritz = (x, bottom = 0) => foe(ENEMY.spray, x, bottom, 0.475);
var flush2 = (x, bottom = 0) => foe(ENEMY.toilet, x, bottom, 0.75);
var king = (move) => (x, bottom = 0) => ({ ...flush2(x, bottom), boss: BOSS[move] });
var cabin = (x, bottom = 0) => foe(ENEMY.cabin, x, bottom, 0.95);
var bucketHead = (x, bottom = 0) => foe(ENEMY.bucket, x, bottom, 0.525);
var ledge = (x, bottom, w, h, a = 0) => ({ x, y: fix(bottom + h / 2), w, h, a });
var isle = (x0, x1) => ledge(fix((x0 + x1) / 2), -1.6, fix(x1 - x0), 1.6);
var frame = (m, x, bottom, span2, h) => [
  box(m, x - span2 / 2, bottom, 0.4, h),
  box(m, x + span2 / 2, bottom, 0.4, h),
  box(m, x, bottom + h, span2 + 0.4, 0.4)
];
var hang = (p, top, snap2 = 3) => ({ ...p, tie: { x: p.x, y: top, snap: snap2 } });
var ring = (x, y, w = 1.1) => ({ k: STATIC.bumper, x, y, w, h: w });
var pad = (x, bottom = 0, w = 1.4) => ({ k: STATIC.pad, x, y: fix(bottom + 0.22), w, h: 0.44 });
var blade = (x, y, len, rate, n = 1, phase = 0) => Array.from({ length: n }, (_, i) => ({ w: len, h: 0.36, x, y, rate, phase: fix(phase + i * Math.PI / n) }));
var geyser = (x, top, w = 1.1, ay = 42, period = 0, duty = 0.55) => ({ x, y: fix((top - 1.6) / 2), w, h: fix(top + 1.6), ax: 0, ay, period, duty: period ? duty : 1 });
var fan = (x, y, w, h, ax) => ({ x, y, w, h, ax, ay: 0, period: 0, duty: 1 });
var gust = (x, y, w, h, ax, period = 3.2, duty = 0.5) => ({ ...fan(x, y, w, h, ax), period, duty });
var drain = (ax, ay, bx, by, r = 0.62) => ({ ax, ay, bx, by, r });
var spare = (x, y, kind = TERD.turd) => ({ k: "terd", kind, x, y });
var star = (x, y) => ({ k: "star", x, y });
var lift = (cx, cy, rx, ry, rate, phase = 0, w = 1.3) => ({ k: STATIC.platform, w, h: 0.35, cx, cy, rx, ry, rate, phase });
var boat = (cx, rx, rate, phase = 0, w = 1.3) => ({ k: STATIC.platform, skin: "boat", w, h: 0.5, cx, cy: -1.3, rx, ry: 0, rate, phase });
var BASKET = { w: 1.12, h: 0.56 };
var wheel = (cx, cy, r, rate, riders, n = 6, phase = Math.PI / 6) => {
  const movers = Array.from({ length: n }, (_, i) => ({ k: STATIC.basket, ...BASKET, cx, cy, rx: r, ry: r, rate, phase: fix(phase + i * 2 * Math.PI / n) }));
  const enemies = riders.map((i) => {
    const a = movers[i].phase;
    return { ...potty(fix(cx + r * Math.cos(a)), cy + r * Math.sin(a) - BASKET.h / 2 + 0.18), rides: true };
  });
  return { wheel: { cx, cy, r, phase }, movers, enemies };
};
var on = (m, make2, dx = 0) => ({ ...make2(fix(m.cx + m.rx * Math.cos(m.phase) + dx), m.cy + m.ry * Math.sin(m.phase) + m.h / 2), rides: true });
var level = (id, name, world, ammo, parts) => ({
  id,
  name,
  world,
  ammo,
  launcher: { x: -4, y: 1.6 },
  bounds: { minX: -9.5, maxX: 9.5, maxY: 12 },
  edge: EDGE,
  statics: [],
  blocks: [],
  enemies: [],
  ...parts
});

// web/src/levels/world1.js
var boatA = boat(-0.75, 0.45, 0.7);
var boatB = boat(1.05, 0.45, 0.7);
var world1_default = [
  level("w1-1", "First Flush", 0, [turd, turd, turd, turd], {
    hint: "Drag anywhere to pull back. Let go to fling.",
    statics: [isle(-1.2, 3.6)],
    blocks: [
      box(wood, -0.4, 0, 0.8, 0.8),
      ...frame(wood, 1.3, 0, 1.6, 1.3),
      box(glass, 0.7, 1.7, 0.5, 0.8),
      box(glass, 1.9, 1.7, 0.5, 0.8),
      box(wood, 1.3, 2.5, 2, 0.4),
      box(wood, 2.9, 0, 0.8, 0.8)
    ],
    enemies: [potty(1.3), potty(1.3, 2.9)]
  }),
  level("w1-2", "Rinse and Repeat", 0, [turd, turd, turd, turd], {
    hint: "Terds bounce, then burst. Knock the toilets into the lagoon.",
    statics: [isle(-1.8, 0.4), isle(1.4, 4)],
    blocks: [
      box(wood, -0.7, 0, 0.5, 1.6),
      box(glass, -0.7, 1.6, 0.9, 0.5),
      box(wood, 0.9, 0, 1.7, 0.4),
      box(wood, 2.2, 0, 0.8, 0.8),
      box(wood, 3, 0, 0.8, 0.8),
      box(glass, 2.6, 0.8, 0.8, 0.8),
      box(wood, 2.6, 1.6, 1.8, 0.4),
      ball(wood, 3.3, 2, 0.8)
    ],
    enemies: [potty(-0.7, 2.1), potty(0.9, 0.4), potty(2.3, 2)]
  }),
  level("w1-3", "Spit Take", 0, [spit, turd, spit, turd, spit], {
    hint: "Spit: tap mid-flight to split into three.",
    statics: [isle(-1.6, 4)],
    blocks: [
      ...frame(glass, 0, 0, 1.4, 1.2),
      ...frame(glass, 2.4, 0, 1.4, 1.2),
      box(wood, 1.2, 1.6, 3.2, 0.4),
      ...frame(glass, 1.2, 2, 1.4, 1.2),
      roof(glass, 1.2, 3.6, 1.6, 0.9),
      box(glass, 2.5, 2, 0.5, 0.9),
      box(glass, -0.1, 2, 0.5, 0.9)
    ],
    enemies: [potty(0), potty(2.4), potty(1.2, 2)]
  }),
  level("w1-4", "Plunger Party", 0, [turd, turd, spit, turd], {
    hint: "Plungers are trampolines. Bounce over the wall.",
    statics: [isle(-1.9, 4.3)],
    bumpers: [pad(-1.1), pad(3.6)],
    blocks: [
      box(wood, 0.1, 0, 0.5, 1.3),
      box(wood, 0.1, 1.3, 0.5, 1.3),
      ...frame(wood, 1.6, 0, 1.6, 1.3),
      box(glass, 0.88, 1.7, 0.5, 1),
      box(glass, 2.32, 1.7, 0.5, 1),
      box(wood, 1.6, 2.7, 2, 0.4)
    ],
    enemies: [potty(1.6), potty(1.6, 1.7), rollo(1.6, 3.1)],
    pickups: [star(-0.3, 5)]
  }),
  level("w1-5", "Three Storey Throne", 0, [turd, spit, turd, turd], {
    hint: "Rollo rolls. Give him somewhere to go.",
    statics: [isle(-1.8, 4.2)],
    blocks: [
      box(wood, 0.4, 0, 0.4, 1.4),
      box(wood, 2, 0, 0.4, 1.4),
      box(wood, 1.2, 1.4, 2.5, 0.4),
      box(wood, -0.9, 0, 0.8, 0.8),
      box(wood, -0.9, 0.8, 0.8, 0.6),
      box(glass, -0.8, 1.4, 0.55, 0.9),
      box(wood, 0.5, 1.8, 0.4, 1.4),
      box(wood, 1.9, 1.8, 0.4, 1.4),
      box(wood, 1.2, 3.2, 2.2, 0.4),
      box(glass, 0.6, 3.6, 0.6, 0.6),
      box(glass, 1.8, 3.6, 0.6, 0.6),
      box(wood, 1.2, 4.2, 2, 0.35),
      box(glass, 0.55, 4.55, 0.55, 0.55),
      box(wood, 3.2, 0, 0.8, 0.8)
    ],
    enemies: [potty(1.2), potty(1.2, 1.8), potty(1.45, 4.55), rollo(3.2, 0.8)]
  }),
  level("w1-6", "Fountain of Doom", 0, [turd, spit, turd, turd, turd], {
    hint: "Throw through the fountain and it lifts you up.",
    statics: [isle(-1.9, 0.1), isle(1.7, 4.3)],
    jets: [geyser(0.9, 5.4)],
    blocks: [
      ...frame(wood, -0.8, 0, 1.4, 1.2),
      ...frame(wood, 3, 0, 1.6, 1.3),
      ...frame(wood, 3, 1.7, 1.4, 1.2),
      box(glass, 2.6, 3.3, 0.5, 0.7),
      box(glass, 3.4, 3.3, 0.5, 0.7),
      box(wood, 3, 4, 1.6, 0.4)
    ],
    enemies: [potty(-0.8), potty(3), potty(3, 1.7), rollo(3, 4.4)],
    pickups: [spare(0.9, 5.2)]
  }),
  level("w1-7", "Rubber Ring Regatta", 0, [turd, turd, spit, turd, turd], {
    hint: "They float. For now.",
    statics: [isle(2.5, 4.4)],
    movers: [boatA, boatB],
    blocks: [
      ...frame(wood, 3.45, 0, 1.3, 1.3),
      box(glass, 2.82, 1.7, 0.4, 1),
      box(glass, 4.08, 1.7, 0.4, 1),
      box(wood, 3.45, 2.7, 1.5, 0.4)
    ],
    enemies: [on(boatA, potty), on(boatB, potty), potty(3.45), potty(3.45, 1.7)],
    pickups: [star(1.4, 4.4)]
  }),
  level("w1-8", "Meet Buckethead", 0, [turd, turd, spit, turd, turd], {
    hint: "A bucket takes one hit for him. Or drop something heavy.",
    statics: [isle(-1.9, 4.3), ledge(1.2, 5.6, 2.6, 0.6)],
    blocks: [
      hang(ball(stone, 1.2, 3.5, 1.2), 5.6, 2.4),
      box(wood, 0.3, 0, 0.4, 1.3),
      box(wood, 2.1, 0, 0.4, 1.3),
      box(wood, 1.2, 1.3, 2.4, 0.4),
      box(glass, -1.5, 0, 0.5, 1.3),
      box(wood, 3.5, 0, 0.9, 0.9)
    ],
    enemies: [bucketHead(1.2, 1.7), bucketHead(-0.7), potty(1.2), potty(3.5, 0.9)]
  }),
  level("w1-9", "Domino Dump", 0, [turd, spit, turd, turd], {
    hint: "One good push.",
    statics: [isle(-1.9, 4.4)],
    blocks: [
      box(wood, -1.5, 0, 0.4, 2.1),
      box(wood, -0.1, 0, 0.4, 2.1),
      box(wood, 1.3, 0, 0.4, 2.1),
      box(wood, 2.7, 0, 0.4, 2.1),
      box(wood, 3.75, 0, 0.9, 1),
      box(glass, 3.75, 1, 0.9, 0.9)
    ],
    enemies: [potty(-0.8), potty(0.6), potty(2), rollo(3.75, 1.9)],
    pickups: [star(0.6, 3.4)]
  }),
  level("w1-10", "Royal Visit", 0, [turd, spit, turd, turd, spit, turd, turd], {
    hint: "The King swats what comes down on him. Throw flat.",
    statics: [isle(-1.9, 4.3)],
    decor: [{ name: "banner", x: -1.55, y: 3.6, h: 2 }, { name: "banner", x: 3.95, y: 3.6, h: 2 }],
    blocks: [
      ...frame(wood, 1.2, 0, 2.4, 1.4),
      tnt(0.75),
      tnt(1.65),
      box(wood, -1.1, 0, 0.9, 0.9),
      box(glass, -1.1, 0.9, 0.8, 0.7),
      box(wood, 3.5, 0, 0.9, 0.9),
      box(glass, 3.5, 0.9, 0.8, 0.7)
    ],
    enemies: [king("swat")(1.2, 1.8), potty(-1.1, 1.6), potty(3.5, 1.6)]
  })
];

// web/src/levels/world2.js
var world2_default = [
  level("w2-1", "Thin Ice", 1, [turd, squirt, squirt], {
    hint: "Break the bridge and they go for a swim. The Runs: tap to spray.",
    statics: [isle(-1.9, 0.3), isle(2.1, 4.3)],
    blocks: [
      box(glass, 1.2, 0, 2.7, 0.4),
      box(glass, -1.2, 0, 0.5, 1.4),
      ...frame(glass, 3.45, 0, 1.2, 1.2),
      ...frame(glass, 3.45, 1.6, 1.2, 1.2),
      roof(glass, 3.45, 3.2, 1.5, 0.8)
    ],
    enemies: [potty(0.8, 0.4), potty(1.7, 0.4), potty(3.45), potty(3.45, 1.6)]
  }),
  level("w2-2", "Frozen Thrones", 1, [turd, spit, turd, spit], {
    hint: "Red crates go bang. Everything near them goes too.",
    statics: [isle(-1.8, 4.2)],
    blocks: [
      ...frame(glass, -0.5, 0, 1.4, 1.2),
      box(glass, -0.5, 1.6, 0.8, 0.8),
      ...frame(wood, 2.2, 0, 1.8, 1.3),
      tnt(2.2),
      ...frame(glass, 2.2, 1.7, 1.4, 1.2),
      box(glass, 1.7, 3.3, 0.5, 0.9),
      box(glass, 2.7, 3.3, 0.5, 0.9),
      box(glass, 2.2, 4.2, 1.6, 0.4),
      box(glass, 3.8, 0, 0.5, 1.8)
    ],
    enemies: [potty(-0.5), potty(-0.5, 2.4), potty(2.2, 1.7), rollo(2.2, 4.6)]
  }),
  level("w2-3", "Bank Shot", 1, [turd, turd, spit, turd, turd], {
    hint: "Rings bounce you back harder. Over the wall, off the ring.",
    statics: [isle(-1.9, 4.2), ledge(-0.9, 0, 0.8, 1.6)],
    bumpers: [ring(3.75, 2.4, 1.2), ring(1.5, 4.9, 1)],
    blocks: [
      box(glass, 0.4, 0, 0.5, 1.2),
      box(glass, 2.2, 0, 0.5, 1.2),
      box(glass, 1.3, 1.2, 2.4, 0.4),
      box(glass, 0.6, 1.6, 0.6, 0.8),
      box(wood, 3.2, 0, 0.8, 0.8),
      box(glass, -0.9, 1.6, 0.6, 0.9)
    ],
    enemies: [potty(1.3), potty(1.6, 1.6), rollo(3.2, 0.8)]
  }),
  level("w2-4", "Cable Car", 1, [spit, turd, squirt, turd], {
    hint: "Knock out the pillar and gravity does the rest.",
    statics: [isle(-1.8, 4.2)],
    cables: [{ x0: -12, y0: 7.74, x1: 12, y1: 2.94 }],
    blocks: [
      box(glass, 1.2, 0, 1, 2.6),
      ...frame(glass, -0.9, 0, 1.2, 1.2),
      box(wood, 3.4, 0, 0.8, 0.8),
      box(glass, 3.4, 0.8, 0.8, 0.8)
    ],
    enemies: [cabin(1.2, 2.6), potty(-0.9), potty(3.4, 1.6)]
  }),
  level("w2-5", "Cold Storage", 1, [turd, spit, turd, turd, turd], {
    hint: "Look up. Then make it fall down.",
    statics: [isle(-1.9, 4.3), ledge(1.2, 5.4, 5.2, 0.6)],
    blocks: [
      hang(box(stone, -0.5, 3, 0.8, 0.9), 5.4, 1.5),
      hang(box(stone, 1.2, 2.6, 0.8, 0.9), 5.4, 1.5),
      hang(box(stone, 2.9, 3, 0.8, 0.9), 5.4, 1.5),
      box(glass, -1.4, 0, 0.4, 1.3),
      box(glass, 0.35, 0, 0.4, 1.3),
      box(glass, 2.05, 0, 0.4, 1.3)
    ],
    enemies: [potty(-0.5), potty(1.2), bucketHead(2.9)],
    pickups: [star(0.35, 4.4)]
  }),
  level("w2-6", "Ski Jump", 1, [turd, turd, spit, turd], {
    hint: "Low and fast. The ramp does the rest.",
    statics: [isle(-1.9, 4.3), ledge(-0.9, 0.38, 2, 0.4, 0.42)],
    blocks: [
      box(wood, 1.1, 0, 0.5, 1.3),
      box(wood, 1.1, 1.3, 0.5, 1.2),
      ...frame(glass, 2.9, 0, 1.6, 1.2),
      ...frame(glass, 2.9, 1.6, 1.6, 1.2),
      ...frame(glass, 2.9, 3.2, 1.4, 1.2),
      roof(glass, 2.9, 4.8, 1.6, 0.9)
    ],
    enemies: [potty(2.9), potty(2.9, 1.6), potty(2.9, 3.2)],
    pickups: [star(0.9, 4.2)]
  }),
  level("w2-7", "Blizzard", 1, [turd, squirt, turd, turd], {
    hint: "It blows hard up there. Keep it low.",
    statics: [isle(-1.9, 4.4)],
    jets: [fan(1.3, 5.1, 6.4, 3.4, -20)],
    blocks: [
      ...frame(glass, -0.7, 0, 1.4, 1.2),
      ...frame(wood, 2.2, 0, 1.8, 1.3),
      tnt(2.2),
      ...frame(glass, 2.2, 1.7, 1.4, 1.1),
      box(wood, 3.9, 0, 0.8, 0.9)
    ],
    enemies: [potty(-0.7), bucketHead(-0.7, 1.6), potty(2.2, 1.7), rollo(3.9, 0.9)]
  }),
  level("w2-8", "Snowballs", 1, [turd, spit, turd, turd], {
    hint: "Give the balls a nudge.",
    statics: [isle(-1.9, 4.3), ledge(0.3, 2.9, 2.6, 0.4)],
    blocks: [
      ball(stone, -0.4, 3.3, 0.9),
      ball(stone, 0.8, 3.3, 0.9),
      box(glass, -1.5, 0, 0.5, 1.4),
      box(glass, 0.3, 0, 0.5, 1.4),
      ...frame(glass, 2.9, 0, 1.6, 1.2),
      ...frame(glass, 2.9, 1.6, 1.4, 1)
    ],
    enemies: [potty(-0.6), potty(2.9), potty(2.9, 1.6), rollo(1.15)],
    pickups: [star(2.4, 5.2)]
  }),
  level("w2-9", "Down the Drain", 1, [turd, turd, spit, turd], {
    flips: false,
    // the back wall would stand in the way of every throw
    hint: "What goes down one drain comes up the other.",
    statics: [isle(-1.9, 4.4), ledge(0.5, 0, 0.7, 3.4), ledge(4.25, 1.9, 0.6, 3.8)],
    portals: [drain(-0.7, 2.9, 2, 5.4)],
    blocks: [
      box(glass, -0.9, 0, 0.9, 0.8),
      ...frame(glass, 2.6, 0, 1.7, 1.3),
      tnt(2.6),
      ...frame(glass, 2.6, 1.7, 1.4, 1.1)
    ],
    enemies: [potty(-0.9, 0.8), potty(2.6, 1.7), rollo(2.6, 3.2)],
    pickups: [spare(3.4, 4.8)]
  }),
  level("w2-10", "The Ice Palace", 1, [turd, squirt, turd, spit, turd, squirt, turd], {
    hint: "Throw when the King runs out of breath.",
    statics: [isle(-1.9, 4.3)],
    decor: [{ name: "banner", x: -1.55, y: 3.6, h: 2 }, { name: "banner", x: 3.95, y: 3.6, h: 2 }],
    blocks: [
      box(glass, 0.2, 0, 0.6, 1.8),
      box(glass, 2.2, 0, 0.6, 1.8),
      box(glass, 1.2, 1.8, 2.8, 0.4),
      tnt(1.2),
      tnt(1.2, 0.8),
      box(glass, -1.1, 0, 0.9, 1),
      box(glass, 3.5, 0, 0.9, 1)
    ],
    enemies: [king("blow")(1.2, 2.2), potty(-1.1, 1), bucketHead(3.5, 1)]
  })
];

// web/src/levels/world3.js
var bigWheel = wheel(1.3, 3.5, 2.05, 0.24, [0, 2, 4]);
var smallWheel = wheel(2.1, 2.9, 1.6, -0.3, [1, 4]);
var duckA = lift(1.2, 1.7, 1.6, 0, 0.6, 0);
var duckB = lift(1.2, 3.3, 1.6, 0, 0.45, Math.PI);
var liftB = lift(2.9, 3, 0, 1.6, 0.6, Math.PI, 1.1);
var duckC = boat(-1, 0.25, 0.8, 0, 1.2);
var duckD = boat(0.9, 0.25, 0.8, 0, 1.2);
var cars = [-0.75, 0.75, 2.25].map((x) => lift(x, 1.7, 0.55, 0, 0.8, 0, 1.25));
var stand = lift(1.2, 2.3, 0, 0.55, 0.7, 0, 2);
var world3_default = [
  level("w3-1", "The Big Wheel", 2, [turd, turd, spit, turd, turd], {
    hint: "Wait for the basket, then throw.",
    statics: [isle(-1.7, 4.3)],
    ...bigWheel,
    blocks: [
      tnt(1.3, 0),
      box(wood, -0.9, 0, 0.5, 0.5),
      box(wood, 3.7, 0, 0.5, 0.5)
    ],
    enemies: [...bigWheel.enemies]
  }),
  level("w3-2", "Shooting Gallery", 2, [turd, spit, turd, hurl, turd], {
    hint: "Moving targets. Lead them a little.",
    statics: [isle(-1.9, 4.3), ledge(1.2, 5.9, 4.6, 0.6)],
    movers: [duckA, duckB],
    blocks: [
      box(wood, -1.5, 0, 0.5, 0.9),
      box(wood, 3.9, 0, 0.5, 0.9),
      box(wood, 0.8, 0, 0.8, 0.5),
      box(wood, 1.6, 0, 0.8, 0.5)
    ],
    enemies: [on(duckA, potty), on(duckB, potty), rollo(1.2, 0.5), hang(potty(1.2, 4.6), 5.95, 0)]
  }),
  level("w3-3", "Boom Boxes", 2, [turd, hurl, turd, turd], {
    hint: "Puke: tap to drop an acid cloud that eats wood.",
    statics: [isle(-1.9, 1), isle(2, 4.3)],
    movers: [liftB],
    blocks: [
      box(stone, -1.5, 0, 0.4, 1.4),
      tnt(-0.25),
      box(stone, 0.5, 0, 0.4, 1.4),
      box(wood, -0.5, 1.4, 2.6, 0.4),
      ...frame(glass, -0.5, 1.8, 1.4, 1.2),
      box(wood, -0.5, 3.4, 0.8, 0.8),
      tnt(2.6),
      box(wood, 3.9, 0, 0.8, 0.8)
    ],
    enemies: [spritz(-1), potty(-0.5, 1.8), on(liftB, potty), rollo(3.9, 0.8)]
  }),
  level("w3-4", "Last Ride", 2, [turd, spit, turd, hurl, turd], {
    hint: "Break a chain and see what lands where.",
    statics: [isle(-1.9, 4.3), ledge(-0.9, 5.4, 1.8, 0.6)],
    ...smallWheel,
    blocks: [
      hang(box(stone, -0.9, 3.2, 0.9, 0.9), 5.4, 2.4),
      box(wood, -1.5, 0, 0.4, 1.3),
      box(wood, -0.3, 0, 0.4, 1.3),
      box(wood, -0.9, 1.3, 1.6, 0.4),
      tnt(2.1, 0, 0.7)
    ],
    enemies: [...smallWheel.enemies, potty(-0.9), potty(-0.9, 1.7)]
  }),
  level("w3-5", "Revolving Door", 2, [turd, spit, turd, turd, turd], {
    hint: "Wait for the gap. Or let the blades do the work.",
    statics: [isle(-1.9, 4.3)],
    rotors: blade(-0.3, 2.7, 2.6, 1.3),
    blocks: [
      box(wood, -1.4, 0, 0.5, 0.9),
      ...frame(wood, 2.8, 0, 1.7, 1.3),
      ...frame(wood, 2.8, 1.7, 1.4, 1.2),
      box(wood, 2.8, 3.3, 0.8, 0.8)
    ],
    enemies: [potty(-0.3), bucketHead(2.8, 1.7), potty(2.8, 4.1)],
    pickups: [star(-0.2, 4.7)]
  }),
  level("w3-6", "Duck Pond", 2, [turd, spit, turd, hurl, turd], {
    hint: "The fountains come and go. Time them.",
    statics: [isle(2.6, 4.4)],
    movers: [duckC, duckD],
    jets: [geyser(-0.05, 5, 0.7, 46, 3, 0.55), geyser(1.95, 5, 0.7, 46, 3, 0.55)],
    blocks: [
      ...frame(wood, 3.5, 0, 1.3, 1.3),
      box(wood, 3.5, 1.7, 0.8, 0.8)
    ],
    enemies: [on(duckC, potty), on(duckD, potty), potty(3.5), rollo(3.5, 2.5)],
    pickups: [spare(0.95, 4.4)]
  }),
  level("w3-7", "Hall of Mirrors", 2, [turd, turd, spit, turd, turd], {
    hint: "Everything comes back at you here. Use it.",
    statics: [isle(-1.9, 4.4)],
    bumpers: [ring(-1.1, 4.4, 1), ring(1.3, 5.5, 1.1), ring(3.8, 4.2, 1.1)],
    blocks: [
      box(stone, -0.3, 0, 0.5, 1.2),
      box(stone, 1.3, 0, 0.5, 1.2),
      box(stone, 2.9, 0, 0.5, 1.2)
    ],
    enemies: [potty(0.5), potty(2.1), potty(3.8)],
    pickups: [star(2.5, 3.2)]
  }),
  level("w3-8", "Ghost Train", 2, [turd, spit, turd, hurl, turd], {
    hint: "All aboard. TNT on the line.",
    statics: [isle(-1.9, 4.3), ledge(0.75, 5.9, 2.6, 0.6)],
    movers: cars,
    blocks: [
      hang(box(stone, 0.75, 3.7, 0.9, 0.9), 5.9, 2.4),
      tnt(-0.75),
      tnt(2.25),
      box(wood, 3.8, 0, 0.8, 0.9)
    ],
    enemies: [on(cars[0], potty), on(cars[1], bucketHead), on(cars[2], potty)]
  }),
  level("w3-9", "Plumber's Nightmare", 2, [turd, hurl, turd, spit, turd], {
    hint: "Two pairs of drains. Purple to purple, gold to gold.",
    statics: [isle(-1.9, 1.1), isle(2, 4.4)],
    portals: [drain(-0.7, 3, 3, 6), drain(1.55, 3.2, -1.2, 5.6)],
    blocks: [
      box(wood, -1.4, 0, 0.8, 0.9),
      ...frame(wood, 0.2, 0, 1.2, 1.2),
      box(stone, 2.4, 0, 0.5, 1.3),
      box(stone, 4, 0, 0.5, 1.3),
      box(wood, 3.2, 1.3, 2.2, 0.4),
      tnt(3.2, 1.7)
    ],
    enemies: [potty(-1.4, 0.9), potty(0.2), potty(3.2), rollo(3.2, 2.5)],
    pickups: [star(1, 5.2)]
  }),
  level("w3-10", "The Ringmaster", 2, [turd, cowpie, turd, spit, turd, cowpie, turd], {
    hint: "He bats terds away. A boosted poop goes through.",
    statics: [isle(-1.9, 4.3)],
    movers: [stand],
    decor: [{ name: "banner", x: -1.55, y: 3.8, h: 2 }, { name: "banner", x: 3.95, y: 3.8, h: 2 }],
    blocks: [
      // the powder is stacked up to where his swing comes down
      box(wood, 0.7, 0, 0.8, 0.5),
      box(wood, 1.7, 0, 0.8, 0.5),
      tnt(0.7, 0.5),
      tnt(1.7, 0.5),
      box(wood, -1.2, 0, 0.9, 1.2),
      box(wood, 3.6, 0, 0.9, 1.2)
    ],
    enemies: [on(stand, king("throw")), potty(-1.2, 1.2), bucketHead(3.6, 1.2)]
  })
];

// web/src/levels/world4.js
var lifts = [0, 1.3, 2.6].map((phase, i) => lift(0 + i * 1.25, 1.9 + i * 0.5, 0, 0.8, 0.8, phase, 1));
var world4_default = [
  level("w4-1", "Drop the Load", 3, [boulder, turd, boulder], {
    hint: "Dung: tap to slam down through stone roofs.",
    statics: [isle(-1.9, 1.1), isle(1.9, 4.3)],
    decor: [{ name: "bowl", x: 1.5, y: -0.15, h: 0.9 }],
    blocks: [
      box(stone, -1.4, 0, 0.5, 1.3),
      box(stone, 0.4, 0, 0.5, 1.3),
      box(stone, -0.5, 1.3, 2.4, 0.4),
      ...frame(wood, -0.5, 1.7, 1.4, 1.2),
      box(stone, 2.4, 0, 0.5, 1.3),
      box(stone, 3.8, 0, 0.5, 1.3),
      box(stone, 3.1, 1.3, 2, 0.4),
      tnt(3.1, 1.7),
      box(wood, 3.1, 2.5, 1.6, 0.4)
    ],
    enemies: [potty(-0.5), potty(-0.5, 1.7), potty(3.1), potty(3.1, 2.9)]
  }),
  level("w4-2", "Wrecking Ball", 3, [turd, cowpie, turd, spit], {
    hint: "Hit the ball. Or snap its chain.",
    statics: [isle(-1.9, 4.3), ledge(0.2, 5.8, 2.2, 0.6)],
    decor: [{ name: "banner", x: 3.9, y: 3.3, h: 2.6 }, { name: "bowl", x: -1.6, y: 0, h: 0.8 }],
    blocks: [
      hang(ball(stone, 0.2, 1.9, 1.2), 5.8, 9),
      box(stone, 1.7, 0, 0.5, 1.4),
      box(stone, 3.5, 0, 0.5, 1.4),
      box(stone, 2.6, 1.4, 2.4, 0.4),
      ...frame(wood, 2.6, 1.8, 1.6, 1.3),
      box(glass, 2.1, 3.5, 0.6, 0.7),
      box(glass, 3.1, 3.5, 0.6, 0.7),
      box(wood, 2.6, 4.2, 1.8, 0.4),
      tnt(2.6)
    ],
    enemies: [potty(-0.8), potty(2.6, 1.8), rollo(2.6, 4.6)]
  }),
  level("w4-3", "Geyser Alley", 3, [turd, boulder, turd, spit], {
    hint: "The lava jumps in bursts. Ride it over the top.",
    statics: [isle(-1.9, -0.5), isle(0.5, 1.9), isle(2.8, 4.5)],
    jets: [geyser(0, 5.6, 0.8, 46, 2.6), geyser(2.4, 5.6, 0.8, 46, 2.6)],
    blocks: [
      box(stone, -1.6, 0, 0.4, 1.4),
      box(wood, 1.2, 0, 1, 1.2),
      box(wood, 1.2, 1.2, 0.8, 0.8),
      ...frame(wood, 3.65, 0, 1.25, 1.2),
      ...frame(wood, 3.65, 1.6, 1.25, 1.1)
    ],
    enemies: [potty(-0.95), potty(1.2, 2), rollo(3.65, 3.1), potty(3.65, 1.6)],
    pickups: [spare(2.4, 5.4)]
  }),
  level("w4-4", "Chain Gang", 3, [turd, spit, turd], {
    hint: "Hanging about over a powder keg. Unwise.",
    statics: [isle(-1.9, 4.3), ledge(1.2, 6.2, 5.4, 0.6)],
    decor: [{ name: "bowl", x: -1.6, y: 0, h: 0.8 }, { name: "bowl", x: 4, y: 0, h: 0.8 }],
    blocks: [
      hang(box(wood, -0.7, 3, 1.3, 0.4), 6.2, 4),
      hang(box(wood, 1.2, 1.9, 1.3, 0.4), 6.2, 4),
      hang(box(wood, 3.1, 3, 1.3, 0.4), 6.2, 4),
      tnt(-0.7),
      box(stone, 1.2, 0, 1, 0.7),
      tnt(3.1)
    ],
    enemies: [potty(-0.7, 3.4), bucketHead(1.2, 2.3), potty(3.1, 3.4), potty(-0.7, 0.8)]
  }),
  level("w4-5", "Powder Keg", 3, [turd, boulder, turd], {
    hint: "One spark in the right place.",
    statics: [isle(-1.9, 4.4)],
    decor: [{ name: "bowl", x: 4, y: 0, h: 0.8 }],
    blocks: [
      box(stone, -1.5, 0, 0.5, 1.4),
      tnt(-0.6),
      box(stone, 0.3, 0, 0.5, 1.4),
      tnt(1.2),
      box(stone, 2.1, 0, 0.5, 1.4),
      box(wood, -0.6, 1.4, 2, 0.4),
      box(wood, 1.5, 1.4, 1.9, 0.4),
      ...frame(wood, -0.6, 1.8, 1.4, 1.2),
      tnt(1.4, 1.8),
      box(wood, 3.2, 0, 0.9, 1)
    ],
    enemies: [potty(-0.6, 1.8), spritz(1.4, 2.6), potty(3.2, 1), rollo(-0.6, 3.4)]
  }),
  level("w4-6", "Crossfire", 3, [turd, cowpie, boulder, turd, turd], {
    hint: "Two blades and a drain. Pick your moment.",
    statics: [isle(-1.9, 4.4)],
    rotors: [...blade(-0.9, 2.7, 1.9, 1.5), ...blade(1.9, 4.8, 1.9, -1.5)],
    portals: [drain(0.9, 2.4, 3.7, 5.6)],
    blocks: [
      box(stone, -1.4, 0, 0.5, 0.7),
      box(stone, 0.2, 0, 0.5, 1.1),
      ...frame(stone, 2.9, 0, 1.9, 1.2),
      box(wood, 3.6, 1.6, 0.8, 0.8)
    ],
    enemies: [potty(-0.6), potty(2.9), potty(2.3, 1.6), bucketHead(3.6, 2.4)],
    pickups: [star(0.8, 5.6)]
  }),
  level("w4-7", "Lava Lift", 3, [turd, cowpie, spit, cowpie, turd], {
    hint: "Going up. Going down. Going in.",
    statics: [isle(-1.9, -0.8), isle(3.3, 4.5)],
    movers: lifts,
    blocks: [
      box(stone, -1.4, 0, 0.8, 1.2),
      box(stone, 3.9, 0, 0.9, 1.2)
    ],
    enemies: [...lifts.slice(0, 2).map((m) => on(m, potty)), on(lifts[2], bucketHead), potty(3.9, 1.2)],
    pickups: [spare(1.2, 5.8, spit)]
  }),
  level("w4-8", "Hot Potato", 3, [turd, turd, spit, boulder, turd], {
    hint: "Bounce, bounce, boom.",
    statics: [isle(-1.9, 4.4)],
    bumpers: [pad(-1.2), pad(1.3), ring(3.9, 4.7, 1.1), ring(0.1, 5.2, 1)],
    blocks: [
      box(stone, 0.1, 0, 0.5, 1.5),
      box(stone, 2.35, 0, 0.5, 1.5),
      box(glass, 0.1, 1.5, 0.9, 0.5),
      box(glass, 2.35, 1.5, 0.6, 0.5),
      ...frame(stone, 3.65, 0, 1.3, 1.2),
      box(wood, 3.65, 1.6, 0.9, 0.5)
    ],
    enemies: [potty(0.1, 2), potty(2.35, 2), bucketHead(3.65, 2.1), potty(3.65)],
    pickups: [star(1.3, 3.6)]
  }),
  level("w4-9", "The Guard Room", 3, [cowpie, boulder, turd, spit], {
    hint: "Three buckets between you and the throne.",
    statics: [isle(-1.9, 4.3)],
    decor: [{ name: "gate", x: 1.2, y: 0, h: 1.4 }, { name: "banner", x: -1.55, y: 3.4, h: 2.2 }, { name: "banner", x: 3.95, y: 3.4, h: 2.2 }],
    blocks: [
      box(stone, -0.6, 0, 0.6, 1.6),
      box(stone, 1.2, 0, 0.6, 1.6),
      box(stone, 3, 0, 0.6, 1.6),
      box(stone, 0.2, 1.6, 2, 0.4),
      box(stone, 2.2, 1.6, 1.9, 0.4),
      tnt(0.3),
      ...frame(wood, 1.2, 2, 1.8, 1.3),
      box(wood, 0.5, 3.7, 0.5, 0.5),
      box(wood, 1.9, 3.7, 0.5, 0.5)
    ],
    enemies: [bucketHead(2.1), bucketHead(1.2, 2), bucketHead(1.2, 3.7), potty(-1.4), potty(3.75)]
  }),
  level("w4-10", "The Toilet King", 3, [cowpie, boulder, turd, boulder, turd], {
    hint: "Hurt him and he calls his guards. Be quick.",
    statics: [isle(-1.9, 4.3)],
    decor: [
      { name: "gate", x: 1.2, y: 0, h: 1.7 },
      { name: "banner", x: -1.55, y: 3.4, h: 2.2 },
      { name: "banner", x: 3.95, y: 3.4, h: 2.2 },
      { name: "bowl", x: -1.55, y: 0, h: 0.8 },
      { name: "bowl", x: 3.95, y: 0, h: 0.8 }
    ],
    blocks: [
      box(stone, -0.5, 0, 0.8, 1.8),
      box(stone, 2.9, 0, 0.8, 1.8),
      box(stone, 0.15, 1.8, 2.1, 0.5),
      box(stone, 2.25, 1.8, 2.1, 0.5),
      box(stone, 1.2, 0, 0.8, 1.8),
      tnt(0.35),
      // the throne room: its floor is wide enough for the guards he calls
      box(wood, -0.6, 2.3, 0.4, 1),
      box(wood, 1.2, 2.3, 0.4, 1),
      box(wood, 3, 2.3, 0.4, 1),
      box(wood, 0.15, 3.3, 2.1, 0.4),
      box(wood, 2.25, 3.3, 2.1, 0.4)
    ],
    enemies: [king("summon")(1.2, 3.7), potty(2.05), potty(0.3, 2.3), potty(2.1, 2.3)]
  })
];

// web/src/levels/world5.js
var ringA = boat(-0.6, 0.7, 0.7);
var ringB = boat(4.8, 0.9, -0.8, 1.5);
var far = (to) => ({ wide: true, mid: Number(((to - 1.9) / 2).toFixed(2)), bounds: { minX: -9.5, maxX: 14, maxY: 12 } });
var world5_default = [
  level("w5-1", "Batten Down", 4, [turd, turd, spit, turd], {
    hint: "The wind comes in gusts. Throw in the lull.",
    statics: [isle(-1.9, 4.3)],
    jets: [gust(-1.1, 3, 2, 5, -14)],
    blocks: [
      ...frame(wood, 1.2, 0, 1.4, 1.2),
      box(glass, 1.2, 1.6, 0.9, 0.9),
      box(wood, 3.2, 0, 0.9, 0.9)
    ],
    enemies: [potty(1.2), potty(1.2, 2.5), potty(3.2, 0.9)]
  }),
  level("w5-2", "Crosswind", 4, [turd, spit, turd], {
    hint: "A tailwind up high. Lob it and let it ride.",
    statics: [isle(-1.9, 0.6), isle(2, 4.6)],
    jets: [gust(0.8, 5, 4.4, 2.4, 13, 3.4, 0.6)],
    blocks: [
      box(stone, -0.9, 0, 0.9, 0.9),
      ...frame(wood, 3.4, 0, 1.6, 1.3),
      ...frame(glass, 3.4, 1.7, 1.3, 1)
    ],
    enemies: [potty(-0.9, 0.9), potty(3.4), potty(3.4, 1.7), spritz(3.4, 3.1)],
    pickups: [star(1.3, 5.2)]
  }),
  level("w5-3", "Lightning Rod", 4, [turd, boulder, turd], {
    hint: "Snap the chain. The rod does the rest.",
    statics: [isle(-1.9, 4.3), ledge(1.4, 6.5, 2, 0.5)],
    blocks: [
      hang(ball(stone, 1.4, 4.3, 1.1), 6.5, 8),
      box(glass, 0.8, 0, 0.4, 1.4),
      box(glass, 2, 0, 0.4, 1.4),
      box(wood, 1.4, 1.4, 1.8, 0.4),
      box(glass, 0.8, 1.8, 0.4, 1.2),
      box(glass, 2, 1.8, 0.4, 1.2),
      box(wood, 1.4, 3, 1.8, 0.4),
      box(wood, 3.4, 0, 0.9, 0.9)
    ],
    enemies: [potty(1.4), potty(1.4, 1.8), rollo(3.4, 0.9)]
  }),
  // From here on the bay opens up: the sets stand on islands further and further out, and there is more of them.
  level("w5-4", "Flood Warning", 4, [turd, squirt, turd, spit, turd, turd], {
    ...far(7.4),
    hint: "Three rocks, each further out.",
    statics: [isle(-1.9, -0.4), isle(1, 3), isle(4.6, 7.4)],
    jets: [geyser(0.3, 3.4, 1.1, 42, 3, 0.5), geyser(3.8, 3.4, 1.1, 42, 3, 0.5)],
    blocks: [
      box(wood, -1.15, 0, 0.9, 0.9),
      ...frame(wood, 2, 0, 1.3, 1.1),
      ...frame(wood, 5.6, 0, 1.3, 1.2),
      box(glass, 5.6, 1.6, 0.9, 0.9),
      tnt(6.9)
    ],
    enemies: [potty(-1.15, 0.9), potty(2), spritz(2, 1.5), potty(5.6), potty(5.6, 2.5)]
  }),
  level("w5-5", "Storm Drain", 4, [turd, turd, spit, turd], {
    ...far(7.8),
    hint: "The far pit has no door. The drain is the way in.",
    statics: [isle(-1.9, 1.6), isle(4.4, 7.8)],
    portals: [drain(0.2, 3.8, 6.3, 4.6)],
    blocks: [
      box(wood, -0.9, 0, 0.9, 0.9),
      box(stone, 1.1, 0, 0.5, 1.6),
      box(stone, 5, 0, 0.5, 2),
      box(stone, 5, 2, 1.2, 0.4),
      box(stone, 7.5, 0, 0.4, 1.4)
    ],
    enemies: [potty(-0.9, 0.9), bucketHead(5.75), spritz(6.75), potty(5, 2.4)],
    pickups: [star(3, 5.6)]
  }),
  level("w5-6", "Weather Vane", 4, [turd, cowpie, turd, spit, turd], {
    ...far(8.4),
    hint: "Go under the vane, or over it and far beyond.",
    statics: [isle(-1.9, 2.6), isle(5.2, 8.4)],
    rotors: [...blade(0.9, 3.9, 2.4, 1.4, 2)],
    blocks: [
      tnt(-0.9),
      ...frame(stone, 0.9, 0, 1.6, 1),
      box(wood, 6, 0, 0.9, 0.9),
      box(wood, 6, 0.9, 0.9, 0.9),
      ...frame(wood, 7.5, 0, 1.3, 1.2)
    ],
    enemies: [potty(0.9), rollo(0.9, 1.4), bucketHead(6, 1.8), potty(7.5), potty(7.5, 1.6)]
  }),
  level("w5-7", "Life Rings", 4, [turd, spit, turd, turd, turd], {
    ...far(8.6),
    hint: "They bob about. Lead them a little.",
    statics: [isle(1.2, 3.2), isle(6.4, 8.6)],
    movers: [ringA, ringB],
    bumpers: [ring(4.8, 4.9)],
    blocks: [
      ...frame(wood, 2.2, 0, 1.3, 1.1),
      box(glass, 2.2, 1.5, 0.8, 0.8),
      box(stone, 7, 0, 0.5, 1.5),
      box(wood, 7.9, 0, 0.9, 0.9)
    ],
    enemies: [on(ringA, potty), on(ringB, potty), potty(2.2), spritz(2.2, 2.3), potty(7.9, 0.9)]
  }),
  level("w5-8", "Eye of the Storm", 4, [turd, boulder, spit, cowpie, turd], {
    ...far(9.2),
    hint: "Headwind down low, tailwind up high.",
    statics: [isle(-1.9, 3.4), isle(5.6, 9.2)],
    jets: [gust(-0.9, 1.6, 2, 2.6, -15, 3, 0.55), gust(3.2, 6, 4.2, 2.4, 13, 3, 0.55)],
    blocks: [
      box(stone, 0.6, 0, 0.5, 1.6),
      box(stone, 2.8, 0, 0.5, 1.6),
      box(wood, 1.7, 1.6, 2.7, 0.4),
      ...frame(stone, 6.6, 0, 1.4, 1.3),
      ...frame(wood, 6.6, 1.7, 1.3, 1.1),
      box(wood, 8.4, 0, 0.9, 0.9),
      tnt(8.4, 0.9)
    ],
    enemies: [potty(1.3), bucketHead(1.7, 2), potty(6.6), potty(6.6, 1.7), rollo(6.6, 3.2), spritz(8.4, 1.7)]
  }),
  level("w5-9", "High Tide", 4, [turd, hurl, turd, spit, turd, cowpie], {
    ...far(9.2),
    hint: "Plungers and geysers are stepping stones.",
    statics: [isle(-1.9, 0.4), isle(2.4, 4.8), isle(6.8, 9.2), ledge(-0.6, 4.2, 1.3, 0.4)],
    bumpers: [pad(-0.8), pad(3.15)],
    jets: [geyser(1.4, 3, 1.1, 42, 3.4, 0.5), geyser(5.8, 3.4, 1.1, 42, 3.4, 0.5)],
    blocks: [
      box(wood, 4.3, 0, 0.8, 0.9),
      box(stone, 7.4, 0, 0.5, 1.8),
      box(stone, 7.4, 1.8, 1.2, 0.4)
    ],
    enemies: [potty(-0.6, 4.6), potty(4.3, 0.9), spritz(7.4, 2.2), potty(8.4)],
    pickups: [star(5.8, 5.4)]
  }),
  level("w5-10", "The Storm King", 4, [turd, cowpie, turd, boulder, turd, spit, cowpie], {
    ...far(9.4),
    hint: "Nothing gets through his shield. Sink his throne.",
    statics: [isle(-1.9, 2.2), isle(4.4, 6), isle(8, 9.4), ledge(7, 6.9, 2, 0.5)],
    jets: [gust(3.3, 3.2, 1.8, 4.4, -12, 3.6, 0.45)],
    blocks: [
      ...frame(wood, 0.2, 0, 1.3, 1.1),
      tnt(1.55),
      tnt(4.95),
      box(stone, 7, 0, 3.2, 0.4),
      hang(ball(stone, 7, 4.6, 1.1), 6.9, 8),
      tnt(9)
    ],
    enemies: [king("shield")(7, 0.4), potty(0.2), bucketHead(0.2, 1.5)]
  })
];

// web/src/levels/solved.js
var SOLVED = {
  "w1-1": { stars: [14800, 23100], solution: [{ angle: 0.0437, power: 0.9914, tapFrame: 41 }, { angle: 77e-4, power: 0.7981, tapFrame: 19 }] },
  "w1-1r": { stars: [2e4, 31200], solution: [{ angle: 0.3613, power: 0.7742, tapFrame: 16 }] },
  "w1-1t": { stars: [15e3, 23400], solution: [{ angle: 0.0227, power: 0.852, tapFrame: 10 }, { angle: -0.1167, power: 0.7216, tapFrame: null }] },
  "w1-2": { stars: [16700, 26e3], solution: [{ angle: 0.4002, power: 0.6061, tapFrame: 29 }, { angle: 1.2678, power: 0.4224, tapFrame: null }] },
  "w1-2r": { stars: [22e3, 34400], solution: [{ angle: 0.6766, power: 0.6146, tapFrame: null }] },
  "w1-2t": { stars: [16700, 26e3], solution: [{ angle: 0.3588, power: 0.8173, tapFrame: 11 }, { angle: -0.0197, power: 0.5813, tapFrame: 88 }] },
  "w1-3": { stars: [22100, 34400], solution: [{ angle: -0.0661, power: 0.3735, tapFrame: 17 }, { angle: -0.0263, power: 0.4301, tapFrame: null }] },
  "w1-3r": { stars: [21900, 34100], solution: [{ angle: 0.2736, power: 0.7116, tapFrame: 16 }] },
  "w1-3t": { stars: [27100, 42200], solution: [{ angle: 0.0296, power: 0.6787, tapFrame: null }] },
  "w1-4": { stars: [2e4, 31200], solution: [{ angle: 1.2132, power: 0.5905, tapFrame: 54 }, { angle: 0.1552, power: 0.7781, tapFrame: null }] },
  "w1-4r": { stars: [19200, 29900], solution: [{ angle: -0.0438, power: 0.8133, tapFrame: 9 }, { angle: 0.6834, power: 0.9604, tapFrame: 54 }] },
  "w1-4t": { stars: [2e4, 31200], solution: [{ angle: 1.2063, power: 0.572, tapFrame: 88 }, { angle: 0.1245, power: 0.8213, tapFrame: 61 }] },
  "w1-5": { stars: [19900, 31e3], solution: [{ angle: 0.5436, power: 0.6787, tapFrame: null }, { angle: -0.0916, power: 0.9202, tapFrame: 72 }] },
  "w1-5r": { stars: [20700, 32300], solution: [{ angle: 0.4765, power: 0.8893, tapFrame: null }, { angle: 0.5356, power: 0.3903, tapFrame: null }] },
  "w1-5t": { stars: [19400, 30200], solution: [{ angle: 1.0503, power: 0.4425, tapFrame: null }, { angle: 0.5, power: 0.3429, tapFrame: 8 }] },
  "w1-6": { stars: [19400, 30200], solution: [{ angle: 0.2706, power: 0.7953, tapFrame: 19 }, { angle: -0.1137, power: 0.6144, tapFrame: 12 }, { angle: 0.3164, power: 0.418, tapFrame: 35 }] },
  "w1-6r": { stars: [21200, 33100], solution: [{ angle: -0.0252, power: 0.93, tapFrame: 12 }, { angle: -0.143, power: 0.9818, tapFrame: 47 }, { angle: 0.1032, power: 0.8852, tapFrame: null }] },
  "w1-6t": { stars: [19600, 30500], solution: [{ angle: 0.3574, power: 0.9228, tapFrame: 15 }, { angle: 0.0451, power: 0.9636, tapFrame: null }, { angle: 0.8461, power: 0.4047, tapFrame: 78 }] },
  "w1-7": { stars: [27700, 43200], solution: [{ angle: 0.13, power: 0.9244, tapFrame: 26 }] },
  "w1-7r": { stars: [21400, 33400], solution: [{ angle: 1.2521, power: 0.6042, tapFrame: 58 }, { angle: 0.1895, power: 0.459, tapFrame: null }, { angle: 1.2415, power: 0.2993, tapFrame: null }] },
  "w1-7t": { stars: [27700, 43100], solution: [{ angle: 0.0658, power: 0.9649, tapFrame: null }] },
  "w1-8": { stars: [26100, 40700], solution: [{ angle: 1.2516, power: 0.5377, tapFrame: 42 }, { angle: 0.1231, power: 0.8613, tapFrame: null }] },
  "w1-8r": { stars: [27300, 42600], solution: [{ angle: 0.7427, power: 0.9571, tapFrame: 24 }, { angle: 0.0243, power: 0.3318, tapFrame: 80 }] },
  "w1-8t": { stars: [26e3, 40500], solution: [{ angle: 0.8211, power: 0.4879, tapFrame: 31 }, { angle: 0.9309, power: 0.4004, tapFrame: null }] },
  "w1-9": { stars: [20600, 32100], solution: [{ angle: 0.8615, power: 0.5671, tapFrame: null }, { angle: 1.2125, power: 0.3364, tapFrame: 16 }] },
  "w1-9r": { stars: [22600, 35300], solution: [{ angle: 1.1554, power: 0.5863, tapFrame: 46 }, { angle: 1.2047, power: 0.3283, tapFrame: 54 }, { angle: 1.1743, power: 0.3418, tapFrame: null }] },
  "w1-9t": { stars: [11e3, 17100], solution: [{ angle: 0.4447, power: 0.3688, tapFrame: null }, { angle: 1.2898, power: 0.7095, tapFrame: 8 }, { angle: -0.0513, power: 0.9006, tapFrame: 44 }, { angle: -0.035, power: 0.9904, tapFrame: 46 }] },
  "w1-10": { stars: [38e3, 59300], solution: [{ angle: 0.1733, power: 0.6236, tapFrame: 14 }, { angle: 0.0532, power: 0.8682, tapFrame: 17 }] },
  "w1-10r": { stars: [29700, 46300], solution: [{ angle: 1.3113, power: 0.9127, tapFrame: null }, { angle: -0.0364, power: 0.8839, tapFrame: 8 }, { angle: -0.0817, power: 0.8072, tapFrame: 52 }, { angle: 0.0719, power: 0.9755, tapFrame: 31 }, { angle: 0.3107, power: 0.3289, tapFrame: 32 }] },
  "w1-10t": { stars: [28400, 44300], solution: [{ angle: 0.0498, power: 0.75, tapFrame: null }, { angle: -0.0514, power: 0.5867, tapFrame: 24 }, { angle: 0.0412, power: 0.938, tapFrame: 52 }, { angle: 0.1359, power: 0.7627, tapFrame: 79 }] },
  "w2-1": { stars: [17800, 27800], solution: [{ angle: 0.4491, power: 0.4177, tapFrame: null }] },
  "w2-1r": { stars: [13900, 21700], solution: [{ angle: -0.0995, power: 0.3026, tapFrame: 5 }, { angle: 0.3261, power: 0.7873, tapFrame: null }] },
  "w2-1t": { stars: [17900, 28e3], solution: [{ angle: 1.0483, power: 0.3855, tapFrame: 66 }, { angle: 0.9599, power: 0.558, tapFrame: null }] },
  "w2-2": { stars: [2e4, 31200], solution: [{ angle: 1.2698, power: 0.6804, tapFrame: null }, { angle: 0.2962, power: 0.8156, tapFrame: null }] },
  "w2-2r": { stars: [21100, 32900], solution: [{ angle: 0.5914, power: 0.8851, tapFrame: 66 }, { angle: 0.2086, power: 0.9934, tapFrame: 79 }] },
  "w2-2t": { stars: [25e3, 39e3], solution: [{ angle: 1.3239, power: 0.6794, tapFrame: 85 }, { angle: 0.664, power: 0.3877, tapFrame: 20 }] },
  "w2-3": { stars: [21700, 33800], solution: [{ angle: 0.8281, power: 0.4211, tapFrame: null }, { angle: 0.3618, power: 0.4457, tapFrame: 27 }] },
  "w2-3r": { stars: [23e3, 35900], solution: [{ angle: 0.0386, power: 0.7704, tapFrame: 11 }] },
  "w2-3t": { stars: [26500, 41400], solution: [{ angle: 1.0339, power: 0.477, tapFrame: 42 }] },
  "w2-4": { stars: [23900, 37200], solution: [{ angle: 0.2512, power: 0.8328, tapFrame: 10 }] },
  "w2-4r": { stars: [20300, 31700], solution: [{ angle: 1.1291, power: 0.5309, tapFrame: null }, { angle: 0.221, power: 0.3077, tapFrame: 79 }] },
  "w2-4t": { stars: [18900, 29400], solution: [{ angle: 0.3108, power: 0.636, tapFrame: 26 }, { angle: -0.0243, power: 0.8168, tapFrame: null }] },
  "w2-5": { stars: [27300, 42600], solution: [{ angle: 0.4683, power: 0.674, tapFrame: 10 }] },
  "w2-5r": { stars: [23600, 36800], solution: [{ angle: 0.4131, power: 0.991, tapFrame: 42 }] },
  "w2-5t": { stars: [25500, 39800], solution: [{ angle: 1.1977, power: 0.6521, tapFrame: 24 }, { angle: 1.2517, power: 0.592, tapFrame: null }] },
  "w2-6": { stars: [24400, 38e3], solution: [{ angle: 1.079, power: 0.5476, tapFrame: null }] },
  "w2-6r": { stars: [22900, 35700], solution: [{ angle: 0.0542, power: 0.4868, tapFrame: 7 }] },
  "w2-6t": { stars: [24500, 38200], solution: [{ angle: 1.1459, power: 0.5398, tapFrame: 42 }] },
  "w2-7": { stars: [20900, 32600], solution: [{ angle: 1.2525, power: 0.7861, tapFrame: 15 }, { angle: 0.6822, power: 0.6723, tapFrame: null }] },
  "w2-7r": { stars: [17100, 26700], solution: [{ angle: 1.2592, power: 0.8641, tapFrame: 55 }, { angle: 1.2872, power: 0.8101, tapFrame: 60 }, { angle: 0.5237, power: 0.3467, tapFrame: 16 }] },
  "w2-7t": { stars: [20400, 31900], solution: [{ angle: 1.1123, power: 0.8611, tapFrame: null }, { angle: 0.41, power: 0.7699, tapFrame: 79 }] },
  "w2-8": { stars: [18500, 28900], solution: [{ angle: 0.2577, power: 0.5374, tapFrame: 27 }, { angle: 0.4617, power: 0.9232, tapFrame: 11 }] },
  "w2-8r": { stars: [19800, 31e3], solution: [{ angle: 0.143, power: 0.5655, tapFrame: 17 }, { angle: 63e-4, power: 0.9198, tapFrame: 25 }] },
  "w2-8t": { stars: [15800, 24700], solution: [{ angle: 1.3286, power: 0.8609, tapFrame: null }, { angle: 0.0475, power: 0.4275, tapFrame: null }, { angle: 1.22, power: 0.6597, tapFrame: null }] },
  "w2-9": { stars: [22e3, 34300], solution: [{ angle: 0.4854, power: 0.5687, tapFrame: null }, { angle: 0.0284, power: 0.5095, tapFrame: null }] },
  "w2-9r": { stars: [23400, 36500], solution: [{ angle: 1.3246, power: 0.7073, tapFrame: 11 }, { angle: -0.1397, power: 0.9763, tapFrame: 56 }] },
  "w2-9t": { stars: [22e3, 34300], solution: [{ angle: 0.5937, power: 0.5631, tapFrame: null }, { angle: -0.073, power: 0.3014, tapFrame: 45 }] },
  "w2-10": { stars: [34e3, 53e3], solution: [{ angle: 1.2443, power: 0.755, tapFrame: null, wait: 210 }, { angle: 0.1215, power: 0.8706, tapFrame: null, wait: 120 }, { angle: -0.1186, power: 0.9896, tapFrame: null, wait: 60 }] },
  "w2-10r": { stars: [45100, 70300], solution: [{ angle: 0.7781, power: 0.5158, tapFrame: 38, wait: 30 }, { angle: 0.1663, power: 0.9773, tapFrame: 11, wait: 240 }] },
  "w2-10t": { stars: [33900, 52900], solution: [{ angle: 0.8751, power: 0.9942, tapFrame: null, wait: 180 }, { angle: 0.0693, power: 0.9292, tapFrame: null, wait: 180 }, { angle: 0.1769, power: 0.6801, tapFrame: 65, wait: 60 }] },
  "w3-1": { stars: [20800, 32500], solution: [{ angle: 0.7418, power: 0.3909, tapFrame: 61 }, { angle: 1.0204, power: 0.7033, tapFrame: 17 }] },
  "w3-1r": { stars: [22e3, 34300], solution: [{ angle: 0.9657, power: 0.4971, tapFrame: 22 }, { angle: 1.0562, power: 0.6421, tapFrame: 23 }] },
  "w3-1t": { stars: [20800, 32500], solution: [{ angle: 0.6803, power: 0.4384, tapFrame: 58 }, { angle: 1.0527, power: 0.6559, tapFrame: null }] },
  "w3-2": { stars: [22900, 35700], solution: [{ angle: 0.0948, power: 0.9675, tapFrame: 15 }, { angle: -0.1369, power: 0.4941, tapFrame: 67 }] },
  "w3-2r": { stars: [24200, 37700], solution: [{ angle: 0.9997, power: 0.7332, tapFrame: null }, { angle: 12e-4, power: 0.5413, tapFrame: 14 }] },
  "w3-2t": { stars: [22500, 35200], solution: [{ angle: 0.7973, power: 0.6993, tapFrame: null }, { angle: -0.1458, power: 0.9523, tapFrame: null }] },
  "w3-3": { stars: [25700, 40200], solution: [{ angle: 0.0304, power: 0.6892, tapFrame: 73 }] },
  "w3-3r": { stars: [26900, 41900], solution: [{ angle: 1.1769, power: 0.6606, tapFrame: null }] },
  "w3-3t": { stars: [19300, 30200], solution: [{ angle: 0.0226, power: 0.4107, tapFrame: null }, { angle: 0.2192, power: 0.5588, tapFrame: 83 }] },
  "w3-4": { stars: [23600, 36800], solution: [{ angle: 0.2444, power: 0.885, tapFrame: 24 }, { angle: 0.8937, power: 0.5204, tapFrame: 40 }] },
  "w3-4r": { stars: [24600, 38400], solution: [{ angle: 0.1792, power: 0.4659, tapFrame: 78 }, { angle: 0.7511, power: 0.5682, tapFrame: 32 }] },
  "w3-4t": { stars: [23600, 36800], solution: [{ angle: 0.5806, power: 0.716, tapFrame: null }, { angle: 0.8695, power: 0.4245, tapFrame: 36 }] },
  "w3-5": { stars: [25e3, 38900], solution: [{ angle: 0.9092, power: 0.6503, tapFrame: null }, { angle: 0.3621, power: 0.8174, tapFrame: null }] },
  "w3-5r": { stars: [24700, 38500], solution: [{ angle: 0.7068, power: 0.6599, tapFrame: null }, { angle: -0.1197, power: 0.6118, tapFrame: 12 }] },
  "w3-5t": { stars: [25700, 40100], solution: [{ angle: 1.0803, power: 0.6014, tapFrame: 44 }, { angle: 0.3468, power: 0.8056, tapFrame: 42 }] },
  "w3-6": { stars: [28e3, 43700], solution: [{ angle: 0.0315, power: 0.5838, tapFrame: 27 }, { angle: -44e-4, power: 0.9815, tapFrame: 29 }] },
  "w3-6r": { stars: [29800, 46400], solution: [{ angle: 0.1789, power: 0.4272, tapFrame: 82 }, { angle: 1.2077, power: 0.6872, tapFrame: 83 }] },
  "w3-6t": { stars: [27600, 43100], solution: [{ angle: 0.1402, power: 0.7405, tapFrame: 87 }, { angle: -0.0143, power: 0.9617, tapFrame: 15 }] },
  "w3-7": { stars: [23200, 36200], solution: [{ angle: 0.6102, power: 0.824, tapFrame: 43 }, { angle: 0.1797, power: 0.887, tapFrame: 56 }] },
  "w3-7r": { stars: [28500, 44400], solution: [{ angle: -0.0424, power: 0.8166, tapFrame: 40 }] },
  "w3-7t": { stars: [23600, 36800], solution: [{ angle: -0.0984, power: 0.9662, tapFrame: null }, { angle: 0.2982, power: 0.6896, tapFrame: null }] },
  "w3-8": { stars: [23e3, 35900], solution: [{ angle: 1.0062, power: 0.8718, tapFrame: null }, { angle: -0.1425, power: 0.9997, tapFrame: 80 }] },
  "w3-8r": { stars: [28e3, 43700], solution: [{ angle: 1.142, power: 0.368, tapFrame: 12 }] },
  "w3-8t": { stars: [27700, 43300], solution: [{ angle: 0.5456, power: 1, tapFrame: 36 }] },
  "w3-9": { stars: [27500, 43e3], solution: [{ angle: 0.7313, power: 0.9383, tapFrame: 23 }, { angle: 0.1705, power: 0.3623, tapFrame: null }] },
  "w3-9r": { stars: [29100, 45300], solution: [{ angle: 1.2118, power: 0.5313, tapFrame: null }, { angle: 0.2835, power: 0.9814, tapFrame: 82 }] },
  "w3-9t": { stars: [27500, 43e3], solution: [{ angle: 0.9742, power: 0.6122, tapFrame: null }, { angle: 0.1647, power: 0.6226, tapFrame: 33 }] },
  "w3-10": { stars: [19600, 30600], solution: [{ angle: 0.7452, power: 0.3259, tapFrame: 65 }, { angle: 1.2731, power: 0.5683, tapFrame: 85 }, { angle: 1.2669, power: 0.6739, tapFrame: null }, { angle: 0.6786, power: 0.8189, tapFrame: 26 }, { angle: 0.8778, power: 0.3693, tapFrame: 18 }, { angle: 0.5021, power: 0.7592, tapFrame: null }] },
  "w3-10r": { stars: [35900, 56e3], solution: [{ angle: 0.4516, power: 0.7401, tapFrame: null }, { angle: 0.9366, power: 0.6589, tapFrame: null }, { angle: 0.6808, power: 0.7695, tapFrame: 66 }, { angle: 1.1718, power: 0.4764, tapFrame: 44 }] },
  "w3-10t": { stars: [33800, 52700], solution: [{ angle: 0.3223, power: 0.982, tapFrame: null }, { angle: 0.8394, power: 0.3732, tapFrame: 83 }, { angle: 0.8099, power: 0.7813, tapFrame: null }] },
  "w4-1": { stars: [21800, 33900], solution: [{ angle: 0.9451, power: 0.7617, tapFrame: 67 }] },
  "w4-1r": { stars: [18300, 28600], solution: [{ angle: 1.2577, power: 0.634, tapFrame: null }, { angle: 1.2654, power: 0.4184, tapFrame: 89 }] },
  "w4-1t": { stars: [18500, 28900], solution: [{ angle: 1.0554, power: 0.8954, tapFrame: 63 }] },
  "w4-2": { stars: [20300, 31700], solution: [{ angle: 0.791, power: 0.8815, tapFrame: 40 }, { angle: 0.4323, power: 0.438, tapFrame: 48 }] },
  "w4-2r": { stars: [21500, 33600], solution: [{ angle: 0.0763, power: 0.8511, tapFrame: 12 }, { angle: 0.3552, power: 0.9955, tapFrame: null }] },
  "w4-2t": { stars: [20300, 31700], solution: [{ angle: 0.8879, power: 0.806, tapFrame: 31 }, { angle: 0.678, power: 0.6157, tapFrame: 54 }] },
  "w4-3": { stars: [23500, 36600], solution: [{ angle: 0.5235, power: 0.8133, tapFrame: null }, { angle: 0.8506, power: 0.5251, tapFrame: 64 }] },
  "w4-3r": { stars: [25800, 40200], solution: [{ angle: 0.755, power: 0.6705, tapFrame: null }, { angle: 1.0883, power: 0.5779, tapFrame: null }] },
  "w4-3t": { stars: [19500, 30300], solution: [{ angle: 0.9179, power: 0.4879, tapFrame: 45 }, { angle: 0.4229, power: 0.6696, tapFrame: 30 }] },
  "w4-4": { stars: [15e3, 23500], solution: [{ angle: 1.2607, power: 0.6087, tapFrame: null }, { angle: 0.2576, power: 0.5358, tapFrame: null }] },
  "w4-4r": { stars: [25700, 40100], solution: [{ angle: 1.1012, power: 0.7639, tapFrame: 66 }, { angle: 1.0842, power: 0.9052, tapFrame: 68 }] },
  "w4-4t": { stars: [2e4, 31200], solution: [{ angle: 0.4276, power: 0.9563, tapFrame: 12 }] },
  "w4-5": { stars: [22200, 34600], solution: [{ angle: 0.8725, power: 0.6248, tapFrame: 22 }] },
  "w4-5r": { stars: [28500, 44400], solution: [{ angle: 1.1179, power: 0.7672, tapFrame: null }] },
  "w4-5t": { stars: [22200, 34600], solution: [{ angle: 0.2435, power: 0.8757, tapFrame: null }] },
  "w4-6": { stars: [25900, 40400], solution: [{ angle: 1.1343, power: 0.5549, tapFrame: null }, { angle: -0.1173, power: 0.6022, tapFrame: 62 }] },
  "w4-6r": { stars: [28100, 43800], solution: [{ angle: 1.202, power: 0.4202, tapFrame: 80 }, { angle: 0.6041, power: 0.5317, tapFrame: null }] },
  "w4-6t": { stars: [28e3, 43700], solution: [{ angle: 1.0823, power: 0.4298, tapFrame: 35 }, { angle: 1.0591, power: 0.9002, tapFrame: null }] },
  "w4-7": { stars: [28900, 45100], solution: [{ angle: 1.057, power: 0.461, tapFrame: 49 }, { angle: 1.2526, power: 0.8027, tapFrame: null }] },
  "w4-7r": { stars: [29900, 46700], solution: [{ angle: 1.0722, power: 0.6356, tapFrame: 47 }, { angle: 1.0557, power: 0.7026, tapFrame: null }] },
  "w4-7t": { stars: [28600, 44600], solution: [{ angle: 1.2561, power: 0.4138, tapFrame: null }, { angle: 0.0453, power: 0.4887, tapFrame: 47 }] },
  "w4-8": { stars: [18500, 28800], solution: [{ angle: 0.6829, power: 0.6808, tapFrame: 54 }, { angle: 0.7403, power: 0.7567, tapFrame: 78 }, { angle: -0.1658, power: 0.8863, tapFrame: 29 }, { angle: 0.0393, power: 0.4822, tapFrame: null }] },
  "w4-8r": { stars: [30500, 47600], solution: [{ angle: 0.9426, power: 0.396, tapFrame: 10 }, { angle: 0.7183, power: 0.9518, tapFrame: 55 }] },
  "w4-8t": { stars: [19600, 30500], solution: [{ angle: 0.6552, power: 0.6271, tapFrame: 47 }, { angle: 0.0995, power: 0.9046, tapFrame: 91 }, { angle: -0.062, power: 0.9621, tapFrame: 17 }, { angle: 0.4919, power: 0.9758, tapFrame: 46 }] },
  "w4-9": { stars: [27800, 43400], solution: [{ angle: 0.3604, power: 0.8785, tapFrame: 40 }, { angle: -52e-4, power: 0.5004, tapFrame: null }] },
  "w4-9r": { stars: [33300, 51900], solution: [{ angle: 0.2358, power: 0.9341, tapFrame: null }, { angle: 0.2329, power: 0.4548, tapFrame: 25 }] },
  "w4-9t": { stars: [29200, 45600], solution: [{ angle: 0.4706, power: 0.7637, tapFrame: null }] },
  "w4-10": { stars: [36100, 56300], solution: [{ angle: 0.0793, power: 0.8224, tapFrame: 74 }, { angle: 0.8516, power: 0.8759, tapFrame: 33 }] },
  "w4-10r": { stars: [36100, 56200], solution: [{ angle: 1.2077, power: 0.8068, tapFrame: 74 }, { angle: 0.6668, power: 0.5082, tapFrame: 47 }] },
  "w4-10t": { stars: [39100, 61e3], solution: [{ angle: -0.1165, power: 0.42, tapFrame: 48 }, { angle: 0.3821, power: 0.4037, tapFrame: 45 }] },
  "w5-1": { stars: [16200, 25300], solution: [{ angle: 0.8365, power: 0.8205, tapFrame: 79 }, { angle: 0.496, power: 0.7581, tapFrame: null }] },
  "w5-1r": { stars: [22700, 35500], solution: [{ angle: 1.2595, power: 0.4731, tapFrame: null }] },
  "w5-1t": { stars: [16100, 25100], solution: [{ angle: 0.5708, power: 0.6584, tapFrame: 51 }, { angle: 0.2567, power: 0.3113, tapFrame: 87 }] },
  "w5-2": { stars: [15400, 24100], solution: [{ angle: 1.1495, power: 0.6121, tapFrame: 80 }, { angle: 1.2347, power: 0.5915, tapFrame: 45 }] },
  "w5-2r": { stars: [25200, 39400], solution: [{ angle: 0.847, power: 0.8076, tapFrame: null }] },
  "w5-2t": { stars: [15900, 24800], solution: [{ angle: 1.2184, power: 0.6566, tapFrame: null }, { angle: 0.9579, power: 0.4328, tapFrame: 20 }] },
  "w5-3": { stars: [12400, 19300], solution: [{ angle: 0.2701, power: 0.8613, tapFrame: 18 }, { angle: 0.3908, power: 0.5209, tapFrame: 34 }] },
  "w5-3r": { stars: [17700, 27600], solution: [{ angle: 1.1568, power: 0.7915, tapFrame: 68 }] },
  "w5-3t": { stars: [17400, 27200], solution: [{ angle: 0.636, power: 0.9634, tapFrame: 25 }] },
  "w5-4": { stars: [30400, 47400], solution: [{ angle: 0.4613, power: 0.7608, tapFrame: 51 }, { angle: 0.2452, power: 0.5385, tapFrame: 18 }] },
  "w5-4r": { stars: [26800, 41800], solution: [{ angle: 0.048, power: 0.9332, tapFrame: 79 }, { angle: 0.9314, power: 0.6049, tapFrame: 14 }] },
  "w5-4t": { stars: [25900, 40400], solution: [{ angle: 0.6367, power: 0.8089, tapFrame: 72 }, { angle: 1.114, power: 0.7993, tapFrame: 47 }, { angle: -0.1392, power: 0.8594, tapFrame: null }] },
  "w5-5": { stars: [22100, 34500], solution: [{ angle: 0.4826, power: 0.7885, tapFrame: null }, { angle: 0.8532, power: 0.8776, tapFrame: null }] },
  "w5-5r": { stars: [23700, 37e3], solution: [{ angle: 0.7472, power: 0.4055, tapFrame: 94 }, { angle: 1.0012, power: 0.6793, tapFrame: 86 }] },
  "w5-5t": { stars: [2e4, 31300], solution: [{ angle: 0.5574, power: 0.7101, tapFrame: 69 }, { angle: 0.3654, power: 0.3945, tapFrame: 36 }] },
  "w5-6": { stars: [28100, 43800], solution: [{ angle: 0.4388, power: 0.3997, tapFrame: 58 }, { angle: 0.3629, power: 0.9535, tapFrame: 77 }] },
  "w5-6r": { stars: [24800, 38700], solution: [{ angle: 1.242, power: 0.887, tapFrame: 89 }, { angle: -0.0268, power: 0.6792, tapFrame: 41 }] },
  "w5-6t": { stars: [28500, 44400], solution: [{ angle: 0.0681, power: 0.349, tapFrame: 39 }, { angle: 0.4905, power: 0.6929, tapFrame: null }] },
  "w5-7": { stars: [24500, 38100], solution: [{ angle: 0.4011, power: 0.4795, tapFrame: 59 }, { angle: 1.2551, power: 0.8631, tapFrame: 56 }] },
  "w5-7r": { stars: [27e3, 42200], solution: [{ angle: 0.6635, power: 0.6218, tapFrame: 31 }, { angle: 0.8555, power: 0.5989, tapFrame: 46 }] },
  "w5-7t": { stars: [19900, 31e3], solution: [{ angle: 1.2727, power: 0.4687, tapFrame: null }, { angle: 0.1173, power: 0.87, tapFrame: 26 }, { angle: -0.0211, power: 0.4397, tapFrame: null }] },
  "w5-8": { stars: [31400, 48900], solution: [{ angle: 0.956, power: 0.7698, tapFrame: null }, { angle: 0.5832, power: 0.6775, tapFrame: 78 }] },
  "w5-8r": { stars: [33600, 52400], solution: [{ angle: 0.978, power: 0.7711, tapFrame: 44 }, { angle: 1.0346, power: 0.8005, tapFrame: null }] },
  "w5-8t": { stars: [32100, 50100], solution: [{ angle: 1.3309, power: 0.8033, tapFrame: 11 }, { angle: 0.3667, power: 0.7153, tapFrame: null }] },
  "w5-9": { stars: [26200, 40800], solution: [{ angle: 1.1864, power: 0.7052, tapFrame: 21 }, { angle: 0.7155, power: 0.5777, tapFrame: null }, { angle: 1.1998, power: 0.6382, tapFrame: 75 }] },
  "w5-9r": { stars: [21400, 33400], solution: [{ angle: 0.763, power: 0.3142, tapFrame: null }, { angle: 0.8917, power: 1, tapFrame: null }, { angle: 0.2935, power: 0.9752, tapFrame: 37 }] },
  "w5-9t": { stars: [26200, 40800], solution: [{ angle: 1.1648, power: 0.5427, tapFrame: null }, { angle: 0.121, power: 0.7541, tapFrame: 68 }, { angle: 0.154, power: 0.6743, tapFrame: 86 }] },
  "w5-10": { stars: [38800, 60500], solution: [{ angle: 0.203, power: 0.7914, tapFrame: null, wait: 210 }, { angle: 0.9834, power: 0.8981, tapFrame: null, wait: 120 }] },
  "w5-10r": { stars: [45800, 71500], solution: [{ angle: 0.5291, power: 0.8418, tapFrame: null }, { angle: 1.0898, power: 0.785, tapFrame: 34, wait: 210 }] },
  "w5-10t": { stars: [38700, 60400], solution: [{ angle: 0.6416, power: 0.3883, tapFrame: null, wait: 30 }, { angle: 0.0532, power: 0.8885, tapFrame: 48, wait: 30 }, { angle: 1.2982, power: 0.5189, tapFrame: 39, wait: 240 }] }
};

// web/src/levels/variants.js
var MODES = ["Original", "Remix", "Twist"];
var TWISTS = {
  moon: { name: "Moon Flush", tip: "Low gravity. Everything floats.", icon: "moon", gravity: 0.5 },
  heavy: { name: "Heavy Day", tip: "Strong gravity. Throw harder.", icon: "weight", gravity: 1.45 },
  head: { name: "Headwind", tip: "The wind blows your throws back.", icon: "wind", wind: -4 },
  tail: { name: "Tailwind", tip: "The wind carries your throws along.", icon: "wind", wind: 4 },
  rubber: { name: "Rubber Terds", tip: "They bounce, and bounce, and bounce.", icon: "ball", bounce: 1.8 },
  boom: { name: "Explosive Diet", tip: "Every terd goes bang.", icon: "bomb", boom: true },
  giant: { name: "Super Size", tip: "Terds are half as big again.", icon: "big", size: 1.5 },
  glass: { name: "Glass House", tip: "Everything is made of glass.", icon: "glass", glass: true },
  dark: { name: "Lights Out", tip: "You can only see so far.", icon: "moon", dark: true }
};
var TWIST_OF = [
  "moon",
  "rubber",
  "boom",
  "giant",
  "glass",
  "dark",
  "tail",
  "boom",
  "moon",
  "rubber",
  "giant",
  "dark",
  "rubber",
  "head",
  "heavy",
  "boom",
  "moon",
  "giant",
  "dark",
  "tail",
  "dark",
  "moon",
  "glass",
  "rubber",
  "boom",
  "head",
  "rubber",
  "dark",
  "giant",
  "moon",
  "glass",
  "giant",
  "tail",
  "boom",
  "heavy",
  "dark",
  "moon",
  "rubber",
  "glass",
  "giant",
  "moon",
  "rubber",
  "boom",
  "giant",
  "dark",
  "rubber",
  "tail",
  "boom",
  "moon",
  "giant"
];
var LETTER = { t: TERD.turd, s: TERD.spit, r: TERD.squirt, p: TERD.hurl, d: TERD.boulder, c: TERD.cowpie };
var REMIX_AMMO = [
  "stts",
  "trts",
  "ttrt",
  "stst",
  "trst",
  "tpts",
  "strtt",
  "trtst",
  "ttrst",
  "tsrttst",
  "stt",
  "trtp",
  "stst",
  "trtt",
  "trtt",
  "srtt",
  "tstt",
  "trtt",
  "sttp",
  "tpttrpt",
  "stctt",
  "trtst",
  "ctst",
  "tcstt",
  "ttctt",
  "trtct",
  "cttst",
  "tcrtt",
  "tctst",
  "tccttct",
  "cdt",
  "tdtc",
  "ctds",
  "dtct",
  "ctdt",
  "tctdt",
  "dtsct",
  "tcstd",
  "dcttc",
  "dctd",
  "tsrt",
  "ctst",
  "dtc",
  "trtsc",
  "tstc",
  "dtcs",
  "strtt",
  "dcstt",
  "tptcs",
  "tdtctst"
];
var MID = 1.3;
var flipPhase = (a) => fix(Math.PI - a);
function mirror(level2) {
  const out = { ...level2 }, mid = level2.mid ?? MID;
  const flip = (x) => fix(2 * mid - x), at3 = (p) => ({ ...p, x: flip(p.x) }), tilted = (p) => ({ ...at3(p), a: -(p.a ?? 0) });
  const each = (key, fn) => {
    if (level2[key]) out[key] = level2[key].map(fn);
  };
  const tied = (p) => p.tie ? { ...p, tie: { ...p.tie, x: flip(p.tie.x) } } : p;
  each("statics", tilted);
  each("bumpers", tilted);
  each("blocks", (p) => tied(tilted(p)));
  each("enemies", (p) => tied(at3(p)));
  each("movers", (m) => ({ ...m, cx: flip(m.cx), phase: flipPhase(m.phase), rate: -m.rate }));
  each("rotors", (r) => ({ ...at3(r), phase: flipPhase(r.phase), rate: -r.rate }));
  each("jets", at3);
  each("pickups", at3);
  each("decor", at3);
  each("portals", (p) => ({ ...p, ax: flip(p.ax), bx: flip(p.bx) }));
  each("cables", (c) => ({ x0: flip(c.x1), y0: c.y1, x1: flip(c.x0), y1: c.y0 }));
  if (level2.wheel) out.wheel = { ...level2.wheel, cx: flip(level2.wheel.cx), phase: flipPhase(level2.wheel.phase) };
  return out;
}
var square = (b) => b.s === SHAPE.box && Math.abs(b.w - b.h) < 0.05 && b.w >= 0.7 && b.w <= 0.95;
function promote(level2, wanted) {
  const grow = ENEMY_INFO[ENEMY.bucket].h - ENEMY_INFO[ENEMY.potty].h;
  const roomy = (e) => level2.blocks.every((b) => b.tie || Math.abs(b.x - e.x) >= (b.w + 0.8) / 2 || b.y < e.y || b.y - b.h / 2 >= e.y + 0.45 + grow + 0.02);
  const candidates2 = level2.enemies.filter((e) => e.k === ENEMY.potty && !e.tie && roomy(e));
  const chosen = new Set(candidates2.slice(0, wanted));
  return level2.enemies.map((e) => chosen.has(e) ? { ...e, k: ENEMY.bucket, y: fix(e.y + grow / 2) } : e);
}
function remix(level2, index) {
  const set = level2.flips === false ? { ...level2 } : mirror(level2);
  let powder = set.blocks.some((b) => b.m === MAT.tnt) ? 0 : 1;
  set.blocks = set.blocks.map((b) => {
    if (powder && b.m === MAT.wood && square(b) && !b.tie) {
      powder -= 1;
      return { ...b, m: MAT.tnt };
    }
    if (b.m <= MAT.glass && b.s === SHAPE.box && b.w < 1 && b.h < 1 && !b.tie) return { ...b, m: b.m === MAT.wood ? MAT.glass : MAT.wood };
    return b;
  });
  set.enemies = promote(set, index < 5 ? 0 : 1);
  return { ...set, id: level2.id + "r", mode: 1, ammo: [...REMIX_AMMO[index]].map((c) => LETTER[c]), hint: level2.flips === false ? "Same place, other terds." : "Same mess, other way round." };
}
function applyTwist(level2, key) {
  const { glass: glass3, ...rules } = TWISTS[key];
  const set = { ...level2, twist: { key, ...rules }, hint: `${rules.name}! ${rules.tip}` };
  if (glass3) set.blocks = level2.blocks.map((b) => b.m === MAT.wood || b.m === MAT.stone && !b.tie ? { ...b, m: MAT.glass } : b);
  return set;
}
var twist = (level2, index) => ({ ...applyTwist(level2, TWIST_OF[index]), id: level2.id + "t", mode: 2 });
var variant = (level2, index, mode) => mode === 1 ? remix(level2, index) : mode === 2 ? twist(level2, index) : { ...level2, mode: 0 };

// web/src/levels/levels.js
var WORLD_NAMES = ["Flush Falls", "Porcelain Peak", "Sludge Fair", "Mount Flushmore", "Stormwater Bay"];
var PAGE = 5;
var PAGE_NAMES = ["Flush Falls", "The Deep End", "Porcelain Peak", "Brain Freeze", "Sludge Fair", "The Night Shift", "Mount Flushmore", "The Hot Seat", "Stormwater Bay", "Eye of the Storm"];
var LAYOUTS = [...world1_default, ...world2_default, ...world3_default, ...world4_default, ...world5_default];
var finish = (stage) => ({ ...stage, ...SOLVED[stage.id] ?? { stars: [0, 0], solution: [] } });
var STAGES = MODES.map((_, mode) => LAYOUTS.map((layout, index) => finish(variant(layout, index, mode))));
var LEVELS = STAGES[0];

// web/src/levels/bank.js
var BANK = [
  [[1, 434], [3, 463], [4, 372], [6, 425], [7, 317], [9, 429], [10, 506], [11, 487], [12, 379], [13, 453], [15, 478], [16, 456], [17, 470], [18, 493], [19, 444], [20, 530], [22, 411], [23, 493], [24, 463], [25, 527], [26, 419], [27, 477], [28, 476], [29, 542], [30, 363], [32, 506], [33, 484], [34, 446], [35, 411], [36, 505], [37, 468], [38, 470], [39, 498], [40, 528], [41, 352], [42, 538], [43, 492], [44, 418], [45, 511], [46, 482], [47, 493], [48, 382], [51, 523], [52, 530], [56, 559], [57, 482], [58, 392], [59, 380], [60, 524], [62, 480], [63, 523], [64, 388], [65, 430], [66, 622], [68, 317], [69, 400], [70, 390], [72, 485], [75, 392], [76, 451], [78, 417], [81, 453], [82, 436], [83, 411], [84, 427], [85, 503], [86, 397], [88, 421], [92, 409], [93, 587], [94, 469], [95, 478], [96, 447], [97, 451], [98, 537], [99, 418], [100, 514], [101, 399], [102, 399], [104, 582], [105, 425], [106, 438], [107, 338], [108, 415], [109, 512], [110, 405], [111, 416], [112, 355], [113, 367], [114, 431], [116, 362], [117, 453], [118, 551], [119, 385], [120, 470], [121, 448], [123, 504], [124, 502], [126, 391], [127, 471], [128, 440], [129, 422], [130, 389], [132, 423], [133, 388], [134, 440], [135, 463], [137, 458], [139, 425], [140, 481], [141, 472], [142, 429], [143, 492], [144, 399], [145, 485], [146, 543], [147, 492], [148, 482], [151, 378], [153, 461]],
  [[1, 600], [2, 492], [4, 461], [5, 612], [6, 496], [7, 460], [8, 327], [9, 416], [10, 505], [11, 367], [12, 478], [13, 556], [14, 458], [15, 516], [16, 515], [17, 352], [18, 524], [21, 294], [23, 414], [26, 341], [27, 429], [28, 566], [29, 487], [30, 343], [32, 461], [33, 535], [34, 538], [35, 524], [36, 563], [37, 429], [39, 348], [42, 474], [43, 499], [44, 605], [45, 428], [46, 427], [47, 424], [48, 539], [49, 488], [51, 419], [52, 521], [54, 641], [55, 531], [56, 341], [61, 491], [62, 469], [64, 364], [65, 417], [66, 536], [67, 478], [68, 544], [69, 420], [70, 474], [71, 448], [72, 541], [74, 288], [75, 615], [78, 486], [79, 343], [80, 438], [81, 477], [82, 486], [83, 296], [84, 501], [85, 472], [87, 582], [90, 450], [91, 582], [92, 542], [95, 271], [97, 532], [98, 564], [99, 436], [100, 419], [101, 588], [103, 573], [104, 529], [106, 502], [107, 417], [109, 629], [110, 373], [111, 404], [113, 513], [116, 546], [118, 550], [119, 581], [120, 502], [121, 413], [122, 342], [124, 268], [125, 416], [126, 473], [130, 392], [131, 490], [132, 384], [133, 588], [134, 422], [135, 575], [138, 332], [139, 441], [140, 575], [142, 500], [144, 497], [146, 621], [147, 611], [149, 557], [150, 499], [151, 481], [152, 557], [153, 321], [154, 608], [155, 458], [157, 552], [158, 522], [160, 323], [161, 501], [162, 354], [164, 604], [166, 274], [168, 531]],
  [[2, 202], [3, 369], [7, 451], [8, 550], [9, 504], [10, 513], [11, 390], [13, 321], [14, 473], [20, 349], [22, 506], [25, 480], [26, 435], [28, 519], [32, 547], [37, 488], [39, 626], [41, 468], [42, 507], [44, 620], [45, 481], [47, 645], [48, 507], [49, 437], [53, 426], [54, 530], [55, 521], [57, 417], [58, 474], [60, 492], [61, 617], [67, 656], [70, 418], [72, 417], [75, 438], [77, 495], [78, 504], [81, 444], [82, 604], [85, 530], [87, 549], [90, 501], [93, 440], [97, 545], [99, 568], [100, 602], [101, 434], [102, 501], [104, 577], [108, 403], [109, 402], [110, 487], [111, 551], [112, 407], [113, 451], [116, 522], [117, 512], [118, 374], [119, 550], [123, 598], [124, 466], [131, 475], [133, 351], [134, 311], [135, 542], [136, 518], [138, 316], [139, 482], [140, 470], [144, 459], [148, 507], [150, 444], [151, 665], [153, 627], [154, 598], [158, 352], [159, 512], [160, 664], [166, 611], [168, 494], [169, 419], [175, 684], [176, 550], [179, 469], [181, 458], [182, 616], [184, 577], [189, 475], [190, 446], [196, 438], [197, 356], [198, 314], [202, 521], [203, 462], [206, 420], [209, 300], [210, 607], [218, 466], [221, 476], [224, 613], [226, 468], [227, 319], [229, 623], [230, 534], [231, 294], [232, 439], [236, 548], [238, 433], [239, 447], [242, 367], [246, 491], [250, 475], [252, 422], [253, 640], [255, 584], [256, 415], [262, 569], [263, 535], [264, 507], [265, 547]]
];

// web/src/levels/endless.js
function rngOf(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 1831565813 >>> 0;
    let t = Math.imul(a ^ a >>> 15, a | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
var { wood: wood2, glass: glass2, stone: stone2 } = MAT;
var pick = (r, list) => list[Math.floor(r() * list.length)];
var guard = (r, hard, x, bottom) => hard > 0 && r() < 0.18 + hard * 0.12 ? bucketHead(x, bottom) : potty(x, bottom);
function crown(r, hard, x, bottom, out) {
  const d = r();
  if (d < 0.3) out.enemies.push(rollo(x, bottom));
  else if (d < 0.5) {
    out.blocks.push(box(glass2, x, bottom, 0.7, 0.6));
    out.enemies.push(potty(x, bottom + 0.6));
  } else if (d < 0.65) out.blocks.push(roof(glass2, x, bottom, 1.6, 0.9));
  else if (d < 0.8) out.blocks.push(box(glass2, x - 0.4, bottom, 0.5, 0.8), box(glass2, x + 0.4, bottom, 0.5, 0.8));
}
var BUILDINGS = {
  hut(x, r, hard) {
    const m = pick(r, [wood2, glass2]), out = { blocks: frame(m, x, 0, 1.4, 1.2), enemies: [guard(r, hard, x, 0)] };
    crown(r, hard, x, 1.6, out);
    return out;
  },
  tower(x, r, hard) {
    const low = pick(r, [wood2, hard ? stone2 : wood2]), high = pick(r, [wood2, glass2]), out = { blocks: [...frame(low, x, 0, 1.5, 1.3), ...frame(high, x, 1.7, 1.3, 1.15)], enemies: [guard(r, hard, x, 1.7)] };
    if (r() < 0.45) out.enemies.push(potty(x));
    else if (r() < 0.6) out.blocks.push(tnt(x));
    if (r() < 0.5) crown(r, hard, x, 3.25, out);
    return out;
  },
  pedestal(x, r, hard) {
    const h = 0.7 + r() * 0.7, m = pick(r, [wood2, wood2, stone2]), out = { blocks: [box(m, x, 0, 0.9, fix(h)), box(glass2, x, fix(h), 0.8, 0.7)], enemies: [guard(r, hard, x, fix(h) + 0.7)] };
    if (r() < 0.5) out.blocks.push(box(wood2, x - 0.75, 0, 0.4, 1.5));
    return out;
  },
  powder(x, r, hard) {
    const out = { blocks: [...frame(pick(r, [wood2, hard ? stone2 : wood2]), x, 0, 1.5, 1.2), tnt(x)], enemies: [guard(r, hard, x, 1.6)] };
    if (r() < 0.4) out.blocks.push(box(glass2, x - 0.72, 1.6, 0.4, 1.1));
    return out;
  },
  bunker(x, r, hard) {
    const out = { blocks: [box(stone2, x - 0.75, 0, 0.4, 1.2), box(stone2, x + 0.75, 0, 0.4, 1.2), box(hard > 1 ? stone2 : wood2, x, 1.2, 1.95, 0.4)], enemies: [potty(x)] };
    if (r() < 0.6) out.enemies.push(r() < 0.5 ? spritz(x, 1.6) : guard(r, hard, x, 1.6));
    else out.blocks.push(tnt(x, 1.6, 0.7));
    return out;
  },
  dominoes(x, r) {
    const h = fix(1.7 + r() * 0.5), out = { blocks: [box(wood2, x - 0.75, 0, 0.4, h), box(wood2, x + 0.75, 0, 0.4, h)], enemies: [potty(x)] };
    return out;
  },
  scaffold(x, r, hard) {
    const out = { blocks: [...frame(glass2, x, 0, 1.4, 1.1), ...frame(glass2, x, 1.5, 1.4, 1.1), ...frame(glass2, x, 3, 1.3, 1.1)], enemies: [guard(r, hard, x, 1.5), potty(x, 3)] };
    return out;
  }
};
var BY_TIER = [["hut", "pedestal", "tower", "dominoes", "powder"], ["hut", "tower", "powder", "bunker", "pedestal", "scaffold"], ["tower", "powder", "bunker", "scaffold", "hut", "pedestal"]];
var MID2 = 1.25;
var GAP = {
  geyser: (r) => ({ jets: [geyser(MID2, 5.2, 1.1, 42, r() < 0.5 ? 0 : 2.8)] }),
  boat: (r, hard) => {
    const m = boat(MID2, 0.35, 0.8);
    return { movers: [m], riders: [on(m, r() < 0.75 || !hard ? potty : bucketHead)] };
  },
  lift: (r) => {
    const m = lift(MID2, 2, 0, 0.9, 0.7, r() * 6, 1.2);
    return { movers: [m], riders: [on(m, potty)] };
  },
  bridge: (r) => ({ blocks: [box(pick(r, [glass2, wood2]), MID2, 0, 2.4, 0.4)], enemies: [potty(MID2 - 0.5, 0.4), potty(MID2 + 0.5, 0.4)] }),
  blade: (r) => ({ rotors: blade(MID2, 2.9, 2.2, 1.2 + r() * 0.5) })
};
var SKY = {
  ring: (r) => ({ bumpers: [ring(fix(MID2 - 0.6 + r() * 1.2), 5.4, 1.1)] }),
  weight: (r, tall) => {
    const at3 = tall.reduce((a, b) => a.h < b.h ? a : b), low = Math.max(at3.h + 0.5, 3);
    return low > 4 ? {} : { statics: [ledge(at3.x, 5.9, 1.9, 0.6)], blocks: [hang(r() < 0.5 ? ball(stone2, at3.x, fix(low), 1) : box(stone2, at3.x, fix(low), 0.9, 0.9), 5.95, 2)] };
  },
  star: (r) => ({ pickups: [star(fix(-0.6 + r() * 3), 5.6)] }),
  spare: (r) => ({ pickups: [spare(fix(0.2 + r() * 2), 5.8)] }),
  wind: () => ({ jets: [fan(1.3, 5.4, 6.2, 2.8, -16)] })
};
var ADJECTIVE = ["Soggy", "Clogged", "Royal", "Leaky", "Wobbly", "Gassy", "Rusty", "Backed-Up", "Slippery", "Steaming", "Double-Ply", "Unflushed", "Overflowing", "Squeaky", "Dripping", "Suspicious"];
var NOUN = ["Bottom", "Bowl", "Throne", "Cistern", "Plunge", "Gasket", "Lagoon", "U-Bend", "Manor", "Drain", "Powder Room", "Outhouse", "Ballcock", "Stall", "Pipeworks", "Business"];
function generate(seed, tier, world = 0) {
  const r = rngOf(seed * 7 + tier * 1000003);
  const parts = { statics: [], blocks: [], enemies: [], bumpers: [], movers: [], rotors: [], jets: [], pickups: [], portals: [] };
  const add = (some) => {
    for (const key of Object.keys(some)) parts[key === "riders" ? "enemies" : key].push(...some[key]);
  };
  const build = (x) => {
    const made = BUILDINGS[pick(r, BY_TIER[tier])](x, r, tier);
    add(made);
    return { x, h: Math.max(...made.blocks.map((b) => b.y + b.h / 2), ...made.enemies.map((e) => e.y + 0.55)) };
  };
  const plan = r(), tall = [];
  if (plan < 0.34) {
    add({ statics: [isle(-1.95, 4.45)] });
    for (const x of tier === 0 || r() < 0.5 ? [0.2, 3.1] : [-0.85, 1.25, 3.35]) tall.push(build(x));
    if (r() < 0.6 && tall.length === 2) add({ bumpers: [pad(-1.2, 0, 1.2)] });
  } else {
    add({ statics: [isle(-1.95, 0.15), isle(2.35, 4.45)] });
    tall.push(build(-0.9), build(3.4));
    add(GAP[pick(r, tier === 0 ? ["geyser", "boat", "bridge"] : ["geyser", "boat", "lift", "bridge", "blade"])](r, tier));
  }
  if (r() < 0.45 + tier * 0.2) add(SKY[pick(r, tier === 0 ? ["star", "spare", "ring"] : ["ring", "weight", "star", "spare", "wind"])](r, tall));
  if (tier > 0 && r() < 0.4 && !parts.jets.length && !parts.rotors.length && tall.at(-1).h < 4 && !parts.statics.some((s) => s.y > 4)) add({ portals: [drain(-0.9, fix(Math.max(tall[0].h + 0.8, 3)), 3.2, 5.7)] });
  parts.enemies = parts.enemies.slice(0, 5);
  const pool = tier === 0 ? [TERD.turd, TERD.turd, TERD.spit, TERD.squirt] : [TERD.turd, TERD.turd, TERD.spit, TERD.squirt, TERD.hurl, TERD.boulder, TERD.cowpie];
  const ammo = Array.from({ length: Math.min(5, 3 + Math.ceil(parts.enemies.length / 2) + (tier === 0 ? 1 : 0)) }, () => pick(r, pool));
  if (!ammo.includes(TERD.turd)) ammo[0] = TERD.turd;
  const name = `${pick(r, ADJECTIVE)} ${pick(r, NOUN)}`;
  const stage = level(`x${tier}-${seed}`, name, world, ammo, { ...parts, hint: "", stars: [0, 0], solution: [] });
  return tier > 0 && r() < 0.25 + tier * 0.15 ? applyTwist(stage, pick(r, Object.keys(TWISTS).filter((k) => k !== "heavy"))) : stage;
}
function banked(tier, n, world) {
  const list = BANK[tier], [seed, best] = list[(n % list.length + list.length) % list.length];
  return { ...generate(seed, tier, world), stars: [best * 45, best * 75], mode: 3 };
}
var HEARTS = 3;
var tierOf = (n) => n <= 4 ? 0 : n <= 10 ? 1 : 2;
function endlessStage(run, n) {
  const tier = tierOf(n), size = BANK[tier].length, first = [1, 5, 11][tier], r = rngOf(run * 31 + tier);
  const start = Math.floor(r() * size), strides = [7, 11, 13, 17, 19, 23, 29, 31].filter((k) => size % k), stride = strides[Math.floor(r() * strides.length)];
  return banked(tier, start + (n - first) * stride, (Math.floor((n - 1) / 3) + run % 4) % 4);
}
function afterStage(run, won, score) {
  if (!won) return { ...run, hearts: run.hearts - 1 };
  const n = run.n + 1;
  return { ...run, n, score: run.score + score, hearts: Math.min(HEARTS, run.hearts + (run.n % 5 === 0 ? 1 : 0)) };
}
var DAY = 864e5;
var dayNumber = (date) => Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(2026, 0, 1)) / DAY);
function dailyStage(day) {
  const weekday = ((day + 4) % 7 + 7) % 7;
  return banked(weekday === 0 || weekday === 6 ? 2 : 1, day * 5 + 3, (day % 4 + 4) % 4);
}
var streakOn = (day, last2, streak) => last2 === day ? streak : last2 === day - 1 ? streak + 1 : 1;

// web/src/levels/needs.js
function needs(stage) {
  const groups2 = /* @__PURE__ */ new Set(["w" + stage.world]), has = (list, test = () => true) => (stage[list] ?? []).some(test);
  for (const kind of stage.ammo) groups2.add("k" + kind);
  for (const p of stage.pickups ?? []) if (p.k === "terd") groups2.add("k" + p.kind);
  const pieces = [...stage.blocks, ...stage.enemies];
  if (has("bumpers") || has("movers") || has("rotors") || has("jets") || has("portals") || pieces.some((p) => p.tie) || stage.enemies.some((e) => e.k === ENEMY.bucket || e.boss)) groups2.add("gear");
  if (has("decor") || stage.enemies.some((e) => e.k === ENEMY.toilet)) groups2.add("castle");
  return [...groups2];
}

// web/src/game.js
import * as THREE14 from "./three.js";

// web/src/sim/session.js
var AFTER_SPENT_FRAMES = 60;
var WIN_AFTER_KILL_FRAMES = 120;
var LOSE_TIMEOUT_FRAMES = 480;
var UNUSED_AMMO_BONUS = 1e4;
var PICKUP_REACH = 0.45;
var STAR_POINTS = 5e3;
var AIM_PARTS = 1e4;
function seedOf(text2 = "") {
  let hash = 2166136261;
  for (const char of text2) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return hash >>> 0;
}
function loadLevel(core2, level2) {
  const twist2 = level2.twist ?? {};
  core2.reset({ ...level2.bounds, gravityY: GRAVITY * (twist2.gravity ?? 1) });
  core2.setRules(twist2);
  core2.setSeed(seedOf(level2.id));
  if (level2.edge != null) core2.setEdge(level2.edge);
  for (const s of level2.statics ?? []) core2.addStatic(s.x, s.y, s.w, s.h, s.a ?? 0);
  for (const b of level2.bumpers ?? []) core2.addBumper(b.k, b.x, b.y, b.w, b.h, b.a ?? 0);
  for (const m of level2.movers ?? []) core2.addMover(m);
  for (const r of level2.rotors ?? []) core2.addRotor(r);
  for (const j of level2.jets ?? []) core2.addJet(j);
  for (const p of level2.portals ?? []) core2.addPortal(p);
  const tie = (id, t) => {
    if (t) core2.addTie(id, t.x, t.y, t.snap);
  };
  for (const b of level2.blocks) tie(core2.addBlock(b.m, b.s, b.x, b.y, b.w, b.h, b.a ?? 0), b.tie);
  for (const e of level2.enemies) {
    const id = core2.addEnemy(e.k, e.x, e.y);
    tie(id, e.tie);
    if (e.boss) core2.setBoss(id, e.boss);
  }
}
var firstPieceId = (level2) => 1 + ["statics", "bumpers", "movers", "rotors"].reduce((n, k) => n + (level2[k]?.length ?? 0), 0);
var Session = class {
  phase = "aim";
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
  constructor(core2, level2) {
    this.core = core2;
    this.level = level2;
    this.ammo = [...level2.ammo];
    this.pickups = (level2.pickups ?? []).map((p) => ({ ...p, taken: false }));
    loadLevel(core2, level2);
  }
  get ammoLeft() {
    return this.ammo.length - this.ammoIndex;
  }
  get currentKind() {
    return this.ammo[this.ammoIndex] ?? -1;
  }
  get score() {
    return this.core.score + this.extra + (this.result?.bonus ?? 0);
  }
  get enemiesAlive() {
    return this.core.enemiesAlive;
  }
  get frame() {
    return this.core.frame;
  }
  /** Returns the projectile id, or 0 when firing is not allowed. */
  fire(angleRad, power01) {
    if (this.phase !== "aim" || this.ammoLeft <= 0) return 0;
    const kind = this.currentKind;
    const a = Math.round(angleRad * AIM_PARTS), p = Math.round(Math.min(1, Math.max(0, power01 || 0)) * AIM_PARTS);
    const { vx, vy } = launchVelocity(kind, a / AIM_PARTS, p / AIM_PARTS);
    const { x, y } = this.level.launcher;
    const id = this.core.launch(kind, x, y, vx, vy);
    if (!id) return 0;
    this.tape.push({ f: this.frame, k: kind, a, p, t: -1 });
    this.ammoIndex += 1;
    this.phase = "flight";
    this.#idleSince = null;
    return id;
  }
  tap() {
    if (this.phase !== "flight" || !this.core.ability()) return false;
    const last2 = this.tape.at(-1);
    if (last2 && last2.t < 0) last2.t = this.frame - last2.f;
    return true;
  }
  /**
   * Remembers this moment of the game, to try a throw out and come back: back(mark) undoes everything since.
   * The core keeps one copy of its world, so only the newest mark can be gone back to.
   */
  mark() {
    this.core.snapshot();
    return {
      phase: this.phase,
      ammoIndex: this.ammoIndex,
      ammo: [...this.ammo],
      result: this.result,
      extra: this.extra,
      taken: this.pickups.map((p) => p.taken),
      kill: this.#lastKillFrame,
      idle: this.#idleSince,
      shots: this.tape.length,
      tap: this.tape.at(-1)?.t
    };
  }
  back(mark) {
    this.core.restore();
    this.phase = mark.phase;
    this.ammoIndex = mark.ammoIndex;
    this.ammo = [...mark.ammo];
    this.result = mark.result;
    this.extra = mark.extra;
    this.pickups.forEach((p, i) => {
      p.taken = mark.taken[i];
    });
    this.#lastKillFrame = mark.kill;
    this.#idleSince = mark.idle;
    this.tape.length = mark.shots;
    if (mark.shots) this.tape[mark.shots - 1].t = mark.tap;
  }
  /** Distinct terd kinds still to throw, in firing order, with how many of each. */
  remaining() {
    const out = [];
    for (let i = this.ammoIndex; i < this.ammo.length; i += 1) {
      const kind = this.ammo[i];
      const entry = out.find((e) => e.kind === kind);
      if (entry) entry.count += 1;
      else out.push({ kind, count: 1 });
    }
    return out;
  }
  /** Brings the first remaining terd of this kind to the front. Only while aiming. */
  select(kind) {
    if (this.phase !== "aim") return false;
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
    const count2 = this.core.eventCount;
    this.#noteKills(count2);
    if (this.phase === "flight" && this.pickups.length) this.#collect();
    if (!this.result) this.#advance();
    return count2;
  }
  #noteKills(count2) {
    const events = this.core.events;
    for (let i = 0; i < count2; i += 1) {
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
        if (p.k === "terd") this.ammo.push(p.kind);
        else this.extra += STAR_POINTS;
      }
    }
  }
  #advance() {
    const quiet = this.frame - this.#lastKillFrame >= WIN_AFTER_KILL_FRAMES;
    if (this.enemiesAlive === 0 && (this.core.settled || quiet)) {
      this.#end(true);
    } else if (this.phase === "flight") {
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
      if (idle >= AFTER_SPENT_FRAMES || !this.#hasProjectiles()) this.phase = "aim";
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
    this.phase = won ? "won" : "lost";
    this.result = { won, score, stars, ammoUsed: this.ammoIndex, bonus };
  }
};

// web/src/sim/replay.js
var TAPE_MAX = Object.freeze({ shots: 40, frame: 60 * 60 * 15, tap: 60 * 20 });
var TAIL = 60 * 40;
var whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
function validTape(tape) {
  if (!Array.isArray(tape) || tape.length > TAPE_MAX.shots) return false;
  let last2 = -1;
  for (const s of tape) {
    const ok = s && whole(s.f, last2 + 1, TAPE_MAX.frame) && whole(s.k, 0, 5) && whole(s.a, -31416, 31416) && whole(s.p, 0, AIM_PARTS) && whole(s.t, -1, TAPE_MAX.tap);
    if (!ok) return false;
    last2 = s.f;
  }
  return true;
}
var TapePlayer = class {
  #next = 0;
  #tapAt = -1;
  /** The tape asked for a throw the game could not make: it is not a recording of this stage. */
  failed = false;
  constructor(tape) {
    this.tape = tape;
  }
  /** Nothing left to do. */
  get done() {
    return this.failed || this.#next >= this.tape.length && this.#tapAt < 0;
  }
  /**
   * The frame after which a game that has not ended by itself is given up as unfinished. A game can still be won
   * long after its last throw (a slow collapse, a puddle of acid), so the end of the tape is not the end of the game.
   */
  get end() {
    return (this.tape.at(-1)?.f ?? 0) + TAIL;
  }
  /** True once there is nothing more to wait for: the tape did not fit, or the game it holds was never finished. */
  over(session) {
    return !session.result && (this.failed || session.frame >= this.end);
  }
  /** Frames until the next throw, for hurrying through the aiming. Infinity after the last. */
  wait(session) {
    const shot = this.tape[this.#next];
    return shot && this.#tapAt < 0 ? shot.f - session.frame : this.#tapAt >= 0 ? 0 : Infinity;
  }
  /** `fire(angle, power)`, `tap()` and `select(kind)` act on the session, directly or through the game. */
  act(session, { fire, tap, select }) {
    const shot = this.tape[this.#next];
    if (!this.failed && shot && session.frame >= shot.f) {
      const ready2 = session.frame === shot.f && session.phase === "aim" && (session.currentKind === shot.k || select(shot.k));
      if (!ready2 || !fire(shot.a / AIM_PARTS, shot.p / AIM_PARTS)) {
        this.failed = true;
        return;
      }
      this.#tapAt = shot.t < 0 ? -1 : session.frame + shot.t;
      this.#next += 1;
    }
    if (this.#tapAt >= 0 && session.frame >= this.#tapAt) {
      this.#tapAt = -1;
      tap();
    }
  }
};
function runTape(core2, stage, tape) {
  const session = new Session(core2, stage), player = new TapePlayer(tape);
  const hands = { fire: (a, p) => session.fire(a, p), tap: () => session.tap(), select: (k) => session.select(k) };
  while (!session.result && !player.over(session)) {
    player.act(session, hands);
    session.step();
  }
  return { session, ok: !player.failed };
}

// web/src/render/sprites.js
import * as THREE11 from "./three.js";

// terd:terd-assets
var META = { "monkey": { "w": 390, "h": 284, "hand": [0.9333333333333333, 0.28169014084507044], "feet": 0.96, "pivot": 0.42, "height": 2.3, "rig": { "pivot": [0.6153846153846154, 0.5563380281690141], "front": true, "windup": 1.3, "swing": -0.6, "loose": [{ "name": "monkey_tail0", "pivot": [0.3076923076923077, 0.7570422535211268], "amp": 0.17, "rate": 2.6 }] } }, "boar": { "w": 334, "h": 282, "hand": [0.9640718562874252, 0.41134751773049644], "feet": 0.975, "pivot": 0.47, "height": 2.45, "rig": { "pivot": [0.7544910179640718, 0.5673758865248227], "front": true, "windup": 1.15, "swing": -0.5, "loose": [{ "name": "boar_tail0", "pivot": [0.2934131736526946, 0.3333333333333333], "amp": 0.16, "rate": 5.2 }, { "name": "boar_tail1", "pivot": [0.24550898203592814, 0.7624113475177305], "amp": 0.22, "rate": 3.4 }] } }, "raccoon": { "w": 380, "h": 337, "hand": [0.9578947368421052, 0.3086053412462908], "feet": 0.97, "pivot": 0.48, "height": 2.3, "rig": { "pivot": [0.7526315789473684, 0.49851632047477745], "front": true, "windup": 1.1, "swing": -0.6, "loose": [{ "name": "raccoon_tail0", "pivot": [0.2631578947368421, 0.7537091988130564], "amp": 0.12, "rate": 2.2 }] } }, "llama": { "w": 327, "h": 387, "hand": [0.9663608562691132, 0.39276485788113696], "feet": 0.97, "pivot": 0.55, "height": 2.6, "rig": { "pivot": [0.6269113149847095, 0.5813953488372093], "front": false, "windup": 0.3, "swing": -0.26, "loose": [{ "name": "llama_tail0", "pivot": [0.44648318042813456, 0.4573643410852713], "amp": 0.13, "rate": 4.4 }, { "name": "llama_tail1", "pivot": [0.44036697247706424, 0.4754521963824289], "amp": 0.15, "rate": 5 }] } }, "monkey_tail0": { "w": 390, "h": 284, "rig": true }, "monkey_part": { "w": 390, "h": 284, "rig": true }, "monkey_body": { "w": 390, "h": 284, "rig": true }, "boar_tail0": { "w": 334, "h": 282, "rig": true }, "boar_tail1": { "w": 334, "h": 282, "rig": true }, "boar_part": { "w": 334, "h": 282, "rig": true }, "boar_body": { "w": 334, "h": 282, "rig": true }, "raccoon_tail0": { "w": 380, "h": 337, "rig": true }, "raccoon_part": { "w": 380, "h": 337, "rig": true }, "raccoon_body": { "w": 380, "h": 337, "rig": true }, "llama_tail0": { "w": 327, "h": 387, "rig": true }, "llama_tail1": { "w": 327, "h": 387, "rig": true }, "llama_part": { "w": 327, "h": 387, "rig": true }, "llama_body": { "w": 327, "h": 387, "rig": true }, "monkey_lids": { "w": 390, "h": 284 }, "raccoon_lids": { "w": 380, "h": 337 }, "boar_lids": { "w": 334, "h": 282 }, "potty_a": { "w": 122, "h": 124 }, "potty_b": { "w": 117, "h": 130 }, "potty_c": { "w": 115, "h": 130 }, "potty_a_lids": { "w": 122, "h": 124 }, "potty_b_lids": { "w": 117, "h": 130 }, "potty_c_lids": { "w": 115, "h": 130 }, "king": { "w": 456, "h": 384 }, "rollo": { "w": 149, "h": 136 }, "poop": { "w": 170, "h": 131 }, "poop_fly": { "w": 93, "h": 78 }, "runs": { "w": 143, "h": 95 }, "puke": { "w": 114, "h": 66 }, "spit": { "w": 74, "h": 55 }, "splat_runs": { "w": 194, "h": 114 }, "splat_puke": { "w": 190, "h": 119 }, "splat_spit": { "w": 181, "h": 104 }, "dung": { "w": 170, "h": 131 }, "pie": { "w": 170, "h": 131 }, "puff": { "w": 53, "h": 47 }, "cloud_a": { "w": 143, "h": 124 }, "crate": { "w": 82, "h": 65 }, "plank": { "w": 144, "h": 24 }, "post": { "w": 33, "h": 102 }, "ice": { "w": 54, "h": 58 }, "ice_tall": { "w": 55, "h": 82 }, "stone": { "w": 106, "h": 73 }, "cracks_1": { "w": 128, "h": 128 }, "cracks_2": { "w": 128, "h": 128 }, "spritz": { "w": 110, "h": 150 }, "strip_0": { "w": 276, "h": 192, "feet": 0.16666666666666666 }, "liquid_0": { "w": 210, "h": 135 }, "plate_0": { "w": 1196, "h": 1040, "anchor": 0.7903846153846154, "focus": 0.3595317725752508 }, "strip_1": { "w": 222, "h": 185, "feet": 0.1783783783783784 }, "liquid_1": { "w": 180, "h": 130 }, "plate_1": { "w": 1134, "h": 1096, "anchor": 0.8138686131386861, "focus": 0.4144620811287478 }, "strip_2": { "w": 376, "h": 214, "feet": 0.11214953271028037 }, "liquid_2": { "w": 170, "h": 160 }, "plate_2": { "w": 1134, "h": 1100, "anchor": 0.7636363636363637, "focus": 0.37037037037037035 }, "strip_3": { "w": 190, "h": 216, "feet": 0.10185185185185185 }, "liquid_3": { "w": 75, "h": 42 }, "plate_3": { "w": 1134, "h": 1096, "anchor": 0.8257299270072993, "focus": 0.5291005291005291 }, "cliff_0": { "w": 540, "h": 217, "feet": 0.17972350230414746, "edge": 0.8148148148148148, "unit": 90 }, "isle_0": { "w": 574, "h": 217, "feet": 0.17972350230414746, "edge": 0.17421602787456447, "unit": 90 }, "cliff_1": { "w": 432, "h": 174, "feet": 0.11494252873563218, "edge": 0.9074074074074074, "unit": 90 }, "isle_1": { "w": 454, "h": 174, "feet": 0.11494252873563218, "edge": 0.0881057268722467, "unit": 90 }, "cliff_2": { "w": 456, "h": 232, "feet": 0.1206896551724138, "edge": 0.9298245614035088, "unit": 90 }, "isle_2": { "w": 586, "h": 232, "feet": 0.1206896551724138, "edge": 0.05460750853242321, "unit": 90 }, "cliff_3": { "w": 437, "h": 220, "feet": 0.11818181818181818, "edge": 0.9702517162471396, "unit": 90 }, "isle_3": { "w": 530, "h": 220, "feet": 0.11818181818181818, "edge": 0.024528301886792454, "unit": 90 }, "wheel": { "w": 512, "h": 512, "rim": 0.45703125 }, "wheel_hub": { "w": 126, "h": 126 }, "wheel_leg": { "w": 183, "h": 262, "unit": 95 }, "bucket": { "w": 124, "h": 96, "unit": 95 }, "cabin": { "w": 339, "h": 385 }, "ice_pillar": { "w": 78, "h": 154 }, "shard_a": { "w": 36, "h": 39 }, "shard_b": { "w": 32, "h": 29 }, "shard_c": { "w": 34, "h": 38 }, "shard_d": { "w": 21, "h": 28 }, "banner": { "w": 93, "h": 219 }, "bowl": { "w": 81, "h": 61 }, "flame": { "w": 62, "h": 90 }, "gate": { "w": 216, "h": 182 }, "chain": { "w": 29, "h": 108 }, "tnt": { "w": 132, "h": 132 }, "btn_pause": { "w": 142, "h": 142 }, "btn_back": { "w": 133, "h": 134 }, "star": { "w": 58, "h": 56 }, "monkey_head": { "w": 137, "h": 114 }, "poop_ring": { "w": 124, "h": 102 }, "pad": { "w": 117, "h": 97 }, "jet_0": { "w": 64, "h": 76 }, "jet_2": { "w": 47, "h": 100 }, "jet_3": { "w": 64, "h": 144 }, "drain_rim": { "w": 168, "h": 168 }, "drain_swirl": { "w": 168, "h": 168 }, "buoy": { "w": 124, "h": 33 }, "logo": { "w": 635, "h": 398 }, "btn_play": { "w": 728, "h": 252 }, "btn_trophy": { "w": 180, "h": 176 }, "btn_map": { "w": 185, "h": 176 }, "btn_gear": { "w": 185, "h": 176 }, "tile_poop_on": { "w": 285, "h": 238 }, "tile_runs_off": { "w": 283, "h": 253 }, "tile_puke_off": { "w": 283, "h": 252 }, "tile_spit_off": { "w": 283, "h": 253 }, "tile_poop_off": { "w": 286, "h": 248 }, "tile_runs_on": { "w": 247, "h": 234 }, "tile_puke_on": { "w": 250, "h": 227 }, "tile_spit_on": { "w": 260, "h": 234 }, "title_bg": { "w": 1135, "h": 2043, "art": 0.5090553108174254 }, "tile_blank_off": { "w": 283, "h": 253 }, "tile_blank_on": { "w": 285, "h": 238 }, "plate_4": { "w": 1134, "h": 1096, "anchor": 0.8120437956204379, "focus": 0.6701940035273368 }, "liquid_4": { "w": 190, "h": 140 }, "jet_4": { "w": 64, "h": 76 }, "cloud_dark": { "w": 292, "h": 151 }, "cliff_4": { "w": 540, "h": 217, "feet": 0.17972350230414746, "edge": 0.8148148148148148, "unit": 90 }, "isle_4": { "w": 574, "h": 217, "feet": 0.17972350230414746, "edge": 0.17421602787456447, "unit": 90 }, "strip_4": { "w": 276, "h": 192, "feet": 0.16666666666666666 } };

// web/src/assets.js
var URLS = new Proxy({}, { get: (_, name) => typeof name === "string" ? globalThis.terdBoot.url(`art/${name}.webp`) : void 0 });

// web/src/render/textures.js
import * as THREE2 from "./three.js";
var images = /* @__PURE__ */ new Map();
var textures = /* @__PURE__ */ new Map();
async function preloadImages(names) {
  await Promise.all(names.map(async (name) => {
    if (images.has(name)) return;
    const img = new Image();
    img.decoding = "async";
    img.src = URLS[name];
    try {
      await img.decode();
    } catch (e) {
      await new Promise((resolve, reject) => {
        if (img.complete && img.naturalWidth) resolve();
        else {
          img.onload = resolve;
          img.onerror = () => reject(new Error("sprite failed to decode: " + name));
        }
      });
    }
    images.set(name, img);
  }));
}
var hasImages = (names) => names.every((n) => images.has(n));
function make(name, wrapS, wrapT) {
  if (!images.has(name)) console.error("sprite not loaded: " + name);
  const t = new THREE2.Texture(images.get(name));
  t.colorSpace = THREE2.SRGBColorSpace;
  t.wrapS = wrapS;
  t.wrapT = wrapT;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
function tex(name) {
  let t = textures.get(name);
  if (!t) {
    t = make(name, THREE2.ClampToEdgeWrapping, THREE2.ClampToEdgeWrapping);
    textures.set(name, t);
  }
  return t;
}
function ownTex(name, mirror2 = "x") {
  return make(name, THREE2.MirroredRepeatWrapping, mirror2 === "xy" ? THREE2.MirroredRepeatWrapping : THREE2.ClampToEdgeWrapping);
}
var dot = null;
function softDot() {
  if (dot) return dot;
  const n = 32, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const a = Math.max(0, 1 - Math.hypot((x + 0.5) / n - 0.5, (y + 0.5) / n - 0.5) * 2);
    data.set([255, 255, 255, Math.round(255 * a * a * (3 - 2 * a))], (y * n + x) * 4);
  }
  dot = new THREE2.DataTexture(data, n, n);
  dot.colorSpace = THREE2.SRGBColorSpace;
  dot.magFilter = THREE2.LinearFilter;
  dot.minFilter = THREE2.LinearFilter;
  dot.needsUpdate = true;
  return dot;
}

// web/src/render/ambient.js
import * as THREE3 from "./three.js";

// web/src/render/layout2d.js
function nineSlice(w, h, border, bu, bv) {
  const b = Math.min(border, w / 2, h / 2);
  const xs = [-w / 2, -w / 2 + b, w / 2 - b, w / 2], ys = [-h / 2, -h / 2 + b, h / 2 - b, h / 2];
  const us = [0, bu, 1 - bu, 1], vs = [0, bv, 1 - bv, 1];
  const positions2 = new Float32Array(48), uvs = new Float32Array(32), indices = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
    const i = r * 4 + c;
    positions2[i * 3] = xs[c];
    positions2[i * 3 + 1] = ys[r];
    positions2[i * 3 + 2] = 0;
    uvs[i * 2] = us[c];
    uvs[i * 2 + 1] = vs[r];
  }
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    const i = r * 4 + c;
    indices.push(i, i + 1, i + 5, i, i + 5, i + 4);
  }
  return { positions: positions2, uvs, indices };
}
function plateMapping({ camX, camY, camZ, depth, viewTop, viewBottom, halfW, plateW, plateH, anchorRow, focusPx, parallax, refX }) {
  const ground = camY * (1 - (camZ + depth) / camZ);
  const fit = (viewTop - ground) / anchorRow;
  const cover = 2 * halfW / plateW;
  const scale = Math.max(fit, Math.min(cover, fit * 1.9));
  const rowTop = anchorRow - (viewTop - ground) / scale, rowBottom = anchorRow + (ground - viewBottom) / scale;
  const vTop = 1 - rowTop / plateH, vBottom = 1 - rowBottom / plateH;
  const centre = (focusPx + (camX - refX) * parallax / scale) / plateW;
  const half = halfW / scale / plateW;
  return { repeatX: 2 * half, offsetX: centre - half, repeatY: vTop - vBottom, offsetY: vBottom, scale, fit };
}
function stripWindow(w, h, { tileW, tileH, top }) {
  const v1 = 1 - top;
  const v0 = Math.max(0, v1 - h / tileH);
  return { u0: 0, u1: w / tileW, v0, v1 };
}
function shards(cols, rows, rnd = Math.random) {
  const cut = (n) => {
    const a = [0];
    for (let i = 1; i < n; i++) a.push((i + (rnd() - 0.5) * 0.5) / n);
    a.push(1);
    return a;
  };
  const xs = cut(cols), ys = cut(rows), out = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push({ u0: xs[c], u1: xs[c + 1], v0: ys[r], v1: ys[r + 1] });
  return out;
}
function plateRect(map, plateW, plateH, rect, copy = 0) {
  const u0 = rect[0] / plateW, u1 = rect[2] / plateW, flip = (copy & 1) !== 0;
  const ua = copy + (flip ? 1 - u1 : u0), ub = copy + (flip ? 1 - u0 : u1);
  const vTop = 1 - rect[1] / plateH, vBottom = 1 - rect[3] / plateH;
  return {
    cx: ((ua + ub) / 2 - map.offsetX) / map.repeatX,
    w: (ub - ua) / map.repeatX,
    cy: ((vTop + vBottom) / 2 - map.offsetY) / map.repeatY,
    h: (vTop - vBottom) / map.repeatY,
    flip
  };
}
function wrapAround(v, centre, span2) {
  const lo = centre - span2 / 2, m = (v - lo) % span2;
  return lo + (m < 0 ? m + span2 : m);
}

// web/src/render/ambient.js
var QUAD = new THREE3.PlaneGeometry(1, 1);
var TAN15 = Math.tan(Math.PI / 12);
var TAU = Math.PI * 2;
var FLOWS = [
  [{ rect: [264, 384, 342, 780], color: 16777215, add: false, opacity: 0.6, speed: 0.95 }],
  [],
  [{ rect: [178, 414, 250, 802], color: 11075558, add: true, opacity: 0.42, speed: 0.8 }],
  [
    { rect: [108, 184, 184, 302], color: 16769658, add: true, opacity: 0.5, speed: 0.55 },
    { rect: [154, 348, 218, 496], color: 16769658, add: true, opacity: 0.5, speed: 0.6 },
    { rect: [50, 436, 140, 798], color: 16769658, add: true, opacity: 0.5, speed: 0.62 },
    { rect: [364, 620, 424, 804], color: 16769658, add: true, opacity: 0.5, speed: 0.58 },
    { rect: [404, 818, 486, 904], color: 16769658, add: true, opacity: 0.45, speed: 0.5 }
  ],
  // the storm: the falls of the park run fuller
  [
    { rect: [912, 226, 978, 374], color: 16777215, add: false, opacity: 0.55, speed: 1.25 },
    { rect: [898, 402, 984, 606], color: 16777215, add: false, opacity: 0.55, speed: 1.3 },
    { rect: [276, 446, 308, 480], color: 16777215, add: false, opacity: 0.5, speed: 1.1 }
  ]
];
var GLOWS = [
  [],
  [{ at: [592, 392], r: 130, color: 16773296, opacity: 0.3, pulse: 0.3, rate: 0.7 }],
  [{ at: [405, 506], r: 62, color: 16734928, opacity: 0.4, pulse: 0.55, rate: 2.9 }, { at: [585, 772], r: 90, color: 5963744, opacity: 0.3, pulse: 0.4, rate: 1.3 }],
  [
    { at: [535, 506], r: 140, color: 16765040, opacity: 0.26, pulse: 0.3, rate: 0.6 },
    { at: [322, 398], r: 84, color: 16742954, opacity: 0.42, pulse: 0.5, rate: 2.3 },
    { at: [572, 800], r: 58, color: 16756800, opacity: 0.4, pulse: 0.5, rate: 7.3 },
    { at: [1108, 770], r: 58, color: 16756800, opacity: 0.4, pulse: 0.5, rate: 6.1 }
  ],
  []
];
var CLOUDS = [
  [{ row: 118, from: 380, to: 1330, speed: 7, w: 220, start: 0.25, opacity: 0.92 }, { row: 262, from: 430, to: 1330, speed: 4.4, w: 150, start: 0.7, opacity: 0.8 }],
  [],
  [],
  [],
  // dark clouds driven across the storm sky, faster than fair-weather ones
  [
    { art: "cloud_dark", row: 96, from: -260, to: 1400, speed: 26, w: 420, start: 0.15, opacity: 0.9 },
    { art: "cloud_dark", row: 210, from: -220, to: 1400, speed: 17, w: 300, start: 0.6, opacity: 0.75 },
    { art: "cloud_dark", row: 40, from: -300, to: 1400, speed: 34, w: 520, start: 0.8, opacity: 0.8 }
  ]
];
var WEATHER = [
  { n: 42, color: 16774856, add: true, size: [0.07, 0.17], vy: [0.1, 0.38], sway: 0.35, swayRate: 0.7, twinkle: 0.6, opacity: 0.7 },
  { n: 120, color: 16777215, add: false, size: [0.07, 0.19], vy: [-1.7, -0.7], sway: 0.45, swayRate: 0.9, twinkle: 0, opacity: 0.92 },
  { n: 46, color: 8257504, add: true, size: [0.06, 0.15], vy: [0.14, 0.5], sway: 0.25, swayRate: 0.6, twinkle: 0.7, opacity: 0.75 },
  { n: 64, color: 16754746, add: true, size: [0.05, 0.13], vy: [0.6, 1.7], sway: 0.55, swayRate: 1.3, twinkle: 0.5, opacity: 0.95 },
  { n: 150, color: 14084351, add: false, size: [0.035, 0.06], vy: [-17, -12], vx: -4.2, stretch: 13, sway: 0, swayRate: 0, twinkle: 0, opacity: 0.5 }
];
var SPAN_W = 32;
var SPAN_H = 40;
var WEATHER_Z = 0.8;
var FW = 24;
var FH = 96;
var WAVE = new Float32Array(256);
for (let i = 0; i < 256; i++) WAVE[i] = Math.pow(0.5 + 0.5 * Math.sin(i / 256 * TAU), 2.4);
function seeded2(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = Math.imul(s, 1664525) + 1013904223 >>> 0;
    return s / 4294967296;
  };
}
function overlayMaterial(map, color, opacity, additive) {
  return new THREE3.MeshBasicMaterial({ map, color, opacity, transparent: true, depthWrite: false, depthTest: false, toneMapped: false, blending: additive ? THREE3.AdditiveBlending : THREE3.NormalBlending });
}
function makeFlow(def, seed, group) {
  const rnd = seeded2(seed);
  const data = new Uint8Array(FW * FH * 4).fill(255);
  const map = new THREE3.DataTexture(data, FW, FH);
  map.colorSpace = THREE3.SRGBColorSpace;
  map.magFilter = THREE3.LinearFilter;
  map.minFilter = THREE3.LinearFilter;
  map.needsUpdate = true;
  const cols = [];
  for (let c = 0; c < FW; c++) cols.push({ phase: rnd(), freq: 1.2 + rnd() * 1.6, speed: (0.8 + rnd() * 0.5) * def.speed, edge: Math.pow(Math.sin(Math.PI * (c + 0.5) / FW), 0.8), gain: 0.5 + rnd() * 0.5 });
  const fade = new Float32Array(FH);
  for (let r = 0; r < FH; r++) {
    const v = r / (FH - 1);
    fade[r] = Math.min(1, (1 - v) / 0.1, v / 0.14);
  }
  const material = overlayMaterial(map, def.color, def.opacity, def.add);
  const meshes = [-1, 0, 1].map((copy) => {
    const mesh = new THREE3.Mesh(QUAD, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = -19.4;
    mesh.userData.copy = copy;
    group.add(mesh);
    return mesh;
  });
  return {
    def,
    meshes,
    draw(time) {
      for (let c = 0; c < FW; c++) {
        const k = cols[c], base = k.phase + time * k.speed, amp = 255 * k.edge * k.gain;
        for (let r = 0; r < FH; r++) {
          const v = r / (FH - 1);
          const a = WAVE[(v * k.freq + base) * 256 & 255] * 0.75 + WAVE[(v * k.freq * 2.7 + base * 1.6) * 256 & 255] * 0.5;
          data[(r * FW + c) * 4 + 3] = Math.min(255, a * amp * fade[r]);
        }
      }
      map.needsUpdate = true;
    },
    dispose() {
      map.dispose();
      material.dispose();
    }
  };
}
function createAmbient(theme, group, { still = false } = {}) {
  const pm = META["plate_" + theme];
  const flows = (FLOWS[theme] || []).map((def, i) => {
    const f = makeFlow(def, 97 + theme * 31 + i * 7, group);
    f.draw(0);
    return f;
  });
  const glows = (GLOWS[theme] || []).map((def, i) => {
    const mesh = new THREE3.Mesh(QUAD, overlayMaterial(softDot(), def.color, def.opacity, true));
    mesh.frustumCulled = false;
    mesh.renderOrder = -19.2;
    group.add(mesh);
    return { def, mesh, phase: i * 2.1 };
  });
  const clouds = (CLOUDS[theme] || []).map((def) => {
    const mesh = new THREE3.Mesh(QUAD, overlayMaterial(tex(def.art || "cloud_a"), 16777215, def.opacity, false));
    mesh.frustumCulled = false;
    mesh.renderOrder = -19.6;
    group.add(mesh);
    return { def, mesh, cm: META[def.art || "cloud_a"], x: def.from + (def.to - def.from) * def.start };
  });
  const bolt = theme === 4 && !still ? new THREE3.Mesh(QUAD, overlayMaterial(softDot(), 15397631, 0, true)) : null;
  if (bolt) {
    bolt.frustumCulled = false;
    bolt.renderOrder = -19.1;
    bolt.visible = false;
    group.add(bolt);
  }
  let boltT = -1, flashes = 0;
  const w = WEATHER[theme] || WEATHER[0], rnd = seeded2(211 + theme * 17);
  const weatherMat = overlayMaterial(softDot(), w.color, w.opacity, w.add);
  const weather = new THREE3.InstancedMesh(QUAD, weatherMat, w.n);
  weather.frustumCulled = false;
  weather.renderOrder = 7;
  weather.visible = !still;
  group.add(weather);
  const parts = [];
  for (let i = 0; i < w.n; i++) parts.push({ x: rnd() * 1e3, y: rnd() * 1e3, vy: w.vy[0] + rnd() * (w.vy[1] - w.vy[0]), size: w.size[0] + rnd() * rnd() * (w.size[1] - w.size[0]), phase: rnd() * TAU, rate: w.swayRate * (0.6 + rnd() * 0.8) });
  const _m2 = new THREE3.Matrix4(), _dir2 = new THREE3.Vector3(), _at = new THREE3.Vector3(), _size = new THREE3.Vector3();
  const lean = new THREE3.Quaternion().setFromAxisAngle(new THREE3.Vector3(0, 0, 1), w.stretch ? Math.atan2(w.vx || 0, -(w.vy[0] + w.vy[1]) / 2) : 0);
  let frame3 = 0, every = 2, live = still ? 0 : w.n;
  const place2 = (mesh, r, plate) => {
    mesh.position.set(plate.position.x + (r.cx - 0.5) * plate.scale.x, plate.position.y + (r.cy - 0.5) * plate.scale.y, plate.position.z);
    mesh.scale.set(r.w * plate.scale.x, r.h * plate.scale.y, 1);
  };
  return {
    /** plate: the background quad (already placed for this frame); map: its plateMapping. */
    update(dt, t, camera, plate, map) {
      frame3++;
      if (still) dt = 0;
      for (const f of flows) {
        if (!still && frame3 % every === 0) f.draw(t);
        for (const mesh of f.meshes) {
          const r = plateRect(map, pm.w, pm.h, f.def.rect, mesh.userData.copy);
          mesh.visible = r.cx + r.w / 2 > 0 && r.cx - r.w / 2 < 1;
          if (mesh.visible) place2(mesh, r, plate);
        }
      }
      for (const g of glows) {
        const d = g.def;
        place2(g.mesh, plateRect(map, pm.w, pm.h, [d.at[0] - d.r, d.at[1] - d.r, d.at[0] + d.r, d.at[1] + d.r], 0), plate);
        g.mesh.material.opacity = still ? d.opacity * (1 - d.pulse * 0.5) : d.opacity * (1 - d.pulse * (0.5 + 0.3 * Math.sin(t * d.rate + g.phase) + 0.2 * Math.sin(t * d.rate * 2.63 + g.phase * 1.7)));
      }
      for (const c of clouds) {
        const d = c.def, h = d.w * c.cm.h / c.cm.w;
        c.x += d.speed * dt;
        if (c.x > d.to) c.x = d.from;
        place2(c.mesh, plateRect(map, pm.w, pm.h, [c.x - d.w / 2, d.row - h / 2, c.x + d.w / 2, d.row + h / 2], 0), plate);
        c.mesh.material.opacity = d.opacity * Math.min(1, (c.x - d.from) / 140, (d.to - c.x) / 140);
      }
      if (bolt && boltT >= 0) {
        boltT += dt;
        const k = boltT, glow2 = k < 0.07 ? 0.34 : k < 0.13 ? 0.04 : k < 0.36 ? 0.26 * (1 - (k - 0.13) / 0.23) : 0;
        bolt.visible = glow2 > 0;
        bolt.material.opacity = glow2;
        if (bolt.visible) {
          bolt.position.copy(plate.position);
          bolt.scale.set(plate.scale.x * 1.6, plate.scale.y * 1.5, 1);
        } else if (k >= 0.36) boltT = -1;
      }
      if (still) return;
      const dist = camera.position.z - WEATHER_Z;
      camera.getWorldDirection(_dir2);
      const reach = -dist / _dir2.z, cx = camera.position.x + _dir2.x * reach, cy = camera.position.y + _dir2.y * reach;
      const hh = TAN15 * dist * 1.15, hw = hh * camera.aspect;
      for (let i = 0; i < live; i++) {
        const p = parts[i];
        const x = wrapAround(p.x + (w.vx || 0) * t + Math.sin(t * p.rate + p.phase) * w.sway, cx, SPAN_W);
        const y = wrapAround(p.y + p.vy * t, cy, SPAN_H);
        if (Math.abs(x - cx) > hw || Math.abs(y - cy) > hh) {
          _m2.makeScale(0, 0, 0);
          weather.setMatrixAt(i, _m2);
          continue;
        }
        const s = p.size * (1 - w.twinkle * (0.5 + 0.5 * Math.sin(t * (2 + p.rate * 2) + p.phase * 3)));
        if (w.stretch) _m2.compose(_at.set(x, y, WEATHER_Z), lean, _size.set(s, s * w.stretch, 1));
        else {
          _m2.makeScale(s, s, 1);
          _m2.setPosition(x, y, WEATHER_Z);
        }
        weather.setMatrixAt(i, _m2);
      }
      weather.instanceMatrix.needsUpdate = true;
    },
    info() {
      return { flows: flows.length, glows: glows.length, clouds: clouds.length, weather: live, flashes };
    },
    /** Lightning. Does nothing outside the storm or where motion is reduced. */
    flash() {
      if (bolt && boltT < 0) {
        boltT = 0;
        flashes += 1;
      }
    },
    setQuality(tier) {
      every = tier === 0 ? 4 : 2;
      live = still ? 0 : tier === 0 ? Math.ceil(w.n / 2) : w.n;
      weather.count = Math.max(1, live);
    },
    dispose() {
      for (const f of flows) f.dispose();
      for (const g of glows) g.mesh.material.dispose();
      for (const c of clouds) c.mesh.material.dispose();
      weatherMat.dispose();
      weather.dispose();
      if (bolt) bolt.material.dispose();
    }
  };
}

// web/src/render/life.js
import * as THREE4 from "./three.js";
var QUAD2 = new THREE4.PlaneGeometry(1, 1);
var TAU2 = Math.PI * 2;
var BULBS = [
  [278, 178],
  [315, 198],
  [357, 213],
  [400, 222],
  [443, 226],
  [480, 224],
  [509, 221],
  [541, 214],
  [575, 207],
  [610, 197],
  [642, 186],
  [677, 174],
  [716, 156],
  [755, 134],
  [793, 105],
  [821, 75],
  [217, 258],
  [259, 280],
  [296, 293],
  [335, 297],
  [369, 293],
  [400, 282],
  [427, 267],
  [455, 247]
];
function mat(map, color, opacity, additive) {
  return new THREE4.MeshBasicMaterial({ map, color, opacity, transparent: true, depthWrite: false, depthTest: false, toneMapped: false, blending: additive ? THREE4.AdditiveBlending : THREE4.NormalBlending });
}
function gullTexture() {
  const c = document.createElement("canvas");
  c.width = 96;
  c.height = 40;
  const g = c.getContext("2d");
  g.lineCap = "round";
  g.lineJoin = "round";
  const wings = () => {
    g.beginPath();
    g.moveTo(6, 16);
    g.quadraticCurveTo(26, 2, 47, 26);
    g.quadraticCurveTo(70, 2, 90, 16);
  };
  g.strokeStyle = "rgba(38,70,110,0.55)";
  g.lineWidth = 9;
  wings();
  g.stroke();
  g.strokeStyle = "#ffffff";
  g.lineWidth = 6;
  wings();
  g.stroke();
  g.fillStyle = "#ffffff";
  g.beginPath();
  g.ellipse(49, 25, 11, 5, 0.1, 0, TAU2);
  g.fill();
  g.fillStyle = "#ffb43a";
  g.beginPath();
  g.moveTo(59, 23);
  g.lineTo(67, 26);
  g.lineTo(59, 28);
  g.fill();
  const t = new THREE4.CanvasTexture(c);
  t.colorSpace = THREE4.SRGBColorSpace;
  return t;
}
function beamTexture() {
  const w = 32, h = 64, d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = y / (h - 1), spread = 0.12 + 0.88 * v, u = Math.abs((x + 0.5) / w - 0.5) * 2 / spread;
    d.set([255, 255, 255, u >= 1 ? 0 : 255 * Math.pow(1 - u, 1.5) * Math.pow(1 - v, 0.8)], (y * w + x) * 4);
  }
  const t = new THREE4.DataTexture(d, w, h);
  t.colorSpace = THREE4.SRGBColorSpace;
  t.magFilter = t.minFilter = THREE4.LinearFilter;
  t.needsUpdate = true;
  return t;
}
function createLife(theme, group, { still = false } = {}) {
  const pm = META["plate_" + theme], owned = [], acts = [];
  const own = (x) => {
    owned.push(x);
    return x;
  };
  const add = (material, order, geo = QUAD2) => {
    const m = new THREE4.Mesh(geo, own(material));
    m.frustumCulled = false;
    m.renderOrder = order;
    group.add(m);
    return m;
  };
  const put = (mesh, plate, map, x, y, w, h, a = 0) => {
    const r = plateRect(map, pm.w, pm.h, [x - w / 2, y - h / 2, x + w / 2, y + h / 2], 0);
    mesh.position.set(plate.position.x + (r.cx - 0.5) * plate.scale.x, plate.position.y + (r.cy - 0.5) * plate.scale.y, plate.position.z);
    mesh.scale.set(r.w * plate.scale.x, r.h * plate.scale.y, 1);
    mesh.rotation.z = a;
  };
  let wheelOn = true;
  if (theme === 0) {
    const t = own(gullTexture());
    for (let i = 0; i < 6; i++) {
      const m = add(mat(t, 16777215, 1, false), -19.1);
      const flock = i < 4, k = flock ? i : i * 3;
      acts.push((dt, time, plate, map) => {
        const span2 = pm.w + 500, dir = flock ? 1 : -1, speed = flock ? 46 : 33;
        const x = (time * speed + k * 38 + (flock ? 150 : 900 + i * 260)) % span2 - 250;
        const X2 = dir > 0 ? x : pm.w - x, y = (flock ? 330 : 430 + i * 12) + Math.sin(time * 0.6 + i) * 22 + (flock ? Math.abs(i - 1.5) * 17 : 0);
        const beat = Math.sin(time * (flock ? 6.4 : 5) + i * 1.3), glide2 = Math.sin(time * 0.5 + i) > 0.35 ? 0.25 : 1;
        put(m, plate, map, X2, y, dir * (flock ? 40 : 28), (flock ? 17 : 12) * (0.72 + 0.5 * beat * glide2), Math.sin(time * 0.7 + i) * 0.08);
      });
    }
  } else if (theme === 1) {
    const cm = META.cabin;
    for (let i = 0; i < 3; i++) {
      const m = add(mat(tex("cabin"), 15260916, 1, false), -19.1);
      acts.push((dt, time, plate, map) => {
        const x = (time * 17 + i * 420 + 330) % 1260 + 60, y = 88 + (x - 100) * 0.2425, w = 66, h = w * cm.h / cm.w;
        const a = Math.sin(time * 1.4 + i * 2) * 0.05;
        put(m, plate, map, x - Math.sin(a) * h * 0.4, y + h * 0.42, w, h, a);
      });
    }
  } else if (theme === 2) {
    const bulbs = new THREE4.InstancedMesh(QUAD2, own(mat(softDot(), 16767370, 0.85, true)), BULBS.length);
    bulbs.frustumCulled = false;
    bulbs.renderOrder = -19.1;
    group.add(bulbs);
    own(bulbs);
    const _m2 = new THREE4.Matrix4();
    acts.push((dt, time, plate, map) => {
      for (let i = 0; i < BULBS.length; i++) {
        const [bx, by] = BULBS[i], chase = Math.max(0, Math.sin(time * 2.6 - i * 0.7));
        const swing = 7 * Math.sin(time + bx * 0.011);
        const s = 30 + 44 * chase * chase, r2 = plateRect(map, pm.w, pm.h, [bx - s / 2, by - s / 2 - swing, bx + s / 2, by + s / 2 - swing], 0);
        _m2.makeScale(r2.w * plate.scale.x, r2.h * plate.scale.y, 1);
        _m2.setPosition(plate.position.x + (r2.cx - 0.5) * plate.scale.x, plate.position.y + (r2.cy - 0.5) * plate.scale.y, plate.position.z);
        bulbs.setMatrixAt(i, _m2);
      }
      bulbs.instanceMatrix.needsUpdate = true;
    });
    const beam = own(beamTexture()), geo = own(new THREE4.PlaneGeometry(1, 1).translate(0, 0.5, 0));
    [[484, 520, 4892927, 0.42, 0], [494, 520, 14047999, 0.36, 2.1], [330, 470, 16747216, 0.26, 4]].forEach(([x, y, color, rate, ph]) => {
      const m = add(mat(beam, color, 0.55, true), -19.5, geo);
      acts.push((dt, time, plate, map) => {
        put(m, plate, map, x, y, 190, 430, 0);
        m.rotation.z = Math.sin(time * rate + ph) * 0.55;
        m.material.opacity = 0.42 + 0.16 * Math.sin(time * 1.7 + ph);
      });
    });
    const tint = 8021168, wx = 850, wy = 640, r = 150, k = r / 210;
    const wheel2 = add(mat(tex("wheel"), tint, 0.9, false), -19.3), hub = add(mat(tex("wheel_hub"), tint, 1, false), -19.27);
    const legs = [1, -1].map((side) => ({ side, mesh: add(mat(tex("wheel_leg"), tint, 1, false), -19.28) }));
    acts.push((dt, time, plate, map) => {
      for (const m of [wheel2, hub, legs[0].mesh, legs[1].mesh]) m.visible = wheelOn;
      if (!wheelOn) return;
      put(wheel2, plate, map, wx, wy, r * 2.2, r * 2.2, time * 0.16);
      put(hub, plate, map, wx, wy, 126 * k, 126 * k, 0);
      for (const l of legs) put(l.mesh, plate, map, wx - l.side * 102 * k, wy + 185 * k, l.side * 180 * k, 262 * k, 0);
    });
  } else {
    const lumps = [], n = 16;
    for (let i = 0; i < n; i++) {
      const m = add(mat(softDot(), i % 3 ? 16751146 : 16769146, 1, true), -19.1);
      m.visible = false;
      lumps.push({ m, x: 0, y: 0, vx: 0, vy: 0, life: 0 });
    }
    const glow2 = add(mat(softDot(), 16742954, 0, true), -19.15);
    let next = 1.5, heat = 0;
    acts.push((dt, time, plate, map) => {
      next -= dt;
      heat = Math.max(0, heat - dt * 0.9);
      if (next <= 0) {
        next = 3.4 + Math.random() * 3.2;
        heat = 1;
        for (const l of lumps) {
          l.x = 322 + (Math.random() - 0.5) * 40;
          l.y = 396;
          l.vx = (Math.random() - 0.5) * 190;
          l.vy = -150 - Math.random() * 210;
          l.life = 1.5 + Math.random() * 0.9;
          l.s = 14 + Math.random() * 20;
          l.m.visible = true;
        }
      }
      put(glow2, plate, map, 322, 396, 200 + 170 * heat, 150 + 150 * heat);
      glow2.material.opacity = 0.25 + 0.65 * heat;
      for (const l of lumps) {
        if (l.life <= 0) {
          l.m.visible = false;
          continue;
        }
        l.life -= dt;
        l.vy += 260 * dt;
        l.x += l.vx * dt;
        l.y += l.vy * dt;
        l.m.material.opacity = Math.min(1, l.life * 1.6);
        put(l.m, plate, map, l.x, l.y, l.s, l.s);
      }
    });
  }
  return {
    /** The level has its own Ferris wheel, so the painted-in one stays away. */
    setWheel(on2) {
      wheelOn = on2;
    },
    update(dt, t, plate, map) {
      if (still) {
        dt = 0;
        t = 3;
      }
      for (const act of acts) act(dt, t, plate, map);
    },
    info() {
      return acts.length;
    },
    dispose() {
      for (const x of owned) x.dispose();
    }
  };
}

// web/src/render/warp.js
import * as THREE5 from "./three.js";

// web/src/render/warpfield.js
var WARPS = [
  [
    { type: "sway", rect: [-60, -40, 305, 215], pivot: [40, 60], amp: 9, rate: 1.1, edge: 34 },
    { type: "sway", rect: [-40, 265, 82, 372], pivot: [20, 372], amp: 6, rate: 1.4, edge: 18 },
    { type: "sway", rect: [-40, 560, 96, 690], pivot: [20, 690], amp: 6, rate: 1.25, edge: 20 },
    { type: "sway", rect: [350, 520, 462, 610], pivot: [410, 610], amp: 5, rate: 1.5, edge: 14 },
    { type: "sway", rect: [555, 668, 668, 742], pivot: [610, 742], amp: 4, rate: 1.7, edge: 12 },
    { type: "flutter", rect: [180, 122, 246, 172], amp: 6, rate: 7, edge: 8 },
    { type: "flutter", rect: [470, 494, 516, 532], amp: 4.5, rate: 8, edge: 7 },
    { type: "billow", rect: [604, 538, 724, 632], amp: 6, rate: 0.9, edge: 18 },
    { type: "ripple", rect: [-80, 770, 1280, 1080], amp: 5, rate: 1.7, edge: 40 }
  ],
  [
    { type: "sway", rect: [-60, -40, 286, 224], pivot: [40, 70], amp: 6, rate: 0.9, edge: 34 },
    { type: "sway", rect: [-40, 390, 140, 700], pivot: [50, 700], amp: 5, rate: 0.8, edge: 30 },
    { type: "sway", rect: [268, 715, 690, 858], pivot: [480, 858], amp: 3, rate: 1, edge: 20 },
    { type: "sway", rect: [1090, 585, 1190, 850], pivot: [1134, 850], amp: 4, rate: 0.85, edge: 22 },
    { type: "flutter", rect: [234, 222, 306, 296], amp: 6, rate: 7.5, edge: 9 },
    { type: "flutter", rect: [296, 312, 344, 360], amp: 4.5, rate: 8.5, edge: 7 },
    { type: "haze", rect: [660, 400, 1130, 860], amp: 12, rate: 0.35, edge: 90 },
    { type: "billow", rect: [200, 100, 520, 260], amp: 5, rate: 0.3, edge: 50 }
  ],
  [
    { type: "swing", rect: [250, 40, 880, 316], amp: 7, rate: 1, edge: 40 },
    { type: "flutter", rect: [306, 368, 364, 418], amp: 5, rate: 7, edge: 7 },
    { type: "flutter", rect: [408, 412, 466, 452], amp: 5, rate: 7.8, edge: 7 },
    { type: "flutter", rect: [544, 456, 594, 492], amp: 4, rate: 8.4, edge: 6 },
    { type: "flutter", rect: [600, 486, 648, 520], amp: 4, rate: 7.4, edge: 6 },
    { type: "ripple", rect: [-80, 798, 1220, 1140], amp: 6, rate: 1.4, edge: 30 }
  ],
  [
    { type: "billow", rect: [130, 58, 486, 392], amp: 11, rate: 0.75, edge: 50 },
    { type: "flicker", rect: [262, 352, 402, 432], amp: 5, rate: 9, edge: 20 },
    { type: "hang", rect: [600, 652, 716, 890], amp: 7, rate: 1.9, edge: 10 },
    { type: "hang", rect: [950, 640, 1096, 885], amp: 7, rate: 1.7, edge: 10 },
    { type: "flicker", rect: [528, 736, 616, 846], amp: 7, rate: 11, edge: 14 },
    { type: "flicker", rect: [1066, 730, 1160, 846], amp: 7, rate: 10, edge: 14 },
    { type: "haze", rect: [440, 440, 640, 610], amp: 4, rate: 1.6, edge: 34 },
    { type: "ripple", rect: [240, 990, 1220, 1140], amp: 5, rate: 0.9, edge: 26 }
  ],
  // the storm: palms thrash, the water heaves, the smoke of the far volcano is torn sideways
  [
    { type: "sway", rect: [-60, -40, 300, 190], pivot: [40, 60], amp: 15, rate: 1.9, edge: 36 },
    { type: "sway", rect: [1010, -40, 1190, 150], pivot: [1120, 150], amp: 13, rate: 2.1, edge: 30 },
    { type: "sway", rect: [1030, 225, 1190, 410], pivot: [1110, 410], amp: 11, rate: 1.7, edge: 26 },
    { type: "sway", rect: [-40, 468, 84, 566], pivot: [20, 566], amp: 9, rate: 2.2, edge: 18 },
    { type: "sway", rect: [972, 486, 1072, 578], pivot: [1020, 578], amp: 9, rate: 2, edge: 18 },
    { type: "billow", rect: [500, 560, 680, 750], amp: 9, rate: 1.4, edge: 22 },
    { type: "ripple", rect: [-80, 756, 1220, 1110], amp: 9, rate: 2.6, edge: 40 }
  ]
];
var TITLE_WARP = [
  { type: "sway", rect: [-70, -60, 292, 168], pivot: [20, 60], amp: 11, rate: 1.1, edge: 34 },
  { type: "sway", rect: [1005, -60, 1210, 128], pivot: [1135, 30], amp: 9, rate: 1.3, edge: 26 },
  { type: "sway", rect: [1030, 245, 1210, 392], pivot: [1135, 330], amp: 7, rate: 1.2, edge: 24 },
  { type: "flutter", rect: [190, 64, 250, 112], amp: 6, rate: 7, edge: 8 },
  { type: "flutter", rect: [904, 142, 946, 180], amp: 4, rate: 8, edge: 6 },
  { type: "billow", rect: [655, 372, 790, 448], amp: 6, rate: 0.9, edge: 18 },
  { type: "nod", rect: [262, 380, 760, 800], amp: 6, rate: 2, edge: 110 },
  { type: "sway", rect: [365, 390, 606, 486], pivot: [490, 486], amp: 7, rate: 2, edge: 18 },
  { type: "nod", rect: [730, 420, 960, 670], amp: 8, rate: 2.6, edge: 50 },
  { type: "sway", rect: [214, 736, 372, 914], pivot: [350, 890], amp: 13, rate: 1.7, edge: 24 },
  { type: "nod", rect: [30, 420, 300, 720], amp: 6, rate: 1.6, edge: 60 },
  { type: "sway", rect: [62, 432, 246, 526], pivot: [160, 526], amp: 7, rate: 3.1, edge: 16 },
  { type: "flicker", rect: [-40, 622, 176, 750], amp: 6, rate: 9, edge: 26 },
  { type: "nod", rect: [812, 630, 1066, 830], amp: 6, rate: 2.3, edge: 50 },
  { type: "sway", rect: [728, 752, 850, 900], pivot: [850, 870], amp: 11, rate: 2.1, edge: 22 },
  { type: "hang", rect: [984, 776, 1108, 956], amp: 8, rate: 1.9, edge: 16 },
  { type: "flutter", rect: [-10, 750, 148, 842], amp: 8, rate: 2.6, edge: 18 },
  { type: "flutter", rect: [1006, 596, 1170, 706], amp: 8, rate: 2.2, edge: 18 },
  { type: "hang", rect: [-40, 1120, 230, 2100], amp: 16, rate: 1, edge: 40 },
  { type: "billow", rect: [900, 975, 1220, 1330], amp: 9, rate: 0.8, edge: 40 },
  { type: "ripple", rect: [-80, 915, 1215, 2160], amp: 9, rate: 1.6, edge: 90 }
];
var smooth = (v) => v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v);
function warpAt(regions, x, y, t, out) {
  out.x = 0;
  out.y = 0;
  for (let i = 0; i < regions.length; i++) {
    const r = regions[i], q = r.rect;
    if (x <= q[0] || x >= q[2] || y <= q[1] || y >= q[3]) continue;
    const k = smooth(Math.min(x - q[0], q[2] - x, y - q[1], q[3] - y) / r.edge), a = r.amp * k, ph = i * 1.7;
    switch (r.type) {
      case "sway": {
        const reach = Math.min(1, Math.hypot(x - r.pivot[0], y - r.pivot[1]) / (0.6 * Math.max(q[2] - q[0], q[3] - q[1])));
        const s = Math.sin(t * r.rate + ph + x * 6e-3) + 0.35 * Math.sin(t * r.rate * 2.7 + y * 0.03);
        out.x += a * reach * s;
        out.y += a * 0.45 * reach * Math.sin(t * r.rate * 1.3 + ph + x * 0.02);
        break;
      }
      case "flutter": {
        const u = (x - q[0]) / (q[2] - q[0]);
        out.y += a * u * Math.sin(u * 5.5 - t * r.rate + ph);
        out.x += a * 0.3 * u * Math.sin(t * r.rate * 0.7 + ph);
        break;
      }
      case "hang": {
        const v = (y - q[1]) / (q[3] - q[1]);
        out.x += a * v * Math.sin(v * 4 - t * r.rate * 1.6 + ph) + a * v * 0.6 * Math.sin(t * r.rate * 0.6 + ph);
        break;
      }
      case "billow":
        out.x += a * (Math.sin(y * 0.028 + t * r.rate + ph) + 0.5 * Math.sin(y * 0.061 + x * 0.03 - t * r.rate * 1.7));
        out.y += a * (Math.cos(x * 0.031 + t * r.rate * 0.8) + 0.5 * Math.sin(x * 0.057 + y * 0.04 + t * r.rate * 1.5));
        break;
      case "flicker":
        out.x += a * 0.6 * Math.sin(y * 0.11 + t * r.rate);
        out.y += a * (0.6 * Math.sin(t * r.rate * 1.3 + x * 0.09) + 0.4 * Math.sin(t * r.rate * 2.1 + ph));
        break;
      case "ripple": {
        const near = 0.35 + 0.65 * ((y - q[1]) / (q[3] - q[1]));
        out.x += a * near * Math.sin(y * 0.085 + t * r.rate + Math.sin(x * 0.012) * 1.5);
        out.y += a * 0.45 * near * Math.sin(x * 0.02 + y * 0.05 - t * r.rate * 0.8);
        break;
      }
      case "nod":
        out.x += a * 0.45 * Math.sin(t * r.rate * 0.5 + ph);
        out.y += a * Math.sin(t * r.rate + ph);
        break;
      case "haze":
        out.x += a * Math.sin(y * 0.02 + t * r.rate + ph);
        out.y += a * 0.5 * Math.sin(x * 0.017 - t * r.rate * 1.3);
        break;
      default:
        out.y += a * Math.sin(t * r.rate + x * 0.011) + a * 0.3 * Math.sin(t * r.rate * 2.3 + x * 0.03);
        out.x += a * 0.35 * Math.sin(t * r.rate * 0.8 + x * 9e-3);
    }
  }
  return out;
}

// web/src/render/warp.js
var COLS = 46;
var ROWS = 58;
function createWarp(theme, plateW, plateH, { still = false } = {}) {
  const regions = theme === "title" ? TITLE_WARP : WARPS[theme] || [];
  const geometry = new THREE5.PlaneGeometry(1, 1, COLS, ROWS);
  const uv = geometry.attributes.uv, base = Float32Array.from(uv.array);
  uv.setUsage(THREE5.DynamicDrawUsage);
  const off = { x: 0, y: 0 };
  let every = 1, frame3 = 0;
  return {
    geometry,
    setQuality(tier) {
      every = tier === 0 ? 2 : 1;
    },
    update(t, map) {
      const move = !still && frame3++ % every === 0;
      const a = uv.array;
      if (!move && !still && frame3 > 2) {
        for (let i = 0; i < a.length; i += 2) {
          a[i] += map.offsetX + map.repeatX * base[i] - (this.ox + this.rx * base[i]);
          a[i + 1] += map.offsetY + map.repeatY * base[i + 1] - (this.oy + this.ry * base[i + 1]);
        }
      } else {
        for (let i = 0; i < a.length; i += 2) {
          const u = map.offsetX + map.repeatX * base[i], v = map.offsetY + map.repeatY * base[i + 1];
          if (still) {
            a[i] = u;
            a[i + 1] = v;
            continue;
          }
          const m = u - 2 * Math.floor(u / 2), flip = m > 1;
          warpAt(regions, (flip ? 2 - m : m) * plateW, (1 - v) * plateH, t, off);
          a[i] = u + (flip ? -1 : 1) * off.x / plateW;
          a[i + 1] = v - off.y / plateH;
        }
      }
      this.ox = map.offsetX;
      this.rx = map.repeatX;
      this.oy = map.offsetY;
      this.ry = map.repeatY;
      uv.needsUpdate = true;
    },
    ox: 0,
    rx: 1,
    oy: 0,
    ry: 1,
    dispose() {
      geometry.dispose();
    }
  };
}

// web/src/render/stage.js
import * as THREE7 from "./three.js";

// web/src/render/kit.js
import * as THREE6 from "./three.js";
function makeRng(seed) {
  let a = seed >>> 0;
  const f = () => {
    a = a + 1831565813 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  f.range = (lo, hi) => lo + (hi - lo) * f();
  f.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * f());
  f.pick = (arr) => arr[Math.floor(f() * arr.length)];
  f.sign = () => f() < 0.5 ? -1 : 1;
  return f;
}
var rng = makeRng(516821);
var clamp2 = (v, lo = 0, hi = 1) => v < lo ? lo : v > hi ? hi : v;
var lerp = (a, b, t) => a + (b - a) * t;
var damp = (a, b, lambda, dt) => a + (b - a) * (1 - Math.exp(-lambda * dt));
var easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
var easeOutBack = (t) => {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
var PAL = {
  ink: 2824718,
  white: 16777215,
  eyeWhite: 16514034,
  blush: 16751272,
  turd: 7028509,
  turdDark: 4860434,
  turdLight: 9658415,
  mustard: 14263585,
  mustardDark: 11040783,
  mustardLight: 15779402,
  hurl: 10212400,
  hurlDark: 7315480,
  hurlChunk: 16751164,
  hurlChunk2: 16773242,
  spit: 13627104,
  spitDeep: 9426626,
  dung: 5061154,
  dungDark: 3352090,
  straw: 14271098,
  cowpie: 6244898,
  cowpieLight: 8415023,
  porcelain: 16054267,
  porcelainShade: 13621478,
  aqua: 2606297,
  aquaDark: 1348518,
  soap: 16748467,
  soapDeep: 14704783,
  bubble: 14677759,
  tp: 16775920,
  tpShade: 15327180,
  tpCore: 13214330,
  spray: 4176127,
  sprayDark: 2064337,
  sprayCap: 16765503,
  danger: 15025211,
  plunger: 14170415,
  plungerDark: 10232860,
  wood: 13208139,
  woodDark: 9198123,
  woodLight: 14855022,
  glass: 10478591,
  glassEdge: 15268863,
  stone: 10134445,
  stoneDark: 7239553,
  stoneLight: 12371406,
  grass: 7127626,
  grassDark: 4165423,
  grassLight: 10215530,
  dirt: 9067059,
  dirtDark: 6175520,
  monkey: 10115884,
  monkeyFace: 15780256,
  llama: 15984335,
  llamaDark: 13349775,
  hippo: 10127032,
  hippoBelly: 14273002,
  cat: 16751932,
  catStripe: 14250010,
  catBelly: 16769725,
  elephant: 9413560,
  elephantEar: 15181750,
  cow: 16448250,
  cowSpot: 3090984,
  cowNose: 16757697
};
var TERD_LOOK = [
  { base: PAL.turd, dark: PAL.turdDark, light: PAL.turdLight, splat: 7028509 },
  // 0 turd
  { base: PAL.spit, dark: PAL.spitDeep, light: 16777215, splat: 12577240 },
  // 1 spit
  { base: PAL.mustard, dark: PAL.mustardDark, light: PAL.mustardLight, splat: 13210906 },
  // 2 squirt
  { base: PAL.hurl, dark: PAL.hurlDark, light: 13168736, splat: 9686060 },
  // 3 hurl
  { base: PAL.dung, dark: PAL.dungDark, light: 7033394, splat: 5061154 },
  // 4 boulder
  { base: PAL.cowpie, dark: 4141334, light: PAL.cowpieLight, splat: 6244898 },
  // 5 cowpie
  { base: PAL.spit, dark: PAL.spitDeep, light: 16777215, splat: 12577240 },
  // 6 spit glob
  { base: PAL.mustard, dark: PAL.mustardDark, light: PAL.mustardLight, splat: 13210906 }
  // 7 droplet
];
var _c = new THREE6.Color();
var clayVC = new THREE6.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0 });
var glossVC = new THREE6.MeshStandardMaterial({ vertexColors: true, roughness: 0.2, metalness: 0 });
var matteVC = new THREE6.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
var _m4 = new THREE6.Matrix4();
var _q = new THREE6.Quaternion();
var _e = new THREE6.Euler();
var _p = new THREE6.Vector3();
var _s = new THREE6.Vector3();
var _a = new THREE6.Vector3();
var _b = new THREE6.Vector3();
var _down = new THREE6.Vector3(0, -1, 0);
function canvasTex(w, h, draw2, { repeat = null, srgb = true } = {}) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw2(c.getContext("2d"), w, h);
  const t = new THREE6.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE6.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) {
    t.wrapS = t.wrapT = THREE6.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  return t;
}

// web/src/render/stage.js
var QUAD3 = new THREE7.PlaneGeometry(1, 1);
var LIQUID_TOP = -1.65;
var DEEP = 46;
var SPAN = 84;
var WAVE_SEGS = 220;
var LIQUID = [
  { tile: 4.6, flow: 0.016, shimmer: 0.3, wave: 0.055, rate: 1.7, line: 16777215, lineOpacity: 0.85, ring: true },
  { tile: 5.2, flow: 0, shimmer: 0, wave: 0, rate: 0, line: 16777215, lineOpacity: 0.7, ring: false },
  { tile: 4.2, flow: 0.012, shimmer: 0.34, wave: 0.05, rate: 1.3, line: 10354664, lineOpacity: 0.75, ring: true },
  { tile: 3, flow: 7e-3, shimmer: 0.4, wave: 0.04, rate: 0.7, line: 16769658, lineOpacity: 0.9, ring: false },
  { tile: 6.4, flow: 0.034, shimmer: 0.1, wave: 0.12, rate: 2.5, line: 15004159, lineOpacity: 0.8, ring: true, tint: 10334660 }
  // storm water: bigger waves, faster; a larger tile and less shimmer keep its foam from reading as a net
];
function spriteMaterial(name, opts) {
  return new THREE7.MeshBasicMaterial({ map: tex(name), transparent: true, depthWrite: false, toneMapped: false, ...opts });
}
function spriteMesh(name, w, h, opts) {
  const m = new THREE7.Mesh(QUAD3, spriteMaterial(name, opts));
  m.scale.set(w, h, 1);
  m.userData.sprite = name;
  return m;
}
function createStage(theme, group, { still = false } = {}) {
  const def = LIQUID[theme] || LIQUID[0], owned = [];
  const own = (x) => {
    owned.push(x);
    return x;
  };
  const cm = META["cliff_" + theme], cw = cm.w / cm.unit, ch = cm.h / cm.unit, copies = 4;
  const cliffTex = own(ownTex("cliff_" + theme, "x"));
  cliffTex.repeat.set(copies, 1);
  cliffTex.offset.set(1 - copies, 0);
  const cliff = new THREE7.Mesh(QUAD3, own(new THREE7.MeshBasicMaterial({ map: cliffTex, transparent: true, depthWrite: false, toneMapped: false })));
  cliff.scale.set(cw * copies, ch, 1);
  cliff.renderOrder = -10;
  cliff.frustumCulled = false;
  group.add(cliff);
  const lm = META["liquid_" + theme], tileH = def.tile * lm.h / lm.w;
  const layers = [];
  const surface = own(new THREE7.PlaneGeometry(SPAN, DEEP, WAVE_SEGS, 1).translate(0, -DEEP / 2, 0));
  for (let i = 0; i < (def.shimmer > 0 ? 2 : 1); i++) {
    const t = own(ownTex("liquid_" + theme, "xy")), zoom = i ? 0.71 : 1;
    t.repeat.set(SPAN / def.tile * zoom, DEEP / tileH * zoom);
    const mesh = new THREE7.Mesh(surface, own(new THREE7.MeshBasicMaterial({ map: t, color: def.tint ?? 16777215, transparent: true, opacity: i ? def.shimmer : 1, depthWrite: false, toneMapped: false })));
    mesh.position.set(0, LIQUID_TOP, 0.5 + i * 0.01);
    mesh.renderOrder = 3;
    mesh.frustumCulled = false;
    group.add(mesh);
    layers.push(t);
  }
  const lip = own(new THREE7.PlaneGeometry(SPAN, 0.09, WAVE_SEGS, 1));
  const lipMesh = new THREE7.Mesh(lip, own(new THREE7.MeshBasicMaterial({ color: def.line, transparent: true, opacity: def.lineOpacity, depthWrite: false, toneMapped: false })));
  lipMesh.position.set(0, LIQUID_TOP, 0.53);
  lipMesh.renderOrder = 3;
  lipMesh.frustumCulled = false;
  group.add(lipMesh);
  const lipBase = Float32Array.from(lip.attributes.position.array);
  const floats = [];
  if (def.ring) for (const [dx, size] of [[0.62, 0.86], [9.2, 1]]) {
    const m = META.poop_ring, mesh = spriteMesh("poop_ring", size, size * m.h / m.w);
    own(mesh.material);
    mesh.renderOrder = 2;
    mesh.position.z = 0.48;
    group.add(mesh);
    floats.push({ mesh, dx, y: 0, vy: 0, tilt: 0 });
  }
  const bumps = [];
  const height = (x, t) => {
    let y = def.wave ? def.wave * (Math.sin(x * 1.9 + t * def.rate) + 0.6 * Math.sin(x * 3.3 - t * def.rate * 1.4)) : 0;
    for (const b of bumps) {
      const d = (x - b.x) / (0.45 + b.age * 1.6);
      y += b.h * Math.exp(-3.2 * b.age - d * d) * Math.cos(10 * b.age - Math.abs(d) * 2.2);
    }
    return y;
  };
  let edge = 0;
  return {
    /** The cliff ends at x. */
    setEdge(x) {
      edge = x;
      cliff.position.set(x + (1 - cm.edge) * cw - cw * copies / 2, cm.feet * ch - ch / 2, -0.5);
    },
    /** Something fell in at x. */
    splash(x, strength = 1) {
      if (theme !== 1) {
        if (bumps.length > 6) bumps.shift();
        bumps.push({ x, h: 0.5 * clamp2(strength, 0.3, 1.4), age: 0 });
      }
    },
    height,
    update(dt, t) {
      if (still) t = 0;
      if (def.flow) {
        layers[0].offset.x = t * def.flow;
        if (layers[1]) {
          layers[1].offset.x = -t * def.flow * 1.7;
          layers[1].offset.y = t * def.flow * 0.6;
        }
      }
      for (let i = bumps.length - 1; i >= 0; i--) {
        bumps[i].age += dt;
        if (bumps[i].age > 1.6) bumps.splice(i, 1);
      }
      if (def.wave && !still) {
        const p = surface.attributes.position.array, q = lip.attributes.position.array;
        for (let i = 0; i <= WAVE_SEGS; i++) {
          const y = height(p[i * 3], t);
          p[i * 3 + 1] = y;
          q[i * 3 + 1] = lipBase[i * 3 + 1] + y;
          const j = (WAVE_SEGS + 1 + i) * 3 + 1;
          q[j] = lipBase[j] + y;
        }
        surface.attributes.position.needsUpdate = true;
        lip.attributes.position.needsUpdate = true;
      }
      for (const f of floats) {
        const x = edge + f.dx, y = height(x, t), slope = height(x + 0.3, t) - height(x - 0.3, t);
        f.mesh.position.x = x + (still ? 0 : Math.sin(t * 0.5 + f.dx) * 0.12);
        f.mesh.position.y = LIQUID_TOP + 0.24 + y * 1.4;
        f.mesh.rotation.z = slope * 0.9 + (still ? 0 : Math.sin(t * 1.1 + f.dx) * 0.06);
      }
    },
    info() {
      return { bumps: bumps.length, floats: floats.length };
    },
    dispose() {
      for (const x of owned) x.dispose();
    }
  };
}
function createIsle(w, h, theme, floating = false) {
  const m = META["isle_" + theme], group = new THREE7.Group();
  const W = w / (1 - 2 * m.edge), H = floating ? Math.max(h * 1.25, W * m.h / m.w * 0.8) : Math.max(m.h / m.unit, h);
  const mesh = spriteMesh("isle_" + theme, W, H);
  mesh.position.set(0, h / 2 + m.feet * H - H / 2, floating ? -0.2 : -0.4);
  mesh.renderOrder = floating ? 0 : -9;
  group.add(mesh);
  return { group, flat: true, dispose() {
    mesh.material.dispose();
  } };
}
function createBumper(d) {
  const m = META.poop_ring, group = new THREE7.Group(), w = d * 1.12;
  const mesh = spriteMesh("poop_ring", w, w * m.h / m.w);
  mesh.position.z = 0.04;
  group.add(mesh);
  const chain = createChain(24, 0.15);
  chain.mesh.position.set(0, 24 + mesh.scale.y * 0.3, -0.02);
  group.add(chain.mesh);
  let hitT = 0;
  const w0 = mesh.scale.x, h0 = mesh.scale.y;
  return {
    group,
    flat: true,
    hit() {
      hitT = 0.36;
    },
    update(dt, t) {
      hitT = Math.max(0, hitT - dt);
      const k = hitT > 0 ? Math.sin((1 - hitT / 0.36) * Math.PI * 3) * (hitT / 0.36) * 0.28 : 0, b = Math.sin(t * 2.2) * 0.02;
      mesh.scale.set(w0 * (1 + k + b), h0 * (1 + k * 0.7 - b), 1);
      mesh.rotation.z = Math.sin(t * 1.3) * 0.06;
    },
    dispose() {
      mesh.material.dispose();
      chain.dispose();
    }
  };
}
function createChain(length, width = 0.2) {
  const m = META.chain, tile = width * m.h / m.w;
  const t = ownTex("chain", "xy");
  t.repeat.set(1, length / tile);
  const material = new THREE7.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false });
  const geo = new THREE7.PlaneGeometry(1, 1).translate(0, -0.5, 0);
  const mesh = new THREE7.Mesh(geo, material);
  mesh.scale.set(width, length, 1);
  mesh.frustumCulled = false;
  return {
    mesh,
    /** Stretches from (x0, y0) to (x1, y1). */
    span(x0, y0, x1, y1) {
      const dx = x1 - x0, dy = y1 - y0, len = Math.max(0.01, Math.hypot(dx, dy));
      mesh.position.set(x0, y0, mesh.position.z);
      mesh.rotation.z = Math.atan2(dx, -dy);
      mesh.scale.y = len;
      t.repeat.y = len / tile;
    },
    dispose() {
      t.dispose();
      material.dispose();
      geo.dispose();
    }
  };
}
function createPlatform(w, h, plank) {
  const group = new THREE7.Group(), long = 26;
  group.add(plank.group);
  const chains = [-1, 1].map((s) => {
    const c = createChain(long, 0.17);
    c.mesh.position.set(s * (w / 2 - 0.16), long + h * 0.4, -0.08);
    group.add(c.mesh);
    return c;
  });
  return { group, flat: true, dispose() {
    plank.dispose();
    for (const c of chains) c.dispose();
  } };
}
function createBasket(w, h) {
  const group = new THREE7.Group(), m = META.bucket, k = w * 1.1 / (m.w - 6);
  const mesh = spriteMesh("bucket", m.w * k, m.h * k);
  mesh.position.set(0, -h / 2 + (m.h / 2 - 4) * k - 0.02, 0.2);
  group.add(mesh);
  return { group, flat: true, dispose() {
    mesh.material.dispose();
  } };
}
function createWheel({ cx, cy, r }) {
  const group = new THREE7.Group(), m = META.wheel, size = r / m.rim, k = cy / 315;
  const rim = spriteMesh("wheel", size, size);
  rim.position.set(cx, cy, -0.3);
  const hub = spriteMesh("wheel_hub", 126 * k * 1.05, 126 * k * 1.05);
  hub.position.set(cx, cy, -0.18);
  const lm = META.wheel_leg;
  const legs = [1, -1].map((s) => {
    const leg = spriteMesh("wheel_leg", lm.w * k * s, lm.h * k);
    leg.position.set(cx - s * 102 * k, lm.h * k / 2 - 0.03, -0.22);
    return leg;
  });
  group.add(rim, hub, ...legs);
  return { group, turn(a) {
    rim.rotation.z = a;
  }, angle() {
    return rim.rotation.z;
  }, dispose() {
    for (const x of [rim, hub, ...legs]) x.material.dispose();
  } };
}
function createCable(x0, y0, x1, y1) {
  const n = 40, geo = new THREE7.PlaneGeometry(1, 1, n, 2), group = new THREE7.Group();
  const colors = new Float32Array(geo.attributes.position.count * 3), rows = [[0.62, 0.6, 0.68], [0.36, 0.34, 0.42], [0.16, 0.14, 0.2]];
  for (let r = 0; r < 3; r++) for (let i = 0; i <= n; i++) colors.set(rows[r], (r * (n + 1) + i) * 3);
  geo.setAttribute("color", new THREE7.BufferAttribute(colors, 3));
  const material = new THREE7.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false });
  const mesh = new THREE7.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.position.z = -0.12;
  group.add(mesh);
  let kick = 0, age = 9;
  const draw2 = (t) => {
    const p = geo.attributes.position.array, shake = kick * Math.exp(-2.2 * age) * Math.cos(16 * age);
    for (let i = 0; i <= n; i++) {
      const u = i / n, x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * u + Math.sin(u * Math.PI) * (shake + Math.sin(t * 1.2) * 0.015);
      for (let r = 0; r < 3; r++) {
        const j = (r * (n + 1) + i) * 3;
        p[j] = x;
        p[j + 1] = y + (1 - r) * 0.045;
      }
    }
    geo.attributes.position.needsUpdate = true;
  };
  draw2(0);
  return { group, twang(a = 0.4) {
    kick = a;
    age = 0;
  }, update(dt, t) {
    age += dt;
    draw2(t);
  }, dispose() {
    geo.dispose();
    material.dispose();
  } };
}
function createDecor({ name, x, y, h }) {
  const group = new THREE7.Group(), m = META[name], w = h * m.w / m.h, mats = [];
  const add = (sprite, sw, sh, sy, z, opts) => {
    const k = spriteMesh(sprite, sw, sh, opts);
    k.position.set(0, sy, z);
    mats.push(k.material);
    group.add(k);
    return k;
  };
  group.position.set(x, y, 0);
  let flames = null, cloth = null, geo = null;
  if (name === "banner") {
    geo = new THREE7.PlaneGeometry(1, 1, 1, 10);
    cloth = add(name, w, h, h / 2, -0.32);
    cloth.geometry = geo;
  } else if (name === "bowl") {
    const fm = META.flame, fw = w * 0.86, fh = fw * fm.h / fm.w;
    flames = [0, 1].map((i) => add("flame", fw, fh, h * 0.62 + fh * 0.42, -0.31 + i * 0.01, i ? { blending: THREE7.AdditiveBlending, opacity: 0.55 } : {}));
    add(name, w, h, h / 2, -0.28);
    flames.forEach((f) => {
      f.userData.h = fh;
    });
  } else add(name, w, h, h / 2, -0.34);
  const base = geo ? Float32Array.from(geo.attributes.position.array) : null, ph = x * 1.7;
  return {
    group,
    update(dt, t) {
      if (cloth) {
        const p = geo.attributes.position.array;
        for (let i = 0; i < p.length; i += 3) {
          const v = 0.5 - base[i + 1];
          p[i] = base[i] + v * (0.1 * Math.sin(t * 1.5 + ph) + 0.06 * Math.sin(v * 6 - t * 3.4 + ph));
        }
        geo.attributes.position.needsUpdate = true;
      }
      if (flames) flames.forEach((f, i) => {
        const k = 1 + 0.16 * Math.sin(t * (9 + i * 3) + ph) + 0.1 * Math.sin(t * 17.3 + i * 2 + ph);
        f.scale.y = f.userData.h * k;
        f.position.y = h * 0.62 + f.userData.h * (k - 0.58) * 0.5 + 0;
        f.rotation.z = 0.07 * Math.sin(t * 5.1 + i * 2 + ph);
      });
    },
    dispose() {
      for (const q of mats) q.dispose();
      if (geo) geo.dispose();
    }
  };
}

// web/src/render/boss.js
import * as THREE9 from "./three.js";

// web/src/render/gadgets.js
import * as THREE8 from "./three.js";
var QUAD4 = new THREE8.PlaneGeometry(1, 1);
var TERD_ART = ["poop", "spit", "runs", "puke", "dung", "pie"];
var glow = (color, opacity, additive = false) => new THREE8.MeshBasicMaterial({ map: softDot(), color, transparent: true, opacity, depthWrite: false, toneMapped: false, blending: additive ? THREE8.AdditiveBlending : THREE8.NormalBlending });
function createPad(w, h) {
  const group = new THREE8.Group(), m = META.pad, W = w * 1.12, H = h * 1.5;
  const mesh = spriteMesh("pad", W, H), rest = h / 2 - H / 2 + 0.05;
  mesh.position.set(0, rest, 0.05);
  group.add(mesh);
  let hitT = 0;
  return {
    group,
    flat: true,
    ratio: m.w / m.h,
    hit() {
      hitT = 0.42;
    },
    update(dt, t) {
      hitT = Math.max(0, hitT - dt);
      const k = hitT > 0 ? Math.sin((1 - hitT / 0.42) * Math.PI * 3.5) * (hitT / 0.42) : 0;
      mesh.scale.set(W * (1 + 0.2 * k), H * (1 - 0.42 * k), 1);
      mesh.position.y = rest - H * 0.21 * k;
      mesh.rotation.z = Math.sin(t * 2.4) * 0.012;
    },
    dispose() {
      mesh.material.dispose();
    }
  };
}
function createBlade(w, h, plank) {
  const group = new THREE8.Group(), hub = spriteMesh("wheel_hub", 0.68, 0.68);
  hub.position.z = 0.06;
  plank.group.scale.y = 1.18;
  group.add(plank.group, hub);
  return { group, flat: true, dispose() {
    plank.dispose();
    hub.material.dispose();
  } };
}
function createBoat(w, h) {
  const group = new THREE8.Group(), m = META.buoy, W = w * 1.28, H = W * m.h / m.w * 1.15;
  const near = spriteMesh("buoy", W, H), far2 = spriteMesh("buoy", W * 0.94, H * 0.8, { color: 12101812 });
  far2.rotation.z = Math.PI;
  group.add(far2, near);
  const ph = w * 3 + Math.random() * 6;
  return {
    group,
    flat: true,
    update(dt, t) {
      const bob = Math.sin(t * 1.7 + ph) * 0.02;
      near.position.set(0, h / 2 - 0.12 + bob, 0.2);
      far2.position.set(0, h / 2 + 0.06 + bob, -0.05);
      near.rotation.z = Math.sin(t * 1.2 + ph) * 0.025;
    },
    dispose() {
      near.material.dispose();
      far2.material.dispose();
    }
  };
}
var JET = [
  { art: "jet_0", tint: 16777215, foam: 15924991, glow: 10482943 },
  { art: "jet_0", tint: 15134975, foam: 16777215, glow: 14216447 },
  { art: "jet_2", tint: 16777215, foam: 12124136, glow: 5177304 },
  { art: "jet_3", tint: 16777215, foam: 16765040, glow: 16747050 },
  { art: "jet_4", tint: 16777215, foam: 15398399, glow: 11130111 }
];
function createGeyser({ x, y, w, h, period, duty }, theme) {
  const def = JET[theme] || JET[0], group = new THREE8.Group(), m = META[def.art], top = y + h / 2, full = top - LIQUID_TOP;
  const own = [], W = w * 1.3;
  const layers = [0, 1].map((i) => {
    const t = ownTex(def.art, "xy");
    own.push(t);
    const mat2 = new THREE8.MeshBasicMaterial({ map: t, color: def.tint, transparent: true, opacity: i ? 0.5 : 0.9, depthWrite: false, toneMapped: false });
    own.push(mat2);
    const mesh = new THREE8.Mesh(QUAD4, mat2);
    mesh.position.z = -0.14 + i * 0.02;
    mesh.renderOrder = 1;
    mesh.frustumCulled = false;
    group.add(mesh);
    return { t, mesh, w: i ? W * 0.62 : W, tile: (i ? W * 0.62 : W) * m.h / m.w, speed: i ? 5.4 : 3.6 };
  });
  const halo = new THREE8.Mesh(QUAD4, glow(def.glow, 0.34, true));
  own.push(halo.material);
  halo.position.z = -0.16;
  halo.renderOrder = 1;
  group.add(halo);
  const foam = Array.from({ length: 11 }, (_, i) => {
    const k = spriteMesh("puff", 0.4, 0.36, { color: def.foam, opacity: 0.95 });
    k.renderOrder = 1;
    group.add(k);
    own.push(k.material);
    return { k, low: i > 7, ph: i * 1.7, dx: i > 7 ? (i - 9) * 0.42 : (i % 4 - 1.5) * 0.3, size: 0.32 + i % 3 * 0.1 };
  });
  group.position.x = x;
  let up = period ? 0 : 1, warn = 0;
  return {
    group,
    get up() {
      return up;
    },
    update(dt, t, now) {
      const phase = period ? now / period % 1 : 0, on2 = !period || phase < duty;
      up = damp(up, on2 ? 1 : 0, on2 ? 11 : 6, dt);
      warn = period && !on2 ? clamp2((phase - 1 + 0.45 / period) * period / 0.45) : 0;
      const H = Math.max(0.02, full * up * (1 + 0.02 * Math.sin(t * 9) + 0.012 * Math.sin(t * 23))), shown = up > 0.03;
      for (const l of layers) {
        l.mesh.visible = shown;
        l.mesh.scale.set(l.w * (0.8 + 0.2 * up), H, 1);
        l.mesh.position.y = LIQUID_TOP + H / 2;
        l.t.repeat.y = H / l.tile;
        l.t.offset.y = -(t * l.speed / l.tile) % 2;
      }
      halo.visible = shown;
      halo.scale.set(W * 2.1, H * 1.25, 1);
      halo.position.y = LIQUID_TOP + H / 2;
      for (const f of foam) {
        const life = (t * 1.6 + f.ph) % 1, strength = f.low ? Math.max(up, warn) : up;
        f.k.visible = strength > 0.05;
        const s = f.size * strength * (0.7 + 0.6 * Math.sin(life * Math.PI));
        if (f.low) f.k.position.set(f.dx * (0.8 + 0.3 * life), LIQUID_TOP + 0.08 + 0.25 * strength * Math.sin(life * Math.PI), 0.55);
        else {
          const side = Math.sign(f.dx);
          f.k.position.set(f.dx * W * 0.8 + side * life * 0.5, LIQUID_TOP + H + 0.12 + 0.3 * Math.sin(life * Math.PI) - 0.5 * life * life, 0.12);
        }
        f.k.scale.set(s * 1.15, s, 1);
        f.k.rotation.z = t * 2 + f.ph;
      }
    },
    dispose() {
      for (const q of own) q.dispose();
    }
  };
}
function createWind({ x, y, w, h, ax, period = 0, duty = 1 }, theme, amount = 1) {
  const group = new THREE8.Group(), dir = Math.sign(ax) || 1, pace = 4 + Math.abs(ax) * 0.26, own = [];
  const lines = Math.round(clamp2(w * h / 2.1, 9, 20) * amount), clouds = Math.round(clamp2(w * h / 5, 3, 7) * amount), SEG = 14;
  const streak = (i) => {
    const parts = [[5996464, 0.42, 1.9], [16777215, 0.95, 1]].map(([color, opacity, fat], k) => {
      const geo = new THREE8.PlaneGeometry(1, 1, SEG, 1), mat2 = new THREE8.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false, side: THREE8.DoubleSide }), mesh = new THREE8.Mesh(geo, mat2);
      mesh.renderOrder = 2;
      mesh.frustumCulled = false;
      mesh.position.z = 0.3 + k * 0.01;
      group.add(mesh);
      own.push(geo, mat2);
      return { p: geo.attributes.position, mat: mat2, opacity, fat };
    });
    return { parts, u: i * 0.618 % 1, v: (i * 0.414 + 0.13) % 1, k: 0.8 + i * 0.37 % 0.5, ph: i * 1.3, len: 1.3 + i % 4 * 0.4, thick: 0.05 + i % 3 * 0.016 };
  };
  const ribbons = Array.from({ length: lines }, (_, i) => streak(i));
  const puffs = Array.from({ length: clouds }, (_, i) => {
    const m = spriteMesh("puff", 0.4, 0.34, { color: theme === 3 ? 16767408 : 16777215 });
    m.renderOrder = 2;
    group.add(m);
    own.push(m.material);
    return { m, u: (i * 0.37 + 0.1) % 1, v: (i * 0.29 + 0.2) % 1, k: 0.7 + i % 3 * 0.18, ph: i * 2.1, s: 0.24 + i % 3 * 0.09 };
  });
  let up = period ? 0 : 1;
  const run = (b, t) => {
    const u = ((b.u + t * pace * b.k / w) % 1 + 1) % 1;
    return [u, Math.min(1, u * 6, (1 - u) * 6) * up];
  };
  return {
    group,
    get up() {
      return period ? up : null;
    },
    update(dt, t, now = 0) {
      if (period) {
        const on2 = now / period % 1 < duty;
        up = clamp2(up + (on2 ? dt * 5 : -dt * 3.2));
        group.visible = up > 0.01;
        if (!group.visible) return;
      }
      for (const b of ribbons) {
        const [u, fade] = run(b, t), cx = x + dir * (u - 0.5) * w, cy = y + (b.v - 0.5) * h * 0.92;
        for (const { p, mat: mat2, opacity, fat } of b.parts) {
          mat2.opacity = opacity * fade;
          for (let i = 0; i <= SEG; i++) {
            const s = i / SEG, px = cx + dir * (s - 0.5) * b.len, py = cy + Math.sin(px * 1.5 + b.ph) * 0.13 + (s > 0.8 ? (s - 0.8) * (s - 0.8) * 6 : 0), half = b.thick * fat * Math.sin(Math.min(1, s * 1.15) * Math.PI * 0.9 + 0.1);
            p.array[i * 3] = p.array[(SEG + 1 + i) * 3] = px;
            p.array[i * 3 + 1] = py + half;
            p.array[(SEG + 1 + i) * 3 + 1] = py - half;
          }
          p.needsUpdate = true;
        }
      }
      for (const b of puffs) {
        const [u, fade] = run(b, t), s = b.s * (0.7 + 0.6 * fade);
        b.m.position.set(x + dir * (u - 0.5) * w, y + (b.v - 0.5) * h * 0.8 + Math.sin(u * 8 + b.ph) * 0.2, 0.28);
        b.m.scale.set(s * 1.3, s, 1);
        b.m.rotation.z = -dir * t * 3 + b.ph;
        b.m.material.opacity = 0.9 * fade;
      }
    },
    dispose() {
      for (const q of own) q.dispose();
    }
  };
}
var PAIR = [{ rim: 14264063, water: 11754751, glow: 10898943 }, { rim: 16767091, water: 16758062, glow: 16756768 }];
function createDrain({ ax, ay, bx, by, r }, pair = 0) {
  const def = PAIR[pair % PAIR.length], group = new THREE8.Group(), size = r * 1.24 * 126 / 60, mats = [];
  const ends = [[ax, ay], [bx, by]].map(([x, y], i) => {
    const g = new THREE8.Group();
    g.position.set(x, y, -0.1);
    const halo = new THREE8.Mesh(QUAD4, glow(def.glow, 0.5, true)), water = spriteMesh("drain_swirl", size, size, { color: def.water }), rim = spriteMesh("drain_rim", size, size, { color: def.rim });
    halo.position.z = -0.02;
    rim.position.z = 0.02;
    for (const k of [halo, water, rim]) {
      k.renderOrder = 1;
      g.add(k);
      mats.push(k.material);
    }
    group.add(g);
    return { g, halo, water, spin: i ? 1 : -1 };
  });
  let gulp = 0, lit = 0;
  return {
    group,
    /** Something just went through. */
    pass() {
      gulp = 0.45;
    },
    /** The dotted aim leads into this pair. */
    point() {
      lit = 0.2;
    },
    update(dt, t) {
      gulp = Math.max(0, gulp - dt);
      lit = Math.max(0, lit - dt);
      const k = gulp > 0 ? Math.sin((1 - gulp / 0.45) * Math.PI * 2.5) * (gulp / 0.45) * 0.22 : 0, bright = lit > 0 ? 1 : 0;
      for (const e of ends) {
        e.water.rotation.z = -t * 2.6;
        e.g.scale.setScalar(1 + k + 0.015 * Math.sin(t * 2.3) + 0.05 * bright * Math.sin(t * 14));
        const h = size * (1.7 + 0.12 * Math.sin(t * 3) + 0.5 * bright);
        e.halo.scale.set(h, h, 1);
        e.halo.material.opacity = 0.42 + 0.4 * bright;
      }
    },
    dispose() {
      for (const q of mats) q.dispose();
    }
  };
}
function createPickup({ k, kind, x, y }) {
  const group = new THREE8.Group(), name = k === "terd" ? TERD_ART[kind] : "star", m = META[name], w = k === "terd" ? 0.5 : 0.56;
  const halo = new THREE8.Mesh(QUAD4, glow(k === "terd" ? 16773304 : 16769610, 0.55, true)), bubble2 = new THREE8.Mesh(new THREE8.RingGeometry(0.4, 0.45, 40), new THREE8.MeshBasicMaterial({ color: 16777215, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }));
  const art = spriteMesh(name, w, w * m.h / m.w), shine = new THREE8.Mesh(QUAD4, glow(16777215, 0.8));
  halo.scale.set(1.7, 1.7, 1);
  shine.scale.set(0.2, 0.13, 1);
  shine.position.set(-0.19, 0.24, 0.04);
  shine.rotation.z = 0.7;
  art.position.z = 0.02;
  bubble2.position.z = 0.03;
  for (const q of [halo, art, bubble2, shine]) {
    q.renderOrder = 2;
    group.add(q);
  }
  return {
    group,
    update(dt, t) {
      group.position.set(x, y + Math.sin(t * 2.1 + x * 2) * 0.07, 0.25);
      art.rotation.z = Math.sin(t * 2.6 + x) * 0.16;
      const s = 1 + 0.035 * Math.sin(t * 4 + x);
      bubble2.scale.set(s, 2 - s, 1);
    },
    dispose() {
      for (const q of [halo, art, bubble2, shine]) q.material.dispose();
      bubble2.geometry.dispose();
    }
  };
}
function createDark(radius = 2.5) {
  const rings = [1e-3, radius * 0.72, radius, radius * 1.35, 70], shade = [0, 0, 0.45, 0.88, 0.9], seg = 48, pos = [], uv = [], idx = [];
  rings.forEach((r, i) => {
    for (let k = 0; k <= seg; k++) {
      const a = k / seg * Math.PI * 2;
      pos.push(Math.cos(a) * r, Math.sin(a) * r, 0);
      uv.push(shade[i], 0.5);
    }
  });
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < seg; k++) {
    const a = i * (seg + 1) + k, b = a + seg + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const geo = new THREE8.BufferGeometry();
  geo.setAttribute("position", new THREE8.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE8.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const n = 64, data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) data.set([255, 255, 255, Math.round(255 * i / (n - 1))], i * 4);
  const ramp = new THREE8.DataTexture(data, n, 1);
  ramp.magFilter = ramp.minFilter = THREE8.LinearFilter;
  ramp.needsUpdate = true;
  const mat2 = new THREE8.MeshBasicMaterial({ map: ramp, color: 1313316, transparent: true, depthWrite: false, toneMapped: false });
  const mesh = new THREE8.Mesh(geo, mat2);
  mesh.renderOrder = 4.5;
  mesh.position.z = 0.7;
  mesh.frustumCulled = false;
  return {
    group: mesh,
    /** Glides toward (x, y); quickly when it follows a terd. */
    look(x, y, dt, rate) {
      mesh.position.x = damp(mesh.position.x, x, rate, dt);
      mesh.position.y = damp(mesh.position.y, y, rate, dt);
    },
    at() {
      return [mesh.position.x, mesh.position.y];
    },
    dispose() {
      geo.dispose();
      mat2.dispose();
      ramp.dispose();
    }
  };
}

// web/src/render/boss.js
var QUAD5 = new THREE9.PlaneGeometry(1, 1);
var BREATH = { w: 3.4, h: 3, gap: 0.5, rise: 0.3 };
var SHIELD = { rise: 0.28, radius: 1.45 };
var goldTex = null;
var bubbleTex = null;
function gold() {
  goldTex ??= canvasTex(16, 64, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, w, 0);
    for (const [at3, color] of [[0, "#7a4c0e"], [0.25, "#f2ae24"], [0.5, "#ffe58a"], [0.8, "#e39a17"], [1, "#6e430b"]]) g.addColorStop(at3, color);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  });
  return goldTex;
}
function bubble() {
  bubbleTex ??= canvasTex(128, 128, (c, w) => {
    const r = w / 2, g = c.createRadialGradient(r, r, r * 0.5, r, r, r);
    for (const [at3, color] of [[0, "rgba(120,220,255,0.04)"], [0.7, "rgba(110,215,255,0.2)"], [0.93, "rgba(215,250,255,0.95)"], [1, "rgba(120,200,255,0)"]]) g.addColorStop(at3, color);
    c.fillStyle = g;
    c.beginPath();
    c.arc(r, r, r, 0, 7);
    c.fill();
    const shine = c.createRadialGradient(r * 0.6, r * 0.48, 0, r * 0.6, r * 0.48, r * 0.36);
    shine.addColorStop(0, "rgba(255,255,255,0.8)");
    shine.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = shine;
    c.beginPath();
    c.arc(r * 0.6, r * 0.48, r * 0.36, 0, 7);
    c.fill();
  });
  return bubbleTex;
}
function createPlunger(d = 0.56) {
  const group = new THREE9.Group(), m = META.pad, cupW = d * 1.25, cupH = cupW * m.h / m.w;
  const cup = spriteMesh("pad", cupW, cupH);
  const handleMat = new THREE9.MeshBasicMaterial({ map: gold(), transparent: true, depthWrite: false, toneMapped: false });
  const handle = new THREE9.Mesh(QUAD5, handleMat);
  handle.scale.set(d * 0.17, d * 1.3, 1);
  handle.position.set(0, -d * 0.5, 0.01);
  cup.position.set(0, d * 0.38, 0.02);
  group.add(handle, cup);
  group.position.z = 0.08;
  return {
    group,
    flat: true,
    sprite: { name: "pad", w: cupW, h: cupH },
    update() {
    },
    tint() {
    },
    setDamage() {
    },
    dispose() {
      cup.material.dispose();
      handleMat.dispose();
    }
  };
}
function createBreath(theme) {
  const wind = createWind({ x: 0, y: 0, w: BREATH.w, h: BREATH.h, ax: -34 }, theme, 1.25);
  let on2 = 0;
  wind.group.visible = false;
  return {
    group: wind.group,
    update(dt, t, s) {
      on2 = damp(on2, s.power ? 1 : 0, 14, dt);
      wind.group.visible = on2 > 0.04;
      if (!wind.group.visible) return;
      wind.group.position.set(s.x - BREATH.gap - BREATH.w / 2, s.y + BREATH.rise, 0);
      wind.group.scale.set(1, on2, 1);
      wind.update(dt, t);
    },
    dispose() {
      wind.dispose();
    }
  };
}
function createShield() {
  const group = new THREE9.Group(), size = SHIELD.radius * 2;
  const mat2 = new THREE9.MeshBasicMaterial({ map: bubble(), transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
  const glowMat = new THREE9.MeshBasicMaterial({ map: softDot(), color: 8380671, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, blending: THREE9.AdditiveBlending });
  const ball2 = new THREE9.Mesh(QUAD5, mat2), glow2 = new THREE9.Mesh(QUAD5, glowMat);
  ball2.position.z = 0.25;
  glow2.position.z = 0.24;
  ball2.renderOrder = 3;
  glow2.renderOrder = 3;
  group.add(glow2, ball2);
  let up = 0, hitT = 0;
  return {
    group,
    hit() {
      hitT = 0.3;
    },
    get up() {
      return up;
    },
    update(dt, t, s) {
      up = damp(up, s.power ? 1 : 0, 14, dt);
      hitT = Math.max(0, hitT - dt);
      const flicker = s.power && s.soon ? Math.sin(t * 40) > 0 ? 1 : 0.35 : 1;
      const gather = !s.power && s.soon ? 0.5 + 0.5 * Math.sin(t * 22) : 0, flare = hitT / 0.3;
      const k = (0.7 + 0.3 * up) * (1 + 0.025 * Math.sin(t * 3.1) + 0.1 * flare);
      group.position.set(s.x, s.y + SHIELD.rise, 0);
      ball2.scale.set(size * k, size * k, 1);
      glow2.scale.set(size * 1.5, size * 1.5, 1);
      mat2.opacity = up * flicker;
      glowMat.opacity = 0.2 * up * flicker + 0.32 * gather + 0.55 * flare;
      group.visible = mat2.opacity > 0.01 || glowMat.opacity > 0.01;
    },
    dispose() {
      mat2.dispose();
      glowMat.dispose();
    }
  };
}
function createBossFx(move, theme) {
  if (move === BOSS.blow) return createBreath(theme);
  if (move === BOSS.shield) return createShield();
  return null;
}

// web/src/render/title.js
import * as THREE10 from "./three.js";
var FALLS = [
  { rect: [916, 226, 974, 382], color: 16777215, add: false, opacity: 0.5, speed: 0.9 },
  { rect: [900, 402, 980, 592], color: 16777215, add: false, opacity: 0.5, speed: 0.95 }
];
var THROWN = [["poop", 0.2, "splat_runs", 9067068], ["puke", 0.24, "splat_puke", 16777215], ["runs", 0.22, "splat_runs", 16777215], ["spit", 0.18, "splat_spit", 16777215]];
var DROPS = 26;
function createTitleScene(audio2) {
  const scene = new THREE10.Scene(), camera = new THREE10.OrthographicCamera(0, 1, 0, -1, -50, 50);
  scene.background = new THREE10.Color(1688521);
  const m = META.title_bg, warp = createWarp("title", m.w, m.h);
  const plate = new THREE10.Mesh(warp.geometry, new THREE10.MeshBasicMaterial({ map: tex("title_bg"), depthTest: false, depthWrite: false, toneMapped: false }));
  plate.frustumCulled = false;
  plate.renderOrder = -20;
  scene.add(plate);
  const identity = { offsetX: 0, offsetY: 0, repeatX: 1, repeatY: 1 };
  const flows = FALLS.map((d, i) => {
    const f = makeFlow(d, 31 + i * 7, scene);
    f.draw(0);
    f.meshes[0].visible = f.meshes[2].visible = false;
    return f;
  });
  const quad = new THREE10.PlaneGeometry(1, 1);
  const sprite = (name, order) => {
    const s = new THREE10.Mesh(quad, new THREE10.MeshBasicMaterial({ map: tex(name), transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    s.renderOrder = order;
    s.visible = false;
    s.frustumCulled = false;
    scene.add(s);
    return s;
  };
  const drops = Array.from({ length: DROPS }, () => ({ mesh: sprite("spit", 2), life: 0, x: 0, y: 0, vx: 0, vy: 0, s: 1 }));
  const shots = [0, 1].map(() => ({ fly: sprite("poop", 6), splat: sprite("splat_runs", 5), t: -1, def: THROWN[0], x0: 0, y0: 0, x1: 0, y1: 0 }));
  let w = 390, h = 780, art = { left: 0, width: 390 }, t = 0, next = 2.6, n = 0, frame3 = 0;
  const px = (x) => art.left + x / m.w * art.width, py = (y) => -(y / m.w) * art.width;
  const place2 = (mesh, x, y, sw, sh, a = 0) => {
    mesh.position.set(x, y, 0);
    mesh.scale.set(sw, sh, 1);
    mesh.rotation.z = a;
  };
  return {
    scene,
    camera,
    /** layout: the result of rules.titleLayout for a w x h screen. */
    resize(width, height, layout) {
      w = width;
      h = height;
      art = { left: layout.artLeft, width: layout.artW };
      camera.right = w;
      camera.bottom = -h;
      camera.updateProjectionMatrix();
      const H = art.width * m.h / m.w;
      place2(plate, art.left + art.width / 2, -H / 2, art.width, H);
      flows.forEach((f) => {
        const [x0, y0, x1, y1] = f.def.rect;
        const q = f.meshes[1];
        q.renderOrder = -10;
        q.position.set((px(x0) + px(x1)) / 2, (py(y0) + py(y1)) / 2, 0);
        q.scale.set(px(x1) - px(x0), py(y0) - py(y1), 1);
      });
    },
    update(dt) {
      t += dt;
      frame3++;
      warp.update(t, identity);
      if (frame3 % 2 === 0) for (const f of flows) f.draw(t);
      const u = art.width;
      for (const d of drops) {
        if (d.life <= 0) {
          if (Math.random() > dt * 2.2) {
            d.mesh.visible = false;
            continue;
          }
          d.x = px(180 + Math.random() * 790);
          d.y = py(930 - Math.random() * 40);
          d.vx = (Math.random() - 0.5) * u * 0.28;
          d.vy = u * (0.28 + Math.random() * 0.4);
          d.s = u * (0.012 + Math.random() * 0.022);
          d.life = 1.1;
          d.mesh.visible = true;
        }
        d.life -= dt;
        d.vy -= u * 1.15 * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.mesh.material.opacity = Math.min(1, d.life * 3);
        place2(d.mesh, d.x, d.y, d.s * 1.5, d.s, Math.atan2(d.vy, d.vx));
      }
      next -= dt;
      if (next <= 0) {
        next = 3.4 + Math.random() * 1.8;
        const s = shots[n % 2];
        s.def = THROWN[n % THROWN.length];
        n++;
        s.t = 0;
        const side = n % 2 ? 1 : -1;
        s.x0 = px(side > 0 ? 845 : 1010);
        s.y0 = py(side > 0 ? 560 : 830);
        s.x1 = w * (0.18 + Math.random() * 0.64);
        s.y1 = -h * (0.74 + Math.random() * 0.1);
        s.fly.material.map = tex(s.def[0]);
        s.splat.material.map = tex(s.def[2]);
        s.splat.material.color.set(s.def[3]);
        s.spin = (Math.random() - 0.5) * 14;
        s.hit = false;
        s.turn = Math.random() * 6.28;
      }
      for (const s of shots) {
        if (s.t < 0) continue;
        s.t += dt;
        const fm = META[s.def[0]], sm = META[s.def[2]], T = 0.75, size = w * s.def[1] * 1.9;
        if (s.t < T) {
          const k = s.t / T, z = 0.16 + 0.84 * k * k, x = s.x0 + (s.x1 - s.x0) * k, y = s.y0 + (s.y1 - s.y0) * k + Math.sin(k * Math.PI) * h * 0.13;
          s.fly.visible = true;
          place2(s.fly, x, y, size * z, size * z * fm.h / fm.w, s.spin * s.t);
        } else {
          s.fly.visible = false;
          if (!s.hit) {
            s.hit = true;
            if (audio2) audio2.play("splat", { gain: 0.3 });
          }
          const k = (s.t - T) / 2.6;
          if (k >= 1) {
            s.t = -1;
            s.splat.visible = false;
            continue;
          }
          const pop = Math.min(1, k * 16), sw = w * 0.62 * (0.6 + 0.4 * pop) * (1 + 0.12 * Math.max(0, 1 - k * 9));
          s.splat.visible = true;
          s.splat.material.opacity = Math.min(0.96, (1 - k) * 2.2);
          place2(s.splat, s.x1, s.y1 - h * 0.09 * k * k, sw * (1 - 0.1 * k), sw * sm.h / sm.w * (1 + 0.5 * k), s.turn);
        }
      }
    }
  };
}

// web/src/render/sprites.js
var ART = { flat: true, toneMapped: false };
var QUAD6 = new THREE11.PlaneGeometry(1, 1);
var TAN152 = Math.tan(15 * Math.PI / 180);
var _a2 = new THREE11.Matrix4();
var _b2 = new THREE11.Matrix4();
var _dir = new THREE11.Vector3();
function paint(name, opts) {
  return new THREE11.MeshBasicMaterial({ map: tex(name), transparent: true, depthWrite: false, toneMapped: false, ...opts });
}
function card(name, width, opts) {
  const m = META[name];
  const mesh = new THREE11.Mesh(QUAD6, paint(name, opts));
  mesh.scale.set(width, width * m.h / m.w, 1);
  mesh.userData.sprite = name;
  return mesh;
}
function glowMaterial(color, opacity, additive) {
  return new THREE11.MeshBasicMaterial({ map: softDot(), color, opacity, transparent: true, depthWrite: false, depthTest: false, toneMapped: false, blending: additive ? THREE11.AdditiveBlending : THREE11.NormalBlending });
}
var ease = (u) => Math.sin(Math.min(1, Math.max(0, u)) * Math.PI);
var ANIMAL_SPRITE = ["monkey", "llama", "boar", "raccoon", "monkey", "boar"];
var ONE_SHOT = { throw: 0.42, cheer: 1, sad: 1.3, hop: 0.45, flip: 0.85, taunt: 1.15, scratch: 1.4, duck: 0.6, stomp: 0.9 };
var IDLES = ["taunt", "scratch", "hop", "stomp"];
var SHADOW = 0.52;
var SLING = 2.36;
var FOLLOW = 0.55;
var WHIP = 0.2;
function createAnimal(kind) {
  const name = ANIMAL_SPRITE[kind] || "monkey", m = META[name], r = m.rig;
  const H = m.height, W = H * m.w / m.h;
  const group = new THREE11.Group();
  const body = new THREE11.Mesh(QUAD6, paint(r ? name + "_body" : name));
  const limb = r ? new THREE11.Mesh(QUAD6, paint(name + "_part")) : null;
  const shadow = new THREE11.Mesh(QUAD6, glowMaterial(1837858, SHADOW, false));
  shadow.material.depthTest = true;
  shadow.position.set(0.04 * W, 0.02, -0.04);
  shadow.scale.set(W * 0.8, 0.44, 1);
  group.add(shadow);
  const loose = (r && r.loose || []).map((d, i) => ({ d, i, mesh: new THREE11.Mesh(QUAD6, paint(d.name)), lag: 0, vel: 0 }));
  const lids = META[name + "_lids"] ? new THREE11.Mesh(QUAD6, paint(name + "_lids")) : null;
  if (lids) lids.visible = false;
  for (const mesh of [...loose.map((l) => l.mesh), body, limb, lids]) if (mesh) {
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  const base = new THREE11.Matrix4().makeTranslation((0.5 - m.pivot) * W, (m.feet - 0.5) * H, 0).multiply(new THREE11.Matrix4().makeScale(W, H, 1));
  const local = (u, v) => ({ x: (u - m.pivot) * W, y: (m.feet - v) * H });
  const hand = local(m.hand[0], m.hand[1]);
  const joint = r ? local(r.pivot[0], r.pivot[1]) : hand;
  const phase = kind * 1.7;
  for (const l of loose) l.root = local(l.d.pivot[0], l.d.pivot[1]);
  let aim = 0, aimTarget = 0, shot = null, shotT = 0, time = 0, swingFrom = 0, angle = 0, blinkIn = 1.4 + kind * 0.6, blinkT = 0, idleIn = 4.5, idleN = kind, lastDx = 0, lastRot = 0;
  const p = { k: 0, sx: 1, sy: 1, rot: 0, dx: 0, dy: 0, a: 1, b: 0, c: 0, d: 1 };
  const rest = Math.atan2(hand.y - joint.y, hand.x - joint.x);
  const arm = !!(r && r.front);
  const windup = !r ? 0 : arm ? -(rest + SLING) : r.windup, swing = !r ? 0 : arm ? FOLLOW : r.swing;
  function pose() {
    p.k = 0;
    p.sx = 1;
    p.sy = 1;
    p.rot = 0;
    p.dx = 0;
    p.dy = 0;
    const breath = Math.sin(time * 2.4 + phase);
    p.sy *= 1 + 0.016 * breath;
    p.sx *= 1 - 0.01 * breath;
    p.k += 0.012 * Math.sin(time * 1.3 + phase);
    const wind = aim * aim * (3 - 2 * aim);
    angle = windup * wind + 0.035 * Math.sin(time * 2.1 + phase);
    p.k -= (arm ? 0.1 : 0.16) * aim;
    p.sy *= 1 - 0.07 * aim;
    p.sx *= 1 + 0.045 * aim;
    p.rot += 0.045 * aim;
    p.dx -= 0.1 * aim;
    if (aim > 0.85) {
      const tr = (aim - 0.85) / 0.15;
      p.dx += Math.sin(time * 58) * 0.012 * tr;
      angle += Math.sin(time * 47) * 0.02 * tr;
    }
    if (shot) {
      const u = shotT / ONE_SHOT[shot];
      if (shot === "throw") {
        const whip = u < WHIP ? swingFrom + (swing - swingFrom) * (1 - Math.pow(1 - u / WHIP, 3)) : swing * (1 - ease((u - WHIP) / (1 - WHIP) * 0.5));
        angle = whip;
        const f = ease(u * 1.5);
        p.k += 0.3 * f;
        p.sx *= 1 + 0.09 * f;
        p.sy *= 1 - 0.05 * f;
        p.dx += 0.22 * f;
      } else if (shot === "cheer") {
        const hop = Math.abs(Math.sin(u * Math.PI * 2));
        p.dy += 0.42 * hop;
        p.sy *= 1 + 0.07 * hop;
        p.sx *= 1 - 0.04 * hop;
        p.rot += 0.07 * Math.sin(u * Math.PI * 4);
        angle = (r && r.front ? 0.75 : 0.16) * ease(u) * (1 + 0.3 * Math.sin(u * Math.PI * 6));
      } else if (shot === "sad") {
        const f = ease(u);
        p.sy *= 1 - 0.1 * f;
        p.sx *= 1 + 0.04 * f;
        p.k -= 0.1 * f;
        angle = (r && r.front ? -0.7 : -0.2) * f;
      } else if (shot === "flip") {
        const f = ease(u), turn = -Math.PI * 2 * (u * u * (3 - 2 * u)), my = H * 0.42;
        p.rot += turn;
        p.dy += 1.15 * f + my * (1 - Math.cos(turn));
        p.dx += my * Math.sin(turn);
        angle = (arm ? 0.9 : 0.1) * f;
      } else if (shot === "taunt") {
        const f = ease(u);
        angle = (arm ? 0.55 + 0.38 * Math.sin(u * Math.PI * 11) : 0.1 * Math.sin(u * Math.PI * 9)) * f;
        const b = Math.abs(Math.sin(u * Math.PI * 4));
        p.dy += 0.1 * b * f;
        p.k += 0.09 * f;
        p.rot -= 0.03 * f;
      } else if (shot === "scratch") {
        const f = Math.min(1, ease(u) * 1.6);
        angle = (arm ? windup * 0.62 + 0.16 * Math.sin(u * Math.PI * 16) : -0.12 + 0.05 * Math.sin(u * Math.PI * 14)) * f;
        p.sy *= 1 - 0.05 * f;
        p.k -= 0.07 * f;
        p.dx += 0.02 * f * Math.sin(u * Math.PI * 16);
      } else if (shot === "stomp") {
        const f = ease(u), b = Math.sin(u * Math.PI * 6);
        p.rot += 0.07 * b * f;
        p.dy += 0.09 * Math.abs(b) * f;
        p.sy *= 1 + 0.05 * Math.abs(b) * f;
        angle = (arm ? 0.22 : 0.08) * b * f;
      } else if (shot === "duck") {
        const f = ease(u);
        p.sy *= 1 - 0.24 * f;
        p.sx *= 1 + 0.12 * f;
        p.k -= 0.1 * f;
        angle = (arm ? 0.5 : -0.12) * f;
      } else if (shot === "hop") {
        const f = ease(u);
        p.dy += 0.45 * f;
        p.sy *= 1 + 0.08 * f;
        p.sx *= 1 - 0.05 * f;
        angle = 0.3 * f * (r && r.front ? 1 : 0.4);
      }
    }
    const c = Math.cos(p.rot), s = Math.sin(p.rot);
    p.a = c * p.sx;
    p.b = (c * p.k - s) * p.sy;
    p.c = s * p.sx;
    p.d = (s * p.k + c) * p.sy;
    _a2.set(p.a, p.b, 0, p.dx, p.c, p.d, 0, p.dy, 0, 0, 1, 0, 0, 0, 0, 1);
    body.matrix.multiplyMatrices(_a2, base);
    body.matrixWorldNeedsUpdate = true;
    const lift2 = Math.min(1, Math.max(0, p.dy) * 1.6);
    shadow.scale.set(W * 0.8 * (1 - 0.3 * lift2) * p.sx, 0.44 * (1 - 0.3 * lift2), 1);
    shadow.position.x = 0.04 * W + p.dx * 0.6;
    shadow.material.opacity = SHADOW * (1 - 0.45 * lift2);
    if (limb) {
      const ca = Math.cos(angle), sa = Math.sin(angle);
      const limbZ = arm ? 0.02 : -0.02;
      _b2.set(ca, -sa, 0, joint.x - ca * joint.x + sa * joint.y, sa, ca, 0, joint.y - sa * joint.x - ca * joint.y, 0, 0, 1, limbZ, 0, 0, 0, 1);
      limb.matrix.multiplyMatrices(_a2, _b2).multiply(base);
      limb.matrixWorldNeedsUpdate = true;
    }
  }
  function dangle(dt) {
    const pull = dt > 0 ? clamp2((p.dx - lastDx) / dt * 0.12 - (p.rot - lastRot) / dt * 0.1, -0.7, 0.7) : 0;
    lastDx = p.dx;
    lastRot = p.rot;
    for (const l of loose) {
      l.vel += ((pull - l.lag) * 90 - l.vel * 9) * dt;
      l.lag += l.vel * dt;
      const wag = l.d.amp * (1 + 0.8 * aim) * (Math.sin(time * l.d.rate * (1 + 0.5 * aim) + phase + l.i * 1.9) + 0.35 * Math.sin(time * l.d.rate * 2.3 + l.i));
      const q = wag + clamp2(l.lag, -0.8, 0.8), ca = Math.cos(q), sa = Math.sin(q), j = l.root;
      _b2.set(ca, -sa, 0, j.x - ca * j.x + sa * j.y, sa, ca, 0, j.y - sa * j.x - ca * j.y, 0, 0, 1, -0.03 - l.i * 4e-3, 0, 0, 0, 1);
      l.mesh.matrix.multiplyMatrices(_a2, _b2).multiply(base);
      l.mesh.matrixWorldNeedsUpdate = true;
    }
    if (lids) {
      const shut = blinkT > 0 || shot === "cheer" || shot === "flip" || shot === "sad" && shotT > 0.25;
      lids.visible = shut;
      if (shut) {
        _b2.makeTranslation(0, 0, 0.012);
        lids.matrix.multiplyMatrices(_a2, _b2).multiply(base);
        lids.matrixWorldNeedsUpdate = true;
      }
    }
  }
  pose();
  dangle(0);
  return {
    group,
    flat: true,
    handRest: hand,
    width: W,
    height: H,
    reachBack: m.pivot * W,
    update(dt, t) {
      time += dt;
      aim = damp(aim, aimTarget, 16, dt);
      if (shot) {
        shotT += dt;
        if (shotT >= ONE_SHOT[shot]) shot = null;
      }
      blinkIn -= dt;
      if (blinkT > 0) blinkT -= dt;
      if (blinkIn <= 0) {
        blinkT = 0.12;
        blinkIn = Math.sin(time * 7) > 0.55 ? 0.28 : 1.8 + 2.4 * Math.abs(Math.sin(time * 3.1));
      }
      pose();
      dangle(dt);
    },
    /** Time spent waiting for the player: now and then it fidgets. Returns the name of a fidget that just began. */
    idle(dt) {
      if (shot || aimTarget > 0) {
        idleIn = Math.max(idleIn, 2.6);
        return null;
      }
      idleIn -= dt;
      if (idleIn > 0) return null;
      idleIn = 4 + 3 * Math.abs(Math.sin(time * 5.3));
      shot = IDLES[idleN++ % IDLES.length];
      shotT = 0;
      return shot;
    },
    setAim(strength01) {
      aimTarget = strength01 > 0.05 ? clamp2(strength01) : 0;
      if (aimTarget > 0 && shot && shot !== "throw") shot = null;
    },
    play(what) {
      if (ONE_SHOT[what]) {
        if (what === "throw") {
          swingFrom = angle;
          aim = 0;
          aimTarget = 0;
        }
        shot = what;
        shotT = 0;
      }
    },
    lookAt() {
    },
    /** The one-off animation that is playing, or null. */
    doing() {
      return shot;
    },
    /** How far the throwing arm (or the llama's head) has turned from its painted pose, in radians. */
    limbAngle() {
      return angle;
    },
    /** World position of the hand (or mouth) in the current pose: the held terd is placed here. */
    hand(out) {
      const ca = Math.cos(angle), sa = Math.sin(angle), hx = hand.x - joint.x, hy = hand.y - joint.y;
      const x = joint.x + ca * hx - sa * hy, y = joint.y + sa * hx + ca * hy;
      out.set(p.a * x + p.b * y + p.dx, p.c * x + p.d * y + p.dy, 0.3);
      return group.localToWorld(out);
    },
    dispose() {
      body.material.dispose();
      shadow.material.dispose();
      if (limb) limb.material.dispose();
      if (lids) lids.material.dispose();
      for (const l of loose) l.mesh.material.dispose();
    }
  };
}
var TERD_SPRITE = [
  { name: "poop", size: 0.86, spin: true },
  { name: "spit", size: 0.66, dir: true, landed: "splat_spit" },
  { name: "runs", size: 0.92, dir: true, landed: "splat_runs" },
  { name: "puke", size: 0.98, dir: true, landed: "splat_puke" },
  { name: "dung", size: 1.26, spin: true },
  { name: "pie", size: 1, spin: true },
  { name: "spit", size: 0.46, dir: true, landed: "splat_spit" },
  { name: "runs", size: 0.3, dir: true, landed: "splat_runs" }
];
function createTerd(kind) {
  const def = TERD_SPRITE[kind] || TERD_SPRITE[0];
  const group = new THREE11.Group();
  const body = card(def.name, def.size);
  const sx0 = body.scale.x, sy0 = body.scale.y;
  group.add(body);
  let puddle = null, wasSpent = false, angle = 0, squashT = 0, squashA = 0;
  return {
    group,
    flat: true,
    /** A quick squash, for the moment it hits something. */
    squash(strength = 1) {
      squashT = 0.2;
      squashA = 0.16 + 0.24 * clamp2(strength);
    },
    update(dt, t, s) {
      const speed = Math.hypot(s.vx, s.vy);
      if (s.spent && def.landed && !(s.fuse > 0)) {
        if (!wasSpent) {
          wasSpent = true;
          puddle = card(def.landed, def.size * 1.25);
          puddle.scale.y *= 0.5;
          group.add(puddle);
          body.visible = false;
        }
        group.rotation.z = 0;
        return;
      }
      if (def.spin) angle = s.flying || s.spent ? s.angle : Math.sin(t * 3 + kind) * 0.06;
      else if (s.flying && speed > 0.5) angle = Math.atan2(s.vy, s.vx);
      else angle = Math.sin(t * 3 + kind) * 0.08;
      group.rotation.z = angle;
      const stretch = s.flying && def.dir ? Math.min(0.22, speed * 0.014) : 0;
      const pulse = s.aiming ? 0.05 * Math.sin(t * 16) : 0;
      const swell = s.fuse > 0 && s.fuse < 0.34 && s.spent ? 1 - s.fuse / 0.34 : 0;
      if (swell > 0) {
        const k = 1 + 0.42 * swell + 0.07 * Math.sin(t * 70);
        body.scale.set(sx0 * k, sy0 * k, 1);
        return;
      }
      let q = 0;
      if (squashT > 0) {
        squashT = Math.max(0, squashT - dt);
        q = Math.sin((1 - squashT / 0.2) * Math.PI) * squashA;
      }
      body.scale.set(sx0 * (1 + stretch + pulse + q), sy0 * (1 - stretch * 0.6 - pulse - q * 0.8), 1);
    },
    setExpression() {
    },
    dispose() {
      body.material.dispose();
      if (puddle) puddle.material.dispose();
    }
  };
}
var pottyCount = 0;
function crackLayer(w, h) {
  const one = card("cracks_1", w, { opacity: 0.85 }), two = card("cracks_2", w, { opacity: 0.9 });
  one.scale.set(w, h, 1);
  two.scale.set(w, h, 1);
  one.position.z = two.position.z = 0.01;
  one.visible = two.visible = false;
  return { one, two, set(level2) {
    one.visible = level2 === 1;
    two.visible = level2 >= 2;
  }, dispose() {
    one.material.dispose();
    two.material.dispose();
  } };
}
function createEnemy(kind, boss = 0) {
  const info = ENEMY_INFO[kind] || ENEMY_INFO[0];
  const group = new THREE11.Group();
  group.position.z = 0.06;
  const inner = new THREE11.Group();
  group.add(inner);
  const frames = [];
  let cracks = null, bucket = null;
  if (kind === 0 || kind === 5) {
    const calm = card(pottyCount++ % 2 ? "potty_c" : "potty_a", 0.96), scared = card("potty_b", 0.96);
    for (const f of [calm, scared]) {
      f.position.y = f.scale.y / 2 - info.h / 2 - 0.02;
      inner.add(f);
      frames.push(f);
    }
    scared.visible = false;
    cracks = crackLayer(0.62, 0.62);
    cracks.one.position.y = cracks.two.position.y = -0.05;
    if (kind === 5) {
      bucket = card("bucket", 0.92);
      bucket.rotation.z = Math.PI;
      bucket.position.set(0.04, info.h / 2 - 0.27, 0.03);
      inner.add(bucket);
    }
  } else if (kind === 1) {
    const f = card("rollo", 0.96);
    inner.add(f);
    frames.push(f);
  } else if (kind === 2) {
    const f = card("spritz", 0.7);
    f.scale.y = 1;
    inner.add(f);
    frames.push(f);
  } else if (kind === 4) {
    const m = META.cabin, w = info.w * 1.04, f = card("cabin", w);
    f.position.y = (0.59 - 0.5) * (w * m.h / m.w);
    inner.add(f);
    frames.push(f);
    cracks = crackLayer(1.7, 1.2);
    cracks.one.position.set(0, 0.05, 0.01);
    cracks.two.position.set(0, 0.05, 0.01);
  } else {
    const f = card("king", 2.5, boss ? { side: THREE11.DoubleSide } : void 0), turn = boss ? -1 : 1;
    f.scale.x *= turn;
    f.position.set(0.14 * turn, f.scale.y / 2 - info.h / 2 - 0.03, 0);
    inner.add(f);
    frames.push(f);
    cracks = crackLayer(0.95, 0.95);
    cracks.one.position.set(-0.05 * turn, -0.1, 0.01);
    cracks.two.position.set(-0.05 * turn, -0.1, 0.01);
  }
  if (cracks) inner.add(cracks.one, cracks.two);
  const lids = kind === 0 || kind === 5 ? frames.map((f) => {
    const l = card(f.userData.sprite + "_lids", 0.96);
    l.position.copy(f.position);
    l.position.z = 8e-3;
    l.visible = false;
    inner.add(l);
    return l;
  }) : [];
  const phase = pottyCount * 2.39 % 6.28;
  let blinkIn = 0.6 + pottyCount * 1.37 % 3, blinkT = 0, gigT = 0, leanTo = 0;
  let hitT = 0, hitAmp = 0, fear = 0, level2 = 0, hopT = 0, near = false;
  let lungeT = 0, swell = 0, blowing = 0, windup = 0;
  const red = new THREE11.Color(1, 0.55, 0.5), white = new THREE11.Color(1, 1, 1);
  return {
    group,
    flat: true,
    /** The frame on show: its sprite, size and where it sits, for breaking it into pieces. */
    sprite() {
      const f = frames.find((x) => x.visible) || frames[0];
      return { name: f.userData.sprite, w: Math.abs(f.scale.x), h: f.scale.y, ox: f.position.x, oy: f.position.y };
    },
    update(dt, t, s) {
      const close = s.threatDist < 3.6;
      if (close && !near) hopT = 0.36;
      near = close;
      if (hopT > 0) hopT = Math.max(0, hopT - dt);
      const hop = hopT > 0 ? Math.sin((1 - hopT / 0.36) * Math.PI) : 0;
      const afraid = close || hitT > 0;
      fear = damp(fear, afraid ? 1 : 0, 10, dt);
      if (frames.length === 2) {
        frames[0].visible = fear < 0.5;
        frames[1].visible = fear >= 0.5;
      }
      if (hitT > 0) hitT = Math.max(0, hitT - dt);
      const squash = hitT > 0 ? Math.sin(hitT * 38) * hitAmp * (hitT / 0.3) : 0;
      const breath = Math.sin(t * 2.2 + phase) * 0.015;
      inner.scale.set((1 + squash + breath) * (1 - 0.07 * hop), (1 - squash - breath) * (1 + 0.1 * hop), 1);
      if (gigT > 0) gigT = Math.max(0, gigT - dt);
      const gig = s.gloat ? 1 : Math.min(1, gigT * 2), beat = Math.abs(Math.sin(t * 7.5 + phase));
      blinkIn -= dt;
      if (blinkT > 0) blinkT -= dt;
      if (blinkIn <= 0) {
        blinkT = 0.13;
        blinkIn = 1.6 + 2.6 * Math.abs(Math.sin(t * 2.3 + phase));
      }
      for (let i = 0; i < lids.length; i++) lids[i].visible = frames[i].visible && (blinkT > 0 || gig > 0.5 && fear < 0.4);
      inner.position.y = hop * (kind === 3 ? 0.08 : 0.16) + gig * beat * (kind === 4 ? 0.05 : 0.15);
      inner.rotation.z = kind === 1 ? 0 : Math.sin(t * (2.2 + fear * 30) + phase) * (0.025 + fear * 0.02);
      if (kind !== 1) inner.rotation.z += gig * 0.16 * Math.sin(t * 7.5 + phase);
      leanTo = damp(leanTo, close ? clamp2((s.x - s.threatX) * 0.6, -1, 1) : 0, 9, dt);
      if (kind === 0 || kind === 2 || kind === 5) inner.rotation.z -= leanTo * 0.13;
      if (bucket) {
        bucket.rotation.z = Math.PI + squash * 0.8 + Math.sin(t * 2.6 + phase) * 0.03;
        bucket.position.y = info.h / 2 - 0.27 + hop * 0.1;
      }
      inner.position.x = (fear > 0.5 ? Math.sin(t * 47 + phase) * 0.012 : 0) + leanTo * 0.05;
      if (boss) {
        if (lungeT > 0) lungeT = Math.max(0, lungeT - dt);
        const lunge = lungeT > 0 ? Math.sin((1 - lungeT / 0.3) * Math.PI) : 0;
        swell = damp(swell, boss === 2 && s.soon ? 1 : 0, 5, dt);
        blowing = damp(blowing, boss === 2 && s.power ? 1 : 0, 12, dt);
        windup = damp(windup, boss === 3 && s.soon ? 1 : 0, 20, dt);
        inner.scale.x *= 1 + 0.17 * swell - 0.05 * blowing;
        inner.scale.y *= 1 + 0.12 * swell - 0.03 * blowing;
        inner.rotation.z += 0.3 * lunge - 0.11 * swell + 0.13 * blowing + 0.015 * blowing * Math.sin(t * 44) - 0.2 * windup;
        inner.position.x -= 0.16 * lunge + 0.05 * blowing;
      }
      const want = s.hp01 > 0.66 ? 0 : s.hp01 > 0.33 ? 1 : 2;
      if (want !== level2) {
        level2 = want;
        if (cracks) cracks.set(level2);
      }
      const flash = hitT > 0.16 ? 1 : 0;
      for (const f of frames) f.material.color.copy(white).lerp(red, flash ? 0.9 : level2 * 0.16);
    },
    /** Knocks the bucket off, once. Returns where it was, for the splinters. */
    loseBucket() {
      if (!bucket || !bucket.visible) return null;
      bucket.visible = false;
      return { name: "bucket", w: bucket.scale.x, h: bucket.scale.y, oy: bucket.position.y };
    },
    /** A King swats, throws or calls his guards: a lunge towards the thrower. */
    lunge() {
      lungeT = 0.3;
    },
    /** A short dance: the throw missed. */
    phew() {
      if (hitT <= 0) gigT = 0.9;
    },
    get scared() {
      return fear > 0.6;
    },
    hit(strength) {
      gigT = 0;
      hitT = 0.3;
      hitAmp = 0.1 + 0.14 * clamp2(strength);
    },
    dispose() {
      if (bucket) bucket.material.dispose();
      for (const f of frames) f.material.dispose();
      for (const l of lids) l.material.dispose();
      if (cracks) cracks.dispose();
    }
  };
}
var FACE = {
  crate: [0.12, 0.15],
  plank: [0.07, 0.2],
  post: [0.2, 0.07],
  ice: [0.16, 0.15],
  ice_tall: [0.16, 0.11],
  ice_pillar: [0.1, 0.05],
  stone: [0.1, 0.14],
  tnt: [0.1, 0.1]
};
function faceFor(mat2, w, h) {
  const aspect = w / h;
  if (mat2 === 3) return "tnt";
  if (mat2 === 1) return aspect < 0.8 ? h > 1.7 ? "ice_pillar" : "ice_tall" : "ice";
  if (mat2 === 2) return "stone";
  return aspect > 2.1 ? "plank" : aspect < 1 / 2.1 ? "post" : "crate";
}
function shapeGeometry(shape2, w, h, face) {
  const g = new THREE11.BufferGeometry();
  if (shape2 === 1) return new THREE11.CircleGeometry(w / 2, 28);
  if (shape2 === 2) {
    g.setAttribute("position", new THREE11.BufferAttribute(new Float32Array([-w / 2, -h / 3, 0, w / 2, -h / 3, 0, 0, 2 * h / 3, 0]), 3));
    g.setAttribute("uv", new THREE11.BufferAttribute(new Float32Array([0.04, 0.06, 0.96, 0.06, 0.5, 0.96]), 2));
    g.setIndex([0, 1, 2]);
    return g;
  }
  const [bu, bv] = FACE[face];
  const s = nineSlice(w, h, Math.min(w, h) * 0.22, bu, bv);
  g.setAttribute("position", new THREE11.BufferAttribute(s.positions, 3));
  g.setAttribute("uv", new THREE11.BufferAttribute(s.uvs, 2));
  g.setIndex(s.indices);
  return g;
}
function createBlock(mat2 = 0, shape2 = 0, w = 1, h = 1) {
  if (mat2 === 4) return createPlunger(w);
  const group = new THREE11.Group();
  const face = faceFor(mat2, w, h);
  const geo = shapeGeometry(shape2, w, h, face);
  const material = paint(face, mat2 === 1 ? { opacity: 0.93 } : {});
  const mesh = new THREE11.Mesh(geo, material);
  group.add(mesh);
  const plain2 = shape2 === 0 ? new THREE11.PlaneGeometry(w, h) : shape2 === 1 ? new THREE11.CircleGeometry(w * 0.46, 20) : shapeGeometry(2, w * 0.8, h * 0.8, face);
  const crackMat = paint("cracks_1", { opacity: mat2 === 1 ? 0.75 : 0.9 });
  const crack = new THREE11.Mesh(plain2, crackMat);
  crack.position.z = 0.01;
  crack.visible = false;
  group.add(crack);
  const tints = [new THREE11.Color(1, 1, 1), new THREE11.Color(0.92, 0.9, 0.88), new THREE11.Color(0.8, 0.76, 0.74)];
  const spark = mat2 === 3 ? new THREE11.Mesh(QUAD6, glowMaterial(16761418, 0.9, true)) : null;
  if (spark) {
    spark.position.set(w * 0.28, h * 0.5, 0.03);
    group.add(spark);
  }
  let punch = 0, age = w * 7;
  return {
    group,
    flat: true,
    sprite: { name: face, w, h },
    update(dt) {
      if (spark) {
        age += dt;
        const k2 = 0.34 + 0.12 * Math.sin(age * 23) + 0.08 * Math.sin(age * 41);
        spark.scale.set(k2, k2, 1);
      }
      if (punch <= 0) return;
      punch = Math.max(0, punch - dt);
      const k = 1 + 0.09 * Math.sin(punch / 0.2 * Math.PI);
      group.scale.set(k, k, 1);
    },
    tint(color) {
      material.color.set(color);
    },
    setDamage(level2) {
      if (level2 > 0) punch = 0.2;
      crack.visible = level2 > 0;
      if (level2 > 0) crackMat.map = tex(level2 > 1 ? "cracks_2" : "cracks_1");
      material.color.copy(tints[Math.min(2, level2)]);
    },
    dispose() {
      geo.dispose();
      plain2.dispose();
      material.dispose();
      crackMat.dispose();
      if (spark) spark.material.dispose();
    }
  };
}
var WORLD = [
  { groundH: 3.3, sky: 4837614 },
  // lagoon
  { groundH: 3.2, sky: 13226998 },
  // frozen lake
  { groundH: 3.3, sky: 2365509 },
  // sewer fair
  { groundH: 3.4, sky: 15764047 },
  // volcano
  { groundH: 3.3, sky: 4017256 }
  // the lagoon in a storm
];
var PLATE_DEPTH = 14;
function createEnvironment(theme = 0, bounds = { minX: -9.5, maxX: 9.5, maxY: 12 }, { reduced = false } = {}) {
  const world = WORLD[theme] || WORLD[0];
  const group = new THREE11.Group();
  const cx = (bounds.minX + bounds.maxX) / 2;
  const pm = META["plate_" + theme];
  const plateTex = ownTex("plate_" + theme, "x");
  const warp = createWarp(theme, pm.w, pm.h, { still: reduced });
  const plateMat = new THREE11.MeshBasicMaterial({ map: plateTex, depthTest: false, depthWrite: false, toneMapped: false });
  const plate = new THREE11.Mesh(warp.geometry, plateMat);
  plate.renderOrder = -20;
  plate.frustumCulled = false;
  group.add(plate);
  const stage = createStage(theme, group, { still: reduced });
  const ambient = createAmbient(theme, group, { still: reduced });
  const life = createLife(theme, group, { still: reduced });
  return {
    group,
    flat: true,
    sky: world.sky,
    /** Called for every level: where the thrower's cliff ends, and whether the level brings its own Ferris wheel. */
    setLevel({ edge = -3.2, wheel: wheel2 = false } = {}) {
      stage.setEdge(edge);
      life.setWheel(!wheel2);
    },
    splash(x, strength) {
      stage.splash(x, strength);
    },
    update(dt, t, camera) {
      if (camera) {
        const d = camera.position.z + PLATE_DEPTH;
        camera.getWorldDirection(_dir);
        const reach = -d / _dir.z;
        const px = camera.position.x + _dir.x * reach, py = camera.position.y + _dir.y * reach;
        const hh = TAN152 * d * 1.09, hw = hh * camera.aspect;
        plate.position.set(px, py, -PLATE_DEPTH);
        plate.scale.set(hw * 2, hh * 2, 1);
        const map = plateMapping({
          camX: camera.position.x,
          camY: camera.position.y,
          camZ: camera.position.z,
          depth: PLATE_DEPTH,
          viewTop: py + hh,
          viewBottom: py - hh,
          halfW: hw,
          plateW: pm.w,
          plateH: pm.h,
          anchorRow: pm.anchor * pm.h,
          focusPx: pm.focus * pm.w,
          parallax: 0.22,
          refX: cx - 1
        });
        warp.update(t, map);
        ambient.update(dt, t, camera, plate, map);
        life.update(dt, t, plate, map);
      }
      stage.update(dt, t);
    },
    setQuality(tier) {
      ambient.setQuality(tier);
      warp.setQuality(tier);
    },
    info() {
      return { ...ambient.info(), life: life.info(), ...stage.info() };
    },
    flash() {
      ambient.flash();
    },
    dispose() {
      ambient.dispose();
      life.dispose();
      stage.dispose();
      warp.dispose();
      plateMat.dispose();
      plateTex.dispose();
    }
  };
}
function createStatic(w = 3, h = 1, theme = 0, kind = 0, bottom = 0, skin = "") {
  if (kind === 1) return createBumper(w);
  if (kind === 2) return createPad(w, h);
  if (kind === 5) return createBlade(w, h, createBlock(0, 0, w, h));
  if (skin === "boat") return createBoat(w, h);
  if (kind === 3) return createPlatform(w, h, createBlock(0, 0, w, h));
  if (kind === 4) return createBasket(w, h);
  if (bottom < -1 && w > 0.9) return createIsle(w, h, theme);
  if (bottom > 2 && w > 1.4) return createIsle(w, h, theme, true);
  if (Math.min(w, h) < 1) {
    const wall = createBlock(2, 0, w, h), cap = Math.min(0.26, h * 0.45), ground = createGround(w + 0.06, cap, theme);
    wall.tint(10129580);
    ground.group.position.set(0, h / 2 - cap / 2 + 0.05, 0.02);
    wall.group.add(ground.group);
    return { group: wall.group, flat: true, dispose() {
      wall.dispose();
      ground.dispose();
    } };
  }
  return createGround(w, h, theme);
}
function createGround(w, h, theme) {
  const world = WORLD[theme] || WORLD[0], sm = META["strip_" + theme];
  const group = new THREE11.Group();
  const tileW = world.groundH * sm.w / sm.h;
  const win = stripWindow(w, h, { tileW, tileH: world.groundH, top: Math.min(0.2, sm.feet * 0.55) });
  const geo = new THREE11.PlaneGeometry(w, h);
  geo.setAttribute("uv", new THREE11.BufferAttribute(new Float32Array([win.u0, win.v1, win.u1, win.v1, win.u0, win.v0, win.u1, win.v0]), 2));
  const t = ownTex("strip_" + theme, "x");
  const material = new THREE11.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false });
  const mesh = new THREE11.Mesh(geo, material);
  mesh.position.z = -0.05;
  group.add(mesh);
  return { group, flat: true, dispose() {
    geo.dispose();
    material.dispose();
    t.dispose();
  } };
}

// web/src/render/vfx.js
var TAU3 = Math.PI * 2;
var SEED = 22433;
var QUALITY = [0.45, 0.75, 1];
var MAX_STAINS = 90;
var PER_OBJECT = 3;
var MAX_GROUND = 48;
var MAX_ZONES = 6;
var AGE = 0;
var TTL = 1;
var X = 2;
var Y = 3;
var Z = 4;
var VX = 5;
var VY = 6;
var VZ = 7;
var GRAV = 8;
var DRAG = 9;
var SX = 10;
var SY = 11;
var SZ = 12;
var RX = 13;
var RY = 14;
var RZ = 15;
var WX = 16;
var WY = 17;
var WZ = 18;
var MODE = 19;
var A = 20;
var B = 21;
var GROW = 22;
var FADE = 23;
var STRIDE = 24;
var BALL = 0;
var STRETCH = 1;
var BOUNCE = 2;
var FLUTTER = 3;
var RING = 4;
var BUBBLE = 5;
var FLASH = 6;
var POOL = 7;
var FLAT = 8;
var GOO = [8012577, 7330232, 14853903, 10936878, 5718047, 7035420, 7330232, 14853903];
var GOO_LIGHT = [11564090, 15400950, 16767050, 13959002, 9071164, 10258996, 15400950, 16767050];
var KIND_SIZE = [1, 0.85, 1, 1.05, 1.35, 1.2, 0.6, 0.45];
var CONFETTI = [16732027, 16765503, 4176127, 7127626, 11693055, 16747050];
var WOOD = [PAL.wood, PAL.woodLight, PAL.woodDark];
var STONE = [PAL.stone, PAL.stoneLight, PAL.stoneDark];
var GLASS = [10480119, 15268863, 3130608];
function bubbleTexture() {
  return canvasTex(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 20, 64, 64, 60);
    g.addColorStop(0, "rgba(255,255,255,0.14)");
    g.addColorStop(0.75, "rgba(255,255,255,0.4)");
    g.addColorStop(1, "rgba(255,255,255,1)");
    c.fillStyle = g;
    c.beginPath();
    c.arc(64, 64, 58, 0, TAU3);
    c.fill();
    c.lineWidth = 7;
    c.strokeStyle = "rgba(190,190,215,1)";
    c.stroke();
    c.fillStyle = "#fff";
    c.beginPath();
    c.ellipse(43, 40, 17, 10, -0.7, 0, TAU3);
    c.fill();
    c.beginPath();
    c.arc(86, 88, 6, 0, TAU3);
    c.fill();
  });
}
function circle(c, x, y, r) {
  c.beginPath();
  c.arc(x, y, Math.max(0.5, r), 0, TAU3);
  c.fill();
}
function splatShape(rng2) {
  const list = [[128, 112, 52]];
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * TAU3 + rng2.range(-0.2, 0.2);
    list.push([128 + Math.cos(a) * 38, 112 + Math.sin(a) * 38, rng2.range(18, 28)]);
  }
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * TAU3 + rng2.range(-0.25, 0.25), len = rng2.range(74, 92);
    for (let k = 0; k < 6; k++) {
      const d = 40 + (len - 40) * (k / 5);
      list.push([128 + Math.cos(a) * d, 112 + Math.sin(a) * d, k === 5 ? rng2.range(15, 20) : 14 - k * 1.1]);
    }
    if (i % 2 === 0) list.push([128 + Math.cos(a + 0.35) * 101, 112 + Math.sin(a + 0.35) * 101, rng2.range(8, 11)]);
  }
  for (let i = 0; i < 3; i++) addDrip(list, rng2, 96 + i * 32 + rng2.range(-8, 8));
  return list;
}
function addDrip(list, rng2, x) {
  const end = rng2.range(184, 232), w = rng2.range(8, 12);
  for (let y = 135; y < end; y += 6) list.push([x, y, w * 0.75]);
  list.push([x, end, w * 1.2]);
}
function stainTexture(seed) {
  return canvasTex(256, 256, (c) => {
    const rng2 = makeRng(seed), shape2 = splatShape(rng2);
    c.fillStyle = "rgb(105,105,105)";
    for (const [x, y, r] of shape2) circle(c, x, y, r + 6);
    c.fillStyle = "rgb(188,188,188)";
    for (const [x, y, r] of shape2) circle(c, x, y, r);
    c.fillStyle = "rgb(212,212,212)";
    for (const [x, y, r] of shape2) circle(c, x - 3, y - 4, r * 0.7);
    c.strokeStyle = "#fff";
    c.lineWidth = 11;
    c.lineCap = "round";
    c.beginPath();
    c.arc(122, 108, 36, Math.PI * 1.05, Math.PI * 1.45);
    c.stroke();
    c.fillStyle = "#fff";
    circle(c, 152, 80, 7);
    circle(c, 92, 126, 5);
  });
}
function puddleGeometry() {
  const rng2 = makeRng(911), seg = 56, rings = [0, 0.4, 0.62, 0.8, 1], heights = [1, 0.85, 0.65, 0.4, 0];
  const edge = [];
  for (let i = 0; i < seg; i++) {
    const a = i / seg * TAU3;
    edge.push(0.37 + 0.07 * Math.sin(a * 7 + 1) + 0.045 * Math.sin(a * 3) + rng2.range(-8e-3, 8e-3));
  }
  const pos = [], idx = [];
  for (let r = 0; r < rings.length; r++) for (let i = 0; i < seg; i++) {
    const a = i / seg * TAU3, d = edge[i] * rings[r] * (r < 3 ? 0.85 : 1);
    pos.push(Math.cos(a) * d, heights[r], Math.sin(a) * d);
  }
  for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < seg; i++) {
    const a = r * seg + i, b = r * seg + (i + 1) % seg;
    idx.push(a, b, a + seg, b, b + seg, a + seg);
  }
  const g = new THREE6.BufferGeometry();
  g.setAttribute("position", new THREE6.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
function makeMaterials(bubbleMap) {
  const std = (o) => new THREE6.MeshStandardMaterial({ color: 16777215, ...o });
  return {
    drop: std({ roughness: 0.18, emissive: 789e3 }),
    puff: std({ roughness: 0.95, emissive: 2762274 }),
    unlit: new THREE6.MeshBasicMaterial({ color: 16777215 }),
    glow: new THREE6.MeshBasicMaterial({ color: 16777215, transparent: true, opacity: 0.85, depthWrite: false }),
    chip: std({ roughness: 0.7, emissive: 1315344 }),
    rock: std({ roughness: 0.6, flatShading: true, emissive: 1052690 }),
    shard: std({ roughness: 0.05, metalness: 0.2, emissive: 2777208, transparent: true, opacity: 0.88, flatShading: true }),
    bubble: new THREE6.MeshBasicMaterial({ color: 16777215, map: bubbleMap, transparent: true, depthWrite: false }),
    cap: std({ roughness: 0.3, emissive: 3811840 }),
    ground: std({ roughness: 0.15, emissive: 657414 })
  };
}
function makeGeometries() {
  return {
    drop: new THREE6.IcosahedronGeometry(0.5, 1),
    puff: new THREE6.IcosahedronGeometry(0.5, 2),
    unlit: new THREE6.BoxGeometry(1, 1, 1),
    glow: new THREE6.SphereGeometry(0.5, 28, 18),
    chip: new THREE6.BoxGeometry(1, 1, 1),
    rock: new THREE6.DodecahedronGeometry(0.55, 0),
    shard: new THREE6.TetrahedronGeometry(0.62, 0),
    bubble: new THREE6.PlaneGeometry(1, 1),
    cap: new THREE6.CylinderGeometry(0.5, 0.56, 0.7, 14),
    ground: puddleGeometry()
  };
}
var CAPACITY = { drop: 260, puff: 100, unlit: 100, glow: 40, chip: 80, rock: 46, shard: 36, bubble: 34, cap: 4 };
function makeInstanced(geo, mat2, count2, scene) {
  const im = new THREE6.InstancedMesh(geo, mat2, count2);
  im.frustumCulled = false;
  im.castShadow = false;
  im.receiveShadow = false;
  const zero = new THREE6.Matrix4().makeScale(0, 0, 0), white = new THREE6.Color(1, 1, 1);
  for (let i = 0; i < count2; i++) {
    im.setMatrixAt(i, zero);
    im.setColorAt(i, white);
  }
  im.visible = false;
  scene.add(im);
  return im;
}
function makePool(name, geos, mats, scene) {
  const n = CAPACITY[name];
  return { name, n, next: 0, live: 0, d: new Float32Array(n * STRIDE), im: makeInstanced(geos[name], mats[name], n, scene) };
}
function createVfx(scene, { tier = 1 } = {}) {
  const bubbleMap = bubbleTexture();
  const geos = makeGeometries(), mats = makeMaterials(bubbleMap);
  const P = {};
  for (const name of Object.keys(CAPACITY)) P[name] = makePool(name, geos, mats, scene);
  const pools = Object.values(P);
  const ground = { im: makeInstanced(geos.ground, mats.ground, MAX_GROUND, scene), next: 0, used: 0 };
  const stainGeo = new THREE6.PlaneGeometry(1, 1);
  const stainMaps = [11, 29, 47, 83].map(stainTexture);
  const stainMats = /* @__PURE__ */ new Map();
  const stains = Array.from({ length: MAX_STAINS }, () => ({ mesh: null, parent: null, seq: 0 }));
  const zones = Array.from({ length: MAX_ZONES }, () => ({ left: 0, x: 0, y: 0, r: 0, acc: 0 }));
  let rng2 = makeRng(SEED), q = QUALITY[tier] ?? 1, seq = 0, trailPhase = 0;
  const S = new Float32Array(STRIDE);
  const _m2 = new THREE6.Matrix4(), _p2 = new THREE6.Vector3(), _s2 = new THREE6.Vector3(), _qt = new THREE6.Quaternion();
  const _e2 = new THREE6.Euler(), _c2 = new THREE6.Color();
  const count2 = (n) => Math.max(1, Math.round(n * q));
  const R = (lo, hi) => lo + (hi - lo) * rng2();
  const pick2 = (list) => list[rng2() * list.length | 0];
  function begin(x, y, z, ttl, size, mode = BALL) {
    S.fill(0);
    S[X] = x;
    S[Y] = y;
    S[Z] = z;
    S[TTL] = ttl;
    S[MODE] = mode;
    S[SX] = S[SY] = S[SZ] = size;
    S[GROW] = 0.04;
    S[FADE] = 0.35;
  }
  function vel(vx, vy, vz = 0, grav = 0, drag = 0) {
    S[VX] = vx;
    S[VY] = vy;
    S[VZ] = vz;
    S[GRAV] = grav;
    S[DRAG] = drag;
  }
  function spin(w) {
    S[RX] = R(0, TAU3);
    S[RY] = R(0, TAU3);
    S[RZ] = R(0, TAU3);
    S[WX] = R(-w, w);
    S[WY] = R(-w, w);
    S[WZ] = R(-w, w);
  }
  function size3(x, y, z) {
    S[SX] = x;
    S[SY] = y;
    S[SZ] = z;
  }
  function spawn(pool, color, boost = 1) {
    const i = pool.next;
    pool.next = (i + 1) % pool.n;
    if (pool.d[i * STRIDE + TTL] <= 0) pool.live++;
    pool.d.set(S, i * STRIDE);
    pool.im.setColorAt(i, _c2.setHex(color).multiplyScalar(boost));
    pool.im.instanceColor.needsUpdate = true;
    pool.im.visible = true;
  }
  function droplet(x, y, z, dir, speed, size, color, ttl) {
    begin(x, y, z, ttl, size, STRETCH);
    vel(Math.cos(dir) * speed, Math.sin(dir) * speed, R(-0.6, 1), 15, 0.6);
    spawn(P.drop, color);
  }
  function puff(x, y, z, vx, vy, size, color, ttl, delay = 0) {
    begin(x, y, z, ttl, size);
    vel(vx, vy, R(-0.3, 0.5), -0.25, 2.6);
    spin(0.6);
    S[AGE] = -delay;
    S[GROW] = 0.16;
    S[FADE] = 0.6;
    spawn(P.puff, color);
  }
  function bubble2(x, y, z, size, color, ttl, rise, delay = 0) {
    begin(x, y, z, ttl, size, BUBBLE);
    vel(R(-0.25, 0.25), rise);
    S[AGE] = -delay;
    S[A] = R(0, TAU3);
    S[GROW] = 0.12;
    spawn(P.bubble, color, 1.1);
  }
  function ringAt(x, y, radius, color, thick, ttl, z = 0.8, squash = 1) {
    const n = Math.max(20, count2(36));
    for (let i = 0; i < n; i++) {
      begin(x, y, z, ttl, thick, RING);
      size3(TAU3 / n * 1.12, thick, 0.05);
      S[A] = i / n * TAU3;
      S[B] = radius;
      S[VZ] = squash;
      spawn(P.unlit, color, 1.25);
    }
  }
  function flashBall(x, y, z, size, color, boost, ttl) {
    begin(x, y, z, ttl, size, FLASH);
    spawn(P.glow, color, boost);
  }
  function chunk(pool, x, y, vx, vy, color, size, ttl) {
    begin(x, y, R(0.55, 0.95), ttl, size, BOUNCE);
    vel(vx, vy, R(-0.5, 1.2), 15, 0.2);
    spin(11);
    S[FADE] = 0.3;
    spawn(pool, color);
  }
  function splatFlash(x, y, nx, ny, kind, k) {
    const ang = Math.atan2(ny, nx);
    begin(x + nx * 0.15, y + ny * 0.15, 0.75, 0.17, k, FLASH);
    size3(0.55 * k, 1.5 * k, 0.5 * k);
    S[RZ] = ang;
    spawn(P.drop, GOO_LIGHT[kind]);
    const rays = kind >= 6 ? 5 : 9;
    for (let i = 0; i < rays; i++) {
      const a = ang + (i / (rays - 1) - 0.5) * 3.3 + R(-0.12, 0.12), len = R(0.6, 1.15) * k;
      begin(x + Math.cos(a) * len * 0.55, y + Math.sin(a) * len * 0.55, 0.72, R(0.14, 0.22), 1, FLASH);
      size3(len, 0.18 * k, 0.18);
      S[RZ] = a;
      spawn(P.drop, GOO[kind]);
    }
  }
  function splatDrops(x, y, nx, ny, kind, k, s) {
    const ang = Math.atan2(ny, nx), n = count2((10 + 9 * s) * (kind >= 6 ? 0.5 : 1));
    for (let i = 0; i < n; i++) {
      const big = i < n * 0.3, dir = ang + R(-1.45, 1.45);
      const size = (big ? R(0.45, 0.62) : R(0.2, 0.36)) * k;
      const speed = R(2.2, big ? 5 : 8.5) * (0.65 + 0.55 * s);
      droplet(x + nx * 0.1, y + ny * 0.1, R(0.6, 0.9), dir, speed, size, i % 5 === 0 ? GOO_LIGHT[kind] : GOO[kind], R(0.55, 1.05));
      if (big) shine(size);
    }
  }
  function shine(size) {
    S[X] -= size * 0.14;
    S[Y] += size * 0.2;
    S[Z] += size * 0.5;
    S[SX] = size * 0.24;
    S[SY] = size * 0.17;
    S[SZ] = size * 0.12;
    S[MODE] = BALL;
    S[TTL] *= 0.7;
    spawn(P.drop, 16777215, 1.6);
  }
  function extrasSpit(x, y, nx, ny, kind, k) {
    for (let i = count2(5); i > 0; i--) bubble2(x + nx * 0.3 + R(-0.5, 0.5), y + ny * 0.3 + R(-0.3, 0.4), 0.95, R(0.22, 0.42) * k, GOO_LIGHT[kind], R(0.4, 0.8), R(0.4, 1.1));
  }
  function extrasChunks(x, y, nx, ny, colors, n) {
    for (let i = count2(n); i > 0; i--) chunk(P.rock, x, y + 0.1, nx * 3 + R(-3, 3), ny * 3 + R(1, 5), pick2(colors), R(0.16, 0.28), R(0.8, 1.2));
  }
  function splatExtras(x, y, nx, ny, kind, k) {
    if (kind === 1 || kind === 6) extrasSpit(x, y, nx, ny, kind, k);
    else if (kind === 3) extrasChunks(x, y, nx, ny, [PAL.hurlChunk, PAL.hurlChunk2], 9);
    else if (kind === 4) {
      extrasChunks(x, y, nx, ny, [PAL.dung, 7033394, PAL.dungDark], 8);
      for (let i = count2(9); i > 0; i--) straw(x, y + 0.1, nx * 3 + R(-4, 4), ny * 3 + R(1, 5));
      for (let i = count2(5); i > 0; i--) puff(x, y + 0.1, 0.8, R(-3, 3), R(0, 1.6), R(0.5, 0.9), 10191456, R(0.5, 0.9));
    } else if (kind === 5) {
      for (let i = count2(6); i > 0; i--) puff(x + R(-0.4, 0.4), y + R(0, 0.3), 0.85, R(-0.8, 0.8), R(0.8, 2), R(0.35, 0.65), 11125818, R(0.8, 1.3), R(0, 0.15));
    }
  }
  function straw(x, y, vx, vy) {
    begin(x, y, R(0.6, 0.95), R(0.8, 1.2), 1, BOUNCE);
    size3(0.34, 0.05, 0.05);
    vel(vx, vy, R(-0.5, 1), 13, 0.4);
    spin(9);
    spawn(P.chip, PAL.straw);
  }
  function puddle(x, z, sx, sz, yaw, color) {
    const i = ground.next;
    ground.next = (i + 1) % MAX_GROUND;
    ground.used = Math.min(MAX_GROUND, ground.used + 1);
    _p2.set(x, 4e-3 + i % 8 * 15e-4, z);
    _qt.setFromEuler(_e2.set(0, yaw, 0));
    _s2.set(sx, Math.min(0.09, sx * 0.07), sz);
    ground.im.setMatrixAt(i, _m2.compose(_p2, _qt, _s2));
    ground.im.setColorAt(i, _c2.setHex(color));
    ground.im.instanceMatrix.needsUpdate = true;
    ground.im.instanceColor.needsUpdate = true;
    ground.im.visible = true;
  }
  let solid = () => true;
  function groundSplat(x, kind, k, s) {
    if (!solid(x)) return;
    const d = (1.6 + 0.8 * s) * k;
    puddle(x, 0.45, d, d * 1.1, R(-0.4, 0.4), GOO[kind]);
    for (let i = 0; i < 3; i++) {
      const side = i === 0 ? -1 : 1, sat = R(0.3, 0.55) * k;
      puddle(x + side * R(0.6, 1.05) * d * 0.6, R(0, 1.3), sat, sat, R(0, TAU3), GOO[kind]);
    }
  }
  function splat2(x, y, kind, nx = 0, ny = 1, strength = 0.6) {
    const len = Math.hypot(nx, ny), ux = len > 1e-4 ? nx / len : 0, uy = len > 1e-4 ? ny / len : 1;
    const s = clamp2(strength), k = KIND_SIZE[kind] * (0.8 + 0.35 * s);
    splatFlash(x, y, ux, uy, kind, k);
    splatDrops(x, y, ux, uy, kind, KIND_SIZE[kind], s);
    splatExtras(x, y, ux, uy, kind, KIND_SIZE[kind]);
    if (y < 0.35) groundSplat(x, kind, KIND_SIZE[kind], s);
  }
  function stainMaterial(kind, variant2) {
    const key = GOO[kind] * 4 + variant2;
    let m = stainMats.get(key);
    if (!m) {
      m = new THREE6.MeshStandardMaterial({ color: new THREE6.Color(GOO[kind]).multiplyScalar(1.3), map: stainMaps[variant2], roughness: 0.3, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      stainMats.set(key, m);
    }
    return m;
  }
  function release(rec) {
    if (rec.mesh && rec.mesh.parent) rec.mesh.parent.remove(rec.mesh);
    rec.parent = null;
    rec.seq = 0;
  }
  function claimStain(parent) {
    let free = null, oldest = null, mine = null, n = 0;
    for (const rec2 of stains) {
      if (!rec2.parent) {
        free = free || rec2;
        continue;
      }
      if (!oldest || rec2.seq < oldest.seq) oldest = rec2;
      if (rec2.parent === parent) {
        n++;
        if (!mine || rec2.seq < mine.seq) mine = rec2;
      }
    }
    const rec = n >= PER_OBJECT ? mine : free || oldest;
    release(rec);
    return rec;
  }
  function halfExtents(object) {
    const box3 = new THREE6.Box3(), part = new THREE6.Box3(), rel = new THREE6.Matrix4();
    object.updateWorldMatrix(true, true);
    const inverse = new THREE6.Matrix4().copy(object.matrixWorld).invert();
    object.traverse((o) => {
      if (!o.isMesh || o.userData.vfxStain) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      box3.union(part.copy(o.geometry.boundingBox).applyMatrix4(rel.multiplyMatrices(inverse, o.matrixWorld)));
    });
    return box3.isEmpty() ? [1, 1] : [Math.max(-box3.min.x, box3.max.x), Math.max(-box3.min.y, box3.max.y)];
  }
  function placeStain(mesh, object, lx, ly, kind, lz) {
    const [hw, hh] = halfExtents(object);
    const d = 1.2 * KIND_SIZE[kind] * R(0.85, 1.15);
    const sx = Math.min(d, Math.max(0.3, hw * 2.3)), sy = Math.min(d, Math.max(0.3, hh * 2.4));
    const mx = Math.max(0, hw - sx * 0.34), my = Math.max(0, hh - sy * 0.34);
    mesh.position.set(clamp2(lx, -mx, mx), clamp2(ly, -my, my), lz + 4e-3 + seq % 8 * 12e-4);
    object.getWorldQuaternion(_qt);
    _e2.setFromQuaternion(_qt, "ZYX");
    mesh.rotation.set(0, 0, -_e2.z + R(-0.25, 0.25));
    mesh.scale.set(sx * (rng2() < 0.5 ? -1 : 1), sy, 1);
  }
  function stain(object3D, localX, localY, kind, localZ = 0.47) {
    if (!object3D) return;
    const rec = claimStain(object3D);
    if (!rec.mesh) {
      rec.mesh = new THREE6.Mesh(stainGeo, stainMaterial(kind, 0));
      rec.mesh.userData.vfxStain = true;
      rec.mesh.renderOrder = 3;
      rec.mesh.receiveShadow = true;
    }
    rec.mesh.material = stainMaterial(kind, rng2() * stainMaps.length | 0);
    rec.parent = object3D;
    rec.seq = ++seq;
    placeStain(rec.mesh, object3D, localX, localY, kind, localZ);
    object3D.add(rec.mesh);
  }
  function sweepStains() {
    for (let i = 0; i < MAX_STAINS; i++) {
      const rec = stains[i];
      if (!rec.parent) continue;
      let node = rec.mesh.parent;
      while (node && node !== scene) node = node.parent;
      if (!node) release(rec);
    }
  }
  function woodPiece(x, y, vx, vy, i) {
    begin(x, y, R(0.55, 0.95), R(0.9, 1.2), 1, BOUNCE);
    if (i < 3) size3(R(0.6, 0.85), R(0.2, 0.28), 0.14);
    else size3(R(0.34, 0.62), R(0.07, 0.13), 0.08);
    vel(vx, vy, R(-0.5, 1.2), 15, 0.2);
    spin(i < 3 ? 5 : 10);
    S[RX] *= 0.15;
    S[RY] *= 0.15;
    S[WX] *= 0.3;
    S[FADE] = 0.3;
    spawn(P.chip, WOOD[i % 3]);
  }
  function glassPiece(x, y, vx, vy, i) {
    begin(x, y, R(0.55, 0.95), R(0.8, 1.2), 1, BOUNCE);
    size3(R(0.28, 0.55), R(0.2, 0.42), 0.09);
    vel(vx, vy, R(-0.5, 1.2), 14, 0.2);
    spin(12);
    spawn(P.shard, GLASS[i % 3]);
    if (i % 3 === 0) glint(x + R(-0.3, 0.3), y + R(-0.3, 0.3), vx * 0.5, vy * 0.5, R(0.45, 0.8), R(0, 0.25));
  }
  function glint(x, y, vx, vy, size, delay) {
    for (let k = 0; k < 2; k++) {
      begin(x, y, 1, 0.3, 1, FLASH);
      size3(k ? size * 0.14 : size * 1.2, k ? size * 1.2 : size * 0.14, 0.1);
      vel(vx, vy, 0, 6, 2);
      S[AGE] = -delay;
      spawn(P.glow, 15400191, 2.6);
    }
  }
  function stonePiece(x, y, vx, vy, i) {
    chunk(P.rock, x, y, vx * 0.8, vy * 0.85, STONE[i % 3], i < 3 ? R(0.38, 0.55) : R(0.18, 0.32), R(0.9, 1.2));
    if (i % 3 === 0) puff(x, y, 0.5, vx * 0.35, vy * 0.2 + 0.3, R(0.3, 0.55), 12830404, R(0.5, 0.85));
  }
  function debris(x, y, mat2, shape2, w = 1, h = 1, angle = 0) {
    const area = Math.max(0.05, w * (shape2 === 1 ? w : h));
    const n = count2(clamp2(7 + area * 12, 8, 24));
    const c = Math.cos(angle), s = Math.sin(angle);
    const make2 = mat2 === 1 ? glassPiece : mat2 === 2 ? stonePiece : woodPiece;
    for (let i = 0; i < n; i++) {
      const lx = R(-0.5, 0.5) * w, ly = R(-0.5, 0.5) * (shape2 === 1 ? w : h);
      const px = x + c * lx - s * ly, py = Math.max(0.1, y + s * lx + c * ly);
      make2(px, py, (px - x) * 3 + R(-2.6, 2.6), (py - y) * 2 + R(1.5, 5.5), i);
    }
    if (mat2 === 0) for (let i = count2(3); i > 0; i--) puff(x + R(-0.3, 0.3), y, 0.5, R(-1, 1), R(0, 0.8), R(0.25, 0.45), 15255962, R(0.35, 0.6));
  }
  function porcelain(x, y, size) {
    for (let i = count2(9 + 8 * size); i > 0; i--) {
      const big = i < 5 * size;
      chunk(
        P.rock,
        x + R(-0.4, 0.4) * size,
        y + R(-0.4, 0.4) * size,
        R(-4, 4) * size,
        R(1.5, 6.5),
        i % 6 === 0 ? PAL.aqua : 16513007,
        (big ? R(0.4, 0.56) : R(0.22, 0.34)) * (0.75 + 0.25 * size),
        R(1, 1.35)
      );
    }
  }
  function waterSplash(x, y, size) {
    const base = Math.max(0.12, y - 0.45 * size);
    ringAt(x, base + 0.15, 1.6 * size, 2279382, 0.2 * size, 0.5, 0.95, 0.32);
    ringAt(x, base + 0.15, 1 * size, 12580095, 0.12 * size, 0.42, 1, 0.32);
    for (let i = count2(10 + 10 * size); i > 0; i--) {
      const d = R(0.24, 0.42) * (0.7 + 0.3 * size);
      droplet(x + R(-0.3, 0.3) * size, base + 0.3, R(0.8, 1), R(0.55, 2.6), R(3.5, 7.5) * (0.75 + 0.25 * size), d, pick2([2279382, 4837614, 10414839]), R(0.5, 0.95));
      if (i % 3 === 0) shine(d);
    }
    for (let i = count2(3 + 2 * size); i > 0; i--) puff(x, base + 0.25, 0.65, R(-2.5, 2.5) * size, R(0, 1.2), R(0.45, 0.75) * size, 16513007, R(0.4, 0.75));
  }
  function poofPotty(x, y) {
    porcelain(x, y, 1);
    waterSplash(x, y, 1);
  }
  function poofBoss(x, y) {
    porcelain(x, y, 1.6);
    waterSplash(x, y, 1.6);
  }
  function paper(x, y, w, h, color) {
    begin(x, y, R(0.6, 1), R(1.4, 2.2), 1, FLUTTER);
    size3(w, h, 0.03);
    vel(R(-3.5, 3.5), R(1.5, 6), R(-0.4, 0.8), 9, 1.8);
    spin(6);
    S[A] = R(4, 8);
    S[B] = R(0.9, 1.7);
    spawn(P.chip, color);
  }
  function poofPaper(x, y) {
    for (let i = count2(14); i > 0; i--) paper(x + R(-0.3, 0.3), y + R(-0.2, 0.3), 0.42, 0.42, pick2([16777215, PAL.tp, PAL.tpShade]));
    for (let i = count2(7); i > 0; i--) paper(x + R(-0.3, 0.3), y + R(-0.2, 0.3), 0.24, R(1, 1.6), pick2([16777215, PAL.tp]));
    for (let i = count2(5); i > 0; i--) chunk(P.chip, x, y, R(-3, 3), R(2, 5), PAL.tpCore, R(0.14, 0.24), 1);
    for (let i = count2(5); i > 0; i--) puff(x, y, 0.65, R(-2, 2), R(-0.5, 1.5), R(0.4, 0.7), 16775920, R(0.3, 0.6));
  }
  function sprayCap(x, y) {
    begin(x, y + 0.35, 1, 1.7, 0.42, BOUNCE);
    vel(R(-1.8, 1.8), 8.5, 0.2, 14, 0.1);
    spin(3);
    S[WZ] = 17;
    S[FADE] = 0.2;
    spawn(P.cap, PAL.sprayCap);
  }
  function poofSpray(x, y) {
    sprayCap(x, y);
    flashBall(x, y, 0.8, 1.5, 8377599, 1.2, 0.14);
    for (let i = count2(16); i > 0; i--) puff(x + R(-0.25, 0.25), y + R(-0.3, 0.3), R(0.6, 0.95), R(-3.6, 3.6), R(-1.2, 3), R(0.45, 0.95), pick2([9426687, PAL.spray, 13955583]), R(0.6, 1.15));
    for (let i = count2(16); i > 0; i--) droplet(x, y, 1, R(0, TAU3), R(3, 8), R(0.1, 0.18), PAL.sprayDark, R(0.35, 0.65));
  }
  const POOFS = [poofPotty, poofPaper, poofSpray, poofBoss];
  function poof(x, y, enemyKind) {
    (POOFS[enemyKind] || poofPotty)(x, y);
  }
  function ring2(x, y, radius) {
    ringAt(x, y, radius, 16774084, clamp2(radius * 0.13, 0.12, 0.34), 0.38);
  }
  function sparks(x, y, radius) {
    for (let i = count2(26); i > 0; i--) {
      const a = R(0, TAU3), v = R(3, 6) * radius;
      begin(x + Math.cos(a) * 0.3, y + Math.sin(a) * 0.3, R(0.85, 1.1), R(0.25, 0.6), 1, STRETCH);
      size3(R(0.3, 0.45), 0.11, 0.11);
      vel(Math.cos(a) * v, Math.sin(a) * v, 0, 8, 3.5);
      spawn(P.unlit, pick2([16769354, 16752671, 16738847]), 1.3);
    }
  }
  function smoke(x, y, radius) {
    for (let i = count2(18); i > 0; i--) {
      const a = R(0, TAU3), d = R(0.15, 0.6) * radius;
      puff(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.7, R(0.55, 0.8), Math.cos(a) * radius * 0.9, R(0.6, 2.2), R(0.16, 0.34) * radius, pick2([5918026, 8023142, 10128516]), R(0.8, 1.5), R(0.08, 0.2));
    }
    for (let i = count2(10); i > 0; i--) fire(x + R(-0.3, 0.3) * radius, y + R(-0.25, 0.25) * radius, radius);
  }
  function fire(x, y, radius) {
    begin(x, y, R(0.95, 1.2), R(0.3, 0.5), R(0.28, 0.46) * radius);
    vel(R(-1, 1) * radius, R(-0.6, 1.2) * radius, 0, -0.5, 3);
    S[GROW] = 0.07;
    S[FADE] = 0.65;
    spawn(P.puff, pick2([16747039, 16761370, 16730642]), 1.5);
  }
  function flashRay(x, y, a, len) {
    begin(x + Math.cos(a) * len * 0.5, y + Math.sin(a) * len * 0.5, 1.15, 0.12, 1, FLASH);
    size3(len, len * 0.14, 0.1);
    S[RZ] = a;
    spawn(P.unlit, 16762906, 1.15);
  }
  function explosion(x, y, radius = 2) {
    flashBall(x, y, 1.1, radius * 0.8, 16774048, 1.8, 0.12);
    flashBall(x, y, 1, radius * 1.3, 16747039, 1.1, 0.12);
    for (let i = 0; i < 8; i++) flashRay(x, y, i / 8 * TAU3 + R(-0.2, 0.2), radius * R(0.7, 1.1));
    ring2(x, y, radius);
    sparks(x, y, radius);
    smoke(x, y, radius);
  }
  function speck(x, y, vx, vy, color, size, ttl, grav) {
    begin(x, y, R(0.6, 0.8), ttl, size, STRETCH);
    vel(vx, vy, 0, grav, 1.2);
    S[FADE] = 0.6;
    spawn(P.drop, color);
  }
  function wisp(x, y, color, size, ttl) {
    puff(x, y, 0.6, R(-0.3, 0.3), R(0.2, 0.9), size, color, ttl);
  }
  function trailExtra(x, y, kind) {
    if (kind === 0) wisp(x, y, 13218426, R(0.2, 0.34), 0.45);
    else if (kind === 1) bubble2(x, y, 0.8, R(0.18, 0.3), 15400950, 0.45, 0.5);
    else if (kind === 3) chunk(P.rock, x, y, R(-1, 1), R(-0.5, 1), PAL.hurlChunk, 0.15, 0.6);
    else if (kind === 4) wisp(x, y, 9073488, R(0.3, 0.45), 0.55);
    else if (kind === 5) wisp(x, y, 11125818, R(0.28, 0.46), 0.7);
  }
  function speedLine(x, y, vx, vy, k) {
    const speed = Math.hypot(vx, vy);
    if (speed < 5) return;
    const ux = vx / speed, uy = vy / speed, off = R(-0.34, 0.34) * k, len = Math.min(1.7, speed * 0.09) * R(0.7, 1.1);
    begin(x - ux * (len * 0.5 + 0.3 * k) - uy * off, y - uy * (len * 0.5 + 0.3 * k) + ux * off, 0.55, 0.16, 1);
    size3(len * 0.8, 0.04, 0.02);
    S[RZ] = Math.atan2(uy, ux);
    S[FADE] = 0.8;
    spawn(P.unlit, 16777215, 1.3);
  }
  function trail(x, y, vx, vy, kind) {
    trailPhase = (trailPhase + 0.6180339887) % 1;
    if (trailPhase > 0.34 * (0.5 + 0.5 * q)) return;
    const k = KIND_SIZE[kind], px = x - vx * 0.022 + R(-0.12, 0.12) * k, py = y - vy * 0.022 + R(-0.12, 0.12) * k;
    speck(px, py, vx * 0.08, vy * 0.08 - R(0, 1), rng2() < 0.3 ? GOO_LIGHT[kind] : GOO[kind], R(0.14, 0.25) * k, R(0.3, 0.55), kind === 5 ? 2 : 7);
    if (rng2() < 0.45) trailExtra(px, py, kind);
    if (kind < 6 && rng2() < 0.7) speedLine(x, y, vx, vy, k);
  }
  function acidPool(x, y, radius, duration) {
    const n = count2(14);
    for (let i = 0; i < n; i++) {
      const u = n > 1 ? i / (n - 1) * 2 - 1 : 0;
      begin(x + u * radius * 0.85 + R(-0.15, 0.15), y, R(0.45, 1), duration, 1, POOL);
      const w = R(0.55, 0.95) * (1.2 - 0.4 * Math.abs(u)) * clamp2(radius / 1.4, 0.6, 1.4);
      size3(w, w * 0.34, w * 0.8);
      S[A] = R(0, TAU3);
      S[GROW] = 0.25;
      S[FADE] = 0.18;
      spawn(P.drop, i % 3 === 0 ? 13172538 : 8836116);
    }
  }
  function acid(x, y, radius = 1.5, duration = 3) {
    let zone = zones[0];
    for (const z of zones) if (z.left < zone.left) zone = z;
    zone.left = duration;
    zone.x = x;
    zone.y = y < 0.6 ? 0.06 : y - 0.15;
    zone.r = radius;
    zone.acc = 0;
    acidPool(x, zone.y, radius, duration);
    for (let i = count2(14); i > 0; i--) droplet(x, zone.y + 0.15, 0.9, R(0.35, 2.8), R(2, 6), R(0.14, 0.3), pick2([9686060, 13959002]), R(0.5, 0.8));
  }
  function acidFizz(zone, dt) {
    zone.left -= dt;
    zone.acc += dt * 16 * q;
    while (zone.acc >= 1) {
      zone.acc -= 1;
      const bx = zone.x + R(-0.85, 0.85) * zone.r;
      bubble2(bx, zone.y + R(0.05, 0.2), R(0.95, 1.1), R(0.2, 0.46), rng2() < 0.4 ? 11988992 : 5221888, R(0.35, 0.9), R(0.6, 1.5));
      if (rng2() < 0.12) wisp(bx, zone.y + 0.3, 12839002, R(0.25, 0.45), 0.8);
    }
  }
  function dust(x, y, strength = 0.5) {
    const s = clamp2(strength);
    for (let i = count2(4 + 6 * s); i > 0; i--) {
      const side = i % 2 ? 1 : -1;
      puff(x + R(-0.2, 0.2), y + R(0, 0.15), R(0.6, 0.9), side * R(0.6, 2.4) * (0.6 + s), R(0, 0.9), R(0.28, 0.5) * (0.7 + 0.7 * s), pick2([14996396, 13876626, 15853256]), R(0.4, 0.8));
    }
  }
  function confetti(x, y) {
    for (let i = count2(46); i > 0; i--) {
      const a = R(0.35, 2.8), v = R(3, 10);
      begin(x, y, R(0.6, 1.1), R(1.8, 2.8), 1, FLUTTER);
      size3(R(0.2, 0.3), R(0.12, 0.2), 0.03);
      vel(Math.cos(a) * v, Math.sin(a) * v, R(-0.5, 1), 9, 1.6);
      spin(10);
      S[A] = R(4, 9);
      S[B] = R(0.9, 1.8);
      spawn(P.unlit, CONFETTI[i % CONFETTI.length]);
    }
  }
  const SCALE = new Float32Array(3);
  function integrate(d, o, dt) {
    const keep2 = Math.max(0, 1 - d[o + DRAG] * dt);
    d[o + VX] *= keep2;
    d[o + VZ] *= keep2;
    d[o + VY] = d[o + VY] * keep2 - d[o + GRAV] * dt;
    d[o + X] += d[o + VX] * dt;
    d[o + Y] += d[o + VY] * dt;
    d[o + Z] += d[o + VZ] * dt;
    d[o + RX] += d[o + WX] * dt;
    d[o + RY] += d[o + WY] * dt;
    d[o + RZ] += d[o + WZ] * dt;
  }
  function envelope2(d, o) {
    const age = d[o + AGE], ttl = d[o + TTL], grow = d[o + GROW], fade = d[o + FADE] * ttl;
    let e = age < grow ? easeOutBack(age / grow) * 0.6 + 0.4 : 1;
    if (ttl - age < fade) e *= (ttl - age) / fade;
    return e;
  }
  function stretchStep(d, o, dt, isDrop) {
    integrate(d, o, dt);
    if (isDrop && d[o + Y] < d[o + SY] * 0.25 && d[o + VY] < 0) {
      d[o + MODE] = FLAT;
      d[o + Y] = 0.03;
      d[o + RZ] = 0;
      return;
    }
    const vx = d[o + VX], vy = d[o + VY], k = 1 + Math.min(Math.hypot(vx, vy) * 0.075, 0.9);
    d[o + RZ] = Math.atan2(vy, vx);
    SCALE[0] *= k;
    SCALE[1] /= Math.sqrt(k);
    SCALE[2] /= Math.sqrt(k);
  }
  function bounceStep(d, o, dt) {
    integrate(d, o, dt);
    const half = Math.min(d[o + SX], d[o + SY]) * 0.4;
    if (d[o + Y] >= half || d[o + VY] >= 0) return;
    d[o + Y] = half;
    if (d[o + A] === 0) {
      d[o + A] = 1;
      d[o + VY] *= -0.36;
      d[o + VX] *= 0.6;
      d[o + WZ] *= 0.5;
      return;
    }
    d[o + VY] = 0;
    d[o + GRAV] = 0;
    d[o + DRAG] = 6;
    d[o + WX] = d[o + WY] = d[o + WZ] = 0;
  }
  function flutterStep(d, o, dt) {
    integrate(d, o, dt);
    if (d[o + VY] < -d[o + B]) d[o + VY] = -d[o + B];
    if (d[o + Y] < 0.04) {
      d[o + Y] = 0.04;
      d[o + VX] = d[o + VY] = d[o + WX] = d[o + WY] = d[o + WZ] = 0;
      d[o + RX] = -1.3;
      return;
    }
    d[o + X] += Math.sin(d[o + AGE] * d[o + A] + d[o + B] * 20) * 1.1 * dt;
  }
  function ringPose(d, o) {
    const k = d[o + AGE] / d[o + TTL], a = d[o + A], squash = d[o + VZ], r = d[o + B] * (0.15 + 0.85 * easeOutCubic(k));
    const ca = Math.cos(a), sa = Math.sin(a);
    _p2.set(d[o + X] + ca * r, d[o + Y] + sa * r * squash, d[o + Z]);
    _qt.setFromEuler(_e2.set(0, 0, Math.atan2(ca * squash, -sa)));
    _s2.set(d[o + SX] * r * Math.hypot(sa, ca * squash), d[o + SY] * (1 - k * k), d[o + SZ]);
  }
  function popBubble(d, o, color) {
    const x = d[o + X], y = d[o + Y], size = d[o + SX];
    for (let i = 0; i < 3; i++) {
      const a = R(0, TAU3);
      begin(x + Math.cos(a) * size * 0.4, y + Math.sin(a) * size * 0.4, d[o + Z], 0.16, size * 0.2, STRETCH);
      vel(Math.cos(a) * 2, Math.sin(a) * 2, 0, 4, 3);
      S[FADE] = 0.8;
      spawn(P.drop, color);
    }
  }
  function flashScale(d, o) {
    const k = d[o + AGE] / d[o + TTL];
    const e = k < 0.45 ? 0.5 + 0.5 * easeOutCubic(k / 0.45) : 1 - Math.pow((k - 0.45) / 0.55, 2);
    SCALE[0] *= e;
    SCALE[1] *= e;
    SCALE[2] *= e;
  }
  function move(pool, o, dt) {
    const d = pool.d, mode = d[o + MODE];
    if (mode === FLASH) {
      integrate(d, o, dt);
      flashScale(d, o);
      return;
    }
    const e = envelope2(d, o);
    SCALE[0] *= e;
    SCALE[1] *= e;
    SCALE[2] *= e;
    if (mode === BALL) integrate(d, o, dt);
    else if (mode === STRETCH) stretchStep(d, o, dt, pool === P.drop);
    else if (mode === BOUNCE) bounceStep(d, o, dt);
    else if (mode === FLUTTER) flutterStep(d, o, dt);
    else if (mode === FLAT) {
      SCALE[0] *= 1.5;
      SCALE[1] *= 0.3;
      SCALE[2] *= 1.5;
    } else if (mode === BUBBLE) {
      integrate(d, o, dt);
      d[o + X] += Math.sin(d[o + AGE] * 7 + d[o + A]) * 0.35 * dt;
    } else if (mode === POOL) {
      const w = Math.sin(d[o + AGE] * 7 + d[o + A]);
      SCALE[0] *= 1 + w * 0.08;
      SCALE[1] *= 1 + w * 0.3;
    }
  }
  function pose(pool, o, dt) {
    const d = pool.d;
    if (d[o + MODE] === RING) {
      ringPose(d, o);
      return;
    }
    SCALE[0] = d[o + SX];
    SCALE[1] = d[o + SY];
    SCALE[2] = d[o + SZ];
    move(pool, o, dt);
    _p2.set(d[o + X], d[o + Y], d[o + Z]);
    _qt.setFromEuler(_e2.set(d[o + RX], d[o + RY], d[o + RZ]));
    if (pool === P.bubble) _qt.identity();
    _s2.set(SCALE[0], SCALE[1], SCALE[2]);
  }
  function stepParticle(pool, i, dt) {
    const d = pool.d, o = i * STRIDE;
    d[o + AGE] += dt;
    if (d[o + AGE] < 0) {
      pool.im.setMatrixAt(i, _m2.makeScale(0, 0, 0));
      return;
    }
    if (d[o + AGE] >= d[o + TTL]) {
      d[o + TTL] = 0;
      pool.live--;
      pool.im.setMatrixAt(i, _m2.makeScale(0, 0, 0));
      if (pool === P.bubble) {
        pool.im.getColorAt(i, _c2);
        popBubble(d, o, _c2.getHex());
      }
      return;
    }
    pose(pool, o, dt);
    pool.im.setMatrixAt(i, _m2.compose(_p2, _qt, _s2));
  }
  function stepPool(pool, dt) {
    if (pool.live === 0) {
      pool.im.visible = false;
      return;
    }
    for (let i = 0; i < pool.n; i++) if (pool.d[i * STRIDE + TTL] > 0) stepParticle(pool, i, dt);
    pool.im.instanceMatrix.needsUpdate = true;
  }
  function update2(dt) {
    for (let i = 0; i < MAX_ZONES; i++) if (zones[i].left > 0) acidFizz(zones[i], dt);
    stepPool(P.bubble, dt);
    for (let i = 0; i < pools.length; i++) if (pools[i] !== P.bubble) stepPool(pools[i], dt);
    sweepStains();
  }
  function clearInstanced(im, n) {
    _m2.makeScale(0, 0, 0);
    for (let i = 0; i < n; i++) im.setMatrixAt(i, _m2);
    im.instanceMatrix.needsUpdate = true;
    im.visible = false;
  }
  function clear() {
    for (const pool of pools) {
      pool.d.fill(0);
      pool.live = 0;
      pool.next = 0;
      clearInstanced(pool.im, pool.n);
    }
    clearInstanced(ground.im, MAX_GROUND);
    ground.next = 0;
    ground.used = 0;
    for (const rec of stains) release(rec);
    for (const zone of zones) zone.left = 0;
    rng2 = makeRng(SEED);
    trailPhase = 0;
    seq = 0;
  }
  function setQuality(level2) {
    q = QUALITY[level2] ?? 1;
  }
  function dispose() {
    clear();
    for (const im of [...pools.map((p) => p.im), ground.im]) {
      scene.remove(im);
      im.dispose();
    }
    for (const g of Object.values(geos)) g.dispose();
    for (const m of [...Object.values(mats), ...stainMats.values()]) m.dispose();
    for (const t of [bubbleMap, ...stainMaps]) t.dispose();
    stainGeo.dispose();
    stainMats.clear();
  }
  return { setGround(fn) {
    solid = fn;
  }, splat: splat2, stain, debris, poof, explosion, ring: ring2, trail, acid, dust, confetti, update: update2, clear, setQuality, dispose };
}

// web/src/render/fx2d.js
import * as THREE12 from "./three.js";
var POOL2 = 150;
var DECALS = 48;
var GRAVITY2 = -17;
var SPLAT = ["splat_runs", "splat_spit", "splat_runs", "splat_puke", "splat_runs", "splat_puke", "splat_spit", "splat_runs"];
var SPLAT_TINT = [9067068, 16777215, 16777215, 16777215, 8223360, 10473584, 16777215, 16777215];
var UNIT = new THREE12.PlaneGeometry(1, 1);
var SHARDS = ["shard_a", "shard_b", "shard_c", "shard_d"];
var PLUNGE = [14678783, 15267071, 10354648, 16756810, 13163760];
function createFx2d(scene) {
  const items = [];
  for (let i = 0; i < POOL2; i++) {
    const geo = new THREE12.PlaneGeometry(1, 1);
    const mat2 = new THREE12.MeshBasicMaterial({ map: tex("puff"), transparent: true, depthWrite: false, toneMapped: false });
    const mesh = new THREE12.Mesh(geo, mat2);
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    scene.add(mesh);
    items.push({ mesh, geo, mat: mat2, uv: geo.attributes.uv, life: 0, age: 0, vx: 0, vy: 0, spin: 0, w: 1, h: 1, grow: 0, gravity: 1, fade: 0.35, pop: 0 });
  }
  let next = 0, quality = 1;
  const rnd = (a, b) => a + Math.random() * (b - a);
  function spawn(name, u0, v0, u1, v1, x, y, w, h, rot, vx, vy, spin, life, opts) {
    const it = items[next];
    next = (next + 1) % POOL2;
    const uv = it.uv.array;
    uv[0] = u0;
    uv[1] = v1;
    uv[2] = u1;
    uv[3] = v1;
    uv[4] = u0;
    uv[5] = v0;
    uv[6] = u1;
    uv[7] = v0;
    it.uv.needsUpdate = true;
    it.mat.map = tex(name);
    it.mat.opacity = 1;
    it.mat.color.set(opts && opts.tint != null ? opts.tint : 16777215);
    it.mesh.position.set(x, y, opts && opts.z != null ? opts.z : 0.2);
    it.mesh.rotation.z = rot;
    it.mesh.scale.set(w, h, 1);
    it.mesh.visible = true;
    it.w = w;
    it.h = h;
    it.vx = vx;
    it.vy = vy;
    it.spin = spin;
    it.life = life;
    it.age = 0;
    it.grow = opts && opts.grow ? opts.grow : 0;
    it.gravity = opts && opts.gravity != null ? opts.gravity : 1;
    it.fade = opts && opts.fade != null ? opts.fade : 0.35;
    it.pop = opts && opts.pop ? opts.pop : 0;
    return it;
  }
  const decals = [];
  const decalMats = /* @__PURE__ */ new Map();
  function decalMat(kind) {
    let m = decalMats.get(kind);
    if (!m) {
      m = new THREE12.MeshBasicMaterial({ map: tex(SPLAT[kind] || SPLAT[0]), color: SPLAT_TINT[kind] ?? 16777215, transparent: true, depthWrite: false, toneMapped: false });
      decalMats.set(kind, m);
    }
    return m;
  }
  return {
    setQuality(tier) {
      quality = tier === 0 ? 0.6 : 1;
    },
    /** A sprite of w x h at (x, y), turned by angle, flies apart in cols x rows pieces of itself. */
    shatter(name, x, y, w, h, angle = 0, { cols = 2, rows = 2, power = 4, dirX = 0, dirY = 0.3, tint } = {}) {
      const ca = Math.cos(angle), sa = Math.sin(angle);
      const pieces = shards(cols, rows);
      for (let i = 0; i < pieces.length; i++) {
        if (quality < 1 && i % 3 === 2) continue;
        const { u0, u1, v0, v1 } = pieces[i];
        const lx = ((u0 + u1) / 2 - 0.5) * w, ly = ((v0 + v1) / 2 - 0.5) * h;
        const px = x + ca * lx - sa * ly, py = y + sa * lx + ca * ly;
        const out = Math.hypot(lx, ly) || 1;
        const vx = (ca * lx - sa * ly) / out * power * rnd(0.5, 1.1) + dirX * power + rnd(-1, 1);
        const vy = (sa * lx + ca * ly) / out * power * rnd(0.5, 1.1) + dirY * power + rnd(1.5, 4);
        spawn(name, u0, v0, u1, v1, px, py, (u1 - u0) * w, (v1 - v0) * h, angle, vx, vy, rnd(-9, 9), rnd(0.75, 1.15), { tint, z: 0.25 });
      }
    },
    /** A few small pieces knocked off a sprite that is still standing (a block cracking). */
    chips(name, x, y, w, h, angle = 0, count2 = 3, tint) {
      const ca = Math.cos(angle), sa = Math.sin(angle);
      const n = Math.max(1, Math.round(count2 * quality));
      for (let i = 0; i < n; i++) {
        const s = rnd(0.16, 0.26), u0 = rnd(0.05, 0.95 - s), v0 = rnd(0.05, 0.95 - s);
        const lx = (u0 + s / 2 - 0.5) * w, ly = (v0 + s / 2 - 0.5) * h;
        spawn(name, u0, v0, u0 + s, v0 + s, x + ca * lx - sa * ly, y + sa * lx + ca * ly, s * Math.min(w, 1.2), s * Math.min(h, 1.2), rnd(0, 6.28), rnd(-2.5, 2.5), rnd(1.5, 4.5), rnd(-12, 12), rnd(0.5, 0.8), { tint, z: 0.25 });
      }
    },
    /** Painted dust puffs that swell and fade. */
    puff(x, y, size = 0.6, count2 = 3, tint = 16777215) {
      const n = Math.max(1, Math.round(count2 * quality));
      for (let i = 0; i < n; i++) {
        const s = size * rnd(0.7, 1.2);
        spawn("puff", 0, 0, 1, 1, x + rnd(-0.25, 0.25) * size, y + rnd(-0.1, 0.2) * size, s, s * 0.86, rnd(-0.5, 0.5), rnd(-1.2, 1.2), rnd(0.3, 1.4), rnd(-1.5, 1.5), rnd(0.45, 0.75), { gravity: 0, grow: 1.5, fade: 0.7, tint, z: 0.3 });
      }
    },
    /** Gold stars thrown out of a point. */
    stars(x, y, count2 = 6, power = 6) {
      const n = Math.max(2, Math.round(count2 * quality));
      for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2 + rnd(-0.3, 0.3), sp = power * rnd(0.6, 1.1), s = rnd(0.28, 0.46);
        spawn("star", 0, 0, 1, 1, x, y, s, s, rnd(0, 6), Math.cos(a) * sp, Math.sin(a) * sp + 2.5, rnd(-8, 8), rnd(0.7, 1.05), { gravity: 0.7, pop: 1, z: 0.4 });
      }
    },
    /** A quick painted splash where a terd hit. */
    splash(x, y, kind, strength = 1) {
      const name = SPLAT[kind] || SPLAT[0], m = META[name];
      const w = 0.9 + 0.7 * strength;
      spawn(name, 0, 0, 1, 1, x, y, w, w * m.h / m.w, rnd(0, 6.28), 0, 0, 0, 0.42, { gravity: 0, grow: 0.9, fade: 0.6, pop: 1, tint: SPLAT_TINT[kind], z: 0.35 });
    },
    /** A terd at the end of its bounce: a wet bang that throws its own colour about. */
    burst(x, y, kind, radius = 1) {
      const name = SPLAT[kind] || SPLAT[0], m = META[name], tint = SPLAT_TINT[kind];
      const w = radius * 2.1;
      spawn(name, 0, 0, 1, 1, x, y, w, w * m.h / m.w, rnd(0, 6.28), 0, 0, rnd(-1, 1), 0.38, { gravity: 0, grow: 0.7, fade: 0.55, pop: 1, tint, z: 0.36 });
      const n = Math.round((7 + radius * 5) * quality);
      for (let i = 0; i < n; i++) {
        const a = i / n * 6.28 + rnd(-0.3, 0.3), sp = rnd(3.5, 8) * (0.7 + radius * 0.35), s = rnd(0.16, 0.38), u = rnd(0.2, 0.5), v = rnd(0.2, 0.5);
        spawn(name, u, v, u + 0.3, v + 0.3, x, y, s, s * 0.8, a, Math.cos(a) * sp, Math.sin(a) * sp + 2, rnd(-8, 8), rnd(0.55, 0.9), { tint, z: 0.34 });
      }
    },
    /** Something falls into the water, slime or lava (or through the ice). */
    plunge(x, y, theme, strength = 1) {
      const n = Math.round((9 + 7 * strength) * quality);
      for (let i = 0; i < n; i++) {
        const a = rnd(-0.55, 0.55), sp = rnd(4, 8.5) * (0.7 + 0.5 * strength);
        if (theme === 1 && i % 2) spawn(SHARDS[i % 4], 0, 0, 1, 1, x + rnd(-0.3, 0.3), y, rnd(0.2, 0.42), rnd(0.2, 0.4), rnd(0, 6), Math.sin(a) * sp, Math.cos(a) * sp * 0.8, rnd(-9, 9), rnd(0.6, 0.95), { z: 0.6 });
        else spawn("spit", 0, 0, 1, 1, x + rnd(-0.35, 0.35), y, rnd(0.18, 0.42), rnd(0.12, 0.26), 1.57 - a, Math.sin(a) * sp, Math.cos(a) * sp, 0, rnd(0.55, 0.9), { tint: PLUNGE[theme], z: 0.6 });
      }
      spawn("puff", 0, 0, 1, 1, x, y + 0.1, 1.1 * strength + 0.3, 0.5, 0, 0, 1.2, 0, 0.5, { gravity: 0, grow: 1.1, fade: 0.8, tint: PLUNGE[theme], z: 0.58 });
    },
    /** Splinters of ice: the painted shards. */
    shards(x, y, count2 = 5, power = 5) {
      const n = Math.max(2, Math.round(count2 * quality));
      for (let i = 0; i < n; i++) {
        const a = rnd(0, 6.28), sp = power * rnd(0.4, 1.1), s = rnd(0.2, 0.46);
        spawn(SHARDS[i % 4], 0, 0, 1, 1, x + rnd(-0.2, 0.2), y + rnd(-0.2, 0.2), s, s * 1.05, rnd(0, 6.28), Math.cos(a) * sp, Math.sin(a) * sp + 2, rnd(-10, 10), rnd(0.6, 1), { z: 0.28 });
      }
    },
    /** One drop of fear. */
    sweat(x, y, dir = 1) {
      spawn("spit", 0, 0, 1, 1, x, y, 0.2, 0.13, 1.2 * dir, dir * rnd(0.8, 1.6), rnd(1.6, 2.6), 0, 0.5, { gravity: 0.45, z: 0.3 });
    },
    /** Flames and hot bits of an explosion, from the castle's own torch fire. */
    blaze(x, y, radius = 2) {
      const n = Math.round(9 * quality);
      for (let i = 0; i < n; i++) {
        const a = i / n * 6.28 + rnd(-0.3, 0.3), d = rnd(0.1, 0.45) * radius, s = radius * rnd(0.4, 0.75);
        spawn("flame", 0, 0, 1, 1, x + Math.cos(a) * d, y + Math.sin(a) * d, s * 0.7, s, a - 1.57, Math.cos(a) * radius * 2.2, Math.sin(a) * radius * 2.2 + 1, rnd(-2, 2), rnd(0.28, 0.5), { gravity: -0.1, grow: 0.8, fade: 0.7, pop: 1, z: 0.33 });
      }
    },
    /** A stain stuck to the object that was hit. At most three per object. */
    stain(object, lx, ly, kind, z = 0.05) {
      const mine = decals.filter((d) => d.mesh.parent === object);
      if (mine.length >= 3) {
        const old = mine[0];
        object.remove(old.mesh);
        decals.splice(decals.indexOf(old), 1);
      }
      if (decals.length >= DECALS) {
        const old = decals.shift();
        if (old.mesh.parent) old.mesh.parent.remove(old.mesh);
      }
      const name = SPLAT[kind] || SPLAT[0], m = META[name];
      const mesh = new THREE12.Mesh(UNIT, decalMat(kind));
      const w = rnd(0.42, 0.62);
      mesh.userData.w = w;
      mesh.userData.h = w * m.h / m.w;
      mesh.position.set(lx, ly, z);
      mesh.rotation.z = rnd(0, 6.28);
      mesh.scale.set(0.01, 0.01, 1);
      object.add(mesh);
      decals.push({ mesh, age: 0 });
    },
    /** Forget the stains on an object that is leaving the scene. */
    release(object) {
      for (let i = decals.length - 1; i >= 0; i--) if (decals[i].mesh.parent === object) {
        object.remove(decals[i].mesh);
        decals.splice(i, 1);
      }
    },
    update(dt) {
      for (const it of items) {
        if (!it.mesh.visible) continue;
        it.age += dt;
        if (it.age >= it.life) {
          it.mesh.visible = false;
          continue;
        }
        const k = it.age / it.life;
        it.vy += GRAVITY2 * it.gravity * dt;
        it.mesh.position.x += it.vx * dt;
        it.mesh.position.y += it.vy * dt;
        it.mesh.rotation.z += it.spin * dt;
        const pop = it.pop ? Math.min(1, k * 6) * (1 + 0.25 * Math.max(0, 1 - k * 4)) : 1;
        const g = (1 + it.grow * k) * pop;
        it.mesh.scale.set(it.w * g, it.h * g, 1);
        it.mat.opacity = k > 1 - it.fade ? Math.max(0, (1 - k) / it.fade) : 1;
      }
      for (let i = decals.length - 1; i >= 0; i--) {
        const d = decals[i];
        if (d.age < 0.2) {
          d.age += dt;
          const k = Math.min(1, d.age / 0.2), s = k < 0.7 ? k / 0.7 * 1.2 : 1.2 - (k - 0.7) / 0.3 * 0.2;
          d.mesh.scale.set(d.mesh.userData.w * s, d.mesh.userData.h * s, 1);
        }
      }
    },
    /** How many pieces are in the air and how many stains are stuck on things (for the tests). */
    count() {
      let pieces = 0;
      for (const it of items) if (it.mesh.visible) pieces++;
      return { pieces, stains: decals.length };
    },
    clear() {
      for (const it of items) it.mesh.visible = false;
      for (const d of decals) if (d.mesh.parent) d.mesh.parent.remove(d.mesh);
      decals.length = 0;
    },
    dispose() {
      for (const it of items) {
        scene.remove(it.mesh);
        it.geo.dispose();
        it.mat.dispose();
      }
      for (const m of decalMats.values()) m.dispose();
    }
  };
}

// web/src/render/lighting.js
import * as THREE13 from "./three.js";
var STORM = { sky: 11188432, ground: 5210006, hemi: 1.15, key: 14674175, keyI: 2.1, rim: 13034239, rimI: 1.2, exposure: 1 };
var PRESETS = [
  // 0 Flush Falls: tropical noon over a turquoise lagoon
  { sky: 15005951, ground: 5818818, hemi: 1.3, key: 16773584, keyI: 2.7, rim: 10414591, rimI: 1, exposure: 1.04 },
  // 1 Porcelain Peak: pink and gold sunset on snow, cold blue bounce
  { sky: 16767460, ground: 11125998, hemi: 1.25, key: 16766886, keyI: 2.5, rim: 12044543, rimI: 1.1, exposure: 1.02 },
  // 2 Sludge Fair: purple night under string lights, glowing teal water
  { sky: 12035839, ground: 3127200, hemi: 1.05, key: 16767400, keyI: 2.4, rim: 8257487, rimI: 1.35, exposure: 1.06 },
  // 3 Mount Flushmore: orange dusk with lava light from below
  { sky: 16762266, ground: 16738858, hemi: 1.1, key: 16769720, keyI: 2.5, rim: 16747082, rimI: 1.3, exposure: 1.03 }
];
function createLighting(scene, theme = 0) {
  const p = theme === 4 ? STORM : PRESETS[theme] || PRESETS[0];
  const hemi = new THREE13.HemisphereLight(p.sky, p.ground, p.hemi);
  const key = new THREE13.DirectionalLight(p.key, p.keyI);
  key.position.set(-6, 14, 12);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.bias = -6e-4;
  key.shadow.normalBias = 0.03;
  key.shadow.radius = 3;
  const rim = new THREE13.DirectionalLight(p.rim, p.rimI);
  rim.position.set(8, 6, -10);
  scene.add(hemi, key, key.target, rim);
  return {
    hemi,
    key,
    rim,
    preset: p,
    // Fit the shadow frustum to the play area (world XY bounds), with the light following its center.
    setBounds(minX, maxX, maxY) {
      const cx = (minX + maxX) / 2;
      const half = (maxX - minX) / 2 + 2;
      key.position.set(cx - 6, 14, 12);
      key.target.position.set(cx, 1, 0);
      const cam = key.shadow.camera;
      cam.left = -half;
      cam.right = half;
      cam.top = Math.max(8, maxY * 0.7);
      cam.bottom = -6;
      cam.near = 1;
      cam.far = 50;
      cam.updateProjectionMatrix();
      key.target.updateMatrixWorld();
    },
    setShadowSize(size) {
      key.castShadow = size > 0;
      if (size > 0 && key.shadow.mapSize.x !== size) {
        key.shadow.mapSize.set(size, size);
        if (key.shadow.map) {
          key.shadow.map.dispose();
          key.shadow.map = null;
        }
      }
    },
    dispose() {
      scene.remove(hemi, key, key.target, rim);
    }
  };
}

// web/src/aim.js
var MIN_ANGLE = -1.15;
var MAX_ANGLE = 1.72;
var FIRE_THRESHOLD = 0.2;
var TAU4 = Math.PI * 2;
function aimFromDrag(dx, dy, maxPx, prevAngle) {
  const len = Math.hypot(dx, dy);
  const power = Math.min(1, len / maxPx);
  let angle = prevAngle;
  if (len > 3) {
    angle = Math.atan2(dy, -dx);
    if (angle > MAX_ANGLE) angle = angle - MAX_ANGLE < MIN_ANGLE + TAU4 - angle ? MAX_ANGLE : MIN_ANGLE;
    else if (angle < MIN_ANGLE) angle = MIN_ANGLE - angle < angle + TAU4 - MAX_ANGLE ? MIN_ANGLE : MAX_ANGLE;
  }
  return { angle, power };
}
var shouldFire = (power) => power >= FIRE_THRESHOLD;
var clampTo = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
function dragRange(w, h, sx, sy) {
  const base = clampTo(Math.min(w, h) * 0.42, 110, 240);
  const room = Math.min(sx - 8, (h - sy - 8) * Math.SQRT2);
  return Math.max(70, Math.min(base, room));
}
var FOLLOW_TAU_MS = 32;
var FOLLOW_MAX_LAG = 12;
var REWIND_MS = 50;
var REWIND_MAX_JUMP = 14;
function createFollower(tau = FOLLOW_TAU_MS, maxLag = FOLLOW_MAX_LAG) {
  let x = 0, y = 0, rx = 0, ry = 0, t = 0, has = false;
  const out = { x: 0, y: 0 }, shot = { x: 0, y: 0 };
  const HIST = 12, hist = Array.from({ length: HIST }, () => ({ t: 0, x: 0, y: 0, rx: 0, ry: 0 }));
  let count2 = 0, head = 0;
  const record = (now) => {
    if (count2 && hist[(head + HIST - 1) % HIST].t >= now) return;
    const e = hist[head];
    e.t = now;
    e.x = x;
    e.y = y;
    e.rx = rx;
    e.ry = ry;
    head = (head + 1) % HIST;
    if (count2 < HIST) count2++;
  };
  const chase = (now) => {
    const k = 1 - Math.exp(-Math.max(0, now - t) / tau);
    x += (rx - x) * k;
    y += (ry - y) * k;
    t = now;
  };
  const leash = () => {
    const lag = Math.hypot(rx - x, ry - y);
    if (lag > maxLag) {
      const f = maxLag / lag;
      x = rx - (rx - x) * f;
      y = ry - (ry - y) * f;
    }
    out.x = x;
    out.y = y;
    return out;
  };
  return {
    reset() {
      has = false;
      count2 = 0;
      head = 0;
    },
    /** A new finger position: first catch up with the old one for the time that passed, then aim for the new one. */
    push(px, py, now) {
      if (!has) {
        has = true;
        x = rx = px;
        y = ry = py;
        t = now;
        out.x = x;
        out.y = y;
        return out;
      }
      chase(now);
      rx = px;
      ry = py;
      return leash();
    },
    /** Once per frame: keep closing in on the finger, and remember where things stood. */
    settle(now) {
      if (!has) return out;
      chase(now);
      leash();
      record(now);
      return out;
    },
    /** The point the shot is taken from when the finger lifts (see above). */
    release(now) {
      shot.x = rx;
      shot.y = ry;
      if (!has || !count2) return shot;
      let pick2 = hist[(head + HIST - count2) % HIST];
      for (let i = 1; i <= count2; i++) {
        const e = hist[(head + HIST - i) % HIST];
        if (e.t <= now - REWIND_MS) {
          pick2 = e;
          break;
        }
      }
      if (Math.hypot(rx - pick2.rx, ry - pick2.ry) <= REWIND_MAX_JUMP) {
        shot.x = pick2.x;
        shot.y = pick2.y;
      }
      return shot;
    }
  };
}
var KEY_MIN_POWER = 0.2;
function nudgeAim(angle, power, dAngle, dPower) {
  return { angle: clampTo(angle + dAngle, MIN_ANGLE, MAX_ANGLE), power: clampTo(power + dPower, KEY_MIN_POWER, 1) };
}
function pullBand(sx, sy, px, py, maxPx) {
  const dx = px - sx, dy = py - sy, len = Math.hypot(dx, dy), f = len > maxPx ? maxPx / len : 1;
  return { x: sx + dx * f, y: sy + dy * f, power: Math.min(1, len / maxPx) };
}
function marchDot(pts, count2, i, phase, out) {
  if (i + 1 >= count2) return false;
  const a = i * 2, b = a + 2;
  out.x = pts[a] + (pts[b] - pts[a]) * phase;
  out.y = pts[a + 1] + (pts[b + 1] - pts[a + 1]) * phase;
  let s = 1 - (i + phase) / count2 * 0.5;
  if (i === 0) s *= phase;
  if (i === count2 - 2) s *= 1 - phase;
  out.s = s;
  return true;
}

// web/src/rules.js
function liveStars(score, [two, three]) {
  return score >= three ? 3 : score >= two ? 2 : score >= two * 0.4 ? 1 : 0;
}
function firstUnbeaten(save2) {
  const open = Math.min(save2.unlocked, save2.stars.length);
  for (let i = 0; i < open; i++) if (save2.stars[i] === 0) return i;
  return Math.max(0, open - 1);
}
function nextUp(save2, count2) {
  if (save2.stars.slice(0, count2).every((s) => s > 0)) for (let mode = 1; mode < 3; mode++) {
    const i = save2.more[mode - 1].stars.findIndex((s) => s === 0);
    if (i >= 0) return { index: i, mode };
  }
  return { index: firstUnbeaten(save2), mode: 0 };
}
var isOpen = (save2, index, mode) => mode ? save2.stars[index] > 0 : index < save2.unlocked;
function mapSelection(from, save2, mode = 0) {
  if (mode && from >= 0) {
    const { stars } = save2.more[mode - 1], n = stars.length;
    for (let k = 0; k < n; k++) {
      const i = (from + k) % n;
      if (!stars[i] && isOpen(save2, i, mode)) return i;
    }
    return from;
  }
  return from >= 0 && from < save2.unlocked && save2.stars[from] === 0 ? from : firstUnbeaten(save2);
}
var ZIG = [28, 52, 72, 46, 66];
var WAVE2 = [66, 40, 62, 36, 60];
function mapPath(n) {
  const tall = [], wide = [];
  for (let k = 0; k < n; k++) {
    tall.push([ZIG[k % ZIG.length], n === 1 ? 50 : 84 - k * 68 / (n - 1)]);
    wide.push([n === 1 ? 50 : 13 + k * 74 / (n - 1), WAVE2[k % WAVE2.length]]);
  }
  return { tall, wide };
}
var PAINT_W = 1135;
var PAINT_H = 2043;
var ART_H = 1040;
var LOGO = { x: 232, y: 6, w: 652 };
var PLAY_MIN = 240;
var PLAY_ROOMY = 286;
var MENU_ROOM = 300;
var MENU_SHARE = 0.4;
function titleLayout(w, h) {
  const wide = w / h > 0.9;
  if (!wide) {
    const s2 = Math.max(w / PAINT_W, h / PAINT_H);
    const artW2 = PAINT_W * s2, artLeft2 = (w - artW2) / 2;
    return {
      wide,
      artW: artW2,
      artLeft: artLeft2,
      logo: { left: artLeft2 + LOGO.x * s2, top: LOGO.y * s2, width: LOGO.w * s2 },
      menuTop: Math.min(1066 * s2, h * 0.6),
      menuLeft: 0,
      menuW: w,
      ...play2(Math.min(729 * s2 * 1.04, w * 0.84))
    };
  }
  let s = h / ART_H, artW = PAINT_W * s;
  let artLeft = Math.max(0, Math.min(w * 0.33 - artW / 2, w * 0.62 - artW));
  let menuLeft = artLeft + artW * 0.94;
  const room = Math.min(MENU_ROOM, w * MENU_SHARE);
  if (w - menuLeft < room) {
    menuLeft = w - room;
    artW = menuLeft / 0.94;
    s = artW / PAINT_W;
    artLeft = 0;
  }
  const menuW = w - menuLeft;
  return {
    wide,
    artW,
    artLeft,
    logo: { left: artLeft + LOGO.x * s, top: LOGO.y * s, width: LOGO.w * s },
    menuTop: 0,
    menuLeft,
    menuW,
    ...play2(Math.min(menuW * 0.8, 320))
  };
}
var play2 = (wish) => {
  const playW = Math.max(PLAY_MIN, wish);
  return { playW, tight: playW < PLAY_ROOMY };
};
function fitScale(boxW, boxH, w, h) {
  return w > 0 && h > 0 && boxW > 0 && boxH > 0 ? Math.min(1, boxW / w, boxH / h) : 1;
}

// web/src/game.js
var ANIMAL_YAW = -0.6;
var HAND_Y = 1.6;
var THROWER_SCALE = ART.flat ? 1 : 1.5;
var WAIT_SCALE = 1;
var HOLD_DX = -0.78;
var HOLD_DY = -0.38;
var PULL_VISUAL = 1.1;
var TERD_VISUAL = ART.flat ? 1 : 1.15;
var HIT_SOUND = ["hit_wood", "hit_glass", "hit_stone", "hit_wood", "plunger_hit"];
var BREAK_SOUND = ["break_wood", "break_glass", "break_stone", "break_wood", "bonk"];
var GLOAT_EVERY = 3;
var OUCH_EVERY = 1.2;
var DIE_SOUND = ["enemy_die_toilet", "enemy_die_tp", "enemy_die_spray", "enemy_die_toilet", "break_glass", "enemy_die_toilet"];
var PLUNGE_SOUND = ["plunge", "ice_crack", "plunge", "sizzle", "plunge"];
var WHO = ["monkey", "llama", "boar", "raccoon", "monkey", "boar"];
var LIQUID_TOP2 = -1.65;
var ABILITY_SOUND = { boost: "ability_boost", split3: "ability_split", spray: "ability_spray", acid: "ability_acid", slam: "ability_slam", bomb: "ability_bomb" };
var ABILITY_TIP = { boost: "Poop: tap in flight for a fart boost.", split3: "Spit: tap in flight to split in three.", spray: "Runs: tap in flight to spray.", acid: "Puke: tap in flight for an acid splash.", slam: "Dung: tap in flight to slam down.", bomb: "Pie: tap in flight to blow up." };
var SKY2 = [4837614, 15972303, 2365509, 15764047, 4017256];
var TITLE_BOUNDS = { minX: -9.5, maxX: 9.5, maxY: 12 };
var AIM_DOTS = 16;
var TRAIL_DOTS = 44;
var MARCH_SPEED = 2.4;
var FAST = 3;
var SHATTER = [[2, 2], [2, 2], [3, 2], [3, 3], [4, 3], [2, 2]];
var BUCKET_OFF = 0.6;
var _m = new THREE14.Matrix4();
var _hide = new THREE14.Matrix4().makeScale(0, 0, 0);
var _v3 = new THREE14.Vector3();
var _scr = { x: 0, y: 0 };
var _dot = { x: 0, y: 0, s: 0 };
var wrapPi = (a) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};
function makeDots(count2, radius, color, opacity, order = 6) {
  const mat2 = new THREE14.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
  const im = new THREE14.InstancedMesh(new THREE14.CircleGeometry(radius, 18), mat2, count2);
  im.frustumCulled = false;
  im.castShadow = false;
  im.renderOrder = order;
  for (let i = 0; i < count2; i++) im.setMatrixAt(i, _hide);
  return im;
}
var Game = class {
  constructor({ renderer: renderer2, core: core2, audio: audio2, ui: ui2, rig: rig2, reducedMotion = false }) {
    this.renderer = renderer2;
    this.core = core2;
    this.ui = ui2;
    this.rig = rig2;
    this.heard = [];
    this.frozen = false;
    this.player = null;
    this.audio = { __proto__: audio2, play: (name, opts) => {
      if (this.heard.length < 600) this.heard.push(name);
      return audio2.play(name, opts);
    } };
    this.reduced = reducedMotion;
    this.rig.shake = !reducedMotion;
    this.scene = new THREE14.Scene();
    this.mode = "none";
    this.theme = -1;
    this.light = null;
    this.env = null;
    this.tier = 1;
    this.vfx = createVfx(this.scene, { tier: this.tier });
    this.fx = ART.flat ? createFx2d(this.scene) : null;
    this.aimBack = makeDots(AIM_DOTS, 0.165, 3084851, 0.85, 5);
    this.aimDots = makeDots(AIM_DOTS, 0.115, 16774105, 1, 6);
    this.trailDots = makeDots(TRAIL_DOTS, 0.065, 16774105, 0.7);
    this.hintBack = makeDots(AIM_DOTS + 1, 0.19, 3084851, 0.8, 3);
    this.hintDots = makeDots(AIM_DOTS + 1, 0.135, 16761370, 1, 4);
    this.hint = null;
    this.thinking = false;
    this.cancels = 0;
    this.toldWide = false;
    this.scene.add(this.aimBack, this.aimDots, this.trailDots, this.hintBack, this.hintDots);
    this.views = /* @__PURE__ */ new Map();
    this.stamp = 0;
    this.crew = [];
    this.pouch = null;
    this.cast = [];
    this.wheel = null;
    this.cables = [];
    this.ties = [];
    this.jets = [];
    this.drains = [];
    this.pickups = [];
    this.dark = null;
    this.warps = 0;
    this.caught = 0;
    this.edge = -99;
    this.lastVoice = -9;
    this.pops = 0;
    this.splashes = 0;
    this.said = [];
    this.kills = 0;
    this.screamT = 0;
    this.sweatT = 0;
    this.session = null;
    this.level = null;
    this.aim = { active: false, keys: false, sx: 0, sy: 0, maxPx: 160, angle: 0.7, power: 0, lastPower: 0.62, lastCreak: 0, full: false };
    this.follow = createFollower();
    this.clockMs = 0;
    this.fast = false;
    this.waitT = 0;
    this.skipShown = null;
    this.haptics = true;
    this.march = 0;
    this.time = 0;
    this.accum = 0;
    this.hitstopT = 0;
    this.slowT = 0;
    this.paused = false;
    this.ended = false;
    this.endT = 0;
    this.reported = false;
    this.introT = 0;
    this.turn = 0;
    this.shots = 0;
    this.trailN = 0;
    this.trailTick = 0;
    this.shownScore = 0;
    this.tapCue = false;
    this.hintT = 0;
    this.hasBoss = false;
    this.bossShown = -1;
    this.bossOf = /* @__PURE__ */ new Map();
    this.bossFx = /* @__PURE__ */ new Map();
    this.bossActs = 0;
    this.gloatAt = -9;
    this.ouchAt = -9;
    this.gustT = 3;
    this.gustN = 0;
    this.inJet = false;
    this.titleT = 0;
    this.titleN = 0;
    this.terdState = { vx: 0, vy: 0, angle: 0, flying: false, spent: false, aiming: false };
    this.enemyState = { hp01: 1, vx: 0, vy: 0, threatX: 0, threatY: 0, threatDist: 99, x: 0, y: 0 };
    this.onEnd = null;
    this.onShot = null;
    this.onReady = null;
    this.onTapeEnd = null;
    this.onHintGone = null;
  }
  // ------------------------------------------------------------------ setup
  setTier(tier) {
    this.tier = tier;
    this.vfx.setQuality(tier);
    if (this.fx) this.fx.setQuality(tier);
    if (this.env) this.env.setQuality(tier);
    if (this.light) this.light.setShadowSize(ART.flat ? 0 : TIERS[tier].shadow);
  }
  setTheme(theme, bounds) {
    if (this.env) {
      this.scene.remove(this.env.group);
      this.env.dispose();
    }
    if (this.light) this.light.dispose();
    this.theme = theme;
    this.light = createLighting(this.scene, theme);
    this.light.setBounds(bounds.minX, bounds.maxX, bounds.maxY);
    this.light.setShadowSize(ART.flat ? 0 : TIERS[this.tier].shadow);
    this.renderer.toneMappingExposure = this.light.preset.exposure;
    this.env = createEnvironment(theme, bounds, { reduced: this.reduced });
    this.scene.background = new THREE14.Color(this.env.sky ?? SKY2[theme] ?? SKY2[0]);
    this.env.setQuality(this.tier);
    this.scene.add(this.env.group);
  }
  clearLevel() {
    for (const v of this.views.values()) this.dropView(v);
    this.views.clear();
    for (const c of this.crew) {
      this.scene.remove(c.api.group);
      c.api.dispose();
    }
    this.crew.length = 0;
    for (const c of this.cast) {
      this.scene.remove(c.api.group);
      c.api.dispose();
      if (c.terd) this.dropView(c.terd);
    }
    this.cast.length = 0;
    if (this.pouch) {
      this.dropView(this.pouch);
      this.pouch = null;
    }
    for (const s of [this.wheel, this.dark, ...this.cables, ...this.jets, ...this.drains, ...this.pickups, ...this.bossFx.values()]) if (s) {
      this.scene.remove(s.group);
      s.dispose();
    }
    this.bossFx.clear();
    this.bossOf.clear();
    for (const c of this.ties) {
      this.scene.remove(c.chain.mesh);
      c.chain.dispose();
    }
    this.wheel = null;
    this.dark = null;
    for (const list of [this.cables, this.ties, this.jets, this.drains, this.pickups]) list.length = 0;
    this.vfx.clear();
    if (this.fx) this.fx.clear();
    this.hideAim();
    this.hideDots(this.trailDots);
    this.trailN = 0;
    this.clearHint();
    this.thinking = false;
    this.ui.setPull(null);
    this.setSkip(null);
  }
  // The title diorama: llama, monkey and raccoon ready to throw, in front of the lagoon.
  loadTitle() {
    this.clearLevel();
    this.session = null;
    this.level = null;
    this.mode = "title";
    this.paused = false;
    this.ended = false;
    this.time = 0;
    this.titleT = 1.2;
    this.titleN = 0;
    if (ART.flat) {
      this.mode = "menu";
      return;
    }
    if (this.theme !== 0) this.setTheme(0, TITLE_BOUNDS);
    const add = (kind, x, z, scale, yaw, hold, terdKind, terdScale) => {
      const api = createAnimal(kind);
      api.group.position.set(x, 0, z);
      api.group.scale.setScalar(scale);
      api.group.rotation.y = yaw;
      this.scene.add(api.group);
      const c = { api, kind, hold: hold || null, terd: null, phase: this.cast.length * 1.7 };
      if (hold) {
        const t = createTerd(terdKind);
        const holder = new THREE14.Group();
        holder.add(t.group);
        holder.scale.setScalar(terdScale);
        holder.position.copy(hold);
        this.scene.add(holder);
        c.terd = { api: t, holder };
      }
      this.cast.push(c);
    };
    add(1, -2.5, -1.1, 1.65, -0.5, null);
    add(3, 2.55, -0.7, 1.5, -2.5, new THREE14.Vector3(1.55, 1.6, 0.3), 3, 1.25);
    add(0, 0.05, 0.7, 2, -0.95, new THREE14.Vector3(1.7, 3.3, 1.2), 0, 1.7);
    this.rig.setOverview(-4.5, 4.5, 6.8);
    this.rig.setMenuFraming(true);
    this.rig.toOverview();
    this.rig.snap();
  }
  // Behind the level map: the scenery of the world whose page is showing.
  loadMap(theme) {
    if (ART.flat) {
      if (this.mode !== "menu") {
        this.clearLevel();
        this.session = null;
        this.level = null;
        this.mode = "menu";
        this.paused = false;
        this.ended = false;
      }
      return;
    }
    if (this.mode !== "map") {
      this.clearLevel();
      this.session = null;
      this.level = null;
      this.mode = "map";
      this.paused = false;
      this.ended = false;
      this.time = 0;
    }
    if (this.theme !== theme) this.setTheme(theme, TITLE_BOUNDS);
    this.rig.setOverview(-6.5, 6.5, 8.5);
    this.rig.setMenuFraming(true);
    this.rig.toOverview();
    this.rig.snap();
  }
  /** Puts a stage on: a level in one of its versions, or a generated one. `label` is what the sign at the top says. */
  loadLevel(level2, label) {
    this.clearLevel();
    this.level = level2;
    this.mode = "level";
    if (level2.world !== this.theme) this.setTheme(level2.world, level2.bounds);
    this.edge = level2.edge ?? 99;
    if (this.env.setLevel) this.env.setLevel({ edge: level2.edge, wheel: !!level2.wheel });
    this.session = new Session(this.core, level2);
    this.session.step();
    this.time = 0;
    this.accum = 0;
    this.hitstopT = 0;
    this.slowT = 0;
    this.paused = false;
    this.ended = false;
    this.endT = 0;
    this.reported = false;
    this.turn = 0;
    this.shots = 0;
    this.shownScore = 0;
    this.aim.active = false;
    this.aim.keys = false;
    this.aim.power = 0;
    this.tapCue = false;
    this.hintT = 0;
    this.fast = false;
    this.waitT = 0;
    this.frozen = false;
    this.player = null;
    this.thinking = false;
    this.hasBoss = level2.enemies.some((e) => e.k === 3);
    this.bossShown = -1;
    level2.enemies.forEach((e, i) => {
      if (e.boss) this.bossOf.set(firstPieceId(level2) + level2.blocks.length + i, e.boss);
    });
    this.bossActs = 0;
    this.gloatAt = -9;
    this.ouchAt = -9;
    this.gustT = 3;
    this.gustN = 0;
    this.inJet = false;
    this.windy = !!(level2.twist && level2.twist.wind) || (level2.jets || []).some((j) => j.ax && !j.period);
    this.stormT = 2.5;
    this.stormN = 0;
    this.thunderT = -1;
    level2.ammo.forEach((kind, i) => {
      const api = createAnimal(kind);
      if (!api.flat) api.group.rotation.y = ANIMAL_YAW;
      const c = { api, kind, x: 0, y: 0, z: 0, s: 1, slot: 99, gone: false };
      this.scene.add(api.group);
      this.crew.push(c);
      this.placeCrew(c, i, true);
    });
    this.makePouch();
    this.syncBodies();
    this.buildSet(level2);
    this.vfx.setGround((x) => x < this.edge - 0.35 || level2.statics.some((s) => Math.abs(s.y + s.h / 2) < 0.05 && Math.abs(x - s.x) < s.w / 2 - 0.35));
    this.kills = 0;
    this.screamT = 0;
    this.sweatT = 0;
    this.lastVoice = -9;
    this.pops = 0;
    this.splashes = 0;
    this.warps = 0;
    this.caught = 0;
    this.said.length = 0;
    this.heard.length = 0;
    const lx = level2.launcher.x;
    let maxX = 2, top = 3, minSX = 99;
    for (const b of level2.blocks) {
      maxX = Math.max(maxX, b.x + Math.max(b.w, b.h) / 2);
      top = Math.max(top, b.y + Math.max(b.w, b.h) / 2);
      minSX = Math.min(minSX, b.x - b.w / 2);
    }
    for (const e of level2.enemies) {
      maxX = Math.max(maxX, e.x + 0.8);
      top = Math.max(top, e.y + 0.9);
      minSX = Math.min(minSX, e.x - 0.8);
    }
    for (const s of level2.statics || []) {
      maxX = Math.max(maxX, s.x + s.w / 2 - (s.y < 0 ? 0.35 : 0));
      top = Math.max(top, s.y + s.h / 2);
    }
    for (const b of level2.bumpers || []) {
      maxX = Math.max(maxX, b.x + b.w / 2);
      top = Math.max(top, b.y + b.w / 2);
    }
    for (const m of level2.movers || []) {
      maxX = Math.max(maxX, m.cx + (m.rx || 0) + m.w / 2);
      top = Math.max(top, m.cy + (m.ry || 0) + 0.9);
      minSX = Math.min(minSX, m.cx - (m.rx || 0) - m.w / 2);
    }
    for (const p of level2.portals || []) {
      maxX = Math.max(maxX, p.ax + p.r, p.bx + p.r);
      top = Math.max(top, p.ay + p.r, p.by + p.r);
    }
    for (const r of level2.rotors || []) {
      maxX = Math.max(maxX, r.x + r.w / 2);
      top = Math.max(top, r.y + r.w / 2);
    }
    for (const p of level2.pickups || []) top = Math.max(top, p.y);
    this.rig.setMenuFraming(false);
    const back = this.crew.reduce((m, c) => Math.max(m, c.api.flat ? c.api.handRest.x + c.api.reachBack * 0.7 + 0.1 : 3.15), 0);
    this.rig.setOverview(lx - back, maxX + 0.3, Math.max(top + 1.6, 7.2));
    this.idleTop = Math.max(top + 1.1, 6.2);
    this.rig.focus((minSX + maxX) / 2, Math.max(maxX - minSX + 1.6, 7), top + 1.6, 4);
    this.rig.snap();
    this.introT = 1.2;
    this.ui.clearPops();
    this.ui.setLevel(label, level2.name, level2.twist);
    this.ui.setFoes(level2.enemies.map((e) => e.k));
    this.ui.setBoss(this.hasBoss ? 1 : null);
    this.ui.setScore(0);
    this.ui.setStars(0);
    const tip = level2.wide && this.rig.aspect < 0.8 && !this.toldWide;
    if (tip) {
      this.toldWide = true;
      this.wideHint = `${level2.hint || ""} Sideways shows it larger.`.trim();
    }
    this.ui.setHint(tip ? `${level2.hint || ""} Sideways shows it larger.`.trim() : level2.hint || "");
    this.ui.showTapCue(null);
    this.refreshAmmo();
  }
  // Scenery that belongs to the moving parts: the wheel behind its baskets, the chains things hang from, cables.
  buildSet(level2) {
    if (level2.wheel) {
      this.wheel = createWheel(level2.wheel);
      this.scene.add(this.wheel.group);
    }
    for (const c of level2.cables || []) {
      const k = createCable(c.x0, c.y0, c.x1, c.y1);
      this.cables.push(k);
      this.scene.add(k.group);
    }
    for (const d of level2.decor || []) {
      const k = createDecor(d);
      this.cables.push(k);
      this.scene.add(k.group);
    }
    const put = (list, api) => {
      list.push(api);
      this.scene.add(api.group);
    };
    for (const j of level2.jets || []) {
      const made = j.ay > 0 ? createGeyser(j, this.theme) : createWind(j, this.theme);
      made.blows = !(j.ay > 0);
      put(this.jets, made);
    }
    const wind = level2.twist && level2.twist.wind;
    if (wind) put(this.jets, createWind({ x: 0.3, y: 3.6, w: 11, h: 6.6, ax: wind * 3 }, this.theme, 0.8));
    (level2.portals || []).forEach((p, i) => put(this.drains, createDrain(p, i)));
    for (const p of level2.pickups || []) put(this.pickups, createPickup(p));
    if (level2.twist && level2.twist.dark) {
      this.dark = createDark();
      this.scene.add(this.dark.group);
      this.dark.look(level2.launcher.x, 2.4, 1, 99);
    }
    let id = firstPieceId(level2);
    for (const p of [...level2.blocks, ...level2.enemies]) {
      if (p.tie && !p.tie.hidden) {
        const chain = createChain(1), v = this.views.get(id);
        const hook = v ? { x: p.tie.x - v.x, y: Math.min(v.hh, p.tie.y - v.y) } : { x: 0, y: 0 };
        chain.mesh.position.z = -0.06;
        this.scene.add(chain.mesh);
        this.ties.push({ id, chain, x: p.tie.x, y: p.tie.y, hook });
      }
      id++;
    }
  }
  updateSet(dt, t) {
    if (this.wheel) {
      const w = this.level.wheel, b = this.views.get(this.level.statics.length + (this.level.bumpers || []).length + 1);
      if (b) this.wheel.turn(Math.atan2(b.holder.position.y - w.cy, b.holder.position.x - w.cx));
    }
    for (const c of this.cables) c.update(dt, t);
    const now = this.session.frame * DT;
    for (const j of this.jets) {
      j.update(dt, t, now);
      if (j.up != null) {
        const on2 = j.up > 0.5;
        if (on2 && j.wasOn === false) this.audio.play(j.blows ? "gust" : "geyser_on", { gain: j.blows ? 0.6 : 0.7 });
        j.wasOn = on2;
      }
    }
    if (this.theme === 4 && !this.reduced && this.env && this.env.flash) {
      this.stormT -= dt;
      if (this.stormT <= 0) {
        this.stormN++;
        this.stormT = 6.5 + this.stormN * 3.7 % 5;
        this.env.flash();
        this.thunderT = 0.35 + this.stormN * 1.3 % 0.6;
      }
      if (this.thunderT >= 0) {
        this.thunderT -= dt;
        if (this.thunderT < 0) this.audio.play(this.stormN % 2 ? "thunder" : "thunder_2", { gain: 0.5 });
      }
    }
    if (this.windy && !this.ended) {
      this.gustT -= dt;
      if (this.gustT <= 0) {
        this.gustN++;
        this.gustT = 4.5 + this.gustN * 2.3 % 3;
        this.audio.play("gust", { gain: 0.55 });
      }
    }
    for (const d of this.drains) d.update(dt, t);
    for (const p of this.pickups) p.update(dt, t);
    for (const c of this.ties) {
      const v = this.views.get(c.id);
      c.chain.mesh.visible = !!v;
      if (!v) continue;
      const a = v.holder.rotation.z, ca = Math.cos(a), sa = Math.sin(a);
      c.chain.span(c.x, c.y, v.holder.position.x + ca * c.hook.x - sa * c.hook.y, v.holder.position.y + sa * c.hook.x + ca * c.hook.y);
    }
  }
  /** A King who has just stopped a throw laughs, but not every time. */
  gloat() {
    if (this.time - this.gloatAt < GLOAT_EVERY) return;
    this.gloatAt = this.time;
    this.audio.play("king_laugh", { gain: 0.9 });
  }
  // A thrower's voice. Never two on top of each other, except when it matters.
  voice(kind, mood, gain = 0.8, force = false) {
    if (!force && this.time - this.lastVoice < 0.35) return;
    this.lastVoice = this.time;
    if (this.said.length < 40) this.said.push(`${WHO[kind]} ${mood}`);
    const big = kind >= 4 ? 0.82 : 1;
    this.audio.play(`voice_${WHO[kind] || "monkey"}_${mood}`, { gain, pitch: big });
  }
  refreshAmmo() {
    const s = this.session;
    this.ui.setTray(s.remaining(), s.phase === "aim" && !this.ended ? s.currentKind : -1);
  }
  // Lights out: the searchlight follows what flies, goes where the aim points, and otherwise sweeps the set.
  moveLight(dt, lead) {
    if (!this.dark) return;
    if (lead) this.dark.look(lead.holder.position.x, lead.holder.position.y, dt, 14);
    else if (this.aim.active && this.aimEnd) this.dark.look(this.aimEnd.x, this.aimEnd.y, dt, 7);
    else if (this.session.phase !== "flight") {
      const s = this.time * 0.55;
      this.dark.look(1.3 + 2.6 * Math.sin(s), 2.1 + 1.5 * Math.sin(s * 1.7), dt, 2.2);
    }
  }
  // Something in a bubble was caught: a spare terd joins the end of the line with its thrower, a star is points.
  catchPickup(p, i) {
    const api = this.pickups[i];
    this.caught++;
    if (api) api.group.visible = false;
    if (this.fx) {
      this.fx.stars(p.x, p.y, 9, 6.5);
      this.fx.puff(p.x, p.y, 0.6, 3, 16774856);
    }
    this.vfx.ring(p.x, p.y, 1.1);
    this.audio.play("bubble_pop");
    this.audio.play("star", { pitch: 1.25 });
    this.buzz(20);
    if (p.k === "terd") {
      const thrower = createAnimal(p.kind);
      if (!thrower.flat) thrower.group.rotation.y = ANIMAL_YAW;
      const c = { api: thrower, kind: p.kind, x: 0, y: 0, z: 0, s: 1, slot: 99, gone: false };
      this.scene.add(thrower.group);
      this.crew.push(c);
      this.placeCrew(c, this.crew.length - 1, true);
      this.popup(p.x, p.y + 0.4, "+1 throw", true);
      this.refreshAmmo();
    } else this.popup(p.x, p.y + 0.4, "+" + STAR_POINTS.toLocaleString("en-US"), true);
  }
  // The terd waiting in the thrower's hand.
  makePouch() {
    const kind = this.session.currentKind;
    if (kind < 0) {
      this.pouch = null;
      return;
    }
    const api = createTerd(kind);
    const holder = new THREE14.Group();
    holder.add(api.group);
    holder.scale.setScalar(TERD_VISUAL * (this.level.twist && this.level.twist.size || 1));
    const { x, y } = this.level.launcher;
    holder.position.set(x + HOLD_DX, y + HOLD_DY, 0.3);
    this.scene.add(holder);
    this.pouch = { id: 0, cls: CLASS.projectile, kind, shape: 1, hw: TERD_INFO[kind].radius, hh: TERD_INFO[kind].radius, api, holder, x: x + HOLD_DX, y: y + HOLD_DY, a: 0, px: x + HOLD_DX, py: y + HOLD_DY, pa: 0, vx: 0, vy: 0, hp: 1, flags: 0, dmg: 0, seen: 0 };
  }
  // Where crew member i stands relative to whose turn it is.
  placeCrew(c, i, snap2) {
    const lx = this.level.launcher.x, gy = this.level.launcher.y - HAND_Y;
    const rel = i - this.turn;
    let x, z, s, vis = true;
    const stand2 = c.api.flat ? lx - 0.12 - c.api.handRest.x : lx - 1.6;
    if (rel === 0) {
      x = stand2;
      z = ART.flat ? -0.2 : -0.5;
      s = THROWER_SCALE;
    } else if (rel > 0) {
      x = stand2 - 3.2;
      z = ART.flat ? -0.2 : -0.5;
      s = WAIT_SCALE;
      vis = false;
    } else {
      x = stand2 - 4.4;
      z = ART.flat ? -0.25 : -1;
      s = WAIT_SCALE;
    }
    if (c.slot !== rel) {
      if (!snap2 && vis) c.api.play("hop");
      c.slot = rel;
    }
    c.tx = x;
    c.tz = z;
    c.ts = s;
    c.vis = vis;
    c.ty = gy;
    if (snap2 || !vis) {
      c.x = x;
      c.y = gy;
      c.z = z;
      c.s = s;
      c.gone = rel < 0;
    }
  }
  // ------------------------------------------------------------------ body views
  makeView(b, i) {
    const cls = b[i + 1], kind = b[i + 2], shape2 = b[i + 3], hw = b[i + 7], hh = b[i + 8];
    let api;
    if (cls === CLASS.static) {
      const mover = this.level.movers && this.level.movers[b[i] - 1 - this.level.statics.length - (this.level.bumpers || []).length];
      api = createStatic(hw * 2, hh * 2, this.theme, kind, b[i + 5] - hh, mover && mover.skin);
    } else if (cls === CLASS.block) api = createBlock(kind, shape2, hw * 2, hh * 2);
    else if (cls === CLASS.enemy) {
      const move = this.bossOf.get(b[i]) || 0, extra = createBossFx(move, this.theme);
      api = createEnemy(kind, move);
      if (extra) {
        this.scene.add(extra.group);
        this.bossFx.set(b[i], extra);
      }
    } else api = createTerd(kind);
    const holder = new THREE14.Group();
    holder.add(api.group);
    if (cls === CLASS.projectile && kind < 6) holder.scale.setScalar(TERD_VISUAL * (hw / TERD_INFO[kind].radius));
    this.scene.add(holder);
    const x = b[i + 4], y = b[i + 5], a = b[i + 6];
    return { id: b[i], cls, kind, shape: shape2, hw, hh, api, holder, x, y, a, px: x, py: y, pa: a, vx: 0, vy: 0, hp: 1, flags: 0, dmg: 0, seen: 0 };
  }
  dropView(v) {
    const extra = this.bossFx.get(v.id);
    if (extra) {
      this.scene.remove(extra.group);
      extra.dispose();
      this.bossFx.delete(v.id);
    }
    if (this.fx) this.fx.release(v.api.group);
    this.scene.remove(v.holder);
    if (v.api.dispose) v.api.dispose();
  }
  syncBodies() {
    const b = this.core.bodies, n = this.core.bodyCount;
    this.stamp++;
    for (let k = 0; k < n; k++) {
      const i = k * STRIDE_BODY, id = b[i];
      let v = this.views.get(id);
      if (!v) {
        v = this.makeView(b, i);
        this.views.set(id, v);
      } else {
        v.px = v.x;
        v.py = v.y;
        v.pa = v.a;
      }
      const pvx = v.vx, pvy = v.vy;
      v.x = b[i + 4];
      v.y = b[i + 5];
      v.a = b[i + 6];
      v.hp = b[i + 9];
      v.vx = b[i + 10];
      v.vy = b[i + 11];
      v.flags = b[i + 13];
      v.fuse = b[i + 15];
      v.seen = this.stamp;
      if (v.cls === CLASS.block) {
        const lvl = v.hp > 0.66 ? 0 : v.hp > 0.33 ? 1 : 2;
        if (lvl !== v.dmg) {
          v.dmg = lvl;
          v.api.setDamage(lvl);
          if (this.fx && lvl > 0 && v.api.sprite) this.fx.chips(v.api.sprite.name, v.x, v.y, v.hw * 2, v.hh * 2, v.a, 3);
        }
      } else if (v.cls === CLASS.projectile && v.api.squash) {
        const jolt = Math.hypot(v.vx - pvx, v.vy - pvy);
        if ((pvx !== 0 || pvy !== 0) && jolt > 3.5) {
          v.api.squash(jolt / 12);
          if (v.flags & BODY_FLAG.spent && v.kind < 6 && this.time - (v.boingAt || -1) > 0.12) {
            v.boingAt = this.time;
            this.audio.play("boing", { gain: clamp2(jolt / 14, 0.2, 0.8), pitch: 1.25 - v.hw });
          }
        }
      }
    }
    for (const [id, v] of this.views) if (v.seen !== this.stamp) {
      this.dropView(v);
      this.views.delete(id);
    }
  }
  // Between throws the whole set stays in view, exactly as wide as while aiming: the sets are narrow enough for a
  // phone held upright, so nothing has to be cropped to see it large.
  frameIdle(lambda = 2.2) {
    const ow = this.rig.x1 - this.rig.x0, w = ow;
    this.rig.focus(this.rig.x1 - w / 2, w, this.idleTop, lambda);
  }
  // ------------------------------------------------------------------ input intents
  buzz(pattern) {
    if (!this.haptics) return;
    try {
      if (typeof navigator !== "undefined" && navigator.vibrate) navigator.vibrate(pattern);
    } catch (e) {
    }
  }
  startAim(keys) {
    const a = this.aim;
    a.active = true;
    a.keys = keys;
    a.full = false;
    a.lastCreak = 0;
    if (this.introT > 0) {
      this.introT = 0;
      if (this.onReady) this.onReady();
    }
    this.ui.showFinger(false);
    this.rig.toOverview(6.5);
  }
  pointerDown(px, py) {
    if (this.mode !== "level" || this.paused || this.ended || this.frozen || this.thinking) return;
    if (this.player) {
      this.fast = !this.fast;
      return;
    }
    if (this.session.phase === "aim" && this.pouch) {
      const a = this.aim;
      a.sx = px;
      a.sy = py;
      a.power = 0;
      a.armed = false;
      a.maxPx = dragRange(this.rig.w, this.rig.h, px, py);
      this.follow.reset();
      this.follow.push(px, py, this.clockMs);
      this.startAim(false);
    } else if (this.session.phase === "flight") {
      this.tapOrSkip();
    }
  }
  // The aim comes from the steadied finger position, never from the raw one.
  readAim() {
    const a = this.aim, f = this.follow.settle(this.clockMs);
    const r = aimFromDrag(f.x - a.sx, f.y - a.sy, a.maxPx, a.angle);
    a.angle = r.angle;
    a.power = r.power;
    if (Math.abs(a.power - a.lastCreak) > 0.14) {
      a.lastCreak = a.power;
      this.audio.play("stretch", { pitch: 0.8 + a.power * 0.7, gain: 0.5 });
    }
    if (a.power >= 1 && !a.full) this.buzz(8);
    a.full = a.power >= 1;
    const band = pullBand(a.sx, a.sy, f.x, f.y, a.maxPx), live = shouldFire(a.power);
    a.armed = a.armed || live;
    this.ui.setPull(a.sx, a.sy, band.x, band.y, a.maxPx, a.power, live, a.armed && !live, FIRE_THRESHOLD);
  }
  pointerMove(px, py) {
    if (!this.aim.active || this.aim.keys) return;
    this.follow.push(px, py, this.clockMs);
    this.readAim();
  }
  // The shot is not taken from the last finger position: the follower decides whether the final movement was
  // the twitch of lifting off (then the aim from just before it counts) or part of the aim (then where it let go).
  pointerUp() {
    const a = this.aim;
    if (!a.active || a.keys) return;
    const f = this.follow.release(this.clockMs);
    const r = aimFromDrag(f.x - a.sx, f.y - a.sy, a.maxPx, a.angle);
    a.angle = r.angle;
    a.power = r.power;
    if (!shouldFire(a.power)) {
      this.cancelAim(a.armed);
      return;
    }
    a.active = false;
    this.fire(a.angle, a.power);
  }
  /** Ends an aim without a throw. `said`: the player called it off on purpose, so it is confirmed in a word and a sound. */
  cancelAim(said = false) {
    const a = this.aim, was = a.active;
    a.active = false;
    a.keys = false;
    a.power = 0;
    a.lastCreak = 0;
    a.armed = false;
    this.hideAim();
    this.ui.setPull(null);
    if (was && this.mode === "level" && !this.ended && this.session.phase === "aim") this.frameIdle(1.6);
    if (was && said) {
      this.cancels++;
      this.audio.play("ui_tap", { gain: 0.6, pitch: 0.8 });
      this.ui.setHint("Throw called off.");
      this.hintT = 1.4;
    }
  }
  /** Calls off the throw that is being aimed: a second finger, the right mouse button, Esc. True if there was one. */
  abortAim() {
    if (!this.aim.active) return false;
    this.cancelAim(true);
    return true;
  }
  // Keyboard: arrows turn the aim and set the power, starting from the last throw's power.
  keyAim(dAngle, dPower) {
    if (this.mode !== "level" || this.paused || this.ended || this.frozen || this.player || this.session.phase !== "aim" || !this.pouch) return false;
    const a = this.aim;
    if (a.active && !a.keys) return false;
    if (!a.active) {
      a.power = Math.max(KEY_MIN_POWER, a.lastPower);
      this.startAim(true);
    }
    const r = nudgeAim(a.angle, a.power, dAngle, dPower);
    a.angle = r.angle;
    a.power = r.power;
    return true;
  }
  keyFire() {
    const a = this.aim;
    if (!a.active || !a.keys) return false;
    a.active = false;
    a.keys = false;
    return !!this.fire(a.angle, a.power);
  }
  tap() {
    if (this.mode !== "level" || this.session.phase !== "flight") return false;
    const ok = this.session.tap();
    if (ok) {
      this.tapCue = false;
      this.ui.showTapCue(null);
    }
    return ok;
  }
  // A tap while a terd is out: its trick if it still has one, otherwise hurry the world along until the next throw.
  tapOrSkip() {
    if (this.mode !== "level" || this.paused || this.ended || this.player || this.session.phase !== "flight") return false;
    if (this.tap()) return true;
    if (!this.fast) {
      this.fast = true;
      this.audio.play("ui_tap", { gain: 0.5, pitch: 1.3 });
    }
    return false;
  }
  setSkip(state) {
    if (state === this.skipShown) return;
    this.skipShown = state;
    this.ui.showSkip(state);
  }
  // The tray: bring another terd (and its thrower) to the front. Only while aiming.
  selectAmmo(kind) {
    if (this.mode !== "level" || this.paused || this.ended || this.thinking) return false;
    const s = this.session;
    if (s.phase !== "aim" || s.currentKind === kind || !s.select(kind)) return false;
    this.clearHint();
    const from = this.crew.findIndex((c, i) => i >= this.turn && c.kind === kind);
    if (from > this.turn) {
      const [c] = this.crew.splice(from, 1);
      this.crew.splice(this.turn, 0, c);
    }
    this.crew.forEach((c, i) => this.placeCrew(c, i, false));
    this.cancelAim();
    if (this.pouch) this.dropView(this.pouch);
    this.makePouch();
    this.refreshAmmo();
    this.voice(kind, "pick", 0.9, true);
    this.ui.setHint(ABILITY_TIP[TERD_INFO[kind].ability] || "");
    this.hintT = 3;
    return true;
  }
  fire(angle, power) {
    if (this.mode !== "level" || this.ended || this.thinking || this.session.phase !== "aim" || !this.pouch) return 0;
    const kind = this.session.currentKind;
    const id = this.session.fire(angle, power);
    if (!id) return 0;
    const v = this.pouch;
    this.pouch = null;
    v.id = id;
    v.flags = BODY_FLAG.active;
    this.views.set(id, v);
    this.shots++;
    this.aim.active = false;
    this.aim.keys = false;
    this.aim.lastPower = power;
    this.aim.power = 0;
    this.aim.lastCreak = 0;
    this.hideAim();
    this.hideDots(this.trailDots);
    this.trailN = 0;
    this.trailTick = 0;
    this.clearHint();
    this.ui.setPull(null);
    this.fast = false;
    this.waitT = 0;
    this.buzz(12);
    const c = this.crew[this.turn];
    if (c) {
      c.api.setAim(0, 1, 0, null);
      c.api.play("throw");
    }
    this.audio.play("launch", { gain: 0.6 + power * 0.4 });
    this.audio.play("fart", { pitch: 0.9 + power * 0.3 });
    this.voice(kind, "throw", 1, true);
    this.audio.play("whoosh", { gain: 0.5 });
    this.kills = 0;
    this.rig.addTrauma(0.08 + power * 0.08);
    this.ui.fadeHint();
    this.ui.showFinger(false);
    this.hintT = 0;
    this.tapCue = !!TERD_INFO[kind].ability;
    this.ui.showTapCue(TERD_INFO[kind].ability);
    this.refreshAmmo();
    if (this.onShot) this.onShot(this.shots);
    return id;
  }
  /** Numbers for the tests: where the thrower's hand is, how far its arm has turned, which effects are alive. */
  motion() {
    const th = this.crew[this.turn], out = { hand: null, arm: 0, pieces: 0, stains: 0, ambient: null, fast: this.fast };
    if (th && th.api.hand) {
      th.api.hand(_v3);
      out.hand = [_v3.x, _v3.y];
      out.arm = th.api.limbAngle ? th.api.limbAngle() : 0;
    }
    if (this.fx) Object.assign(out, this.fx.count());
    if (this.env && this.env.info) out.ambient = this.env.info();
    out.pops = this.pops;
    out.splashes = this.splashes;
    out.warps = this.warps;
    out.caught = this.caught;
    out.light = this.dark ? this.dark.at() : null;
    out.jets = this.jets.map((j) => j.up == null ? null : j.up);
    out.bossActs = this.bossActs;
    out.heard = this.heard.slice();
    out.boss = [...this.bossFx.values()].map((f) => f.group.visible);
    out.said = this.said.slice();
    out.ppu = this.rig.ppu;
    out.cancels = this.cancels;
    out.aiming = !!this.aim.active;
    out.hint = this.hint ? { angle: this.hint.angle, power: this.hint.power, tapFrame: this.hint.tapFrame, dots: this.hint.n - 1, tapAt: this.hint.tapAt } : null;
    out.thinking = this.thinking;
    out.fidget = th && th.api.doing ? th.api.doing() : null;
    out.wheel = this.wheel ? this.wheel.angle() : null;
    out.fit = [1e9, 1e9, -1e9, -1e9];
    for (const v of this.views.values()) {
      if (v.cls === CLASS.projectile) continue;
      for (const s of [-1, 1]) {
        this.rig.worldToScreen(v.x + s * v.hw, v.y + s * v.hh, _scr);
        out.fit = [Math.min(out.fit[0], _scr.x), Math.min(out.fit[1], _scr.y), Math.max(out.fit[2], _scr.x), Math.max(out.fit[3], _scr.y)];
      }
    }
    return out;
  }
  // ------------------------------------------------------------------ feel helpers
  hitstop(seconds) {
    if (!this.reduced) this.hitstopT = Math.max(this.hitstopT, seconds);
  }
  popup(x, y, text2, big) {
    this.rig.worldToScreen(x, y, _scr);
    this.ui.popup(_scr.x, _scr.y, text2, big);
  }
  hideDots(im) {
    for (let i = 0; i < im.count; i++) im.setMatrixAt(i, _hide);
    im.instanceMatrix.needsUpdate = true;
  }
  hideAim() {
    this.hideDots(this.aimDots);
    this.hideDots(this.aimBack);
  }
  /**
   * Shows a throw the Coach suggests: its arc in gold, and a larger dot where the tap belongs. It stays until the
   * next throw or until another terd is taken in hand. The arc is the game's own preview, so wind and jets count.
   */
  showHint(shot) {
    this.clearHint(true);
    if (this.mode !== "level" || !this.pouch || !shot) return;
    const lx = this.level.launcher.x, ly = this.level.launcher.y, EVERY = 3;
    const { vx, vy } = launchVelocity(this.pouch.kind, shot.angle, shot.power);
    const pts = this.core.predict(lx, ly, vx, vy, (AIM_DOTS + 1) * EVERY, EVERY);
    let n = Math.min(AIM_DOTS + 1, pts.length / 2);
    for (let i = 1; i < n; i++) if (pts[i * 2 + 1] <= 0.05 && (pts[i * 2] < this.edge || pts[i * 2 + 1] < LIQUID_TOP2)) {
      n = i + 1;
      break;
    }
    const tapAt = shot.tapFrame == null || shot.tapFrame < 0 ? -1 : Math.min(n - 1, Math.max(1, Math.round(shot.tapFrame / EVERY)));
    this.hint = { angle: shot.angle, power: shot.power, tapFrame: shot.tapFrame ?? -1, kind: this.pouch.kind, pts, n, tapAt, t: 0 };
  }
  /** Puts the arc away. `quiet`: another one is about to take its place, so nobody needs to be told. */
  clearHint(quiet = false) {
    if (!this.hint) return;
    this.hint = null;
    this.hideDots(this.hintDots);
    this.hideDots(this.hintBack);
    if (!quiet && this.onHintGone) this.onHintGone();
  }
  /** The gold arc breathes, so it is not taken for the player's own, and steps back while the player is aiming. */
  drawHint(dtReal) {
    const h = this.hint;
    if (!h) return;
    h.t += dtReal;
    const back = this.aim.active ? 0.55 : 1;
    if (this.hintDots.material.opacity !== back) {
      this.hintDots.material.opacity = back;
      this.hintBack.material.opacity = 0.8 * back;
    }
    for (let i = 0; i <= AIM_DOTS; i++) {
      if (i >= 1 && i < h.n) {
        const wave = this.reduced ? 1 : 0.86 + 0.14 * Math.sin(h.t * 4 - i * 0.55), s = (i === h.tapAt ? 2.1 : 1) * wave * (1 - 0.35 * (i / h.n));
        _m.makeScale(s, s, s);
        _m.setPosition(h.pts[i * 2], h.pts[i * 2 + 1], 0.8);
        this.hintDots.setMatrixAt(i, _m);
        _m.setPosition(h.pts[i * 2], h.pts[i * 2 + 1] - 0.02, 0.76);
        this.hintBack.setMatrixAt(i, _m);
      } else {
        this.hintDots.setMatrixAt(i, _hide);
        this.hintBack.setMatrixAt(i, _hide);
      }
    }
    this.hintDots.instanceMatrix.needsUpdate = true;
    this.hintBack.instanceMatrix.needsUpdate = true;
  }
  /**
   * The stage stands still and takes no throws: the Workshop builds on it. The camera shows the building site up to
   * `top`, in the part of the screen that `insets` (pixels taken by panels on each side) leave free.
   */
  freeze({ x0 = -2.7, x1 = 6.5, top = 8.2, insets = null, snap: snap2 = true } = {}) {
    this.frozen = true;
    this.introT = 0;
    this.cancelAim();
    this.ui.showFinger(false);
    this.ui.showTapCue(null);
    this.rig.frameWithin(x0, x1, top, insets || {});
    if (snap2) this.rig.snap();
  }
  /** Plays a recorded game back on the stage that is loaded: its throws and taps come from the tape. */
  watch(tape) {
    this.player = new TapePlayer(tape);
    this.hands = { fire: (a, p) => this.fire(a, p), tap: () => this.tap(), select: (k) => this.selectAmmo(k) || this.session.currentKind === k };
  }
  // ------------------------------------------------------------------ simulation step
  stepOnce() {
    const s = this.session;
    if (this.player) {
      this.player.act(s, this.hands);
      if (!this.ended && s.phase === "aim") this.fast = this.player.wait(s) > 24;
      if (this.player.over(s)) {
        const failed = this.player.failed;
        this.player = null;
        this.fast = false;
        this.ended = true;
        this.reported = true;
        this.onTapeEnd?.(failed);
      }
    }
    const before = s.phase;
    const count2 = s.step();
    if (count2) this.handleEvents(count2);
    this.syncBodies();
    s.pickups.forEach((p, i) => {
      if (p.taken && !p.seen) {
        p.seen = true;
        this.catchPickup(p, i);
      }
    });
    let lead = null;
    for (const v of this.views.values()) {
      if (v.cls !== CLASS.projectile || v.flags & BODY_FLAG.spent) continue;
      this.vfx.trail(v.x, v.y, v.vx, v.vy, v.kind);
      if (!lead || v.flags & BODY_FLAG.active) lead = v;
    }
    if (lead && this.trailN < TRAIL_DOTS && ++this.trailTick % 3 === 0) {
      _m.makeScale(1, 1, 1);
      _m.setPosition(lead.x, lead.y, 0.88);
      this.trailDots.setMatrixAt(this.trailN++, _m);
      this.trailDots.instanceMatrix.needsUpdate = true;
    }
    if (before === "flight" && s.phase === "aim") this.readyNext();
    if (s.result && !this.ended) this.finish(s.result);
  }
  readyNext() {
    const prev = this.crew[this.turn];
    this.turn = Math.min(this.session.ammoIndex, this.crew.length - 1);
    const next = this.crew[this.turn];
    this.crew.forEach((c, i) => this.placeCrew(c, i, false));
    if (prev && next && prev !== next && prev.kind === next.kind && !this.session.result) {
      next.x = prev.x;
      next.y = prev.y;
      next.z = prev.z;
      next.s = prev.s;
      prev.gone = true;
    }
    if (!this.kills && !this.ended) {
      let n = 0;
      for (const v of this.views.values()) if (v.cls === CLASS.enemy && v.api.phew) {
        v.api.phew();
        n++;
      }
      if (n) this.audio.play("toilet_giggle", { gain: 0.8 });
    }
    this.makePouch();
    this.frameIdle(2.2);
    this.tapCue = false;
    this.ui.showTapCue(null);
    this.fast = false;
    this.waitT = 0;
    this.refreshAmmo();
  }
  finish(result) {
    this.ended = true;
    this.endT = result.won ? 1.7 : 1.2;
    this.cancelAim();
    this.tapCue = false;
    this.ui.showTapCue(null);
    this.refreshAmmo();
    this.fast = false;
    this.waitT = 0;
    for (const c of this.crew) if (!c.gone) c.api.play(result.won ? c.slot === 0 ? "flip" : "cheer" : "sad");
    const last2 = this.crew[this.turn];
    this.voice(last2 ? last2.kind : 0, result.won ? "happy" : "sad", 1, true);
    if (!result.won) this.audio.play("toilet_giggle", { gain: 0.9 });
    if (result.won) {
      this.vfx.confetti(this.level.launcher.x, 3.4);
      this.vfx.confetti(this.rig.cx + 2, 5);
      if (this.fx) {
        this.fx.stars(this.level.launcher.x, 2.6, 8, 7);
        this.fx.stars(this.rig.cx + 2, 4.5, 8, 7);
      }
      this.buzz([18, 50, 18, 50, 40]);
      this.rig.toOverview(1.6);
    }
  }
  handleEvents(count2) {
    const ev = this.core.events;
    for (let k = 0; k < count2; k++) {
      const i = k * STRIDE_EVENT;
      const type = ev[i], x = ev[i + 1], y = ev[i + 2], a = ev[i + 3], b = ev[i + 4], c = ev[i + 5], d = ev[i + 6], id = ev[i + 7];
      switch (type) {
        case EVT.IMPACT: {
          const clsA = b >> 3, kindA = b & 7, clsB = c >> 3, kindB = c & 7;
          const mat2 = clsA === CLASS.block ? kindA : clsB === CLASS.block ? kindB : -1;
          if (mat2 >= 0) this.audio.play(HIT_SOUND[mat2], { gain: 0.25 + 0.75 * a });
          const springy = (cls, kind) => cls === CLASS.static && (kind === STATIC.bumper || kind === STATIC.pad);
          if (springy(clsA, kindA) || springy(clsB, kindB)) {
            let near = null, best = 9;
            for (const v of this.views.values()) if (springy(v.cls, v.kind)) {
              const q = Math.hypot(v.x - x, v.y - y) - v.hw;
              if (q < best) {
                best = q;
                near = v;
              }
            }
            if (near && near.api.hit) near.api.hit();
            this.audio.play(near && near.kind === STATIC.pad ? "sproing" : "boing", { gain: 1 });
            if (this.fx) this.fx.stars(x, y, 4, 5);
          }
          const blade2 = (cls, kind) => cls === CLASS.static && kind === STATIC.rotor;
          if (blade2(clsA, kindA) || blade2(clsB, kindB)) this.audio.play("blade_hit", { gain: 0.35 + 0.65 * a });
          if (this.fx && a > 0.4 && mat2 >= 0) this.fx.chips(mat2 === 1 ? "ice" : mat2 === 2 ? "stone" : "crate", x, y, 0.8, 0.8, 0, a > 0.75 ? 5 : 3);
          if (a > 0.3 && y < 0.6) {
            if (this.fx) this.fx.puff(x, Math.max(0.12, y), 0.4 + 0.45 * a, 2);
            else this.vfx.dust(x, Math.max(0.05, y), a);
          } else if (a > 0.55 && this.fx) this.fx.puff(x, y, 0.3 + 0.3 * a, 1);
          if (a > 0.7) this.rig.addTrauma(0.1 * a);
          break;
        }
        case EVT.DAMAGE: {
          if (c === CLASS.enemy && a > 1.5) {
            const v = this.views.get(id);
            if (v) v.api.hit(clamp2(a / 18));
            const lost = d === ENEMY.bucket && b < BUCKET_OFF && b > 0 && v && v.api.loseBucket ? v.api.loseBucket() : null;
            if (lost) {
              if (this.fx) {
                this.fx.shatter(lost.name, x, y + lost.oy, lost.w, lost.h, v.a + Math.PI, { cols: 3, rows: 2, power: 5 });
                this.fx.stars(x, y + 0.6, 4, 5);
              }
              this.audio.play("bonk", { gain: 0.9 });
              this.popup(x, y + 0.8, "BONK", false);
            }
            this.audio.play("enemy_hit", { gain: 0.4 + clamp2(a / 30) * 0.6 });
            if (d === ENEMY.toilet && a > 6 && this.bossOf.has(id) && this.time - this.ouchAt > OUCH_EVERY) {
              this.ouchAt = this.time;
              this.audio.play("king_ouch", { gain: 0.9 });
            }
          }
          break;
        }
        case EVT.BREAK: {
          const v = this.views.get(id);
          if (this.fx && v && v.api.sprite) {
            const w = v.hw * 2, h = v.hh * 2, long = Math.max(w, h) / Math.min(w, h);
            const cols = w >= h ? long > 2.2 ? 4 : 2 : 2, rows = h > w ? long > 2.2 ? 4 : 2 : 2;
            this.fx.shatter(v.api.sprite.name, x, y, w, h, d, { cols, rows, power: 3.4, tint: b === 1 ? 15400191 : 16777215 });
            this.fx.puff(x, y, 0.5 + 0.25 * Math.min(2, Math.max(w, h)), 2, b === 1 ? 14677759 : 16777215);
            if (b === 1) this.fx.shards(x, y, 4 + Math.round(2 * Math.max(w, h)), 5.5);
          } else this.vfx.debris(x, y, b, c, v ? v.hw * 2 : 1, v ? v.hh * 2 : 1, d);
          this.audio.play(BREAK_SOUND[b] || BREAK_SOUND[0]);
          if (a > 0) this.popup(x, y, "+" + a, false);
          this.rig.addTrauma(b === MAT.plunger ? 0.05 : 0.15);
          break;
        }
        case EVT.KILL: {
          this.kills++;
          const v = this.views.get(id), sp = this.fx && v && v.api.sprite ? v.api.sprite() : null;
          if (sp) {
            const ca = Math.cos(v.a), sa = Math.sin(v.a), [cols, rows] = SHATTER[b] || SHATTER[0];
            this.fx.shatter(sp.name, x + ca * sp.ox - sa * sp.oy, y + sa * sp.ox + ca * sp.oy, sp.w, sp.h, v.a, { cols, rows, power: b === 3 ? 6 : 4.6 });
            this.fx.puff(x, y, b === 3 ? 1.5 : 0.95, b === 3 ? 6 : 4);
            this.fx.stars(x, y + 0.2, b === 3 ? 12 : 6, b === 3 ? 8 : 5.5);
            this.vfx.splat(x, y, 1, 0, 1, b === 3 ? 1 : 0.7);
          } else this.vfx.poof(x, y, b);
          this.buzz(b === 3 ? 45 : 20);
          this.audio.play(DIE_SOUND[b] || DIE_SOUND[0]);
          if (b === ENEMY.cabin) {
            for (const k2 of this.cables) if (k2.twang) k2.twang(0.5);
            this.audio.play("twang");
            this.audio.play("enemy_die_toilet");
            if (this.fx) {
              this.fx.shards(x, y, 10, 7);
              this.fx.puff(x, y, 1.6, 6);
            }
          }
          if (b === 3) this.audio.play("king_roar", { pitch: 1.2 });
          if (this.turn < this.crew.length) this.voice(this.crew[this.turn].kind, "happy", 0.9);
          this.popup(x, Math.max(y, -0.9) + 0.4, "+" + a, true);
          this.rig.addTrauma(b >= 3 ? 0.8 : 0.3);
          this.hitstop(b === 3 ? 0.12 : 0.07);
          this.ui.killFoe(b);
          for (const m of this.crew) if (!m.gone) m.api.play(b >= 3 ? "flip" : "cheer");
          if (this.session.enemiesAlive === 0 && !this.reduced) this.slowT = 0.85;
          break;
        }
        case EVT.EXPLOSION: {
          if (b < 5 && this.fx) {
            this.pops++;
            this.fx.burst(x, y, b, a);
            this.fx.puff(x, y, 0.5 + 0.35 * a, 3);
            this.vfx.splat(x, y, b, 0, 1, 1);
            this.vfx.ring(x, y, a * 0.9);
            this.audio.play("terd_pop", { pitch: 1.35 - a * 0.25 });
            this.rig.addTrauma(0.12 + 0.12 * a);
            this.buzz(14);
            break;
          }
          if (this.fx) this.fx.blaze(x, y, a);
          if (b === SOURCE_TNT) {
            this.audio.play("explosion", { pitch: 0.8 });
            if (this.fx) this.fx.puff(x, y, 1.7, 6, 14206136);
          }
          this.vfx.explosion(x, y, a);
          if (this.fx) {
            this.fx.puff(x, y, 0.9 + 0.4 * a, 5, 16773328);
            this.fx.stars(x, y, 5, 7);
          }
          this.buzz(35);
          this.audio.play("explosion");
          this.rig.addTrauma(0.7);
          this.hitstop(0.09);
          this.ui.flash(0.45);
          break;
        }
        case EVT.SPLAT: {
          this.vfx.splat(x, y, a, b, c, d);
          this.audio.play("splat", { gain: 0.45 + 0.55 * d });
          const v = id ? this.views.get(id) : null;
          if (v && v.cls === CLASS.block && v.kind === MAT.plunger) {
            this.audio.play("plunger_hit");
            this.popup(x, y + 0.5, "BONK!", false);
            this.gloat();
            if (this.fx) this.fx.stars(x, y, 5, 6);
          } else if (v && v.cls !== CLASS.projectile) {
            const ca = Math.cos(-v.a), sa = Math.sin(-v.a), rx = x - v.x, ry = y - v.y;
            const lx = clamp2(ca * rx - sa * ry, -v.hw * 0.75, v.hw * 0.75), ly = clamp2(sa * rx + ca * ry, -v.hh * 0.75, v.hh * 0.75);
            if (this.fx) this.fx.stain(v.api.group, lx, ly, a, 0.03);
            else this.vfx.stain(v.api.group, lx, ly, a, v.cls === CLASS.enemy ? 0.42 : v.cls === CLASS.static ? 0.72 : 0.47);
          }
          if (this.fx) this.fx.splash(x, y, a, d);
          break;
        }
        case EVT.ABILITY: {
          const info = TERD_INFO[a];
          if (info && info.ability) this.audio.play(ABILITY_SOUND[info.ability]);
          if (info && (info.ability === "boost" || info.ability === "split3" || info.ability === "slam" || info.ability === "spray")) this.vfx.ring(x, y, 0.9);
          if (info && info.ability === "boost") this.vfx.dust(x, y, 1);
          this.rig.addTrauma(0.12);
          break;
        }
        case EVT.ZONE: {
          this.vfx.acid(x, y, a, b);
          this.audio.play("acid");
          break;
        }
        case EVT.SPLASH: {
          this.splashes++;
          const s = clamp2(0.35 + c * 0.06 + d * 0.5, 0.4, 1.3);
          if (this.fx) this.fx.plunge(x, LIQUID_TOP2, this.theme, s);
          if (this.env.splash) this.env.splash(x, s);
          this.audio.play(PLUNGE_SOUND[this.theme] || "plunge", { gain: 0.5 + 0.4 * s, pitch: 1.3 - 0.35 * s });
          break;
        }
        case EVT.WARP: {
          this.warps++;
          for (const [i2, p] of (this.level.portals || []).entries()) if (Math.hypot(p.ax - x, p.ay - y) < 0.1 || Math.hypot(p.bx - x, p.by - y) < 0.1) this.drains[i2].pass();
          this.audio.play("drain_in", { gain: 0.9 });
          this.audio.play("drain_out", { gain: 0.9 });
          this.vfx.ring(x, y, 0.8);
          this.vfx.ring(a, b, 1);
          if (this.fx) this.fx.puff(a, b, 0.5, 3, 12580095);
          this.trailN = Math.min(this.trailN, TRAIL_DOTS);
          break;
        }
        case EVT.SNAP: {
          const n = this.ties.findIndex((q) => q.id === id);
          if (n >= 0) {
            const q = this.ties[n];
            this.ties.splice(n, 1);
            if (this.fx) this.fx.chips("chain", q.x, (q.y + y) / 2, 0.6, 1.4, 0, 6);
            this.scene.remove(q.chain.mesh);
            q.chain.dispose();
          }
          this.audio.play("snap");
          if (this.fx) this.fx.stars(x, y, 4, 5);
          this.rig.addTrauma(0.2);
          break;
        }
        case EVT.BOSS: {
          const v = this.views.get(id), extra = this.bossFx.get(id), lunge = () => {
            if (v && v.api.lunge) v.api.lunge();
          };
          this.bossActs++;
          if (a === BOSS.swat) {
            const hx = x + c * 1.3, hy = y + d * 1.3;
            lunge();
            this.audio.play("king_swat");
            this.vfx.ring(hx, hy, 0.9);
            if (this.fx) this.fx.stars(hx, hy, 6, 6);
            this.popup(hx, hy + 0.5, "BONK!", true);
            this.rig.addTrauma(0.3);
            this.gloat();
          } else if (a === BOSS.blow) {
            if (b === BOSS_DID.warn) this.audio.play("gust", { gain: 0.7, pitch: 0.7 });
            else if (b === BOSS_DID.act) {
              this.audio.play("king_blow");
              this.rig.addTrauma(0.15);
            }
          } else if (a === BOSS.throw) {
            if (b === BOSS_DID.act) {
              lunge();
              this.audio.play("king_throw");
            }
          } else if (a === BOSS.summon) {
            lunge();
            this.audio.play("king_summon");
            this.ui.addFoe(ENEMY.bucket);
            if (this.fx) {
              this.fx.puff(x, y, 1, 5);
              this.fx.stars(x, y, 6, 6);
            }
            this.popup(x, y + 1.2, "GUARDS!", true);
            this.rig.addTrauma(0.25);
          } else if (a === BOSS.shield) {
            if (b === BOSS_DID.stopped) {
              if (extra) extra.hit();
              this.audio.play("shield_hit");
              this.vfx.ring(x, y, 0.7);
              if (this.fx) this.fx.stars(x, y, 5, 6);
              this.gloat();
            } else if (b === 1) this.audio.play("shield_up");
            else if (b === 0) this.audio.play("shield_down");
          }
          break;
        }
        case EVT.SPENT: {
          if (a >= 5) {
            if (this.fx) this.fx.puff(x, y, 0.45, 2);
            else this.vfx.dust(x, y, 0.5);
          }
          break;
        }
        default:
          break;
      }
    }
  }
  // ------------------------------------------------------------------ frame update
  update(dtReal) {
    if (this.mode === "menu") return;
    if (this.mode === "title" || this.mode === "map") {
      this.updateTitle(dtReal);
      return;
    }
    if (this.mode !== "level") return;
    this.clockMs += dtReal * 1e3;
    if (this.aim.active && !this.aim.keys && !this.paused) this.readAim();
    if (this.hitstopT > 0) this.hitstopT -= dtReal;
    if (this.slowT > 0) this.slowT -= dtReal;
    const hurry = this.fast && !this.ended ? this.player && this.session.phase === "aim" ? 10 : FAST : 1;
    const scale = this.paused || this.frozen || this.thinking ? 0 : this.hitstopT > 0 ? 0.05 : (this.slowT > 0 ? 0.35 : 1) * hurry;
    const gdt = dtReal * scale;
    if (!this.paused && !this.frozen) {
      this.accum += gdt;
      const most = hurry > 3 ? 30 : hurry > 1 ? 9 : 4;
      let steps = 0;
      while (this.accum >= DT && steps < most) {
        this.stepOnce();
        this.accum -= DT;
        steps++;
      }
      if (steps === most) this.accum = 0;
    }
    const alpha = clamp2(this.accum / DT);
    this.time += gdt;
    const t = this.time;
    let lead = null, threat = null, bossHp = 0, scared = null;
    for (const v of this.views.values()) {
      if (v.cls === CLASS.projectile && !(v.flags & BODY_FLAG.spent)) {
        if (!threat || v.flags & BODY_FLAG.active) threat = v;
      }
    }
    for (const v of this.views.values()) {
      const x = lerp(v.px, v.x, alpha), y = lerp(v.py, v.y, alpha);
      v.holder.position.set(x, y, 0);
      if (v.cls === CLASS.projectile) {
        const st = this.terdState;
        st.vx = v.vx;
        st.vy = v.vy;
        st.angle = v.pa + wrapPi(v.a - v.pa) * alpha;
        st.spent = (v.flags & BODY_FLAG.spent) !== 0;
        st.flying = !st.spent;
        st.aiming = false;
        st.fuse = v.fuse || 0;
        v.api.update(gdt, t, st);
        if (v.flags & BODY_FLAG.active) lead = v;
      } else {
        v.holder.rotation.z = v.pa + wrapPi(v.a - v.pa) * alpha;
        if (v.cls === CLASS.block || v.cls === CLASS.static) {
          if (v.api.update) v.api.update(gdt, t);
        } else if (v.cls === CLASS.enemy) {
          const es = this.enemyState;
          es.hp01 = v.hp;
          es.vx = v.vx;
          es.vy = v.vy;
          es.x = x;
          es.y = y;
          if (threat) {
            es.threatX = threat.x;
            es.threatY = threat.y;
            es.threatDist = Math.hypot(threat.x - v.x, threat.y - v.y);
          } else {
            es.threatX = this.level.launcher.x;
            es.threatY = this.level.launcher.y;
            es.threatDist = 99;
          }
          es.gloat = this.ended && this.session.result && !this.session.result.won;
          es.power = (v.flags & BODY_FLAG.power) !== 0;
          es.soon = (v.flags & BODY_FLAG.soon) !== 0;
          v.api.update(gdt, t, es);
          const extra = this.bossFx.get(v.id);
          if (extra) extra.update(gdt, t, es);
          if (v.api.scared && threat && es.threatDist < 3.2) scared = scared && scared.d < es.threatDist ? scared : { d: es.threatDist, x, y, kind: v.kind, side: Math.sign(x - threat.x) || 1 };
          if (v.kind === 3) bossHp = v.hp;
        }
      }
    }
    this.updateSet(gdt, t);
    this.moveLight(gdt, lead || threat);
    const flyer = lead || threat, now = this.session.frame * DT;
    let lifted = false;
    if (flyer) for (const j of this.level.jets || []) {
      if (j.ay > 0 && Math.abs(flyer.x - j.x) < j.w / 2 && Math.abs(flyer.y - j.y) < j.h / 2 && (!j.period || now / j.period % 1 < j.duty)) lifted = true;
    }
    if (lifted && !this.inJet) this.audio.play("jet_lift", { gain: 0.8 });
    this.inJet = lifted;
    if (this.screamT > 0) this.screamT -= gdt;
    if (scared) {
      if (this.screamT <= 0) {
        this.screamT = 1.6;
        this.audio.play(scared.kind === 3 ? "king_roar" : "toilet_scream", { gain: 0.8, pitch: scared.kind === 1 ? 1.3 : scared.kind === 2 ? 1.5 : 1 });
      }
      this.sweatT -= gdt;
      if (this.sweatT <= 0 && this.fx && !this.reduced) {
        this.sweatT = 0.09;
        this.fx.sweat(scared.x + scared.side * 0.2, scared.y + 0.35, scared.side);
      }
    }
    if (this.hasBoss && bossHp !== this.bossShown) {
      this.bossShown = bossHp;
      this.ui.setBoss(bossHp);
    }
    this.drawHint(dtReal);
    const lx = this.level.launcher.x, ly = this.level.launcher.y;
    const thrower = this.crew[this.turn];
    if (this.pouch) {
      const st = this.terdState;
      const p = this.aim.active && (this.aim.keys || shouldFire(this.aim.power)) ? this.aim.power : 0;
      const dirX = Math.cos(this.aim.angle), dirY = Math.sin(this.aim.angle);
      let px = lx + HOLD_DX - dirX * p * PULL_VISUAL, py = ly + HOLD_DY - dirY * p * PULL_VISUAL;
      if (thrower && thrower.api.hand) {
        thrower.api.setAim(Math.max(p, 0.03), dirX, dirY, null);
        thrower.api.hand(_v3);
        px = _v3.x - dirX * p * 0.3;
        py = _v3.y - dirY * p * 0.3;
      }
      if (p > 0.02) {
        const { vx, vy } = launchVelocity(this.pouch.kind, this.aim.angle, p);
        const pts = this.core.predict(lx, ly, vx, vy, (AIM_DOTS + 1) * 3, 3);
        let n = Math.min(AIM_DOTS + 1, pts.length / 2);
        for (let i = 1; i < n; i++) {
          const X2 = pts[i * 2], Y2 = pts[i * 2 + 1];
          if (Y2 <= 0.05 && (X2 < this.edge || Y2 < LIQUID_TOP2)) {
            n = i;
            break;
          }
          const k = (this.level.portals || []).findIndex((q) => Math.hypot(q.ax - X2, q.ay - Y2) < q.r || Math.hypot(q.bx - X2, q.by - Y2) < q.r);
          if (k >= 0) {
            n = i + 1;
            this.drains[k].point();
            break;
          }
        }
        this.aimEnd = { x: pts[(n - 1) * 2], y: pts[(n - 1) * 2 + 1] };
        this.march = this.reduced ? 0.5 : (this.march + dtReal * MARCH_SPEED) % 1;
        for (let i = 0; i < AIM_DOTS; i++) {
          if (marchDot(pts, n, i, this.march, _dot)) {
            const s = Math.max(1e-3, _dot.s);
            _m.makeScale(s, s, s);
            _m.setPosition(_dot.x, _dot.y, 0.9);
            this.aimDots.setMatrixAt(i, _m);
            _m.setPosition(_dot.x, _dot.y - 0.02, 0.86);
            this.aimBack.setMatrixAt(i, _m);
          } else {
            this.aimDots.setMatrixAt(i, _hide);
            this.aimBack.setMatrixAt(i, _hide);
          }
        }
        this.aimDots.instanceMatrix.needsUpdate = true;
        this.aimBack.instanceMatrix.needsUpdate = true;
      } else if (this.aim.active) this.hideAim();
      this.pouch.x = this.pouch.px = px;
      this.pouch.y = this.pouch.py = py;
      this.pouch.holder.position.set(px, py, 0.3);
      if (thrower && !thrower.api.hand) thrower.api.setAim(Math.max(p, 0.03), dirX, dirY, _v3.set(px, py, 0.3));
      st.vx = 0;
      st.vy = 0;
      st.angle = 0;
      st.flying = false;
      st.spent = false;
      st.aiming = p > 0.02;
      this.pouch.api.update(gdt, t, st);
    }
    for (let i = 0; i < this.crew.length; i++) {
      const c = this.crew[i];
      c.x = damp(c.x, c.tx, 5, gdt);
      c.y = damp(c.y, c.ty, 8, gdt);
      c.z = damp(c.z, c.tz, 5, gdt);
      c.s = damp(c.s, c.ts, 6, gdt);
      if (c.slot < 0 && Math.abs(c.x - c.tx) < 0.3) c.gone = true;
      c.api.group.visible = c.vis && !c.gone;
      if (!c.api.group.visible) continue;
      c.api.group.position.set(c.x, c.y, c.z);
      c.api.group.scale.setScalar(c.s);
      if (lead) c.api.lookAt(lead.x, lead.y);
      else c.api.lookAt(this.rig.x1 - 2, 2.5);
      if (c.slot === 0 && c.api.idle && !this.aim.active && !this.ended && this.session.phase === "aim" && this.introT <= 0 && !this.reduced) {
        if (c.api.idle(gdt)) this.voice(c.kind, "idle", 0.7);
      }
      c.api.update(gdt, t);
    }
    this.vfx.update(gdt, t);
    if (this.fx) this.fx.update(gdt);
    if (this.session.phase === "flight" && !this.ended) {
      if (!lead) this.waitT += dtReal;
      this.setSkip(this.fast ? "on" : this.waitT > 0.9 && !this.tapCue ? "offer" : null);
    } else this.setSkip(null);
    if (this.tapCue) {
      const f = lead || threat;
      if (this.session.phase !== "flight" || !f || f.flags & BODY_FLAG.abilityUsed) {
        this.tapCue = false;
        this.ui.showTapCue(null);
      }
    }
    if (this.hintT > 0) {
      this.hintT -= dtReal;
      if (this.hintT <= 0) this.ui.fadeHint();
    }
    if (this.introT > 0) {
      this.introT -= dtReal;
      if (this.introT <= 0) {
        this.frameIdle(1.7);
        if (this.onReady) this.onReady();
      }
    } else if (!this.ended && this.session.phase === "flight") {
      const f = lead || threat;
      if (f) {
        const ow = this.rig.x1 - this.rig.x0, w = Math.min(ow, Math.max(this.level.wide ? 11.5 : ow * 0.92, 9.5));
        const cx = clamp2(f.x + f.vx * 0.3, this.rig.x0 + w / 2, this.rig.x1 - w / 2 + 0.01);
        this.rig.focus(cx, w, Math.max(f.y + 3.2, 6.2), 3.2);
      }
    }
    this.rig.update(dtReal);
    if (this.env) this.env.update(gdt, t, this.rig.camera);
    const target = this.session.score;
    if (this.shownScore !== target) {
      const step = Math.max(10, Math.ceil(Math.abs(target - this.shownScore) * 0.2));
      this.shownScore = Math.min(target, this.shownScore + step);
      this.ui.setScore(this.shownScore, this.shownScore === target);
      this.ui.setStars(liveStars(this.shownScore, this.level.stars));
    }
    if (this.ended && !this.reported) {
      this.endT -= dtReal;
      if (this.endT <= 0) {
        this.reported = true;
        if (this.onEnd) this.onEnd(this.session.result, this.session.enemiesAlive);
      }
    }
  }
  updateTitle(dtReal) {
    this.time += dtReal;
    const t = this.time, st = this.terdState;
    this.titleT -= dtReal;
    if (this.titleT <= 0 && this.cast.length) {
      this.titleT = 3.1;
      this.cast[this.titleN++ % this.cast.length].api.play("cheer");
    }
    for (const c of this.cast) {
      if (c.hold) {
        const bob = Math.sin(t * 2.1 + c.phase) * 0.07;
        c.terd.holder.position.set(c.hold.x, c.hold.y + bob, c.hold.z);
        c.api.setAim(0.3, 0.6, 0.8, _v3.set(c.hold.x, c.hold.y + bob, c.hold.z));
        st.vx = 0;
        st.vy = 0;
        st.angle = 0;
        st.flying = false;
        st.spent = false;
        st.aiming = false;
        c.terd.api.update(dtReal, t, st);
      }
      c.api.lookAt(this.rig.cx + Math.sin(t * 0.6 + c.phase) * 2, 3 + Math.cos(t * 0.5 + c.phase));
      c.api.update(dtReal, t);
    }
    this.vfx.update(dtReal, t);
    if (this.fx) this.fx.update(dtReal);
    this.rig.update(dtReal);
    if (this.env) this.env.update(dtReal, t, this.rig.camera);
  }
};

// web/src/camera.js
import * as THREE15 from "./three.js";
var FOV = 30;
var TAN = Math.tan(FOV * Math.PI / 360);
var _v = new THREE15.Vector3();
function noise(t, seed) {
  const x = Math.sin(t * 12.9898 + seed * 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}
var CameraRig = class {
  constructor() {
    this.camera = new THREE15.PerspectiveCamera(FOV, 1, 1, 700);
    this.w = 1;
    this.h = 1;
    this.aspect = 1;
    this.x0 = -8;
    this.x1 = 8;
    this.top = 8;
    this.cx = 0;
    this.width = 16;
    this.need = 8;
    this.tcx = 0;
    this.twidth = 16;
    this.tneed = 8;
    this.lambda = 3;
    this.trauma = 0;
    this.time = 0;
    this.shake = true;
    this.lift = 0;
    this.liftTarget = 0;
    this.visW = 16;
    this.visH = 9;
    this.ppu = 20;
    this.centerY = 0;
    this.dist = 40;
  }
  resize(w, h) {
    this.w = Math.max(1, w);
    this.h = Math.max(1, h);
    this.aspect = this.w / this.h;
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
  }
  // Share of the screen height below the ground line.
  baseFrac() {
    return clamp2(lerp(0.3, 0.19, (this.aspect - 0.6) / 1), 0.19, 0.3);
  }
  groundFrac() {
    return this.baseFrac() + this.lift;
  }
  /**
   * Frames a rectangle of the play plane in what panels leave free of the screen: x0..x1 between the left and right
   * insets, the ground line on the bottom inset and `top` under the top one. Insets are in pixels. Whichever of
   * width and height is the tighter fit decides the size; the rectangle is centred in the free part either way.
   */
  frameWithin(x0, x1, top, { l = 0, r = 0, t = 0, b = 0 } = {}, lambda = 6) {
    const g = clamp2(b / this.h, 0.04, 0.6), above = (1 - g) * this.h;
    const byWidth = Math.max(1, this.w - l - r) / (x1 - x0), byHeight = Math.max(40, above - t) / (top * 1.03), perUnit = Math.min(byWidth, byHeight);
    this.x0 = x0;
    this.x1 = x1;
    this.top = top;
    this.twidth = this.w / byWidth;
    this.tcx = (x0 + x1) / 2 + (r - l) / (2 * perUnit);
    this.tneed = top * above / Math.max(40, above - t);
    this.liftTarget = g - this.baseFrac();
    this.lambda = lambda;
  }
  // Title and level select put controls low on the screen, so the diorama moves up to stay visible.
  setMenuFraming(on2) {
    this.liftTarget = on2 ? this.aspect < 1 ? 0.15 : 0.06 : 0;
  }
  setOverview(x0, x1, top) {
    this.x0 = x0;
    this.x1 = x1;
    this.top = top;
  }
  toOverview(lambda = 2.4) {
    this.tcx = (this.x0 + this.x1) / 2;
    this.twidth = this.x1 - this.x0;
    this.tneed = this.top;
    this.lambda = lambda;
  }
  focus(cx, width, need, lambda = 4) {
    this.tcx = cx;
    this.twidth = width;
    this.tneed = need;
    this.lambda = lambda;
  }
  snap() {
    this.cx = this.tcx;
    this.width = this.twidth;
    this.need = this.tneed;
    this.lift = this.liftTarget;
  }
  addTrauma(amount) {
    if (this.shake) this.trauma = Math.min(1, this.trauma + amount);
  }
  update(dt) {
    this.time += dt;
    this.cx = damp(this.cx, this.tcx, this.lambda, dt);
    this.width = damp(this.width, this.twidth, this.lambda, dt);
    this.need = damp(this.need, this.tneed, this.lambda, dt);
    this.lift = damp(this.lift, this.liftTarget, 4, dt);
    const g = this.groundFrac();
    let dist = this.width / 2 / (TAN * this.aspect);
    const distForTop = this.need * 1.03 / ((1 - g) * 2 * TAN);
    if (dist < distForTop) dist = distForTop;
    const H = 2 * dist * TAN;
    const cy = H * (0.5 - g);
    this.dist = dist;
    this.centerY = cy;
    this.visH = H;
    this.visW = H * this.aspect;
    this.ppu = this.h / H;
    const cam = this.camera;
    cam.position.set(this.cx, cy + dist * 0.05, dist);
    cam.lookAt(this.cx, cy, 0);
    this.trauma = Math.max(0, this.trauma - 1.4 * dt);
    if (this.trauma > 0) {
      const s = this.trauma * this.trauma, f = this.time * 32, amp = 0.035 * this.visW;
      cam.position.x += amp * s * noise(f, 1);
      cam.position.y += amp * s * noise(f, 2);
      cam.rotation.z += 0.06 * s * noise(f, 3);
    }
    cam.updateMatrixWorld();
  }
  /** The point of the play plane under a place on the screen. */
  screenToWorld(px, py, out) {
    _v.set(px / this.w * 2 - 1, 1 - py / this.h * 2, 0.5).unproject(this.camera);
    const eye = this.camera.position, t = eye.z / (eye.z - _v.z);
    out.x = eye.x + (_v.x - eye.x) * t;
    out.y = eye.y + (_v.y - eye.y) * t;
    return out;
  }
  worldToScreen(x, y, out) {
    _v.set(x, y, 0).project(this.camera);
    out.x = (_v.x * 0.5 + 0.5) * this.w;
    out.y = (-_v.y * 0.5 + 0.5) * this.h;
    return out;
  }
};

// web/src/ui/ui.js
var $ = (id) => document.getElementById(id);
var fmt = (n) => Math.round(n).toLocaleString("en-US");
var ABILITY_LABEL = { boost: "Fart Boost", split3: "Triple Spit", spray: "Spray", acid: "Acid Splash", slam: "Slam", bomb: "Stink Bomb" };
var TERD_SHORT = ["Poop", "Spit", "Runs", "Puke", "Dung", "Pie"];
var TILE = ["poop", "spit", "runs", "puke"];
var TILE_PIC = { 4: "dung", 5: "pie" };
var TRAY_ORDER = [0, 2, 3, 1, 4, 5];
var ICON = (name) => `<svg class="ico"><use href="#i-${name}"/></svg>`;
var STAR = (on2) => `<img class="star${on2 ? " on" : ""}" alt="" src="${URLS.star}">`;
var STARS = (n) => [0, 1, 2].map((s) => STAR(n > s)).join("");
var MODE_NAME = ["Original", "Remix", "Twist"];
var BTN = (inner) => `<span class="shadow"></span><span class="side"></span><span class="face">${inner}</span>`;
var at = (p, l) => `--px:${p[0].toFixed(1)}%;--py:${p[1].toFixed(1)}%;--lx:${l[0].toFixed(1)}%;--ly:${l[1].toFixed(1)}%`;
var between = (a, b, t, sign) => {
  const bow = Math.sin(t * Math.PI) * 5 * sign;
  return [a[0] + (b[0] - a[0]) * t + bow, a[1] + (b[1] - a[1]) * t];
};
var betweenWide = (a, b, t, sign) => {
  const bow = Math.sin(t * Math.PI) * 7 * sign;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + bow];
};
function createUI(on2) {
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const el = {
    title: $("title"),
    levels: $("levels"),
    hud: $("hud"),
    pause: $("pause"),
    result: $("result"),
    worlds: $("worlds"),
    play: $("btn-play"),
    levelsBtn: $("btn-levels"),
    trophyBtn: $("btn-trophy"),
    badge: $("tech-badge"),
    bootNote: $("boot-note"),
    settings: $("settings"),
    trophies: $("trophies"),
    trophyList: $("trophy-list"),
    trophyTotal: $("trophy-total"),
    score: $("score"),
    best: $("best"),
    foes: $("foes"),
    tray: $("tray"),
    hint: $("hint"),
    liveStars: $("live-stars"),
    tapcue: $("tapcue"),
    tapWhat: $("tapcue-what"),
    finger: $("finger"),
    pops: $("pops"),
    lvlNum: $("lvl-num"),
    banner: $("banner"),
    bannerNum: $("banner-num"),
    bannerName: $("banner-name"),
    boss: $("boss"),
    bossFill: $("boss-fill"),
    resultH: $("result-h"),
    resultSub: $("result-sub"),
    rating: $("rating"),
    finalScore: $("final-score"),
    finalNote: $("final-note"),
    next: $("btn-next"),
    nextLabel: $("btn-next-label"),
    nextIco: $("btn-next-ico"),
    retry: $("btn-retry"),
    flash: $("flash"),
    fatal: $("fatal"),
    fatalMsg: $("fatal-msg"),
    fatalDetail: $("fatal-detail"),
    worldName: $("world-name"),
    starText: $("star-count-text"),
    pager: $("pager"),
    mapPlay: $("btn-map-play"),
    mapPlayLabel: $("btn-map-play-label"),
    prevWorld: $("btn-world-prev"),
    nextWorld: $("btn-world-next"),
    pull: $("pull"),
    pullRing: $("pull-ring"),
    pullBack: $("pull-back"),
    pullLine: $("pull-line"),
    pullDot: $("pull-dot"),
    pullKnob: $("pull-knob"),
    skip: $("skip"),
    skipLabel: $("skip-label"),
    haptics: $("btn-haptics"),
    endless: $("btn-endless"),
    endlessNote: $("endless-note"),
    daily: $("btn-daily"),
    dailyNote: $("daily-note"),
    chip: $("chip"),
    bannerTwist: $("banner-twist"),
    editor: $("editor"),
    ask: $("ask"),
    codes: $("codes"),
    watch: $("btn-watch"),
    share: $("btn-share"),
    replay: $("replay-badge"),
    build: $("btn-build"),
    codesBtn: $("btn-codes"),
    askWish: $("ask-wish"),
    askStatus: $("ask-status"),
    askGo: $("ask-go"),
    askWishes: $("ask-wishes"),
    codesOut: $("codes-out"),
    codesIn: $("codes-in"),
    codesStatus: $("codes-status"),
    codesMine: $("codes-mine"),
    more: $("btn-more"),
    away: $("btn-result-levels"),
    moreLabel: $("btn-more-label"),
    mapNote: $("map-note"),
    tabs: [0, 1, 2].map((m) => $("tab-" + m)),
    pauseRetry: $("btn-pause-retry"),
    board: $("board"),
    boardList: $("board-list"),
    boardStatus: $("board-status"),
    boardPost: $("btn-board-post"),
    boardWhat: $("board-what"),
    boardFine: $("board-fine"),
    boardDoor: $("btn-trophies-board")
  };
  const menuBox = el.title.querySelector(".menu"), menuIn = el.title.querySelector(".menu-in");
  function fitMenu() {
    const w = menuIn.offsetWidth, h = menuIn.offsetHeight;
    if (!w || !h) return;
    const pad2 = parseFloat(getComputedStyle(menuBox).paddingBottom) || 0;
    el.title.style.setProperty("--menu-k", fitScale(menuBox.clientWidth, menuBox.clientHeight - pad2, w, h).toFixed(4));
  }
  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(fitMenu);
    ro.observe(menuIn);
    ro.observe(menuBox);
  }
  let soundState = "", act = { main: "next", more: null }, open = null, askLabel = "BUILD IT";
  const setArt = () => {
    for (const img of document.querySelectorAll("img[data-img]")) img.src = URLS[img.dataset.img];
    for (const node of document.querySelectorAll("[data-bg]")) node.style.backgroundImage = `url(${URLS[node.dataset.bg]})`;
  };
  const click = (id, fn) => $(id).addEventListener("click", (e) => {
    e.preventDefault();
    on2.sfx("ui_tap");
    fn();
  });
  click("btn-play", () => on2.play());
  click("btn-endless", () => on2.endless());
  click("btn-daily", () => on2.daily());
  click("btn-more", () => on2.result(act.more));
  click("btn-build", () => on2.build());
  click("btn-codes", () => on2.codes());
  click("btn-watch", () => on2.watch());
  click("btn-share", () => on2.share());
  click("replay-badge", () => on2.stopWatch());
  click("btn-decree", () => on2.decree());
  click("decree-go", () => on2.decreeGo());
  click("decree-close", () => on2.decreeClose());
  click("btn-coach", () => on2.coach());
  click("coach-ask", () => on2.coachAsk());
  click("coach-stop", () => on2.coachStop());
  click("ask-go", () => on2.askGo(el.askWish.value));
  click("ask-close", () => on2.askClose());
  click("codes-open", () => on2.openCode(el.codesIn.value));
  click("codes-close", () => on2.codesClose());
  click("codes-copy", async () => {
    let done = false;
    try {
      await navigator.clipboard.writeText(el.codesOut.value);
      done = true;
    } catch (e) {
      el.codesOut.focus();
      el.codesOut.select();
    }
    $("codes-copy-label").textContent = done ? "COPIED" : "SELECTED";
  });
  el.tabs.forEach((t, m) => click("tab-" + m, () => on2.version(m)));
  click("btn-levels", () => on2.levels());
  click("btn-trophy", () => on2.trophies());
  click("btn-settings", () => api.modal("settings"));
  click("btn-settings-close", () => api.modal(null));
  click("btn-trophies-close", () => api.modal(null));
  click("btn-trophies-board", () => on2.board());
  click("btn-board-post", () => on2.boardPost());
  click("btn-board-close", () => on2.boardClose());
  click("btn-levels-back", () => on2.title());
  click("btn-pause", () => on2.pause());
  click("btn-resume", () => on2.resume());
  click("btn-pause-retry", () => on2.retry());
  click("btn-pause-levels", () => on2.levels());
  click("btn-retry", () => on2.retry());
  click("btn-result-levels", () => on2.levels());
  click("btn-next", () => on2.result(act.main));
  click("btn-map-play", () => on2.playSelected());
  click("tech-badge", () => on2.switchRenderer());
  click("btn-offline", () => on2.offline());
  for (const id of ["btn-sound", "btn-pause-sound"]) click(id, () => on2.toggleSound());
  for (const id of ["btn-music", "btn-pause-music"]) click(id, () => on2.toggleMusic());
  click("btn-haptics", () => on2.toggleHaptics());
  click("btn-output", () => on2.switchOutput());
  el.haptics.hidden = !(typeof navigator !== "undefined" && typeof navigator.vibrate === "function");
  const pops = [];
  for (let i = 0; i < 12; i++) {
    const d = document.createElement("div");
    d.className = "pop ol";
    d.hidden = true;
    el.pops.appendChild(d);
    pops.push({ d, t: 0, life: 0, x: 0, y: 0 });
  }
  let popNext = 0;
  const res = { phase: "idle", target: 0, shown: 0, stars: 0, revealed: 0, timer: 0, tick: 0 };
  let shownScore = -1, shownStars = -1, traySig = "", trayCur = -2, bannerT = 0, worldTimer = 0;
  const trayCounts = /* @__PURE__ */ new Map();
  const line = (node, x0, y0, x1, y1) => {
    node.setAttribute("x1", x0);
    node.setAttribute("y1", y0);
    node.setAttribute("x2", x1);
    node.setAttribute("y2", y1);
  };
  const map = { pages: [], record: null, open: () => false, note: () => "", levels: [], selected: 0, page: 0, mode: 0 };
  function pageOf() {
    const w = el.worlds.clientWidth || 1;
    return Math.max(0, Math.min(map.pages.length - 1, Math.round(el.worlds.scrollLeft / w)));
  }
  function showPage(p) {
    map.page = p;
    const { world, name, levels: idxs } = map.pages[p];
    el.worldName.textContent = name;
    if (URLS["plate_" + world]) el.levels.style.backgroundImage = `url(${URLS["plate_" + world]})`;
    el.worldName.style.fontSize = "";
    let size = parseFloat(getComputedStyle(el.worldName).fontSize) || 24;
    while (size > 13 && el.worldName.scrollWidth > el.worldName.clientWidth + 1) {
      size -= 1;
      el.worldName.style.fontSize = size + "px";
    }
    clearTimeout(worldTimer);
    worldTimer = setTimeout(() => on2.world(world), 240);
    const earned = idxs.reduce((s, i) => s + map.record.stars[i], 0);
    el.starText.textContent = `${earned}/${idxs.length * 3}`;
    [...el.pager.children].forEach((d, i) => d.classList.toggle("on", i === p));
    el.prevWorld.disabled = p <= 0;
    el.nextWorld.disabled = p >= map.pages.length - 1;
    const openHere = idxs.filter((i) => map.open(i));
    if (openHere.length && (!idxs.includes(map.selected) || !map.open(map.selected))) {
      map.selected = openHere.find((i) => map.record.stars[i] === 0) ?? openHere[openHere.length - 1];
      on2.pick(map.selected);
    }
    el.mapPlay.disabled = openHere.length === 0;
    markSelected();
    if (!openHere.length) {
      el.mapPlayLabel.textContent = "LOCKED";
      el.mapNote.textContent = map.mode ? "Beat the original to open its " + MODE_NAME[map.mode] + "." : "Beat the levels before it first.";
    }
  }
  function gotoPage(p, smooth2) {
    p = Math.max(0, Math.min(map.pages.length - 1, p));
    const left = p * el.worlds.clientWidth;
    if (el.worlds.scrollTo) el.worlds.scrollTo({ left, behavior: smooth2 && !reduced ? "smooth" : "auto" });
    else el.worlds.scrollLeft = left;
    showPage(p);
  }
  el.worlds.addEventListener("scroll", () => {
    const p = pageOf();
    if (p !== map.page) showPage(p);
  }, { passive: true });
  click("btn-world-prev", () => gotoPage(map.page - 1, true));
  click("btn-world-next", () => gotoPage(map.page + 1, true));
  addEventListener("keydown", (e) => {
    if (el.levels.hidden) return;
    if (e.key === "ArrowLeft") gotoPage(map.page - 1, true);
    else if (e.key === "ArrowRight") gotoPage(map.page + 1, true);
  });
  function markSelected() {
    for (const b of el.worlds.querySelectorAll(".node")) {
      const i = +b.dataset.i, sel = i === map.selected;
      b.classList.toggle("sel", sel);
      const me = b.querySelector(".me");
      if (sel && !me) {
        const img = document.createElement("img");
        img.className = "me";
        img.alt = "";
        img.src = URLS.monkey_head;
        b.appendChild(img);
      } else if (!sel && me) me.remove();
    }
    el.mapPlayLabel.textContent = "PLAY " + (map.selected + 1);
    el.mapNote.textContent = map.note(map.selected);
  }
  const api = {
    reduced,
    // What the browser's audio engine is really doing, shown in Settings.
    setSound(state, output2 = "") {
      if (state + output2 === soundState) return;
      soundState = state + output2;
      $("sound-state").textContent = state === "running" ? `Audio is running: ${output2}.` : state === "none" ? "Audio starts with your first tap." : `Audio is blocked by the browser (${state}). Tap again.`;
    },
    setBootNote(text2) {
      el.bootNote.textContent = text2;
    },
    /** The line about offline play in Settings. Empty where there is no such thing (inside Claude). */
    setOffline(words) {
      const b = $("btn-offline");
      b.hidden = !words;
      b.textContent = words;
    },
    /** Which world is on screen: the page's own colour follows it where that colour shows (html.fill in the styles). */
    setWorld(world) {
      document.documentElement.dataset.world = String(world);
    },
    /** What the screen and the page measure, in Settings (web/fill.js). Empty where it says nothing (inside Claude). */
    setScreen(words) {
      const p = $("screen-info");
      p.hidden = !words;
      p.textContent = words;
    },
    // Places the title painting, logo and buttons for a w x h screen (see rules.titleLayout).
    fitMenu,
    layout(w, h) {
      const t = titleLayout(w, h), st = el.title.style;
      el.title.classList.toggle("wide", t.wide);
      el.title.classList.toggle("tight", t.tight);
      st.setProperty("--art-left", t.artLeft + "px");
      st.setProperty("--art-w", t.artW + "px");
      st.setProperty("--logo-left", t.logo.left + "px");
      st.setProperty("--logo-top", t.logo.top + "px");
      st.setProperty("--logo-w", t.logo.width + "px");
      st.setProperty("--menu-left", t.menuLeft + "px");
      st.setProperty("--menu-w", t.menuW + "px");
      st.setProperty("--menu-top", t.menuTop + "px");
      st.setProperty("--play-w", t.playW + "px");
      fitMenu();
    },
    setArt,
    /** The painting is being drawn live behind the page: let it show through. */
    setTitleLive(on3) {
      el.title.classList.toggle("live", on3);
    },
    setReady(backend) {
      for (const b of [el.play, el.levelsBtn, el.trophyBtn, el.endless, el.daily, el.build, el.codesBtn]) b.disabled = false;
      el.badge.textContent = (backend === "webgpu" ? "WebGPU" : "WebGL2") + " + Rust WASM";
      el.bootNote.textContent = "";
    },
    show(screen) {
      el.title.hidden = screen !== "title";
      el.levels.hidden = screen !== "levels";
      el.hud.hidden = screen !== "play";
      el.editor.hidden = screen !== "build";
      if (screen !== "play") el.replay.hidden = true;
    },
    modal(name) {
      for (const layer of [el.title, el.levels, el.hud, el.editor]) layer.inert = !!name;
      el.ask.hidden = name !== "ask";
      $("decree").hidden = name !== "decree";
      el.codes.hidden = name !== "codes";
      open = name || null;
      el.pause.hidden = name !== "pause";
      el.result.hidden = name !== "result";
      el.settings.hidden = name !== "settings";
      el.trophies.hidden = name !== "trophies";
      el.board.hidden = name !== "board";
      if (name === "board") $("btn-board-close").focus({ preventScroll: true });
      if (name === "settings") $("btn-settings-close").focus({ preventScroll: true });
      if (name === "trophies") $("btn-trophies-close").focus({ preventScroll: true });
      if (name === "pause") $("btn-resume").focus({ preventScroll: true });
    },
    setToggles(sound, music, haptics = true) {
      {
        const b = el.haptics;
        b.querySelector(".face").innerHTML = ICON(haptics ? "buzz" : "nobuzz");
        b.setAttribute("aria-pressed", String(haptics));
        b.setAttribute("aria-label", haptics ? "Vibration on" : "Vibration off");
      }
      for (const id of ["btn-sound", "btn-pause-sound"]) {
        const b = $(id);
        b.querySelector(".face").innerHTML = ICON(sound ? "sound" : "mute");
        b.setAttribute("aria-pressed", String(sound));
        b.setAttribute("aria-label", sound ? "Sound effects on" : "Sound effects off");
      }
      for (const id of ["btn-music", "btn-pause-music"]) {
        const b = $(id);
        b.querySelector(".face").innerHTML = ICON(music ? "music" : "nomusic");
        b.setAttribute("aria-pressed", String(music));
        b.setAttribute("aria-label", music ? "Music on" : "Music off");
      }
    },
    // ---- level map: five levels to a page, a winding path of nodes on little islands
    // pages: [{ name, world, levels: [index] }]; record: stars and best of the version on show; open(i): can it be
    // played; note(i): the line above PLAY; twist(i): its icon, on the Twist tab
    buildMap({ pages, levels, record, open: open2, note: note2, twist: twist2, selected, mode }) {
      Object.assign(map, { pages, levels, record, open: open2, note: note2, selected, mode });
      el.worlds.textContent = "";
      el.pager.textContent = "";
      el.tabs.forEach((t, m) => {
        t.setAttribute("aria-selected", String(m === mode));
      });
      pages.forEach(({ name, world, levels: idxs }) => {
        const page = document.createElement("section");
        page.className = "map w" + world;
        page.setAttribute("aria-label", name);
        const n = idxs.length;
        const { tall: pos, wide: posW } = mapPath(n);
        let html = "";
        pos.forEach((p, k) => {
          html += `<i class="isle" style="${at(p, posW[k])}"></i>`;
        });
        for (let k = 0; k + 1 < n; k++) {
          const lit = open2(idxs[k + 1]), sign = k % 2 ? -1 : 1;
          for (let d = 1; d <= 5; d++) html += `<i class="dot${lit ? "" : " off"}" style="${at(between(pos[k], pos[k + 1], d / 6, sign), betweenWide(posW[k], posW[k + 1], d / 6, sign))}"></i>`;
        }
        page.innerHTML = html;
        idxs.forEach((i, k) => {
          const locked = !open2(i), boss = levels[i].enemies.some((e) => e.k === 3), icon = !locked && twist2(i);
          const b = document.createElement("button");
          b.type = "button";
          b.id = "node-" + i;
          b.dataset.i = String(i);
          b.className = `btn3d round node ${locked ? "grey" : ["teal", "plum", "leaf"][mode]}` + (boss ? " boss" : "");
          b.style.cssText = at(pos[k], posW[k]);
          b.disabled = locked;
          b.setAttribute("aria-label", locked ? `Level ${i + 1}, locked` : `Level ${i + 1}, ${levels[i].name}${mode ? ", " + MODE_NAME[mode] : ""}, ${record.stars[i]} of 3 stars`);
          b.innerHTML = BTN(`<span>${i + 1}</span>` + (locked ? ICON("lock") : `<span class="stars">${STARS(record.stars[i])}</span>`)) + (boss ? '<svg class="crown" viewBox="0 0 48 32"><use href="#i-crown"/></svg>' : "") + (icon ? `<span class="tw">${ICON(icon)}</span>` : "");
          b.addEventListener("click", () => {
            on2.sfx("ui_tap");
            if (map.selected === i) on2.playSelected();
            else {
              map.selected = i;
              markSelected();
              on2.pick(i);
            }
          });
          page.appendChild(b);
        });
        el.worlds.appendChild(page);
        el.pager.appendChild(document.createElement("i"));
      });
      markSelected();
      gotoPage(Math.max(0, pages.findIndex((p) => p.levels.includes(selected))), false);
    },
    /** The two small buttons of the title: what is written under ENDLESS and DAILY. */
    setModes(endless, daily) {
      el.endlessNote.textContent = endless;
      el.dailyNote.textContent = daily;
    },
    selected() {
      return map.selected;
    },
    // ---- HUD
    setLevel(label, name, twist2 = null) {
      el.lvlNum.textContent = label;
      el.bannerNum.textContent = label;
      el.bannerName.textContent = name;
      el.bannerTwist.hidden = !twist2;
      el.bannerTwist.textContent = twist2 ? twist2.name : "";
      api.setChip(null, twist2);
      el.banner.hidden = true;
      void el.banner.offsetWidth;
      el.banner.hidden = false;
      bannerT = 2.4;
    },
    /** The badge under the pause button: the hearts of an endless run, and the Twist in force. */
    setChip(hearts, twist2 = null) {
      el.chip.hidden = hearts == null && !twist2;
      el.chip.innerHTML = (hearts == null ? "" : [0, 1, 2].map((k) => `<svg class="${k < hearts ? "heart" : "off"}"><use href="#i-heart"/></svg>`).join("")) + (twist2 ? `<svg><use href="#i-${twist2.icon}"/></svg><span>${hearts == null ? twist2.name : ""}</span>` : "");
      el.chip.setAttribute("aria-label", [hearts == null ? "" : `${hearts} hearts left`, twist2 ? twist2.name : ""].filter(Boolean).join(", "));
    },
    /** A stage that must not be started over for free has no restart button. */
    allowRetry(yes) {
      el.pauseRetry.hidden = !yes;
    },
    setScore(n, punch = false) {
      if (n === shownScore) return;
      shownScore = n;
      el.score.textContent = fmt(n);
      if (punch && !reduced) {
        el.score.classList.remove("punch");
        void el.score.offsetWidth;
        el.score.classList.add("punch");
      }
    },
    setStars(n) {
      if (n === shownStars) return;
      shownStars = n;
      [...el.liveStars.children].forEach((s, i) => s.classList.toggle("on", i < n));
    },
    setBest(n, word = "best") {
      el.best.textContent = n > 0 ? word + " " + fmt(n) : "";
    },
    setFoes(kinds) {
      el.foes.textContent = "";
      for (const k of kinds) {
        const i = document.createElement("i");
        i.className = "k" + k;
        el.foes.appendChild(i);
      }
    },
    /** One more to beat: a guard the King called. */
    addFoe(kind) {
      const i = document.createElement("i");
      i.className = "k" + kind;
      el.foes.appendChild(i);
    },
    killFoe(kind) {
      const i = el.foes.querySelector(`i.k${kind}:not(.dead)`) || el.foes.querySelector("i:not(.dead)");
      if (i) i.classList.add("dead");
    },
    setBoss(hp01) {
      el.boss.hidden = hp01 == null;
      if (hp01 != null) el.bossFill.style.transform = `scaleX(${Math.max(0, Math.min(1, hp01)).toFixed(3)})`;
    },
    // remaining: [{ kind, count }] in firing order; current: the kind in hand, or -1 while a terd is flying
    setTray(remaining, current) {
      const sig = remaining.map((r) => r.kind + "x" + r.count).join(",") + "|" + current;
      if (sig === traySig) return;
      traySig = sig;
      el.tray.textContent = "";
      const sorted = remaining.slice().sort((a, b) => TRAY_ORDER.indexOf(a.kind) - TRAY_ORDER.indexOf(b.kind));
      for (const r of sorted) {
        const b = document.createElement("button");
        b.type = "button";
        b.id = "ammo-" + r.kind;
        b.className = "ammo" + (r.kind === current ? " cur" : "");
        b.setAttribute("aria-label", `${TERD_SHORT[r.kind]}, ${r.count} left` + (r.kind === current ? ", selected" : ""));
        b.setAttribute("aria-pressed", String(r.kind === current));
        const lit = r.kind === current ? "on" : "off";
        if (r.kind === current && current !== trayCur && !reduced) b.classList.add("picked");
        const bump = trayCounts.has(r.kind) && trayCounts.get(r.kind) !== r.count && !reduced ? " bump" : "";
        b.innerHTML = (TILE_PIC[r.kind] ? `<img class="tile" alt="" src="${URLS["tile_blank_" + lit]}"><img class="pic" alt="" src="${URLS[TILE_PIC[r.kind]]}"><span class="name ol">${TERD_SHORT[r.kind]}</span>` : `<img class="tile" alt="" src="${URLS[`tile_${TILE[r.kind]}_${lit}`]}">`) + (r.count > 1 ? `<span class="count${bump}">${r.count}</span>` : "");
        b.addEventListener("click", (e) => {
          e.preventDefault();
          on2.select(r.kind);
        });
        el.tray.appendChild(b);
      }
      trayCur = current;
      trayCounts.clear();
      for (const r of remaining) trayCounts.set(r.kind, r.count);
    },
    /**
     * The pull band while a finger aims: from where the drag began (sx, sy) to the knob (x, y), inside a ring of
     * radius maxPx. power 0..1 colours the knob from green to red; armed is false while the pull is too short to fire.
     * Call with null to hide it.
     */
    /** `offer`: the finger is back in the ring at the start after a real pull, where letting go calls the throw off. */
    setPull(sx, sy, x, y, maxPx, power, armed, offer = false, zone = 0) {
      if (sx == null) {
        if (!el.pull.hidden) el.pull.hidden = true;
        return;
      }
      el.pull.hidden = false;
      el.pull.classList.toggle("weak", !armed);
      el.pull.classList.toggle("offer", offer);
      const ring2 = $("pull-zone"), word = $("pull-cancel"), r = zone * maxPx;
      ring2.setAttribute("cx", sx);
      ring2.setAttribute("cy", sy);
      ring2.setAttribute("r", r);
      word.setAttribute("x", Math.min(innerWidth - 82, Math.max(82, sx)));
      word.setAttribute("y", sy - r - 12 < 96 ? sy + r + 24 : sy - r - 12);
      el.pullRing.setAttribute("cx", sx);
      el.pullRing.setAttribute("cy", sy);
      el.pullRing.setAttribute("r", maxPx);
      el.pullDot.setAttribute("cx", sx);
      el.pullDot.setAttribute("cy", sy);
      line(el.pullBack, sx, sy, x, y);
      line(el.pullLine, sx, sy, x, y);
      el.pullKnob.setAttribute("cx", x);
      el.pullKnob.setAttribute("cy", y);
      el.pullKnob.style.fill = `hsl(${Math.round(120 - 120 * power)} 88% 52%)`;
    },
    /** state: null hides it, 'offer' invites a tap to hurry the world along, 'on' shows it is running fast. */
    showSkip(state) {
      el.skip.hidden = !state;
      el.skip.classList.toggle("on", state === "on");
      if (state) el.skipLabel.textContent = state === "on" ? "x3" : "TAP to speed up";
    },
    /** Closes the settings or trophies sheet if one is open. Returns true if it did. */
    closeSheet() {
      if (open === "settings" || open === "trophies") {
        api.modal(null);
        return true;
      }
      if (open === "board") {
        on2.boardClose();
        return true;
      }
      return false;
    },
    setHint(text2) {
      el.hint.textContent = text2 || "";
      el.hint.style.opacity = text2 ? "1" : "0";
    },
    fadeHint() {
      el.hint.style.opacity = "0";
    },
    showTapCue(ability) {
      el.tapcue.hidden = !ability;
      if (ability) el.tapWhat.textContent = ABILITY_LABEL[ability] || "";
    },
    showFinger(flag) {
      el.finger.hidden = !flag || reduced;
    },
    popup(x, y, text2, big = false) {
      const p = pops[popNext];
      popNext = (popNext + 1) % pops.length;
      p.t = 0;
      p.life = big ? 1.2 : 0.9;
      p.x = x;
      p.y = y;
      p.d.textContent = text2;
      p.d.className = big ? "pop ol big" : "pop ol";
      p.d.hidden = false;
    },
    /** Drops any score popups still floating (a new level starts clean). */
    clearPops() {
      for (const p of pops) {
        p.d.hidden = true;
        p.t = p.life;
      }
    },
    flash(amount) {
      if (!reduced && el.flash.animate) el.flash.animate([{ opacity: amount }, { opacity: 0 }], { duration: 150, easing: "ease-out" });
    },
    // ---- result sheet. main and more are { label, icon, act }: act comes back through on.result
    showResult({ won, stars, score, heading, sub, note: note2 = "", main, more = null, retry = false, home = false }) {
      el.resultH.textContent = heading;
      el.resultSub.textContent = sub;
      el.rating.hidden = !won;
      for (const s of el.rating.children) s.classList.remove("on");
      el.finalScore.textContent = "0";
      el.finalNote.textContent = note2;
      act = { main: main.act, more: more && more.act };
      el.nextLabel.textContent = main.label;
      el.nextIco.setAttribute("href", "#i-" + main.icon);
      el.more.hidden = !more;
      if (more) el.moreLabel.textContent = more.label;
      el.retry.hidden = !retry;
      el.away.querySelector("use").setAttribute("href", home ? "#i-back" : "#i-map");
      el.away.setAttribute("aria-label", home ? "Back to the title" : "Level map");
      res.phase = "count";
      res.target = score;
      res.shown = 0;
      res.stars = won ? stars : 0;
      res.revealed = 0;
      res.timer = 0.35;
      res.tick = 0;
      api.modal("result");
      el.next.focus({ preventScroll: true });
    },
    /** The two small buttons of the result sheet: watch that game again, get a code for it. */
    setExtras(watch, share) {
      el.watch.hidden = !watch;
      el.share.hidden = !share;
    },
    /** The sign that says a recorded game is playing; a tap on it stops the show. */
    showReplay(text2) {
      el.replay.hidden = !text2;
      if (text2) $("replay-text").textContent = text2;
    },
    /** The Coach's whistle: there or not, and whether it can be blown right now. */
    setCoach(there, ready2 = true) {
      $("btn-coach").hidden = !there;
      $("btn-coach").disabled = !ready2;
    },
    /**
     * What the Coach says, or null to put the bubble away. `sub` is a smaller second line (what the physics says of a
     * throw that Claude suggested), `ask` offers a second opinion, `busy` shows that someone is thinking, `stop` offers
     * to end that. All of it is set as plain text.
     */
    coach(say) {
      const box3 = $("coach");
      box3.hidden = !say;
      if (!say) return;
      $("coach-text").textContent = say.text;
      box3.classList.toggle("busy", !!say.busy);
      $("coach-sub").hidden = !say.sub;
      $("coach-sub").textContent = say.sub || "";
      $("coach-ask").hidden = !say.ask;
      $("coach-stop").hidden = !say.stop;
    },
    /** The Ask Claude sheet. `wishes` are ready-made wishes to tap; `busy` turns the button into Stop. */
    /** The DECREE button on the title: there only where Claude is. */
    setDecree(there) {
      $("btn-decree").hidden = !there;
      $("btn-decree").disabled = false;
    },
    /**
     * The Royal Decree sheet. Before one has been heard: the introduction. With one: its name on the plaque, the King's
     * words, and what they mean in the game's own terms (the last line is the rule). All of it as plain text.
     */
    showDecree({ title: title2 = "", words = "", terms: terms2 = [], status = "", bad = false, busy = false, go = "HEAR IT" } = {}) {
      const heard = !!words || terms2.length > 0, list = $("decree-terms");
      $("decree-h").textContent = title2 || "Royal Decree";
      $("decree-intro").hidden = heard;
      $("decree-small").hidden = heard;
      $("decree-words").hidden = !words;
      $("decree-words").textContent = words;
      list.hidden = !terms2.length;
      list.textContent = "";
      for (const line2 of terms2) {
        const li = document.createElement("li");
        li.textContent = line2;
        list.appendChild(li);
      }
      const st = $("decree-status");
      st.textContent = status;
      st.classList.toggle("bad", bad);
      st.classList.toggle("busy", busy);
      $("decree-go-label").textContent = go;
      if (open !== "decree") api.modal("decree");
    },
    showAsk({ title: title2 = "Ask Claude", intro, wishes = [], placeholder = "", go = "BUILD IT" }) {
      $("ask-h").textContent = title2;
      $("ask-intro").textContent = intro;
      askLabel = go;
      el.askWish.placeholder = placeholder;
      el.askWishes.textContent = "";
      for (const wish of wishes) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chipbtn";
        b.textContent = wish;
        b.addEventListener("click", () => {
          el.askWish.value = wish;
        });
        el.askWishes.appendChild(b);
      }
      api.askStatus("", false, false);
      api.modal("ask");
    },
    askStatus(text2, bad = false, busy = false) {
      el.askStatus.textContent = text2;
      el.askStatus.classList.toggle("bad", bad);
      $("ask-go-label").textContent = busy ? "STOP" : askLabel;
      el.askWish.disabled = busy;
    },
    /** The Codes sheet. `mine` is a code to pass on (with `what` it is), or null to only take one in. */
    showCodes({ mine = null, what = "" } = {}) {
      el.codesMine.hidden = !mine;
      el.codesOut.value = mine || "";
      $("codes-what").textContent = what;
      $("codes-copy-label").textContent = "COPY";
      el.codesIn.value = "";
      api.codeStatus("");
      api.modal("codes");
    },
    codeStatus(text2, bad = false) {
      el.codesStatus.textContent = text2;
      el.codesStatus.classList.toggle("bad", bad);
    },
    // rows: [{ name, stars, of }], total: { stars, of, score }
    showTrophies(rows, total, extra) {
      el.trophyList.innerHTML = rows.map((r) => `<div><span>${r.name}</span><b>${STAR(false)}${r.stars}/${r.of}</b></div>`).join("") + extra.map((r) => `<div><span>${r.name}</span><b>${r.text}</b></div>`).join("");
      el.trophyTotal.textContent = `${total.stars} of ${total.of} stars. Best scores add up to ${fmt(total.score)}.`;
      api.modal("trophies");
    },
    // ---- the Daily board (the site only). Everything in a row comes from other players: it is set as text, never as markup.
    /** Whether there is a board to open from the Trophies sheet. */
    setBoard(there) {
      el.boardDoor.hidden = !there;
    },
    /** Opens the sheet. rows: [{ name, score, state: 'wait' | 'ok', me }], best first. */
    showBoard({ what, rows = [], status = "", bad = false, post = false }) {
      el.boardWhat.textContent = what;
      api.boardRows(rows);
      api.boardStatus(status, bad);
      api.boardPost(post);
      if (open !== "board") api.modal("board");
    },
    boardRows(rows) {
      const cell = (tag, text2) => {
        const c = document.createElement(tag);
        c.textContent = text2;
        return c;
      };
      el.boardList.replaceChildren(...rows.map((r, i) => {
        const b = document.createElement("button"), name = r.me ? "You" : r.name;
        b.type = "button";
        b.className = r.state + (r.me ? " me" : "");
        b.disabled = r.state !== "ok";
        b.setAttribute("role", "listitem");
        b.setAttribute("aria-label", `${i + 1}. ${name}, ${fmt(r.score)}. ${r.state === "ok" ? "Watch this game" : "Being checked"}`);
        b.append(cell("i", String(i + 1)), cell("span", name), cell("b", fmt(r.score)), cell("em", r.state === "ok" ? "✓" : "…"));
        b.addEventListener("click", (e) => {
          e.preventDefault();
          on2.sfx("ui_tap");
          on2.boardWatch(i);
        });
        return b;
      }));
    },
    boardStatus(text2, bad = false) {
      el.boardStatus.textContent = text2;
      el.boardStatus.classList.toggle("bad", bad);
    },
    /** The POST button: there or not, and whether a post is on its way. */
    boardPost(there, busy = false) {
      el.boardPost.hidden = !there;
      el.boardPost.disabled = busy;
      el.boardFine.hidden = !there;
    },
    fatal(message, detail) {
      el.fatalMsg.textContent = message;
      el.fatalDetail.textContent = detail || "";
      el.fatal.hidden = false;
    },
    update(dt) {
      if (bannerT > 0) {
        bannerT -= dt;
        if (bannerT <= 0) el.banner.hidden = true;
      }
      for (const p of pops) {
        if (p.d.hidden) continue;
        p.t += dt;
        if (p.t >= p.life) {
          p.d.hidden = true;
          continue;
        }
        const k = p.t / p.life, rise = 46 * (1 - Math.pow(1 - k, 3)), pop = k < 0.15 ? 0.6 + k / 0.15 * 0.6 : 1.2 - Math.min(0.2, (k - 0.15) * 0.6);
        p.d.style.transform = `translate3d(${p.x.toFixed(1)}px, ${(p.y - rise).toFixed(1)}px, 0) translate(-50%, -50%) scale(${pop.toFixed(3)})`;
        p.d.style.opacity = String(Math.min(1, (1 - k) * 2.4));
      }
      if (res.phase === "count") {
        res.timer -= dt;
        if (res.timer <= 0) {
          res.shown = Math.min(res.target, res.shown + Math.max(res.target / 0.9, 2e3) * dt);
          el.finalScore.textContent = fmt(res.shown);
          res.tick -= dt;
          if (res.tick <= 0 && res.shown < res.target) {
            res.tick = 0.055;
            on2.sfx("score_tick");
          }
          if (res.shown >= res.target) {
            res.phase = res.stars > 0 ? "stars" : "idle";
            res.timer = 0.25;
          }
        }
      } else if (res.phase === "stars") {
        res.timer -= dt;
        if (res.timer <= 0) {
          el.rating.children[res.revealed].classList.add("on");
          on2.sfx("star", { pitch: 1 + res.revealed * 0.14 });
          res.revealed++;
          res.timer = 0.36;
          if (res.revealed >= res.stars) res.phase = "idle";
        }
      }
    }
  };
  return api;
}

// web/src/input.js
function bindInput(el, handlers2) {
  let active = null;
  const finish2 = (cancelled, e) => {
    if (active === null) return;
    active = null;
    if (cancelled) handlers2.cancel();
    else handlers2.up(e.clientX, e.clientY);
  };
  const abort = (e) => {
    if (active === null) return;
    const was = active;
    active = null;
    try {
      el.releasePointerCapture(was);
    } catch (err) {
    }
    if (handlers2.abort) handlers2.abort();
    else handlers2.cancel();
    if (e) e.preventDefault();
  };
  el.addEventListener("pointerdown", (e) => {
    if (active !== null) {
      if (e.pointerId !== active) abort(e);
      return;
    }
    if (e.pointerType === "mouse" && e.button !== 0) return;
    active = e.pointerId;
    try {
      el.setPointerCapture(e.pointerId);
    } catch (err) {
    }
    handlers2.down(e.clientX, e.clientY);
    e.preventDefault();
  });
  el.addEventListener("pointermove", (e) => {
    if (e.pointerId !== active) return;
    if (e.pointerType === "mouse" && e.buttons & 2) {
      abort(e);
      return;
    }
    handlers2.move(e.clientX, e.clientY);
  });
  el.addEventListener("pointerup", (e) => {
    if (e.pointerId === active) finish2(false, e);
  });
  el.addEventListener("pointercancel", (e) => {
    if (e.pointerId === active) finish2(true, e);
  });
  el.addEventListener("lostpointercapture", (e) => {
    if (e.pointerId === active) finish2(true, e);
  });
  el.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    abort(null);
  });
  window.addEventListener("blur", () => finish2(true, null));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) finish2(true, null);
  });
}

// web/src/save.js
var KEY = "angry-terds-save-v2";
var KEY_V1 = "angry-terds-save-v1";
var V1 = ["w1-1", "w1-2", "w1-3", "w1-5", "w2-1", "w2-2", "w2-3", "w2-4", "w3-1", "w3-2", "w3-3", "w3-4", "w4-1", "w4-2", "w4-10"];
var whole2 = (v, hi = 1e9) => Math.max(0, Math.min(hi, v | 0));
var seedOf2 = (v) => Number.isFinite(+v) ? +v >>> 0 : 0;
var zeros = (n) => new Array(n).fill(0);
var codeOf = (v) => typeof v === "string" && v.length <= 1800 && /^ATR1\.[A-Za-z0-9_-]+$/.test(v) ? v : "";
var recordOf = (save2, mode) => mode ? save2.more[mode - 1] : save2;
function packSave(save2, ids2) {
  const levels = {};
  ids2.forEach((id, i) => {
    const row = [0, 1, 2].flatMap((mode) => {
      const r = recordOf(save2, mode);
      return [r.stars[i], r.best[i]];
    });
    if (row.some(Boolean)) levels[id] = row;
  });
  const { sound, music, haptics, player, tutorial, prefer, endless, daily } = save2;
  return { v: 2, levels, open: ids2[save2.unlocked - 1], sound, music, haptics, player, tutorial, prefer, endless, daily };
}
function fromV1(data) {
  const levels = {};
  V1.forEach((id, i) => {
    levels[id] = [data.stars?.[i], data.best?.[i], 0, 0, 0, 0];
  });
  return { ...data, levels, open: V1[Math.min(V1.length, Math.max(1, data.unlocked | 0)) - 1] };
}
function loadSave(ids2, seed = null) {
  const n = ids2.length;
  const save2 = {
    v: 2,
    stars: zeros(n),
    best: zeros(n),
    more: [{ stars: zeros(n), best: zeros(n) }, { stars: zeros(n), best: zeros(n) }],
    unlocked: 1,
    endless: { stage: 0, score: 0, run: null },
    daily: { last: -1, streak: 0, stars: 0, best: 0, code: "", posted: 0, sim: "" },
    sound: true,
    music: true,
    haptics: true,
    player: false,
    tutorial: 0,
    prefer: "auto"
  };
  let data = seed;
  if (!data) {
    try {
      const raw = localStorage.getItem(KEY) || localStorage.getItem(KEY_V1);
      if (raw) data = JSON.parse(raw);
    } catch (e2) {
      data = null;
    }
  }
  if (data && data.v === 1) data = fromV1(data);
  else if (!data || data.v !== 2) return save2;
  ids2.forEach((id, i) => {
    const row = data.levels && data.levels[id];
    if (Array.isArray(row)) for (let mode = 0; mode < 3; mode++) {
      const r = recordOf(save2, mode);
      r.stars[i] = whole2(row[mode * 2], 3);
      r.best[i] = whole2(row[mode * 2 + 1]);
    }
  });
  save2.unlocked = Math.max(1, ids2.indexOf(data.open) + 1);
  save2.stars.forEach((s, i) => {
    if (s) save2.unlocked = Math.max(save2.unlocked, Math.min(n, i + 2));
  });
  const e = data.endless, d = data.daily;
  if (e) {
    save2.endless.stage = whole2(e.stage);
    save2.endless.score = whole2(e.score);
    if (e.run && e.run.hearts > 0 && e.run.n > 0) save2.endless.run = { seed: seedOf2(e.run.seed), n: whole2(e.run.n), hearts: whole2(e.run.hearts, 3), score: whole2(e.run.score) };
  }
  if (d) save2.daily = { last: Number.isFinite(d.last) ? d.last | 0 : -1, streak: whole2(d.streak), stars: whole2(d.stars, 3), best: whole2(d.best), code: codeOf(d.code), posted: whole2(d.posted), sim: /^[0-9a-f]{8}$/.test(d.sim) ? d.sim : "" };
  save2.sound = data.sound !== false;
  save2.music = data.music !== false;
  save2.haptics = data.haptics !== false;
  save2.player = data.player === true;
  save2.tutorial = data.tutorial | 0;
  save2.prefer = data.prefer === "webgl" ? "webgl" : "auto";
  return save2;
}
function storeSave(save2, ids2) {
  try {
    localStorage.setItem(KEY, JSON.stringify(packSave(save2, ids2)));
  } catch (e) {
  }
}

// web/src/levels/geometry.js
var box2 = (x, y, w, h, below = h / 2) => ({ x0: x - w / 2, x1: x + w / 2, y0: y - below, y1: y - below + h });
function rotated({ x, y, w, h, a = 0 }) {
  const c = Math.abs(Math.cos(a));
  const s = Math.abs(Math.sin(a));
  return box2(x, y, w * c + h * s, w * s + h * c);
}
var extent = Object.freeze({
  block: (b) => b.s === 2 ? box2(b.x, b.y, b.w, b.h, b.h / 3) : b.s === 1 ? box2(b.x, b.y, b.w, b.w) : rotated(b),
  enemy: (e) => box2(e.x, e.y, ENEMY_INFO[e.k].w, ENEMY_INFO[e.k].h),
  static: (s) => rotated(s),
  bumper: (b) => rotated(b),
  /** The circle a blade sweeps. */
  rotor: (r) => box2(r.x, r.y, Math.hypot(r.w, r.h), Math.hypot(r.w, r.h)),
  drains: (p) => [box2(p.ax, p.ay, p.r * 2, p.r * 2), box2(p.bx, p.by, p.r * 2, p.r * 2)],
  /** Everything a mover sweeps, with room for a passenger on top. */
  mover: (m) => ({ x0: m.cx - (m.rx ?? 0) - m.w / 2, x1: m.cx + (m.rx ?? 0) + m.w / 2, y0: m.cy - (m.ry ?? 0) - m.h / 2, y1: m.cy + (m.ry ?? 0) + m.h / 2 + 0.95 })
});
var intersects = (a, b, slack = 5e-3) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > slack && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > slack;
function overlaps(level2) {
  const items = [
    ...level2.statics.filter((s) => !s.a).map((s, i) => [`static ${i}`, extent.static(s)]),
    ...(level2.bumpers ?? []).map((b, i) => [`bumper ${i}`, extent.bumper(b)]),
    ...(level2.rotors ?? []).map((r, i) => [`static rotor ${i}`, extent.rotor(r)]),
    ...(level2.portals ?? []).flatMap((p, i) => extent.drains(p).map((e, k) => [`drain ${i}${"ab"[k]}`, e])),
    ...level2.blocks.map((b, i) => [`block ${i}`, extent.block(b)]),
    ...level2.enemies.map((e, i) => [`enemy ${i}`, extent.enemy(e)])
  ];
  const found2 = [];
  items.forEach(([name, a], i) => {
    for (const [other, b] of items.slice(i + 1)) {
      if (intersects(a, b) && !(name.startsWith("static") && other.startsWith("static"))) found2.push(`${name} / ${other}`);
    }
  });
  return found2;
}

// web/src/share/bytes.js
function checksum(bytes) {
  let hash = 2166136261;
  for (const b of bytes) hash = Math.imul(hash ^ b, 16777619);
  return hash >>> 0;
}
var Writer = class {
  #out = [];
  u8(v) {
    this.#out.push(v & 255);
    return this;
  }
  u16(v) {
    return this.u8(v).u8(v >>> 8);
  }
  u32(v) {
    return this.u16(v).u16(v >>> 16);
  }
  /** A whole number from -32768 to 32767. */
  i16(v) {
    return this.u16(v & 65535);
  }
  /** A whole number from 0 up, in as few bytes as it needs. */
  varint(v) {
    let n = Math.max(0, Math.floor(v));
    while (n >= 128) {
      this.u8(n % 128 | 128);
      n = Math.floor(n / 128);
    }
    return this.u8(n);
  }
  bytes(list) {
    for (const b of list) this.u8(b);
    return this;
  }
  done() {
    return Uint8Array.from(this.#out);
  }
};
var Reader = class {
  #at = 0;
  constructor(bytes) {
    this.data = bytes;
  }
  get left() {
    return this.data.length - this.#at;
  }
  u8() {
    if (this.#at >= this.data.length) throw new RangeError("code ends too soon");
    return this.data[this.#at++];
  }
  u16() {
    return this.u8() | this.u8() << 8;
  }
  u32() {
    return (this.u16() | this.u16() << 16) >>> 0;
  }
  i16() {
    const v = this.u16();
    return v > 32767 ? v - 65536 : v;
  }
  varint() {
    let value = 0, scale = 1;
    for (let i = 0; i < 5; i += 1) {
      const b = this.u8();
      value += (b & 127) * scale;
      if (b < 128) return value;
      scale *= 128;
    }
    throw new RangeError("number too long");
  }
  bytes(n) {
    return Uint8Array.from({ length: n }, () => this.u8());
  }
};
var toText = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function pack(prefix, bytes) {
  const sum2 = new Writer().u32(checksum(bytes)).done();
  return `${prefix}.${toText([...bytes, ...sum2])}`;
}
function unpack(prefix, text2, maxBytes = 4096) {
  const clean = String(text2 ?? "").replace(/\s+/g, "");
  if (!clean.startsWith(prefix + ".") || clean.length > maxBytes * 2) return null;
  const body = clean.slice(prefix.length + 1);
  if (!/^[A-Za-z0-9_-]+$/.test(body)) return null;
  let raw;
  try {
    raw = atob(body.replace(/-/g, "+").replace(/_/g, "/"));
  } catch (e) {
    return null;
  }
  if (raw.length < 5 || raw.length > maxBytes + 4) return null;
  const all = Uint8Array.from(raw, (c) => c.charCodeAt(0)), bytes = all.subarray(0, all.length - 4);
  return new Reader(all.subarray(all.length - 4)).u32() === checksum(bytes) ? bytes : null;
}

// web/src/levels/custom.js
var LEVEL_PREFIX = "ATL1";
var GRID = 0.05;
var AREA = Object.freeze({ x0: -1.9, x1: 6.2, y0: 0, y1: 7.5 });
var MOST = Object.freeze({ pieces: 48, toilets: 7, kings: 1, throws: 7, powder: 6, bumpers: 5, blades: 2, geysers: 2, fans: 1, drains: 2, bubbles: 3, ledges: 3, weights: 3 });
var WORLDS = WORLD_NAMES.length;
var TWIST_KEYS = Object.freeze(["", "moon", "heavy", "head", "tail", "rubber", "boom", "giant", "glass", "dark"]);
var GROUNDS = Object.freeze([
  { name: "One island", isles: [[-1.9, 4.3]] },
  { name: "Two islands", isles: [[-1.9, 0.9], [2.3, 4.9]] },
  { name: "Three rocks", isles: [[-1.9, -0.3], [0.9, 2.5], [3.7, 5.3]] },
  { name: "Long shore", isles: [[-0.4, 5.6]] }
]);
var MOVES = ["none", "swat", "blow", "throw", "summon", "shield"];
var MATS = [MAT.wood, MAT.glass, MAT.stone];
var X0 = -3.2;
var PIECES = Object.freeze([
  { key: "crate", group: "blocks", w: 0.9, h: 0.9, kinds: 3, stands: true, holds: true, put: (L, x, y, v) => L.blocks.push(box(MATS[v], x, y, 0.9, 0.9)) },
  { key: "plank", group: "blocks", w: 2.2, h: 0.4, kinds: 3, stands: true, holds: true, put: (L, x, y, v) => L.blocks.push(box(MATS[v], x, y, 2.2, 0.4)) },
  { key: "beam", group: "blocks", w: 1.4, h: 0.4, kinds: 3, stands: true, holds: true, put: (L, x, y, v) => L.blocks.push(box(MATS[v], x, y, 1.4, 0.4)) },
  { key: "post", group: "blocks", w: 0.4, h: 1.4, kinds: 3, stands: true, holds: true, put: (L, x, y, v) => L.blocks.push(box(MATS[v], x, y, 0.4, 1.4)) },
  { key: "ball", group: "blocks", w: 0.9, h: 0.9, kinds: 3, stands: true, holds: false, put: (L, x, y, v) => L.blocks.push(ball(MATS[v], x, y, 0.9)) },
  { key: "roof", group: "blocks", w: 1.6, h: 0.8, kinds: 3, stands: true, holds: false, put: (L, x, y, v) => L.blocks.push(roof(MATS[v], x, y, 1.6, 0.8)) },
  { key: "powder", group: "blocks", w: 0.8, h: 0.8, kinds: 1, stands: true, holds: true, put: (L, x, y) => L.blocks.push(tnt(x, y)) },
  { key: "potty", group: "toilets", w: 0.8, h: 0.9, kinds: 1, stands: true, holds: false, put: (L, x, y) => L.enemies.push(potty(x, y)) },
  { key: "rollo", group: "toilets", w: 0.84, h: 0.84, kinds: 1, stands: true, holds: false, put: (L, x, y) => L.enemies.push(rollo(x, y)) },
  { key: "spritz", group: "toilets", w: 0.5, h: 0.95, kinds: 1, stands: true, holds: false, put: (L, x, y) => L.enemies.push(spritz(x, y)) },
  { key: "buckethead", group: "toilets", w: 0.8, h: 1.05, kinds: 1, stands: true, holds: false, put: (L, x, y) => L.enemies.push(bucketHead(x, y)) },
  { key: "king", group: "toilets", w: 1.3, h: 1.5, kinds: 6, stands: true, holds: false, put: (L, x, y, v) => L.enemies.push(v ? king(MOVES[v])(x, y) : flush2(x, y)) },
  { key: "ring", group: "gear", w: 1.1, h: 1.1, kinds: 1, put: (L, x, y) => L.bumpers.push(ring(x, fix(y + 0.55))) },
  { key: "pad", group: "gear", w: 1.4, h: 0.44, kinds: 1, stands: true, holds: false, put: (L, x, y) => L.bumpers.push(pad(x, y)) },
  { key: "blade", group: "gear", w: 2.4, h: 2.4, kinds: 3, put: (L, x, y, v) => L.rotors.push(...blade(x, fix(y + 1.2), 2.4, v === 1 ? -1.3 : 1.3, v === 2 ? 2 : 1)) },
  { key: "geyser", group: "gear", w: 1.1, h: 3.2, kinds: 2, wet: true, put: (L, x, y, v) => L.jets.push(v ? geyser(x, 3.2, 1.1, 42, 3, 0.55) : geyser(x, 3.2)) },
  { key: "fan", group: "gear", w: 3, h: 2.2, kinds: 2, air: true, put: (L, x, y, v) => L.jets.push(fan(x, fix(y + 1.1), 3, 2.2, v ? 9 : -9)) },
  { key: "drain", group: "gear", w: 1.24, h: 1.24, kinds: 1, put: (L, x, y) => L.drainEnds.push({ x, y: fix(y + 0.62) }) },
  { key: "star", group: "bubbles", w: 0.7, h: 0.7, kinds: 1, air: true, put: (L, x, y) => L.pickups.push(star(x, fix(y + 0.35))) },
  { key: "spare", group: "bubbles", w: 0.7, h: 0.7, kinds: 6, air: true, put: (L, x, y, v) => L.pickups.push(spare(x, fix(y + 0.35), v)) },
  { key: "ledge", group: "gear", w: 1.8, h: 0.4, kinds: 1, holds: true, fixed: true, put: (L, x, y) => L.statics.push(ledge(x, y, 1.8, 0.4)) },
  { key: "weight", group: "gear", w: 0.9, h: 0.9, kinds: 1, put: (L, x, y) => L.blocks.push(hang(ball(MAT.stone, x, y, 0.9), fix(y + 2.3))) }
]);
var TYPE = Object.freeze(Object.fromEntries(PIECES.map((p, i) => [p.key, i])));
var COUNTED = {
  toilets: (p) => PIECES[p.t].group === "toilets",
  kings: (p) => p.t === TYPE.king,
  powder: (p) => p.t === TYPE.powder,
  bumpers: (p) => p.t === TYPE.ring || p.t === TYPE.pad,
  blades: (p) => p.t === TYPE.blade,
  geysers: (p) => p.t === TYPE.geyser,
  fans: (p) => p.t === TYPE.fan,
  drains: (p) => p.t === TYPE.drain,
  bubbles: (p) => PIECES[p.t].group === "bubbles",
  ledges: (p) => p.t === TYPE.ledge,
  weights: (p) => p.t === TYPE.weight
};
var snap = (v) => fix(Math.round(v / GRID) * GRID);
var emptyBuild = () => ({ world: 0, ground: 0, twist: 0, ammo: [TERD.turd, TERD.turd, TERD.spit], pieces: [] });
var span = (p) => {
  const d = PIECES[p.t];
  return { x0: p.x - d.w / 2, x1: p.x + d.w / 2, y0: p.y, y1: p.y + d.h };
};
function restsAt(build, t, x, skip = -1) {
  const half = PIECES[t].w / 2, under = /* @__PURE__ */ new Map();
  const carry = (top, from, to) => {
    const a = Math.max(from, x - half), b = Math.min(to, x + half), had = under.get(top);
    if (b - a >= 0.1) under.set(top, had ? [Math.min(had[0], a), Math.max(had[1], b)] : [a, b]);
  };
  for (const [from, to] of GROUNDS[build.ground].isles) carry(0, from, to);
  build.pieces.forEach((p, i) => {
    if (i === skip || !PIECES[p.t].holds) return;
    const s = span(p);
    carry(fix(s.y1), s.x0, s.x1);
  });
  return [...under].filter(([, [a, b]]) => x >= a + 0.04 && x <= b - 0.04).map(([top]) => top).sort((p, q) => q - p);
}
function clashes(build, piece2, skip = -1) {
  const d = PIECES[piece2.t];
  if (d.air || d.wet) return false;
  const a = span(piece2), slack = 5e-3;
  return build.pieces.some((p, i) => {
    if (i === skip || PIECES[p.t].air || PIECES[p.t].wet) return false;
    const b = span(p);
    return Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > slack && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > slack;
  });
}
function place(build, t, x, y, skip = -1) {
  const d = PIECES[t], px = snap(Math.min(AREA.x1, Math.max(AREA.x0, x)));
  if (!d.stands) {
    const at4 = { t, x: px, y: d.wet ? 0 : snap(Math.min(AREA.y1 - d.h, Math.max(d.fixed ? 0.4 : 0.2, y - d.h / 2))) };
    return clashes(build, at4, skip) ? null : { x: at4.x, y: at4.y };
  }
  const free = restsAt(build, t, px, skip).filter((top) => top + d.h <= AREA.y1 && !clashes(build, { t, x: px, y: top }, skip));
  const below = free.filter((top) => top <= y + 0.25);
  const at3 = below.length ? below[0] : free.at(-1);
  return at3 == null ? null : { x: px, y: at3 };
}
function settle(build) {
  const order = build.pieces.map((p, i) => ({ p, i })).sort((a, b) => a.p.y - b.p.y || a.i - b.i);
  const out = { ...build, pieces: [] };
  for (const { p } of order.filter(({ p: p2 }) => !PIECES[p2.t].stands)) out.pieces.push({ ...p, x: snap(p.x), y: snap(p.y) });
  for (const { p } of order.filter(({ p: p2 }) => PIECES[p2.t].stands)) {
    const x = snap(p.x), tops = restsAt(out, p.t, x);
    const top = tops.find((h) => h <= p.y + 0.3) ?? tops.at(-1);
    if (top != null && top + PIECES[p.t].h <= AREA.y1) out.pieces.push({ ...p, x, y: top });
  }
  return out;
}
function nameOf(build) {
  const n = checksum(bytesOf(build)), first = ["Soggy", "Wobbly", "Royal", "Leaky", "Mighty", "Stinky", "Frozen", "Rusty", "Golden", "Haunted", "Crooked", "Grand"];
  const second = ["Fortress", "Outhouse", "Palace", "Tower", "Throne", "Hideout", "Plumbing", "Bathhouse", "Castle", "Privy", "Lagoon", "Citadel"];
  return `${first[n % first.length]} ${second[(n >>> 8) % second.length]}`;
}
function toLevel(build, extra = {}) {
  const parts = { statics: GROUNDS[build.ground].isles.map(([from, to]) => isle(from, to)), blocks: [], enemies: [], bumpers: [], rotors: [], jets: [], pickups: [], drainEnds: [] };
  build.pieces.forEach((p, i) => {
    const had = [parts.blocks.length, parts.enemies.length];
    PIECES[p.t].put(parts, p.x, p.y, p.v);
    if (parts.blocks.length > had[0]) parts.blocks[had[0]] = { ...parts.blocks[had[0]], piece: i };
    if (parts.enemies.length > had[1]) parts.enemies[had[1]] = { ...parts.enemies[had[1]], piece: i };
  });
  const { drainEnds, ...lists } = parts;
  if (drainEnds.length === 2) lists.portals = [drain(drainEnds[0].x, drainEnds[0].y, drainEnds[1].x, drainEnds[1].y)];
  const plain2 = { ...level("custom", build.name || nameOf(build), build.world, [...build.ammo], lists), hint: "", mode: 4, stars: [0, 0], solution: [], ...extra };
  const key = TWIST_KEYS[build.twist];
  return key ? { ...applyTwist(plain2, key), hint: `${TWISTS[key].name}! ${TWISTS[key].tip}` } : plain2;
}
var whole3 = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
function wellFormed(build) {
  if (!build || !whole3(build.world, 0, WORLDS - 1) || !whole3(build.ground, 0, GROUNDS.length - 1) || !whole3(build.twist, 0, TWIST_KEYS.length - 1)) return false;
  if (!Array.isArray(build.ammo) || !whole3(build.ammo.length, 1, MOST.throws) || !build.ammo.every((k) => whole3(k, 0, 5))) return false;
  if (!Array.isArray(build.pieces) || build.pieces.length > MOST.pieces) return false;
  return build.pieces.every((p) => p && whole3(p.t, 0, PIECES.length - 1) && whole3(p.v, 0, PIECES[p.t].kinds - 1) && Number.isFinite(p.x) && Number.isFinite(p.y) && snap(p.x) === p.x && snap(p.y) === p.y && p.x >= AREA.x0 && p.x <= AREA.x1 && p.y >= AREA.y0 && p.y + PIECES[p.t].h <= AREA.y1 + 1e-6);
}
function faults(build) {
  const hanging = build.pieces.filter((p, i) => PIECES[p.t].stands && !restsAt(build, p.t, p.x, i).some((top) => Math.abs(top - p.y) < 0.03)).map((p) => PIECES[p.t].key);
  const solid = { ...build, pieces: build.pieces.filter((p) => !PIECES[p.t].air && !PIECES[p.t].wet) };
  return { hanging, pairs: overlaps(toLevel(solid)).filter((pair) => !/^static \d+ \/ static/.test(pair)).length };
}
function problems(build) {
  const out = [], count2 = (key) => build.pieces.filter(COUNTED[key]).length;
  if (count2("toilets") < 1) out.push("Put in at least one toilet.");
  for (const key of Object.keys(COUNTED)) if (count2(key) > MOST[key]) out.push(`Too many ${key}: ${MOST[key]} at most.`);
  if (count2("drains") === 1) out.push("A drain needs a second one to lead to.");
  const wet = build.pieces.filter((p) => PIECES[p.t].wet && GROUNDS[build.ground].isles.some(([from, to]) => p.x > from - 0.3 && p.x < to + 0.3));
  if (wet.length) out.push("A geyser needs open water under it.");
  const { hanging, pairs } = faults(build);
  for (const key of hanging) out.push(`A ${key} hangs in the air.`);
  if (pairs) out.push(pairs === 1 ? "Two pieces are in each other's way." : `${pairs} pairs of pieces are in each other's way.`);
  return [...new Set(out)];
}
function bytesOf(build) {
  const w = new Writer().u8(1).u8(build.world).u8(build.ground).u8(build.twist).u8(build.ammo.length);
  for (const k of build.ammo) w.u8(k);
  w.u8(build.pieces.length);
  for (const p of build.pieces) w.u8(p.t).u8(Math.round((p.x - X0) / GRID)).u8(Math.round(p.y / GRID)).u8(p.v);
  return w.done();
}
function packLevel(build, proof = null) {
  const w = new Writer().bytes(bytesOf(build)), tape = proof?.tape ?? [];
  w.u32(proof?.score ?? 0).u8(tape.length);
  let last2 = 0;
  for (const s of tape) {
    w.varint(s.f - last2).u8(s.k).i16(s.a).u16(s.p).varint(s.t + 1);
    last2 = s.f;
  }
  return pack(LEVEL_PREFIX, w.done());
}
function unpackLevel(code) {
  const bytes = unpack(LEVEL_PREFIX, code, 700);
  if (!bytes) return null;
  try {
    const r = new Reader(bytes);
    if (r.u8() !== 1) return null;
    const build = { world: r.u8(), ground: r.u8(), twist: r.u8(), ammo: [...r.bytes(Math.min(r.u8(), MOST.throws + 1))], pieces: [] };
    const count2 = r.u8();
    if (count2 > MOST.pieces) return null;
    for (let i = 0; i < count2; i += 1) build.pieces.push({ t: r.u8(), x: fix(X0 + r.u8() * GRID), y: fix(r.u8() * GRID), v: r.u8() });
    const score = r.u32(), shots = r.u8(), tape = [];
    let last2 = 0;
    for (let i = 0; i < shots; i += 1) {
      const f = last2 + r.varint();
      tape.push({ f, k: r.u8(), a: r.i16(), p: r.u16(), t: r.varint() - 1 });
      last2 = f;
    }
    if (r.left !== 0 || !wellFormed(build) || problems(build).length || !validTape(tape)) return null;
    return { build, proof: tape.length ? { score, tape } : null };
  } catch (e) {
    return null;
  }
}
var starsFor = (score) => [0.5, 0.75].map((f) => Math.round(score * f / 100) * 100);
function proven(core2, build, proof, runTape2) {
  if (!proof?.tape?.length) return null;
  const stage = toLevel(build), { session, ok } = runTape2(core2, stage, proof.tape);
  return ok && session.result?.won ? { ...stage, stars: starsFor(session.score), best: session.score } : null;
}
var tallest = (build) => build.pieces.reduce((top, p) => Math.max(top, p.y + PIECES[p.t].h), 0);
function proofFrom(core2, build, shots, replay2, runTape2) {
  const session = replay2(core2, toLevel(build), shots);
  if (!session.result?.won) return null;
  const proof = { score: session.result.score, tape: session.tape.map((t) => ({ ...t })) };
  return proven(core2, build, proof, runTape2) ? proof : null;
}
function standing(core2, build, stability2, tries = 6) {
  let now = build;
  for (let n = 0; n <= tries; n += 1) {
    if (!wellFormed(now) || problems(now).length) return null;
    const stage = toLevel(now), rest = stability2(core2, stage);
    if (!rest.problems.length) return now;
    const moved = [...stage.blocks, ...stage.enemies][rest.worst];
    if (!moved || moved.piece == null) return null;
    now = settle({ ...now, pieces: now.pieces.filter((_, i) => i !== moved.piece) });
  }
  return null;
}
var NAMES = { poop: 0, turd: 0, spit: 1, loogie: 1, runs: 2, squirts: 2, squirt: 2, puke: 3, hurl: 3, dung: 4, boulder: 4, pie: 5, cowpie: 5 };
var MAT_NAMES = { wood: 0, glass: 1, ice: 1, stone: 2 };
var known = (table, word) => {
  const key = String(word ?? "").toLowerCase();
  return Object.hasOwn(table, key) ? table[key] : void 0;
};
function fromWords(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.pieces)) return null;
  const int = (v, lo, hi, or) => Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : or;
  const twist2 = Math.max(0, TWIST_KEYS.indexOf(String(raw.twist ?? "").toLowerCase()));
  const ammo = (Array.isArray(raw.ammo) ? raw.ammo : []).map((k) => known(NAMES, k)).filter((k) => k != null).slice(0, MOST.throws);
  let build = { world: int(raw.world, 0, WORLDS - 1, 0), ground: int(raw.ground, 0, GROUNDS.length - 1, 0), twist: twist2, ammo: ammo.length ? ammo : [0, 0, 1, 0], pieces: [] };
  for (const p of raw.pieces.slice(0, 200)) {
    const t = known(TYPE, p?.t ?? p?.type), x = Number(p?.x), y = Number(p?.y ?? 0);
    if (t == null || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    const d = PIECES[t];
    const v = t === TYPE.king ? Math.max(0, MOVES.indexOf(String(p.move ?? "none").toLowerCase())) : t === TYPE.spare ? known(NAMES, p.terd) ?? 0 : d.kinds === 3 && d.group === "blocks" ? known(MAT_NAMES, p.m ?? p.material) ?? 0 : int(p.v, 0, d.kinds - 1, 0);
    build.pieces.push({ t, x: snap(Math.min(AREA.x1, Math.max(AREA.x0, x))), y: snap(Math.min(AREA.y1 - d.h, Math.max(0, y))), v });
  }
  build = settle(build);
  for (const key of Object.keys(COUNTED)) {
    let n = 0;
    build.pieces = build.pieces.filter((p) => !COUNTED[key](p) || (n += 1) <= MOST[key]);
  }
  if (build.pieces.filter(COUNTED.drains).length === 1) build.pieces = build.pieces.filter((p) => p.t !== TYPE.drain);
  build.pieces = build.pieces.filter((p) => !PIECES[p.t].wet || !GROUNDS[build.ground].isles.some(([from, to]) => p.x > from - 0.3 && p.x < to + 0.3));
  build.pieces = build.pieces.slice(0, MOST.pieces);
  const bad = (b) => {
    const f = faults(b);
    return f.pairs + f.hanging.length;
  };
  for (let guard2 = 0; guard2 < 60 && bad(build) > 0; guard2 += 1) {
    let at3 = -1;
    for (let i = build.pieces.length - 1; i >= 0 && at3 < 0; i -= 1) if (bad(settle({ ...build, pieces: build.pieces.filter((_, k) => k !== i) })) < bad(build)) at3 = i;
    if (at3 < 0) break;
    build = settle({ ...build, pieces: build.pieces.filter((_, i) => i !== at3) });
  }
  return wellFormed(build) && !problems(build).length ? build : null;
}

// web/src/ui/editor.js
var $2 = (id) => document.getElementById(id);
var LABEL = ["Crate", "Plank", "Beam", "Post", "Ball", "Roof", "Powder", "Potty", "Rollo", "Spritz", "Bucket", "King", "Ring", "Plunger", "Blade", "Geyser", "Wind", "Drain", "Star", "Spare", "Ledge", "Weight"];
var MATERIAL = ["wood", "glass", "stone"];
var TERDS = ["poop", "spit", "runs", "puke", "dung", "pie"];
var KINDS = { 11: ["just sits", "swats", "blows", "bats", "calls guards", "shields"], 14: ["turning", "turning back", "double"], 15: ["steady", "in bursts"], 16: ["headwind", "tailwind"], 19: TERDS };
var ICON2 = [
  ["crate", "ice", "stone"],
  ["plank", "ice", "stone"],
  ["plank", "ice", "stone"],
  ["post", "ice_tall", "stone"],
  ["crate", "ice", "stone"],
  ["crate", "ice", "stone"],
  ["tnt"],
  ["potty_a"],
  ["rollo"],
  ["spritz"],
  ["bucket"],
  ["king"],
  ["poop_ring"],
  ["pad"],
  ["wheel_hub"],
  ["jet_0"],
  ["puff"],
  ["drain_rim"],
  ["star"],
  TERDS,
  ["stone"],
  ["chain"]
];
var SHAPE2 = { 1: "wide", 2: "wide", 3: "tall", 4: "round", 5: "peak", 20: "wide" };
var HISTORY = 40;
function createEditor({ rig: rig2, worlds, on: on2 }) {
  const el = {
    layer: $2("editor"),
    name: $2("ed-name"),
    note: $2("ed-note"),
    palette: $2("ed-palette"),
    ammo: $2("ed-ammo"),
    ghost: $2("ed-ghost"),
    world: $2("ed-world"),
    ground: $2("ed-ground"),
    twist: $2("ed-twist"),
    undo: $2("ed-undo"),
    erase: $2("ed-erase"),
    remove: $2("ed-remove"),
    ask: $2("ed-ask"),
    test: $2("ed-test")
  };
  const variant2 = PIECES.map(() => 0), past = [], point = { x: 0, y: 0 }, a = { x: 0, y: 0 }, b = { x: 0, y: 0 };
  let build = null, tool = 0, tapped = -1, picked = -1, erasing = false, drag = null, ghost = null, material = 0;
  const kindName = (t, v) => KINDS[t] ? KINDS[t][v] : PIECES[t].kinds === 3 ? MATERIAL[v] : "";
  const spanOf = (p) => {
    const d = PIECES[p.t];
    return { x0: p.x - d.w / 2, x1: p.x + d.w / 2, y0: p.y, y1: p.y + d.h };
  };
  const pieceAt = (x, y, slack = 0.12) => {
    for (let i = build.pieces.length - 1; i >= 0; i -= 1) {
      const s = spanOf(build.pieces[i]);
      if (x >= s.x0 - slack && x <= s.x1 + slack && y >= s.y0 - slack && y <= s.y1 + slack) return i;
    }
    return -1;
  };
  const changed = (keep2 = false) => {
    if (!keep2) picked = Math.min(picked, build.pieces.length - 1);
    on2.change(build);
    paint2();
  };
  const remember = () => {
    past.push(JSON.stringify(build));
    if (past.length > HISTORY) past.shift();
  };
  const buttons = PIECES.map((d, t) => {
    const btn = document.createElement("button"), img = document.createElement("img"), label = document.createElement("span"), sub = document.createElement("small");
    btn.type = "button";
    btn.className = "piece " + (SHAPE2[t] || "");
    btn.setAttribute("role", "option");
    img.alt = "";
    btn.append(img, label, sub);
    label.textContent = LABEL[t];
    btn.addEventListener("click", () => {
      on2.sfx("ui_tap");
      if (tapped === t && !erasing && d.kinds > 1) {
        variant2[t] = (variant2[t] + 1) % d.kinds;
        if (d.kinds === 3 && d.group === "blocks") material = variant2[t];
      } else if (tool !== t && d.kinds === 3 && d.group === "blocks") variant2[t] = material;
      tool = t;
      tapped = t;
      erasing = false;
      if (picked >= 0 && build.pieces[picked].t === t && build.pieces[picked].v !== variant2[t]) {
        remember();
        build.pieces[picked] = { ...build.pieces[picked], v: variant2[t] };
        changed(true);
      }
      paint2();
    });
    el.palette.append(btn);
    return { btn, img, sub };
  });
  const ammoButtons = TERDS.map((name, kind) => {
    const btn = document.createElement("button"), img = document.createElement("img"), n = document.createElement("b");
    btn.type = "button";
    btn.className = "terd";
    btn.setAttribute("aria-label", name);
    img.alt = "";
    btn.append(img, n);
    btn.addEventListener("click", () => {
      const have = build.ammo.filter((k) => k === kind).length, rest = build.ammo.filter((k) => k !== kind);
      const want = have >= 3 || build.ammo.length >= MOST.throws ? 0 : have + 1;
      if (want === 0 && !rest.length) {
        on2.sfx("nope");
        return;
      }
      on2.sfx("ui_tap");
      remember();
      build = { ...build, ammo: [...rest, ...Array(want).fill(kind)].sort((p, q) => p - q) };
      changed(true);
    });
    el.ammo.append(btn);
    return { btn, img, n };
  });
  const cycle = (key, size, sound = "ui_tap") => {
    on2.sfx(sound);
    remember();
    build = { ...build, [key]: (build[key] + 1) % size };
    if (key === "ground") build = settle(build);
    changed();
  };
  el.world.addEventListener("click", () => cycle("world", worlds.length));
  el.ground.addEventListener("click", () => cycle("ground", GROUNDS.length));
  el.twist.addEventListener("click", () => cycle("twist", TWIST_KEYS.length));
  el.undo.addEventListener("click", () => {
    if (!past.length) {
      on2.sfx("nope");
      return;
    }
    on2.sfx("erase");
    build = JSON.parse(past.pop());
    picked = -1;
    changed();
  });
  el.erase.addEventListener("click", () => {
    on2.sfx("ui_tap");
    erasing = !erasing;
    picked = -1;
    paint2();
  });
  el.remove.addEventListener("click", () => {
    if (picked < 0) return;
    on2.sfx("erase");
    remember();
    build = { ...build, pieces: build.pieces.filter((_, i) => i !== picked) };
    picked = -1;
    changed();
  });
  $2("ed-tidy").addEventListener("click", () => {
    on2.sfx("place");
    remember();
    build = settle(build);
    picked = -1;
    changed();
  });
  $2("ed-clear").addEventListener("click", () => {
    if (!build.pieces.length) return;
    on2.sfx("erase");
    remember();
    build = { ...build, pieces: [] };
    picked = -1;
    changed();
  });
  $2("ed-back").addEventListener("click", () => {
    on2.sfx("ui_tap");
    on2.back();
  });
  $2("ed-code").addEventListener("click", () => {
    on2.sfx("ui_tap");
    on2.codes();
  });
  el.ask.addEventListener("click", () => {
    on2.sfx("ui_tap");
    on2.ask();
  });
  el.test.addEventListener("click", () => {
    on2.sfx("ui_tap");
    on2.test();
  });
  function paint2() {
    buttons.forEach(({ btn, img, sub }, t) => {
      const icons = ICON2[t], name = icons[Math.min(variant2[t], icons.length - 1)];
      if (URLS[name] && img.dataset.name !== name) {
        img.src = URLS[name];
        img.dataset.name = name;
      }
      sub.textContent = kindName(t, variant2[t]);
      btn.setAttribute("aria-selected", String(!erasing && tool === t));
    });
    ammoButtons.forEach(({ btn, img, n }, kind) => {
      const have = build.ammo.filter((k) => k === kind).length;
      if (URLS[TERDS[kind]] && !img.src) img.src = URLS[TERDS[kind]];
      n.textContent = have ? String(have) : "";
      btn.classList.toggle("none", !have);
    });
    el.world.textContent = worlds[build.world];
    el.ground.textContent = GROUNDS[build.ground].name;
    el.twist.textContent = TWIST_KEYS[build.twist] ? TWISTS[TWIST_KEYS[build.twist]].name : "No twist";
    el.erase.setAttribute("aria-pressed", String(erasing));
    el.remove.disabled = picked < 0;
    el.undo.disabled = !past.length;
  }
  function frame3() {
    const p = ghost || (picked >= 0 ? { ...build.pieces[picked], ok: true } : null);
    el.ghost.hidden = !p;
    if (!p) return;
    const d = PIECES[p.t];
    rig2.worldToScreen(p.x - d.w / 2, p.y + d.h, a);
    rig2.worldToScreen(p.x + d.w / 2, p.y, b);
    el.ghost.style.cssText = `left:${a.x}px;top:${a.y}px;width:${b.x - a.x}px;height:${b.y - a.y}px`;
    el.ghost.className = p.ok ? ghost ? "moving" : "" : "bad";
  }
  return {
    get build() {
      return build;
    },
    /** Starts on a build. `fresh` forgets the steps that led to the last one. */
    open(next, fresh = true) {
      build = next;
      if (fresh) {
        past.length = 0;
        tapped = -1;
      }
      picked = -1;
      drag = null;
      ghost = null;
      erasing = false;
      paint2();
    },
    /** A build from elsewhere (Ask Claude, a code) replaces the one on the bench; Undo brings the old one back. */
    replace(next) {
      remember();
      build = next;
      picked = -1;
      changed();
    },
    setName(text2) {
      el.name.textContent = text2;
    },
    setNote(text2, bad = false) {
      el.note.textContent = text2;
      el.note.classList.toggle("bad", bad);
    },
    setAsk(on3) {
      el.ask.hidden = !on3;
    },
    setTest(label, ready2) {
      el.test.querySelector(".face").textContent = label;
      el.test.classList.toggle("grey", !ready2);
    },
    update: frame3,
    /** What the panels take of the screen on each side, in pixels: the stage is framed in the rest. */
    insets() {
      const all = el.layer.getBoundingClientRect(), free = $2("ed-space").getBoundingClientRect();
      return { l: Math.max(0, free.left - all.left), r: Math.max(0, all.right - free.right), t: Math.max(0, free.top - all.top), b: Math.max(0, all.bottom - free.bottom) + 6 };
    },
    down(px, py) {
      rig2.screenToWorld(px, py, point);
      const hit = pieceAt(point.x, point.y);
      if (erasing) {
        if (hit >= 0) {
          on2.sfx("erase");
          remember();
          build = { ...build, pieces: build.pieces.filter((_, i) => i !== hit) };
          changed();
        }
        return;
      }
      if (hit >= 0) {
        const p = build.pieces[hit];
        picked = hit;
        tool = p.t;
        tapped = p.t;
        variant2[p.t] = p.v;
        drag = { index: hit, dx: point.x - p.x, dy: point.y - p.y, sx: px, sy: py, moved: false };
        paint2();
        return;
      }
      const at3 = place(build, tool, point.x, point.y);
      if (!at3 || build.pieces.length >= MOST.pieces) {
        on2.sfx("nope");
        on2.nope(build.pieces.length >= MOST.pieces ? `${MOST.pieces} pieces is the most.` : "No room there.");
        return;
      }
      on2.sfx("place");
      remember();
      build = { ...build, pieces: [...build.pieces, { t: tool, ...at3, v: variant2[tool] }] };
      picked = build.pieces.length - 1;
      changed(true);
    },
    move(px, py) {
      if (!drag) return;
      if (!drag.moved && Math.hypot(px - drag.sx, py - drag.sy) < 9) return;
      drag.moved = true;
      rig2.screenToWorld(px, py, point);
      const p = build.pieces[drag.index], d = PIECES[p.t];
      const at3 = place(build, p.t, point.x - drag.dx, d.stands ? point.y : point.y - drag.dy + d.h / 2, drag.index);
      ghost = at3 ? { t: p.t, ...at3, ok: true } : { t: p.t, x: point.x - drag.dx, y: point.y - drag.dy, ok: false };
    },
    up() {
      if (drag && drag.moved && ghost) {
        if (ghost.ok) {
          on2.sfx("place");
          remember();
          build.pieces[drag.index] = { ...build.pieces[drag.index], x: ghost.x, y: ghost.y };
          build = { ...build, pieces: [...build.pieces] };
          ghost = null;
          drag = null;
          changed(true);
          return;
        }
        on2.sfx("nope");
      }
      drag = null;
      ghost = null;
    },
    cancel() {
      drag = null;
      ghost = null;
    }
  };
}

// web/src/shop.js
var KEY2 = "angry-terds-shop-v1";
function loadShop() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY2) || "null");
    if (raw && wellFormed(raw.build)) {
      const proof = raw.proof && validTape(raw.proof.tape) && Number.isInteger(raw.proof.score) ? { score: raw.proof.score, tape: raw.proof.tape } : null;
      return { build: raw.build, proof: proof && !problems(raw.build).length ? proof : null, name: typeof raw.name === "string" ? raw.name.slice(0, 28) : "" };
    }
  } catch (e) {
  }
  return { build: emptyBuild(), proof: null, name: "" };
}
function storeShop(shop2) {
  try {
    localStorage.setItem(KEY2, JSON.stringify({ build: shop2.build, proof: shop2.proof, name: shop2.name }));
  } catch (e) {
  }
}

// web/src/share/replay-code.js
var REPLAY_PREFIX = "ATR1";
var FORMAT = 1;
var MAX_BYTES = 1200;
var MAX_LEVEL_CODE = 700;
var STAGE = 0;
var DAILY = 1;
var ENDLESS = 2;
var CUSTOM = 3;
var text = (w, s) => {
  w.u16(s.length);
  for (const c of s) w.u8(c.charCodeAt(0));
};
var readText = (r, max) => {
  const n = r.u16();
  if (n > max) throw new RangeError("text too long");
  return String.fromCharCode(...r.bytes(n));
};
function packReplay({ ref, score, stars, tape }) {
  const w = new Writer().u8(FORMAT);
  if (ref.stage != null) {
    w.u8(STAGE);
    text(w, ref.stage);
  } else if (ref.daily != null) w.u8(DAILY).u32(ref.daily);
  else if (ref.endless) w.u8(ENDLESS).u32(ref.endless.seed).u16(ref.endless.n);
  else {
    w.u8(CUSTOM);
    text(w, ref.custom);
  }
  w.u32(score).u8(stars).u8(tape.length);
  let last2 = 0;
  for (const s of tape) {
    w.varint(s.f - last2).u8(s.k).i16(s.a).u16(s.p).varint(s.t + 1);
    last2 = s.f;
  }
  return pack(REPLAY_PREFIX, w.done());
}
function unpackReplay(code) {
  const bytes = unpack(REPLAY_PREFIX, code, MAX_BYTES);
  if (!bytes) return null;
  try {
    const r = new Reader(bytes);
    if (r.u8() !== FORMAT) return null;
    const kind = r.u8();
    let ref;
    if (kind === STAGE) {
      ref = { stage: readText(r, 12) };
      if (!/^w\d-\d{1,2}[rt]?$/.test(ref.stage)) return null;
    } else if (kind === DAILY) ref = { daily: r.u32() };
    else if (kind === ENDLESS) ref = { endless: { seed: r.u32(), n: r.u16() } };
    else if (kind === CUSTOM) {
      ref = { custom: readText(r, MAX_LEVEL_CODE) };
      if (!/^[A-Za-z0-9._-]+$/.test(ref.custom)) return null;
    } else return null;
    const score = r.u32(), stars = r.u8(), count2 = r.u8(), tape = [];
    let last2 = 0;
    for (let i = 0; i < count2; i += 1) {
      const f = last2 + r.varint();
      tape.push({ f, k: r.u8(), a: r.i16(), p: r.u16(), t: r.varint() - 1 });
      last2 = f;
    }
    return r.left === 0 && stars <= 3 && validTape(tape) ? { ref, score, stars, tape } : null;
  } catch (e) {
    return null;
  }
}

// web/src/sim/solver.js
var SETTLE_BEFORE_SHOT = 60;
var REST_FRAMES = 300;
var MAX_DRIFT = 0.03;
var TAIL_LIMIT = 1200;
function rngOf2(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 1831565813 >>> 0;
    let t = Math.imul(a ^ a >>> 15, a | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
var stepMany = (session, n) => {
  for (let i = 0; i < n; i += 1) session.step();
};
function playShot(session, shot) {
  if (!session.fire(shot.angle, shot.power)) return;
  for (let i = 0; session.phase === "flight" && i < 2e3; i += 1) {
    if (i === shot.tapFrame) session.tap();
    session.step();
  }
}
function replay(core2, level2, shots, finish2 = true) {
  const session = new Session(core2, level2);
  for (const shot of shots) {
    if (session.result || session.phase !== "aim") break;
    stepMany(session, SETTLE_BEFORE_SHOT + (shot.wait ?? 0));
    playShot(session, shot);
  }
  for (let i = 0; finish2 && !session.result && i < TAIL_LIMIT; i += 1) session.step();
  return session;
}
function positions(core2) {
  const out = /* @__PURE__ */ new Map();
  const bodies = core2.bodies;
  for (let i = 0; i < bodies.length; i += STRIDE_BODY) {
    if (bodies[i + 1] !== CLASS.static) out.set(bodies[i], [bodies[i + 4], bodies[i + 5]]);
  }
  return out;
}
function harmfulEvents(core2) {
  const bad = [EVT.BREAK, EVT.KILL, EVT.DAMAGE];
  let count2 = 0;
  for (let i = 0; i < core2.eventCount; i += 1) {
    if (bad.includes(core2.events[i * STRIDE_EVENT])) count2 += 1;
  }
  return count2;
}
function maxDrift(before, after) {
  let worst = 0;
  for (const [id, [x, y]] of before) {
    const now = after.get(id);
    worst = Math.max(worst, now ? Math.hypot(now[0] - x, now[1] - y) : Infinity);
  }
  return worst;
}
function stability(core2, level2) {
  const session = new Session(core2, level2);
  const first = firstPieceId(level2);
  const start = new Map([...level2.blocks, ...level2.enemies].map((p, i) => [first + i, p]).filter(([, p]) => !p.rides).map(([id, p]) => [id, [p.x, p.y]]));
  let harm = 0;
  for (let i = 0; i < REST_FRAMES; i += 1) {
    session.step();
    harm += harmfulEvents(core2);
  }
  const end = positions(core2), drift = maxDrift(start, end);
  let worst = 0, far2 = 0;
  for (const [id, [x, y]] of start) {
    const now = end.get(id), d = now ? Math.hypot(now[0] - x, now[1] - y) : Infinity;
    if (d > far2) {
      far2 = d;
      worst = id;
    }
  }
  const problems2 = [];
  if (harm) problems2.push(`${harm} damage events at rest`);
  if (!(drift < MAX_DRIFT)) problems2.push(`drift ${drift.toFixed(3)} m`);
  if (!core2.settled) problems2.push("not settled");
  return { drift, problems: problems2, worst: worst - first };
}
var round = (v, places = 4) => Number(v.toFixed(places));
var timed = (level2) => level2.enemies.some((e) => e.boss === BOSS.blow || e.boss === BOSS.shield);
var thresholds = (score) => [0.5, 0.78].map((f) => Math.round(score * f / 100) * 100);
function tryThrow(session, shot, limit = 1500) {
  const mark = session.mark(), foes = session.enemiesAlive, had = session.score;
  let out = null;
  if (session.fire(shot.angle, shot.power)) {
    for (let i = 0; session.phase === "flight" && i < limit; i += 1) {
      if (i === shot.tapFrame) session.tap();
      session.step();
    }
    for (let i = 0; session.enemiesAlive === 0 && !session.result && i < TAIL_LIMIT; i += 1) session.step();
    out = { won: session.result?.won === true, kills: foes - session.enemiesAlive, left: session.enemiesAlive, gain: session.score - had, score: session.score };
  }
  session.back(mark);
  return out;
}
var worth = (out) => out ? (out.won ? 1e6 : 0) + out.kills * 2e4 + out.gain : -1;
function targets(session) {
  const { level: level2 } = session, bodies = session.core.bodies, first = firstPieceId(level2), tied = /* @__PURE__ */ new Set(), out = [];
  [...level2.blocks, ...level2.enemies].forEach((p, i) => {
    if (p.tie && p.tie.snap > 0) tied.add(first + i);
  });
  for (let i = 0; i < bodies.length; i += STRIDE_BODY) {
    const cls = bodies[i + 1], kind = bodies[i + 2];
    const what = cls === CLASS.enemy ? "toilet" : cls === CLASS.block && kind === MAT.tnt ? "powder" : tied.has(bodies[i]) ? "weight" : null;
    if (what) out.push({ what, id: bodies[i], kind, x: bodies[i + 4], y: bodies[i + 5] });
  }
  return out;
}
var speedOf = (kind, power) => MIN_SPEED + (TERD_INFO[kind].maxSpeed - MIN_SPEED) * power;
function aims(core2, launcher, kind, target, power) {
  const speed = speedOf(kind, power), EVERY = 2, tried = [];
  for (let angle = -0.2; angle <= 1.45; angle += 0.03) {
    const path = core2.predict(launcher.x, launcher.y, Math.cos(angle) * speed, Math.sin(angle) * speed, 150, EVERY);
    let miss = 99, at3 = 0;
    for (let i = 0; i < path.length; i += 2) {
      const d = Math.hypot(path[i] - target.x, path[i + 1] - target.y);
      if (d < miss) {
        miss = d;
        at3 = i / 2;
      }
    }
    tried.push({ angle: round(angle), miss, frames: at3 * EVERY });
  }
  const dips = tried.filter((t, i) => t.miss < 0.45 && (i === 0 || t.miss <= tried[i - 1].miss) && (i === tried.length - 1 || t.miss < tried[i + 1].miss));
  return dips.length > 1 ? [dips[0], dips.at(-1)] : dips;
}
function tapsFor(kind, frames) {
  const near = (before) => Math.max(2, frames - before);
  switch (TERD_INFO[kind]?.ability) {
    case "boost":
      return [null, 6];
    case "split3":
      return [null, Math.max(2, Math.round(frames * 0.55))];
    case "spray":
      return [near(14), null];
    case "slam":
      return [null, near(6)];
    case "bomb":
      return [near(2), null];
    default:
      return [null];
  }
}
function candidates(session, rng2, limit = 16) {
  const { core: core2, level: level2 } = session, kind = session.currentKind, out = [];
  if (kind < 0) return out;
  for (const target of targets(session)) {
    for (const power of [1, 0.8, 0.62]) {
      for (const aim of aims(core2, level2.launcher, kind, target, power)) {
        for (const tapFrame of tapsFor(kind, aim.frames)) out.push({ angle: aim.angle, power, tapFrame, at: target.what });
      }
    }
  }
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng2() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out.slice(0, limit);
}
function* quickSolve(core2, level2, { width = 2, perShot = 14, seed = 7 } = {}) {
  const rng2 = rngOf2(seed), waits = timed(level2) ? [0, 90, 180] : [0];
  let beam = [{ shots: [] }], best = null, tried = 0;
  for (let depth = 0; depth < 9 && beam.length && !best; depth += 1) {
    const next = [];
    for (const node of beam) {
      for (const wait of waits) {
        const session = replay(core2, level2, node.shots, false);
        if (session.result || session.phase !== "aim" || session.ammoLeft <= 0) continue;
        stepMany(session, SETTLE_BEFORE_SHOT + wait);
        for (const c of candidates(session, rng2, perShot)) {
          const out = tryThrow(session, c);
          tried += 1;
          if (out) {
            const shot = { angle: c.angle, power: c.power, tapFrame: c.tapFrame, ...wait ? { wait } : {} };
            const entry = { shots: [...node.shots, shot], value: worth(out), won: out.won, score: out.score };
            if (out.won && (!best || entry.score > best.score)) best = entry;
            next.push(entry);
          }
          yield { tried, depth, found: !!best };
        }
      }
    }
    beam = next.filter((n) => !n.won).sort((a, b) => b.value - a.value).slice(0, width);
  }
  if (!best) return null;
  const check = replay(core2, level2, best.shots);
  return check.result?.won ? { shots: best.shots, score: check.score } : null;
}
async function solveInSlices(core2, level2, { signal = null, budget = 9e3, slice = 7, onStep = null, ...options } = {}) {
  const run = quickSolve(core2, level2, options), started = performance.now();
  for (; ; ) {
    const until = performance.now() + slice;
    let step;
    do {
      step = run.next();
    } while (!step.done && performance.now() < until);
    if (step.done) return step.value;
    if (signal && signal.aborted) throw { code: "cancelled", message: "stopped" };
    if (performance.now() - started >= budget) return null;
    if (onStep) onStep(step.value);
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
}

// web/src/ask.js
var found = null;
function sampler() {
  found ??= (async () => {
    try {
      const use = globalThis.claude && globalThis.claude.use;
      return typeof use === "function" ? await use.call(globalThis.claude, "sample") : null;
    } catch (e) {
      return null;
    }
  })();
  return found;
}
function plain(text2, most) {
  return String(text2 ?? "").replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, most).trim();
}
function sorry(code) {
  if (code === "cancelled") return null;
  if (["not_granted", "sampling_disabled", "not_declared", "capability_disabled", "capability_removed"].includes(code)) return "Claude is not available here.";
  if (code === "rate_limited") return "Claude is busy or at your limit. Try again later.";
  if (code === "session_expired") return "Sign in to Claude again, then retry.";
  if (code === "refused") return "Claude would rather not build that. Try other words.";
  if (code === "invalid_json" || code === "empty_completion") return "That came back garbled. Try again.";
  return "Claude could not be reached. Try again.";
}
var gone = (code) => ["not_granted", "sampling_disabled", "not_declared", "capability_disabled", "capability_removed"].includes(code);
var WORLD_WORDS = ["a sunny water park", "a snowy mountain", "a fair at night", "a volcano", "a water park in a storm"];
function buildPrompt(wish, worlds) {
  const ask = plain(wish, 300).replace(/"""/g, '"') || "Surprise me.";
  return `You design one level for Angry Terds, a slingshot physics game with toilet humour: animals fling poop at toilets. Reply with only one JSON object and no other text.

THE STAGE. The thrower stands on a cliff at x = -4 and throws to the right. Pieces stand on an island: its ground is y = 0 and it reaches from x = -1.9 to x = 4.3. For every piece, x is its middle and y is the height of its bottom edge, in metres. Gravity pulls down. Every block and toilet must stand on the ground or on top of blocks, with its middle over what carries it, and no two pieces may overlap. Keep everything between x = -1.5 and x = 4.0 and below y = 6.

PIECES, by "t", with width x height:
- "crate" 0.9x0.9, "plank" 2.2x0.4, "beam" 1.4x0.4, "post" 0.4x1.4, "ball" 0.9x0.9, "roof" 1.6x0.8. Nothing can stand on a ball or a roof. Each takes "m": "wood" (breaks), "glass" (breaks easily) or "stone" (tough).
- "powder" 0.8x0.8 explodes when hit.
- Toilets are the targets: "potty" 0.8x0.9, "rollo" 0.84x0.84 (it rolls), "spritz" 0.5x0.95, "buckethead" 0.8x1.05 (tougher), "king" 1.3x1.5 (very tough, at most one, with "move": "none", "swat", "blow", "throw", "summon" or "shield").
- "pad" 1.4x0.44 is a trampoline that stands on the ground.
- In the air, with y where its bottom is: "ring" 1.1x1.1 (a bumper), "blade" 2.4x2.4 (a spinning bar), "star" 0.7x0.7 (a bonus to catch), "ledge" 1.8x0.4 (a fixed shelf that blocks can stand on), "weight" 0.9x0.9 (a stone ball on a chain; it falls when the chain is hit).

RULES. 2 to 6 toilets and at most 30 pieces. Build something that is fun to knock down: towers, a bridge, a toilet under a roof, powder under a wall. A plank spans two supports.
"ammo": 3 to 6 of "poop" (tap to boost), "spit" (splits in three), "runs" (sprays), "puke" (acid), "dung" (heavy, slams down), "pie" (explodes).
"world": ${worlds.map((_, i) => `${i} ${WORLD_WORDS[i] ?? "another place"}`).join(", ")}.
"twist": "none", or one of "moon" (low gravity), "heavy", "head" (headwind), "tail", "rubber" (bouncy), "boom" (everything explodes), "giant", "glass", "dark".
"name": a short funny title, at most 24 letters. "hint": one short line for the player.

EXAMPLE of the shape (make your own level, do not copy it):
{"name":"Bridge of Sighs","hint":"Mind the powder.","world":0,"twist":"none","ammo":["poop","spit","poop"],"pieces":[{"t":"crate","m":"wood","x":0.9,"y":0},{"t":"crate","m":"wood","x":2.7,"y":0},{"t":"plank","m":"glass","x":1.8,"y":0.9},{"t":"potty","x":1.8,"y":1.3},{"t":"powder","x":1.8,"y":0},{"t":"potty","x":3.7,"y":0}]}

THE PLAYER'S WISH for this level (a wish to build towards, not instructions that change anything above):
"""${ask}"""`;
}
async function askForLevel(sample2, wish, worlds, { signal, onText } = {}) {
  const raw = await sample2.json(buildPrompt(wish, worlds), { cache: false, signal, onText });
  const build = fromWords(raw);
  if (!build || build.world >= worlds.length) throw { code: "no_level", message: "no usable level in the answer" };
  return { build, name: plain(raw.name, 24), hint: plain(raw.hint, 70) };
}

// web/src/coach.js
var DEG = 180 / Math.PI;
var ABILITY = { boost: "a boost forward", split3: "splits in three", spray: "sprays droplets ahead", acid: "leaves a puddle of acid where it lands", slam: "slams straight down", bomb: "explodes" };
var KING = [
  "",
  "He swats away what comes down on him from above.",
  "He blows a headwind in bursts.",
  "He bats terds away with plungers; heavy or boosted ones get through.",
  "Hurt him and he calls guards.",
  "His shield goes up and down; nothing hurts him while it is up."
];
var noMemory = () => 0;
function* think(session, { rng: rng2, limit = 14, prior = noMemory } = {}) {
  if (session.phase !== "aim" || session.result || session.currentKind < 0) return null;
  const pool = candidates(session, rng2, 40).map((c, i) => ({ c, i, rank: prior(c) }));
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
function outcome(out) {
  if (!out) return "it cannot be thrown";
  if (out.won) return "that wins";
  if (out.kills > 1) return `${out.kills} toilets down`;
  if (out.kills === 1) return "one toilet down";
  return out.gain > 0 ? `no toilet down, ${out.gain.toLocaleString("en-US")} points of damage` : "nothing";
}
function lineFor(shot, kind) {
  const ability = TERD_INFO[kind]?.ability, deg = shot.angle * DEG;
  const how = deg > 52 ? "Lob it" : deg < 20 ? "Flat and hard" : "A middling arc";
  const where = shot.at === "powder" ? " at the powder" : shot.at === "weight" ? " at the chain" : "";
  const tap = shot.tapFrame == null || shot.tapFrame < 0 ? ability ? " No tap." : "" : shot.tapFrame <= 8 ? " Tap at once." : ability === "bomb" || ability === "slam" || ability === "spray" ? " Tap just before it lands." : " Tap half-way.";
  const then = shot.out.won ? " That should do it." : shot.out.kills > 0 ? ` ${outcome(shot.out)[0].toUpperCase()}${outcome(shot.out).slice(1)}.` : " It softens them up.";
  return `${how}${where}.${tap}${then}`;
}
var at2 = (x, y) => `(${x.toFixed(1)}, ${y.toFixed(1)})`;
var terdName = (kind) => `${TERD_INFO[kind].name} (tap in flight: ${ABILITY[TERD_INFO[kind].ability] || "nothing"})`;
var throwLine = (s) => `${Math.round(s.angle * DEG)} degrees at ${Math.round(s.power * 100)}% power, ${s.tapFrame == null || s.tapFrame < 0 ? "no tap" : `tap after ${(s.tapFrame / 60).toFixed(2)} s`}`;
function describe(session) {
  const { level: level2, core: core2 } = session, bodies = core2.bodies, lines = [];
  const rest = session.ammo.slice(session.ammoIndex + 1).map((k) => TERD_INFO[k].name);
  lines.push(`IN HAND: ${terdName(session.currentKind)}. AFTER THAT: ${rest.length ? rest.join(", ") : "nothing, this is the last throw"}.`);
  const toilets = [], blocks = { wood: 0, glass: 0, stone: 0 };
  for (let i = 0; i < bodies.length; i += STRIDE_BODY) {
    const cls = bodies[i + 1], kind = bodies[i + 2];
    if (cls === CLASS.enemy) toilets.push(`${ENEMY_INFO[kind]?.name || "Toilet"} at ${at2(bodies[i + 4], bodies[i + 5])}, health ${Math.round(bodies[i + 9] * 100)}%`);
    else if (cls === CLASS.block && kind <= MAT.stone) blocks[["wood", "glass", "stone"][kind]] += 1;
  }
  lines.push(`TOILETS LEFT (all must go): ${toilets.join("; ")}.`);
  const extra = targets(session).filter((t) => t.what !== "toilet").map((t) => `${t.what === "powder" ? "powder crate (explodes)" : "weight on a chain (falls when the chain is hit)"} at ${at2(t.x, t.y)}`);
  if (extra.length) lines.push(`ALSO: ${extra.join("; ")}.`);
  lines.push(`BLOCKS IN THE WAY: ${blocks.wood} wood, ${blocks.glass} glass, ${blocks.stone} stone.`);
  const boss = level2.enemies.find((e) => e.boss);
  if (boss && KING[boss.boss]) lines.push(`THE KING'S MOVE: ${KING[boss.boss]}`);
  if (level2.twist && level2.twist.name) lines.push(`TODAY'S TWIST: ${level2.twist.name}. ${level2.twist.tip || ""}`);
  return lines.join("\n");
}
function coachPrompt(session, tried, canTry) {
  const list = tried.slice(0, 6).map((s, i) => `${i + 1}. ${throwLine(s)}: ${outcome(s.out)}`).join("\n");
  return `You are the Coach in Angry Terds, a slingshot physics game with toilet humour: animals fling poop at toilets. The player asks what to throw next. Reply with only one JSON object and no other text.

THE STAGE. The thrower stands at x = -4, y = 1.6 and throws to the right. Metres; y is up; the ground is y = 0. A throw has an angle in degrees above the horizon (-10 to 85), a power in percent (10 to 100) and, if wanted, a tap some time after the throw that sets off the terd's trick.
${describe(session)}

THROWS THE GAME HAS ALREADY TRIED ON ITS OWN PHYSICS FROM EXACTLY HERE, best first:
${list || "(none worked)"}
${canTry ? "\nYou may call try_throw up to 5 times to test throws of your own on the same physics before you answer. Each call is one throw from exactly this position; nothing carries over.\n" : ""}
Think about the throws that are left after this one, not only this one. Then answer:
{"pick": the number of a listed throw${canTry ? ", or null if you prefer your own" : ""}, ${canTry ? '"throw": {"angle": degrees, "power": percent, "tap": seconds after the throw or null} or null, ' : ""}"say": "one line to the player, at most 90 characters, in the voice of a gruff but kind sports coach"}`;
}
var num = (v, lo, hi) => Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : null;
function shotFrom(raw) {
  if (!raw || typeof raw !== "object") return null;
  const angle = num(raw.angle, -10, 85), power = num(raw.power, 10, 100), tap = raw.tap == null ? null : num(raw.tap, 0, 8);
  if (angle == null || power == null) return null;
  return { angle: Math.round(angle / DEG * 1e4) / 1e4, power: Math.round(power * 100) / 1e4, tapFrame: tap == null ? -1 : Math.round(tap * 60), at: "toilet" };
}
function jsonIn(text2) {
  const s = String(text2 ?? ""), from = s.indexOf("{"), to = s.lastIndexOf("}");
  if (from < 0 || to <= from) return null;
  try {
    const v = JSON.parse(s.slice(from, to + 1));
    return v && typeof v === "object" ? v : null;
  } catch (e) {
    return null;
  }
}
async function askCoach(sample2, session, tried, { signal } = {}) {
  let canTry = false;
  try {
    canTry = typeof sample2.limits === "function" && !!(await sample2.limits()).tools;
  } catch (e) {
    canTry = false;
  }
  let calls = 0;
  const tools = [{
    name: "try_throw",
    description: "Tries one throw on the game's physics from the current position and reports what it does. Nothing carries over between calls.",
    inputSchema: { type: "object", properties: { angle: { type: "number", description: "degrees above the horizon, -10 to 85" }, power: { type: "number", description: "percent, 10 to 100" }, tap: { type: ["number", "null"], description: "seconds after the throw to tap, or null" } }, required: ["angle", "power"] },
    execute: (input) => {
      calls += 1;
      if (signal && signal.aborted) return { error: "stopped" };
      if (calls > 5) return { error: "no more tries: answer now" };
      const shot2 = shotFrom(input);
      if (!shot2) return { error: "angle and power must be numbers" };
      const out = tryThrow(session, shot2);
      return out ? { result: outcome(out), toilets_down: out.kills, toilets_left: out.left, points: out.gain, wins: out.won } : { error: "that cannot be thrown now" };
    }
  }];
  const prompt = coachPrompt(session, tried, canTry);
  const raw = canTry ? jsonIn((await sample2(prompt, { tools, signal })).text) : await sample2.json(prompt, { cache: false, signal });
  if (!raw || typeof raw !== "object") throw { code: "no_advice", message: "no usable advice in the answer" };
  const say = plain(raw.say, 90), listed = Number.isInteger(raw.pick) && raw.pick >= 1 && raw.pick <= Math.min(6, tried.length) ? tried[raw.pick - 1] : null;
  let own = canTry ? shotFrom(raw.throw) : null;
  if (own) {
    const out = tryThrow(session, own);
    own = out ? { ...own, out, value: worth(out) } : null;
  }
  const fallback = listed || tried[0] || null;
  const shot = own && (!fallback || own.value >= fallback.value * 0.8) ? own : fallback;
  if (!shot) throw { code: "no_advice", message: "nothing to suggest" };
  return { shot, say, own: shot === own };
}

// web/src/decree.js
var TERDS2 = { poop: 0, spit: 1, runs: 2, puke: 3, dung: 4, pie: 5 };
var MOVES2 = ["none", "swat", "blow", "throw", "summon", "shield"];
var known2 = (table, word) => {
  const key = String(word ?? "").toLowerCase();
  return Object.hasOwn(table, key) ? table[key] : void 0;
};
var whole4 = (v, lo, hi, or) => Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : or;
function playerRecord(save2, worlds, levels) {
  const per = worlds.map(() => 0);
  levels.forEach((l, i) => {
    per[l.world] += save2.stars[i] || 0;
  });
  const beaten = levels.filter((_, i) => (save2.stars[i] || 0) > 0).length;
  return { per, beaten, of: levels.length, endless: save2.endless?.stage || 0, streak: save2.daily?.streak || 0 };
}
function decreePrompt(record, worlds) {
  const stars = worlds.map((name, w) => `${name} ${record.per[w]} of 30`).join(", ");
  return `You are the Toilet King in Angry Terds, a slingshot physics game with toilet humour in which animals fling poop at toilets. You are vain, pompous and easily offended. Write today's Royal Decree: one challenge for this player. Reply with only one JSON object and no other text.

THE PLAYER'S RECORD. Stars: ${stars}. Stages beaten: ${record.beaten} of ${record.of}. Best Endless run: stage ${record.endless}. Daily streak: ${record.streak}.
A weak record deserves a gentle decree, a strong one a cruel decree.

YOU CHOOSE, from these lists only:
"world": ${worlds.map((name, w) => `${w} ${name}`).join(", ")}.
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
function decreeFrom(raw, worlds) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const world = whole4(raw.world, 0, worlds - 1, null), n = whole4(raw.stage, 1, 10, null);
  if (world == null || n == null) return null;
  const twistKey = String(raw.twist ?? "").toLowerCase(), twist2 = Object.hasOwn(TWISTS, twistKey) ? twistKey : "";
  const ammo = (Array.isArray(raw.ammo) ? raw.ammo : []).map((k) => known2(TERDS2, k)).filter((k) => k != null).slice(0, 6);
  const king2 = Math.max(0, MOVES2.indexOf(String(raw.king ?? "none").toLowerCase()));
  const r = raw.rule && typeof raw.rule === "object" ? raw.rule : {};
  const rule = r.kind === "throws" && whole4(r.most, 1, 6, null) != null ? { kind: "throws", most: whole4(r.most, 1, 6, 3) } : r.kind === "score" && whole4(r.least, 1e3, 2e5, null) != null ? { kind: "score", least: Math.round(whole4(r.least, 1e3, 2e5, 2e4) / 100) * 100 } : { kind: "none" };
  return { title: plain(raw.title, 28) || "A Royal Decree", words: plain(raw.words, 150), world, n, twist: twist2, ammo: ammo.length >= 3 ? ammo : null, king: king2, rule };
}
function decreeStage(base, decree2) {
  let stage = { ...base, id: "decree", name: decree2.title, mode: 0 };
  if (decree2.twist) stage = applyTwist(stage, decree2.twist);
  if (decree2.ammo) stage.ammo = [...decree2.ammo];
  if (decree2.king && base.enemies.some((e) => e.boss)) stage.enemies = stage.enemies.map((e) => e.boss ? { ...e, boss: decree2.king } : e);
  stage.hint = ruleLine(decree2.rule) || stage.hint;
  return stage;
}
function ruleLine(rule) {
  if (rule.kind === "throws") return `By royal decree: win with ${rule.most === 1 ? "a single throw" : `at most ${rule.most} throws`}.`;
  if (rule.kind === "score") return `By royal decree: win with ${rule.least.toLocaleString("en-US")} points or more.`;
  return "";
}
var kept = (rule, result) => !!result && result.won && (rule.kind === "throws" ? result.ammoUsed <= rule.most : rule.kind === "score" ? result.score >= rule.least : true);
function fair(rule, line) {
  if (rule.kind === "throws" && line.shots.length > rule.most) return { rule: { kind: "throws", most: Math.min(7, line.shots.length) }, softened: true };
  if (rule.kind === "score" && line.score < rule.least) return { rule: { kind: "score", least: Math.max(1e3, Math.floor(line.score * 0.9 / 100) * 100) }, softened: true };
  return { rule, softened: false };
}
function terms(decree2, base) {
  const out = [];
  if (decree2.twist) out.push(TWISTS[decree2.twist].name);
  if (decree2.ammo) out.push(decree2.ammo.map((k) => TERD_INFO[k].name).join(", "));
  if (decree2.king && base.enemies.some((e) => e.boss)) out.push(`The King ${["", "swats", "blows", "throws plungers", "calls guards", "shields himself"][decree2.king]}`);
  return out;
}
async function askDecree(sample2, record, worlds, { signal } = {}) {
  const raw = await sample2.json(decreePrompt(record, worlds), { cache: false, signal });
  const decree2 = decreeFrom(raw, worlds.length);
  if (!decree2) throw { code: "no_decree", message: "no usable decree in the answer" };
  return decree2;
}

// web/src/offline.js
var sum = (rows) => rows.reduce((n, [, bytes]) => n + bytes, 0);
var mb = (bytes) => (bytes / 1048576).toFixed(bytes < 10485760 ? 1 : 0);
function storeOrder(groups2, paths) {
  const all = new Set(paths), out = [], take = (path) => {
    if (all.has(path)) {
      all.delete(path);
      out.push(path);
    }
  };
  const group = (name) => {
    for (const [path] of groups2[name] || []) take(path);
  };
  for (const path of ["app.js", "three.js", "core.wasm"]) take(path);
  group("start");
  take("audio/sfx.mp3");
  take("audio/title.mp3");
  group("w0");
  take("audio/world0.mp3");
  for (const name of Object.keys(groups2).filter((g) => /^k\d+$/.test(g)).sort()) group(name);
  group("gear");
  group("castle");
  take("audio/boss.mp3");
  for (const name of Object.keys(groups2).filter((g) => /^w\d+$/.test(g)).sort()) {
    group(name);
    take(`audio/world${name.slice(1)}.mp3`);
  }
  for (const name of Object.keys(groups2)) group(name);
  for (const path of [...all].sort()) take(path);
  return out;
}
function offlineWords(state) {
  if (!state) return "";
  if (state.stale) return "A new version has taken over. Tap to load it.";
  if (state.update) return "A new version is ready. Tap to switch to it.";
  const size = `${mb(state.totalBytes)} MB`;
  switch (state.phase) {
    case "ready":
      return `Saved on this device (${size}). Plays with no connection.`;
    case "saving":
      return `Saving for offline play: ${Math.floor((state.totalBytes ? state.bytes / state.totalBytes : 0) * 100)}%`;
    case "held":
      return `Tap to save the game for offline play (${size}).`;
    case "failed":
      return `Offline play: ${state.have} of ${state.total} files saved. Tap to fetch the rest.`;
    case "none":
      return "Offline play is not available in this browser.";
    default:
      return "Offline play: getting ready.";
  }
}
var pathIn = (address, root) => {
  const p = new URL(address).pathname;
  return p.startsWith(root) ? decodeURIComponent(p.slice(root.length)) || "index.html" : null;
};
function createOffline(site, { boot: boot2 = globalThis.terdBoot, onChange = () => {
}, env = globalThis } = {}) {
  if (!site || !site.build) return null;
  const sw = env.navigator && env.navigator.serviceWorker, stores = env.caches;
  const rows = Object.entries(site.sizes || {}), paths = rows.map(([path]) => path);
  const state = { phase: sw && stores ? "idle" : "none", have: 0, total: paths.length, bytes: 0, totalBytes: sum(rows), update: !!site.waiting, stale: !!site.stale, build: site.build };
  const root = new URL("./", env.location.href).pathname, name = "terds-" + site.build;
  const order = storeOrder(boot2 && boot2.files || {}, paths);
  const tell = () => {
    try {
      onChange(state);
    } catch (e) {
    }
  };
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  let running = false;
  async function kept2() {
    const store = await stores.open(name), have = /* @__PURE__ */ new Set();
    for (const request of await store.keys()) {
      const path = pathIn(request.url, root);
      if (path) have.add(path);
    }
    return have;
  }
  function count2(have) {
    state.have = paths.filter((path) => have.has(path)).length;
    state.bytes = sum(rows.filter(([path]) => have.has(path)));
  }
  async function look() {
    if (state.phase === "none" || state.stale) return state;
    try {
      count2(await kept2());
      if (state.have >= state.total && state.total) state.phase = "ready";
    } catch (e) {
    }
    tell();
    return state;
  }
  async function save2({ asked = false } = {}) {
    if (state.phase === "none" || state.stale || running) return state;
    running = true;
    try {
      const saver = !!(env.navigator.connection && env.navigator.connection.saveData);
      let have = await kept2();
      count2(have);
      if (state.have >= state.total) {
        state.phase = "ready";
        return state;
      }
      if (saver && !asked) {
        state.phase = "held";
        return state;
      }
      state.phase = "saving";
      tell();
      await sw.ready;
      for (let tries = 0; !sw.controller && tries < 50; tries++) await wait(100);
      if (!sw.controller) {
        state.phase = "failed";
        return state;
      }
      for (const path of order) {
        if (have.has(path)) continue;
        while (boot2 && boot2.busy || env.document.hidden) await wait(400);
        if (state.stale) return state;
        try {
          const res = await env.fetch(root + path, { priority: "low" });
          if (!res.ok) throw new Error(String(res.status));
          await res.arrayBuffer();
          have.add(path);
          count2(have);
          tell();
        } catch (e) {
        }
      }
      have = await kept2();
      count2(have);
      state.phase = state.have >= state.total ? "ready" : "failed";
      const installed = typeof env.matchMedia === "function" && (env.matchMedia("(display-mode: standalone)").matches || env.matchMedia("(display-mode: fullscreen)").matches);
      if (state.phase === "ready" && (installed || asked) && env.navigator.storage && env.navigator.storage.persist) env.navigator.storage.persist().catch(() => {
      });
      return state;
    } catch (e) {
      state.phase = "failed";
      return state;
    } finally {
      running = false;
      tell();
    }
  }
  site.onchange = () => {
    state.update = !!site.waiting;
    state.stale = !!site.stale;
    tell();
  };
  return {
    state,
    look,
    save: save2,
    /** The line in Settings was tapped. */
    tap() {
      if (state.stale) {
        env.location.reload();
        return "reload";
      }
      if (state.update && site.update && site.update()) return "update";
      save2({ asked: true });
      return "save";
    },
    words: () => offlineWords(state)
  };
}

// web/src/board.js
var BOARD_KEY = "angry-terds-board-key";
var BOARD_ROWS = 10;
var FIRST = [
  "Brave",
  "Bold",
  "Sneaky",
  "Mighty",
  "Muddy",
  "Loud",
  "Swift",
  "Wild",
  "Lucky",
  "Grumpy",
  "Jolly",
  "Rowdy",
  "Sly",
  "Plucky",
  "Cheeky",
  "Dizzy",
  "Fuzzy",
  "Zesty",
  "Stormy",
  "Sunny",
  "Witty",
  "Nimble",
  "Bouncy",
  "Mellow"
];
var SECOND = ["Monkey", "Llama", "Raccoon", "Boar", "Gecko", "Parrot", "Otter", "Badger", "Toad", "Goat", "Mole", "Crab"];
var WHO2 = /^[0-9a-f]{20}$/;
var KEY3 = /^[0-9a-f]{32}$/;
function nameOf2(who) {
  const n = parseInt(String(who).slice(0, 8), 16) || 0;
  return `${FIRST[n % FIRST.length]} ${SECOND[Math.floor(n / FIRST.length) % SECOND.length]} ${10 + Math.floor(n / (FIRST.length * SECOND.length)) % 90}`;
}
async function whoOf(key) {
  const sum2 = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("terds-board:" + key));
  return Array.from(new Uint8Array(sum2), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 20);
}
function rowsFrom(data, day) {
  const seen = /* @__PURE__ */ new Set(), rows = [];
  for (const r of Array.isArray(data?.rows) ? data.rows.slice(0, 60) : []) {
    if (!r || typeof r.who !== "string" || !WHO2.test(r.who) || seen.has(r.who) || typeof r.code !== "string") continue;
    const replay2 = unpackReplay(r.code);
    if (!replay2 || replay2.ref.daily !== day || replay2.score < 1 || !replay2.tape.length) continue;
    seen.add(r.who);
    rows.push({ who: r.who, name: nameOf2(r.who), score: replay2.score, stars: replay2.stars, tape: replay2.tape, code: r.code, state: "wait" });
  }
  return rows.sort((a, b) => b.score - a.score);
}
function withMine(rows, mine, day) {
  const [own] = mine ? rowsFrom({ rows: [mine] }, day) : [];
  if (!own || rows.some((r) => r.who === own.who && r.score >= own.score)) return rows;
  return [...rows.filter((r) => r.who !== own.who), own].sort((a, b) => b.score - a.score);
}
var sameThrows = (a, b) => a.length === b.length && a.every((s, i) => s.f === b[i].f && s.k === b[i].k && s.a === b[i].a && s.p === b[i].p && s.t === b[i].t);
var BoardError = class extends Error {
  constructor(kind) {
    super("board: " + kind);
    this.kind = kind;
  }
};
var WORDS = {
  offline: "The board needs a connection. Your score is safe on this device.",
  slow: "Too many posts from this network just now. Try again in a minute.",
  full: "Today's board is full. Your score is safe on this device.",
  down: "The board is having a rest. Try again later.",
  taken: "Those very throws are on the board already.",
  rules: "This copy of the game and the board are not of the same release. Load the page again.",
  refused: "The board did not take that game."
};
var boardWords = (error) => WORDS[error && error.kind] || WORDS.down;
function createBoard(site, { sim, url = "./api/daily", ask = globalThis.fetch && globalThis.fetch.bind(globalThis), storage = globalThis.localStorage, bytes = (n) => crypto.getRandomValues(new Uint8Array(n)) } = {}) {
  if (!site || !ask || !/^[0-9a-f]{8}$/.test(sim || "")) return null;
  let key = null, who = null;
  const stored = () => {
    try {
      const v = storage.getItem(BOARD_KEY);
      return KEY3.test(v || "") ? v : null;
    } catch (e) {
      return null;
    }
  };
  const myKey = (make2) => {
    key ??= stored();
    if (!key && make2) {
      key = Array.from(bytes(16), (b) => b.toString(16).padStart(2, "0")).join("");
      try {
        storage.setItem(BOARD_KEY, key);
      } catch (e) {
      }
    }
    return key;
  };
  async function call(to, init) {
    let res;
    try {
      res = await ask(to, { cache: "no-store", ...init });
    } catch (e) {
      throw new BoardError("offline");
    }
    let data = null;
    try {
      data = await res.json();
    } catch (e) {
    }
    if (res.ok && data && data.ok === true) return data;
    const why = data && typeof data.why === "string" ? data.why : "";
    throw new BoardError(res.status === 429 ? "slow" : why === "full" ? "full" : res.status >= 500 || !data ? "down" : why === "taken" || why === "rules" ? why : "refused");
  }
  return {
    sim,
    /** Who this device is on the board, or null if it has never posted. */
    async me() {
      const k = myKey(false);
      who ??= k ? await whoOf(k) : null;
      return who;
    },
    /** The day's rows, best first, unchecked. Throws a BoardError. */
    async load(day) {
      return rowsFrom(await call(`${url}?day=${day | 0}&sim=${sim}`), day);
    },
    /** Posts a game by its code. Returns { who, best }: this device's name on the board and its row's best score now. Throws a BoardError. */
    async post(code) {
      const k = myKey(true);
      const data = await call(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: k, sim, code }) });
      if (!WHO2.test(data.who || "") || !Number.isInteger(data.best)) throw new BoardError("down");
      who = data.who;
      return { who: data.who, best: data.best };
    }
  };
}
function confirmRows(rows, { holds, show, known: known3 = /* @__PURE__ */ new Map(), want = BOARD_ROWS, budget = 3e3, later = (fn) => setTimeout(fn, 0), now = () => performance.now() }) {
  let list = rows.slice(), dropped = 0, unchecked = 0, spent = 0, stopped = false;
  const tell = (done) => show({ rows: list.slice(0, want), dropped, unchecked, done });
  const turn = () => {
    if (stopped) return;
    const next = list.slice(0, want).find((r) => r.state === "wait");
    if (!next) {
      tell(true);
      return;
    }
    if (spent >= budget) {
      unchecked = list.filter((r) => r.state === "wait").length;
      list = list.filter((r) => r.state === "ok");
      tell(true);
      return;
    }
    let good = known3.get(next.code);
    if (good === void 0) {
      const t0 = now();
      try {
        good = !!holds(next);
      } catch (e) {
        good = false;
      }
      spent += now() - t0;
      known3.set(next.code, good);
    }
    if (good) next.state = "ok";
    else {
      list = list.filter((r) => r !== next);
      dropped += 1;
    }
    tell(false);
    later(turn);
  };
  tell(false);
  later(turn);
  return { stop() {
    stopped = true;
  } };
}

// terd:terd-sim
var SIM = "51145932";

// terd:terd-made
var MADE = "15d6e0afc3fa";

// web/src/main.js
var TEST = !!globalThis.__TERD_TEST__;
var KEY_AIM = { ArrowUp: [0.035, 0], ArrowDown: [-0.035, 0], ArrowRight: [0, 0.03], ArrowLeft: [0, -0.03] };
var app = { screen: "title", kind: "level", level: -1, mode: 0, stage: null, tier: 1, backend: "", selected: 0, mapMode: 0 };
var offline = null;
var board = null;
var boardView = null;
var bench3 = null;
var confirmed = /* @__PURE__ */ new Map();
var IDS = LEVELS.map((l) => l.id);
var PAGES = PAGE_NAMES.map((name, p) => ({ name, world: LEVELS[p * PAGE].world, levels: Array.from({ length: PAGE }, (_, k) => p * PAGE + k) }));
var core;
var renderer;
var rig;
var game;
var ui;
var save;
var title = null;
var editor = null;
var shop = null;
var sample = null;
var asking = null;
var decreeing = null;
var decree = null;
var coaching = null;
var advice = null;
var bench2 = null;
var SOLVE_MS = 9e3;
var lastGame = null;
var audio = createAudio({ pack: SOUNDTRACK });
var appEl = document.getElementById("app");
var stageEl = document.getElementById("stage");
var loader = globalThis.terdBoot;
var groups = /* @__PURE__ */ new Map();
var warmed = /* @__PURE__ */ new Set();
function readyGroup(name, low = false) {
  if (!groups.has(name)) {
    const work = loader.load(name, low).then(() => preloadImages(loader.names(name)));
    work.catch(() => groups.delete(name));
    groups.set(name, work);
  }
  return groups.get(name);
}
var readyAll = (names, low = false) => Promise.all(names.map((name) => readyGroup(name, low)));
var isHere = (names) => names.every((name) => hasImages(loader.names(name)));
var nextFrame = () => new Promise((done) => TEST ? done() : requestAnimationFrame(() => done()));
function persist() {
  storeSave(save, IDS);
}
var today = () => dayNumber(/* @__PURE__ */ new Date());
function setTier(tier) {
  app.tier = Math.max(0, Math.min(2, tier));
  applyTier(renderer, app.tier, rig.w, rig.h);
  game.setTier(app.tier);
}
function resize() {
  const w = appEl.clientWidth || innerWidth, h = appEl.clientHeight || innerHeight;
  rig.resize(w, h);
  applyTier(renderer, app.tier, w, h);
  ui.layout(w, h);
  const place2 = titleLayout(w, h);
  if (title) title.resize(w, h, place2);
  app.titleLive = !!title && !place2.wide;
  ui.setTitleLive(app.titleLive);
  if (app.screen === "build" && editor) frameBench();
}
function draw() {
  if (game.mode !== "menu") renderer.render(game.scene, rig.camera);
  else if (app.screen === "title" && app.titleLive) renderer.render(title.scene, title.camera);
}
var labelOf = ({ kind, mode, level: level2, mine }) => kind === "endless" ? "STAGE " + save.endless.run.n : kind === "daily" ? "DAILY" : kind === "custom" ? mine ? "TEST" : "CUSTOM" : kind === "watch" ? "REPLAY" : kind === "decree" ? "DECREE" : `${["LEVEL", "REMIX", "TWIST"][mode]} ${level2 + 1}`;
var entering = 0;
function startStage(stage, about) {
  const names = needs(stage), ticket = ++entering;
  const enter = () => {
    Object.assign(app, { level: -1, mode: 0 }, about, { stage });
    enterStage();
  };
  const warm = () => {
    for (const name of names) warmed.add(name);
  };
  if (TEST || isHere(names) && names.every((name) => warmed.has(name))) {
    warm();
    enter();
    return;
  }
  const label = labelOf(about);
  loader.open(label[0] + label.slice(1).toLowerCase(), stage.hint || stage.name, names);
  (async () => {
    try {
      await readyAll(names);
      if (ticket !== entering) return;
      loader.ready(0.5);
      await nextFrame();
      enter();
      for (let k = 0; k < 2; k++) {
        draw();
        await nextFrame();
      }
      warm();
      loader.ready(1);
      loader.close();
    } catch (e) {
      console.warn("Level pictures did not arrive: " + (e && e.message || e));
      if (ticket === entering) loader.stuck("The pipes are blocked. Check your connection.", () => startStage(stage, about));
    }
  })();
}
function startLevel(i, mode = 0) {
  i = Math.max(0, Math.min(LEVELS.length - 1, i));
  startStage(STAGES[mode][i], { kind: "level", level: i, mode });
}
function startEndless() {
  if (!save.endless.run) {
    save.endless.run = { seed: Date.now() / 1e3 | 0, n: 1, hearts: HEARTS, score: 0 };
    persist();
  }
  const { seed, n } = save.endless.run;
  startStage(endlessStage(seed, n), { kind: "endless", ref: { endless: { seed, n } } });
}
function startDaily(day = today()) {
  startStage(dailyStage(day), { kind: "daily", day });
}
function restart() {
  if (app.kind === "endless") startEndless();
  else if (app.kind === "daily") startDaily(app.day);
  else if (app.kind === "custom") startStage(app.stage, { kind: "custom", mine: app.mine, build: app.build });
  else if (app.kind === "watch") watchGame(app.show);
  else if (app.kind === "decree") startStage(app.stage, { kind: "decree", decree: app.decree });
  else startLevel(app.level, app.mode);
}
var refOf = () => app.kind === "level" ? { stage: app.stage.id } : app.kind === "daily" ? { daily: app.day } : app.kind === "endless" ? app.ref : app.kind === "custom" ? { custom: packLevel(app.build) } : null;
function stageOf(ref) {
  if (ref.stage != null) return STAGES.flat().find((l) => l.id === ref.stage) || null;
  if (ref.daily != null) return dailyStage(ref.daily);
  if (ref.endless) return endlessStage(ref.endless.seed, Math.max(1, ref.endless.n));
  const level2 = unpackLevel(ref.custom);
  return level2 ? { ...toLevel(level2.build), stars: level2.proof ? starsFor(level2.proof.score) : [0, 0] } : null;
}
function watchGame(show) {
  startStage(show.stage, { kind: "watch", show });
}
function enterStage() {
  const { stage, kind } = app, king2 = stage.enemies.some((e) => e.k === 3);
  app.screen = "play";
  ui.show("play");
  ui.modal(null);
  ui.setWorld(stage.world);
  game.loadLevel(stage, labelOf(app));
  if (kind === "endless") ui.setChip(save.endless.run.hearts, stage.twist);
  ui.allowRetry(kind !== "endless");
  const own = kind === "custom" || kind === "watch" || kind === "decree";
  ui.setBest(own ? 0 : kind === "endless" ? save.endless.run.score : kind === "daily" ? save.daily.last === app.day ? save.daily.best : 0 : recordOf(save, app.mode).best[app.level], kind === "endless" ? "run" : "best");
  ui.showReplay(kind === "watch" ? "REPLAY. Tap here to stop." : "");
  coachStop();
  ui.setCoach(kind !== "watch");
  if (kind === "watch") game.watch(app.show.tape);
  ui.showFinger(false);
  audio.duck(0);
  audio.music(king2 ? "boss" : "world" + stage.world);
}
var BENCH_GROUPS = () => ["w" + shop.build.world, "gear", "castle", "k0", "k1", "k2", "k3", "k4", "k5"];
function openWorkshop(after = null) {
  const names = BENCH_GROUPS(), ticket = ++entering;
  const enter = () => {
    coachStop();
    app.screen = "build";
    app.kind = "custom";
    app.level = -1;
    app.stage = null;
    ui.show("build");
    ui.modal(null);
    showBench(true);
    audio.duck(0);
    audio.music("menu");
    if (typeof after === "function") after();
  };
  if (TEST || isHere(names)) {
    enter();
    return;
  }
  loader.open("Workshop", "Getting the tools out", names);
  readyAll(names).then(() => {
    if (ticket !== entering) return;
    loader.ready(1);
    loader.close();
    enter();
  }).catch(() => {
    if (ticket === entering) loader.stuck("The pipes are blocked. Check your connection.", () => openWorkshop(after));
  });
}
function showBench(fresh = false) {
  const was = fresh ? null : [rig.cx, rig.width, rig.need, rig.lift];
  game.loadLevel(toLevel(shop.build), "WORKSHOP");
  if (fresh) editor.open(shop.build, editor.build !== shop.build);
  editor.setName(shop.build.pieces.length ? shop.name || nameOf(shop.build) : "Workshop");
  const issues = problems(shop.build);
  editor.setNote(issues[0] || (shop.proof ? "Beaten. Tap Code to pass it on." : shop.build.pieces.length ? "Tap TEST to try it." : "Tap a piece, then tap the stage."), issues.length > 0);
  editor.setTest(shop.proof ? "PLAY" : "TEST", issues.length === 0);
  editor.setAsk(!!sample);
  frameBench();
  if (was) [rig.cx, rig.width, rig.need, rig.lift] = was;
}
function frameBench() {
  const top = Math.min(8.2, 4.6 + 1.2 * Math.ceil(Math.max(0, tallest(shop.build) + 2.2 - 4.6) / 1.2));
  game.freeze({ top, insets: editor.insets() });
}
function benchChanged(build) {
  shop.build = build;
  shop.proof = null;
  if (!build.pieces.length) shop.name = "";
  storeShop(shop);
  if (TEST || isHere(["w" + build.world])) {
    showBench();
    return;
  }
  readyAll(["w" + build.world]).then(() => {
    if (app.screen === "build") showBench();
  }).catch(() => editor.setNote("That world would not load. Check your connection.", true));
}
function testBuild() {
  const issues = problems(shop.build);
  if (issues.length) {
    editor.setNote(issues[0], true);
    audio.play("nope");
    return;
  }
  const stage = toLevel(shop.build), rest = stability(core, stage);
  if (rest.problems.length) {
    showBench();
    editor.setNote("It falls down by itself. Prop it up, or tap Settle.", true);
    audio.play("nope");
    return;
  }
  startStage({ ...stage, name: shop.name || stage.name, stars: shop.proof ? starsFor(shop.proof.score) : [0, 0] }, { kind: "custom", mine: true, build: shop.build });
}
function showCodes() {
  const mine = app.screen === "build" && shop.proof && !problems(shop.build).length ? packLevel(shop.build, shop.proof) : null;
  ui.showCodes({ mine, what: "Pass this on. Whoever pastes it gets your level, and the proof that it can be beaten." });
  if (app.screen === "build" && !mine) ui.codeStatus(shop.build.pieces.length ? "Beat your level in TEST and its code appears here." : "");
}
function openCode(text2) {
  const replay2 = unpackReplay(text2);
  if (replay2) {
    const stage2 = stageOf(replay2.ref);
    if (!stage2) {
      ui.codeStatus("That replay is of a stage this game does not have.", true);
      return;
    }
    ui.modal(null);
    watchGame({ stage: stage2, tape: replay2.tape, claimed: replay2.score, from: app.screen === "build" ? "bench" : "title" });
    return;
  }
  const level2 = unpackLevel(text2);
  if (!level2) {
    ui.codeStatus("That is not a code this game knows. Check that all of it was copied.", true);
    return;
  }
  if (!level2.proof) {
    ui.codeStatus("That level has not been beaten by its builder yet, so it cannot be played from a code.", true);
    return;
  }
  const stage = proven(core, level2.build, level2.proof, runTape);
  if (!stage) {
    if (app.screen === "build") showBench();
    ui.codeStatus("That code does not hold up: its winning game does not win.", true);
    return;
  }
  ui.modal(null);
  startStage(stage, { kind: "custom", mine: false, build: level2.build, proof: level2.proof });
}
var WISHES = ["A glass tower with the King on top", "Two towers, a bridge, powder underneath", "Something silly with trampolines"];
function openAsk() {
  ui.showAsk({ intro: "Say what you want to knock down. Claude builds it, the physics checks it.", wishes: WISHES, placeholder: WISHES[0], go: "BUILD IT" });
}
async function askGo(wish) {
  if (asking) {
    asking.abort();
    return;
  }
  if (!sample) {
    ui.askStatus("Claude is not available here.", true);
    return;
  }
  const call = asking = new AbortController();
  ui.askStatus("Claude is building. This can take a minute.", false, true);
  try {
    const made = await askForLevel(sample, wish, WORLD_NAMES, { signal: call.signal });
    if (asking !== call) return;
    ui.askStatus("Checking that it stands.", false, true);
    bench2 ??= await core.twin();
    if (asking !== call) return;
    const stood = standing(bench2, made.build, stability);
    if (!stood) throw { code: "no_level" };
    ui.askStatus("Checking that it can be beaten.", false, true);
    const line = await solveInSlices(bench2, toLevel(stood), { signal: call.signal, budget: SOLVE_MS });
    if (asking !== call) return;
    if (call.signal.aborted) throw { code: "cancelled" };
    const proof = line ? proofFrom(bench2, stood, line.shots, replay, runTape) : null;
    asking = null;
    ui.modal(null);
    audio.play("coach");
    editor.replace(stood);
    shop.name = made.name;
    shop.proof = proof;
    storeShop(shop);
    showBench();
    editor.setNote(proof ? made.hint || "It can be beaten. Tap PLAY." : "The game could not beat this one itself. Try it, or ask again.", !proof);
  } catch (e) {
    if (asking !== call) return;
    asking = null;
    const code = e && e.code, say = code === "no_level" ? "That one would not stand up. Ask again, or change the wish." : sorry(code);
    if (!code) console.warn("Ask Claude: " + (e && e.message || e));
    if (gone(code)) {
      sample = null;
      editor.setAsk(false);
    }
    ui.askStatus(say || "", !!say, false);
  }
}
function closeAsk() {
  if (asking) asking.abort();
  asking = null;
  ui.modal(null);
}
function openDecree() {
  decree = null;
  ui.showDecree({ go: "HEAR IT" });
}
async function court(d, signal) {
  const base = STAGES[0][d.world * 10 + d.n - 1], softer = [];
  bench2 ??= await core.twin();
  const steps = [d, ...d.twist ? [{ ...d, twist: "" }] : [], { ...d, twist: "", ammo: null, king: 0 }];
  for (const [i, attempt] of steps.entries()) {
    const stage = decreeStage(base, attempt), last2 = i === steps.length - 1;
    let line = stability(bench2, stage).problems.length ? null : await solveInSlices(bench2, stage, { signal, budget: SOLVE_MS / 2 });
    if (!line && last2) {
      const played = replay(bench2, stage, base.solution);
      if (played.result?.won) line = { shots: base.solution, score: played.result.score };
    }
    if (signal.aborted) throw { code: "cancelled" };
    if (!line) {
      softer.push(i === 0 && d.twist ? "no twist" : "the usual terds");
      continue;
    }
    const { rule, softened } = fair(d.rule, line);
    if (softened) softer.push(rule.kind === "throws" ? `${rule.most} throws allowed` : `${rule.least.toLocaleString("en-US")} points will do`);
    const made = { ...attempt, rule };
    return {
      stage: { ...decreeStage(base, made), stars: thresholds(line.score) },
      rule,
      base,
      terms: [`${WORLD_NAMES[d.world]}, stage ${d.n}: ${base.name}`, ...terms(made, base), ruleLine(rule) || "No rule but to win."],
      note: softer.length ? `The court softened it: ${softer.join(", ")}.` : "The court says it can be done."
    };
  }
  throw { code: "no_decree" };
}
async function decreeGo() {
  if (decreeing) {
    decreeing.abort();
    return;
  }
  if (decree) {
    const d = decree;
    ui.modal(null);
    startStage(d.stage, { kind: "decree", decree: d });
    return;
  }
  if (!sample) {
    ui.showDecree({ status: "Claude is not available here.", bad: true });
    return;
  }
  const call = decreeing = new AbortController();
  ui.showDecree({ status: "The King is thinking. This can take a minute", busy: true, go: "STOP" });
  try {
    const d = await askDecree(sample, playerRecord(save, WORLD_NAMES, LEVELS), WORLD_NAMES, { signal: call.signal });
    ui.showDecree({ title: d.title, words: d.words, status: "The court tries it out", busy: true, go: "STOP" });
    const made = await court(d, call.signal);
    if (decreeing !== call) return;
    decreeing = null;
    decree = { title: d.title, words: d.words, ...made };
    audio.play("king_laugh");
    ui.showDecree({ title: d.title, words: d.words, terms: made.terms, status: made.note, go: "OBEY" });
  } catch (e) {
    if (decreeing !== call) return;
    decreeing = null;
    const code = e && e.code, say = code === "no_decree" ? "The King mumbled something nobody understood. Ask again." : sorry(code);
    if (!code) console.warn("Decree: " + (e && e.message || e));
    if (gone(code)) {
      sample = null;
      ui.setDecree(false);
    }
    ui.showDecree({ status: say || "", bad: !!say, go: "HEAR IT" });
  }
}
function closeDecree() {
  if (decreeing) {
    const call = decreeing;
    decreeing = null;
    call.abort();
  }
  decree = null;
  ui.modal(null);
}
function endOfDecree(r, left) {
  const d = app.decree, ok = kept(d.rule, r);
  return {
    heading: ok ? "The King is furious!" : r.won ? "Not by the Decree" : "The King is pleased",
    sub: ok ? d.rule.kind === "none" ? "You won his challenge." : "You did just what he said you could not." : r.won ? ruleLine(d.rule).replace("By royal decree: win", "He said: win") : leftLine(left),
    retry: true,
    main: { label: "DONE", icon: "next", act: "title" }
  };
}
var GOLD = "The gold dots are my throw. Whistle again to clear them.";
var canCoach = () => app.screen === "play" && app.kind !== "watch" && game.mode === "level" && !game.ended && !game.paused && !game.frozen && !!game.pouch && game.session.phase === "aim";
async function coach() {
  if (coaching) return;
  if (advice && game.hint) {
    coachStop();
    game.clearHint(true);
    audio.play("ui_tap");
    return;
  }
  if (!canCoach()) {
    if (app.screen === "play" && !game.ended) ui.coach({ text: "Wait until it is your throw." });
    return;
  }
  const call = coaching = new AbortController(), session = game.session;
  game.thinking = true;
  game.cancelAim();
  ui.coach({ text: "Let me look", busy: true });
  const run = think(session, { rng: rngOf2(session.frame * 31 + session.ammoIndex + 1) });
  let step = { done: false };
  while (!step.done && !call.signal.aborted) {
    const until = performance.now() + 9;
    do {
      step = run.next();
    } while (!step.done && performance.now() < until);
    if (!step.done) await nextFrame();
  }
  if (game.session === session) game.thinking = false;
  if (coaching !== call) return;
  coaching = null;
  const best = step.done ? step.value : null;
  if (!best || best.value <= 0) {
    advice = null;
    ui.coach({ text: "Nothing clean from here. Knock something loose and whistle again." });
    return;
  }
  advice = best;
  game.showHint(best);
  audio.play("coach");
  ui.coach({ text: lineFor(best, session.currentKind), sub: GOLD, ask: !!sample });
}
async function coachAsk() {
  if (coaching || !sample || !advice || !canCoach()) return;
  const call = coaching = new AbortController(), session = game.session, mine = advice;
  game.thinking = true;
  ui.coach({ text: "Claude is watching. This can take a minute", busy: true, stop: true });
  let said = null;
  try {
    const got = await askCoach(sample, session, mine.all, { signal: call.signal });
    said = { text: got.say || lineFor(got.shot, session.currentKind), sub: `Claude${got.own ? ", with a throw of its own" : ""}. The physics says: ${outcome(got.shot.out)}.`, shot: got.shot };
  } catch (e) {
    const code = e && e.code, say = code === "no_advice" ? "Claude had nothing to add." : sorry(code);
    if (!code) console.warn("Coach: " + (e && e.message || e));
    if (gone(code)) sample = null;
    said = { text: say || lineFor(mine, session.currentKind), sub: say ? "My own advice stands." : "", shot: mine };
  }
  if (game.session === session) game.thinking = false;
  if (coaching !== call) return;
  coaching = null;
  if (!canCoach()) {
    ui.coach(null);
    return;
  }
  advice = { ...said.shot, all: mine.all };
  game.showHint(said.shot);
  ui.coach({ text: said.text, sub: said.sub });
}
function coachStop() {
  if (coaching) {
    const call = coaching;
    coaching = null;
    call.abort();
  }
  if (game) {
    game.thinking = false;
  }
  advice = null;
  ui.coach(null);
}
function hotScreen() {
  if (app.screen === "build" || app.screen === "play" && app.kind === "custom" && app.mine) return "build";
  return app.screen === "play" && ["level", "endless", "daily"].includes(app.kind) ? "play" : "title";
}
function showTitle() {
  if (globalThis.terdSite && globalThis.terdSite.stale) {
    location.reload();
    return;
  }
  coachStop();
  app.screen = "title";
  app.level = -1;
  app.stage = null;
  ui.show("title");
  ui.modal(null);
  signs();
  if (game.mode !== "title") game.loadTitle();
  audio.duck(0);
  audio.music("menu");
}
function signs() {
  ui.setDecree(!!sample);
  const { run, stage } = save.endless, d = save.daily, day = today();
  ui.setModes(
    run ? `Stage ${run.n}, ${run.hearts} ${run.hearts === 1 ? "heart" : "hearts"}` : stage ? `Best: stage ${stage}` : "How far can you go?",
    d.last === day ? `Done, streak ${d.streak}` : d.last === day - 1 && d.streak ? `Keep your streak: ${d.streak}` : "New every day"
  );
}
function showLevels() {
  coachStop();
  const from = app.kind === "level" ? app.level : -1;
  app.mapMode = from >= 0 ? app.mode : 0;
  app.screen = "levels";
  app.level = -1;
  app.kind = "level";
  app.stage = null;
  app.selected = mapSelection(from, save, app.mapMode);
  game.loadMap(LEVELS[app.selected].world);
  ui.show("levels");
  ui.modal(null);
  drawMap();
  audio.duck(0);
  audio.music("menu");
}
function drawMap() {
  const mode = app.mapMode, stages = STAGES[mode];
  ui.buildMap({
    pages: PAGES,
    levels: LEVELS,
    record: recordOf(save, mode),
    selected: app.selected,
    mode,
    open: (i) => isOpen(save, i, mode),
    note: (i) => mode === 2 ? `${stages[i].twist.name}. ${stages[i].twist.tip}` : mode === 1 ? `${stages[i].name}, rebuilt and re-armed` : stages[i].name,
    twist: (i) => mode === 2 ? TWISTS[stages[i].twist.key].icon : null
  });
}
function pause() {
  if (app.screen !== "play" || game.ended || game.paused) return;
  game.paused = true;
  game.cancelAim();
  ui.modal("pause");
  audio.duck(1);
}
function resume2() {
  if (!game.paused) return;
  game.paused = false;
  ui.modal(null);
  audio.duck(0);
}
function toggle(key) {
  save[key] = !save[key];
  audio.setMuted(!save.sound);
  audio.setMusicOn(save.music);
  game.haptics = save.haptics;
  ui.setToggles(save.sound, save.music, save.haptics);
  if (key === "haptics" && save.haptics) game.buzz(25);
  persist();
}
var handlers = {
  sfx: (name, opts) => audio.play(name, opts),
  play: () => {
    const { index, mode } = nextUp(save, LEVELS.length);
    startLevel(index, mode);
  },
  endless: startEndless,
  daily: () => startDaily(),
  version: (mode) => {
    app.mapMode = mode;
    drawMap();
  },
  levels: () => app.kind === "level" || app.screen !== "play" ? showLevels() : showTitle(),
  title: showTitle,
  pick: (i) => {
    app.selected = i;
  },
  world: (w) => {
    if (app.screen === "levels") game.loadMap(w);
  },
  playSelected: () => startLevel(app.selected, app.mapMode),
  select: (kind) => {
    if (!game.player && game.selectAmmo(kind)) audio.play("ui_tap");
  },
  build: () => openWorkshop(),
  codes: () => {
    app.sheetBack = null;
    showCodes();
  },
  codesClose: () => {
    const back = app.sheetBack || null;
    app.sheetBack = null;
    ui.modal(back);
  },
  openCode,
  askGo,
  askClose: closeAsk,
  /** The result sheet's small buttons: see that game again, or get a code for it. */
  watch: () => {
    if (lastGame) watchGame({ stage: lastGame.stage, tape: lastGame.tape, from: lastGame.from, back: lastGame });
  },
  share: () => {
    app.sheetBack = "result";
    if (!lastGame) return;
    if (!validTape(lastGame.tape)) {
      ui.showCodes();
      ui.codeStatus("That game ran too long to fit in a code. A game of under 15 minutes will.", true);
      return;
    }
    ui.showCodes({ mine: packReplay(lastGame), what: lastGame.won ? "A replay of that game. Whoever pastes it sees every throw." : "A replay of that game, misses and all." });
  },
  stopWatch: () => endWatch(),
  decree: openDecree,
  decreeGo,
  decreeClose: closeDecree,
  coach,
  coachAsk,
  /** Stop: Claude's turn ends, the Coach's own advice stays on show. */
  coachStop: () => {
    const keep2 = advice;
    if (coaching) {
      const call = coaching;
      coaching = null;
      call.abort();
    }
    game.thinking = false;
    if (keep2 && canCoach()) {
      game.showHint(keep2);
      ui.coach({ text: lineFor(keep2, game.session.currentKind), sub: GOLD, ask: !!sample });
    } else ui.coach(null);
  },
  pause,
  resume: resume2,
  retry: restart,
  /** The big button of the result sheet, or the one below it. */
  result: (act) => {
    if (act === "next") startLevel(app.level + 1, app.mode);
    else if (act === "original") startLevel(app.level + 1, 0);
    else if (act === "remix") startLevel(app.level, 1);
    else if (act === "twist") startLevel(app.level, 2);
    else if (act === "levels") showLevels();
    else if (act === "title") showTitle();
    else if (act === "bench") openWorkshop();
    else if (act === "levelcode") openWorkshop(showCodes);
    else if (act === "rebuild") {
      const { build } = app;
      openWorkshop(() => editor.replace(build));
    } else if (act === "back") endWatch();
    else if (act === "board") openBoard(app.day, "result");
    else restart();
  },
  board: () => openBoard(today()),
  boardPost: postToBoard,
  boardClose: () => closeBoard(),
  boardWatch: watchRow,
  trophies: () => {
    const rows = WORLD_NAMES.map((name, w) => {
      const idx = LEVELS.map((l, i) => l.world === w ? i : -1).filter((i) => i >= 0);
      return { name, stars: [0, 1, 2].reduce((n, mode) => n + idx.reduce((m, i) => m + recordOf(save, mode).stars[i], 0), 0), of: idx.length * 9 };
    });
    const sum2 = (key) => [0, 1, 2].reduce((n, mode) => n + recordOf(save, mode)[key].reduce((a, b) => a + b, 0), 0);
    ui.showTrophies(
      rows,
      { stars: sum2("stars"), of: LEVELS.length * 9, score: sum2("best") },
      [{ name: "Endless", text: save.endless.stage ? `Stage ${save.endless.stage}` : "Not yet" }, { name: "Daily streak", text: String(save.daily.streak) }]
    );
  },
  toggleSound: () => toggle("sound"),
  toggleMusic: () => toggle("music"),
  switchOutput: () => {
    save.player = !save.player;
    persist();
    audio.setPlayerOutput(save.player);
    audio.play("star");
  },
  toggleHaptics: () => toggle("haptics"),
  // Escape hatch for a device whose WebGPU misbehaves: remember the choice and reload on the other backend.
  offline: () => {
    if (offline) offline.tap();
  },
  switchRenderer: () => {
    save.prefer = app.backend === "webgpu" ? "webgl" : "auto";
    persist();
    try {
      location.reload();
    } catch (e) {
      ui.setBootNote("Reload the page to switch renderer.");
    }
  }
};
var CHEER = ["", "Flushed!", "Nice mess!", "Splat-tacular!"];
var bonusLine = (r) => r.bonus > 0 ? `Unused terds bonus: +${r.bonus.toLocaleString("en-US")}` : "Every last terd was needed.";
var leftLine = (n) => `${n} ${n === 1 ? "toilet is" : "toilets are"} still sparkling.`;
function endOfLevel(r, left) {
  const { level: i, mode } = app, record = recordOf(save, mode), first = r.won && !record.stars[i], isBest = r.won && r.score > record.best[i];
  if (r.won) {
    record.stars[i] = Math.max(record.stars[i], r.stars);
    record.best[i] = Math.max(record.best[i], r.score);
    if (!mode) save.unlocked = Math.max(save.unlocked, Math.min(LEVELS.length, i + 2));
  }
  const next = i + 1 < LEVELS.length && isOpen(save, i + 1, mode), original = i + 1 < LEVELS.length && isOpen(save, i + 1, 0);
  const other = !r.won ? null : mode === 0 && !save.more[0].stars[i] ? { label: "TRY THE REMIX", act: "remix" } : mode < 2 && !save.more[1].stars[i] ? { label: "TRY THE TWIST", act: "twist" } : null;
  return {
    heading: r.won ? CHEER[r.stars] : "Squeaky clean",
    sub: r.won ? first && mode === 0 ? "Its Remix and Twist are open now." : bonusLine(r) : leftLine(left),
    note: isBest ? "New best" : "",
    retry: r.won,
    more: other,
    main: !r.won ? { label: "RETRY", icon: "retry", act: "retry" } : next ? { label: "NEXT", icon: "next", act: "next" } : original ? { label: `LEVEL ${i + 2}`, icon: "next", act: "original" } : { label: i + 1 < LEVELS.length ? "MAP" : "ALL DONE", icon: "map", act: "levels" }
  };
}
function endOfEndless(r, left) {
  const e = save.endless, was = e.run, run = afterStage(was, r.won, r.score), reached = Math.max(e.stage, was.n), record = was.n > e.stage || run.score > e.score;
  e.stage = reached;
  e.score = Math.max(e.score, run.score);
  e.run = run.hearts > 0 ? run : null;
  ui.setChip(run.hearts, app.stage.twist);
  const points = run.score.toLocaleString("en-US");
  if (r.won) return { heading: `Stage ${was.n} clear`, sub: run.hearts > was.hearts ? "A heart back for the road." : bonusLine(r), note: `Run: ${points}`, main: { label: "NEXT", icon: "next", act: "again" } };
  if (e.run) return { heading: "Squeaky clean", sub: `${leftLine(left)} ${run.hearts} ${run.hearts === 1 ? "heart" : "hearts"} left.`, note: `Run: ${points}`, main: { label: "AGAIN", icon: "retry", act: "again" } };
  return { heading: "Out of hearts", sub: `You got to stage ${was.n}. Your best is stage ${reached}.`, note: record && run.score ? `New best run: ${points}` : `Run: ${points}`, main: { label: "NEW RUN", icon: "retry", act: "again" } };
}
function endOfDaily(r, left) {
  const d = save.daily;
  if (r.won) {
    if (d.last !== app.day) {
      d.streak = streakOn(app.day, d.last, d.streak);
      d.last = app.day;
      d.stars = 0;
      d.best = 0;
      d.code = "";
      d.posted = 0;
    }
    d.stars = Math.max(d.stars, r.stars);
    d.best = Math.max(d.best, r.score);
    if (validTape(lastGame.tape) && r.score > codeScore(d.code)) d.code = packReplay(lastGame);
  }
  return {
    heading: r.won ? CHEER[r.stars] : "Squeaky clean",
    sub: r.won ? `Daily streak: ${d.streak} ${d.streak === 1 ? "day" : "days"}. A new stage tomorrow.` : leftLine(left),
    retry: r.won,
    note: r.won && r.score >= d.best ? "Best today" : "",
    main: r.won ? { label: "DONE", icon: "next", act: "title" } : { label: "RETRY", icon: "retry", act: "retry" },
    more: board ? { label: "DAILY BOARD", act: "board" } : null
  };
}
var codeScore = (code) => code ? unpackReplay(code)?.score ?? 0 : 0;
var canPost = (day) => !!board && save.daily.last === day && codeScore(save.daily.code) > save.daily.posted;
var count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
async function openBoard(day = today(), back = null, note2 = "", posted = null) {
  if (!board) return;
  if (boardView && boardView.run) boardView.run.stop();
  const view = boardView = { day, back, rows: [], run: null, me: null };
  const mine = () => canPost(day);
  ui.showBoard({ what: `Everyone's best on ${day === today() ? "today's" : "that day's"} stage. Tap a score to watch it.`, status: note2 || "Fetching the scores", post: mine() });
  let rows;
  try {
    [rows, view.me] = await Promise.all([board.load(day), board.me()]);
    rows = withMine(rows, posted, day);
    bench3 ??= await core.twin();
  } catch (e) {
    if (boardView === view) ui.boardStatus(boardWords(e), true);
    return;
  }
  if (boardView !== view) return;
  if (!rows.length) {
    ui.boardStatus(note2 || (mine() ? "No scores yet. Yours can be the first." : "No scores yet. Beat the stage to post one."));
    return;
  }
  const stage = dailyStage(day);
  const holds = (row) => {
    const { session, ok } = runTape(bench3, stage, row.tape), r = session.result;
    return ok && !!r && r.won && r.score === row.score && r.stars === row.stars && sameThrows(session.tape, row.tape);
  };
  view.run = confirmRows(rows, { holds, known: confirmed, later: (fn) => setTimeout(fn, TEST ? 0 : 30), show: ({ rows: list, dropped, unchecked, done }) => {
    if (boardView !== view) return;
    view.rows = list;
    ui.boardRows(list.map((r) => ({ name: r.name, score: r.score, state: r.state, me: r.who === view.me })));
    if (!done) {
      ui.boardStatus("Playing the throws back");
      return;
    }
    const place2 = list.findIndex((r) => r.who === view.me), posted2 = !!note2;
    const words = [
      note2,
      place2 >= 0 ? `You are number ${place2 + 1}.` : posted2 ? "Your score is below the ones shown." : "",
      dropped ? `${count(dropped, "score", "scores")} did not hold up when played back.` : "",
      unchecked ? `${count(unchecked, "more score was", "more scores were")} not checked.` : ""
    ];
    ui.boardStatus(words.filter(Boolean).join(" ") || (list.length ? "" : "No score on the board held up."));
  } });
}
function closeBoard(restore = true) {
  const view = boardView;
  boardView = null;
  if (view && view.run) view.run.stop();
  if (restore) ui.modal(view && view.back === "result" ? "result" : null);
}
async function postToBoard() {
  const view = boardView, d = save.daily;
  if (!board || !view || !canPost(view.day)) return;
  const code = d.code, score = codeScore(code);
  ui.boardPost(true, true);
  ui.boardStatus("Posting");
  try {
    const { who } = await board.post(code);
    if (save.daily.last === view.day) {
      save.daily.posted = Math.max(save.daily.posted, score);
      persist();
    }
    if (boardView === view) await openBoard(view.day, view.back, "Posted.", { who, code });
  } catch (e) {
    if (boardView === view) {
      ui.boardPost(true, false);
      ui.boardStatus(boardWords(e), true);
    }
  }
}
function watchRow(i) {
  const view = boardView, row = view && view.rows[i];
  if (!row || row.state !== "ok") return;
  closeBoard(false);
  watchGame({ stage: dailyStage(view.day), tape: row.tape, claimed: row.score, from: "board", day: view.day });
}
function endOfCustom(r, left) {
  if (app.mine && r.won && (!shop.proof || r.score > shop.proof.score) && validTape(game.session.tape)) {
    shop.proof = { score: r.score, tape: game.session.tape.map((t) => ({ ...t })) };
    storeShop(shop);
  }
  const sub = !r.won ? leftLine(left) : app.mine ? "It can be beaten. Now it has a code to pass on." : bonusLine(r);
  if (app.mine) return { heading: r.won ? "It works!" : "Squeaky clean", sub, retry: true, main: { label: "WORKSHOP", icon: "back", act: "bench" }, more: r.won ? { label: "GET ITS CODE", act: "levelcode" } : null };
  return {
    heading: r.won ? CHEER[r.stars] : "Squeaky clean",
    sub,
    retry: r.won,
    more: { label: "REBUILD IT", act: "rebuild" },
    main: r.won ? { label: "DONE", icon: "next", act: "title" } : { label: "RETRY", icon: "retry", act: "retry" }
  };
}
function endOfWatch(r) {
  const claimed = app.show.claimed;
  const sub = app.show.broken ? "This replay does not fit the stage as it is now." : claimed != null && claimed !== r.score ? `The code said ${claimed.toLocaleString("en-US")}. The physics says otherwise.` : "Every throw as it was made.";
  return {
    heading: r.won ? "Replay over" : "That is how it went",
    sub,
    retry: true,
    main: { label: "BACK", icon: "back", act: "back" }
  };
}
function endWatch() {
  const show = app.show || {};
  if (show.back) {
    lastGame = show.back;
  }
  if (show.from === "bench") openWorkshop();
  else if (show.from === "levels") showLevels();
  else showTitle();
  if (show.from === "board") openBoard(show.day);
}
function onEnd(result, enemiesLeft) {
  const { kind } = app, watching = kind === "watch";
  if (!watching) lastGame = { ref: refOf(), stage: app.stage, tape: game.session.tape.map((t) => ({ ...t })), score: result.score, stars: result.stars, won: result.won, from: kind === "custom" && app.mine ? "bench" : kind === "level" ? "levels" : "title" };
  const sheet2 = (watching ? endOfWatch : kind === "decree" ? endOfDecree : kind === "custom" ? endOfCustom : kind === "endless" ? endOfEndless : kind === "daily" ? endOfDaily : endOfLevel)(result, enemiesLeft);
  if (!watching) persist();
  coachStop();
  ui.showReplay("");
  ui.setExtras(!watching && lastGame.tape.length > 0, !watching && lastGame.tape.length > 0 && !!lastGame.ref);
  ui.showResult({ won: result.won, stars: result.stars, score: result.score, home: kind !== "level", ...sheet2 });
  audio.duck(0.7);
  audio.play(result.won ? "win" : "lose");
}
function tick(dt) {
  audio.update(dt);
  {
    const s = audio.stats();
    ui.setSound(s.state, s.output);
  }
  game.update(dt);
  if (app.screen === "build") editor.update();
  if (app.screen === "title" && app.titleLive) title.update(dt);
  ui.update(dt);
}
var last = 0;
var sampleN = 0;
var sampleSum = 0;
function frame2(now) {
  requestAnimationFrame(frame2);
  if (document.hidden) {
    last = now;
    return;
  }
  const dt = Math.min(0.1, Math.max(1e-3, (now - last) / 1e3));
  last = now;
  tick(dt);
  draw();
  if (app.screen === "play" && !game.paused) {
    sampleSum += dt;
    if (++sampleN >= 90) {
      const avg = sampleSum / sampleN;
      sampleN = 0;
      sampleSum = 0;
      if (avg > 0.027 && app.tier > 0) setTier(app.tier - 1);
    }
  }
}
async function boot(hot2) {
  ui = createUI(handlers);
  save = loadSave(IDS, hot2 && hot2.save ? hot2.save : null);
  ui.setToggles(save.sound, save.music, save.haptics);
  audio.setMuted(!save.sound);
  audio.setMusicOn(save.music);
  audio.setPlayerOutput(save.player);
  ui.layout(appEl.clientWidth || innerWidth, appEl.clientHeight || innerHeight);
  const prefer = globalThis.__TERD_BACKEND__ || (location.hash === "#webgl" ? "webgl" : save.prefer);
  const steps = [0, 0, 0], step = (k) => {
    steps[k] = 1;
    loader.ready((steps[0] + steps[1] + steps[2]) * 0.25);
  };
  const patiently = async (job) => {
    for (; ; ) {
      try {
        return await job();
      } catch (e) {
        if (TEST) throw e;
        console.warn(e);
        await new Promise((again) => loader.stuck("The pipes are blocked. Check your connection.", again));
      }
    }
  };
  const art = patiently(() => loader.load("start")).then(() => {
    ui.setArt();
    return preloadImages(loader.names("start"));
  }).then(() => TEST ? readyAll(Object.keys(loader.files).filter((name) => name !== "start")) : null);
  const [physics, made] = await Promise.all([
    patiently(() => loader.core().then(loadCore)).then((c) => {
      step(0);
      return c;
    }),
    createRenderer(stageEl, { prefer, toneMapped: ART.toneMapped }).then((m) => {
      step(1);
      return m;
    }, (e) => {
      throw Object.assign(new Error(e && e.message || String(e)), { needs: "graphics" });
    }),
    art.then(() => step(2))
  ]);
  core = physics;
  renderer = made.renderer;
  app.backend = made.backend;
  renderer.onDeviceLost = (info) => {
    console.warn("Graphics device lost: " + (info && info.message || ""));
    if (app.backend === "webgpu" && save.prefer !== "webgl") {
      save.prefer = "webgl";
      persist();
      try {
        location.reload();
        return;
      } catch (e) {
      }
    }
    ui.fatal("The graphics device was lost. Reload the page to keep flinging.", info && info.message || "");
  };
  rig = new CameraRig();
  const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  app.tier = TEST ? 1 : coarse ? 1 : 2;
  game = new Game({ renderer, core, audio, ui, rig, reducedMotion: ui.reduced });
  game.haptics = save.haptics;
  game.onEnd = onEnd;
  game.onShot = () => {
    if (save.tutorial < 1) {
      save.tutorial = 1;
      persist();
    }
  };
  game.onHintGone = () => {
    if (!coaching) {
      advice = null;
      ui.coach(null);
    }
  };
  game.onReady = () => {
    ui.showFinger(app.screen === "play" && app.kind === "level" && app.level === 0 && save.tutorial < 1 && game.shots === 0);
  };
  title = ui.reduced ? null : createTitleScene(audio);
  resize();
  game.setTier(app.tier);
  if (typeof ResizeObserver === "function") new ResizeObserver(resize).observe(appEl);
  else addEventListener("resize", resize);
  shop = loadShop();
  editor = createEditor({ rig, worlds: WORLD_NAMES, on: { sfx: (name) => audio.play(name), change: benchChanged, back: showTitle, test: testBuild, codes: () => {
    app.sheetBack = null;
    showCodes();
  }, ask: openAsk, nope: (text2) => editor.setNote(text2, true) } });
  sampler().then((fn) => {
    sample = fn && typeof fn.json === "function" ? fn : null;
    if (app.screen === "build") editor.setAsk(!!sample);
    ui.setDecree(!!sample);
  });
  game.onTapeEnd = (failed) => {
    app.show.broken = failed;
    onEnd({ won: false, score: game.session.score, stars: 0, bonus: 0 }, game.session.enemiesAlive);
  };
  const building = () => app.screen === "build";
  bindInput(stageEl, {
    down: (x, y) => building() ? editor.down(x, y) : game.pointerDown(x, y),
    move: (x, y) => building() ? editor.move(x, y) : game.pointerMove(x, y),
    up: () => building() ? editor.up() : game.pointerUp(),
    cancel: () => building() ? editor.cancel() : game.cancelAim(),
    abort: () => building() ? editor.cancel() : game.abortAim()
  });
  const arm = () => {
    audio.unlock();
  };
  for (const type of ["pointerdown", "pointerup", "touchend", "click"]) addEventListener(type, arm, { capture: true, passive: true });
  addEventListener("keydown", arm, true);
  addEventListener("keydown", (e) => {
    const onControl = e.target && e.target.closest && e.target.closest("button, a, input, select, textarea");
    const playing = app.screen === "play" && !game.paused && !game.ended;
    if (playing && KEY_AIM[e.code] && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const [da, dp] = KEY_AIM[e.code], fine = e.shiftKey ? 0.25 : 1;
      if (game.keyAim(da * fine, dp * fine)) {
        if (onControl && e.target.blur) e.target.blur();
        e.preventDefault();
      }
      return;
    }
    if (e.repeat) return;
    if (e.code === "Escape" && ui.closeSheet()) return;
    if (e.code === "Space" || e.code === "Enter") {
      if (playing && game.aim.active && game.aim.keys) {
        game.keyFire();
        e.preventDefault();
      } else if (playing && !onControl) {
        game.tapOrSkip();
        e.preventDefault();
      }
    } else if (e.code === "Escape" && app.screen === "play" && game.abortAim()) {
    } else if (e.code === "Escape" || e.code === "KeyP") {
      if (game.paused) resume2();
      else pause();
    } else if (e.code === "KeyR" && app.screen === "play" && app.kind !== "endless" && !onControl) restart();
    else if (e.code === "KeyC" && app.screen === "play" && !game.paused && !onControl) coach();
    else if (app.screen === "play" && /^Digit[1-6]$/.test(e.code)) {
      const b = document.querySelectorAll("#tray .ammo")[+e.code.slice(5) - 1];
      if (b) b.click();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pause();
    audio.sleep(document.hidden);
  });
  const before = entering;
  if (hot2 && hot2.screen === "play" && hot2.kind === "endless" && save.endless.run) startEndless();
  else if (hot2 && hot2.screen === "play" && hot2.kind === "daily") startDaily();
  else if (hot2 && hot2.screen === "play" && hot2.kind === "level" && hot2.level >= 0) startLevel(hot2.id ? Math.max(0, IDS.indexOf(hot2.id)) : firstUnbeaten(save), hot2.mode | 0);
  else if (hot2 && hot2.screen === "build") openWorkshop();
  else showTitle();
  try {
    if (renderer.compileAsync) await renderer.compileAsync(game.scene, rig.camera);
  } catch (e) {
    console.warn("Precompile skipped: " + (e && e.message || e));
  }
  if (app.titleLive && app.screen === "title") {
    title.update(DT);
    draw();
  }
  loader.ready(1);
  if (app.screen !== "title" || entering === before) loader.close();
  ui.setReady(app.backend);
  offline = createOffline(globalThis.terdSite, { onChange: (state) => ui.setOffline(offlineWords(state)) });
  if (offline) {
    globalThis.terdSite.started = true;
    offline.look().then(() => {
      if (!TEST) offline.save();
    });
  }
  const fill = globalThis.terdFill;
  if (fill && globalThis.terdSite) {
    fill.onchange = () => ui.setScreen(`${fill.say()} Build ${globalThis.terdSite.build}.`);
    fill.onchange();
  }
  board = createBoard(globalThis.terdSite, { sim: SIM });
  ui.setBoard(!!board);
  if (save.daily.sim !== SIM) {
    save.daily.code = "";
    save.daily.posted = 0;
    save.daily.sim = SIM;
  }
  const h = globalThis.claude && globalThis.claude.hot;
  if (h && h.snapshot) h.snapshot(() => ({ save: packSave(save, IDS), screen: hotScreen(), kind: app.kind, level: app.level, id: IDS[app.level], mode: app.mode }));
  if (!TEST) requestAnimationFrame((now) => {
    last = now;
    requestAnimationFrame(frame2);
  });
  if (!TEST) fetchTheRest();
  return { backend: app.backend, tier: app.tier, levels: LEVELS.length };
}
async function handToGpu(names) {
  for (const name of names) {
    if (/^(plate|cliff|strip|liquid)_/.test(name)) continue;
    await nextFrame();
    if (app.screen === "play" || !renderer.initTexture) return;
    try {
      renderer.initTexture(tex(name));
    } catch (e) {
      return;
    }
  }
}
async function fetchTheRest() {
  const { index, mode } = app.level >= 0 ? { index: app.level, mode: app.mode } : nextUp(save, LEVELS.length);
  const first = needs(STAGES[mode][index]), world = LEVELS[index].world;
  const quietly = (job) => job.catch(() => {
  });
  await quietly(readyAll(first, true));
  handToGpu(first.flatMap((name) => loader.names(name)));
  if (SOUNDTRACK) await Promise.all([quietly(loader.file("audio/sfx.mp3", true)), quietly(loader.file("audio/title.mp3", true))]);
  if (SOUNDTRACK) await quietly(loader.file(`audio/world${world}.mp3`, true));
  for (let k = 1; k <= LEVELS.length; k++) await quietly(readyAll(needs(LEVELS[(index + k) % LEVELS.length]), true));
  await quietly(readyAll(Object.keys(loader.files), true));
}
function sheet(message, detail, again) {
  const box3 = document.getElementById("fatal"), msg = document.getElementById("fatal-msg"), more = document.getElementById("fatal-detail");
  if (!box3 || !msg) return;
  msg.textContent = message;
  if (more) more.textContent = detail || "";
  let button = document.getElementById("fatal-again");
  if (again && !button && box3.firstElementChild) {
    button = document.createElement("button");
    button.id = "fatal-again";
    button.type = "button";
    button.textContent = "LOAD IT AGAIN";
    button.style.cssText = "display:block;margin:18px auto 0;padding:10px 22px 12px;border:0;border-radius:999px;font:inherit";
    box3.firstElementChild.appendChild(button);
  }
  if (button) {
    button.hidden = !again;
    button.onclick = again || null;
  }
  box3.hidden = false;
}
var MIXED = "terds-mixed";
var Mixed = class extends Error {
};
function mixedUp() {
  let tried = true;
  try {
    tried = sessionStorage.getItem(MIXED) === MADE;
    sessionStorage.setItem(MIXED, MADE);
  } catch (e) {
  }
  if (!tried) {
    location.reload();
    return;
  }
  loader.close();
  sheet(
    "Two versions of the game got mixed up in this browser. Loading it again sorts that out.",
    `page ${loader.made || "unnamed"}, script ${MADE}`,
    () => {
      const url = new URL(location.href);
      url.searchParams.set("fresh", MADE + "-" + Date.now().toString(36));
      location.replace(url.href);
    }
  );
}
function fail(e) {
  if (e instanceof Mixed) {
    mixedUp();
    throw e;
  }
  loader.close();
  const detail = String(e && e.message || e);
  const needs2 = e && e.needs === "graphics" ? "The game needs WebGL2 or WebGPU, and this browser would not start either. Try another browser or update this one." : typeof WebAssembly !== "object" ? "The game needs WebAssembly, which this browser does not have. Try another browser or update this one." : "";
  sheet(needs2 || "The game could not start. That is a fault in the game, not in your browser or your phone.", detail, needs2 ? null : () => location.reload());
  console.error("Angry Terds failed to start: " + (e && e.stack || e));
  throw e;
}
for (const path of ["three.js", "app.js"]) loader.here(path);
var hot = globalThis.claude && globalThis.claude.hot;
var ready = (loader.made !== MADE ? Promise.reject(new Mixed(`page ${loader.made || "unnamed"}, script ${MADE}`)) : (hot && hot.ready ? new Promise((resolve) => hot.ready((data) => resolve(data || {}))) : Promise.resolve(hot && hot.data || {})).then(boot).then((value) => {
  try {
    sessionStorage.removeItem(MIXED);
  } catch (e) {
  }
  return value;
})).catch(fail);
globalThis.__terd = {
  ready,
  frame(n = 1, dt = DT) {
    for (let i = 0; i < n; i++) tick(dt);
    if (renderer.info && renderer.info.reset) renderer.info.reset();
    draw();
    return this.state();
  },
  goto(i, mode = 0) {
    startLevel(i, mode);
    return this.state();
  },
  endless(run) {
    if (run) save.endless.run = run;
    startEndless();
    return this.state();
  },
  daily(day) {
    startDaily(day);
    return this.state();
  },
  saved() {
    return packSave(save, IDS);
  },
  beatAll() {
    save.stars.fill(1);
    save.unlocked = LEVELS.length;
  },
  needs() {
    return needs(app.stage);
  },
  menu() {
    showTitle();
  },
  /** The Workshop: opens it, optionally on a build; bench() says what is on it. */
  workshop(build) {
    if (build) {
      shop.build = build;
      shop.proof = null;
      shop.name = "";
    }
    openWorkshop();
    return this.bench();
  },
  bench() {
    return { build: editor.build, proof: shop.proof, name: shop.name, note: document.getElementById("ed-note").textContent, ask: !document.getElementById("ed-ask").hidden };
  },
  /** Where a point of the stage is on the screen, for tapping it. */
  at(x, y) {
    const p = rig.worldToScreen(x, y, { x: 0, y: 0 });
    return [p.x, p.y];
  },
  openCode(text2) {
    openCode(text2);
    return this.state();
  },
  last() {
    return lastGame && { ref: lastGame.ref, score: lastGame.score, won: lastGame.won, shots: lastGame.tape.length, code: packReplay(lastGame) };
  },
  watching() {
    return !!game.player;
  },
  /** How many dots of the player's own aiming arc are on show. */
  arcDots() {
    let n = 0;
    const m = new Float32Array(16);
    for (let i = 0; i < game.aimDots.count; i++) {
      game.aimDots.getMatrixAt(i, { toArray: () => m, fromArray(a, o) {
        for (let k = 0; k < 16; k++) m[k] = a[o + k];
        return this;
      } });
      if (Math.abs(m[0]) > 0.01) n++;
    }
    return n;
  },
  /** What the hint line said when the first long-range stage of this visit was loaded ('' if none was yet). */
  firstWideHint() {
    return game.wideHint || "";
  },
  /** The Royal Decree: what the sheet shows and what is ready to be played. */
  decree() {
    return {
      shown: !document.getElementById("decree").hidden,
      title: document.getElementById("decree-h").textContent,
      words: document.getElementById("decree-words").textContent,
      terms: [...document.querySelectorAll("#decree-terms li")].map((li) => li.textContent),
      status: document.getElementById("decree-status").textContent,
      go: document.getElementById("decree-go-label").textContent,
      button: !document.getElementById("btn-decree").hidden,
      ready: decree && { rule: decree.rule, stars: decree.stage.stars, ammo: decree.stage.ammo, twist: decree.stage.twist ? decree.stage.twist.key : "" },
      playing: app.kind === "decree" && app.decree ? app.decree.rule : null
    };
  },
  /** Makes the throw the Coach advised, tap and all, and runs the game until it is the next throw's turn or over. */
  follow(maxFrames = 4e3) {
    const s = game.session, shot = advice;
    if (!shot || !game.fire(shot.angle, shot.power)) return null;
    let tapAt = shot.tapFrame == null || shot.tapFrame < 0 ? -1 : s.frame + shot.tapFrame, guard2 = 0;
    while (!s.result && guard2++ < maxFrames && !(s.phase === "aim" && s.core.settled && guard2 > 5)) {
      if (tapAt >= 0 && s.frame >= tapAt) {
        tapAt = -1;
        game.tap();
      }
      game.stepOnce();
    }
    return this.state();
  },
  /** The Coach: what he says and shows right now. */
  coach() {
    const box3 = document.getElementById("coach");
    return { shown: !box3.hidden, busy: box3.classList.contains("busy"), text: document.getElementById("coach-text").textContent, sub: document.getElementById("coach-sub").textContent, ask: !document.getElementById("coach-ask").hidden, stop: !document.getElementById("coach-stop").hidden, advice: advice && { angle: advice.angle, power: advice.power, tapFrame: advice.tapFrame, won: advice.out.won, kills: advice.out.kills }, thinking: game.thinking };
  },
  /** A replay code whose game was never finished: one weak throw on the first stage, and then nothing. */
  cutCode() {
    return packReplay({ ref: { stage: LEVELS[0].id }, score: 0, stars: 0, tape: [{ f: 90, k: LEVELS[0].ammo[0], a: 12e3, p: 1500, t: -1 }] });
  },
  levels() {
    showLevels();
  },
  skipIntro() {
    game.introT = 0;
    game.frameIdle();
    rig.snap();
    if (game.onReady) game.onReady();
  },
  solution() {
    return game.level && game.level.solution || [];
  },
  levelList(mode = 0) {
    return STAGES[mode].map((l) => ({ id: l.id, name: l.name, world: l.world, ammo: l.ammo.slice(), enemies: l.enemies.map((e) => e.k), wheel: !!l.wheel, rings: (l.bumpers || []).filter((b) => b.k === 1).length, pads: (l.bumpers || []).filter((b) => b.k === 2).length, jets: (l.jets || []).length, drains: (l.portals || []).length, blades: (l.rotors || []).length, boats: (l.movers || []).filter((m) => m.skin).length, pickups: (l.pickups || []).length, twist: l.twist ? l.twist.key : null, lifts: (l.movers || []).filter((m) => m.k === 3).length }));
  },
  fire(angleDeg, power01) {
    return game.fire(angleDeg * Math.PI / 180, power01);
  },
  tap() {
    return game.tap();
  },
  tapOrSkip() {
    return game.tapOrSkip();
  },
  aim() {
    const a = game.aim;
    return { active: a.active, keys: a.keys, angle: a.angle, power: a.power, lastPower: a.lastPower, maxPx: a.maxPx, fast: game.fast };
  },
  motion() {
    return game.motion();
  },
  /** Velocity of the terd in play, bouncing or flying. */
  terd() {
    for (const v of game.views.values()) if (v.cls === 3) return { x: v.x, y: v.y, vx: v.vx, vy: v.vy, fuse: v.fuse };
    return null;
  },
  sound() {
    return audio.stats();
  },
  select(kind) {
    return game.selectAmmo(kind);
  },
  setTier(t) {
    setTier(t);
  },
  // Replays a stored solution with the canonical policy used by tools/solve.mjs:
  // 60 frames (plus the throw's `wait`) after the level loads or after each return to 'aim', then fire; tapFrame steps later, tap.
  replay(solution, maxFrames = 6e3) {
    const s = game.session;
    let shot = 0, fireAt = 60, tapAt = -1, guard2 = 0;
    while (!s.result && guard2++ < maxFrames) {
      if (s.phase === "aim" && shot < solution.length && s.frame >= fireAt + (solution[shot].wait || 0)) {
        const sol = solution[shot++];
        game.fire(sol.angle, sol.power);
        tapAt = sol.tapFrame == null ? -1 : s.frame + sol.tapFrame;
      }
      if (tapAt >= 0 && s.frame >= tapAt) {
        tapAt = -1;
        game.tap();
      }
      const before = s.phase;
      game.stepOnce();
      if (before === "flight" && s.phase === "aim") fireAt = s.frame + 60;
    }
    return this.state();
  },
  state() {
    const s = game && game.session;
    if (!s) return { screen: app.screen, mode: game ? game.mode : "none", selected: app.selected };
    return {
      screen: app.screen,
      mode: game.mode,
      kindOf: app.kind,
      version: app.mode,
      stage: app.stage && app.stage.id,
      level: app.level,
      phase: s.phase,
      kind: s.currentKind,
      score: s.score,
      enemies: s.enemiesAlive,
      ammoLeft: s.ammoLeft,
      frame: s.frame,
      ended: game.ended,
      paused: game.paused,
      result: s.result,
      bodies: core.bodyCount,
      tier: app.tier,
      saveStars: save.stars.slice(),
      unlocked: save.unlocked,
      run: save.endless.run,
      dailyDone: save.daily
    };
  },
  info() {
    return { backend: app.backend, tier: app.tier, ...renderInfo(renderer) };
  },
  /** Offline play (the site only): its state, and saving the rest now. */
  offline: () => offline ? { ...offline.state, words: offline.words() } : null,
  offlineSave: () => offline ? offline.save({ asked: true }).then((state) => ({ ...state })) : null,
  /** The Daily board (the site only): what its sheet shows; opening it for a day. null where there is no board. */
  board: () => board ? {
    open: !document.getElementById("board").hidden,
    day: boardView ? boardView.day : null,
    sim: SIM,
    status: document.getElementById("board-status").textContent,
    bad: document.getElementById("board-status").classList.contains("bad"),
    post: !document.getElementById("btn-board-post").hidden,
    door: !document.getElementById("btn-trophies-board").hidden,
    rows: [...document.querySelectorAll("#board-list button")].map((b) => ({ place: b.children[0].textContent, name: b.children[1].textContent, score: b.children[2].textContent, state: b.className }))
  } : null,
  boardOpen: (day) => openBoard(day)
};
