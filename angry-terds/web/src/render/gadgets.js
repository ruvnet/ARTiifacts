// The pieces of the later levels: plungers, geysers, wind, drains, spinning blades, boats, things to catch, and the
// searchlight of a stage played in the dark. Cut from the paintings like everything else.
import * as THREE from 'three/webgpu';
import { META } from '../assets.js';
import { DT, TERD_INFO } from '../sim/constants.js';
import { ownTex, softDot } from './textures.js';
import { spriteMesh, LIQUID_TOP } from './stage.js';
import { clamp, damp } from './kit.js';

const QUAD = new THREE.PlaneGeometry(1, 1);
const TERD_ART = ['poop', 'spit', 'runs', 'puke', 'dung', 'pie'];
const glow = (color, opacity, additive = false) => new THREE.MeshBasicMaterial({ map: softDot(), color, transparent: true, opacity, depthWrite: false, toneMapped: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });

/** The King's plunger: squashes flat when something lands on it, and springs back. */
export function createPad(w, h) {
  const group = new THREE.Group(), m = META.pad, W = w * 1.12, H = h * 1.5;
  const mesh = spriteMesh('pad', W, H), rest = h / 2 - H / 2 + 0.05;
  mesh.position.set(0, rest, 0.05); group.add(mesh);
  let hitT = 0;
  return {
    group, flat: true, ratio: m.w / m.h,
    hit() { hitT = 0.42; },
    update(dt, t) {
      hitT = Math.max(0, hitT - dt);
      const k = hitT > 0 ? Math.sin((1 - hitT / 0.42) * Math.PI * 3.5) * (hitT / 0.42) : 0;
      mesh.scale.set(W * (1 + 0.2 * k), H * (1 - 0.42 * k), 1);
      mesh.position.y = rest - H * 0.21 * k;
      mesh.rotation.z = Math.sin(t * 2.4) * 0.012;
    },
    dispose() { mesh.material.dispose(); }
  };
}

/** A plank on an iron hub. It is turned by the core. */
export function createBlade(w, h, plank) {
  const group = new THREE.Group(), hub = spriteMesh('wheel_hub', 0.68, 0.68);
  hub.position.z = 0.06; plank.group.scale.y = 1.18; group.add(plank.group, hub);
  return { group, flat: true, dispose() { plank.dispose(); hub.material.dispose(); } };
}

/** A rubber ring on the water: its far rim behind the passenger, its near rim in front. */
export function createBoat(w, h) {
  const group = new THREE.Group(), m = META.buoy, W = w * 1.28, H = (W * m.h) / m.w * 1.15;
  const near = spriteMesh('buoy', W, H), far = spriteMesh('buoy', W * 0.94, H * 0.8, { color: 0xb8a8b4 });
  far.rotation.z = Math.PI;
  group.add(far, near);
  const ph = w * 3 + Math.random() * 6;
  return {
    group, flat: true,
    update(dt, t) {
      const bob = Math.sin(t * 1.7 + ph) * 0.02;
      near.position.set(0, h / 2 - 0.12 + bob, 0.2); far.position.set(0, h / 2 + 0.06 + bob, -0.05);
      near.rotation.z = Math.sin(t * 1.2 + ph) * 0.025;
    },
    dispose() { near.material.dispose(); far.material.dispose(); }
  };
}

const JET = [
  { art: 'jet_0', tint: 0xffffff, foam: 0xf2feff, glow: 0x9ff4ff },
  { art: 'jet_0', tint: 0xe6f0ff, foam: 0xffffff, glow: 0xd8ecff },
  { art: 'jet_2', tint: 0xffffff, foam: 0xb8ffe8, glow: 0x4effd8 },
  { art: 'jet_3', tint: 0xffffff, foam: 0xffd070, glow: 0xff8a2a },
  { art: 'jet_4', tint: 0xffffff, foam: 0xeaf5ff, glow: 0xa9d4ff },
];

