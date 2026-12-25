import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { createAudio } from '../../web/src/audio.js';

const NAMES = ['ui_tap', 'ui_back', 'stretch', 'launch', 'fart', 'whoosh', 'ability_boost', 'ability_split',
  'ability_spray', 'ability_acid', 'ability_slam', 'ability_bomb', 'splat', 'hit_wood', 'hit_glass',
  'hit_stone', 'break_wood', 'break_glass', 'break_stone', 'enemy_hit', 'enemy_die_soap', 'enemy_die_tp',
  'enemy_die_spray', 'enemy_die_toilet', 'explosion', 'acid', 'star', 'win', 'lose', 'score_tick',
  'animal_0', 'animal_1', 'animal_2', 'animal_3', 'animal_4', 'animal_5', 'voice_monkey_throw', 'voice_monkey_happy',
  'voice_monkey_idle', 'voice_monkey_pick', 'voice_monkey_sad', 'voice_llama_throw', 'voice_boar_throw', 'voice_raccoon_throw', 'toilet_scream',
  'toilet_giggle', 'king_roar', 'terd_pop', 'boing', 'plunge', 'sizzle', 'ice_crack', 'snap', 'twang'];

// Strict like the real AudioParam: non-finite values and exponential ramps to <= 0 throw.
function param(value = 0) {
  const check = (v, t) => { if (!Number.isFinite(v) || !Number.isFinite(t) || t < 0) throw new RangeError('param'); };
  return {
    value,
    setValueAtTime(v, t) { check(v, t); this.value = v; },
    linearRampToValueAtTime(v, t) { check(v, t); this.value = v; },
    exponentialRampToValueAtTime(v, t) { check(v, t); if (v <= 0) throw new RangeError('exp'); this.value = v; },
    setTargetAtTime(v, t) { check(v, t); this.value = v; },
    cancelScheduledValues() {},
  };
}

function fakeContext(state = 'running') {
  const ctx = { state, currentTime: 0, sampleRate: 8000, destination: {}, sources: [], gains: [], resumes: 0 };
  const node = (extra) => ({ connect(to) { return to; }, disconnect() { this.disconnected = true; }, ...extra });
  const source = (extra) => {
    const s = node({ startAt: null, stopAt: Infinity, start(t = 0) { this.startAt = t; }, stop(t = 0) { this.stopAt = t; }, ...extra });
    ctx.sources.push(s);
    return s;
  };
  ctx.createOscillator = () => source({ type: 'sine', frequency: param(440), detune: param() });
  ctx.createBufferSource = () => source({ buffer: null, loop: false, playbackRate: param(1) });
  ctx.createGain = () => { const g = node({ gain: param(1) }); ctx.gains.push(g); return g; };
  ctx.createBiquadFilter = () => node({ type: 'lowpass', frequency: param(350), Q: param(1), gain: param() });
  ctx.createDynamicsCompressor = () => node({ threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() });
  ctx.createWaveShaper = () => node({ curve: null });
  ctx.createStereoPanner = () => node({ pan: param() });
  ctx.createBuffer = (c, length) => { const d = new Float32Array(length); return { getChannelData: () => d }; };
  ctx.resume = async () => { ctx.resumes++; ctx.state = 'running'; };
  // Move the clock and fire onended for everything that has finished.
  ctx.advance = (seconds) => {
    ctx.currentTime += seconds;
    for (const s of ctx.sources) {
      if (!s.ended && s.stopAt <= ctx.currentTime) { s.ended = true; s.onended?.(); }
    }
  };
  return ctx;
}

async function unlocked(state) {
  const ctx = fakeContext(state);
  let made = 0;
  const audio = createAudio({ contextFactory: () => { made++; return ctx; } });
  await audio.unlock();
  return { audio, ctx, made: () => made };
}

test('nothing is created before unlock and calls are dropped quietly', () => {
  let made = 0;
  const audio = createAudio({ contextFactory: () => { made++; return fakeContext(); } });
  for (const n of NAMES) audio.play(n);
  audio.music('menu');
  audio.duck(0.5);
  audio.setMuted(true);
  audio.setMuted(false);
  audio.setMusicOn(false);
  audio.update(1 / 60);
  assert.equal(made, 0);
  assert.equal(audio.ready, false);
});

test('unlock is idempotent and resumes suspended or interrupted contexts', async () => {
  for (const state of ['suspended', 'interrupted']) {
    const { audio, ctx, made } = await unlocked(state);
    await audio.unlock();
    assert.equal(made(), 1);
    assert.equal(ctx.state, 'running');
    assert.equal(audio.ready, true);
    ctx.state = 'interrupted';
    await audio.unlock();
    assert.equal(ctx.state, 'running');
  }
});

