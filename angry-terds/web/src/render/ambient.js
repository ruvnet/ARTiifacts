// Life in the sprite worlds. Painted over the background: water, slime and lava that really fall, glows that
// breathe, clouds that drift. In front of the stage: a little weather (pollen, snow, spores, embers).
// Everything is anchored to the painting's own pixels or to the world, so nothing swims when the camera moves.
import * as THREE from 'three/webgpu';
import { META } from '../assets.js';
import { tex, softDot } from './textures.js';
import { plateRect, wrapAround } from './layout2d.js';

const QUAD = new THREE.PlaneGeometry(1, 1);
const TAN15 = Math.tan(Math.PI / 12);
const TAU = Math.PI * 2;

// Rectangles and points are pixels of each world's background painting (see tools/sprites/plates.json).
const FLOWS = [
  [{ rect: [264, 384, 342, 780], color: 0xffffff, add: false, opacity: 0.6, speed: 0.95 }],
  [],
  [{ rect: [178, 414, 250, 802], color: 0xa8ffe6, add: true, opacity: 0.42, speed: 0.8 }],
  [
    { rect: [108, 184, 184, 302], color: 0xffe27a, add: true, opacity: 0.5, speed: 0.55 },
    { rect: [154, 348, 218, 496], color: 0xffe27a, add: true, opacity: 0.5, speed: 0.6 },
    { rect: [50, 436, 140, 798], color: 0xffe27a, add: true, opacity: 0.5, speed: 0.62 },
    { rect: [364, 620, 424, 804], color: 0xffe27a, add: true, opacity: 0.5, speed: 0.58 },
    { rect: [404, 818, 486, 904], color: 0xffe27a, add: true, opacity: 0.45, speed: 0.5 }
  ],
  // the storm: the falls of the park run fuller
  [
    { rect: [912, 226, 978, 374], color: 0xffffff, add: false, opacity: 0.55, speed: 1.25 },
    { rect: [898, 402, 984, 606], color: 0xffffff, add: false, opacity: 0.55, speed: 1.3 },
    { rect: [276, 446, 308, 480], color: 0xffffff, add: false, opacity: 0.5, speed: 1.1 }
  ]
];
const GLOWS = [
  [],
  [{ at: [592, 392], r: 130, color: 0xfff0b0, opacity: 0.3, pulse: 0.3, rate: 0.7 }],
  [{ at: [405, 506], r: 62, color: 0xff5ad0, opacity: 0.4, pulse: 0.55, rate: 2.9 }, { at: [585, 772], r: 90, color: 0x5affe0, opacity: 0.3, pulse: 0.4, rate: 1.3 }],
  [
    { at: [535, 506], r: 140, color: 0xffd070, opacity: 0.26, pulse: 0.3, rate: 0.6 },
    { at: [322, 398], r: 84, color: 0xff7a2a, opacity: 0.42, pulse: 0.5, rate: 2.3 },
    { at: [572, 800], r: 58, color: 0xffb040, opacity: 0.4, pulse: 0.5, rate: 7.3 },
    { at: [1108, 770], r: 58, color: 0xffb040, opacity: 0.4, pulse: 0.5, rate: 6.1 }
  ],
  []
];
const CLOUDS = [
  [{ row: 118, from: 380, to: 1330, speed: 7, w: 220, start: 0.25, opacity: 0.92 }, { row: 262, from: 430, to: 1330, speed: 4.4, w: 150, start: 0.7, opacity: 0.8 }],
  [], [], [],
  // dark clouds driven across the storm sky, faster than fair-weather ones
  [{ art: 'cloud_dark', row: 96, from: -260, to: 1400, speed: 26, w: 420, start: 0.15, opacity: 0.9 }, { art: 'cloud_dark', row: 210, from: -220, to: 1400, speed: 17, w: 300, start: 0.6, opacity: 0.75 },
    { art: 'cloud_dark', row: 40, from: -300, to: 1400, speed: 34, w: 520, start: 0.8, opacity: 0.8 }]
];
// n particles spread over a window larger than any view; vy in world units per second (negative falls).
// `stretch` makes them streaks (rain), `vx` drives them sideways, and they lean the way they fall.
const WEATHER = [
  { n: 42, color: 0xfff6c8, add: true, size: [0.07, 0.17], vy: [0.1, 0.38], sway: 0.35, swayRate: 0.7, twinkle: 0.6, opacity: 0.7 },
  { n: 120, color: 0xffffff, add: false, size: [0.07, 0.19], vy: [-1.7, -0.7], sway: 0.45, swayRate: 0.9, twinkle: 0, opacity: 0.92 },
  { n: 46, color: 0x7dffe0, add: true, size: [0.06, 0.15], vy: [0.14, 0.5], sway: 0.25, swayRate: 0.6, twinkle: 0.7, opacity: 0.75 },
  { n: 64, color: 0xffa83a, add: true, size: [0.05, 0.13], vy: [0.6, 1.7], sway: 0.55, swayRate: 1.3, twinkle: 0.5, opacity: 0.95 },
  { n: 150, color: 0xd6e8ff, add: false, size: [0.035, 0.06], vy: [-17, -12], vx: -4.2, stretch: 13, sway: 0, swayRate: 0, twinkle: 0, opacity: 0.5 }
];
const SPAN_W = 32, SPAN_H = 40, WEATHER_Z = 0.8;

