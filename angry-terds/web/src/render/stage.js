// The stage the game is played on: the thrower's cliff, the water, ice or lava past its edge, floating rings, and the
// set pieces that move or hang (Ferris wheel, baskets, lifts, bumpers, chains, cables). All cut from the paintings.
import * as THREE from 'three/webgpu';
import { META } from '../assets.js';
import { tex, ownTex } from './textures.js';
import { clamp } from './kit.js';

const QUAD = new THREE.PlaneGeometry(1, 1);
export const LIQUID_TOP = -1.65;           // where the liquid meets the foot of the cliffs
const DEEP = 46, SPAN = 84, WAVE_SEGS = 220;

const LIQUID = [
  { tile: 4.6, flow: 0.016, shimmer: 0.3, wave: 0.055, rate: 1.7, line: 0xffffff, lineOpacity: 0.85, ring: true },
  { tile: 5.2, flow: 0, shimmer: 0, wave: 0, rate: 0, line: 0xffffff, lineOpacity: 0.7, ring: false },
  { tile: 4.2, flow: 0.012, shimmer: 0.34, wave: 0.05, rate: 1.3, line: 0x9dffe8, lineOpacity: 0.75, ring: true },
  { tile: 3.0, flow: 0.007, shimmer: 0.4, wave: 0.04, rate: 0.7, line: 0xffe27a, lineOpacity: 0.9, ring: false },
  { tile: 6.4, flow: 0.034, shimmer: 0.1, wave: 0.12, rate: 2.5, line: 0xe4f1ff, lineOpacity: 0.8, ring: true, tint: 0x9db1c4 },      // storm water: bigger waves, faster; a larger tile and less shimmer keep its foam from reading as a net
];

export function spriteMaterial(name, opts) {
  return new THREE.MeshBasicMaterial({ map: tex(name), transparent: true, depthWrite: false, toneMapped: false, ...opts });
}
export function spriteMesh(name, w, h, opts) {
  const m = new THREE.Mesh(QUAD, spriteMaterial(name, opts));
  m.scale.set(w, h, 1); m.userData.sprite = name;
  return m;
}

