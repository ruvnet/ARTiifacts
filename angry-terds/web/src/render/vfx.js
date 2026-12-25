// VFX: pooled, instanced particles, goo decals and debris. Nine particle pools (700 slots in total) plus one
// ground puddle pool are the only InstancedMeshes. Stains are meshes with shared geometry and cached materials.
// Deterministic (seeded rng, sim clock) and allocation-free in update(). Particles fade by shrinking.
import { THREE, PAL, TERD_LOOK, canvasTex, makeRng, clamp, easeOutBack, easeOutCubic } from './kit.js';

const TAU = Math.PI * 2;
const SEED = 0x57A1;
const QUALITY = [0.45, 0.75, 1.0];
const MAX_STAINS = 90, PER_OBJECT = 3, MAX_GROUND = 48, MAX_ZONES = 6;

// particle record layout (one Float32Array per pool)
const AGE = 0, TTL = 1, X = 2, Y = 3, Z = 4, VX = 5, VY = 6, VZ = 7, GRAV = 8, DRAG = 9, SX = 10, SY = 11, SZ = 12,
  RX = 13, RY = 14, RZ = 15, WX = 16, WY = 17, WZ = 18, MODE = 19, A = 20, B = 21, GROW = 22, FADE = 23, STRIDE = 24;
const BALL = 0, STRETCH = 1, BOUNCE = 2, FLUTTER = 3, RING = 4, BUBBLE = 5, FLASH = 6, POOL = 7, FLAT = 8;

// splat colors: pale spit is deepened so it reads against the pale sky
const GOO = [0x7a4321, 0x6fd9b8, 0xe2a70f, 0xa6e22e, 0x57401f, 0x6b5a1c, 0x6fd9b8, 0xe2a70f];
const GOO_LIGHT = [0xb0743a, 0xeafff6, 0xffd84a, 0xd4ff5a, 0x8a6a3c, 0x9c8a34, 0xeafff6, 0xffd84a];
const KIND_SIZE = [1, 0.85, 1, 1.05, 1.35, 1.2, 0.6, 0.45];
const CONFETTI = [0xff4f7b, 0xffd23f, 0x3fb8ff, 0x6cc24a, 0xb26bff, 0xff8a2a];
const WOOD = [PAL.wood, PAL.woodLight, PAL.woodDark];
const STONE = [PAL.stone, PAL.stoneLight, PAL.stoneDark];
const GLASS = [0x9fe9f7, 0xe8fbff, 0x2fc4f0];

// ---------------------------------------------------------------- textures and geometry
function bubbleTexture() {
  return canvasTex(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 20, 64, 64, 60);
    g.addColorStop(0, 'rgba(255,255,255,0.14)'); g.addColorStop(0.75, 'rgba(255,255,255,0.4)'); g.addColorStop(1, 'rgba(255,255,255,1)');
    c.fillStyle = g; c.beginPath(); c.arc(64, 64, 58, 0, TAU); c.fill();
    c.lineWidth = 7; c.strokeStyle = 'rgba(190,190,215,1)'; c.stroke();
    c.fillStyle = '#fff';
    c.beginPath(); c.ellipse(43, 40, 17, 10, -0.7, 0, TAU); c.fill();
    c.beginPath(); c.arc(86, 88, 6, 0, TAU); c.fill();
  });
}

function circle(c, x, y, r) { c.beginPath(); c.arc(x, y, Math.max(0.5, r), 0, TAU); c.fill(); }

// A splat as a union of circles [x, y, r]: lumpy core, rays ending in beads, loose dots and drips.
function splatShape(rng) {
  const list = [[128, 112, 52]];
  for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU + rng.range(-0.2, 0.2); list.push([128 + Math.cos(a) * 38, 112 + Math.sin(a) * 38, rng.range(18, 28)]); }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + rng.range(-0.25, 0.25), len = rng.range(74, 92);
    for (let k = 0; k < 6; k++) { const d = 40 + (len - 40) * (k / 5); list.push([128 + Math.cos(a) * d, 112 + Math.sin(a) * d, k === 5 ? rng.range(15, 20) : 14 - k * 1.1]); }
    if (i % 2 === 0) list.push([128 + Math.cos(a + 0.35) * 101, 112 + Math.sin(a + 0.35) * 101, rng.range(8, 11)]);
  }
  for (let i = 0; i < 3; i++) addDrip(list, rng, 96 + i * 32 + rng.range(-8, 8));
  return list;
}
function addDrip(list, rng, x) {
  const end = rng.range(184, 232), w = rng.range(8, 12);
  for (let y = 135; y < end; y += 6) list.push([x, y, w * 0.75]);
  list.push([x, end, w * 1.2]);
}

// Grey levels multiply the tint: dark rim, lighter body, white wet highlights.
function stainTexture(seed) {
  return canvasTex(256, 256, (c) => {
    const rng = makeRng(seed), shape = splatShape(rng);
    c.fillStyle = 'rgb(105,105,105)'; for (const [x, y, r] of shape) circle(c, x, y, r + 6);
    c.fillStyle = 'rgb(188,188,188)'; for (const [x, y, r] of shape) circle(c, x, y, r);
    c.fillStyle = 'rgb(212,212,212)'; for (const [x, y, r] of shape) circle(c, x - 3, y - 4, r * 0.7);
    c.strokeStyle = '#fff'; c.lineWidth = 11; c.lineCap = 'round';
    c.beginPath(); c.arc(122, 108, 36, Math.PI * 1.05, Math.PI * 1.45); c.stroke();
    c.fillStyle = '#fff'; circle(c, 152, 80, 7); circle(c, 92, 126, 5);
  });
}

