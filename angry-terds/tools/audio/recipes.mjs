// Sound effects as layers of Pulse voices. Each layer is one Pulse note, then shaped:
// k kind, v voice, m midi, d seconds held, at start, g gain, vel, tone/motion/release (Pulse macros 0..1),
// rate: playback speed, a number or a curve over the layer (this is what turns a bass note into a fart),
// fade: share of the layer spent swelling in (below 0.72; without it the layer starts at full level),
// flap: [Hz from, Hz to, depth] amplitude flutter, f: [filter type, from Hz, to Hz, Q], cut: seconds kept, drive.
const L = (k, v, m, o = {}) => ({ k, v, m, d: 0.2, at: 0, g: 1, vel: 0.85, ...o });
const kit = (m, o) => L('drums', 'proKit', m, o);
const fk = (m, o) => L('drums', 'falKit', m, o);
const ffx = (m, o) => L('perc', 'falFX', m, o);
const acc = (m, o) => L('perc', 'accents', m, o);
const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i));

const wet = (at = 0, g = 1, rate = 1) => [
  kit(63, { at, g: 0.9 * g, rate: [0.8 * rate, 0.42 * rate], cut: 0.2 }),
  L('drums', 'brush', 38, { at: at + 0.006, g: 1.1 * g, rate: [0.95 * rate, 0.38 * rate], f: ['bandpass', 1900, 420, 1.4], cut: 0.24 }),
  L('bass', 'acid', 45, { at: at + 0.012, d: 0.07, g: 0.5 * g, rate: [2.2 * rate, 0.6 * rate], motion: 0.9, f: ['lowpass', 1500, 300, 5], cut: 0.2 }),
];
const fart = (at, dur, from, to, flap, g = 1) => [
  L('bass', 'oxide', 40, { at, d: dur, g: 1.05 * g, rate: [from, from * 1.12, to * 1.05, to], flap: [flap, flap * 0.55, 0.88], drive: 3, f: ['bandpass', 520, 330, 0.8], release: 0.1, cut: dur + 0.05 }),
  L('lead', 'reed', 50, { at, d: dur, g: 0.85 * g, rate: [from * 0.94, from, to], flap: [flap * 1.02, flap * 0.5, 0.95], drive: 3, f: ['bandpass', 760, 420, 2.2], release: 0.1, cut: dur + 0.04 }),
];
const bubbles = (n, at, span, g = 0.5, base = 1) => seq(n, (i) => L('keys', 'marimba', 52 + ((i * 5) % 11), { at: at + (span * i) / n + ((i * 37) % 7) * 0.004, d: 0.05, g: g * (0.6 + ((i * 3) % 5) * 0.1), rate: [base * 0.9, base * 2.1], cut: 0.09 }));
const porcelain = (at = 0, g = 1) => [
  L('keys', 'celesta', 86, { at, d: 0.12, g: 0.8 * g, rate: 1.03, cut: 0.4 }), L('keys', 'handpan', 79, { at, d: 0.1, g: 0.7 * g, rate: 1.31, cut: 0.3 }), kit(37, { at, g: 0.8 * g, rate: 1.25, cut: 0.14 }),
];
// long noise for water, wind and air: a slowed crash cymbal inside a moving filter
const air = (o) => fk(49, { rate: 0.6, ...o });
const shimmer = (at, notes, step, g = 0.6) => notes.map((m, i) => L('keys', 'celesta', m, { at: at + i * step, d: 0.05, g, cut: 0.2 }));
const geyser = (r) => [
  air({ g: 1, rate: [0.5 * r, 1.3 * r], f: ['bandpass', 450, 3200, 0.9], fade: 0.45, cut: 0.72 }),
  L('drums', 'brush', 38, { g: 0.7, rate: [0.4 * r, 0.9 * r], f: ['bandpass', 500, 1600, 1], flap: [21, 33, 0.7], cut: 0.55 }),
  ...bubbles(9, 0.06, 0.55, 0.55, 0.9 * r),
];
const gust = (r, dur) => [
  air({ g: 1, rate: [0.55 * r, 0.75 * r, 0.5 * r], f: ['bandpass', 420 * r, 900 * r, 1.4], fade: 0.55, cut: dur }),
  air({ at: 0.08, g: 0.5, rate: 0.42 * r, f: ['lowpass', 700, 380, 0.7], fade: 0.5, cut: dur - 0.1 }),
];
const bonk = (m, r) => [
  L('keys', 'marimba', m, { d: 0.08, g: 1, rate: [1.35 * r, 0.8 * r, 0.72 * r], cut: 0.3 }), kit(37, { g: 0.9, rate: 0.55 * r, cut: 0.16 }),
  L('bass', 'rubber', m - 7, { d: 0.14, g: 0.5, rate: [1.3 * r, 0.65 * r], cut: 0.26 }),
  L('keys', 'marimba', m - 5, { at: 0.08, d: 0.1, g: 0.55, rate: [0.9 * r, 0.65 * r], cut: 0.22 }),
];
const sproing = (m, r) => [
  kit(63, { g: 0.9, rate: [0.55 * r, 1.4 * r], cut: 0.08 }), L('drums', 'brush', 38, { g: 0.6, rate: 0.5, f: ['lowpass', 900, 300, 6], cut: 0.07 }),
  L('bass', 'rubber', m, { at: 0.06, d: 0.25, g: 1, rate: [0.8 * r, 1.5 * r, 1.25 * r, 2.1 * r, 1.9 * r, 2.5 * r], motion: 0.9, f: ['bandpass', 700, 2200, 2.5], cut: 0.3 }),
  L('bass', 'rubber', m + 12, { at: 0.17, d: 0.18, g: 0.7, rate: [1.1 * r, 1.7 * r, 1.4 * r, 2 * r], motion: 0.9, cut: 0.2 }),
];
const thunder = (r, seed) => [
  kit(38, { g: 1.1, rate: 0.55 * r, drive: 2.5, cut: 0.2 }), ...boom(0.02, 0.8),
  air({ at: 0.04, g: 0.9, rate: [0.45 * r, 0.3 * r], f: ['lowpass', 2600, 160, 0.8], drive: 2, flap: [9, 5, 0.6], cut: 1.9 }),
  ...seq(7, (i) => kit(i % 2 ? 41 : 45, { at: 0.22 + i * 0.2 + ((i * seed) % 5) * 0.02, g: 0.75 - i * 0.07, rate: 0.36 + ((i * seed) % 3) * 0.05, cut: 0.4 })),
];
const boom = (at = 0, g = 1) => [ffx(36, { at, g: 0.95 * g }), acc(36, { at, g: 0.75 * g, release: 0.35, tone: 0.35 }), kit(41, { at, g: 1 * g, rate: [0.8, 0.5] }), L('drums', 'sub808', 36, { at, g: 0.9 * g, rate: 0.75 })];

