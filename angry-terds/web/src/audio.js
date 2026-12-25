// WebAudio for Angry Terds. No network, no Math.random.
// With a sound pack (the soundtrack and effects rendered by Pulse Studio, see tools/audio) it plays recordings;
// without one, while it is still decoding, or if a browser cannot decode it, the synthesizer below plays instead.
// createAudio({ pack }): pack = { manifest: { sync, sfx: { name: [start, seconds, gain] }, music: { name: { start, length } } },
//   read(file) -> Promise<ArrayBuffer> }. Effects named x, x_2, x_3 are takes of one sound, played in turn.
//
// createAudio({ contextFactory }) -> {
//   unlock(), setMuted(b), setMusicOn(b), ready, play(name, { gain, pitch, pan }),
//   music('menu' | 'game' | null), duck(amount01), update(dt), stats() }
// duck(0) is full music, duck(1) is the deepest duck. contextFactory and stats() are test seams;
// a factory may return an OfflineAudioContext.
//
// Graph: voice -> [pan] -> sfx bus ----------------------> limiter -> soft clip -> destination
//        note  -> track -> music bus -> duck gain -------^

const MAX_VOICES = 24;
const RATE_LIMIT = 0.03;
const MASTER = 0.8;
const SFX_LEVEL = 0.8;
const MUSIC_LEVEL = 0.32;
const LOOKAHEAD = 0.2;
const FLOOR = 0.0001;

const clamp = (v, lo, hi, fallback) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- synth primitives

// A value is a number or a list of points spread evenly over the duration (all > 0).
function glide(param, value, scale, t0, dur) {
  if (!Array.isArray(value)) { param.setValueAtTime(value * scale, t0); return; }
  param.setValueAtTime(value[0] * scale, t0);
  for (let i = 1; i < value.length; i++) {
    param.exponentialRampToValueAtTime(value[i] * scale, t0 + (dur * i) / (value.length - 1));
  }
}

function envelope(param, t0, dur, peak, attack = 0.005, hold = 0) {
  const top = t0 + Math.min(attack, dur * 0.5);
  param.setValueAtTime(0, t0);
  param.linearRampToValueAtTime(peak, top);
  if (hold > 0) param.setValueAtTime(peak, Math.min(top + hold, t0 + dur * 0.9));
  param.exponentialRampToValueAtTime(FLOOR, t0 + dur);
  param.setValueAtTime(0, t0 + dur + 0.005);
}

function biquad(ctx, type, q) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  return f;
}

// One play() call or one music note: owns its nodes and frees them when the last source ends.
function makeVoice(ctx, noise, out, pitch, onFree) {
  const voice = { ctx, noise, out, pitch, t: ctx.currentTime, end: ctx.currentTime, nodes: [], sources: [], live: 0, freed: false };
  voice.free = () => {
    if (voice.freed) return;
    voice.freed = true;
    for (const n of voice.sources) { n.onended = null; n.disconnect(); }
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
  src.onended = () => { if (--voice.live <= 0) voice.free(); };
  if (offset === undefined) src.start(t0); else src.start(t0, offset);
  src.stop(stopAt);
}

function addLfo(voice, target, { rate, depth, type = 'sine' }, t0, stopAt) {
  const osc = voice.ctx.createOscillator();
  const amount = keep(voice, voice.ctx.createGain());
  osc.type = type;
  osc.frequency.value = rate;
  amount.gain.value = depth;
  osc.connect(amount).connect(target);
  startSource(voice, osc, t0, stopAt);
}

// source -> filter (or parallel formant band passes) -> envelope -> out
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
    const f = keep(voice, biquad(voice.ctx, 'bandpass', o.q ?? 6));
    glide(f.frequency, freq, voice.pitch, voice.t + (o.at ?? 0), o.dur);
    src.connect(f).connect(amp);
  }
}

// Oscillator: { f, to?, type, at, dur, gain, attack, hold, filter, cut, q, wob, vib, formants }
function tone(voice, o) {
  const t0 = voice.t + (o.at ?? 0);
  const osc = voice.ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  glide(osc.frequency, o.f, voice.pitch, t0, o.dur);
  shape(voice, osc, o, t0);
  if (o.vib) addLfo(voice, osc.frequency, o.vib, t0, t0 + o.dur + 0.02);
  startSource(voice, osc, t0, t0 + o.dur + 0.02);
}

// Looped noise from a shared buffer, same options as tone() minus the oscillator ones.
function hiss(voice, o) {
  const t0 = voice.t + (o.at ?? 0);
  const src = voice.ctx.createBufferSource();
  src.buffer = voice.noise;
  src.loop = true;
  shape(voice, src, o, t0);
  startSource(voice, src, t0, t0 + o.dur + 0.02, (o.at ?? 0) * 7.3 % 1.5);
}

// ---------------------------------------------------------------- recipes

const FARTS = [
  { f: [190, 130, 85], dur: 0.42, rate: 27, depth: 420 },
  { f: [150, 210, 90], dur: 0.55, rate: 21, depth: 380 },
  { f: [240, 160, 120], dur: 0.3, rate: 36, depth: 500 },
  { f: [120, 100, 140, 70], dur: 0.6, rate: 17, depth: 300 },
];