/** A column of water or lava. `now` is the time of the simulation, so a pulsing one is up exactly when it pushes. */
export function createGeyser({ x, y, w, h, period, duty }, theme) {
  const def = JET[theme] || JET[0], group = new THREE.Group(), m = META[def.art], top = y + h / 2, full = top - LIQUID_TOP;
  const own = [], W = w * 1.3;
  const layers = [0, 1].map((i) => {
    const t = ownTex(def.art, 'xy'); own.push(t);
    const mat = new THREE.MeshBasicMaterial({ map: t, color: def.tint, transparent: true, opacity: i ? 0.5 : 0.9, depthWrite: false, toneMapped: false }); own.push(mat);
    const mesh = new THREE.Mesh(QUAD, mat); mesh.position.z = -0.14 + i * 0.02; mesh.renderOrder = 1; mesh.frustumCulled = false; group.add(mesh);
    return { t, mesh, w: i ? W * 0.62 : W, tile: ((i ? W * 0.62 : W) * m.h) / m.w, speed: i ? 5.4 : 3.6 };
  });
  const halo = new THREE.Mesh(QUAD, glow(def.glow, 0.34, true)); own.push(halo.material); halo.position.z = -0.16; halo.renderOrder = 1; group.add(halo);
  // foam where it breaks at the top and where it leaves the surface
  const foam = Array.from({ length: 11 }, (_, i) => {
    const k = spriteMesh('puff', 0.4, 0.36, { color: def.foam, opacity: 0.95 }); k.renderOrder = 1; group.add(k); own.push(k.material);
    return { k, low: i > 7, ph: i * 1.7, dx: i > 7 ? (i - 9) * 0.42 : ((i % 4) - 1.5) * 0.3, size: 0.32 + (i % 3) * 0.1 };
  });
  group.position.x = x;
  let up = period ? 0 : 1, warn = 0;
  return {
    group,
    get up() { return up; },
    update(dt, t, now) {
      const phase = period ? (now / period) % 1 : 0, on = !period || phase < duty;
      up = damp(up, on ? 1 : 0, on ? 11 : 6, dt);
      warn = period && !on ? clamp((phase - 1 + 0.45 / period) * period / 0.45) : 0;               // it bubbles before it blows
      const H = Math.max(0.02, full * up * (1 + 0.02 * Math.sin(t * 9) + 0.012 * Math.sin(t * 23))), shown = up > 0.03;
      for (const l of layers) {
        l.mesh.visible = shown; l.mesh.scale.set(l.w * (0.8 + 0.2 * up), H, 1); l.mesh.position.y = LIQUID_TOP + H / 2;
        l.t.repeat.y = H / l.tile; l.t.offset.y = -((t * l.speed) / l.tile) % 2;
      }
      halo.visible = shown; halo.scale.set(W * 2.1, H * 1.25, 1); halo.position.y = LIQUID_TOP + H / 2;
      for (const f of foam) {
        const life = (t * 1.6 + f.ph) % 1, strength = f.low ? Math.max(up, warn) : up;
        f.k.visible = strength > 0.05;
        const s = f.size * strength * (0.7 + 0.6 * Math.sin(life * Math.PI));
        if (f.low) f.k.position.set(f.dx * (0.8 + 0.3 * life), LIQUID_TOP + 0.08 + 0.25 * strength * Math.sin(life * Math.PI), 0.55);
        else { const side = Math.sign(f.dx); f.k.position.set(f.dx * W * 0.8 + side * life * 0.5, LIQUID_TOP + H + 0.12 + 0.3 * Math.sin(life * Math.PI) - 0.5 * life * life, 0.12); }
        f.k.scale.set(s * 1.15, s, 1); f.k.rotation.z = t * 2 + f.ph;
      }
    },
    dispose() { for (const q of own) q.dispose(); }
  };
}

/** Wind inside a box: long curling streaks with a soft dark edge, so they read on snow and sky alike, and small
 *  clouds torn along between them. ax gives direction and strength. */
