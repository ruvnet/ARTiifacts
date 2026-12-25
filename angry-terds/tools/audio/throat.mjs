// A small voice box for the cast: a buzzing source and some breath, sent through four resonances (formants) that
// glide between vowel shapes. Pulse has no animal voices, so the hoots, screeches, snorts and screams come from here
// and are laid on the same sheet as the Pulse effects. Pure functions, no randomness that is not seeded.
const TAU = Math.PI * 2;
// First four formants of a vowel in Hz with their loudness, for a throat of human size; `size` scales them.
const VOWELS = {
  oo: [[330, 1], [800, 0.5], [2300, 0.09], [3300, 0.05]], oh: [[480, 1], [950, 0.62], [2450, 0.12], [3300, 0.06]],
  aa: [[820, 1], [1300, 0.8], [2650, 0.34], [3600, 0.16]], uh: [[600, 1], [1150, 0.6], [2450, 0.16], [3400, 0.07]],
  eh: [[560, 1], [1850, 0.65], [2600, 0.36], [3600, 0.18]], ee: [[330, 0.8], [2350, 0.8], [3050, 0.55], [3900, 0.24]],
  mm: [[260, 1], [900, 0.12], [2100, 0.04], [3200, 0.02]],
};
const curve = (c, u) => { if (!Array.isArray(c)) return c; const x = Math.min(c.length - 1.0001, Math.max(0, u * (c.length - 1))), i = Math.floor(x); return c[i] + (c[i + 1] - c[i]) * (x - i); };

/**
 * One call as a list of syllables on a single buffer.
 * syllable: at, d seconds; hz: pitch curve; v: vowels passed through; g gain; breath 0..1 noise in the source;
 * growl 0..1 rough half-pitch flutter; trem [Hz, depth]; vib [Hz, semitones]; size: >1 = smaller animal;
 * up, down: fade in and out as a share of the length; drive.
 */
export function call(syllables, rate = 44100, seed = 1) {
  const end = Math.max(...syllables.map((s) => s.at + s.d)) + 0.06, out = new Float32Array(Math.ceil(end * rate));
  let r = seed >>> 0 || 1;
  const noise = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 2147483648 - 1; };
  for (const s of syllables) {
    const n = Math.round(s.d * rate), at = Math.round(s.at * rate), size = s.size ?? 1.2, vs = (s.v || ['aa']).map((k) => VOWELS[k]);
    const breath = s.breath ?? 0.12, growl = s.growl ?? 0, up = s.up ?? 0.12, down = s.down ?? 0.35, drive = s.drive ?? 1.4;
    const st = Array.from({ length: 4 }, () => [0, 0]), co = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
    let ph = 0, jit = 0, last = 0, flip = 1, hp = 0, hpx = 0;
    for (let i = 0; i < n; i++) {
      const u = i / n;
      if (i % 32 === 0) {
        const x = Math.min(vs.length - 1.0001, u * (vs.length - 1)), a = vs.length > 1 ? Math.floor(x) : 0, k = vs.length > 1 ? x - a : 0, A = vs[a], B = vs[Math.min(vs.length - 1, a + 1)];
        for (let f = 0; f < 4; f++) {
          const hz = Math.min(rate * 0.42, (A[f][0] + (B[f][0] - A[f][0]) * k) * size), bw = 60 + hz * 0.075, R = Math.exp((-Math.PI * bw) / rate), w = (TAU * hz) / rate;
          co[f][0] = 2 * R * Math.cos(w); co[f][1] = -R * R; co[f][2] = (1 - R * R) * Math.sin(w) * 1.0; co[f][3] = A[f][1] + (B[f][1] - A[f][1]) * k;
        }
        jit = jit * 0.7 + noise() * 0.3;
      }
      let hz = curve(s.hz, u) * (1 + jit * (0.012 + 0.05 * growl));
      if (s.vib) hz *= 2 ** ((s.vib[1] * Math.sin(TAU * s.vib[0] * (i / rate))) / 12);
      ph += hz / rate;
      if (ph >= 1) { ph -= 1; flip = -flip; }
      // a glottal pulse: opens slowly, shuts fast. Its slope is what the throat hears.
      const open = 0.62, gl = ph < open ? 0.5 - 0.5 * Math.cos((Math.PI * ph) / open) : ph < open + 0.13 ? Math.cos(((ph - open) / 0.13) * Math.PI * 0.5) : 0;
      let src = (gl - last) * 14; last = gl;
      if (growl) src *= 1 + growl * 0.75 * flip;
      src = src * (1 - breath * 0.6) + noise() * breath * (0.35 + 0.65 * gl) * 1.6;
      let y = 0;
      for (let f = 0; f < 4; f++) { const c = co[f], m = st[f], v = c[2] * src + c[0] * m[0] + c[1] * m[1]; m[1] = m[0]; m[0] = v; y += v * c[3] * 3.2; }
      let env = Math.min(1, u / up) ** 0.8 * Math.min(1, (1 - u) / down) ** 1.1;
      if (s.trem) env *= 1 - s.trem[1] * (0.5 + 0.5 * Math.sin(TAU * s.trem[0] * (i / rate)));
      y = Math.tanh(y * drive) * env * (s.g ?? 1);
      hp = 0.985 * (hp + y - hpx); hpx = y;
      if (at + i < out.length) out[at + i] += hp;
    }
  }
  return out;
}