function fart(v, rnd, level = 1) {
  const k = FARTS[Math.floor(rnd() * FARTS.length)];
  const wob = { rate: k.rate, depth: k.depth, type: 'square' };
  tone(v, { type: 'sawtooth', f: k.f, dur: k.dur, gain: 0.55 * level, hold: k.dur * 0.5, filter: 'lowpass', cut: 750, q: 7, wob });
  tone(v, { type: 'square', f: k.f.map((x) => x * 2.02), dur: k.dur * 0.9, gain: 0.14 * level, filter: 'bandpass', cut: 620, q: 2, wob });
  hiss(v, { dur: k.dur, gain: 0.3 * level, filter: 'lowpass', cut: [900, 500], q: 5, wob });
}

const burst = (v, at, dur, cut, gain, q = 1.2, filter = 'bandpass') => hiss(v, { at, dur, gain, filter, cut, q, attack: 0.002 });
const ping = (v, at, f, dur, gain, type = 'sine') => tone(v, { at, f, dur, gain, type, attack: 0.002 });
const blup = (v, at, f, gain) => tone(v, { at, f: [f, f * 0.42], dur: 0.17, gain });

// a swell of filtered air: rises for `attack` seconds, then dies away
const swoosh = (v, at, dur, cut, gain, attack) => hiss(v, { at, dur, gain, attack, filter: 'bandpass', cut, q: 1.8 });

function splat(v) {
  burst(v, 0, 0.2, [2600, 420], 0.9, 1.4);
  burst(v, 0.03, 0.14, [1400, 300], 0.45, 4);
  blup(v, 0.02, 420, 0.55);
}

function knock(v, at, f, gain) {
  ping(v, at, [f, f * 0.8], 0.13, gain, 'triangle');
  ping(v, at, f * 2.7, 0.05, gain * 0.4);
  burst(v, at, 0.03, 1800, gain * 0.7);
}

function clinks(v, at, freqs, dur, gain) {
  freqs.forEach((f, i) => ping(v, at + i * 0.012, f, dur * (1 - i * 0.12), gain / (1 + i * 0.4)));
}

function thud(v, at, gain) {
  tone(v, { at, f: [230, 90], dur: 0.2, gain, type: 'triangle' });
  burst(v, at, 0.11, [900, 250], gain, 0.8, 'lowpass');
}

function crumble(v, rnd, at, count, cut, gain) {
  for (let i = 0; i < count; i++) {
    burst(v, at + i * 0.045 + rnd() * 0.02, 0.05 + rnd() * 0.05, cut * (0.6 + rnd() * 0.8), gain * (1 - i / (count + 2)), 2.5);
  }
}

function bubbles(v, rnd, count) {
  for (let i = 0; i < count; i++) {
    const f = 420 + i * 95 + rnd() * 160;
    ping(v, i * 0.055, [f, f * 1.9], 0.07, 0.4);
  }
}

function flush(v, rnd) {
  hiss(v, { dur: 1.25, gain: 0.6, attack: 0.12, hold: 0.6, filter: 'bandpass', cut: [1500, 800, 260], q: 2.5, wob: { rate: 11, depth: 220 } });
  for (let i = 0; i < 9; i++) blup(v, 0.25 + i * 0.11, 520 - i * 32 + rnd() * 90, 0.3);
  burst(v, 0, 0.06, 3200, 0.8, 1);
  clinks(v, 0.01, [1870, 2930, 4100], 0.22, 0.25);
}

function explode(v, rnd) {
  hiss(v, { dur: 1.1, gain: 1, attack: 0.003, filter: 'lowpass', cut: [3800, 900, 180], q: 0.8 });
  tone(v, { f: [220, 70, 36], dur: 0.8, gain: 0.8 });
  tone(v, { type: 'sawtooth', f: [330, 80], dur: 0.35, gain: 0.3, filter: 'lowpass', cut: 1100 });
  crumble(v, rnd, 0.12, 7, 1400, 0.35);
}

function sizzle(v, rnd) {
  hiss(v, { dur: 1.2, gain: 0.3, attack: 0.04, hold: 0.55, filter: 'highpass', cut: [2400, 3400], q: 0.7, wob: { rate: 23, depth: 700, type: 'square' } });
  for (let i = 0; i < 14; i++) {
    const f = 600 + rnd() * 1500;
    ping(v, i * 0.075 + rnd() * 0.03, [f, f * 1.7], 0.04, 0.16);
  }
}

function note(v, at, f, dur, gain) {
  tone(v, { at, type: 'sawtooth', f, dur, gain, attack: 0.02, hold: dur * 0.6, filter: 'lowpass', cut: [900, 2600, 1500], q: 2 });
  tone(v, { at, type: 'square', f: f * 0.5, dur, gain: gain * 0.35, attack: 0.02, hold: dur * 0.6, filter: 'lowpass', cut: 900 });
}

function fanfare(v, rnd) {
  [[0, 392, 0.13], [0.14, 523, 0.13], [0.28, 659, 0.13], [0.42, 784, 0.3], [0.76, 659, 0.13], [0.9, 784, 0.6]]
    .forEach(([at, f, dur]) => note(v, at, f, dur, 0.34));
  const t = v.t;
  v.t = t + 1.55;
  fart(v, rnd, 0.6);
  v.t = t;
}

