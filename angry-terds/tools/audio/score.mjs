// The Angry Terds soundtrack: original melodies and arrangements, written as Pulse Studio projects.
// Each tune is 16 bars of 4/4. Melody tokens are eighths; "a/b" is two sixteenths, "-" holds, "." rests.
const PC = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
const midi = (n) => { const m = /^([A-G][#b]?)(\d)$/.exec(n); return PC[m[1]] + 12 * (+m[2] + 1); };
function chord(name) {
  const m = /^([A-G][#b]?)(m?)(7?)$/.exec(name), r = PC[m[1]];
  return { root: r, tones: [0, m[2] ? 3 : 4, 7, ...(m[3] ? [10] : [])].map((i) => r + i) };
}
export function melody(bars) {
  const out = [];
  bars.forEach((bar, b) => {
    const cells = bar.trim().split(/\s+/);
    if (cells.length !== 8) throw new Error(`bar ${b + 1} has ${cells.length} eighths: ${bar}`);
    cells.forEach((cell, i) => cell.split('/').forEach((t, k, all) => {
      if (t === '.') return;
      const len = 2 / all.length;
      if (t === '-') { if (out.length) out[out.length - 1].len += len; return; }
      out.push({ step: b * 16 + i * 2 + k * len, midi: midi(t), len: len * 0.92, vel: i === 0 ? 0.92 : i % 2 ? 0.74 : 0.83 });
    }));
  });
  return out;
}
const near = (pc, lo) => { let m = pc % 12; while (m < lo) m += 12; return m; };
const fx = (id, amount) => ({ id, amount, enabled: true });
const shift = (notes, by, vel = 1) => notes.map((n) => ({ ...n, midi: n.midi + by, vel: n.vel * vel }));
const within = (notes, a, b) => notes.filter((n) => n.step >= a * 16 && n.step < b * 16);

// bass patterns: [sixteenth, which (0 root, 1 fifth, 2 octave), length]
const BASS = {
  bounce: [[0, 0, 2.5], [6, 0, 1.5], [8, 1, 2.5], [12, 2, 1.5], [14, 1, 1.5]],
  tumbao: [[0, 0, 4], [6, 1, 3], [12, 2, 3]],
  gentle: [[0, 0, 6], [8, 1, 4], [14, 0, 1.5]],
  oompah: [[0, 0, 2.2], [8, 1, 2.2]],
  gallop: [[0, 0, 1.6], [2, 0, 0.8], [3, 0, 0.8], [4, 0, 1.6], [6, 0, 0.8], [7, 0, 0.8], [8, 0, 1.6], [10, 0, 0.8], [11, 0, 0.8], [12, 2, 1.6], [14, 1, 1.6]],
  drip: [[0, 0, 0.7], [2, 0, 0.7], [3, 2, 0.6], [6, 0, 0.7], [8, 0, 0.7], [10, 1, 0.7], [11, 0, 0.6], [14, 2, 0.7]],
};
function bassLine(chords, pat, lo) {
  return chords.flatMap((c, b) => BASS[pat].map(([s, w, len], i) => {
    const r = near(chord(c).root, lo);
    return { step: b * 16 + s, midi: r + [0, 7, 12][w], len, vel: i ? 0.78 : 0.94 };
  }));
}
const HITS = { off: [2, 6, 10, 14], calypso: [0, 3, 6, 10, 13], sync: [3, 6, 11, 14], arp: null, hold: 'hold', chug: [0, 2, 3, 4, 6, 7, 8, 10, 11, 12, 14] };
function comp(chords, how, lo, len = 1.2, vel = 0.66) {
  return chords.flatMap((c, b) => {
    const { tones } = chord(c), v = tones.slice(0, 4).map((t) => near(t, lo)).sort((x, y) => x - y);
    if (how === 'hold') return v.map((m) => ({ step: b * 16, midi: m, len: 15.5, vel }));
    if (how === 'arp') return Array.from({ length: 16 }, (_, s) => s).filter((s) => s % 2 === 0).map((s, i) => ({ step: b * 16 + s, midi: v[[0, 1, 2, 1, 2, 1, 0, 1][i] % v.length] + (i % 4 === 2 ? 12 : 0), len: 2, vel: i % 4 ? vel * 0.82 : vel }));
    if (how === 'power') { const r = near(chord(c).root, lo); return HITS.chug.flatMap((s) => [r, r + 7].map((m) => ({ step: b * 16 + s, midi: m, len: s % 4 === 0 ? 1.7 : 0.8, vel: s % 4 === 0 ? vel : vel * 0.75 }))); }
    return HITS[how].flatMap((s) => v.map((m) => ({ step: b * 16 + s, midi: m, len, vel: s % 4 === 2 ? vel : vel * 0.85 })));
  });
}
// drums as strings of 16: x hit, o softer, . rest
const KIT = { k: 36, s: 38, r: 37, h: 42, H: 46, c: 49, t: 45, T: 50, f: 41, b: 56, g: 63, G: 60, m: 70, d: 53, p: 39 };
function drums(rows, { fills = [7, 15], crash = [0, 8] } = {}) {
  const out = [];
  for (let b = 0; b < 16; b++) {
    const fill = fills.includes(b);
    for (const [k, pat] of Object.entries(rows)) {
      const p = pat.replace(/\s/g, ''), seg = p.slice((b * 16) % p.length, ((b * 16) % p.length) + 16);
      [...seg].forEach((ch, s) => { if (ch !== '.' && !(fill && s >= 10 && 'sr'.includes(k))) out.push({ step: b * 16 + s, midi: KIT[k], len: 1, vel: ch === 'x' ? 0.86 : 0.46 }); });
    }
    if (fill) [[10, 'T'], [11, 'T'], [12, 't'], [13, 't'], [14, 'f'], [15, 's']].forEach(([s, k], i) => out.push({ step: b * 16 + s, midi: KIT[k], len: 1, vel: 0.62 + i * 0.05 }));
    if (crash.includes(b)) out.push({ step: b * 16, midi: 49, len: 2, vel: 0.6 });
  }
  return out;
}
const T = (kind, voice, volume, pan, notes, effects = [], extra = {}) => ({ kind, voice, volume, pan, notes, fx: effects, ...extra });

const flushChords = ['G', 'Em', 'C', 'D', 'G', 'Em', 'C', 'D', 'C', 'G', 'Am', 'D', 'G', 'C', 'D', 'G'];
const flush = melody([
  'D5 D5/E5 G5 . B5 - A5 G5', 'E5 E5/G5 B5 . B5 - A5 .', 'C6 C6/B5 A5 . G5 - E5 G5', 'A5 - F#5 . D5 - . D5',
  'D5 D5/E5 G5 . B5 - D6 B5', 'E6 - D6 B5 G5 - . .', 'C6 C6/B5 A5 . E5 - G5 C6', 'B5 - A5 F#5 D5 - - .',
  'E5 . G5 C6 E6 - D6 C6', 'D6 - B5 G5 B5 - . .', 'C6 . A5 E5 A5 - B5 C6', 'B5/C6 B5 A5 F#5 A5 - D5 .',
  'D5 D5/E5 G5 . B5 - A5 G5', 'C6 - E6 . D6 C6 G5 A5', 'F#5 . A5 D6 C6 - A5 F#5', 'G5 . D5 . G5 - . .']);
const lagoonChords = ['C', 'F', 'G', 'C', 'C', 'Am', 'Dm', 'G', 'F', 'C', 'G', 'Am', 'Dm', 'G', 'C', 'G'];
const lagoon = melody([
  'E5 - - G5 - - C6 -', 'A5 - - F5 - - A5 .', 'B5 - - G5 - - D5 .', 'C5 E5 G5 E5 C5 - . .',
  'E5 - - G5 - - C6 -', 'E6 - - C6 - - A5 .', 'F5 A5 D6 . C6 A5 F5 .', 'G5 - B5 - D6 - . .',
  'C6 . A5 C6 . A5 F5 .', 'G5 . E5 G5 . E5 C5 .', 'D5 . G5 B5 . A5 G5 .', 'C6 - - A5 - - E5 .',
  'F5/G5 A5 D6 - C6 - A5 .', 'G5/A5 B5 D6 - B5 - G5 .', 'C6 . G5 . E5 - C5 .', 'D5 G5 B5 D6 G5 - . .']);
const peakChords = ['D', 'A', 'Bm', 'G', 'D', 'A', 'G', 'A', 'Bm', 'F#m', 'G', 'D', 'Em', 'A', 'D', 'A'];
const peak = melody([
  'F#5 A5 D6 A5 F#6 - D6 .', 'E6 C#6 A5 C#6 E5 - . .', 'D6 B5 F#5 B5 D6 - F#6 .', 'G6 - D6 B5 G5 - . .',
  'F#5 A5 D6 A5 F#6 - A6 .', 'G6 E6 C#6 A5 E6 - . .', 'B5 D6 G6 - F#6 E6 D6 .', 'E6 - C#6 - A5 - . .',
  'D6 - - C#6 B5 - F#5 .', 'A5 - - C#6 F#5 - . .', 'G5 B5 D6 G6 F#6 - E6 .', 'D6 - A5 - F#5 - . .',
  'G5 B5 E6 . D6 B5 G5 .', 'A5 C#6 G6 . E6 C#6 A5 .', 'F#6 - E6 - D6 - A5 .', 'C#6 E6 A5 C#6 E6 - . .']);
const fairChords = ['Am', 'E7', 'E7', 'Am', 'Am', 'Dm', 'E7', 'Am', 'F', 'C', 'G', 'E7', 'Dm', 'Am', 'E7', 'Am'];
const fair = melody([
  'A5 G#5/A5 E5 . C6 B5/C6 A5 .', 'B5 A#5/B5 G#5 . E5 - . .', 'D6 C#6/D6 B5 . G#5 A5/B5 E5 .', 'C6 - B5 C6 A5 - . .',
  'A5 G#5/A5 E5 . C6 B5/C6 E6 .', 'F6 E6/F6 D6 . A5 - . .', 'E6 D6 B5 G#5 B5 - D6 .', 'C6 B5 A5 . A5 - . .',
  'C6 . A5 . F5 A5 C6 .', 'E6 . C6 . G5 C6 E6 .', 'D6 . B5 . G5 B5 D6 .', 'E6 D6 C6 B5 G#5 - . .',
  'F5/A5 D6 . A5 F6 - D6 .', 'E5/A5 C6 . A5 E6 - C6 .', 'B5 G#5 E5 G#5 B5 D6 C6 B5', 'A5 . E5 . A4 - . .']);
const forgeChords = ['Em', 'Em', 'C', 'D', 'Em', 'G', 'C', 'B7', 'Am', 'Em', 'C', 'D', 'Em', 'C', 'B7', 'Em'];
const forge = melody([
  'E5 - - G5 F#5 - E5 .', 'B4 - - D5 E5 - - .', 'E5 - - G5 C6 - B5 .', 'A5 - - F#5 D5 - - .',
  'E5 - - G5 B5 - A5 .', 'G5 - B5 - D6 - - .', 'C6 - - B5 G5 - E5 .', 'F#5 - D#5 - B4 - - .',
  'A5 - C6 - E6 - - D6', 'B5 - - G5 E5 - - .', 'G5 - C6 - E6 - D6 C6', 'D6 - A5 - F#5 - - .',
  'E5 E5 G5 . B5 B5 E6 .', 'E6 - D6 C6 G5 - - .', 'B5 - A5 F#5 D#5 - F#5 .', 'E5 . E5 . E5 - . .']);
const stormChords = ['Dm', 'Dm', 'Bb', 'C', 'Dm', 'F', 'Gm', 'A', 'Bb', 'C', 'Dm', 'Dm', 'Gm', 'Bb', 'A', 'Dm'];
const storm = melody([
  'D5 . D5 F5 A5 - G5 F5', 'E5 . F5 . D5 - . .', 'D5 . D5 F5 Bb5 - A5 F5', 'G5 . E5 . C5 - . .',
  'D5 . D5 F5 A5 - G5 F5', 'A5 . C6 . A5 - F5 .', 'G5 . Bb5 . D6 - C6 Bb5', 'A5 - - E5 C#5 - . .',
  'F5 F5 . D5 Bb5 - - .', 'G5 G5 . E5 C6 - - .', 'A5 A5 . F5 D6 - C6 A5', 'F5 - E5 F5 D5 - . .',
  'Bb5 . A5 G5 D5 - G5 .', 'F5 . G5 A5 Bb5 - D6 .', 'C#6 - A5 - E5 - G5 .', 'F5 E5 D5 . D5 - . .']);
const steps = (chords, up) => chords.map((c) => { const m = /^([A-G][#b]?)(.*)$/.exec(c); return Object.keys(PC).find((k) => PC[k] === (PC[m[1]] + up) % 12) + m[2]; });

function volcano(up, bpm, boss) {
  const ch = steps(forgeChords, up), tune = shift(forge, up);
  return { bpm, swing: 0, tracks: [
    T('drums', 'proKit', 0.9, 0, drums(boss
      ? { k: 'x.xxx.x.x.xxx.x.', s: '....x..o....x..o', H: 'x...x...x...x...', h: '..o...o...o...o.', f: 'x..x..x.........' }
      : { k: 'x..xx.x.x..xx.x.', s: '....x.......x..o', h: 'x.o.x.o.x.o.x.o.' }, { crash: boss ? [0, 4, 8, 12] : [0, 8] }), [fx('compressor', 0.3)]),
    T('bass', 'reese', 0.74, 0, bassLine(ch, 'gallop', 28), [fx('drive', 0.2)]),
    T('lead', 'proAmp', 0.3, -0.42, comp(ch, 'power', 40, 1, 0.8)),
    T('lead', 'proAmp', 0.27, 0.44, shift(comp(ch, 'power', 40, 1, 0.72), 0, 0.96), [fx('chorus', 0.2)]),
    T('lead', 'brass', 0.96, 0.05, tune, [fx('reverb', 0.24)]),
    T('lead', 'brass', 0.5, -0.2, shift(within(tune, 8, 16), -12), [fx('reverb', 0.24)]),
    T('pad', boss ? 'choir' : 'eclipse', boss ? 0.46 : 0.38, 0, comp(ch, 'hold', 52, 15.5, 0.6), [fx('reverb', 0.4)]),
    ...(boss ? [T('keys', 'chamberShort', 0.44, 0.25, comp(ch, 'arp', 64, 1, 0.8), [fx('reverb', 0.2)])] : []),
  ] };
}

export const TUNES = {
  // Title: a cocky strut. The hook everything else is related to.
  title: { bpm: 118, swing: 0.12, tracks: [
    T('drums', 'proKit', 0.86, 0, drums({ k: 'x.....x.x..x....', s: '....x..o....x...', h: 'x.x.x.x.x.x.x.x.', b: '..............x.' }), [fx('compressor', 0.25)]),
    T('perc', 'falKit', 0.46, 0.25, drums({ p: '....x.......x...', m: 'o.o.o.o.o.o.o.o.' }, { fills: [], crash: [] })),
    T('bass', 'pick', 0.84, 0, bassLine(flushChords, 'bounce', 31), [fx('drive', 0.12)]),
    T('keys', 'clav', 0.4, -0.3, comp(flushChords, 'sync', 55, 1, 0.68)),
    T('lead', 'brass', 0.9, 0.08, flush, [fx('reverb', 0.2)]),
    T('keys', 'marimba', 0.62, 0.3, shift(flush, 0, 0.85), [fx('reverb', 0.16)]),
    T('lead', 'brass', 0.44, -0.3, shift(within(flush, 8, 16), -12), [fx('reverb', 0.2)]),
    T('pad', 'organ', 0.24, 0, comp(flushChords, 'hold', 55, 15, 0.5)),
  ] },
  // Flush Falls: calypso on steel pan.
  world0: { bpm: 108, swing: 0.06, tracks: [
    T('drums', 'brush', 0.8, 0, drums({ k: 'x.....x.x.....x.', r: '...x..x...x.x...', h: 'x.o.x.o.x.o.x.o.' })),
    T('perc', 'proKit', 0.6, 0.3, drums({ G: 'x..x..o.x..x.o..', g: '..o..x....o...x.', m: 'x.x.x.x.x.x.x.x.' }, { fills: [], crash: [] })),
    T('bass', 'upright', 0.92, 0, bassLine(lagoonChords, 'tumbao', 33)),
    T('lead', 'mallet', 0.8, 0.06, lagoon, [fx('reverb', 0.26)]),
    T('keys', 'marimba', 0.56, -0.34, comp(lagoonChords, 'calypso', 57, 1, 0.66), [fx('reverb', 0.16)]),
    T('lead', 'proNylon', 0.42, 0.36, comp(lagoonChords, 'off', 52, 1.2, 0.6)),
    T('lead', 'altoFlute', 0.5, -0.1, within(lagoon, 8, 16), [fx('reverb', 0.3)]),
  ] },
  // Porcelain Peak: music box, short strings and sleigh shakers.
  world1: { bpm: 100, swing: 0.1, tracks: [
    T('drums', 'brush', 0.62, 0, drums({ k: 'x.......x.......', s: '....x.......x...', m: 'x.xox.xox.xox.xo' }, { crash: [0] })),
    T('perc', 'club', 0.24, 0.2, drums({ d: 'x...x...x...x...' }, { fills: [], crash: [] }), [fx('highpass', 0.6), fx('reverb', 0.3)]),
    T('bass', 'fretless', 0.8, 0, bassLine(peakChords, 'gentle', 33)),
    T('keys', 'celesta', 0.86, 0.1, peak, [fx('reverb', 0.34)]),
    T('keys', 'chamberShort', 0.72, -0.25, comp(peakChords, 'off', 57, 1, 0.68), [fx('reverb', 0.2)]),
    T('lead', 'clarinet', 0.52, 0.22, shift(within(peak, 8, 16), -12), [fx('reverb', 0.26)]),
    T('pad', 'chamberStrings', 0.5, 0, comp(peakChords, 'hold', 55, 15.5, 0.56), [fx('reverb', 0.3)]),
    T('keys', 'kalimba', 0.4, 0.4, comp(peakChords, 'arp', 69, 1.6, 0.6), [fx('delay', 0.2)]),
  ] },
  // Sludge Fair: a wonky oom-pah carnival in a sewer.
  world2: { bpm: 126, swing: 0.08, tracks: [
    T('drums', 'proKit', 0.84, 0, drums({ k: 'x.......x.......', s: '..o.x.o...o.x.oo', d: '..x...x...x...x.', b: '............o...' })),
    T('bass', 'round', 0.94, 0, bassLine(fairChords, 'oompah', 31)),
    T('keys', 'poly', 0.4, -0.3, comp(fairChords, 'off', 57, 0.9, 0.7), [fx('ps_wow', 0.3)]),
    T('pad', 'organ', 0.6, 0.22, comp(fairChords, 'off', 60, 1, 0.74)),
    T('lead', 'clarinet', 0.82, 0.05, fair, [fx('reverb', 0.24)]),
    T('keys', 'vibes', 0.5, 0.35, shift(fair, 0, 0.8), [fx('ps_wow', 0.25), fx('reverb', 0.2)]),
    T('lead', 'reed', 0.4, -0.3, shift(within(fair, 8, 16), -12), [fx('reverb', 0.2)]),
  ] },
  world3: volcano(0, 132, false),       // Mount Flushmore
  // Stormwater Park: a water park in a thunderstorm. Rolling toms, a dripping staccato bass, mallets and clarinet.
  world4: { bpm: 140, swing: 0, tracks: [
    T('drums', 'proKit', 0.86, 0, drums({ k: 'x.....x.x.x.....', s: '....x.......x...', t: '..xo......x..o..', f: '.......xo.....xo', h: 'x.o.x.o.x.o.x.o.' }, { fills: [3, 7, 11, 15], crash: [0, 8] }), [fx('compressor', 0.3)]),
    T('perc', 'brush', 0.3, 0.3, drums({ m: 'oooxoooxoooxooox' }, { fills: [], crash: [] })),
    T('bass', 'round', 0.9, 0, bassLine(stormChords, 'drip', 31), [fx('drive', 0.18)]),
    T('keys', 'chamberShort', 0.56, -0.32, comp(stormChords, 'chug', 52, 0.7, 0.62), [fx('reverb', 0.16)]),
    T('lead', 'clarinet', 0.82, 0.05, storm, [fx('reverb', 0.24)]),
    T('lead', 'mallet', 0.62, 0.28, storm, [fx('reverb', 0.28)]),
    T('lead', 'brass', 0.5, -0.2, shift(within(storm, 8, 16), -12), [fx('reverb', 0.24)]),
    T('pad', 'chamberStrings', 0.44, 0, comp(stormChords, 'hold', 55, 15.5, 0.58), [fx('reverb', 0.36)]),
  ] },
  boss: volcano(3, 148, true),          // The Toilet King: the same tune, up a minor third, faster, with a choir
};

const LOOP = 16;
/** The tune three times over, so the middle pass has everything ringing into it that a loop needs. */
export function project(name) {
  const t = TUNES[name], len = LOOP * 16;
  return {
    name, bpm: t.bpm, bars: LOOP * 3, swing: t.swing, master: 0.8, loop: false, loopStart: 0, loopEnd: len * 3, metronome: false,
    tracks: t.tracks.map((tr, i) => ({
      id: 't' + i, name: tr.voice, mute: false, solo: false, ...tr,
      notes: [0, 1, 2].flatMap((p) => tr.notes.map((n) => ({ ...n, id: `${i}-${p}-${n.step}-${n.midi}`, step: n.step + p * len }))),
    })),
  };
}
/** Seconds of one pass. */
export const loopSeconds = (name) => (LOOP * 4 * 60) / TUNES[name].bpm;

// Win and lose are short pieces too.
const sting = (bpm, bars, tracks) => ({ name: 'sting', bpm, bars: 8, end: bars * 16, swing: 0, master: 0.8, loop: false, loopStart: 0, loopEnd: 128, metronome: false,
  tracks: tracks.map((t, i) => ({ id: 's' + i, name: t.voice, mute: false, solo: false, ...t })) });
const n = (step, name, len, vel = 0.9, extra) => ({ step, midi: midi(name), len, vel, ...extra });
export const STINGS = {
  win: sting(126, 2, [
    T('lead', 'brass', 0.9, 0, [n(0, 'D5', 1), n(2, 'D5', 0.8), n(3, 'E5', 0.8), n(4, 'G5', 2), n(8, 'B5', 2), n(12, 'A5', 1.6), n(14, 'B5', 1.6), n(16, 'D6', 9)], [fx('reverb', 0.3)]),
    T('lead', 'brass', 0.6, -0.3, [n(4, 'B4', 2), n(8, 'D5', 2), n(12, 'F#5', 3), n(16, 'B5', 9), n(16, 'G5', 9)], [fx('reverb', 0.3)]),
    T('bass', 'pick', 0.8, 0, [n(0, 'G2', 2), n(4, 'G2', 2), n(8, 'C2', 2), n(12, 'D2', 3), n(16, 'G2', 8)]),
    T('keys', 'celesta', 0.5, 0.3, [n(16, 'G5', 1), n(17, 'B5', 1), n(18, 'D6', 1), n(19, 'G6', 1), n(20, 'B6', 1), n(21, 'D7', 5)], [fx('reverb', 0.35)]),
    T('drums', 'proKit', 0.9, 0, [0, 3, 4, 8, 12].map((s) => ({ step: s, midi: 36, len: 1, vel: 0.85 })).concat([12, 13, 14, 15].map((s, i) => ({ step: s, midi: 38, len: 1, vel: 0.6 + i * 0.1 })), [{ step: 16, midi: 49, len: 4, vel: 0.95 }, { step: 16, midi: 36, len: 1, vel: 1 }])),
  ]),
  lose: sting(96, 2, [
    T('lead', 'brass', 0.95, 0, [n(0, 'G4', 3), n(4, 'F#4', 3), n(8, 'F4', 3), n(12, 'E4', 12, 0.95, { curve: [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [1.0, -2, 0.5, 0.5], [1.8, -7, 0.4, 0.3]] })], [fx('reverb', 0.2), fx('ps_wow', 0.3)]),
    T('bass', 'round', 0.8, 0, [n(0, 'G2', 3), n(4, 'F#2', 3), n(8, 'F2', 3), n(12, 'E2', 8)]),
    T('drums', 'proKit', 0.6, 0, [{ step: 12, midi: 41, len: 2, vel: 0.8 }, { step: 24, midi: 38, len: 1, vel: 0.5 }]),
  ]),
};