export function createWind({ x, y, w, h, ax, period = 0, duty = 1 }, theme, amount = 1) {
  const group = new THREE.Group(), dir = Math.sign(ax) || 1, pace = 4 + Math.abs(ax) * 0.26, own = [];
  const lines = Math.round(clamp((w * h) / 2.1, 9, 20) * amount), clouds = Math.round(clamp((w * h) / 5, 3, 7) * amount), SEG = 14;
  const streak = (i) => {
    // a ribbon that tapers at both ends and curls up at its head
    const parts = [[0x5b7fb0, 0.42, 1.9], [0xffffff, 0.95, 1]].map(([color, opacity, fat], k) => {
      const geo = new THREE.PlaneGeometry(1, 1, SEG, 1), mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }), mesh = new THREE.Mesh(geo, mat);      // blowing left turns the ribbon inside out
      mesh.renderOrder = 2; mesh.frustumCulled = false; mesh.position.z = 0.3 + k * 0.01; group.add(mesh); own.push(geo, mat);
      return { p: geo.attributes.position, mat, opacity, fat };
    });
    return { parts, u: (i * 0.618) % 1, v: (i * 0.414 + 0.13) % 1, k: 0.8 + ((i * 0.37) % 0.5), ph: i * 1.3, len: 1.3 + (i % 4) * 0.4, thick: 0.05 + (i % 3) * 0.016 };
  };
  const ribbons = Array.from({ length: lines }, (_, i) => streak(i));
  const puffs = Array.from({ length: clouds }, (_, i) => { const m = spriteMesh('puff', 0.4, 0.34, { color: theme === 3 ? 0xffd9b0 : 0xffffff }); m.renderOrder = 2; group.add(m); own.push(m.material); return { m, u: (i * 0.37 + 0.1) % 1, v: (i * 0.29 + 0.2) % 1, k: 0.7 + (i % 3) * 0.18, ph: i * 2.1, s: 0.24 + (i % 3) * 0.09 }; });
  // a gust comes and goes with the core's own clock (Jet::is_on): `up` is how much of it is there to see
  let up = period ? 0 : 1;
  const run = (b, t) => { const u = (((b.u + (t * pace * b.k) / w) % 1) + 1) % 1; return [u, Math.min(1, u * 6, (1 - u) * 6) * up]; };
  return {
    group,
    get up() { return period ? up : null; },
    update(dt, t, now = 0) {
      if (period) { const on = (now / period) % 1 < duty; up = clamp(up + (on ? dt * 5 : -dt * 3.2)); group.visible = up > 0.01; if (!group.visible) return; }
      for (const b of ribbons) {
        const [u, fade] = run(b, t), cx = x + dir * (u - 0.5) * w, cy = y + (b.v - 0.5) * h * 0.92;
        for (const { p, mat, opacity, fat } of b.parts) {
          mat.opacity = opacity * fade;
          for (let i = 0; i <= SEG; i++) {
            const s = i / SEG, px = cx + dir * (s - 0.5) * b.len, py = cy + Math.sin(px * 1.5 + b.ph) * 0.13 + (s > 0.8 ? (s - 0.8) * (s - 0.8) * 6 : 0), half = b.thick * fat * Math.sin(Math.min(1, s * 1.15) * Math.PI * 0.9 + 0.1);
            p.array[i * 3] = p.array[(SEG + 1 + i) * 3] = px; p.array[i * 3 + 1] = py + half; p.array[(SEG + 1 + i) * 3 + 1] = py - half;
          }
          p.needsUpdate = true;
        }
      }
      for (const b of puffs) { const [u, fade] = run(b, t), s = b.s * (0.7 + 0.6 * fade); b.m.position.set(x + dir * (u - 0.5) * w, y + (b.v - 0.5) * h * 0.8 + Math.sin(u * 8 + b.ph) * 0.2, 0.28); b.m.scale.set(s * 1.3, s, 1); b.m.rotation.z = -dir * t * 3 + b.ph; b.m.material.opacity = 0.9 * fade; }
    },
    dispose() { for (const q of own) q.dispose(); }
  };
}

const PAIR = [{ rim: 0xd9a6ff, water: 0xb35cff, glow: 0xa64dff }, { rim: 0xffd873, water: 0xffb52e, glow: 0xffb020 }];

/** Two drains of one pair; `pair` picks the colour that says which belongs to which. */
export function createDrain({ ax, ay, bx, by, r }, pair = 0) {
  const def = PAIR[pair % PAIR.length], group = new THREE.Group(), size = (r * 1.24 * 126) / 60, mats = [];
  const ends = [[ax, ay], [bx, by]].map(([x, y], i) => {
    const g = new THREE.Group(); g.position.set(x, y, -0.1);
    const halo = new THREE.Mesh(QUAD, glow(def.glow, 0.5, true)), water = spriteMesh('drain_swirl', size, size, { color: def.water }), rim = spriteMesh('drain_rim', size, size, { color: def.rim });
    halo.position.z = -0.02; rim.position.z = 0.02; for (const k of [halo, water, rim]) { k.renderOrder = 1; g.add(k); mats.push(k.material); }
    group.add(g);
    return { g, halo, water, spin: i ? 1 : -1 };
  });
  let gulp = 0, lit = 0;
  return {
    group,
    /** Something just went through. */
    pass() { gulp = 0.45; },
    /** The dotted aim leads into this pair. */
    point() { lit = 0.2; },
    update(dt, t) {
      gulp = Math.max(0, gulp - dt); lit = Math.max(0, lit - dt);
      const k = gulp > 0 ? Math.sin((1 - gulp / 0.45) * Math.PI * 2.5) * (gulp / 0.45) * 0.22 : 0, bright = lit > 0 ? 1 : 0;
      for (const e of ends) {
        e.water.rotation.z = -t * 2.6; e.g.scale.setScalar(1 + k + 0.015 * Math.sin(t * 2.3) + 0.05 * bright * Math.sin(t * 14));
        const h = size * (1.7 + 0.12 * Math.sin(t * 3) + 0.5 * bright); e.halo.scale.set(h, h, 1); e.halo.material.opacity = 0.42 + 0.4 * bright;
      }
    },
    dispose() { for (const q of mats) q.dispose(); }
  };
}