function trombone(v) {
  [[0, 311, 0.34], [0.38, 294, 0.34], [0.76, 277, 0.34], [1.14, 262, 0.85]].forEach(([at, f, dur], i) => {
    const vib = { rate: 5.5, depth: i === 3 ? 7 : 2 };
    tone(v, { at, type: 'sawtooth', f: [f * 1.05, f, f, f * (i === 3 ? 0.9 : 1)], dur, gain: 0.42, attack: 0.05, hold: dur * 0.6, filter: 'lowpass', cut: [500, 1500, 700], q: 4, vib });
  });
}

// Formant-ish animal voice: buzzy source through two or three band passes.
function voiceBlip(v, at, f, dur, forms, extra = {}) {
  tone(v, { at, type: 'sawtooth', f, dur, gain: 1, attack: 0.025, hold: dur * 0.55, formants: forms, q: 5, ...extra });
}

const ANIMALS = [
  (v) => { // monkey: ooh-ah
    voiceBlip(v, 0, [380, 470], 0.16, [380, 900]);
    voiceBlip(v, 0.19, [560, 760, 500], 0.24, [820, 1400]);
  },
  (v) => { // llama: hum then spit
    voiceBlip(v, 0, [230, 260, 250], 0.34, [300, 850], { vib: { rate: 9, depth: 9 } });
    burst(v, 0.37, 0.09, [3000, 1200], 0.8, 1.5);
    blup(v, 0.38, 700, 0.25);
  },
  (v) => { // hippo: honk honk
    voiceBlip(v, 0, [190, 170], 0.18, [420, 1100]);
    voiceBlip(v, 0.22, [170, 120], 0.32, [480, 900]);
  },
  (v) => voiceBlip(v, 0, [420, 780, 640, 330], 0.55, [[500, 1000, 700], [1300, 2300, 1500]], { vib: { rate: 7, depth: 18 } }),
  (v) => { // elephant trumpet
    voiceBlip(v, 0, [330, 660, 620, 440], 0.6, [900, 1700, 2600], { vib: { rate: 17, depth: 30 }, q: 3 });
    hiss(v, { dur: 0.5, gain: 0.2, attack: 0.08, filter: 'bandpass', cut: [1200, 2400], q: 3 });
  },
  (v) => voiceBlip(v, 0, [140, 175, 165, 115], 0.75, [[260, 560, 420], [700, 950, 750]], { vib: { rate: 5, depth: 4 } }),
];