test('unlock never rejects', async () => {
  const broken = createAudio({ contextFactory: () => { throw new Error('no audio'); } });
  await broken.unlock();
  assert.equal(broken.ready, false);
  broken.play('splat');
  const ctx = fakeContext('suspended');
  ctx.resume = () => Promise.reject(new Error('nope'));
  await createAudio({ contextFactory: () => ctx }).unlock();
  await createAudio().unlock(); // node has no AudioContext at all
});

test('every contract name plays and then frees its nodes', async () => {
  const { audio, ctx } = await unlocked();
  for (const name of NAMES) {
    const before = ctx.sources.length;
    audio.play(name, { gain: 0.8, pitch: 1.2, pan: -0.5 });
    assert.ok(ctx.sources.length > before, `${name} made no source`);
    const made = ctx.sources.slice(before);
    assert.ok(made.every((s) => s.startAt !== null && s.stopAt < ctx.currentTime + 3), `${name} unbounded`);
    ctx.advance(4);
    assert.ok(made.every((s) => s.disconnected), `${name} leaked`);
    assert.equal(audio.stats().voices, 0);
  }
});

test('unknown names and odd options are no-ops', async () => {
  const { audio, ctx } = await unlocked();
  const before = ctx.sources.length;
  for (const n of ['no_such_sound', '', undefined, null, 'toString', '__proto__', 'constructor']) audio.play(n);
  audio.music('no_such_track');
  audio.update(0.1);
  assert.equal(ctx.sources.length, before);
  audio.play('splat', { gain: NaN, pitch: -3, pan: 99 });
  audio.play('star', null);
  audio.duck(NaN);
});

test('identical sounds are rate limited within 30 ms', async () => {
  const { audio, ctx } = await unlocked();
  audio.play('hit_wood');
  ctx.advance(0.01);
  audio.play('hit_wood');
  assert.equal(audio.stats().voices, 1);
  ctx.advance(0.03);
  audio.play('hit_wood');
  assert.equal(audio.stats().voices, 2);
});

test('voices are capped, important sounds steal the oldest', async () => {
  const { audio, ctx } = await unlocked();
  for (let i = 0; i < 80; i++) { ctx.advance(0.001); audio.play(NAMES[i % NAMES.length]); }
  assert.ok(audio.stats().voices <= 24);
  const before = ctx.sources.length;
  ctx.advance(0.05);
  audio.play('explosion');
  assert.ok(ctx.sources.length > before);
  assert.ok(audio.stats().voices <= 24);
});

test('muted audio creates no sources', async () => {
  const { audio, ctx } = await unlocked();
  audio.setMuted(true);
  const before = ctx.sources.length;
  audio.play('win');
  audio.music('game');
  audio.update(0.1);
  assert.equal(ctx.sources.length, before);
});

function run(audio, ctx, seconds) {
  for (let t = 0; t < seconds; t += 0.05) { audio.update(0.05); ctx.advance(0.05); }
}

function nothingScheduled(ctx) {
  return ctx.sources.every((s) => s.ended || s.stopAt <= ctx.currentTime + 0.25);
}

test('music schedules ahead and stops cleanly', async () => {
  for (const name of ['menu', 'game']) {
    const { audio, ctx } = await unlocked();
    audio.music(name);
    run(audio, ctx, 3);
    assert.ok(ctx.sources.length > 10, 'no notes');
    assert.ok(ctx.sources.every((s) => s.startAt <= ctx.currentTime + 0.7));
    audio.music(null);
    assert.ok(nothingScheduled(ctx));
    const count = ctx.sources.length;
    run(audio, ctx, 1);
    assert.equal(ctx.sources.length, count);
    assert.equal(audio.stats().musicNotes, 0);
  }
});

test('setMusicOn(false) silences music and true brings it back', async () => {
  const { audio, ctx } = await unlocked();
  audio.music('menu');
  run(audio, ctx, 1);
  audio.setMusicOn(false);
  assert.ok(nothingScheduled(ctx));
  const count = ctx.sources.length;
  run(audio, ctx, 1);
  assert.equal(ctx.sources.length, count);
  audio.setMusicOn(true);
  run(audio, ctx, 1);
  assert.ok(ctx.sources.length > count);
});

test('music requested before unlock starts after unlock', async () => {
  const ctx = fakeContext();
  const audio = createAudio({ contextFactory: () => ctx });
  audio.music('menu');
  await audio.unlock();
  run(audio, ctx, 1);
  assert.ok(ctx.sources.length > 1);
});