// Low glossy dome with a lobed outline, radius about 0.5, height 1 (scaled per instance).
function puddleGeometry() {
  const rng = makeRng(911), seg = 56, rings = [0, 0.4, 0.62, 0.8, 1], heights = [1, 0.85, 0.65, 0.4, 0];
  const edge = [];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * TAU;                        // rounded lobes, not spikes
    edge.push(0.37 + 0.07 * Math.sin(a * 7 + 1) + 0.045 * Math.sin(a * 3) + rng.range(-0.008, 0.008));
  }
  const pos = [], idx = [];
  for (let r = 0; r < rings.length; r++) for (let i = 0; i < seg; i++) {
    const a = (i / seg) * TAU, d = edge[i] * rings[r] * (r < 3 ? 0.85 : 1);
    pos.push(Math.cos(a) * d, heights[r], Math.sin(a) * d);
  }
  for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < seg; i++) {
    const a = r * seg + i, b = r * seg + ((i + 1) % seg);
    idx.push(a, b, a + seg, b, b + seg, a + seg);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- pools
function makeMaterials(bubbleMap) {
  const std = (o) => new THREE.MeshStandardMaterial({ color: 0xffffff, ...o });
  return {
    drop: std({ roughness: 0.18, emissive: 0x0c0a08 }),
    puff: std({ roughness: 0.95, emissive: 0x2a2622 }),
    unlit: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    glow: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false }),
    chip: std({ roughness: 0.7, emissive: 0x141210 }),
    rock: std({ roughness: 0.6, flatShading: true, emissive: 0x101012 }),
    shard: std({ roughness: 0.05, metalness: 0.2, emissive: 0x2a6078, transparent: true, opacity: 0.88, flatShading: true }),
    bubble: new THREE.MeshBasicMaterial({ color: 0xffffff, map: bubbleMap, transparent: true, depthWrite: false }),
    cap: std({ roughness: 0.3, emissive: 0x3a2a00 }),
    ground: std({ roughness: 0.15, emissive: 0x0a0806 })
  };
}

function makeGeometries() {
  return {
    drop: new THREE.IcosahedronGeometry(0.5, 1), puff: new THREE.IcosahedronGeometry(0.5, 2),
    unlit: new THREE.BoxGeometry(1, 1, 1), glow: new THREE.SphereGeometry(0.5, 28, 18),
    chip: new THREE.BoxGeometry(1, 1, 1), rock: new THREE.DodecahedronGeometry(0.55, 0),
    shard: new THREE.TetrahedronGeometry(0.62, 0), bubble: new THREE.PlaneGeometry(1, 1),
    cap: new THREE.CylinderGeometry(0.5, 0.56, 0.7, 14), ground: puddleGeometry()
  };
}

const CAPACITY = { drop: 260, puff: 100, unlit: 100, glow: 40, chip: 80, rock: 46, shard: 36, bubble: 34, cap: 4 };

function makeInstanced(geo, mat, count, scene) {
  const im = new THREE.InstancedMesh(geo, mat, count);
  im.frustumCulled = false; im.castShadow = false; im.receiveShadow = false;
  const zero = new THREE.Matrix4().makeScale(0, 0, 0), white = new THREE.Color(1, 1, 1);
  for (let i = 0; i < count; i++) { im.setMatrixAt(i, zero); im.setColorAt(i, white); }
  im.visible = false;
  scene.add(im);
  return im;
}

function makePool(name, geos, mats, scene) {
  const n = CAPACITY[name];
  return { name, n, next: 0, live: 0, d: new Float32Array(n * STRIDE), im: makeInstanced(geos[name], mats[name], n, scene) };
}