// name -> (voice, rnd). Looked up with Object.hasOwn so unknown names stay silent.
const SOUNDS = {
  ui_tap: (v) => { ping(v, 0, [520, 980], 0.07, 0.45); burst(v, 0, 0.02, 2500, 0.25); },
  ui_back: (v) => ping(v, 0, [700, 330], 0.1, 0.45),
  stretch: (v) => {
    const wob = { rate: 31, depth: 260, type: 'sawtooth' };
    tone(v, { type: 'sawtooth', f: [150, 215], dur: 0.16, gain: 0.3, hold: 0.07, filter: 'bandpass', cut: [700, 1100], q: 6, wob });
    tone(v, { type: 'triangle', f: [310, 430], dur: 0.14, gain: 0.14, vib: { rate: 31, depth: 24 } });
  },
  launch: (v, rnd) => { burst(v, 0, 0.05, [2200, 800], 0.8, 2); ping(v, 0, [300, 120], 0.09, 0.4, 'triangle'); fart(v, rnd); },
  fart: (v, rnd) => fart(v, rnd),
  whoosh: (v) => hiss(v, { dur: 0.42, gain: 0.55, attack: 0.16, filter: 'bandpass', cut: [350, 2200, 600], q: 2.2 }),
  ability_boost: (v, rnd) => {
    fart(v, rnd);
    tone(v, { type: 'sawtooth', f: [110, 520], dur: 0.5, gain: 0.3, attack: 0.05, filter: 'lowpass', cut: [500, 2400], q: 6, vib: { rate: 34, depth: 40 } });
    hiss(v, { dur: 0.55, gain: 0.35, attack: 0.1, filter: 'bandpass', cut: [500, 2600], q: 1.5 });
  },
  ability_split: (v) => {
    for (let i = 0; i < 3; i++) {
      burst(v, i * 0.09, 0.06, [3400 - i * 300, 1100], 0.85, 1.4);
      ping(v, i * 0.09 + 0.008, [820 + i * 140, 360], 0.06, 0.3);
    }
  },
  ability_spray: (v, rnd) => {
    hiss(v, { dur: 0.55, gain: 0.7, attack: 0.02, hold: 0.2, filter: 'bandpass', cut: [2400, 900], q: 1.3, wob: { rate: 38, depth: 700, type: 'square' } });
    for (let i = 0; i < 7; i++) blup(v, i * 0.065 + rnd() * 0.02, 300 + rnd() * 500, 0.3);
  },
  ability_acid: (v, rnd) => {
    hiss(v, { dur: 0.5, gain: 0.4, attack: 0.02, filter: 'highpass', cut: [1800, 4200], q: 0.8 });
    for (let i = 0; i < 9; i++) ping(v, i * 0.045, [500 + rnd() * 900, 2200], 0.04, 0.22);
    blup(v, 0, 380, 0.4);
  },
  ability_slam: (v) => {
    tone(v, { type: 'triangle', f: [1900, 1200, 320], dur: 0.7, gain: 0.34, attack: 0.04, hold: 0.45, vib: { rate: 8, depth: 14 } });
    hiss(v, { dur: 0.7, gain: 0.16, attack: 0.4, filter: 'bandpass', cut: [2000, 500], q: 3 });
  },
  ability_bomb: (v, rnd) => {
    hiss(v, { dur: 0.36, gain: 0.2, filter: 'highpass', cut: 3800 });
    for (let i = 0; i < 4; i++) ping(v, i * 0.09, 1500 + i * 180, 0.035, 0.32, 'square');
    v.t += 0.38;
    explode(v, rnd);
    v.t -= 0.38;
  },
  splat: (v) => splat(v),
  hit_wood: (v) => knock(v, 0, 340, 0.7),
  hit_glass: (v) => { clinks(v, 0, [1760, 2637, 3951], 0.2, 0.38); burst(v, 0, 0.015, 4000, 0.3); },
  hit_stone: (v) => { thud(v, 0, 0.7); burst(v, 0, 0.025, 1500, 0.4); },
  break_wood: (v, rnd) => { knock(v, 0, 280, 0.8); burst(v, 0, 0.09, [3000, 900], 0.9, 1); crumble(v, rnd, 0.05, 6, 1700, 0.6); },
  break_glass: (v, rnd) => {
    burst(v, 0, 0.14, 4200, 0.8, 0.8, 'highpass');
    clinks(v, 0.01, [2093, 2793, 3322, 4435, 5274], 0.55, 0.3);
    for (let i = 0; i < 8; i++) ping(v, 0.08 + i * 0.05, 2200 + rnd() * 3000, 0.07, 0.14);
  },
  break_stone: (v, rnd) => { thud(v, 0, 0.9); crumble(v, rnd, 0.04, 9, 850, 0.75); },
  enemy_hit: (v) => tone(v, { type: 'square', f: [620, 1250, 760], dur: 0.14, gain: 0.3, filter: 'bandpass', cut: 1600, q: 2 }),
  enemy_die_soap: (v, rnd) => { bubbles(v, rnd, 8); burst(v, 0, 0.3, [1500, 3500], 0.2, 2); },
  enemy_die_tp: (v) => {
    tone(v, { type: 'triangle', f: [180, 620, 300, 480], dur: 0.55, gain: 0.55, vib: { rate: 19, depth: 90 } });
    hiss(v, { at: 0.08, dur: 0.45, gain: 0.3, filter: 'bandpass', cut: 2000, q: 1.5, wob: { rate: 26, depth: 1100 } });
  },
  enemy_die_spray: (v) => {
    hiss(v, { dur: 0.5, gain: 0.5, attack: 0.03, hold: 0.3, filter: 'highpass', cut: [2000, 5000] });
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
    ping(v, 0, 2350, 0.15, 0.1, 'triangle');
  },
  win: (v, rnd) => fanfare(v, rnd),
  lose: (v) => trombone(v),
  score_tick: (v) => ping(v, 0, [1300, 1500], 0.045, 0.3, 'triangle'),
  ...Object.fromEntries(ANIMALS.map((fn, i) => [`animal_${i}`, fn])),
  // stand-ins for the recorded voices and the newer effects, used only if the sound pack cannot be decoded
  ...Object.fromEntries(['monkey', 'llama', 'boar', 'raccoon'].flatMap((who, i) => ['throw', 'happy', 'idle', 'pick', 'sad'].map((mood) => [`voice_${who}_${mood}`, ANIMALS[i]]))),
  toilet_scream: (v) => voiceBlip(v, 0, [430, 640, 600], 0.4, [[480, 820, 800], [950, 1300, 1250]], { vib: { rate: 9, depth: 18 } }),
  toilet_giggle: (v) => { for (let i = 0; i < 4; i++) voiceBlip(v, i * 0.1, [640 - i * 20, 700 - i * 20], 0.07, [[340, 520], [2000, 1700]]); },
  king_roar: (v) => voiceBlip(v, 0, [120, 170, 105], 0.8, [[480, 700, 480], [950, 1150, 900]], { vib: { rate: 22, depth: 14 } }),
  terd_pop: (v, rnd) => { splat(v, rnd); ping(v, 0, [190, 60], 0.16, 0.8); },
  boing: (v) => tone(v, { type: 'triangle', f: [170, 420, 260], dur: 0.18, gain: 0.5 }),
  plunge: (v, rnd) => { hiss(v, { dur: 0.45, gain: 0.4, filter: 'bandpass', cut: [900, 2400], q: 1 }); splat(v, rnd); },
  sizzle: (v, rnd) => sizzle(v, rnd),
  ice_crack: (v) => { burst(v, 0, 0.05, 3200, 0.6); burst(v, 0.06, 0.05, 2400, 0.5); ping(v, 0.06, [2600, 1900], 0.2, 0.2); },
  snap: (v) => { burst(v, 0, 0.04, 2600, 0.7); ping(v, 0, [1900, 900], 0.12, 0.35); },
  twang: (v) => tone(v, { type: 'sawtooth', f: [140, 92, 104], dur: 0.6, gain: 0.35, filter: 'lowpass', cut: [900, 400], q: 4, vib: { rate: 17, depth: 14 } }),
  geyser_on: (v, rnd) => { swoosh(v, 0, 0.7, [400, 3000], 0.6, 0.3); bubbles(v, rnd, 9); },
  jet_lift: (v) => { swoosh(v, 0, 0.3, [600, 2600], 0.55, 0.1); ping(v, 0, [300, 900], 0.28, 0.2); },
  gust: (v) => hiss(v, { dur: 1.1, gain: 0.2, attack: 0.55, filter: 'bandpass', cut: [380, 850, 420], q: 1.4 }),
  drain_in: (v) => { tone(v, { f: [620, 130], dur: 0.35, gain: 0.5, vib: { rate: 19, depth: 60 } }); swoosh(v, 0, 0.32, [1800, 300], 0.35, 0.03); },
  drain_out: (v) => { burst(v, 0, 0.05, 1500, 0.7); blup(v, 0, 600, 0.4); ping(v, 0.07, [450, 1200], 0.17, 0.4); },
  bonk: (v) => { ping(v, 0, [430, 220, 190], 0.28, 0.6, 'triangle'); burst(v, 0, 0.04, 900, 0.6); },
  sproing: (v) => { burst(v, 0, 0.06, [500, 1500], 0.7, 3); tone(v, { at: 0.06, type: 'triangle', f: [190, 420, 330, 640], dur: 0.29, gain: 0.5, vib: { rate: 24, depth: 30 } }); },
  bubble_pop: (v) => { ping(v, 0, [700, 1900], 0.05, 0.5); ping(v, 0.06, 1319, 0.25, 0.3); ping(v, 0.15, 1976, 0.25, 0.3); },
  blade_hit: (v) => { knock(v, 0, 260, 0.7); swoosh(v, 0.03, 0.27, [2600, 700], 0.4, 0.04); },
  thunder: (v, rnd) => { burst(v, 0, 0.12, [3500, 900], 0.9); hiss(v, { at: 0.04, dur: 1.9, gain: 0.8, filter: 'lowpass', cut: [2000, 400, 120], q: 0.8, wob: { rate: 7, depth: 90 } }); crumble(v, rnd, 0.2, 12, 500, 0.6); },
  king_swat: (v) => { swoosh(v, 0, 0.19, [500, 2800], 0.6, 0.13); thud(v, 0.17, 0.6); },
  king_blow: (v) => { swoosh(v, 0, 0.4, [300, 1500], 0.35, 0.3); swoosh(v, 0.42, 1, [2400, 1100], 0.55, 0.15); clinks(v, 0.6, [2637, 3520, 3136], 0.5, 0.1); },
  king_throw: (v) => { swoosh(v, 0, 0.3, [500, 2200], 0.45, 0.08); tone(v, { type: 'triangle', f: [200, 380], dur: 0.4, gain: 0.35, vib: { rate: 30, depth: 90 } }); },
  plunger_hit: (v) => { ping(v, 0, [330, 130], 0.18, 0.7, 'triangle'); burst(v, 0, 0.05, 800, 0.6, 2); },
  king_summon: (v) => { note(v, 0, 392, 0.2, 0.3); note(v, 0.24, 587, 0.5, 0.34); thud(v, 0.24, 0.5); },
  shield_up: (v) => [784, 988, 1175, 1568, 1976].forEach((f, i) => ping(v, i * 0.07, [f, f * 1.1], 0.22, 0.2)),
  shield_down: (v) => [1976, 1568, 1175, 988, 784].forEach((f, i) => ping(v, i * 0.06, [f, f * 0.8], 0.2, 0.2)),
  shield_hit: (v) => clinks(v, 0, [2349, 3520], 0.2, 0.3),
  place: (v) => knock(v, 0, 520, 0.4),
  erase: (v) => swoosh(v, 0, 0.2, [3200, 900], 0.45, 0.13),
  nope: (v) => [0, 0.11].forEach((at) => tone(v, { at, type: 'square', f: 116, dur: 0.09, gain: 0.3, hold: 0.06, filter: 'lowpass', cut: 1200 })),
  rewind: (v) => tone(v, { type: 'sawtooth', f: [300, 900, 600, 1400, 1000, 2000], dur: 0.4, gain: 0.25, filter: 'bandpass', cut: 1600, q: 1.5, vib: { rate: 36, depth: 120 } }),
  rank: (v) => [784, 988, 1175].forEach((f, i) => ping(v, i * 0.14, f, 0.3, 0.35, 'triangle')),
  coach: (v) => tone(v, { f: [2050, 2150, 2100], dur: 0.35, gain: 0.3, attack: 0.02, hold: 0.25, vib: { rate: 36, depth: 110 } }),
  king_laugh: (v) => [0, 0.29, 0.58].forEach((at) => voiceBlip(v, at, [150, 110], 0.24, [[480, 400], [900, 800]])),
  king_ouch: (v) => voiceBlip(v, 0, [230, 250, 110], 0.35, [[480, 600, 330], [950, 1150, 800]]),
};