const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const oo = (at, hz, g = 0.8, d = 0.15) => ({ at, d, hz: [hz * 0.86, hz * 1.12, hz], v: ['oo', 'oh', 'oo'], g, breath: 0.22, size: 1.22, up: 0.25, down: 0.4 });
const gasp = (at, hz, g = 0.35, d = 0.1) => ({ at, d, hz: [hz, hz * 1.25], v: ['oo', 'uh'], g, breath: 0.75, size: 1.3, up: 0.4, down: 0.3 });
const ah = (at, hz, g = 1, d = 0.15, growl = 0.35) => ({ at, d, hz: [hz * 0.78, hz * 1.15, hz * 0.95], v: ['uh', 'aa', 'aa'], g, breath: 0.16, growl, size: 1.24, up: 0.14, down: 0.4, drive: 2 });
const shriek = (at, d, hz, g = 1, v = ['ee', 'aa', 'ee']) => ({ at, d, hz, v, g, breath: 0.3, growl: 0.55, size: 1.3, vib: [26, 0.9], up: 0.06, down: 0.3, drive: 2.6 });
const snort = (at, d, hz, g = 1) => ({ at, d, hz: [hz * 1.2, hz, hz * 0.8], v: ['uh', 'oo'], g, breath: 0.75, growl: 0.9, size: 0.9, trem: [38, 0.8], up: 0.1, down: 0.4, drive: 2.6 });

