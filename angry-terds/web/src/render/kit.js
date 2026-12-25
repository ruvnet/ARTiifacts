// Art kit: the shared look of Angry Terds. Palette, clay materials, cached geometry, fused vertex-colored
// meshes (few draw calls), a face system (eyes, lids, brows, mouth with expressions) and small math helpers.
// Everything here works on both backends of THREE.WebGPURenderer (WebGPU and WebGL2): no custom shaders.
import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export { THREE };

// ---------------------------------------------------------------- seeded randomness (never Math.random)
export function makeRng(seed) {
  let a = seed >>> 0;
  const f = () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.range = (lo, hi) => lo + (hi - lo) * f();
  f.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * f());
  f.pick = (arr) => arr[Math.floor(f() * arr.length)];
  f.sign = () => (f() < 0.5 ? -1 : 1);
  return f;
}
export const rng = makeRng(0x7E2D5);

// ---------------------------------------------------------------- math
export const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
// Frame-rate independent smoothing toward a target. lambda about 8 is soft, 20 is snappy.
export const damp = (a, b, lambda, dt) => a + (b - a) * (1 - Math.exp(-lambda * dt));
export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
export const easeInOutSine = (t) => 0.5 - 0.5 * Math.cos(Math.PI * t);
export const easeOutBack = (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
export const easeOutElastic = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (2 * Math.PI / 3)) + 1);
// 0 -> 1 -> 0 bump over t in 0..1
export const bump = (t) => Math.sin(Math.PI * clamp(t));

// ---------------------------------------------------------------- palette
export const PAL = {
  ink: 0x2b1a0e, white: 0xffffff, eyeWhite: 0xfbfbf2, blush: 0xff9aa8,
  turd: 0x6b3f1d, turdDark: 0x4a2a12, turdLight: 0x93602f,
  mustard: 0xd9a521, mustardDark: 0xa8780f, mustardLight: 0xf0c64a,
  hurl: 0x9bd430, hurlDark: 0x6fa018, hurlChunk: 0xff9a3c, hurlChunk2: 0xfff07a,
  spit: 0xcfeee0, spitDeep: 0x8fd6c2,
  dung: 0x4d3a22, dungDark: 0x33261a, straw: 0xd9c27a,
  cowpie: 0x5f4a22, cowpieLight: 0x80672f,
  porcelain: 0xf4f7fb, porcelainShade: 0xcfd8e6, aqua: 0x27c4d9, aquaDark: 0x1493a6,
  soap: 0xff8fb3, soapDeep: 0xe0608f, bubble: 0xdff6ff,
  tp: 0xfffaf0, tpShade: 0xe9dfcc, tpCore: 0xc9a27a,
  spray: 0x3fb8ff, sprayDark: 0x1f7fd1, sprayCap: 0xffd23f,
  danger: 0xe5443b, plunger: 0xd8392f, plungerDark: 0x9c241c,
  wood: 0xc98a4b, woodDark: 0x8c5a2b, woodLight: 0xe2ab6e,
  glass: 0x9fe3ff, glassEdge: 0xe8fbff,
  stone: 0x9aa3ad, stoneDark: 0x6e7781, stoneLight: 0xbcc5ce,
  grass: 0x6cc24a, grassDark: 0x3f8f2f, grassLight: 0x9be06a, dirt: 0x8a5a33, dirtDark: 0x5e3b20,
  monkey: 0x9a5b2c, monkeyFace: 0xf0c9a0, llama: 0xf3e6cf, llamaDark: 0xcbb38f,
  hippo: 0x9a86b8, hippoBelly: 0xd9c9ea, cat: 0xff9d3c, catStripe: 0xd9701a, catBelly: 0xffe2bd,
  elephant: 0x8fa3b8, elephantEar: 0xe7a7b6, cow: 0xfafafa, cowSpot: 0x2f2a28, cowNose: 0xffb3c1
};

// Colors per terd kind (0..7), shared by creatures.js and vfx.js so splats match their terd.
export const TERD_LOOK = [
  { base: PAL.turd, dark: PAL.turdDark, light: PAL.turdLight, splat: 0x6b3f1d },       // 0 turd
  { base: PAL.spit, dark: PAL.spitDeep, light: 0xffffff, splat: 0xbfe9d8 },            // 1 spit
  { base: PAL.mustard, dark: PAL.mustardDark, light: PAL.mustardLight, splat: 0xc9951a }, // 2 squirt
  { base: PAL.hurl, dark: PAL.hurlDark, light: 0xc8f060, splat: 0x93cc2c },            // 3 hurl
  { base: PAL.dung, dark: PAL.dungDark, light: 0x6b5232, splat: 0x4d3a22 },            // 4 boulder
  { base: PAL.cowpie, dark: 0x3f3116, light: PAL.cowpieLight, splat: 0x5f4a22 },       // 5 cowpie
  { base: PAL.spit, dark: PAL.spitDeep, light: 0xffffff, splat: 0xbfe9d8 },            // 6 spit glob
  { base: PAL.mustard, dark: PAL.mustardDark, light: PAL.mustardLight, splat: 0xc9951a }  // 7 droplet
];