const IMPORTANT = new Set(['explosion', 'win', 'lose', 'star', 'enemy_die_soap', 'enemy_die_tp',
  'enemy_die_spray', 'enemy_die_toilet', 'ability_bomb', 'launch', 'ui_tap', 'king_summon', 'king_blow', 'king_ouch', 'bubble_pop']);

// Loudness balance, measured with tools/audio-check.mjs (narrow filters lose a lot of level).
const TRIM = {
  ui_tap: 2, ui_back: 2.2, stretch: 3, whoosh: 2, splat: 2.2, hit_wood: 2.2, hit_glass: 1.8, hit_stone: 2.5,
  break_wood: 2, break_glass: 1.5, break_stone: 2.5, enemy_hit: 6, enemy_die_tp: 2, explosion: 1.7,
  ability_acid: 1.4, score_tick: 2.5, star: 1.3, rewind: 2.5,
};

// ---------------------------------------------------------------- music

const STEP = 60 / 104 / 2; // eighth notes at 104 bpm
const SWING = STEP * 0.12;
const BARS = 16;
const ROOTS = [48, 45, 41, 43, 48, 40, 41, 43, 45, 41, 48, 43, 41, 43, 48, 43];
const MINOR = new Set([45, 40]);
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16];
const TRACKS = {
  menu: { seed: 11, density: 0.34, bass: 0.4, pluck: 0.2, shaker: 0.05 },
  game: { seed: 29, density: 0.55, bass: 0.55, pluck: 0.26, shaker: 0.1 },
  world4: { seed: 47, density: 0.62, bass: 0.62, pluck: 0.24, shaker: 0.14 },
};

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