/** Cliff and liquid of one world. */
export function createStage(theme, group, { still = false } = {}) {
  const def = LIQUID[theme] || LIQUID[0], owned = [];
  const own = (x) => { owned.push(x); return x; };
  // the cliff: its painted end on the edge, the painting mirrored on to the left
  const cm = META['cliff_' + theme], cw = cm.w / cm.unit, ch = cm.h / cm.unit, copies = 4;
  const cliffTex = own(ownTex('cliff_' + theme, 'x'));
  cliffTex.repeat.set(copies, 1); cliffTex.offset.set(1 - copies, 0);
  const cliff = new THREE.Mesh(QUAD, own(new THREE.MeshBasicMaterial({ map: cliffTex, transparent: true, depthWrite: false, toneMapped: false })));
  cliff.scale.set(cw * copies, ch, 1); cliff.renderOrder = -10; cliff.frustumCulled = false;
  group.add(cliff);

  const lm = META['liquid_' + theme], tileH = (def.tile * lm.h) / lm.w;
  const layers = [];
  // a strip whose top row of points rides the waves
  const surface = own(new THREE.PlaneGeometry(SPAN, DEEP, WAVE_SEGS, 1).translate(0, -DEEP / 2, 0));
  for (let i = 0; i < (def.shimmer > 0 ? 2 : 1); i++) {
    const t = own(ownTex('liquid_' + theme, 'xy')), zoom = i ? 0.71 : 1;
    t.repeat.set((SPAN / def.tile) * zoom, (DEEP / tileH) * zoom);
    const mesh = new THREE.Mesh(surface, own(new THREE.MeshBasicMaterial({ map: t, color: def.tint ?? 0xffffff, transparent: true, opacity: i ? def.shimmer : 1, depthWrite: false, toneMapped: false })));
    mesh.position.set(0, LIQUID_TOP, 0.5 + i * 0.01); mesh.renderOrder = 3; mesh.frustumCulled = false;
    group.add(mesh); layers.push(t);
  }
  // the bright lip along the surface
  const lip = own(new THREE.PlaneGeometry(SPAN, 0.09, WAVE_SEGS, 1));
  const lipMesh = new THREE.Mesh(lip, own(new THREE.MeshBasicMaterial({ color: def.line, transparent: true, opacity: def.lineOpacity, depthWrite: false, toneMapped: false })));
  lipMesh.position.set(0, LIQUID_TOP, 0.53); lipMesh.renderOrder = 3; lipMesh.frustumCulled = false;
  group.add(lipMesh);
  const lipBase = Float32Array.from(lip.attributes.position.array);

  const floats = [];
  if (def.ring) for (const [dx, size] of [[0.62, 0.86], [9.2, 1.0]]) {
    const m = META.poop_ring, mesh = spriteMesh('poop_ring', size, (size * m.h) / m.w);
    own(mesh.material); mesh.renderOrder = 2; mesh.position.z = 0.48; group.add(mesh);
    floats.push({ mesh, dx, y: 0, vy: 0, tilt: 0 });
  }

  const bumps = [];
  const height = (x, t) => {
    let y = def.wave ? def.wave * (Math.sin(x * 1.9 + t * def.rate) + 0.6 * Math.sin(x * 3.3 - t * def.rate * 1.4)) : 0;
    for (const b of bumps) { const d = (x - b.x) / (0.45 + b.age * 1.6); y += b.h * Math.exp(-3.2 * b.age - d * d) * Math.cos(10 * b.age - Math.abs(d) * 2.2); }
    return y;
  };
  let edge = 0;
  return {
    /** The cliff ends at x. */
    setEdge(x) {
      edge = x;
      cliff.position.set(x + (1 - cm.edge) * cw - (cw * copies) / 2, cm.feet * ch - ch / 2, -0.5);
    },
    /** Something fell in at x. */
    splash(x, strength = 1) { if (theme !== 1) { if (bumps.length > 6) bumps.shift(); bumps.push({ x, h: 0.5 * clamp(strength, 0.3, 1.4), age: 0 }); } },
    height,
    update(dt, t) {
      if (still) t = 0;
      if (def.flow) {
        layers[0].offset.x = t * def.flow;
        if (layers[1]) { layers[1].offset.x = -t * def.flow * 1.7; layers[1].offset.y = t * def.flow * 0.6; }
      }
      for (let i = bumps.length - 1; i >= 0; i--) { bumps[i].age += dt; if (bumps[i].age > 1.6) bumps.splice(i, 1); }
      if (def.wave && !still) {
        const p = surface.attributes.position.array, q = lip.attributes.position.array;
        for (let i = 0; i <= WAVE_SEGS; i++) {
          const y = height(p[i * 3], t);
          p[i * 3 + 1] = y; q[i * 3 + 1] = lipBase[i * 3 + 1] + y;
          const j = (WAVE_SEGS + 1 + i) * 3 + 1; q[j] = lipBase[j] + y;
        }
        surface.attributes.position.needsUpdate = true; lip.attributes.position.needsUpdate = true;
      }
      for (const f of floats) {
        const x = edge + f.dx, y = height(x, t), slope = height(x + 0.3, t) - height(x - 0.3, t);
        f.mesh.position.x = x + (still ? 0 : Math.sin(t * 0.5 + f.dx) * 0.12); f.mesh.position.y = LIQUID_TOP + 0.24 + y * 1.4;
        f.mesh.rotation.z = slope * 0.9 + (still ? 0 : Math.sin(t * 1.1 + f.dx) * 0.06);
      }
    },
    info() { return { bumps: bumps.length, floats: floats.length }; },
    dispose() { for (const x of owned) x.dispose(); }
  };
}

/** An island: the painted cliff end and its mirror image, scaled so the walkable top is w wide. */
export function createIsle(w, h, theme, floating = false) {
  const m = META['isle_' + theme], group = new THREE.Group();
  const W = w / (1 - 2 * m.edge), H = floating ? Math.max(h * 1.25, (W * m.h) / m.w * 0.8) : Math.max(m.h / m.unit, h);
  const mesh = spriteMesh('isle_' + theme, W, H);
  mesh.position.set(0, h / 2 + m.feet * H - H / 2, floating ? -0.2 : -0.4); mesh.renderOrder = floating ? 0 : -9;
  group.add(mesh);
  return { group, flat: true, dispose() { mesh.material.dispose(); } };
}