/** Something to catch in flight: a spare terd or a star, in a bubble. */
export function createPickup({ k, kind, x, y }) {
  const group = new THREE.Group(), name = k === 'terd' ? TERD_ART[kind] : 'star', m = META[name], w = k === 'terd' ? 0.5 : 0.56;
  const halo = new THREE.Mesh(QUAD, glow(k === 'terd' ? 0xfff0b8 : 0xffe24a, 0.55, true)), bubble = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.45, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }));
  const art = spriteMesh(name, w, (w * m.h) / m.w), shine = new THREE.Mesh(QUAD, glow(0xffffff, 0.8));
  halo.scale.set(1.7, 1.7, 1); shine.scale.set(0.2, 0.13, 1); shine.position.set(-0.19, 0.24, 0.04); shine.rotation.z = 0.7; art.position.z = 0.02; bubble.position.z = 0.03;
  for (const q of [halo, art, bubble, shine]) { q.renderOrder = 2; group.add(q); }
  return {
    group,
    update(dt, t) {
      group.position.set(x, y + Math.sin(t * 2.1 + x * 2) * 0.07, 0.25);
      art.rotation.z = Math.sin(t * 2.6 + x) * 0.16; const s = 1 + 0.035 * Math.sin(t * 4 + x); bubble.scale.set(s, 2 - s, 1);
    },
    dispose() { for (const q of [halo, art, bubble, shine]) q.material.dispose(); bubble.geometry.dispose(); }
  };
}

/** Lights out: a dark sheet with one soft round hole, moved about like a searchlight. */
export function createDark(radius = 2.5) {
  const rings = [0.001, radius * 0.72, radius, radius * 1.35, 70], shade = [0, 0, 0.45, 0.88, 0.9], seg = 48, pos = [], uv = [], idx = [];
  rings.forEach((r, i) => { for (let k = 0; k <= seg; k++) { const a = (k / seg) * Math.PI * 2; pos.push(Math.cos(a) * r, Math.sin(a) * r, 0); uv.push(shade[i], 0.5); } });
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < seg; k++) { const a = i * (seg + 1) + k, b = a + seg + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
  const n = 64, data = new Uint8Array(n * 4); for (let i = 0; i < n; i++) data.set([255, 255, 255, Math.round((255 * i) / (n - 1))], i * 4);
  const ramp = new THREE.DataTexture(data, n, 1); ramp.magFilter = ramp.minFilter = THREE.LinearFilter; ramp.needsUpdate = true;
  const mat = new THREE.MeshBasicMaterial({ map: ramp, color: 0x140a24, transparent: true, depthWrite: false, toneMapped: false });
  const mesh = new THREE.Mesh(geo, mat); mesh.renderOrder = 4.5; mesh.position.z = 0.7; mesh.frustumCulled = false;
  return {
    group: mesh,
    /** Glides toward (x, y); quickly when it follows a terd. */
    look(x, y, dt, rate) { mesh.position.x = damp(mesh.position.x, x, rate, dt); mesh.position.y = damp(mesh.position.y, y, rate, dt); },
    at() { return [mesh.position.x, mesh.position.y]; },
    dispose() { geo.dispose(); mat.dispose(); ramp.dispose(); }
  };
}

/** Simulation time of a session, in seconds. */
export const simTime = (session) => session.frame * DT;
/** How much larger than usual the terds of a stage are drawn. */
export const terdScale = (kind, radius) => (kind < 6 ? radius / TERD_INFO[kind].radius : 1);