test('duck lowers the music bus and restores it', async () => {
  const { audio, ctx } = await unlocked();
  const values = () => ctx.gains.map((g) => g.gain.value);
  const before = values();
  audio.duck(1);
  assert.ok(values().some((v, i) => v < before[i] * 0.5));
  audio.duck(0);
  assert.deepEqual(values(), before);
});

// ---- the recorded sound pack
const MANIFEST = { sync: 0.1, sfx: { splat: [0.5, 0.2, 0.8], splat_2: [1, 0.3, 0.7], win: [2, 1, 1] }, music: { title: { start: 0.15, length: 8 }, world0: { start: 0.15, length: 6 }, boss: { start: 0.15, length: 5 } } };
const settle = () => new Promise((r) => setTimeout(r, 5));
async function packed({ fail = [], late = 0.026 } = {}) {
  const ctx = fakeContext(), reads = [];
  ctx.decodeAudioData = async (name) => {
    if (fail.includes(name)) throw new Error('cannot decode');
    const d = new Float32Array(8000); if (name === 'sfx') d[Math.round((0.1 + late) * 8000)] = 0.9;
    return { name, sampleRate: 8000, getChannelData: () => d };
  };
  const audio = createAudio({ contextFactory: () => ctx, pack: { manifest: MANIFEST, read: async (n) => { reads.push(n); return n; } } });
  await audio.unlock(); await settle();
  return { audio, ctx, reads };
}
const buffers = (ctx, name) => ctx.sources.filter((s) => s.buffer && s.buffer.name === name);

test('pack: effects come from the sheet, takes alternate, decoder delay is measured', async () => {
  const { audio, ctx } = await packed();
  const starts = [];
  for (let i = 0; i < 3; i++) { ctx.advance(1); const n = ctx.sources.length; audio.play('splat'); const s = ctx.sources[n]; const start = s.start; assert.equal(s.buffer.name, 'sfx'); starts.push(s); void start; }
  assert.equal(buffers(ctx, 'sfx').length, 3);
  assert.ok(Math.abs((starts[0].stopAt - starts[0].startAt) - 0.2 / starts[0].playbackRate.value) < 1e-9);
  assert.ok(Math.abs((starts[1].stopAt - starts[1].startAt) - 0.3 / starts[1].playbackRate.value) < 1e-9, 'second take');
  ctx.advance(2); assert.equal(audio.stats().voices, 0);
});

test('pack: a sound missing from the sheet, or a sheet that cannot be decoded, uses the synthesizer', async () => {
  const a = await packed(); let n = a.ctx.sources.length;
  a.audio.play('explosion'); assert.ok(a.ctx.sources.length > n); assert.equal(buffers(a.ctx, 'sfx').length, 0);
  const b = await packed({ fail: ['sfx'] }); n = b.ctx.sources.length;
  b.audio.play('splat'); assert.ok(b.ctx.sources.length > n); assert.equal(b.audio.stats().recorded, false);
});

test('pack: recorded music loops, changes track once, and stops cleanly', async () => {
  const { audio, ctx, reads } = await packed();
  audio.music('menu'); await settle();
  const [t] = buffers(ctx, 'title');
  assert.equal(t.loop, true); assert.equal(t.loopStart, 0.15); assert.equal(t.loopEnd, 8.15); assert.equal(audio.stats().track, 'menu recorded');
  audio.music('menu'); await settle(); assert.equal(buffers(ctx, 'title').length, 1, 'same track keeps playing');
  audio.music('boss'); audio.music('world0'); await settle();
  assert.equal(buffers(ctx, 'boss').length, 0, 'a track that is no longer wanted never starts');
  assert.equal(buffers(ctx, 'world0').length, 1); assert.ok(t.stopAt < 1);
  audio.setMusicOn(false); ctx.advance(1); assert.equal(audio.stats().musicNotes, 0);
  assert.deepEqual(reads, ['sfx', 'title', 'boss', 'world0']);
});

test('pack: a track that cannot be decoded falls back to the synthesized loop', async () => {
  const { audio, ctx } = await packed({ fail: ['boss'] });
  audio.music('boss'); await settle(); await settle();
  assert.equal(audio.stats().track, 'boss synth');
  const n = ctx.sources.length; run(audio, ctx, 1); assert.ok(ctx.sources.length > n);
});