// 16 bars of 8 steps, generated once from a fixed seed.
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
    tone(v, { type: 'sawtooth', f, dur: 0.3, gain: mix.bass, attack: 0.025, filter: 'lowpass', cut: [320, 750, 380], q: 3 });
    tone(v, { type: 'triangle', f: f * 2, dur: 0.22, gain: mix.bass * 0.4, attack: 0.02 });
  }
  if (step.pluck) {
    ping(v, 0, hz(step.pluck), 0.26, mix.pluck);
    ping(v, 0, hz(step.pluck) * 4, 0.05, mix.pluck * 0.25);
  }
  burst(v, 0, 0.055, 5200, mix.shaker * step.accent, 1.5);
}

// ---------------------------------------------------------------- sound pack

const PACK_MUSIC = 1.5;           // recordings sit at -16 LUFS; this puts them just under the effects
const KEEP_TRACKS = 2;            // decoded tracks kept (a 35 s loop is about 12 MB in memory)
const IN_TUNE = new Set(['win', 'lose', 'star', 'score_tick']);   // no random detune on these
// Which synthesized loop stands in for a recorded track.
const standIn = (name) => (Object.hasOwn(TRACKS, name) ? name : 'game');
const PACK_NAME = { menu: 'title', game: 'world0' };

function takesOf(sfx) {
  const takes = new Map();
  for (const name of Object.keys(sfx)) {
    const base = name.replace(/_[23]$/, ''), key = base !== name && Object.hasOwn(sfx, base) && !/^animal_/.test(name) ? base : name;
    if (!takes.has(key)) takes.set(key, []);
    takes.get(key).push(sfx[name]);
  }
  return takes;
}

// Decoders disagree about how much silence to leave in front of an MP3, so the sheet starts with a click.
function syncShift(buffer, expected) {
  const x = buffer.getChannelData(0), n = Math.min(x.length, Math.floor((expected + 0.25) * buffer.sampleRate));
  let at = 0;
  for (let i = 1; i < n; i++) if (Math.abs(x[i]) > Math.abs(x[at])) at = i;
  return Math.abs(x[at]) > 0.2 ? at / buffer.sampleRate - expected : 0;
}

const decode = (state, file) => state.pack.read(file).then((bytes) => state.graph.ctx.decodeAudioData(bytes));

function loadSheet(state) {
  const { pack, graph } = state;
  if (!pack || !graph.ctx.decodeAudioData) return;
  state.sheet = null;
  decode(state, 'sfx').then((buffer) => {
    if (state.graph === graph) state.sheet = { buffer, shift: syncShift(buffer, pack.manifest.sync), turn: new Map() };
  }).catch(() => { /* the synthesizer keeps playing */ });
}

function playTake(voice, state, name, takes) {
  const { ctx } = voice, { buffer, shift, turn } = state.sheet;
  const i = turn.get(name) ?? 0;
  turn.set(name, (i + 1) % takes.length);
  const [start, seconds, gain] = takes[i];
  const src = ctx.createBufferSource(), level = keep(voice, ctx.createGain());
  src.buffer = buffer;
  src.playbackRate.value = voice.pitch;
  level.gain.value = gain;
  src.connect(level).connect(voice.out);
  startSource(voice, src, voice.t, voice.t + seconds / voice.pitch, Math.max(0, start + shift));
}

function loadTrack(state, name) {
  const { graph } = state, { tracks } = graph;
  if (!tracks.has(name)) {
    tracks.set(name, decode(state, name));
    tracks.get(name).catch(() => { state.badTracks.add(name); tracks.delete(name); });
    for (const old of tracks.keys()) { if (tracks.size <= KEEP_TRACKS) break; if (old !== name) tracks.delete(old); }
  } else { const kept = tracks.get(name); tracks.delete(name); tracks.set(name, kept); }
  return tracks.get(name);
}