/** A floating ring that throws things back; it swells when hit. */
export function createBumper(d) {
  const m = META.poop_ring, group = new THREE.Group(), w = d * 1.12;
  const mesh = spriteMesh('poop_ring', w, (w * m.h) / m.w);
  mesh.position.z = 0.04; group.add(mesh);
  // it hangs from somewhere up in the sky
  const chain = createChain(24, 0.15); chain.mesh.position.set(0, 24 + mesh.scale.y * 0.3, -0.02); group.add(chain.mesh);
  let hitT = 0; const w0 = mesh.scale.x, h0 = mesh.scale.y;
  return {
    group, flat: true,
    hit() { hitT = 0.36; },
    update(dt, t) {
      hitT = Math.max(0, hitT - dt);
      const k = hitT > 0 ? Math.sin((1 - hitT / 0.36) * Math.PI * 3) * (hitT / 0.36) * 0.28 : 0, b = Math.sin(t * 2.2) * 0.02;
      mesh.scale.set(w0 * (1 + k + b), h0 * (1 + k * 0.7 - b), 1);
      mesh.rotation.z = Math.sin(t * 1.3) * 0.06;
    },
    dispose() { mesh.material.dispose(); chain.dispose(); }
  };
}

/** A gold chain of a given length hanging down from the origin. */
export function createChain(length, width = 0.2) {
  const m = META.chain, tile = (width * m.h) / m.w;
  const t = ownTex('chain', 'xy'); t.repeat.set(1, length / tile);
  const material = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false });
  const geo = new THREE.PlaneGeometry(1, 1).translate(0, -0.5, 0);
  const mesh = new THREE.Mesh(geo, material);
  mesh.scale.set(width, length, 1); mesh.frustumCulled = false;
  return {
    mesh,
    /** Stretches from (x0, y0) to (x1, y1). */
    span(x0, y0, x1, y1) {
      const dx = x1 - x0, dy = y1 - y0, len = Math.max(0.01, Math.hypot(dx, dy));
      mesh.position.set(x0, y0, mesh.position.z); mesh.rotation.z = Math.atan2(dx, -dy); mesh.scale.y = len; t.repeat.y = len / tile;
    },
    dispose() { t.dispose(); material.dispose(); geo.dispose(); }
  };
}

/** The plank of a lift, with the chains it hangs from. */
export function createPlatform(w, h, plank) {
  const group = new THREE.Group(), long = 26;
  group.add(plank.group);
  const chains = [-1, 1].map((s) => { const c = createChain(long, 0.17); c.mesh.position.set(s * (w / 2 - 0.16), long + h * 0.4, -0.08); group.add(c.mesh); return c; });
  return { group, flat: true, dispose() { plank.dispose(); for (const c of chains) c.dispose(); } };
}

/** The front of a wheel basket: drawn before its passenger. */
export function createBasket(w, h) {
  const group = new THREE.Group(), m = META.bucket, k = (w * 1.1) / (m.w - 6);
  const mesh = spriteMesh('bucket', m.w * k, m.h * k);
  mesh.position.set(0, -h / 2 + (m.h / 2 - 4) * k - 0.02, 0.2);
  group.add(mesh);
  return { group, flat: true, dispose() { mesh.material.dispose(); } };
}

/** The Ferris wheel behind its baskets: rim and spokes turn, the hub stays upright, two legs stand on the ground. */
export function createWheel({ cx, cy, r }) {
  const group = new THREE.Group(), m = META.wheel, size = r / m.rim, k = cy / 315;
  const rim = spriteMesh('wheel', size, size); rim.position.set(cx, cy, -0.3);
  const hub = spriteMesh('wheel_hub', 126 * k * 1.05, 126 * k * 1.05); hub.position.set(cx, cy, -0.18);
  const lm = META.wheel_leg;
  const legs = [1, -1].map((s) => {
    const leg = spriteMesh('wheel_leg', lm.w * k * s, lm.h * k);
    leg.position.set(cx - s * 102 * k, (lm.h * k) / 2 - 0.03, -0.22);
    return leg;
  });
  group.add(rim, hub, ...legs);
  return { group, turn(a) { rim.rotation.z = a; }, angle() { return rim.rotation.z; }, dispose() { for (const x of [rim, hub, ...legs]) x.material.dispose(); } };
}