const _c = new THREE.Color();
export const hex = (color) => '#' + _c.set(color).getHexString();
// k > 0 lightens toward white, k < 0 darkens toward black. Returns a hex number.
export function shade(color, k) {
  _c.set(color);
  if (k >= 0) _c.lerp(new THREE.Color(0xffffff), k); else _c.multiplyScalar(1 + k);
  return _c.getHex();
}

// ---------------------------------------------------------------- materials (cached, shared)
const matCache = new Map();
export function clay(color, { rough = 0.62, metal = 0, emissive = 0x000000, flat = false, side = THREE.FrontSide, unique = false } = {}) {
  const key = `c${color}|${rough}|${metal}|${emissive}|${flat}|${side}`;
  if (!unique && matCache.has(key)) return matCache.get(key);
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, emissive, flatShading: flat, side });
  if (!unique) matCache.set(key, m);
  return m;
}
// Wet, shiny version for terds, spit and eyes.
export const gloss = (color, opts = {}) => clay(color, { rough: 0.2, ...opts });
export function glassy(color = PAL.glass, opacity = 0.45, { unique = false } = {}) {
  const key = `g${color}|${opacity}`;
  if (!unique && matCache.has(key)) return matCache.get(key);
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.08, metalness: 0, transparent: true, opacity, depthWrite: false });
  if (!unique) matCache.set(key, m);
  return m;
}
// Unlit color, for glints, decals and particles.
export function flat(color, { opacity = 1, additive = false, depthWrite = true, side = THREE.FrontSide, unique = false, map = null } = {}) {
  const key = `f${color}|${opacity}|${additive}|${depthWrite}|${side}|${map ? map.uuid : ''}`;
  if (!unique && matCache.has(key)) return matCache.get(key);
  const m = new THREE.MeshBasicMaterial({ color, transparent: opacity < 1 || additive || !!map, opacity, depthWrite, side, map });
  if (additive) m.blending = THREE.AdditiveBlending;
  if (!unique) matCache.set(key, m);
  return m;
}
// Vertex-colored clay for fused meshes: one material, one draw call per rigid part.
export const clayVC = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0 });
export const glossVC = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.2, metalness: 0 });
export const matteVC = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });

// ---------------------------------------------------------------- geometry (cached, shared; never mutate)
const geoCache = new Map();
const cached = (key, make) => { let g = geoCache.get(key); if (!g) { g = make(); geoCache.set(key, g); } return g; };
export const G = {
  sphere: (r = 1, ws = 20, hs = 14) => cached(`s${r}|${ws}|${hs}`, () => new THREE.SphereGeometry(r, ws, hs)),
  // upper half of a sphere (dome), open at the equator
  dome: (r = 1, ws = 20, hs = 8) => cached(`d${r}|${ws}|${hs}`, () => new THREE.SphereGeometry(r, ws, hs, 0, Math.PI * 2, 0, Math.PI / 2)),
  box: (w = 1, h = 1, d = 1) => cached(`b${w}|${h}|${d}`, () => new THREE.BoxGeometry(w, h, d)),
  rbox: (w = 1, h = 1, d = 1, radius = 0.08, seg = 3) => cached(`r${w}|${h}|${d}|${radius}|${seg}`, () => new RoundedBoxGeometry(w, h, d, seg, Math.min(radius, w / 2, h / 2, d / 2))),
  cyl: (rt = 1, rb = 1, h = 1, seg = 18) => cached(`y${rt}|${rb}|${h}|${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg)),
  cone: (r = 1, h = 1, seg = 16) => cached(`o${r}|${h}|${seg}`, () => new THREE.ConeGeometry(r, h, seg)),
  capsule: (r = 0.1, len = 0.5, cap = 6, seg = 12) => cached(`p${r}|${len}|${cap}|${seg}`, () => new THREE.CapsuleGeometry(r, len, cap, seg)),
  // capsule whose pivot is the center of its top cap and which hangs down -Y: rotate at the shoulder, not the middle
  limb: (r = 0.1, len = 0.5) => cached(`l${r}|${len}`, () => new THREE.CapsuleGeometry(r, len, 6, 12).translate(0, -len / 2, 0)),
  torus: (R = 1, tube = 0.1, rs = 8, ts = 24, arc = Math.PI * 2) => cached(`t${R}|${tube}|${rs}|${ts}|${arc}`, () => new THREE.TorusGeometry(R, tube, rs, ts, arc)),
  plane: (w = 1, h = 1) => cached(`q${w}|${h}`, () => new THREE.PlaneGeometry(w, h)),
  circle: (r = 1, seg = 24) => cached(`i${r}|${seg}`, () => new THREE.CircleGeometry(r, seg))
};

function place(obj, t) {
  if (!t) return obj;
  obj.position.set(t.x || 0, t.y || 0, t.z || 0);
  obj.rotation.set(t.rx || 0, t.ry || 0, t.rz || 0);
  const s = t.s == null ? 1 : t.s;
  obj.scale.set((t.sx == null ? 1 : t.sx) * s, (t.sy == null ? 1 : t.sy) * s, (t.sz == null ? 1 : t.sz) * s);
  return obj;
}

// One mesh with transform shorthand: mesh(G.sphere(0.5), clay(PAL.turd), { y: 1, sx: 1.2, cast: true })
export function mesh(geo, mat, t = {}) {
  const m = new THREE.Mesh(geo, mat);
  place(m, t);
  m.castShadow = t.cast !== false;
  m.receiveShadow = !!t.receive;
  return m;
}

const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
// A transformed, vertex-colored copy of a geometry, ready for fuse(). Accepts the same transform shorthand.
export function part(geo, color, t = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
  const n = g.attributes.position.count;
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  if (!g.attributes.normal) g.computeVertexNormals();
  const s = t.s == null ? 1 : t.s;
  _p.set(t.x || 0, t.y || 0, t.z || 0);
  _q.setFromEuler(_e.set(t.rx || 0, t.ry || 0, t.rz || 0));
  _s.set((t.sx == null ? 1 : t.sx) * s, (t.sy == null ? 1 : t.sy) * s, (t.sz == null ? 1 : t.sz) * s);
  g.applyMatrix4(_m4.compose(_p, _q, _s));
  _c.set(color);
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
// Merge parts into one mesh (one draw call). Use for everything rigid within a character or prop.
export function fuse(parts, material = clayVC, { cast = true, receive = false } = {}) {
  const geo = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  geo.computeBoundingSphere();
  const m = new THREE.Mesh(geo, material);
  m.castShadow = cast;
  m.receiveShadow = receive;
  return m;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _down = new THREE.Vector3(0, -1, 0);
// Point a G.limb(r, 1) style mesh (unit length, hanging down -Y from its pivot) from A to B, stretching to fit.
// Used for stretchy arms, trunks and the slingshot elastic. Allocation-free.
export function stretchBetween(obj, ax, ay, az, bx, by, bz, thickness = 1) {
  _a.set(ax, ay, az); _b.set(bx, by, bz).sub(_a);
  const len = Math.max(1e-4, _b.length());
  obj.position.copy(_a);
  obj.quaternion.setFromUnitVectors(_down, _b.multiplyScalar(1 / len));
  obj.scale.set(thickness, len, thickness);
  return len;
}

// ---------------------------------------------------------------- canvas textures
export function canvasTex(w, h, draw, { repeat = null, srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

// ---------------------------------------------------------------- faces
// Expression targets. anger > 0 pulls inner brow ends down (furious), < 0 lifts them (worried).
// lid 0 = wide open, 1 = shut. curve +1 smile, -1 frown. open 0..1 mouth opening. pupil scales pupil size.
export const EXPR = {
  neutral: { anger: 0.0, browY: 0.10, lid: 0.15, pupil: 1.0, curve: 0.3, open: 0.0, teeth: 0, spin: 0, shake: 0 },
  angry: { anger: 0.55, browY: -0.12, lid: 0.3, pupil: 1.0, curve: -0.85, open: 0.0, teeth: 0, spin: 0, shake: 0 },
  effort: { anger: 0.7, browY: -0.2, lid: 0.5, pupil: 0.9, curve: -0.3, open: 0.5, teeth: 1, spin: 0, shake: 0 },
  ouch: { anger: -0.25, browY: 0.5, lid: 0.0, pupil: 0.55, curve: -0.2, open: 1.0, teeth: 0, spin: 0, shake: 0 },
  dizzy: { anger: -0.1, browY: 0.25, lid: 0.22, pupil: 0.75, curve: 0.1, open: 0.5, teeth: 0, spin: 1, shake: 0 },
  fear: { anger: -0.6, browY: 0.55, lid: 0.0, pupil: 0.5, curve: -0.5, open: 0.75, teeth: 0, spin: 0, shake: 1 },
  smug: { anger: 0.15, browY: 0.18, lid: 0.55, pupil: 1.0, curve: 0.8, open: 0.0, teeth: 0, spin: 0, shake: 0 },
  happy: { anger: -0.15, browY: 0.4, lid: 0.1, pupil: 1.05, curve: 1.0, open: 0.6, teeth: 0, spin: 0, shake: 0 },
  sad: { anger: -0.55, browY: 0.12, lid: 0.4, pupil: 1.0, curve: -1.0, open: 0.0, teeth: 0, spin: 0, shake: 0 }
};

let faceSeed = 1;
// A face in the local XY plane looking along +Z. Put its group on the front surface of a body
// (for an animal whose forward is +X, rotate the face group +90 degrees about Y).
// Sizes are in world units. About 8 draw calls, none cast shadows.
//   eyeR: eye radius, gap: distance between eye centers, lidColor: skin color of the eyelids,
//   browColor / browW: eyebrow color and length (browW 0 removes brows), mouthW: mouth width (0 removes the mouth),
//   mouthY: mouth center below the eye line (negative), expression: starting expression name.
export function makeFace({ eyeR = 0.11, gap = 0.27, lidColor = PAL.turd, browColor = PAL.ink, browW = null, mouthW = 0.2, mouthY = null, mouthColor = PAL.ink, expression = 'neutral' } = {}) {
  const group = new THREE.Group();
  const half = gap / 2;
  const flatZ = 0.62; // eyes are flattened spheres so they sit on a surface instead of bulging
  const bw = browW == null ? eyeR * 2.1 : browW;
  const my = mouthY == null ? -eyeR * 2.0 : mouthY;

  const whites = fuse([
    part(G.sphere(eyeR, 18, 12), PAL.eyeWhite, { x: -half, sz: flatZ }),
    part(G.sphere(eyeR, 18, 12), PAL.eyeWhite, { x: half, sz: flatZ })
  ], glossVC, { cast: false });
  group.add(whites);

  // Pupil and glint are one fused mesh per eye, scaled about its own center so small (scared) pupils stay on the surface.
  const pr = eyeR * 0.5;
  const pz = eyeR * flatZ * 0.9;
  const pupilGeo = () => [
    part(G.sphere(pr, 12, 8), PAL.ink, { sz: 0.35 }),
    part(G.sphere(pr * 0.34, 8, 6), 0xffffff, { x: pr * 0.36, y: pr * 0.4, z: pr * 0.3, sz: 0.4 })
  ];
  const pupilL = fuse(pupilGeo(), glossVC, { cast: false });
  const pupilR = new THREE.Mesh(pupilL.geometry, glossVC);
  pupilR.castShadow = false;
  group.add(pupilL, pupilR);

  // Both lids are one mesh pivoting about the line through the eye centers.
  const lidR = eyeR * 1.09;
  const lids = fuse([
    part(G.dome(lidR, 18, 8), lidColor, { x: -half, sz: flatZ * 1.04 }),
    part(G.dome(lidR, 18, 8), lidColor, { x: half, sz: flatZ * 1.04 })
  ], clayVC, { cast: false });
  group.add(lids);

  let browL = null, browR = null;
  if (bw > 0) {
    const bgeo = G.capsule(eyeR * 0.2, bw * 0.72, 4, 8);
    const bmat = clay(browColor, { rough: 0.8 });
    browL = mesh(bgeo, bmat, { cast: false }); browR = mesh(bgeo, bmat, { cast: false });
    group.add(browL, browR);
  }

  let lip = null, hole = null, teeth = null;
  if (mouthW > 0) {
    const mmat = clay(mouthColor, { rough: 0.7 });
    // lower half ring: a smile at scale.y = 1, a frown at scale.y = -1
    lip = mesh(G.torus(mouthW / 2, eyeR * 0.13, 6, 16, Math.PI), mmat, { cast: false });
    lip.rotation.z = Math.PI;
    lip.position.set(0, my, eyeR * 0.2);
    hole = mesh(G.sphere(mouthW / 2, 14, 10), clay(0x3a0f12, { rough: 0.9 }), { cast: false });
    hole.position.set(0, my, eyeR * 0.05);
    teeth = mesh(G.rbox(mouthW * 0.72, eyeR * 0.42, eyeR * 0.12, eyeR * 0.05, 2), clay(0xffffff, { rough: 0.35 }), { cast: false });
    teeth.position.set(0, my + eyeR * 0.08, eyeR * 0.28);
    group.add(lip, hole, teeth);
  }

  const cur = { ...EXPR[expression] };
  let target = EXPR[expression];
  let lookX = 0, lookY = 0, lookTX = 0, lookTY = 0;
  const myRng = makeRng(0xFACE + faceSeed++ * 7919);
  let blinkIn = myRng.range(0.8, 3.5), blinkT = 0;
  let phase = myRng.range(0, 6.28);

  function apply(t) {
    const lidClose = clamp(cur.lid + (blinkT > 0 ? bump(1 - blinkT / 0.13) : 0));
    // -1.3 rad tucks the lid up and back (open), 0 covers the top half, +1.42 shuts the eye
    lids.rotation.x = lidClose < 0.5 ? lerp(-1.3, 0, lidClose * 2) : lerp(0, 1.42, (lidClose - 0.5) * 2);
    const range = eyeR * 0.36;
    let px = lookX * range, py = lookY * range;
    if (cur.spin > 0.01) { px += Math.cos(t * 9 + phase) * range * 0.8 * cur.spin; py += Math.sin(t * 9 + phase) * range * 0.8 * cur.spin; }
    if (cur.shake > 0.01) { px += Math.sin(t * 47 + phase) * eyeR * 0.05 * cur.shake; py += Math.cos(t * 53 + phase) * eyeR * 0.05 * cur.shake; }
    pupilL.position.set(-half + px, py, pz); pupilR.position.set(half + px, py, pz);
    pupilL.scale.setScalar(cur.pupil); pupilR.scale.setScalar(cur.pupil);
    if (browL) {
      const by = eyeR * (1.28 + cur.browY * 0.55);
      const bz = eyeR * 0.72;
      browL.position.set(-half, by, bz); browR.position.set(half, by, bz);
      browL.rotation.z = Math.PI / 2 - cur.anger * 0.75;
      browR.rotation.z = Math.PI / 2 + cur.anger * 0.75;
    }
    if (lip) {
      const open = clamp(cur.open);
      const curve = Math.abs(cur.curve) < 0.1 ? (cur.curve < 0 ? -0.1 : 0.1) : cur.curve;
      lip.scale.set(1, curve * 0.75, 1);
      lip.visible = open < 0.3;
      hole.visible = open >= 0.08;
      hole.scale.set(1 - 0.25 * open, 0.2 + 0.85 * open, 0.22);
      teeth.visible = cur.teeth > 0.5 && open >= 0.08;
      if (cur.shake > 0.01) hole.scale.y *= 1 + Math.sin(t * 31 + phase) * 0.12;
    }
  }
  apply(0);

  return {
    group, whites, pupilL, pupilR, lids, browL, browR, cur,
    // Smoothly move to a named expression. instant = true snaps.
    set(name, instant = false) {
      target = EXPR[name] || EXPR.neutral;
      if (instant) Object.assign(cur, target);
    },
    // Aim the pupils. x and y in -1..1 (right, up).
    look(x, y) { lookTX = clamp(x, -1, 1); lookTY = clamp(y, -1, 1); },
    blink() { blinkT = 0.13; },
    update(dt, t) {
      const k = 1 - Math.exp(-16 * dt);
      cur.anger += (target.anger - cur.anger) * k; cur.browY += (target.browY - cur.browY) * k;
      cur.lid += (target.lid - cur.lid) * k; cur.pupil += (target.pupil - cur.pupil) * k;
      cur.curve += (target.curve - cur.curve) * k; cur.open += (target.open - cur.open) * k;
      cur.teeth = target.teeth; cur.spin += (target.spin - cur.spin) * k; cur.shake += (target.shake - cur.shake) * k;
      lookX += (lookTX - lookX) * k; lookY += (lookTY - lookY) * k;
      if (blinkT > 0) blinkT = Math.max(0, blinkT - dt);
      else { blinkIn -= dt; if (blinkIn <= 0) { blinkT = 0.13; blinkIn = myRng.range(1.6, 4.5); } }
      apply(t);
    }
  };
}

// ---------------------------------------------------------------- misc
export function setShadows(obj, cast = true, receive = false) {
  obj.traverse((o) => { if (o.isMesh) { o.castShadow = cast; o.receiveShadow = receive; } });
  return obj;
}
// Geometry and materials from this kit are shared and cached, so only per-instance resources get disposed.
export function disposeOwned(list) {
  for (const r of list) if (r && typeof r.dispose === 'function') r.dispose();
  list.length = 0;
}