function startRecording(state, name, file) {
  const { ctx, music } = state.graph;
  const track = { name, recording: true, out: gainNode(ctx, 0, music), notes: new Set() };
  state.track = track;
  loadTrack(state, file).then((buffer) => {
    if (state.track !== track) return;
    const { start, length } = state.pack.manifest.music[file];
    const voice = makeVoice(ctx, null, track.out, 1, (v) => { track.notes.delete(v); if (state.track !== track && !track.notes.size) retire(state, track); });
    const src = ctx.createBufferSource(), now = ctx.currentTime;
    src.buffer = buffer; src.loop = true; src.loopStart = start; src.loopEnd = start + length;
    src.connect(track.out);
    track.notes.add(voice);
    track.out.gain.setValueAtTime(0, now); track.out.gain.linearRampToValueAtTime(PACK_MUSIC, now + 0.12);
    voice.sources.push(src); voice.live = 1;
    src.onended = () => voice.free();
    src.start(now, start);
  }).catch(() => { if (state.track === track) { stopTrack(state); syncMusic(state); } });
}

// ---------------------------------------------------------------- engine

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
  limiter.attack.value = 0.003;
  limiter.release.value = 0.2;
  const clip = ctx.createWaveShaper();
  clip.curve = softClipCurve();
  limiter.connect(clip).connect(ctx.destination);
  const master = gainNode(ctx, MASTER, limiter);
  const sfx = gainNode(ctx, SFX_LEVEL, master);
  const duck = gainNode(ctx, 1, master);
  const music = gainNode(ctx, MUSIC_LEVEL, duck);
  return { ctx, master, sfx, duck, music, noise: makeNoise(ctx), tracks: new Map(), clip, player: null };
}

function defaultContext() {
  const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
  return Ctor ? new Ctor({ latencyHint: 'interactive' }) : null;
}

const isOffline = (ctx) => typeof ctx.startRendering === 'function';

// iOS only starts output if a source is started inside the gesture.
function primeOutput(ctx) {
  const src = ctx.createBufferSource();
  src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
  src.connect(ctx.destination);
  src.onended = () => src.disconnect();
  src.start(0);
  src.stop(ctx.currentTime + 0.01);
}

// Every gesture asks again. WebKit ignores a request made while the finger goes down and may never settle its
// promise, so one that is still pending must not block the next (that silenced the game on iPhones).
function resume(state) {
  const { ctx } = state.graph;
  if (isOffline(ctx) || ctx.state === 'running') return Promise.resolve();
  const ask = {};
  state.resuming = ask;
  const done = () => { if (state.resuming === ask) state.resuming = null; };
  try {
    return Promise.resolve(ctx.resume()).then(done, done);
  } catch {
    done();
    return Promise.resolve();
  }
}

// iPhones treat Web Audio as background sound that the silent switch mutes. Asking for the 'playback' audio session
// fixes that on a page of its own, but WebKit ignores the request in an embedded frame without microphone access,
// which is where artifacts run. A looping silent media element, started in the same tap, works in both.
let hush = null;
const isApple = () => typeof document !== 'undefined' && (/iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
function silentWav() {
  const rate = 22050, n = rate * 2, v = new DataView(new ArrayBuffer(44 + n)), tag = (at, t) => [...t].forEach((c, k) => v.setUint8(at + k, c.charCodeAt(0)));
  tag(0, 'RIFF'); v.setUint32(4, 36 + n, true); tag(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); tag(36, 'data'); v.setUint32(40, n, true);
  return URL.createObjectURL(new Blob([v.buffer], { type: 'audio/wav' }));
}
function playbackSession() {
  try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch { /* optional */ }
  try {
    if (!isApple()) return;
    if (!hush) {
      hush = document.createElement('audio');
      hush.src = silentWav(); hush.loop = true; hush.preload = 'auto'; hush.setAttribute('playsinline', ''); hush.setAttribute('x-webkit-airplay', 'deny');
    }
    if (hush.paused) hush.play().catch(() => {});
  } catch { /* optional */ }
}

// The other way out, for phones where Web Audio stays silent: everything plays through a media element.
function routeOutput(state) {
  const { graph } = state;
  if (!graph) return;
  const { ctx, clip } = graph;
  try {
    if (state.viaPlayer && ctx.createMediaStreamDestination && typeof document !== 'undefined') {
      if (!graph.player) {
        const sink = ctx.createMediaStreamDestination(), el = document.createElement('audio');
        el.srcObject = sink.stream; el.setAttribute('playsinline', '');
        graph.player = { sink, el };
        clip.disconnect(); clip.connect(sink);
      }
      if (graph.player.el.paused) graph.player.el.play().catch(() => {});
    } else if (graph.player) {
      graph.player.el.pause(); graph.player.el.srcObject = null; graph.player = null;
      clip.disconnect(); clip.connect(ctx.destination);
    }
  } catch { /* stay on the route that is connected */ }
}

// iOS can leave resume() pending forever; callers awaiting unlock() must not hang.
function bounded(promise, ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    promise.then(() => { clearTimeout(timer); resolve(); });
  });
}