/** name: [peak gain, syllables] */
export const CALLS = {
  // the monkey: ooh ooh, aah aah
  voice_monkey_throw: [0.95, [oo(0, 400, 0.6, 0.11), shriek(0.11, 0.4, [760, 1280, 1180, 820])]],
  voice_monkey_throw_2: [0.95, [shriek(0, 0.16, [700, 1150], 0.8), shriek(0.17, 0.36, [980, 1420, 900], 1, ['aa', 'ee', 'aa'])]],
  voice_monkey_throw_3: [0.95, [ah(0, 640, 0.9, 0.12), ah(0.13, 760, 1, 0.12), shriek(0.26, 0.32, [900, 1350, 760])]],
  voice_monkey_happy: [0.9, [oo(0, 380, 0.7), gasp(0.14, 420), oo(0.22, 430, 0.8), gasp(0.36, 470), ah(0.44, 640), ah(0.62, 720), ah(0.8, 800, 1, 0.2)]],
  voice_monkey_happy_2: [0.9, seq(7, (i) => ({ at: i * 0.105, d: 0.085, hz: [820 - i * 28, 1050 - i * 40], v: ['ee', 'eh'], g: 1 - i * 0.05, breath: 0.2, growl: 0.15, size: 1.3, up: 0.1, down: 0.4, drive: 1.8 })).concat([ah(0.76, 620, 0.9, 0.22)])],
  voice_monkey_happy_3: [0.9, [oo(0, 420, 0.8, 0.13), ah(0.15, 700, 1, 0.13), oo(0.31, 440, 0.8, 0.13), ah(0.46, 760, 1, 0.13), oo(0.62, 470, 0.8, 0.13), ah(0.77, 840, 1, 0.24)]],
  voice_monkey_idle: [0.55, [oo(0, 330, 0.8, 0.17), gasp(0.18, 330, 0.25), oo(0.3, 372, 0.7, 0.2)]],
  voice_monkey_idle_2: [0.5, seq(9, (i) => ({ at: i * 0.07 + (i > 4 ? 0.09 : 0), d: 0.05, hz: [560 + ((i * 5) % 4) * 50, 640 + ((i * 3) % 5) * 40], v: ['eh', 'uh'], g: 0.7 + ((i * 7) % 3) * 0.12, breath: 0.25, growl: 0.3, size: 1.3, up: 0.12, down: 0.4 }))],
  voice_monkey_idle_3: [0.5, [{ at: 0, d: 0.34, hz: [290, 300, 420, 560], v: ['oo', 'oo', 'uh'], g: 0.9, breath: 0.25, size: 1.24, up: 0.2, down: 0.2 }]],
  voice_monkey_pick: [0.8, [oo(0, 400, 0.8, 0.12), ah(0.13, 720, 1, 0.17)]],
  voice_monkey_pick_2: [0.8, [ah(0, 620, 0.9, 0.1), ah(0.12, 780, 1, 0.16)]],
  voice_monkey_sad: [0.8, [{ at: 0, d: 0.75, hz: [470, 560, 500, 380, 280], v: ['oo', 'oh', 'oo'], g: 1, breath: 0.25, size: 1.2, vib: [6.5, 0.5], up: 0.12, down: 0.4 }, gasp(0.8, 340, 0.4, 0.12), { at: 0.95, d: 0.4, hz: [380, 300, 230], v: ['oh', 'oo'], g: 0.7, breath: 0.35, size: 1.2, up: 0.2, down: 0.6 }]],
  // the llama
  voice_llama_throw: [0.85, [{ at: 0, d: 0.5, hz: [260, 330, 300, 240], v: ['mm', 'aa', 'eh', 'aa'], g: 1, breath: 0.15, growl: 0.3, size: 0.95, trem: [15, 0.55], up: 0.12, down: 0.3, drive: 2 }]],
  voice_llama_happy: [0.8, seq(4, (i) => ({ at: i * 0.17, d: 0.15, hz: [300 + i * 22, 390 + i * 26, 330], v: ['eh', 'aa'], g: 0.9, breath: 0.2, growl: 0.25, size: 1, trem: [19, 0.4], up: 0.12, down: 0.35, drive: 1.8 }))],
  voice_llama_idle: [0.5, [{ at: 0, d: 0.62, hz: [190, 215, 230, 200], v: ['mm', 'mm', 'uh'], g: 1, breath: 0.12, size: 0.9, vib: [5, 0.4], up: 0.2, down: 0.4 }]],
  voice_llama_pick: [0.75, [{ at: 0, d: 0.34, hz: [270, 350, 290], v: ['mm', 'eh', 'aa'], g: 1, breath: 0.18, growl: 0.2, size: 0.95, trem: [14, 0.5], up: 0.14, down: 0.35 }]],
  voice_llama_sad: [0.75, [{ at: 0, d: 0.95, hz: [330, 300, 250, 190], v: ['aa', 'eh', 'mm'], g: 1, breath: 0.2, size: 0.95, trem: [8, 0.5], up: 0.1, down: 0.5 }]],
  // the boar
  voice_boar_throw: [0.95, [snort(0, 0.12, 95), { at: 0.13, d: 0.42, hz: [520, 900, 980, 700], v: ['eh', 'ee', 'eh'], g: 1, breath: 0.35, growl: 0.7, size: 1.1, up: 0.08, down: 0.3, drive: 2.8 }]],
  voice_boar_happy: [0.9, [snort(0, 0.13, 105), snort(0.18, 0.13, 118), snort(0.36, 0.13, 130), { at: 0.52, d: 0.3, hz: [600, 860, 720], v: ['ee', 'eh'], g: 0.8, breath: 0.3, growl: 0.5, size: 1.1, up: 0.1, down: 0.4, drive: 2.2 }]],
  voice_boar_idle: [0.6, [snort(0, 0.16, 82, 0.9), snort(0.24, 0.2, 74, 1)]],
  voice_boar_pick: [0.8, [snort(0, 0.12, 98), snort(0.15, 0.17, 122)]],
  voice_boar_sad: [0.8, [{ at: 0, d: 0.7, hz: [560, 470, 340, 220], v: ['ee', 'eh', 'uh'], g: 1, breath: 0.3, growl: 0.45, size: 1.05, up: 0.1, down: 0.45, drive: 2 }, snort(0.75, 0.2, 70, 0.7)]],
  // the raccoon
  voice_raccoon_throw: [0.85, [...seq(5, (i) => ({ at: i * 0.05, d: 0.042, hz: [430 + i * 40, 520 + i * 45], v: ['eh', 'uh'], g: 0.8, breath: 0.35, growl: 0.6, size: 1.35, up: 0.1, down: 0.3, drive: 2.2 })), { at: 0.27, d: 0.3, hz: [700, 950, 760], v: ['eh', 'aa'], g: 1, breath: 0.45, growl: 0.75, size: 1.3, up: 0.08, down: 0.35, drive: 2.8 }]],
  voice_raccoon_happy: [0.85, seq(6, (i) => ({ at: i * 0.115, d: 0.085, hz: [560 - i * 18, 650 - i * 24], v: ['eh', 'uh'], g: 1 - i * 0.05, breath: 0.4, growl: 0.35, size: 1.32, up: 0.1, down: 0.4, drive: 1.9 }))],
  voice_raccoon_idle: [0.5, [{ at: 0, d: 0.6, hz: [230, 260, 300, 250], v: ['uh', 'eh', 'uh'], g: 1, breath: 0.35, growl: 0.4, size: 1.3, trem: [27, 0.9], up: 0.15, down: 0.35, drive: 1.6 }]],
  voice_raccoon_pick: [0.7, seq(4, (i) => ({ at: i * 0.06, d: 0.05, hz: [480 + i * 70, 560 + i * 80], v: ['eh', 'ee'], g: 0.9, breath: 0.35, growl: 0.45, size: 1.35, up: 0.1, down: 0.35, drive: 2 }))],
  voice_raccoon_sad: [0.7, [{ at: 0, d: 0.7, hz: [620, 560, 420, 300], v: ['ee', 'eh', 'uh'], g: 1, breath: 0.35, growl: 0.2, size: 1.3, trem: [11, 0.4], up: 0.1, down: 0.5 }]],
  // the toilets, who sound as hollow as they are
  toilet_scream: [0.6, [{ at: 0, d: 0.42, hz: [420, 620, 660, 600], v: ['oh', 'aa', 'aa'], g: 1, breath: 0.14, size: 1.05, vib: [9, 0.6], up: 0.1, down: 0.3, drive: 1.6 }]],
  toilet_scream_2: [0.6, [{ at: 0, d: 0.36, hz: [520, 760, 700], v: ['uh', 'aa', 'eh'], g: 1, breath: 0.14, size: 1.1, vib: [10, 0.7], up: 0.08, down: 0.35, drive: 1.6 }]],
  toilet_scream_3: [0.6, [{ at: 0, d: 0.5, hz: [360, 540, 560, 420], v: ['oh', 'oh', 'oo'], g: 1, breath: 0.12, size: 1, vib: [8, 0.7], up: 0.12, down: 0.3, drive: 1.5 }]],
  toilet_giggle: [0.55, seq(5, (i) => ({ at: i * 0.095, d: 0.075, hz: [620 - i * 16, 700 - i * 22], v: ['ee', 'eh'], g: 1 - i * 0.08, breath: 0.2, size: 1.1, up: 0.12, down: 0.4 }))],
  toilet_giggle_2: [0.55, seq(4, (i) => ({ at: i * 0.12, d: 0.095, hz: [430 + (i % 2) * 70, 520 + (i % 2) * 80], v: ['oh', 'uh'], g: 0.95, breath: 0.2, size: 1.05, up: 0.12, down: 0.4 }))],
  king_roar: [0.9, [{ at: 0, d: 0.9, hz: [120, 170, 160, 105], v: ['oh', 'aa', 'aa', 'oh'], g: 1, breath: 0.3, growl: 0.85, size: 0.82, trem: [23, 0.4], up: 0.1, down: 0.35, drive: 3 }]],
  king_laugh: [0.9, seq(3, (i) => ({ at: i * 0.29, d: i < 2 ? 0.23 : 0.34, hz: [142 - i * 10, 155 - i * 12, 112 - i * 9], v: ['oh', 'oh', 'oo'], g: 1 - i * 0.08, breath: 0.4, growl: 0.45, size: 0.82, up: 0.06, down: 0.45, drive: 2.4 }))],
  king_ouch: [0.9, [{ at: 0, d: 0.36, hz: [215, 250, 170, 110], v: ['oh', 'uh', 'oo'], g: 1, breath: 0.35, growl: 0.4, size: 0.85, up: 0.04, down: 0.55, drive: 2.4 }]],
};
