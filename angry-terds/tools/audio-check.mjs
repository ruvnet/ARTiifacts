// Renders every sound and both music loops in headless Chrome and writes artifacts/audio-report.md.
// Usage: node tools/audio-check.mjs
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const root = new URL('../', import.meta.url);
const RATE = 44100;
const BAR = (4 * 60) / 104;
const MAX_SECONDS = 2.8;
const MIN_RMS = 0.01;
const NAMES = ['ui_tap', 'ui_back', 'stretch', 'launch', 'fart', 'whoosh', 'ability_boost', 'ability_split',
  'ability_spray', 'ability_acid', 'ability_slam', 'ability_bomb', 'splat', 'hit_wood', 'hit_glass',
  'hit_stone', 'break_wood', 'break_glass', 'break_stone', 'enemy_hit', 'enemy_die_soap', 'enemy_die_tp',
  'enemy_die_spray', 'enemy_die_toilet', 'explosion', 'acid', 'star', 'win', 'lose', 'score_tick',
  'animal_0', 'animal_1', 'animal_2', 'animal_3', 'animal_4', 'animal_5',
  'geyser_on', 'jet_lift', 'gust', 'drain_in', 'drain_out', 'bonk', 'sproing', 'bubble_pop', 'blade_hit', 'thunder',
  'king_swat', 'king_blow', 'king_throw', 'plunger_hit', 'king_summon', 'shield_up', 'shield_down', 'shield_hit',
  'place', 'erase', 'nope', 'rewind', 'rank', 'coach', 'king_laugh', 'king_ouch'];

// Runs in the page: render one job through an OfflineAudioContext and measure it.
async function render({ kind, name, seconds, rate, names }) {
  const off = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
  const audio = window.createAudio({ contextFactory: () => off });
  await audio.unlock();
  if (kind === 'sound') audio.play(name);
  if (kind === 'pile') for (const n of names) audio.play(n, { gain: 1.5 });
  if (kind === 'music') {
    audio.music(name);
    audio.update(0.1);
    for (let t = 0.1; t < seconds - 0.2; t += 0.1) off.suspend(t).then(() => { audio.update(0.1); off.resume(); });
  }
  const buffer = await off.startRendering();
  let peak = 0, sum = 0, last = 0, bad = 0;
  const channels = [buffer.getChannelData(0), buffer.getChannelData(1)];
  for (let i = 0; i < buffer.length; i++) {
    for (const data of channels) {
      const a = Math.abs(data[i]);
      if (!Number.isFinite(a)) bad++;
      if (a > peak) peak = a;
      if (a > 0.001) last = i;
    }
  }
  for (let i = 0; i <= last; i++) sum += (channels[0][i] ** 2 + channels[1][i] ** 2) / 2;
  return { duration: (last + 1) / rate, peak, rms: Math.sqrt(sum / (last + 1)), bad };
}

function problems(job, r) {
  const found = [];
  if (r.bad) found.push('NaN');
  if (r.peak > 1) found.push('clip');
  if (r.rms < (job.kind === 'music' ? 0.005 : MIN_RMS)) found.push('too quiet');
  if (r.duration < (job.kind === 'music' ? 8 * BAR - 1 : 0.02)) found.push('too short');
  if (job.kind === 'sound' && r.duration > MAX_SECONDS) found.push('too long');
  return found;
}

const jobs = [
  ...NAMES.map((name) => ({ kind: 'sound', name, seconds: 3.5 })),
  { kind: 'pile', name: 'all sounds at once', seconds: 3.5 },
  ...['menu', 'game', 'world4'].map((name) => ({ kind: 'music', name, seconds: 8 * BAR + 0.5 })),
];

const source = await readFile(new URL('web/src/audio.js', root), 'utf8');
const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
});
const rows = [];
const errors = [];
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addScriptTag({ type: 'module', content: `${source}\nwindow.createAudio = createAudio;` });
  await page.waitForFunction(() => window.createAudio, null, { timeout: 10000 });
  for (const job of jobs) {
    const r = await page.evaluate(render, { ...job, rate: RATE, names: NAMES });
    rows.push({ job, r, found: problems(job, r) });
  }
} finally {
  await browser.close();
}

const failed = rows.filter((x) => x.found.length);
const table = rows.map(({ job, r, found }) => {
  const label = job.kind === 'music' ? `music ${job.name} (8 bars)` : job.name;
  return `| ${label} | ${r.duration.toFixed(2)} | ${r.peak.toFixed(3)} | ${r.rms.toFixed(3)} | ${found.join(', ') || 'ok'} |`;
});
const report = [
  '# Audio check',
  '',
  `OfflineAudioContext render in headless Chrome, ${RATE} Hz stereo. ${rows.length - failed.length}/${rows.length} pass, ${errors.length} page errors.`,
  `Limits: no NaN, peak <= 1.0, RMS >= ${MIN_RMS} (music 0.005), one-shot duration <= ${MAX_SECONDS} s.`,
  'RMS is taken over the audible span (up to the last sample above 0.001).',
  '',
  '| sound | duration s | peak | RMS | result |',
  '|---|---|---|---|---|',
  ...table,
  '',
].join('\n');
await mkdir(new URL('artifacts/', root), { recursive: true });
await writeFile(new URL('artifacts/audio-report.md', root), report);
console.log(report);
if (failed.length || errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
}