function unlock(state, factory) {
  try {
    playbackSession();
    // still not running after about three taps (four events each): this context is stuck, start over with a new one
    const old = state.graph?.ctx;
    if (old && !isOffline(old) && old.state !== 'running' && ++state.refused > 11) { state.refused = 0; try { old.close?.(); } catch { /* gone */ } state.graph = null; }
    else if (old?.state === 'running') state.refused = 0;
    if (!state.graph || state.graph.ctx.state === 'closed') {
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

// True when sounds scheduled now will be heard promptly (no backlog burst after an interruption).
function audible(state) {
  if (!state.graph || state.muted) return false;
  const { ctx } = state.graph;
  if (ctx.state === 'running' || isOffline(ctx)) return true;
  if (state.resuming) return state.voices.length < 2;     // about to start: let the first tap be heard, do not pile up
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
  if (typeof name !== 'string' || !Object.hasOwn(SOUNDS, name) || !audible(state)) return;
  const takes = state.sheet ? state.takes.get(name) : null;
  const { ctx, noise } = state.graph;
  if (ctx.currentTime - (state.lastPlayed.get(name) ?? -1) < RATE_LIMIT) return;
  dropExpired(state);
  if (!makeRoom(state, name)) return;
  state.lastPlayed.set(name, ctx.currentTime);
  const pitch = clamp(opts?.pitch ?? 1, 0.25, 4, 1) * (takes && IN_TUNE.has(name) ? 1 : 1 + (state.rnd() - 0.5) * 0.12);
  const voice = makeVoice(ctx, noise, null, pitch, (v) => {
    const i = state.voices.indexOf(v);
    if (i >= 0) state.voices.splice(i, 1);
  });
  const level = clamp(opts?.gain ?? 1, 0, 1.5, 1) * (takes ? 1 : TRIM[name] ?? 1);
  voice.out = output(state, voice, level, clamp(opts?.pan ?? 0, -1, 1, 0));
  state.voices.push(voice);
  if (takes) playTake(voice, state, name, takes); else SOUNDS[name](voice, state.rnd);
}

function startTrack(state, name) {
  const { ctx, music } = state.graph, file = PACK_NAME[name] ?? name;
  if (state.pack && ctx.decodeAudioData && Object.hasOwn(state.pack.manifest.music, file) && !state.badTracks.has(file)) { startRecording(state, name, file); return; }
  state.track = {
    name,
    mix: TRACKS[standIn(name)],
    loop: composeLoop(TRACKS[standIn(name)]),
    out: gainNode(ctx, 1, music),
    notes: new Set(),
    step: 0,
    next: ctx.currentTime + 0.05,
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

// Make the playing track match what the game asked for.
function syncMusic(state) {
  if (!state.graph) return;
  const name = state.musicOn && !state.muted ? state.wanted : null;
  if ((state.track?.name ?? null) === name) return;
  stopTrack(state);
  if (name) startTrack(state, name);
}

function scheduleStep(state, track) {
  const { ctx, noise } = state.graph;
  const voice = makeVoice(ctx, noise, track.out, 1, (v) => {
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
  if (ctx.state !== 'running' && !isOffline(ctx)) return;
  const now = ctx.currentTime;
  if (track.next < now) track.next = now + 0.05; // tab was hidden or a long stall: skip, do not burst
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

export function createAudio({ contextFactory = defaultContext, pack = null } = {}) {
  const state = {
    graph: null, muted: false, musicOn: true, wanted: null, ducking: 0, resuming: null, refused: 0, viaPlayer: false,
    track: null, stopping: [], voices: [], lastPlayed: new Map(), rnd: seeded(0x7e4d),
    pack, sheet: null, takes: pack ? takesOf(pack.manifest.sfx) : new Map(), badTracks: new Set(),
  };
  return {
    unlock: () => unlock(state, contextFactory),
    setMuted(b) { state.muted = !!b; applyMute(state); syncMusic(state); },
    setMusicOn(b) { state.musicOn = !!b; syncMusic(state); },
    get ready() { return !!state.graph && (state.graph.ctx.state === 'running' || isOffline(state.graph.ctx)); },
    play: (name, opts) => play(state, name, opts),
    music(name) {
      state.wanted = typeof name === 'string' && (Object.hasOwn(TRACKS, name) || Object.hasOwn(pack?.manifest.music ?? {}, name)) ? name : null;
      syncMusic(state);
    },
    duck(amount) { state.ducking = clamp(amount, 0, 1, 0); applyDuck(state); },
    update: (dt) => update(state, dt),
    /** true: play through a media element instead of straight Web Audio. Call from a tap. */
    setPlayerOutput(b) { state.viaPlayer = !!b; routeOutput(state); },
    /** The page went to the background (true) or came back (false): a recorded loop would play on otherwise. */
    sleep(b) {
      const ctx = state.graph?.ctx;
      if (!ctx || isOffline(ctx) || !ctx.suspend) return;
      try { Promise.resolve(b ? ctx.suspend() : ctx.resume()).catch(() => {}); } catch { /* the next tap resumes it */ }
      if (hush && b) hush.pause();
    },
    stats: () => ({ output: (state.graph?.player ? 'player' + (state.graph.player.el.paused ? ' (paused)' : '') : 'direct') + (hush ? (hush.paused ? ', helper off' : ', helper on') : ''), state: state.graph?.ctx.state ?? 'none', recorded: !!state.sheet, track: state.track ? state.track.name + (state.track.recording ? (state.track.notes.size ? ' recorded' : ' loading') : ' synth') : null, voices: state.voices.length, musicNotes: (state.track?.notes.size ?? 0) + state.stopping.reduce((n, t) => n + t.notes.size, 0) }),
  };
}
