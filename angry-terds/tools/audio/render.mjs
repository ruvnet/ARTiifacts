#!/usr/bin/env node
// Renders the soundtrack and the effects with the Pulse Studio engine (pulse.ruv.io) in headless Chrome.
//   node tools/audio/render.mjs --pulse <folder with Pulse's public modules> [--only title,sfx]
// Output: web/audio/*.mp3 and web/audio/manifest.json. No account, key or wallet is involved: this is the same
// engine the studio page runs, bounced offline.
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
import { startServer, launch, ROOT } from '../lib/browser.mjs';
import { TUNES, STINGS, project, loopSeconds } from './score.mjs';
import { RECIPES } from './recipes.mjs';
import { CALLS, call } from './throat.mjs';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
const only = arg('only', '').split(',').filter(Boolean), want = (n) => !only.length || only.includes(n);
const out = path.join(ROOT, 'web/audio'), tmp = path.join(ROOT, 'artifacts/audio'); fs.mkdirSync(out, { recursive: true }); fs.mkdirSync(tmp, { recursive: true });
const manFile = path.join(out, 'manifest.json');
const man = fs.existsSync(manFile) ? JSON.parse(fs.readFileSync(manFile, 'utf8')) : { music: {}, sfx: {} };
const srv = await startServer(path.resolve(arg('pulse')));
const browser = await launch('webgl'), page = await (await browser.newContext()).newPage();
page.on('pageerror', (e) => console.error('page:', e.message));
fs.writeFileSync(path.join(arg('pulse'), 'blank.html'), '<!doctype html><title>render</title>');
await page.goto(srv.origin + '/blank.html');
const RATE = 44100, GUARD = 0.3, SYNC = 0.1, GAP = 0.12;

