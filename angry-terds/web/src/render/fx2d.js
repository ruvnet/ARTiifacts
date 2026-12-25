// Painted effects for the sprite art: things break into pieces of their own sprite, dust is the painted puff,
// kills throw the painted gold star, hits leave the painted splats. One pool of quads, no allocation while playing.
import * as THREE from 'three/webgpu';
import { META } from '../assets.js';
import { tex } from './textures.js';
import { shards } from './layout2d.js';

const POOL = 150, DECALS = 48, GRAVITY = -17;
const SPLAT = ['splat_runs', 'splat_spit', 'splat_runs', 'splat_puke', 'splat_runs', 'splat_puke', 'splat_spit', 'splat_runs'];
const SPLAT_TINT = [0x8a5a3c, 0xffffff, 0xffffff, 0xffffff, 0x7d7a80, 0x9fd070, 0xffffff, 0xffffff];
const UNIT = new THREE.PlaneGeometry(1, 1);
const SHARDS = ['shard_a', 'shard_b', 'shard_c', 'shard_d'];
const PLUNGE = [0xdffaff, 0xe8f4ff, 0x9dffd8, 0xffb04a, 0xc8dcf0];        // drops thrown up by water, ice, slime and lava

export function createFx2d(scene) {
  const items = [];
  for (let i = 0; i < POOL; i++) {
    const geo = new THREE.PlaneGeometry(1, 1);
    // every piece starts with a texture, so swapping it later never changes the shader
    const mat = new THREE.MeshBasicMaterial({ map: tex('puff'), transparent: true, depthWrite: false, toneMapped: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 4;
    scene.add(mesh);
    items.push({ mesh, geo, mat, uv: geo.attributes.uv, life: 0, age: 0, vx: 0, vy: 0, spin: 0, w: 1, h: 1, grow: 0, gravity: 1, fade: 0.35, pop: 0 });
  }
  let next = 0, quality = 1;
  const rnd = (a, b) => a + Math.random() * (b - a);

  // One quad showing the part u0..u1, v0..v1 of a sprite.
  function spawn(name, u0, v0, u1, v1, x, y, w, h, rot, vx, vy, spin, life, opts) {
    const it = items[next]; next = (next + 1) % POOL;
    const uv = it.uv.array;
    uv[0] = u0; uv[1] = v1; uv[2] = u1; uv[3] = v1; uv[4] = u0; uv[5] = v0; uv[6] = u1; uv[7] = v0;
    it.uv.needsUpdate = true;
    it.mat.map = tex(name); it.mat.opacity = 1; it.mat.color.set(opts && opts.tint != null ? opts.tint : 0xffffff);
    it.mesh.position.set(x, y, opts && opts.z != null ? opts.z : 0.2);
    it.mesh.rotation.z = rot; it.mesh.scale.set(w, h, 1); it.mesh.visible = true;
    it.w = w; it.h = h; it.vx = vx; it.vy = vy; it.spin = spin; it.life = life; it.age = 0;
    it.grow = opts && opts.grow ? opts.grow : 0; it.gravity = opts && opts.gravity != null ? opts.gravity : 1;
    it.fade = opts && opts.fade != null ? opts.fade : 0.35; it.pop = opts && opts.pop ? opts.pop : 0;
    return it;
  }

  // stains: quads parented to the thing that was hit, so they travel and tumble with it
  const decals = [];
  const decalMats = new Map();
  function decalMat(kind) {
    let m = decalMats.get(kind);
    if (!m) { m = new THREE.MeshBasicMaterial({ map: tex(SPLAT[kind] || SPLAT[0]), color: SPLAT_TINT[kind] ?? 0xffffff, transparent: true, depthWrite: false, toneMapped: false }); decalMats.set(kind, m); }
    return m;
  }

  return {
    setQuality(tier) { quality = tier === 0 ? 0.6 : 1; },

    /** A sprite of w x h at (x, y), turned by angle, flies apart in cols x rows pieces of itself. */
    shatter(name, x, y, w, h, angle = 0, { cols = 2, rows = 2, power = 4, dirX = 0, dirY = 0.3, tint } = {}) {
      const ca = Math.cos(angle), sa = Math.sin(angle);
      const pieces = shards(cols, rows);
      for (let i = 0; i < pieces.length; i++) {
        if (quality < 1 && i % 3 === 2) continue;
        const { u0, u1, v0, v1 } = pieces[i];
        const lx = ((u0 + u1) / 2 - 0.5) * w, ly = ((v0 + v1) / 2 - 0.5) * h;
        const px = x + ca * lx - sa * ly, py = y + sa * lx + ca * ly;
        const out = Math.hypot(lx, ly) || 1;
        const vx = ((ca * lx - sa * ly) / out) * power * rnd(0.5, 1.1) + dirX * power + rnd(-1, 1);
        const vy = ((sa * lx + ca * ly) / out) * power * rnd(0.5, 1.1) + dirY * power + rnd(1.5, 4);
        spawn(name, u0, v0, u1, v1, px, py, (u1 - u0) * w, (v1 - v0) * h, angle, vx, vy, rnd(-9, 9), rnd(0.75, 1.15), { tint, z: 0.25 });
      }
    },

    /** A few small pieces knocked off a sprite that is still standing (a block cracking). */
    chips(name, x, y, w, h, angle = 0, count = 3, tint) {
      const ca = Math.cos(angle), sa = Math.sin(angle);
      const n = Math.max(1, Math.round(count * quality));
      for (let i = 0; i < n; i++) {
        const s = rnd(0.16, 0.26), u0 = rnd(0.05, 0.95 - s), v0 = rnd(0.05, 0.95 - s);
        const lx = (u0 + s / 2 - 0.5) * w, ly = (v0 + s / 2 - 0.5) * h;
        spawn(name, u0, v0, u0 + s, v0 + s, x + ca * lx - sa * ly, y + sa * lx + ca * ly, s * Math.min(w, 1.2), s * Math.min(h, 1.2), rnd(0, 6.28), rnd(-2.5, 2.5), rnd(1.5, 4.5), rnd(-12, 12), rnd(0.5, 0.8), { tint, z: 0.25 });
      }
    },

    /** Painted dust puffs that swell and fade. */
    puff(x, y, size = 0.6, count = 3, tint = 0xffffff) {
      const n = Math.max(1, Math.round(count * quality));
      for (let i = 0; i < n; i++) {
        const s = size * rnd(0.7, 1.2);
        spawn('puff', 0, 0, 1, 1, x + rnd(-0.25, 0.25) * size, y + rnd(-0.1, 0.2) * size, s, s * 0.86, rnd(-0.5, 0.5), rnd(-1.2, 1.2), rnd(0.3, 1.4), rnd(-1.5, 1.5), rnd(0.45, 0.75), { gravity: 0, grow: 1.5, fade: 0.7, tint, z: 0.3 });
      }
    },

    /** Gold stars thrown out of a point. */
    stars(x, y, count = 6, power = 6) {
      const n = Math.max(2, Math.round(count * quality));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rnd(-0.3, 0.3), sp = power * rnd(0.6, 1.1), s = rnd(0.28, 0.46);
        spawn('star', 0, 0, 1, 1, x, y, s, s, rnd(0, 6), Math.cos(a) * sp, Math.sin(a) * sp + 2.5, rnd(-8, 8), rnd(0.7, 1.05), { gravity: 0.7, pop: 1, z: 0.4 });
      }
    },

    /** A quick painted splash where a terd hit. */
    splash(x, y, kind, strength = 1) {
      const name = SPLAT[kind] || SPLAT[0], m = META[name];
      const w = 0.9 + 0.7 * strength;
      spawn(name, 0, 0, 1, 1, x, y, w, (w * m.h) / m.w, rnd(0, 6.28), 0, 0, 0, 0.42, { gravity: 0, grow: 0.9, fade: 0.6, pop: 1, tint: SPLAT_TINT[kind], z: 0.35 });
    },

    /** A terd at the end of its bounce: a wet bang that throws its own colour about. */
    burst(x, y, kind, radius = 1) {
      const name = SPLAT[kind] || SPLAT[0], m = META[name], tint = SPLAT_TINT[kind];
      const w = radius * 2.1;
      spawn(name, 0, 0, 1, 1, x, y, w, (w * m.h) / m.w, rnd(0, 6.28), 0, 0, rnd(-1, 1), 0.38, { gravity: 0, grow: 0.7, fade: 0.55, pop: 1, tint, z: 0.36 });
      const n = Math.round((7 + radius * 5) * quality);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.28 + rnd(-0.3, 0.3), sp = rnd(3.5, 8) * (0.7 + radius * 0.35), s = rnd(0.16, 0.38), u = rnd(0.2, 0.5), v = rnd(0.2, 0.5);
        spawn(name, u, v, u + 0.3, v + 0.3, x, y, s, s * 0.8, a, Math.cos(a) * sp, Math.sin(a) * sp + 2, rnd(-8, 8), rnd(0.55, 0.9), { tint, z: 0.34 });
      }
    },

    /** Something falls into the water, slime or lava (or through the ice). */
    plunge(x, y, theme, strength = 1) {
      const n = Math.round((9 + 7 * strength) * quality);
      for (let i = 0; i < n; i++) {
        const a = rnd(-0.55, 0.55), sp = rnd(4, 8.5) * (0.7 + 0.5 * strength);
        if (theme === 1 && i % 2) spawn(SHARDS[i % 4], 0, 0, 1, 1, x + rnd(-0.3, 0.3), y, rnd(0.2, 0.42), rnd(0.2, 0.4), rnd(0, 6), Math.sin(a) * sp, Math.cos(a) * sp * 0.8, rnd(-9, 9), rnd(0.6, 0.95), { z: 0.6 });
        else spawn('spit', 0, 0, 1, 1, x + rnd(-0.35, 0.35), y, rnd(0.18, 0.42), rnd(0.12, 0.26), 1.57 - a, Math.sin(a) * sp, Math.cos(a) * sp, 0, rnd(0.55, 0.9), { tint: PLUNGE[theme], z: 0.6 });
      }
      spawn('puff', 0, 0, 1, 1, x, y + 0.1, 1.1 * strength + 0.3, 0.5, 0, 0, 1.2, 0, 0.5, { gravity: 0, grow: 1.1, fade: 0.8, tint: PLUNGE[theme], z: 0.58 });
    },

    /** Splinters of ice: the painted shards. */
    shards(x, y, count = 5, power = 5) {
      const n = Math.max(2, Math.round(count * quality));
      for (let i = 0; i < n; i++) {
        const a = rnd(0, 6.28), sp = power * rnd(0.4, 1.1), s = rnd(0.2, 0.46);
        spawn(SHARDS[i % 4], 0, 0, 1, 1, x + rnd(-0.2, 0.2), y + rnd(-0.2, 0.2), s, s * 1.05, rnd(0, 6.28), Math.cos(a) * sp, Math.sin(a) * sp + 2, rnd(-10, 10), rnd(0.6, 1), { z: 0.28 });
      }
    },

    /** One drop of fear. */
    sweat(x, y, dir = 1) { spawn('spit', 0, 0, 1, 1, x, y, 0.2, 0.13, 1.2 * dir, dir * rnd(0.8, 1.6), rnd(1.6, 2.6), 0, 0.5, { gravity: 0.45, z: 0.3 }); },

    /** Flames and hot bits of an explosion, from the castle's own torch fire. */
    blaze(x, y, radius = 2) {
      const n = Math.round(9 * quality);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.28 + rnd(-0.3, 0.3), d = rnd(0.1, 0.45) * radius, s = radius * rnd(0.4, 0.75);
        spawn('flame', 0, 0, 1, 1, x + Math.cos(a) * d, y + Math.sin(a) * d, s * 0.7, s, a - 1.57, Math.cos(a) * radius * 2.2, Math.sin(a) * radius * 2.2 + 1, rnd(-2, 2), rnd(0.28, 0.5), { gravity: -0.1, grow: 0.8, fade: 0.7, pop: 1, z: 0.33 });
      }
    },

    /** A stain stuck to the object that was hit. At most three per object. */
    stain(object, lx, ly, kind, z = 0.05) {
      const mine = decals.filter((d) => d.mesh.parent === object);
      if (mine.length >= 3) { const old = mine[0]; object.remove(old.mesh); decals.splice(decals.indexOf(old), 1); }
      if (decals.length >= DECALS) { const old = decals.shift(); if (old.mesh.parent) old.mesh.parent.remove(old.mesh); }
      const name = SPLAT[kind] || SPLAT[0], m = META[name];
      const mesh = new THREE.Mesh(UNIT, decalMat(kind));
      const w = rnd(0.42, 0.62);
      mesh.userData.w = w; mesh.userData.h = (w * m.h) / m.w;
      mesh.position.set(lx, ly, z); mesh.rotation.z = rnd(0, 6.28); mesh.scale.set(0.01, 0.01, 1);
      object.add(mesh);
      decals.push({ mesh, age: 0 });
    },

    /** Forget the stains on an object that is leaving the scene. */
    release(object) {
      for (let i = decals.length - 1; i >= 0; i--) if (decals[i].mesh.parent === object) { object.remove(decals[i].mesh); decals.splice(i, 1); }
    },

    update(dt) {
      for (const it of items) {
        if (!it.mesh.visible) continue;
        it.age += dt;
        if (it.age >= it.life) { it.mesh.visible = false; continue; }
        const k = it.age / it.life;
        it.vy += GRAVITY * it.gravity * dt;
        it.mesh.position.x += it.vx * dt; it.mesh.position.y += it.vy * dt;
        it.mesh.rotation.z += it.spin * dt;
        const pop = it.pop ? Math.min(1, k * 6) * (1 + 0.25 * Math.max(0, 1 - k * 4)) : 1;
        const g = (1 + it.grow * k) * pop;
        it.mesh.scale.set(it.w * g, it.h * g, 1);
        it.mat.opacity = k > 1 - it.fade ? Math.max(0, (1 - k) / it.fade) : 1;
      }
      for (let i = decals.length - 1; i >= 0; i--) {
        const d = decals[i];
        if (d.age < 0.2) {
          d.age += dt;
          const k = Math.min(1, d.age / 0.2), s = k < 0.7 ? (k / 0.7) * 1.2 : 1.2 - ((k - 0.7) / 0.3) * 0.2;
          d.mesh.scale.set(d.mesh.userData.w * s, d.mesh.userData.h * s, 1);
        }
      }
    },

    /** How many pieces are in the air and how many stains are stuck on things (for the tests). */
    count() { let pieces = 0; for (const it of items) if (it.mesh.visible) pieces++; return { pieces, stains: decals.length }; },

    clear() {
      for (const it of items) it.mesh.visible = false;
      for (const d of decals) if (d.mesh.parent) d.mesh.parent.remove(d.mesh);
      decals.length = 0;
    },

    dispose() {
      for (const it of items) { scene.remove(it.mesh); it.geo.dispose(); it.mat.dispose(); }
      for (const m of decalMats.values()) m.dispose();
    }
  };
}