/** A steel cable between two points, sagging a little when something hangs on it. */
export function createCable(x0, y0, x1, y1) {
  const n = 40, geo = new THREE.PlaneGeometry(1, 1, n, 2), group = new THREE.Group();
  const colors = new Float32Array(geo.attributes.position.count * 3), rows = [[0.62, 0.6, 0.68], [0.36, 0.34, 0.42], [0.16, 0.14, 0.2]];
  for (let r = 0; r < 3; r++) for (let i = 0; i <= n; i++) colors.set(rows[r], (r * (n + 1) + i) * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false });
  const mesh = new THREE.Mesh(geo, material); mesh.frustumCulled = false; mesh.position.z = -0.12;
  group.add(mesh);
  let kick = 0, age = 9;
  const draw = (t) => {
    const p = geo.attributes.position.array, shake = kick * Math.exp(-2.2 * age) * Math.cos(16 * age);
    for (let i = 0; i <= n; i++) {
      const u = i / n, x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * u + Math.sin(u * Math.PI) * (shake + Math.sin(t * 1.2) * 0.015);
      for (let r = 0; r < 3; r++) { const j = (r * (n + 1) + i) * 3; p[j] = x; p[j + 1] = y + (1 - r) * 0.045; }
    }
    geo.attributes.position.needsUpdate = true;
  };
  draw(0);
  return { group, twang(a = 0.4) { kick = a; age = 0; }, update(dt, t) { age += dt; draw(t); }, dispose() { geo.dispose(); material.dispose(); } };
}

/** Dressing that nothing collides with: a banner that hangs and sways, a torch bowl with a live flame, the castle gate.
 *  (x, y) is the middle of its foot, h its height in world units. */
export function createDecor({ name, x, y, h }) {
  const group = new THREE.Group(), m = META[name], w = (h * m.w) / m.h, mats = [];
  const add = (sprite, sw, sh, sy, z, opts) => { const k = spriteMesh(sprite, sw, sh, opts); k.position.set(0, sy, z); mats.push(k.material); group.add(k); return k; };
  group.position.set(x, y, 0);
  let flames = null, cloth = null, geo = null;
  if (name === 'banner') {
    // cut in strips so the free end can wave
    geo = new THREE.PlaneGeometry(1, 1, 1, 10);
    cloth = add(name, w, h, h / 2, -0.32); cloth.geometry = geo;
  } else if (name === 'bowl') {
    const fm = META.flame, fw = w * 0.86, fh = (fw * fm.h) / fm.w;
    flames = [0, 1].map((i) => add('flame', fw, fh, h * 0.62 + fh * 0.42, -0.31 + i * 0.01, i ? { blending: THREE.AdditiveBlending, opacity: 0.55 } : {}));
    add(name, w, h, h / 2, -0.28);
    flames.forEach((f) => { f.userData.h = fh; });
  } else add(name, w, h, h / 2, -0.34);
  const base = geo ? Float32Array.from(geo.attributes.position.array) : null, ph = x * 1.7;
  return {
    group,
    update(dt, t) {
      if (cloth) {
        const p = geo.attributes.position.array;
        for (let i = 0; i < p.length; i += 3) { const v = 0.5 - base[i + 1]; p[i] = base[i] + v * (0.1 * Math.sin(t * 1.5 + ph) + 0.06 * Math.sin(v * 6 - t * 3.4 + ph)); }
        geo.attributes.position.needsUpdate = true;
      }
      if (flames) flames.forEach((f, i) => {
        const k = 1 + 0.16 * Math.sin(t * (9 + i * 3) + ph) + 0.1 * Math.sin(t * 17.3 + i * 2 + ph);
        f.scale.y = f.userData.h * k; f.position.y = h * 0.62 + f.userData.h * (k - 0.58) * 0.5 + 0.0; f.rotation.z = 0.07 * Math.sin(t * 5.1 + i * 2 + ph);
      });
    },
    dispose() { for (const q of mats) q.dispose(); if (geo) geo.dispose(); }
  };
}