test('unlock: a resume that never settles does not block the next gesture', async () => {
  const ctx = fakeContext('suspended'); let calls = 0;
  ctx.resume = () => { calls++; if (calls < 2) return new Promise(() => {}); ctx.state = 'running'; return Promise.resolve(); };
  const audio = createAudio({ contextFactory: () => ctx });
  audio.unlock(); assert.equal(audio.ready, false);          // finger down: ignored by the browser
  await audio.unlock(); assert.equal(calls, 2); assert.equal(audio.ready, true);     // finger up
});

test('unlock: a context that refuses gesture after gesture is replaced', async () => {
  const made = [];
  const audio = createAudio({ contextFactory: () => { const c = fakeContext(made.length ? 'running' : 'suspended'); if (!made.length) c.resume = () => new Promise(() => {}); made.push(c); return c; } });
  for (let i = 0; i < 14; i++) audio.unlock();
  assert.equal(made.length, 2); assert.equal(audio.ready, true);
});

// ---- the new pieces: geysers, wind, drains, buckets, plungers, the King's moves and Stormwater Park
// name: [shortest, longest] seconds of the recording
const NEW = {
  geyser_on: [0.55, 0.85], geyser_on_2: [0.55, 0.85], jet_lift: [0.2, 0.4], gust: [0.85, 1.25], gust_2: [0.85, 1.25],
  drain_in: [0.25, 0.45], drain_out: [0.15, 0.35], bonk: [0.18, 0.4], bonk_2: [0.18, 0.4], sproing: [0.25, 0.45], sproing_2: [0.25, 0.45],
  bubble_pop: [0.28, 0.5], blade_hit: [0.2, 0.4], thunder: [1.5, 2.25], thunder_2: [1.5, 2.25], king_swat: [0.22, 0.45], king_blow: [1.2, 1.55],
  king_throw: [0.28, 0.5], plunger_hit: [0.1, 0.28], king_summon: [0.65, 0.95], shield_up: [0.35, 0.6], shield_down: [0.3, 0.55],
  shield_hit: [0.12, 0.3], place: [0.05, 0.15], erase: [0.12, 0.27], nope: [0.14, 0.28], rewind: [0.28, 0.48], rank: [0.45, 0.75],
  coach: [0.25, 0.45], king_laugh: [0.7, 1.05], king_ouch: [0.22, 0.45],
};
const REAL = JSON.parse(readFileSync(new URL('../../web/audio/manifest.json', import.meta.url), 'utf8'));
const size = (name) => statSync(new URL(`../../web/audio/${name}.mp3`, import.meta.url)).size;

test('new effects: recorded with a sane length, inside the size budget', () => {
  for (const [name, [lo, hi]] of Object.entries(NEW)) {
    assert.ok(Object.hasOwn(REAL.sfx, name), `${name} missing from the manifest`);
    const [, seconds, gain] = REAL.sfx[name];
    assert.ok(seconds >= lo && seconds <= hi, `${name} lasts ${seconds}`);
    assert.ok(gain > 0 && gain <= 1.1, `${name} gain ${gain}`);
  }
  assert.ok(size('sfx') < 950 * 1024);
  assert.ok(size('world4') < 480 * 1024);
});

test('new effects: each has a synthesized stand-in that plays and frees its nodes', async () => {
  const { audio, ctx } = await unlocked();
  for (const name of Object.keys(NEW).filter((n) => !n.endsWith('_2'))) {
    const before = ctx.sources.length;
    audio.play(name);
    const made = ctx.sources.slice(before);
    assert.ok(made.length, `${name} has no fallback`);
    assert.ok(made.every((s) => s.stopAt < ctx.currentTime + 3), `${name} unbounded`);
    ctx.advance(4);
    assert.ok(made.every((s) => s.disconnected), `${name} leaked`);
  }
});

test('world4: recorded loop from the pack, synthesized loop without one', async () => {
  const track = REAL.music.world4;
  assert.ok(track.bpm >= 132 && track.bpm <= 144);
  assert.ok(Math.abs(track.length - (16 * 4 * 60) / track.bpm) < 1e-3);
  const synth = await unlocked();
  synth.audio.music('world4');
  run(synth.audio, synth.ctx, 2);
  assert.equal(synth.audio.stats().track, 'world4 synth');
  assert.ok(synth.ctx.sources.length > 10);
  const ctx = fakeContext(), reads = [];
  ctx.decodeAudioData = async (name) => ({ name, sampleRate: 8000, getChannelData: () => new Float32Array(8000) });
  const audio = createAudio({ contextFactory: () => ctx, pack: { manifest: REAL, read: async (n) => { reads.push(n); return n; } } });
  await audio.unlock();
  audio.music('world4'); await settle();
  assert.equal(audio.stats().track, 'world4 recorded');
  assert.ok(reads.includes('world4'));
});