function wav(chs) {
  const n = chs[0].length, c = chs.length, b = Buffer.alloc(44 + n * c * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * c * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(c, 22); b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * c * 2, 28); b.writeUInt16LE(c * 2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * c * 2, 40);
  for (let i = 0, o = 44; i < n; i++) for (let k = 0; k < c; k++, o += 2) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(chs[k][i] * 32767))), o);
  return b;
}
const ff = (...a) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a]);
const f32 = (s) => { const b = Buffer.from(s, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
function lufs(file) { const t = execFileSync('bash', ['-c', `ffmpeg -hide_banner -nostats -i "${file}" -af ebur128 -f null - 2>&1 | grep "I:" | tail -1`]).toString(); return parseFloat(t.split(':')[1]); }
const peakOf = (chs) => { let p = 0; for (const c of chs) for (const v of c) p = Math.max(p, Math.abs(v)); return p; };
// one steady gain to a target loudness; peaks above the ceiling are rounded off, never pumped
function level(chs, target, tag) {
  const f = path.join(tmp, tag + '.wav'); const p = peakOf(chs); const pre = 0.9 / p; const a = chs.map((c) => c.map((v) => v * pre));
  fs.writeFileSync(f, wav(a)); const g = 10 ** ((target - lufs(f)) / 20);
  let over = 0; const T = 0.75, C = 0.92;
  for (const c of a) for (let i = 0; i < c.length; i++) { const x = c[i] * g, m = Math.abs(x); if (m > T) { over++; c[i] = Math.sign(x) * (T + (C - T) * Math.tanh((m - T) / (C - T))); } else c[i] = x; }
  fs.writeFileSync(f, wav(a));
  return { file: f, lufs: lufs(f), rounded: over / (a[0].length * a.length) };
}
// The middle pass as an exactly periodic loop. Pulse varies every pass a little, so the last 50 ms fade into what
// was playing just before the pass began: jumping back to the start then continues the same waveform. The guard on
// both sides is a copy of the loop itself, so a decoder that adds or drops a few milliseconds changes nothing.
function loopOf(c, n) {
  const y = c.slice(n, 2 * n), x = Math.round(0.05 * RATE), g = Math.round(GUARD * RATE);
  for (let i = 0; i < x; i++) { const k = i / x, u = Math.cos((k * Math.PI) / 2) ** 2; y[n - x + i] = y[n - x + i] * u + c[n - x + i] * (1 - u); }
  const out = new Float32Array(n + 2 * g); out.set(y.subarray(n - g), 0); out.set(y, g); out.set(y.subarray(0, g), g + n);
  return out;
}
// Loudness of an effect as a phone speaker would play it: the loudest 80 ms above about 300 Hz.
function phoneLevel(x) {
  const a = Math.exp((-2 * Math.PI * 300) / RATE); let lp = 0, lp2 = 0; const w = Math.round(0.08 * RATE), e = new Float64Array(x.length + 1);
  for (let i = 0; i < x.length; i++) { lp = x[i] * (1 - a) + lp * a; const h = x[i] - lp; lp2 = h * (1 - a) + lp2 * a; const v = h - lp2; e[i + 1] = e[i] + v * v; }
  let m = 0; for (let i = 0; i <= Math.max(0, x.length - w); i += 64) m = Math.max(m, (e[Math.min(x.length, i + w)] - e[i]) / w); return Math.sqrt(m);
}
const bounce = (proj, end) => page.evaluate(async ([proj, end]) => {
  const { Engine } = await import('/audio.js'); const e = window.eng ||= new Engine();
  const b = await e.bounce(proj, { start: 0, end, tail: end < proj.bars * 16 ? 2 : 0, rate: 44100, floatOutput: true });
  const buf = b.getChannelData ? b : b.buffer || b.audio || b;
  const enc = (x) => { const u = new Uint8Array(x.buffer, x.byteOffset, x.byteLength); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
  if (!buf.getChannelData) throw Error('bounce returned ' + Object.prototype.toString.call(b) + ' ' + Object.keys(b));
  return [enc(buf.getChannelData(0)), enc(buf.getChannelData(1))];
}, [proj, end]);

for (const name of Object.keys(TUNES)) {
  if (!want(name)) continue;
  const t0 = Date.now(), chs = (await bounce(project(name), 3 * 256)).map(f32), len = loopSeconds(name);
  const r = level(chs.map((c) => loopOf(c, Math.round(len * RATE))), -16, name);
  ff('-i', r.file, '-c:a', 'libmp3lame', '-b:a', '96k', '-joint_stereo', '1', path.join(out, name + '.mp3'));
  man.music[name] = { start: GUARD / 2, length: +len.toFixed(6), bpm: TUNES[name].bpm };
  console.log(name, len.toFixed(2) + 's', 'LUFS', r.lufs, 'rounded', (r.rounded * 100).toFixed(2) + '%', (fs.statSync(path.join(out, name + '.mp3')).size / 1024 | 0) + ' KB', Date.now() - t0 + ' ms');
}
if (want('sfx')) {
  const parts = [];
  for (const [name, rec] of Object.entries(RECIPES)) {
    const s = await page.evaluate(async ([rec, RATE]) => {
      const { playVoice } = await import('/voices.js'), { warmBanks, isPro } = await import('/pro-bank.js');
      const cache = window.dry ||= new Map();
      const need = rec.layers.map((l) => ({ kind: l.k, voice: l.v, notes: [{ vel: l.vel, midi: l.m }] })).filter(isPro); if (need.length) await warmBanks(need);
      const end = Math.max(...rec.layers.map((l) => l.at + (l.cut ?? 1.6) + 0.05));
      const c = new OfflineAudioContext(1, Math.ceil(end * RATE), RATE);
      for (const [i, l] of rec.layers.entries()) {
        const key = JSON.stringify([l.k, l.v, l.m, l.d, l.vel, l.tone, l.motion, l.release]);
        if (!cache.has(key)) {
          const d = new OfflineAudioContext(1, Math.ceil((l.d + 2.4) * RATE), RATE), g = d.createGain(); g.connect(d.destination);
          const ok = playVoice(d, g, { id: 'x', kind: l.k, voice: l.v, tone: l.tone, motion: l.motion, release: l.release }, 0.01, l.m, l.d, l.vel, 3, null, null);
          if (ok === false) throw Error('no voice ' + l.v);
          const b = await d.startRendering(), x = b.getChannelData(0); let p = 0; for (const v of x) p = Math.max(p, Math.abs(v)); if (p < 1e-4) throw Error('silent voice ' + l.v + ' ' + l.m);
          let on = 0; while (Math.abs(x[on]) < p * 0.02) on++;                     // trim to the attack, level to full scale
          const y = d.createBuffer(1, x.length - on, RATE); for (let k = on; k < x.length; k++) y.getChannelData(0)[k - on] = x[k] / p; cache.set(key, y);
        }
        const src = c.createBufferSource(); src.buffer = cache.get(key); const dur = l.cut ?? 1.6;
        if (Array.isArray(l.rate)) src.playbackRate.setValueCurveAtTime(Float32Array.from(l.rate), l.at, dur); else src.playbackRate.value = l.rate ?? 1;
        let node = src; const chain = (n) => { node.connect(n); node = n; };
        if (l.drive) { const w = c.createWaveShaper(); w.curve = Float32Array.from({ length: 1025 }, (_, n) => Math.tanh((n / 512 - 1) * l.drive) / Math.tanh(l.drive)); chain(w); }
        if (l.flap) { const w = c.createGain(), n = Math.ceil(dur * 400), cv = new Float32Array(n + 1); let ph = 0; for (let k = 0; k <= n; k++) { const u = k / n, wob = 1 + 0.16 * Math.sin(k * 0.071 + i) + 0.1 * Math.sin(k * 0.193); ph += ((l.flap[0] + (l.flap[1] - l.flap[0]) * u) * wob * dur) / n; const s = 0.5 + 0.5 * Math.sin(ph * 6.2832); cv[k] = 1 - l.flap[2] * (1 - s * s); } w.gain.setValueCurveAtTime(cv, l.at, dur); chain(w); }
        if (l.f) { const w = c.createBiquadFilter(); w.type = l.f[0]; w.Q.value = l.f[3]; w.frequency.setValueAtTime(l.f[1], l.at); w.frequency.exponentialRampToValueAtTime(l.f[2], l.at + dur); chain(w); }
        const g = c.createGain(); g.gain.setValueAtTime(l.fade ? 0 : l.g, l.at); if (l.fade) g.gain.linearRampToValueAtTime(l.g, l.at + dur * l.fade); g.gain.setValueAtTime(l.g, l.at + dur * 0.72); g.gain.linearRampToValueAtTime(0, l.at + dur); chain(g); g.connect(c.destination);
        src.start(l.at); src.stop(l.at + dur + 0.01);
      }
      const b = await c.startRendering(), x = b.getChannelData(0); const u = new Uint8Array(x.buffer); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s);
    }, [rec, RATE]);
    parts.push([name, f32(s), rec.gain]);
  }
  // the animals and the toilets: voices of our own on the same sheet (Pulse has none)
  Object.entries(CALLS).forEach(([name, [gain, syllables]], i) => parts.push([name, call(syllables, RATE, 11 + i * 97), gain]));
  for (const [name, st] of Object.entries(STINGS)) { const [l, r] = (await bounce(st, st.end)).map(f32); parts.push([name, l.map((v, i) => (v + r[i]) / 2), name === 'win' ? 0.95 : 0.85]); }
  // trim silent tails, bring every effect to its own peak level, lay them on one sheet behind a sync click
  let at = SYNC + 0.4; const meta = {}, placed = [];
  for (const [name, x, gain] of parts) {
    const p = peakOf([x]); let e = x.length; while (e > 1 && Math.abs(x[e - 1]) < p * 0.004) e--;
    const k = Math.min(0.2 / phoneLevel(x), 1.6 / p), lim = (v) => { const m = Math.abs(v); return m <= 0.7 ? v : Math.sign(v) * (0.7 + 0.22 * Math.tanh((m - 0.7) / 0.22)); }; const y = x.slice(0, e).map((v) => lim(v * k)), fade = Math.min(400, e >> 2); for (let i = 0; i < fade; i++) y[e - 1 - i] *= i / fade;
    meta[name] = [+at.toFixed(4), +(e / RATE).toFixed(4), gain]; placed.push([at, y]); at = Math.ceil((at + e / RATE + GAP) * 100) / 100;
  }
  const sheet = new Float32Array(Math.ceil((at + 0.2) * RATE)); for (let i = 0; i < 24; i++) sheet[Math.round(SYNC * RATE) + i] = 0.95 * (i % 2 ? -1 : 1) * (1 - i / 24);
  for (const [t, y] of placed) sheet.set(y, Math.round(t * RATE));
  const f = path.join(tmp, 'sfx.wav'); fs.writeFileSync(f, wav([sheet]));
  ff('-i', f, '-c:a', 'libmp3lame', '-b:a', '80k', path.join(out, 'sfx.mp3'));
  man.sync = SYNC; man.sfx = meta;
  console.log('sfx', Object.keys(meta).length, at.toFixed(1) + 's', (fs.statSync(path.join(out, 'sfx.mp3')).size / 1024 | 0) + ' KB');
}
fs.writeFileSync(manFile, JSON.stringify(man, null, 1) + '\n');
await browser.close(); await srv.close();