const FW = 24, FH = 96;
const WAVE = new Float32Array(256);
for (let i = 0; i < 256; i++) WAVE[i] = Math.pow(0.5 + 0.5 * Math.sin((i / 256) * TAU), 2.4);

function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

function overlayMaterial(map, color, opacity, additive) {
  return new THREE.MeshBasicMaterial({ map, color, opacity, transparent: true, depthWrite: false, depthTest: false, toneMapped: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
}

// Streaks that slide down a painted fall. The texture is tiny and redrawn as it moves, so its soft edges stay put.
export function makeFlow(def, seed, group) {
  const rnd = seeded(seed);
  const data = new Uint8Array(FW * FH * 4).fill(255);
  const map = new THREE.DataTexture(data, FW, FH);
  map.colorSpace = THREE.SRGBColorSpace; map.magFilter = THREE.LinearFilter; map.minFilter = THREE.LinearFilter; map.needsUpdate = true;
  const cols = [];
  for (let c = 0; c < FW; c++) cols.push({ phase: rnd(), freq: 1.2 + rnd() * 1.6, speed: (0.8 + rnd() * 0.5) * def.speed, edge: Math.pow(Math.sin((Math.PI * (c + 0.5)) / FW), 0.8), gain: 0.5 + rnd() * 0.5 });
  const fade = new Float32Array(FH);
  for (let r = 0; r < FH; r++) { const v = r / (FH - 1); fade[r] = Math.min(1, (1 - v) / 0.1, v / 0.14); }
  const material = overlayMaterial(map, def.color, def.opacity, def.add);
  const meshes = [-1, 0, 1].map((copy) => {
    const mesh = new THREE.Mesh(QUAD, material);
    mesh.frustumCulled = false; mesh.renderOrder = -19.4; mesh.userData.copy = copy;
    group.add(mesh);
    return mesh;
  });
  return {
    def, meshes,
    draw(time) {
      for (let c = 0; c < FW; c++) {
        const k = cols[c], base = k.phase + time * k.speed, amp = 255 * k.edge * k.gain;
        for (let r = 0; r < FH; r++) {
          const v = r / (FH - 1);
          const a = WAVE[((v * k.freq + base) * 256) & 255] * 0.75 + WAVE[((v * k.freq * 2.7 + base * 1.6) * 256) & 255] * 0.5;
          data[(r * FW + c) * 4 + 3] = Math.min(255, a * amp * fade[r]);
        }
      }
      map.needsUpdate = true;
    },
    dispose() { map.dispose(); material.dispose(); }
  };
}

/** still: for people who asked for reduced motion. The falls keep their streaks but do not move, glows hold
 *  steady, clouds stay put and there is no weather. */
export function createAmbient(theme, group, { still = false } = {}) {
  const pm = META['plate_' + theme];
  const flows = (FLOWS[theme] || []).map((def, i) => { const f = makeFlow(def, 97 + theme * 31 + i * 7, group); f.draw(0); return f; });   // drawn before the first frame: never a blank rectangle
  const glows = (GLOWS[theme] || []).map((def, i) => {
    const mesh = new THREE.Mesh(QUAD, overlayMaterial(softDot(), def.color, def.opacity, true));
    mesh.frustumCulled = false; mesh.renderOrder = -19.2;
    group.add(mesh);
    return { def, mesh, phase: i * 2.1 };
  });
  const clouds = (CLOUDS[theme] || []).map((def) => {
    const mesh = new THREE.Mesh(QUAD, overlayMaterial(tex(def.art || 'cloud_a'), 0xffffff, def.opacity, false));
    mesh.frustumCulled = false; mesh.renderOrder = -19.6;
    group.add(mesh);
    return { def, mesh, cm: META[def.art || 'cloud_a'], x: def.from + (def.to - def.from) * def.start };
  });
  // lightning: the whole painting lights up twice, briefly. Only where there is a storm, and never for people who
  // asked for reduced motion. flash() starts one; the game decides when, and plays the thunder.
  const bolt = theme === 4 && !still ? new THREE.Mesh(QUAD, overlayMaterial(softDot(), 0xeaf2ff, 0, true)) : null;
  if (bolt) { bolt.frustumCulled = false; bolt.renderOrder = -19.1; bolt.visible = false; group.add(bolt); }
  let boltT = -1, flashes = 0;

  // weather: one instanced quad per particle, wrapped around the view
  const w = WEATHER[theme] || WEATHER[0], rnd = seeded(211 + theme * 17);
  const weatherMat = overlayMaterial(softDot(), w.color, w.opacity, w.add);
  const weather = new THREE.InstancedMesh(QUAD, weatherMat, w.n);
  weather.frustumCulled = false; weather.renderOrder = 7; weather.visible = !still;
  group.add(weather);
  const parts = [];
  for (let i = 0; i < w.n; i++) parts.push({ x: rnd() * 1000, y: rnd() * 1000, vy: w.vy[0] + rnd() * (w.vy[1] - w.vy[0]), size: w.size[0] + rnd() * rnd() * (w.size[1] - w.size[0]), phase: rnd() * TAU, rate: w.swayRate * (0.6 + rnd() * 0.8) });
  const _m = new THREE.Matrix4(), _dir = new THREE.Vector3(), _at = new THREE.Vector3(), _size = new THREE.Vector3();
  // rain leans into the wind: along its own velocity
  const lean = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), w.stretch ? Math.atan2(w.vx || 0, -(w.vy[0] + w.vy[1]) / 2) : 0);
  let frame = 0, every = 2, live = still ? 0 : w.n;

  const place = (mesh, r, plate) => {
    mesh.position.set(plate.position.x + (r.cx - 0.5) * plate.scale.x, plate.position.y + (r.cy - 0.5) * plate.scale.y, plate.position.z);
    mesh.scale.set(r.w * plate.scale.x, r.h * plate.scale.y, 1);
  };

  return {
    /** plate: the background quad (already placed for this frame); map: its plateMapping. */
    update(dt, t, camera, plate, map) {
      frame++;
      if (still) dt = 0;
      for (const f of flows) {
        if (!still && frame % every === 0) f.draw(t);
        for (const mesh of f.meshes) {
          const r = plateRect(map, pm.w, pm.h, f.def.rect, mesh.userData.copy);
          mesh.visible = r.cx + r.w / 2 > 0 && r.cx - r.w / 2 < 1;
          if (mesh.visible) place(mesh, r, plate);
        }
      }
      for (const g of glows) {
        const d = g.def;
        place(g.mesh, plateRect(map, pm.w, pm.h, [d.at[0] - d.r, d.at[1] - d.r, d.at[0] + d.r, d.at[1] + d.r], 0), plate);
        // two beats that never quite line up, so the flicker does not look like a loop
        g.mesh.material.opacity = still ? d.opacity * (1 - d.pulse * 0.5)
          : d.opacity * (1 - d.pulse * (0.5 + 0.3 * Math.sin(t * d.rate + g.phase) + 0.2 * Math.sin(t * d.rate * 2.63 + g.phase * 1.7)));
      }
      for (const c of clouds) {
        const d = c.def, h = (d.w * c.cm.h) / c.cm.w;
        c.x += d.speed * dt;
        if (c.x > d.to) c.x = d.from;
        place(c.mesh, plateRect(map, pm.w, pm.h, [c.x - d.w / 2, d.row - h / 2, c.x + d.w / 2, d.row + h / 2], 0), plate);
        c.mesh.material.opacity = d.opacity * Math.min(1, (c.x - d.from) / 140, (d.to - c.x) / 140);
      }
      if (bolt && boltT >= 0) {
        boltT += dt;
        // on, off, on again and away: two flashes in a third of a second
        const k = boltT, glow = k < 0.07 ? 0.34 : k < 0.13 ? 0.04 : k < 0.36 ? 0.26 * (1 - (k - 0.13) / 0.23) : 0;
        bolt.visible = glow > 0; bolt.material.opacity = glow;
        if (bolt.visible) { bolt.position.copy(plate.position); bolt.scale.set(plate.scale.x * 1.6, plate.scale.y * 1.5, 1); } else if (k >= 0.36) boltT = -1;
      }
      if (still) return;
      // the middle of the view at the weather's depth
      const dist = camera.position.z - WEATHER_Z;
      camera.getWorldDirection(_dir);
      const reach = -dist / _dir.z, cx = camera.position.x + _dir.x * reach, cy = camera.position.y + _dir.y * reach;
      const hh = TAN15 * dist * 1.15, hw = hh * camera.aspect;
      for (let i = 0; i < live; i++) {
        const p = parts[i];
        const x = wrapAround(p.x + (w.vx || 0) * t + Math.sin(t * p.rate + p.phase) * w.sway, cx, SPAN_W);
        const y = wrapAround(p.y + p.vy * t, cy, SPAN_H);
        if (Math.abs(x - cx) > hw || Math.abs(y - cy) > hh) { _m.makeScale(0, 0, 0); weather.setMatrixAt(i, _m); continue; }
        const s = p.size * (1 - w.twinkle * (0.5 + 0.5 * Math.sin(t * (2 + p.rate * 2) + p.phase * 3)));
        if (w.stretch) _m.compose(_at.set(x, y, WEATHER_Z), lean, _size.set(s, s * w.stretch, 1)); else { _m.makeScale(s, s, 1); _m.setPosition(x, y, WEATHER_Z); }
        weather.setMatrixAt(i, _m);
      }
      weather.instanceMatrix.needsUpdate = true;
    },
    info() { return { flows: flows.length, glows: glows.length, clouds: clouds.length, weather: live, flashes }; },
    /** Lightning. Does nothing outside the storm or where motion is reduced. */
    flash() { if (bolt && boltT < 0) { boltT = 0; flashes += 1; } },
    setQuality(tier) {
      every = tier === 0 ? 4 : 2;
      live = still ? 0 : tier === 0 ? Math.ceil(w.n / 2) : w.n;
      weather.count = Math.max(1, live);
    },
    dispose() {
      for (const f of flows) f.dispose();
      for (const g of glows) g.mesh.material.dispose();
      for (const c of clouds) c.mesh.material.dispose();
      weatherMat.dispose(); weather.dispose(); if (bolt) bolt.material.dispose();
    }
  };
}