// ---------------------------------------------------------------- factory
export function createVfx(scene, { tier = 1 } = {}) {
  const bubbleMap = bubbleTexture();
  const geos = makeGeometries(), mats = makeMaterials(bubbleMap);
  const P = {};
  for (const name of Object.keys(CAPACITY)) P[name] = makePool(name, geos, mats, scene);
  const pools = Object.values(P);
  const ground = { im: makeInstanced(geos.ground, mats.ground, MAX_GROUND, scene), next: 0, used: 0 };
  const stainGeo = new THREE.PlaneGeometry(1, 1);
  const stainMaps = [11, 29, 47, 83].map(stainTexture);
  const stainMats = new Map();
  const stains = Array.from({ length: MAX_STAINS }, () => ({ mesh: null, parent: null, seq: 0 }));
  const zones = Array.from({ length: MAX_ZONES }, () => ({ left: 0, x: 0, y: 0, r: 0, acc: 0 }));

  let rng = makeRng(SEED), q = QUALITY[tier] ?? 1, seq = 0, trailPhase = 0;
  const S = new Float32Array(STRIDE);                       // spawn scratch record
  const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _qt = new THREE.Quaternion();
  const _e = new THREE.Euler(), _c = new THREE.Color();
  const count = (n) => Math.max(1, Math.round(n * q));
  const R = (lo, hi) => lo + (hi - lo) * rng();
  const pick = (list) => list[(rng() * list.length) | 0];

  // ------------------------------------------------------------ spawning
  function begin(x, y, z, ttl, size, mode = BALL) {
    S.fill(0);
    S[X] = x; S[Y] = y; S[Z] = z; S[TTL] = ttl; S[MODE] = mode;
    S[SX] = S[SY] = S[SZ] = size; S[GROW] = 0.04; S[FADE] = 0.35;
  }
  function vel(vx, vy, vz = 0, grav = 0, drag = 0) { S[VX] = vx; S[VY] = vy; S[VZ] = vz; S[GRAV] = grav; S[DRAG] = drag; }
  function spin(w) { S[RX] = R(0, TAU); S[RY] = R(0, TAU); S[RZ] = R(0, TAU); S[WX] = R(-w, w); S[WY] = R(-w, w); S[WZ] = R(-w, w); }
  function size3(x, y, z) { S[SX] = x; S[SY] = y; S[SZ] = z; }
  // Ring buffer: when a pool is full the oldest particle is overwritten, so live counts never exceed capacity.
  function spawn(pool, color, boost = 1) {
    const i = pool.next; pool.next = (i + 1) % pool.n;
    if (pool.d[i * STRIDE + TTL] <= 0) pool.live++;
    pool.d.set(S, i * STRIDE);
    pool.im.setColorAt(i, _c.setHex(color).multiplyScalar(boost));
    pool.im.instanceColor.needsUpdate = true;
    pool.im.visible = true;
  }

  // ------------------------------------------------------------ shared recipes
  function droplet(x, y, z, dir, speed, size, color, ttl) {
    begin(x, y, z, ttl, size, STRETCH);
    vel(Math.cos(dir) * speed, Math.sin(dir) * speed, R(-0.6, 1), 15, 0.6);
    spawn(P.drop, color);
  }
  function puff(x, y, z, vx, vy, size, color, ttl, delay = 0) {
    begin(x, y, z, ttl, size);
    vel(vx, vy, R(-0.3, 0.5), -0.25, 2.6); spin(0.6);
    S[AGE] = -delay; S[GROW] = 0.16; S[FADE] = 0.6;
    spawn(P.puff, color);
  }
  function bubble(x, y, z, size, color, ttl, rise, delay = 0) {
    begin(x, y, z, ttl, size, BUBBLE);
    vel(R(-0.25, 0.25), rise); S[AGE] = -delay; S[A] = R(0, TAU); S[GROW] = 0.12;
    spawn(P.bubble, color, 1.1);
  }
  function ringAt(x, y, radius, color, thick, ttl, z = 0.8, squash = 1) {
    const n = Math.max(20, count(36));
    for (let i = 0; i < n; i++) {
      begin(x, y, z, ttl, thick, RING);
      size3((TAU / n) * 1.12, thick, 0.05);
      S[A] = (i / n) * TAU; S[B] = radius; S[VZ] = squash;
      spawn(P.unlit, color, 1.25);
    }
  }
  function flashBall(x, y, z, size, color, boost, ttl) {
    begin(x, y, z, ttl, size, FLASH);
    spawn(P.glow, color, boost);
  }
  function chunk(pool, x, y, vx, vy, color, size, ttl) {
    begin(x, y, R(0.55, 0.95), ttl, size, BOUNCE);
    vel(vx, vy, R(-0.5, 1.2), 15, 0.2); spin(11); S[FADE] = 0.3;
    spawn(pool, color);
  }

  // ------------------------------------------------------------ splat
  function splatFlash(x, y, nx, ny, kind, k) {
    const ang = Math.atan2(ny, nx);
    begin(x + nx * 0.15, y + ny * 0.15, 0.75, 0.17, k, FLASH);
    size3(0.55 * k, 1.5 * k, 0.5 * k); S[RZ] = ang;
    spawn(P.drop, GOO_LIGHT[kind]);
    const rays = kind >= 6 ? 5 : 9;
    for (let i = 0; i < rays; i++) {
      const a = ang + (i / (rays - 1) - 0.5) * 3.3 + R(-0.12, 0.12), len = R(0.6, 1.15) * k;
      begin(x + Math.cos(a) * len * 0.55, y + Math.sin(a) * len * 0.55, 0.72, R(0.14, 0.22), 1, FLASH);
      size3(len, 0.18 * k, 0.18); S[RZ] = a;
      spawn(P.drop, GOO[kind]);
    }
  }
  function splatDrops(x, y, nx, ny, kind, k, s) {
    const ang = Math.atan2(ny, nx), n = count((10 + 9 * s) * (kind >= 6 ? 0.5 : 1));
    for (let i = 0; i < n; i++) {
      const big = i < n * 0.3, dir = ang + R(-1.45, 1.45);
      const size = (big ? R(0.45, 0.62) : R(0.2, 0.36)) * k;
      const speed = R(2.2, big ? 5 : 8.5) * (0.65 + 0.55 * s);
      droplet(x + nx * 0.1, y + ny * 0.1, R(0.6, 0.9), dir, speed, size, i % 5 === 0 ? GOO_LIGHT[kind] : GOO[kind], R(0.55, 1.05));
      if (big) shine(size);
    }
  }
  // White highlight riding on the droplet just spawned: same motion, offset up and toward the camera.
  function shine(size) {
    S[X] -= size * 0.14; S[Y] += size * 0.2; S[Z] += size * 0.5;
    S[SX] = size * 0.24; S[SY] = size * 0.17; S[SZ] = size * 0.12; S[MODE] = BALL; S[TTL] *= 0.7;
    spawn(P.drop, 0xffffff, 1.6);
  }
  function extrasSpit(x, y, nx, ny, kind, k) {
    for (let i = count(5); i > 0; i--) bubble(x + nx * 0.3 + R(-0.5, 0.5), y + ny * 0.3 + R(-0.3, 0.4), 0.95, R(0.22, 0.42) * k, GOO_LIGHT[kind], R(0.4, 0.8), R(0.4, 1.1));
  }
  function extrasChunks(x, y, nx, ny, colors, n) {
    for (let i = count(n); i > 0; i--) chunk(P.rock, x, y + 0.1, nx * 3 + R(-3, 3), ny * 3 + R(1, 5), pick(colors), R(0.16, 0.28), R(0.8, 1.2));
  }
  function splatExtras(x, y, nx, ny, kind, k) {
    if (kind === 1 || kind === 6) extrasSpit(x, y, nx, ny, kind, k);
    else if (kind === 3) extrasChunks(x, y, nx, ny, [PAL.hurlChunk, PAL.hurlChunk2], 9);
    else if (kind === 4) {
      extrasChunks(x, y, nx, ny, [PAL.dung, 0x6b5232, PAL.dungDark], 8);
      for (let i = count(9); i > 0; i--) straw(x, y + 0.1, nx * 3 + R(-4, 4), ny * 3 + R(1, 5));
      for (let i = count(5); i > 0; i--) puff(x, y + 0.1, 0.8, R(-3, 3), R(0, 1.6), R(0.5, 0.9), 0x9b8260, R(0.5, 0.9));
    } else if (kind === 5) {
      for (let i = count(6); i > 0; i--) puff(x + R(-0.4, 0.4), y + R(0, 0.3), 0.85, R(-0.8, 0.8), R(0.8, 2), R(0.35, 0.65), 0xa9c43a, R(0.8, 1.3), R(0, 0.15));
    }
  }
  function straw(x, y, vx, vy) {
    begin(x, y, R(0.6, 0.95), R(0.8, 1.2), 1, BOUNCE);
    size3(0.34, 0.05, 0.05); vel(vx, vy, R(-0.5, 1), 13, 0.4); spin(9);
    spawn(P.chip, PAL.straw);
  }

  function puddle(x, z, sx, sz, yaw, color) {
    const i = ground.next; ground.next = (i + 1) % MAX_GROUND;
    ground.used = Math.min(MAX_GROUND, ground.used + 1);
    _p.set(x, 0.004 + (i % 8) * 0.0015, z); _qt.setFromEuler(_e.set(0, yaw, 0)); _s.set(sx, Math.min(0.09, sx * 0.07), sz);
    ground.im.setMatrixAt(i, _m.compose(_p, _qt, _s));
    ground.im.setColorAt(i, _c.setHex(color));
    ground.im.instanceMatrix.needsUpdate = true; ground.im.instanceColor.needsUpdate = true;
    ground.im.visible = true;
  }
  let solid = () => true;                       // is there ground at x? A level with water in it says no in places
  function groundSplat(x, kind, k, s) {
    if (!solid(x)) return;
    const d = (1.6 + 0.8 * s) * k;
    puddle(x, 0.45, d, d * 1.1, R(-0.4, 0.4), GOO[kind]);
    for (let i = 0; i < 3; i++) {
      const side = i === 0 ? -1 : 1, sat = R(0.3, 0.55) * k;
      puddle(x + side * R(0.6, 1.05) * d * 0.6, R(0, 1.3), sat, sat, R(0, TAU), GOO[kind]);
    }
  }

  function splat(x, y, kind, nx = 0, ny = 1, strength = 0.6) {
    const len = Math.hypot(nx, ny), ux = len > 1e-4 ? nx / len : 0, uy = len > 1e-4 ? ny / len : 1;
    const s = clamp(strength), k = KIND_SIZE[kind] * (0.8 + 0.35 * s);
    splatFlash(x, y, ux, uy, kind, k);
    splatDrops(x, y, ux, uy, kind, KIND_SIZE[kind], s);
    splatExtras(x, y, ux, uy, kind, KIND_SIZE[kind]);
    if (y < 0.35) groundSplat(x, kind, KIND_SIZE[kind], s);
  }

  // ------------------------------------------------------------ stains
  function stainMaterial(kind, variant) {
    const key = GOO[kind] * 4 + variant;
    let m = stainMats.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: new THREE.Color(GOO[kind]).multiplyScalar(1.3), map: stainMaps[variant], roughness: 0.3, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      stainMats.set(key, m);
    }
    return m;
  }
  function release(rec) {
    if (rec.mesh && rec.mesh.parent) rec.mesh.parent.remove(rec.mesh);
    rec.parent = null; rec.seq = 0;
  }
  // Free record first; the oldest on this object once it holds PER_OBJECT; otherwise the oldest overall.
  function claimStain(parent) {
    let free = null, oldest = null, mine = null, n = 0;
    for (const rec of stains) {
      if (!rec.parent) { free = free || rec; continue; }
      if (!oldest || rec.seq < oldest.seq) oldest = rec;
      if (rec.parent === parent) { n++; if (!mine || rec.seq < mine.seq) mine = rec; }
    }
    const rec = n >= PER_OBJECT ? mine : free || oldest;
    release(rec);
    return rec;
  }
  // Half extents of the object's own meshes in its local XY, so a decal never floats far past a thin plank.
  function halfExtents(object) {
    const box = new THREE.Box3(), part = new THREE.Box3(), rel = new THREE.Matrix4();
    object.updateWorldMatrix(true, true);
    const inverse = new THREE.Matrix4().copy(object.matrixWorld).invert();
    object.traverse((o) => {
      if (!o.isMesh || o.userData.vfxStain) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      box.union(part.copy(o.geometry.boundingBox).applyMatrix4(rel.multiplyMatrices(inverse, o.matrixWorld)));
    });
    return box.isEmpty() ? [1, 1] : [Math.max(-box.min.x, box.max.x), Math.max(-box.min.y, box.max.y)];
  }
  function placeStain(mesh, object, lx, ly, kind, lz) {
    const [hw, hh] = halfExtents(object);
    const d = 1.2 * KIND_SIZE[kind] * R(0.85, 1.15);
    const sx = Math.min(d, Math.max(0.3, hw * 2.3)), sy = Math.min(d, Math.max(0.3, hh * 2.4));
    const mx = Math.max(0, hw - sx * 0.34), my = Math.max(0, hh - sy * 0.34);
    mesh.position.set(clamp(lx, -mx, mx), clamp(ly, -my, my), lz + 0.004 + (seq % 8) * 0.0012);
    object.getWorldQuaternion(_qt); _e.setFromQuaternion(_qt, 'ZYX');
    mesh.rotation.set(0, 0, -_e.z + R(-0.25, 0.25));        // drips keep pointing down at the moment of impact
    mesh.scale.set(sx * (rng() < 0.5 ? -1 : 1), sy, 1);
  }
  function stain(object3D, localX, localY, kind, localZ = 0.47) {
    if (!object3D) return;
    const rec = claimStain(object3D);
    if (!rec.mesh) {
      rec.mesh = new THREE.Mesh(stainGeo, stainMaterial(kind, 0));
      rec.mesh.userData.vfxStain = true; rec.mesh.renderOrder = 3; rec.mesh.receiveShadow = true;
    }
    rec.mesh.material = stainMaterial(kind, (rng() * stainMaps.length) | 0);
    rec.parent = object3D; rec.seq = ++seq;
    placeStain(rec.mesh, object3D, localX, localY, kind, localZ);
    object3D.add(rec.mesh);
  }
  // The game drops a body by removing an ancestor from the scene: release the stains that went with it.
  function sweepStains() {
    for (let i = 0; i < MAX_STAINS; i++) {
      const rec = stains[i];
      if (!rec.parent) continue;
      let node = rec.mesh.parent;
      while (node && node !== scene) node = node.parent;
      if (!node) release(rec);
    }
  }

  // ------------------------------------------------------------ debris
  function woodPiece(x, y, vx, vy, i) {
    begin(x, y, R(0.55, 0.95), R(0.9, 1.2), 1, BOUNCE);
    if (i < 3) size3(R(0.6, 0.85), R(0.2, 0.28), 0.14);
    else size3(R(0.34, 0.62), R(0.07, 0.13), 0.08);
    vel(vx, vy, R(-0.5, 1.2), 15, 0.2); spin(i < 3 ? 5 : 10);
    S[RX] *= 0.15; S[RY] *= 0.15; S[WX] *= 0.3; S[FADE] = 0.3;
    spawn(P.chip, WOOD[i % 3]);
  }
  function glassPiece(x, y, vx, vy, i) {
    begin(x, y, R(0.55, 0.95), R(0.8, 1.2), 1, BOUNCE);
    size3(R(0.28, 0.55), R(0.2, 0.42), 0.09); vel(vx, vy, R(-0.5, 1.2), 14, 0.2); spin(12);
    spawn(P.shard, GLASS[i % 3]);
    if (i % 3 === 0) glint(x + R(-0.3, 0.3), y + R(-0.3, 0.3), vx * 0.5, vy * 0.5, R(0.45, 0.8), R(0, 0.25));
  }
  // four-point sparkle from two thin crossed additive spindles
  function glint(x, y, vx, vy, size, delay) {
    for (let k = 0; k < 2; k++) {
      begin(x, y, 1, 0.3, 1, FLASH);
      size3(k ? size * 0.14 : size * 1.2, k ? size * 1.2 : size * 0.14, 0.1);
      vel(vx, vy, 0, 6, 2); S[AGE] = -delay;
      spawn(P.glow, 0xeafcff, 2.6);
    }
  }
  function stonePiece(x, y, vx, vy, i) {
    chunk(P.rock, x, y, vx * 0.8, vy * 0.85, STONE[i % 3], i < 3 ? R(0.38, 0.55) : R(0.18, 0.32), R(0.9, 1.2));
    if (i % 3 === 0) puff(x, y, 0.5, vx * 0.35, vy * 0.2 + 0.3, R(0.3, 0.55), 0xc3c6c4, R(0.5, 0.85));
  }
  function debris(x, y, mat, shape, w = 1, h = 1, angle = 0) {
    const area = Math.max(0.05, w * (shape === 1 ? w : h));
    const n = count(clamp(7 + area * 12, 8, 24));
    const c = Math.cos(angle), s = Math.sin(angle);
    const make = mat === 1 ? glassPiece : mat === 2 ? stonePiece : woodPiece;
    for (let i = 0; i < n; i++) {
      const lx = R(-0.5, 0.5) * w, ly = R(-0.5, 0.5) * (shape === 1 ? w : h);
      const px = x + c * lx - s * ly, py = Math.max(0.1, y + s * lx + c * ly);
      make(px, py, (px - x) * 3 + R(-2.6, 2.6), (py - y) * 2 + R(1.5, 5.5), i);
    }
    if (mat === 0) for (let i = count(3); i > 0; i--) puff(x + R(-0.3, 0.3), y, 0.5, R(-1, 1), R(0, 0.8), R(0.25, 0.45), 0xe8c99a, R(0.35, 0.6));
  }

  // ------------------------------------------------------------ enemy poofs
  // Porcelain chips, water splash and flattened water rings; size 1 is the little Potty, larger is the boss.
  function porcelain(x, y, size) {
    for (let i = count(9 + 8 * size); i > 0; i--) {
      const big = i < 5 * size;
      chunk(P.rock, x + R(-0.4, 0.4) * size, y + R(-0.4, 0.4) * size, R(-4, 4) * size, R(1.5, 6.5), i % 6 === 0 ? PAL.aqua : 0xfbf7ef,
        (big ? R(0.4, 0.56) : R(0.22, 0.34)) * (0.75 + 0.25 * size), R(1, 1.35));
    }
  }
  function waterSplash(x, y, size) {
    const base = Math.max(0.12, y - 0.45 * size);
    ringAt(x, base + 0.15, 1.6 * size, 0x22c7d6, 0.2 * size, 0.5, 0.95, 0.32);
    ringAt(x, base + 0.15, 1.0 * size, 0xbff4ff, 0.12 * size, 0.42, 1, 0.32);
    for (let i = count(10 + 10 * size); i > 0; i--) {
      const d = R(0.24, 0.42) * (0.7 + 0.3 * size);
      droplet(x + R(-0.3, 0.3) * size, base + 0.3, R(0.8, 1), R(0.55, 2.6), R(3.5, 7.5) * (0.75 + 0.25 * size), d, pick([0x22c7d6, 0x49d0ee, 0x9eeaf7]), R(0.5, 0.95));
      if (i % 3 === 0) shine(d);
    }
    for (let i = count(3 + 2 * size); i > 0; i--) puff(x, base + 0.25, 0.65, R(-2.5, 2.5) * size, R(0, 1.2), R(0.45, 0.75) * size, 0xfbf7ef, R(0.4, 0.75));
  }
  function poofPotty(x, y) { porcelain(x, y, 1); waterSplash(x, y, 1); }
  function poofBoss(x, y) { porcelain(x, y, 1.6); waterSplash(x, y, 1.6); }
  function paper(x, y, w, h, color) {
    begin(x, y, R(0.6, 1), R(1.4, 2.2), 1, FLUTTER);
    size3(w, h, 0.03); vel(R(-3.5, 3.5), R(1.5, 6), R(-0.4, 0.8), 9, 1.8); spin(6);
    S[A] = R(4, 8); S[B] = R(0.9, 1.7);
    spawn(P.chip, color);
  }
  function poofPaper(x, y) {
    for (let i = count(14); i > 0; i--) paper(x + R(-0.3, 0.3), y + R(-0.2, 0.3), 0.42, 0.42, pick([0xffffff, PAL.tp, PAL.tpShade]));
    for (let i = count(7); i > 0; i--) paper(x + R(-0.3, 0.3), y + R(-0.2, 0.3), 0.24, R(1, 1.6), pick([0xffffff, PAL.tp]));
    for (let i = count(5); i > 0; i--) chunk(P.chip, x, y, R(-3, 3), R(2, 5), PAL.tpCore, R(0.14, 0.24), 1);
    for (let i = count(5); i > 0; i--) puff(x, y, 0.65, R(-2, 2), R(-0.5, 1.5), R(0.4, 0.7), 0xfffaf0, R(0.3, 0.6));
  }
  function sprayCap(x, y) {
    begin(x, y + 0.35, 1, 1.7, 0.42, BOUNCE);
    vel(R(-1.8, 1.8), 8.5, 0.2, 14, 0.1); spin(3); S[WZ] = 17; S[FADE] = 0.2;
    spawn(P.cap, PAL.sprayCap);
  }
  function poofSpray(x, y) {
    sprayCap(x, y);
    flashBall(x, y, 0.8, 1.5, 0x7fd4ff, 1.2, 0.14);
    for (let i = count(16); i > 0; i--) puff(x + R(-0.25, 0.25), y + R(-0.3, 0.3), R(0.6, 0.95), R(-3.6, 3.6), R(-1.2, 3), R(0.45, 0.95), pick([0x8fd6ff, PAL.spray, 0xd4f1ff]), R(0.6, 1.15));
    for (let i = count(16); i > 0; i--) droplet(x, y, 1, R(0, TAU), R(3, 8), R(0.1, 0.18), PAL.sprayDark, R(0.35, 0.65));
  }
  const POOFS = [poofPotty, poofPaper, poofSpray, poofBoss];
  function poof(x, y, enemyKind) { (POOFS[enemyKind] || poofPotty)(x, y); }

  // ------------------------------------------------------------ explosion and rings
  function ring(x, y, radius) {
    ringAt(x, y, radius, 0xfff3c4, clamp(radius * 0.13, 0.12, 0.34), 0.38);
  }
  function sparks(x, y, radius) {
    for (let i = count(26); i > 0; i--) {
      const a = R(0, TAU), v = R(3, 6) * radius;
      begin(x + Math.cos(a) * 0.3, y + Math.sin(a) * 0.3, R(0.85, 1.1), R(0.25, 0.6), 1, STRETCH);
      size3(R(0.3, 0.45), 0.11, 0.11); vel(Math.cos(a) * v, Math.sin(a) * v, 0, 8, 3.5);
      spawn(P.unlit, pick([0xffe14a, 0xffa01f, 0xff6a1f]), 1.3);
    }
  }
  function smoke(x, y, radius) {
    for (let i = count(18); i > 0; i--) {
      const a = R(0, TAU), d = R(0.15, 0.6) * radius;
      puff(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.7, R(0.55, 0.8), Math.cos(a) * radius * 0.9, R(0.6, 2.2), R(0.16, 0.34) * radius, pick([0x5a4d4a, 0x7a6c66, 0x9a8c84]), R(0.8, 1.5), R(0.08, 0.2));
    }
    for (let i = count(10); i > 0; i--) fire(x + R(-0.3, 0.3) * radius, y + R(-0.25, 0.25) * radius, radius);
  }
  function fire(x, y, radius) {
    begin(x, y, R(0.95, 1.2), R(0.3, 0.5), R(0.28, 0.46) * radius);
    vel(R(-1, 1) * radius, R(-0.6, 1.2) * radius, 0, -0.5, 3); S[GROW] = 0.07; S[FADE] = 0.65;
    spawn(P.puff, pick([0xff8a1f, 0xffc21a, 0xff4a12]), 1.5);
  }
  function flashRay(x, y, a, len) {
    begin(x + Math.cos(a) * len * 0.5, y + Math.sin(a) * len * 0.5, 1.15, 0.12, 1, FLASH);
    size3(len, len * 0.14, 0.1); S[RZ] = a;
    spawn(P.unlit, 0xffc81a, 1.15);
  }
  function explosion(x, y, radius = 2) {
    flashBall(x, y, 1.1, radius * 0.8, 0xfff3a0, 1.8, 0.12);
    flashBall(x, y, 1, radius * 1.3, 0xff8a1f, 1.1, 0.12);
    for (let i = 0; i < 8; i++) flashRay(x, y, (i / 8) * TAU + R(-0.2, 0.2), radius * R(0.7, 1.1));
    ring(x, y, radius);
    sparks(x, y, radius);
    smoke(x, y, radius);
  }

  // ------------------------------------------------------------ trails
  function speck(x, y, vx, vy, color, size, ttl, grav) {
    begin(x, y, R(0.6, 0.8), ttl, size, STRETCH);
    vel(vx, vy, 0, grav, 1.2); S[FADE] = 0.6;
    spawn(P.drop, color);
  }
  function wisp(x, y, color, size, ttl) { puff(x, y, 0.6, R(-0.3, 0.3), R(0.2, 0.9), size, color, ttl); }
  function trailExtra(x, y, kind) {
    if (kind === 0) wisp(x, y, 0xc9b27a, R(0.2, 0.34), 0.45);
    else if (kind === 1) bubble(x, y, 0.8, R(0.18, 0.3), 0xeafff6, 0.45, 0.5);
    else if (kind === 3) chunk(P.rock, x, y, R(-1, 1), R(-0.5, 1), PAL.hurlChunk, 0.15, 0.6);
    else if (kind === 4) wisp(x, y, 0x8a7350, R(0.3, 0.45), 0.55);
    else if (kind === 5) wisp(x, y, 0xa9c43a, R(0.28, 0.46), 0.7);
  }
  // Called every sim step per flying terd. A golden-ratio phase thins it to about a third without
  // always picking the same projectile when several share the counter.
  function speedLine(x, y, vx, vy, k) {
    const speed = Math.hypot(vx, vy);
    if (speed < 5) return;
    const ux = vx / speed, uy = vy / speed, off = R(-0.34, 0.34) * k, len = Math.min(1.7, speed * 0.09) * R(0.7, 1.1);
    begin(x - ux * (len * 0.5 + 0.3 * k) - uy * off, y - uy * (len * 0.5 + 0.3 * k) + ux * off, 0.55, 0.16, 1);
    size3(len * 0.8, 0.04, 0.02); S[RZ] = Math.atan2(uy, ux); S[FADE] = 0.8;
    spawn(P.unlit, 0xffffff, 1.3);
  }
  function trail(x, y, vx, vy, kind) {
    trailPhase = (trailPhase + 0.6180339887) % 1;
    if (trailPhase > 0.34 * (0.5 + 0.5 * q)) return;
    const k = KIND_SIZE[kind], px = x - vx * 0.022 + R(-0.12, 0.12) * k, py = y - vy * 0.022 + R(-0.12, 0.12) * k;
    speck(px, py, vx * 0.08, vy * 0.08 - R(0, 1), rng() < 0.3 ? GOO_LIGHT[kind] : GOO[kind], R(0.14, 0.25) * k, R(0.3, 0.55), kind === 5 ? 2 : 7);
    if (rng() < 0.45) trailExtra(px, py, kind);
    if (kind < 6 && rng() < 0.7) speedLine(x, y, vx, vy, k);
  }

  // ------------------------------------------------------------ acid
  function acidPool(x, y, radius, duration) {
    const n = count(14);
    for (let i = 0; i < n; i++) {
      const u = n > 1 ? (i / (n - 1)) * 2 - 1 : 0;
      begin(x + u * radius * 0.85 + R(-0.15, 0.15), y, R(0.45, 1), duration, 1, POOL);
      const w = R(0.55, 0.95) * (1.2 - 0.4 * Math.abs(u)) * clamp(radius / 1.4, 0.6, 1.4);
      size3(w, w * 0.34, w * 0.8); S[A] = R(0, TAU); S[GROW] = 0.25; S[FADE] = 0.18;
      spawn(P.drop, i % 3 === 0 ? 0xc8ff3a : 0x86d414);
    }
  }
  function acid(x, y, radius = 1.5, duration = 3) {
    let zone = zones[0];
    for (const z of zones) if (z.left < zone.left) zone = z;
    zone.left = duration; zone.x = x; zone.y = y < 0.6 ? 0.06 : y - 0.15; zone.r = radius; zone.acc = 0;
    acidPool(x, zone.y, radius, duration);
    for (let i = count(14); i > 0; i--) droplet(x, zone.y + 0.15, 0.9, R(0.35, 2.8), R(2, 6), R(0.14, 0.3), pick([0x93cc2c, 0xd4ff5a]), R(0.5, 0.8));
  }
  function acidFizz(zone, dt) {
    zone.left -= dt; zone.acc += dt * 16 * q;
    while (zone.acc >= 1) {
      zone.acc -= 1;
      const bx = zone.x + R(-0.85, 0.85) * zone.r;
      bubble(bx, zone.y + R(0.05, 0.2), R(0.95, 1.1), R(0.2, 0.46), rng() < 0.4 ? 0xb6f000 : 0x4fae00, R(0.35, 0.9), R(0.6, 1.5));
      if (rng() < 0.12) wisp(bx, zone.y + 0.3, 0xc3e85a, R(0.25, 0.45), 0.8);
    }
  }

  // ------------------------------------------------------------ dust and confetti
  function dust(x, y, strength = 0.5) {
    const s = clamp(strength);
    for (let i = count(4 + 6 * s); i > 0; i--) {
      const side = i % 2 ? 1 : -1;
      puff(x + R(-0.2, 0.2), y + R(0, 0.15), R(0.6, 0.9), side * R(0.6, 2.4) * (0.6 + s), R(0, 0.9), R(0.28, 0.5) * (0.7 + 0.7 * s), pick([0xe4d3ac, 0xd3bd92, 0xf1e6c8]), R(0.4, 0.8));
    }
  }
  function confetti(x, y) {
    for (let i = count(46); i > 0; i--) {
      const a = R(0.35, 2.8), v = R(3, 10);
      begin(x, y, R(0.6, 1.1), R(1.8, 2.8), 1, FLUTTER);
      size3(R(0.2, 0.3), R(0.12, 0.2), 0.03); vel(Math.cos(a) * v, Math.sin(a) * v, R(-0.5, 1), 9, 1.6); spin(10);
      S[A] = R(4, 9); S[B] = R(0.9, 1.8);
      spawn(P.unlit, CONFETTI[i % CONFETTI.length]);
    }
  }

  // ------------------------------------------------------------ integration
  const SCALE = new Float32Array(3);
  function integrate(d, o, dt) {
    const keep = Math.max(0, 1 - d[o + DRAG] * dt);
    d[o + VX] *= keep; d[o + VZ] *= keep;
    d[o + VY] = d[o + VY] * keep - d[o + GRAV] * dt;
    d[o + X] += d[o + VX] * dt; d[o + Y] += d[o + VY] * dt; d[o + Z] += d[o + VZ] * dt;
    d[o + RX] += d[o + WX] * dt; d[o + RY] += d[o + WY] * dt; d[o + RZ] += d[o + WZ] * dt;
  }
  function envelope(d, o) {
    const age = d[o + AGE], ttl = d[o + TTL], grow = d[o + GROW], fade = d[o + FADE] * ttl;
    let e = age < grow ? easeOutBack(age / grow) * 0.6 + 0.4 : 1;
    if (ttl - age < fade) e *= (ttl - age) / fade;
    return e;
  }
  function stretchStep(d, o, dt, isDrop) {
    integrate(d, o, dt);
    if (isDrop && d[o + Y] < d[o + SY] * 0.25 && d[o + VY] < 0) {   // goo lands and flattens
      d[o + MODE] = FLAT; d[o + Y] = 0.03; d[o + RZ] = 0;
      return;
    }
    const vx = d[o + VX], vy = d[o + VY], k = 1 + Math.min(Math.hypot(vx, vy) * 0.075, 0.9);
    d[o + RZ] = Math.atan2(vy, vx);
    SCALE[0] *= k; SCALE[1] /= Math.sqrt(k); SCALE[2] /= Math.sqrt(k);
  }
  function bounceStep(d, o, dt) {
    integrate(d, o, dt);
    const half = Math.min(d[o + SX], d[o + SY]) * 0.4;
    if (d[o + Y] >= half || d[o + VY] >= 0) return;
    d[o + Y] = half;
    if (d[o + A] === 0) { d[o + A] = 1; d[o + VY] *= -0.36; d[o + VX] *= 0.6; d[o + WZ] *= 0.5; return; }
    d[o + VY] = 0; d[o + GRAV] = 0; d[o + DRAG] = 6; d[o + WX] = d[o + WY] = d[o + WZ] = 0;
  }
  function flutterStep(d, o, dt) {
    integrate(d, o, dt);
    if (d[o + VY] < -d[o + B]) d[o + VY] = -d[o + B];
    if (d[o + Y] < 0.04) { d[o + Y] = 0.04; d[o + VX] = d[o + VY] = d[o + WX] = d[o + WY] = d[o + WZ] = 0; d[o + RX] = -1.3; return; }
    d[o + X] += Math.sin(d[o + AGE] * d[o + A] + d[o + B] * 20) * 1.1 * dt;
  }
  // Ring segments are placed parametrically; VZ holds the vertical squash (water rings lie flattened).
  function ringPose(d, o) {
    const k = d[o + AGE] / d[o + TTL], a = d[o + A], squash = d[o + VZ], r = d[o + B] * (0.15 + 0.85 * easeOutCubic(k));
    const ca = Math.cos(a), sa = Math.sin(a);
    _p.set(d[o + X] + ca * r, d[o + Y] + sa * r * squash, d[o + Z]);
    _qt.setFromEuler(_e.set(0, 0, Math.atan2(ca * squash, -sa)));
    _s.set(d[o + SX] * r * Math.hypot(sa, ca * squash), d[o + SY] * (1 - k * k), d[o + SZ]);
  }
  function popBubble(d, o, color) {
    const x = d[o + X], y = d[o + Y], size = d[o + SX];
    for (let i = 0; i < 3; i++) {
      const a = R(0, TAU);
      begin(x + Math.cos(a) * size * 0.4, y + Math.sin(a) * size * 0.4, d[o + Z], 0.16, size * 0.2, STRETCH);
      vel(Math.cos(a) * 2, Math.sin(a) * 2, 0, 4, 3); S[FADE] = 0.8;
      spawn(P.drop, color);
    }
  }
  function flashScale(d, o) {
    const k = d[o + AGE] / d[o + TTL];
    const e = k < 0.45 ? 0.5 + 0.5 * easeOutCubic(k / 0.45) : 1 - Math.pow((k - 0.45) / 0.55, 2);
    SCALE[0] *= e; SCALE[1] *= e; SCALE[2] *= e;
  }
  function move(pool, o, dt) {
    const d = pool.d, mode = d[o + MODE];
    if (mode === FLASH) { integrate(d, o, dt); flashScale(d, o); return; }
    const e = envelope(d, o);
    SCALE[0] *= e; SCALE[1] *= e; SCALE[2] *= e;
    if (mode === BALL) integrate(d, o, dt);
    else if (mode === STRETCH) stretchStep(d, o, dt, pool === P.drop);
    else if (mode === BOUNCE) bounceStep(d, o, dt);
    else if (mode === FLUTTER) flutterStep(d, o, dt);
    else if (mode === FLAT) { SCALE[0] *= 1.5; SCALE[1] *= 0.3; SCALE[2] *= 1.5; }
    else if (mode === BUBBLE) { integrate(d, o, dt); d[o + X] += Math.sin(d[o + AGE] * 7 + d[o + A]) * 0.35 * dt; }
    else if (mode === POOL) { const w = Math.sin(d[o + AGE] * 7 + d[o + A]); SCALE[0] *= 1 + w * 0.08; SCALE[1] *= 1 + w * 0.3; }
  }
  function pose(pool, o, dt) {
    const d = pool.d;
    if (d[o + MODE] === RING) { ringPose(d, o); return; }
    SCALE[0] = d[o + SX]; SCALE[1] = d[o + SY]; SCALE[2] = d[o + SZ];
    move(pool, o, dt);
    _p.set(d[o + X], d[o + Y], d[o + Z]);
    _qt.setFromEuler(_e.set(d[o + RX], d[o + RY], d[o + RZ]));
    if (pool === P.bubble) _qt.identity();
    _s.set(SCALE[0], SCALE[1], SCALE[2]);
  }
  function stepParticle(pool, i, dt) {
    const d = pool.d, o = i * STRIDE;
    d[o + AGE] += dt;
    if (d[o + AGE] < 0) { pool.im.setMatrixAt(i, _m.makeScale(0, 0, 0)); return; }
    if (d[o + AGE] >= d[o + TTL]) {
      d[o + TTL] = 0; pool.live--;
      pool.im.setMatrixAt(i, _m.makeScale(0, 0, 0));
      if (pool === P.bubble) { pool.im.getColorAt(i, _c); popBubble(d, o, _c.getHex()); }
      return;
    }
    pose(pool, o, dt);
    pool.im.setMatrixAt(i, _m.compose(_p, _qt, _s));
  }
  function stepPool(pool, dt) {
    if (pool.live === 0) { pool.im.visible = false; return; }
    for (let i = 0; i < pool.n; i++) if (pool.d[i * STRIDE + TTL] > 0) stepParticle(pool, i, dt);
    pool.im.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------------------ lifecycle
  function update(dt) {
    for (let i = 0; i < MAX_ZONES; i++) if (zones[i].left > 0) acidFizz(zones[i], dt);
    // bubbles step first so the specks they pop into are integrated in the same frame
    stepPool(P.bubble, dt);
    for (let i = 0; i < pools.length; i++) if (pools[i] !== P.bubble) stepPool(pools[i], dt);
    sweepStains();
  }
  function clearInstanced(im, n) {
    _m.makeScale(0, 0, 0);
    for (let i = 0; i < n; i++) im.setMatrixAt(i, _m);
    im.instanceMatrix.needsUpdate = true; im.visible = false;
  }
  function clear() {
    for (const pool of pools) { pool.d.fill(0); pool.live = 0; pool.next = 0; clearInstanced(pool.im, pool.n); }
    clearInstanced(ground.im, MAX_GROUND); ground.next = 0; ground.used = 0;
    for (const rec of stains) release(rec);
    for (const zone of zones) zone.left = 0;
    rng = makeRng(SEED); trailPhase = 0; seq = 0;
  }
  function setQuality(level) { q = QUALITY[level] ?? 1; }
  function dispose() {
    clear();
    for (const im of [...pools.map((p) => p.im), ground.im]) { scene.remove(im); im.dispose(); }
    for (const g of Object.values(geos)) g.dispose();
    for (const m of [...Object.values(mats), ...stainMats.values()]) m.dispose();
    for (const t of [bubbleMap, ...stainMaps]) t.dispose();
    stainGeo.dispose(); stainMats.clear();
  }

  return { setGround(fn) { solid = fn; }, splat, stain, debris, poof, explosion, ring, trail, acid, dust, confetti, update, clear, setQuality, dispose };
}