export const RECIPES = {
  ui_tap: { gain: 0.5, layers: [L('keys', 'marimba', 79, { d: 0.05, g: 0.9, cut: 0.16 }), kit(37, { g: 0.35, rate: 1.5, cut: 0.05 })] },
  ui_back: { gain: 0.5, layers: [L('keys', 'marimba', 74, { d: 0.05, cut: 0.1 }), L('keys', 'marimba', 67, { at: 0.06, d: 0.05, cut: 0.16 })] },
  stretch: { gain: 0.42, layers: [L('bass', 'rubber', 48, { d: 0.14, rate: [0.85, 1.35], motion: 0.8, flap: [46, 70, 0.6], f: ['bandpass', 700, 1200, 2], cut: 0.18 })] },
  launch: { gain: 0.85, layers: [...wet(0, 0.8, 1.3), acc(42, { g: 0.55, release: 0.05, rate: [1.6, 2.2], cut: 0.34 }), L('bass', 'boom808', 45, { d: 0.05, g: 0.6, rate: [1.6, 0.8], cut: 0.14 })] },
  whoosh: { gain: 0.5, layers: [acc(42, { release: 0.12, motion: 0.7, rate: [1.1, 1.7], cut: 0.45 })] },
  fart: { gain: 0.8, layers: fart(0, 0.42, 1.0, 0.72, 40) },
  fart_2: { gain: 0.8, layers: [...fart(0, 0.16, 1.3, 1.15, 52), ...fart(0.19, 0.34, 1.05, 0.6, 38)] },
  fart_3: { gain: 0.8, layers: fart(0, 0.56, 0.75, 1.35, 30) },
  ability_boost: { gain: 0.95, layers: [...fart(0, 0.6, 0.8, 1.9, 34, 1.1), acc(38, { at: 0, g: 0.45, release: 0.12, rate: 1.7, cut: 0.62 }), ffx(42, { at: 0.12, g: 0.4, rate: 1.7, cut: 0.6 })] },
  ability_split: { gain: 0.8, layers: seq(3, (i) => wet(i * 0.085, 0.85, 1.5 + i * 0.25)).flat() },
  ability_spray: { gain: 0.8, layers: [L('drums', 'proKit', 70, { g: 0.9, rate: 0.6 }), acc(42, { g: 0.7, release: 0.15, rate: 0.9, flap: [26, 16, 0.75], cut: 0.62 }), ...seq(5, (i) => wet(i * 0.1, 0.5, 1.2 - i * 0.08)).flat(), ...bubbles(7, 0.05, 0.5, 0.45)] },
  ability_acid: { gain: 0.8, layers: [...wet(0, 0.9, 0.9), acc(46, { at: 0.02, g: 0.4, release: 0.15, rate: 1.4, cut: 0.6 }), ...bubbles(10, 0.03, 0.6, 0.6, 1.2)] },
  ability_slam: { gain: 0.85, layers: [L('lead', 'altoFlute', 91, { d: 0.6, g: 0.75, rate: [1.05, 0.95, 0.42], cut: 0.62 }), acc(42, { at: 0.15, g: 0.4, release: 0.15, cut: 0.5 })] },
  ability_bomb: { gain: 1, layers: [...seq(4, (i) => L('keys', 'marimba', 84 + i * 3, { at: i * 0.085, d: 0.04, g: 0.7, cut: 0.08 })), ...boom(0.36, 1)] },
  splat: { gain: 0.85, layers: wet(0, 1.1, 0.95) },
  splat_2: { gain: 0.85, layers: [...wet(0, 1, 0.78), ...wet(0.055, 0.45, 1.4)] },
  splat_3: { gain: 0.85, layers: [...wet(0, 1, 1.15), ...bubbles(3, 0.06, 0.16, 0.4, 0.9)] },
  hit_wood: { gain: 0.7, layers: [kit(37, { g: 1, rate: 0.72, cut: 0.16 }), L('keys', 'marimba', 50, { d: 0.05, g: 0.8, cut: 0.16 })] },
  hit_wood_2: { gain: 0.7, layers: [kit(37, { g: 1, rate: 0.6, cut: 0.18 }), L('keys', 'marimba', 46, { d: 0.05, g: 0.8, cut: 0.18 })] },
  hit_glass: { gain: 0.6, layers: [L('keys', 'celesta', 93, { d: 0.08, cut: 0.3 }), L('keys', 'prism', 89, { d: 0.05, g: 0.5, cut: 0.25 }), kit(37, { g: 0.4, rate: 1.7, cut: 0.05 })] },
  hit_stone: { gain: 0.8, layers: [kit(41, { g: 1, rate: 0.75, cut: 0.26 }), kit(37, { g: 0.7, rate: 0.45, cut: 0.2 })] },
  break_wood: { gain: 0.85, layers: [kit(38, { g: 0.7, rate: 0.62, cut: 0.22 }), ...seq(6, (i) => kit(i % 2 ? 37 : 63, { at: [0, 0.03, 0.085, 0.13, 0.21, 0.29][i], g: 0.95 - i * 0.11, rate: 0.55 + ((i * 7) % 5) * 0.12, cut: 0.15 })), L('keys', 'marimba', 43, { d: 0.05, g: 0.8, cut: 0.2 })] },
  break_glass: { gain: 0.72, layers: [fk(49, { g: 0.45, rate: 1.9, f: ['highpass', 2600, 3400, 0.7], cut: 0.5 }), ...seq(8, (i) => L('keys', i % 2 ? 'celesta' : 'tundra', [98, 91, 103, 95, 100, 88, 105, 96][i], { ...(i % 2 ? {} : { v: 'prism' }), at: 0.01 + i * 0.045, d: 0.05, g: 0.62 - i * 0.05, rate: 1 + i * 0.013, cut: 0.28 })), kit(37, { g: 0.6, rate: 1.6, cut: 0.06 })] },
  break_stone: { gain: 0.95, layers: [kit(41, { g: 1.1, rate: [0.7, 0.5], cut: 0.5 }), acc(36, { g: 0.3, release: 0.05, tone: 0.2, cut: 0.4 }), ...seq(6, (i) => kit([45, 37, 41, 37, 45, 37][i], { at: 0.05 + i * 0.055, g: 0.6 - i * 0.07, rate: 0.42 + ((i * 3) % 4) * 0.1, cut: 0.16 }))] },
  enemy_hit: { gain: 0.72, layers: [...porcelain(0, 0.9), L('lead', 'clarinet', 82, { at: 0.02, d: 0.11, g: 0.55, rate: [0.8, 1.35, 0.95], cut: 0.17 })] },
  enemy_die_toilet: { gain: 1, layers: [...porcelain(0, 1.1), fk(49, { g: 0.4, rate: 1.35, cut: 0.5 }), acc(42, { at: 0.1, g: 0.9, release: 0.42, motion: 0.8, rate: [1.1, 0.7], flap: [9, 15, 0.45], cut: 1.25 }), ffx(42, { at: 0.12, g: 0.35, rate: [1, 0.6], cut: 1.1 }), ...bubbles(14, 0.55, 0.75, 0.7, 0.8), L('bass', 'boom808', 40, { at: 1.18, d: 0.08, g: 0.8, rate: [1.6, 0.7], cut: 0.2 })] },
  enemy_die_tp: { gain: 0.85, layers: [L('perc', 'brush', 70, { g: 0.8, rate: 0.5, flap: [28, 40, 0.7], cut: 0.4 }), L('drums', 'brush', 38, { at: 0.03, g: 0.7, rate: 0.7, flap: [34, 22, 0.8], cut: 0.4 }), L('lead', 'altoFlute', 86, { d: 0.42, g: 0.6, rate: [0.7, 1.5, 0.8, 1.2, 0.5], cut: 0.48 })] },
  enemy_die_spray: { gain: 0.95, layers: [acc(46, { g: 0.8, release: 0.06, rate: 1.5, cut: 0.4 }), kit(37, { at: 0.38, g: 1, rate: 1.4, cut: 0.06 }), ...boom(0.38, 0.6)] },
  explosion: { gain: 1.05, layers: [...boom(0, 0.8), L('drums', 'brush', 38, { g: 1.1, rate: [0.7, 0.3], drive: 2, cut: 0.7 }), fk(49, { g: 0.6, rate: 0.55, f: ['lowpass', 4200, 500, 0.7], cut: 1 }), ...seq(5, (i) => kit(i % 2 ? 41 : 45, { at: 0.25 + i * 0.11, g: 0.45 - i * 0.06, rate: 0.5, cut: 0.25 }))] },
  // the end of a bounce: a wet bang
  terd_pop: { gain: 0.95, layers: [...wet(0, 1.2, 0.8), kit(41, { g: 1, rate: [1.1, 0.6], cut: 0.3 }), L('bass', 'boom808', 43, { d: 0.06, g: 0.9, rate: [1.9, 0.7], cut: 0.2 }), ...bubbles(4, 0.07, 0.2, 0.4, 0.8)] },
  terd_pop_2: { gain: 0.95, layers: [...fart(0, 0.12, 1.5, 0.9, 60, 0.8), ...wet(0.05, 1.2, 0.7), kit(41, { at: 0.05, g: 1, rate: [1, 0.5], cut: 0.32 })] },
  terd_pop_3: { gain: 0.95, layers: [...wet(0, 1.1, 1.05), ...wet(0.05, 0.7, 0.6), kit(41, { g: 1, rate: [1.3, 0.7], cut: 0.26 })] },
  boing: { gain: 0.6, layers: [L('bass', 'rubber', 50, { d: 0.12, rate: [0.8, 1.9, 1.2], motion: 0.8, f: ['bandpass', 500, 1500, 2], cut: 0.2 }), kit(63, { g: 0.6, rate: [1.1, 0.7], cut: 0.1 })] },
  boing_2: { gain: 0.6, layers: [L('bass', 'rubber', 54, { d: 0.12, rate: [0.9, 2.1, 1.4], motion: 0.8, f: ['bandpass', 600, 1700, 2], cut: 0.18 }), kit(63, { g: 0.6, rate: [1.3, 0.8], cut: 0.1 })] },
  plunge: { gain: 0.9, layers: [L('drums', 'brush', 38, { g: 1.1, rate: [0.9, 0.5], f: ['bandpass', 900, 2600, 0.8], cut: 0.5 }), kit(41, { g: 0.8, rate: [1, 0.5], cut: 0.24 }), acc(42, { at: 0.04, g: 0.5, release: 0.2, rate: [1.2, 0.7], cut: 0.6 }), ...bubbles(10, 0.12, 0.55, 0.6, 0.85)] },
  plunge_2: { gain: 0.9, layers: [L('drums', 'brush', 38, { g: 1.1, rate: [1.1, 0.6], f: ['bandpass', 1100, 2300, 0.8], cut: 0.44 }), kit(45, { g: 0.8, rate: [1, 0.55], cut: 0.22 }), ...bubbles(8, 0.1, 0.45, 0.6, 1)] },
  sizzle: { gain: 0.85, layers: [acc(46, { g: 0.9, release: 0.25, rate: 0.9, flap: [37, 24, 0.5], cut: 0.95 }), L('perc', 'brush', 70, { g: 0.8, rate: [0.6, 0.3], cut: 0.7 }), kit(41, { g: 0.7, rate: [0.8, 0.45], cut: 0.24 }), ...bubbles(9, 0.05, 0.6, 0.45, 0.7)] },
  ice_crack: { gain: 0.8, layers: [kit(37, { g: 1, rate: 0.9, cut: 0.08 }), kit(37, { at: 0.06, g: 0.9, rate: 0.7, cut: 0.08 }), ...seq(5, (i) => L('keys', 'celesta', [90, 97, 86, 94, 101][i], { at: 0.05 + i * 0.05, d: 0.05, g: 0.6, cut: 0.25 })), ...bubbles(6, 0.2, 0.4, 0.4, 0.8)] },
  snap: { gain: 0.8, layers: [L('keys', 'clav', 91, { d: 0.05, g: 1, rate: [1.3, 0.8], cut: 0.12 }), ...seq(5, (i) => L('keys', 'celesta', [84, 91, 79, 88, 76][i], { at: 0.03 + i * 0.045, d: 0.04, g: 0.6 - i * 0.07, rate: 1.4, cut: 0.12 })), kit(37, { g: 0.9, rate: 1.5, cut: 0.05 })] },
  twang: { gain: 0.8, layers: [L('bass', 'rubber', 38, { d: 0.5, g: 1, rate: [1.5, 0.9, 1.1, 0.95], motion: 0.8, flap: [24, 9, 0.6], cut: 0.8 }), L('keys', 'clav', 60, { d: 0.3, g: 0.6, rate: [1.1, 0.9], cut: 0.5 })] },
  acid: { gain: 0.6, layers: [L('perc', 'brush', 70, { g: 0.9, rate: 0.35, cut: 0.6 }), acc(46, { g: 0.3, release: 0.2, rate: 1.2, flap: [31, 23, 0.6], cut: 0.8 }), ...bubbles(12, 0, 0.8, 0.5, 1.1)] },
  star: { gain: 0.75, layers: [L('keys', 'celesta', 86, { d: 0.4, cut: 0.8 }), L('keys', 'celesta', 93, { at: 0.06, d: 0.4, cut: 0.8 }), L('keys', 'vibes', 98, { at: 0.12, d: 0.3, g: 0.5, cut: 0.7 }), fk(56, { g: 0.25, rate: 1.5, cut: 0.2 })] },
  score_tick: { gain: 0.36, layers: [L('keys', 'kalimba', 88, { d: 0.03, cut: 0.07 })] },
  // monkey, llama, boar, raccoon, then the two bonus throwers (monkey and boar again, bigger)
  animal_0: { gain: 0.75, layers: seq(4, (i) => L('lead', 'clarinet', 69 + i * 3, { at: i * 0.115, d: 0.09, g: 0.7 + i * 0.1, rate: [0.72, 1.42], drive: 1.6, cut: 0.105 })) },
  animal_1: { gain: 0.75, layers: [L('lead', 'reed', 57, { d: 0.5, rate: [0.9, 1.15, 0.8], flap: [17, 13, 0.55], drive: 1.8, f: ['bandpass', 900, 1300, 1.6], cut: 0.54 }), ...wet(0.46, 0.7, 1.6)] },
  animal_2: { gain: 0.8, layers: [0, 0.17].flatMap((at, i) => [L('bass', 'oxide', 38, { at, d: 0.13, g: 1, rate: [0.8, 1.3 + i * 0.3], flap: [34, 48, 0.9], drive: 2.6, f: ['bandpass', 420, 900, 1.5], cut: 0.15 })]).concat([L('lead', 'clarinet', 74, { at: 0.34, d: 0.2, g: 0.5, rate: [0.8, 1.7, 1.2], drive: 2.5, cut: 0.24 })]) },
  animal_3: { gain: 0.7, layers: seq(6, (i) => L('keys', 'clav', 76 + ((i * 5) % 7), { at: i * 0.058, d: 0.04, g: 0.8, rate: [1.3, 0.85], drive: 1.4, cut: 0.055 })).concat([L('lead', 'reed', 69, { at: 0.36, d: 0.16, g: 0.7, rate: [0.8, 1.4, 1], flap: [33, 40, 0.7], cut: 0.2 })]) },
  animal_4: { gain: 0.8, layers: seq(3, (i) => L('lead', 'clarinet', 60 + i * 3, { at: i * 0.15, d: 0.12, g: 0.9, rate: [0.7, 1.4], drive: 2.2, cut: 0.14 })) },
  animal_5: { gain: 0.85, layers: [0, 0.2].map((at) => L('bass', 'oxide', 33, { at, d: 0.17, rate: [0.8, 1.35], flap: [26, 36, 0.92], drive: 3, f: ['bandpass', 330, 700, 1.4], cut: 0.19 })) },
  // the set pieces
  geyser_on: { gain: 0.75, layers: geyser(1) },
  geyser_on_2: { gain: 0.75, layers: geyser(1.18) },
  jet_lift: { gain: 0.6, layers: [air({ g: 1, rate: [0.8, 1.9], f: ['bandpass', 600, 2800, 1.6], fade: 0.4, cut: 0.3 }), L('lead', 'altoFlute', 67, { d: 0.25, g: 0.5, rate: [0.7, 1.6], cut: 0.28 })] },
  gust: { gain: 0.26, layers: gust(1, 1.1) },
  gust_2: { gain: 0.26, layers: gust(1.2, 1.0) },
  drain_in: { gain: 0.8, layers: [L('bass', 'rubber', 55, { d: 0.3, g: 1, rate: [1.7, 0.55], flap: [19, 11, 0.8], f: ['bandpass', 1300, 300, 3], cut: 0.35 }), L('drums', 'brush', 38, { g: 0.8, rate: [0.9, 0.3], f: ['bandpass', 1800, 300, 2], cut: 0.32 }), ...bubbles(5, 0.03, 0.24, 0.45, 0.6)] },
  drain_out: { gain: 0.8, layers: [...wet(0, 0.8, 1.5).slice(0, 2), kit(63, { g: 1, rate: [1.3, 0.7], cut: 0.07 }), L('keys', 'marimba', 67, { at: 0.07, d: 0.1, g: 0.9, rate: [0.9, 1.9], cut: 0.18 })] },
  bonk: { gain: 0.8, layers: bonk(62, 1) },
  bonk_2: { gain: 0.8, layers: bonk(59, 0.92) },
  sproing: { gain: 0.75, layers: sproing(45, 1) },
  sproing_2: { gain: 0.75, layers: sproing(48, 1.05) },
  bubble_pop: { gain: 0.75, layers: [kit(63, { g: 0.9, rate: [1.4, 2.4], cut: 0.05 }), L('keys', 'celesta', 88, { at: 0.06, d: 0.2, g: 0.9, cut: 0.25 }), L('keys', 'celesta', 95, { at: 0.15, d: 0.2, g: 0.9, cut: 0.3 })] },
  blade_hit: { gain: 0.8, layers: [kit(37, { g: 1.1, rate: 0.65, cut: 0.1 }), L('keys', 'marimba', 48, { d: 0.05, g: 0.9, cut: 0.15 }), air({ at: 0.03, g: 0.7, rate: [1.6, 0.8], f: ['bandpass', 2600, 700, 1.5], fade: 0.2, cut: 0.27 })] },
  thunder: { gain: 1, layers: thunder(1, 3) },
  thunder_2: { gain: 1, layers: thunder(0.86, 7) },
  // the King fights back
  king_swat: { gain: 0.85, layers: [air({ g: 0.8, rate: [1, 2.2], f: ['bandpass', 500, 3000, 2], fade: 0.65, cut: 0.19 }), kit(63, { at: 0.17, g: 1.1, rate: [0.75, 0.5], cut: 0.12 }), kit(37, { at: 0.17, g: 0.8, rate: 0.9, cut: 0.07 }), L('bass', 'rubber', 43, { at: 0.17, d: 0.1, g: 0.8, rate: [1.5, 0.8], cut: 0.18 })] },
  king_blow: { gain: 0.8, layers: [air({ g: 0.55, rate: [0.5, 1.2], f: ['bandpass', 300, 1500, 3], fade: 0.68, cut: 0.4 }), air({ at: 0.42, g: 1, rate: [1, 0.8], f: ['bandpass', 2400, 1100, 1], fade: 0.15, cut: 1 }), ...shimmer(0.55, [96, 101, 93, 98, 103, 95, 100], 0.11, 0.3)] },
  king_throw: { gain: 0.8, layers: [air({ g: 0.8, rate: [0.8, 1.7], f: ['bandpass', 500, 2200, 1.5], fade: 0.3, cut: 0.3 }), L('bass', 'rubber', 50, { at: 0.04, d: 0.35, g: 0.9, rate: [1, 1.6], flap: [24, 38, 0.95], f: ['bandpass', 600, 1500, 1.5], cut: 0.38 })] },
  plunger_hit: { gain: 0.8, layers: [kit(63, { g: 1.1, rate: [0.8, 0.45], cut: 0.13 }), L('bass', 'rubber', 48, { d: 0.08, g: 0.9, rate: [1.4, 0.7], cut: 0.18 }), L('keys', 'marimba', 43, { at: 0.05, d: 0.08, g: 0.7, rate: [1.1, 0.8], cut: 0.15 })] },
  king_summon: { gain: 0.85, layers: [...[[0, 67, 0.2], [0.24, 74, 0.45]].flatMap(([at, m, d]) => [L('lead', 'brass', m, { at, d, g: 1, cut: d + 0.1 }), L('lead', 'brass', m - 12, { at, d, g: 0.6, cut: d + 0.1 })]), kit(41, { at: 0.24, g: 1, rate: 0.8, cut: 0.4 }), kit(36, { at: 0.24, g: 1, cut: 0.3 })] },
  shield_up: { gain: 0.65, layers: [...shimmer(0, [79, 83, 86, 91, 95, 98], 0.06), L('pad', 'choir', 67, { d: 0.45, g: 0.6, rate: [0.8, 1.6], fade: 0.5, cut: 0.5 })] },
  shield_down: { gain: 0.65, layers: [...shimmer(0, [95, 91, 86, 83, 79], 0.055), L('pad', 'choir', 74, { d: 0.4, g: 0.6, rate: [1.1, 0.5], cut: 0.45 })] },
  shield_hit: { gain: 0.65, layers: [L('keys', 'celesta', 98, { d: 0.08, g: 1, cut: 0.2 }), L('keys', 'prism', 91, { d: 0.05, g: 0.6, cut: 0.18 }), kit(37, { g: 0.4, rate: 1.9, cut: 0.04 })] },
  // the interface
  place: { gain: 0.5, layers: [kit(37, { g: 0.9, rate: 0.9, cut: 0.07 }), L('keys', 'marimba', 67, { d: 0.03, g: 0.8, cut: 0.1 })] },
  erase: { gain: 0.45, layers: [air({ g: 1, rate: [1.9, 0.9], f: ['bandpass', 3200, 900, 1.5], fade: 0.65, cut: 0.2 })] },
  nope: { gain: 0.6, layers: [0, 0.11].map((at) => L('lead', 'reed', 46, { at, d: 0.09, g: 1, flap: [58, 58, 0.8], drive: 2.5, f: ['lowpass', 1400, 1100, 1], cut: 0.095 })) },
  rewind: { gain: 0.55, layers: [L('lead', 'clarinet', 74, { d: 0.4, g: 0.8, rate: [0.6, 1.3, 0.9, 1.7, 1.3, 2.3], flap: [28, 46, 0.85], cut: 0.4 }), air({ g: 0.4, rate: [1, 2.2], f: ['highpass', 1800, 3600, 0.7], flap: [28, 46, 0.8], cut: 0.38 })] },
  rank: { gain: 0.7, layers: [[0, 79], [0.14, 83], [0.28, 86]].flatMap(([at, m], i) => [L('keys', 'vibes', m, { at, d: 0.12, g: 0.9, cut: i < 2 ? 0.22 : 0.34 }), L('keys', 'marimba', m - 12, { at, d: 0.08, g: 0.6, cut: 0.18 })]) },
  coach: { gain: 0.55, layers: [L('lead', 'altoFlute', 96, { d: 0.32, g: 1, rate: [0.96, 1.02, 1], flap: [34, 38, 0.6], cut: 0.35 }), L('lead', 'altoFlute', 97, { d: 0.32, g: 0.5, flap: [34, 38, 0.6], cut: 0.35 })] },
};
