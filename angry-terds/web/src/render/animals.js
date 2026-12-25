// Animals: the six throwers (0 monkey, 1 llama, 2 boar, 3 raccoon, 4 elephant, 5 cow). Glossy toy proportions:
// big head, small body, stubby limbs. Forward is +X, feet at y = 0. The lead turns the group about Y for a 3/4
// view, so heads rest slightly turned to the camera. They throw by hand: whenever setAim gets a world point the
// reaching limb (the trunk for the elephant) holds the terd there, and as the strength grows the animal rises
// from its seat into a wide throwing stance (back foot planted, front arm pointing along the shot).
// One shared rig drives breathing, stance, one-shots and look-at; each builder only adds its own parts and its
// signature secondary motion.
import { THREE, G, clay, glassy, glossVC, part, fuse, makeFace, makeRng, stretchBetween, clamp, lerp, damp, shade, easeOutCubic, easeOutBack } from './kit.js';

const S = (ws = 14, hs = 9) => G.sphere(1, ws, hs);
const sides = (fn) => [...fn(1), ...fn(-1)];
const HALF_PI = Math.PI / 2;
// Style v2 (docs/style/STYLE.md): glossier and more saturated than the kit's clayVC. Vinyl toy, not dry clay.
const toyVC = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.46, metalness: 0 });
const toy = (color) => clay(color, { rough: 0.46 });
// Colors the kit palette does not have yet (kit request: fold these into PAL).
const COL = {
  monkey: 0x9c4f1c, monkeyDark: 0x4a2208, monkeyFace: 0xf7bd86, monkeyEar: 0xf0a37f,
  red: 0xe2332b, redDark: 0xb3211c, white: 0xfffdf6, tongue: 0xff6f7d, lime: 0xa6e22e,
  llama: 0xfff6e6, llamaShade: 0xf0dfc4, llamaFace: 0xfbeedb, teal: 0x1fb8a8, tealDark: 0x0e7f86, lens: 0x5fc4ff,
  boar: 0x93582a, boarLight: 0xdca66c, boarMane: 0x3a2112, boarSnout: 0xf79aa6, hoof: 0x3a2a22,
  raccoon: 0x8f909c, raccoonBelly: 0xdcd8d0, raccoonDark: 0x2d2a33, raccoonLight: 0xf6f3ec, raccoonRing: 0xc4c1c8,
  elephant: 0x7fa6d6, elephantEar: 0xf08fa8,
  cow: 0xffffff, cowSpot: 0x2b2626, cowNose: 0xff9fb5
};
// Radius of the terd each animal throws (same kind id), so the hand cups it instead of sinking into it.
const TERD_R = [0.30, 0.22, 0.28, 0.28, 0.46, 0.36];

// ---------------------------------------------------------------- shared geometry (one copy per animal kind)
const geoCache = new Map();
function cm(key, makeParts, material = toyVC, cast = true) {
  let g = geoCache.get(key);
  if (!g) { g = fuse(makeParts()).geometry; geoCache.set(key, g); }
  const m = new THREE.Mesh(g, material);
  m.castShadow = cast; m.receiveShadow = false;
  return m;
}
// Unit-length capsule hanging down -Y from its pivot, for stretchBetween (lighter than G.limb).
function limbGeo(r) {
  const key = 'limb' + r;
  let g = geoCache.get(key);
  if (!g) { g = new THREE.CapsuleGeometry(r, 1, 3, 8).translate(0, -0.5, 0); geoCache.set(key, g); }
  return g;
}
const _o = new THREE.Object3D();
// A rigid limb from A to B as a fuse() part.
function limbPart(r, ax, ay, az, bx, by, bz, color) {
  stretchBetween(_o, ax, ay, az, bx, by, bz, 1); _o.updateMatrix();
  return part(limbGeo(r).clone().applyMatrix4(_o.matrix), color);
}
// A short band around a rigid limb at fraction t of the way from A to B (wristbands).
function bandPart(r, h, ax, ay, az, bx, by, bz, t, color) {
  stretchBetween(_o, ax, ay, az, bx, by, bz, 1);
  _o.scale.set(1, 1, 1); _o.position.set(lerp(ax, bx, t), lerp(ay, by, t), lerp(az, bz, t)); _o.updateMatrix();
  return part(G.cyl(r, r, h, 10).clone().applyMatrix4(_o.matrix), color);
}
// The stretchy arm ends in a hand whose +Y points back up the arm, so wristbands can sit on it.
// bands: [[height, color, radius], ...] stacked from the wrist up.
function handMesh(key, palm, color, bands) {
  return cm(key, () => {
    const p = [part(S(10, 6), color, { s: palm }), part(S(6, 4), color, { x: palm * 0.5, y: -palm * 0.15, z: palm * 0.7, s: palm * 0.45 })];
    if (bands) { let y = palm * 0.7; for (const [h, c, r] of bands) { p.push(part(G.cyl(r, r, h, 10), c, { y: y + h / 2 })); y += h; } }
    return p;
  });
}
// A stretchy leg: unit limb with the foot fused to its end. The toes point along the limb's local +X, which is
// up while the animal sits (soles forward) and forward once it stands. fr = [toe to heel, thickness, width].
function legMesh(key, r, legColor, footColor, fr, toe, nails = 0) {
  return cm(key, () => {
    const p = [part(limbGeo(r), legColor, {}), part(S(10, 6), footColor, { x: toe, y: -1, sx: fr[0], sy: fr[1] / 0.3, sz: fr[2] })];
    if (nails) for (const z of [-0.6, 0, 0.6]) p.push(part(S(6, 4), nails, { x: toe + fr[0] * (0.92 - Math.abs(z) * 0.18), y: -1, z: z * fr[2], sx: 0.04, sy: 0.04 / 0.3, sz: 0.04 }));
    return p;
  });
}

// ---------------------------------------------------------------- face helpers
// Kit workaround: makeFace keeps its mouth meshes private and always puts them in the eye plane.
// Animals with muzzles need the mouth on the muzzle, so the mouth meshes are found and re-parented.
function mouthOf(face) {
  const out = { lip: null, hole: null, teeth: null, tongue: null, w: 0 };
  for (const k of face.group.children) {
    if (k === face.whites || k === face.pupilL || k === face.pupilR || k === face.lids || k === face.browL || k === face.browR) continue;
    const type = k.geometry ? k.geometry.type : '';
    if (type === 'TorusGeometry') out.lip = k; else if (type === 'SphereGeometry') out.hole = k; else out.teeth = k;
  }
  return out;
}
function addFace(head, opts, x, y, tilt = 0) {
  const face = makeFace(opts);
  const holder = new THREE.Group();
  holder.position.set(x, y, 0); holder.rotation.z = tilt;
  face.group.rotation.y = HALF_PI;
  // bold brows: the thrower is drawn large and has to read as furious from across the level
  if (face.browL) { face.browL.scale.set(1.65, 1.0, 1.65); face.browR.scale.set(1.65, 1.0, 1.65); }
  holder.add(face.group); head.add(holder);
  return face;
}
function addMouth(head, face, x, y, tilt = 0, scale = 1, tongueColor = 0) {
  const m = mouthOf(face);
  const holder = new THREE.Group(), inner = new THREE.Group();
  holder.position.set(x, y, 0); holder.rotation.z = tilt;
  inner.rotation.y = HALF_PI; inner.scale.setScalar(scale); holder.add(inner); head.add(holder);
  const my = m.lip ? m.lip.position.y : 0;
  for (const k of [m.lip, m.hole, m.teeth]) if (k) { inner.add(k); k.position.y -= my; }
  if (tongueColor && m.hole) {
    // a tongue for the big shouting mouth; it only shows while the mouth is wide open
    m.w = m.hole.geometry.parameters.radius;
    m.tongue = new THREE.Mesh(S(10, 6), clay(tongueColor, { rough: 0.3 }));
    m.tongue.castShadow = false; m.tongue.visible = false;
    inner.add(m.tongue);
  }
  return m;
}

// ---------------------------------------------------------------- bead chains (tails and the trunk): one draw call
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const _d = new THREE.Vector3(), _X = new THREE.Vector3(1, 0, 0), _c = new THREE.Color(), _v = new THREE.Vector3(), _w = new THREE.Vector3();
function makeChain(n, color) {
  const im = new THREE.InstancedMesh(G.sphere(1, 8, 5), toy(0xffffff), n);
  im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  im.castShadow = true; im.receiveShadow = false; im.frustumCulled = false;
  for (let i = 0; i < n; i++) { im.setColorAt(i, _c.set(typeof color === 'function' ? color(i) : color)); im.setMatrixAt(i, _m.identity()); }
  return im;
}
// A tail drawn by integrating a heading: th(u) = th0 + (k1 u + k3 u^3) * curl + sway. Allocation-free.
function curlChain(im, c, t, phase, amp, curl) {
  let x = c.bx, y = c.by;
  const n = c.n;
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    const th = c.th0 + (c.k1 * u + c.k3 * u * u * u) * curl + Math.sin(t * c.f + phase + u * 2.4) * c.sway * u * amp;
    const r = i === n - 1 && c.tuft ? c.tuft : lerp(c.r0, c.r1, u) + (c.bulge ? c.bulge * Math.sin(Math.PI * Math.min(1, u * 1.15)) : 0);
    _m.makeScale(r, r, r).setPosition(x, y, c.bz + Math.sin(t * c.f * 0.7 + phase + u * 3.1) * c.zs * u * amp);
    im.setMatrixAt(i, _m);
    x += Math.cos(th) * c.ds; y += Math.sin(th) * c.ds;
  }
  im.instanceMatrix.needsUpdate = true;
}
// The trunk: the same curl when idle, a sagging curve to a target point when holding, a trumpet when cheering.
function trunkChain(im, c, t, phase, curl, reach, tx, ty, tz, up) {
  const n = c.n, buf = c.buf;
  let x = c.bx, y = c.by;
  const L = Math.sqrt((tx - c.bx) * (tx - c.bx) + (ty - c.by) * (ty - c.by) + tz * tz);
  // a far target gets a gentle sag; a near one makes the trunk bow out and curl back, cradling what it holds
  const near = 1 - Math.min(1, L / 0.9);
  const cx = c.bx + L * 0.5 + 0.42 * near, cy = c.by - L * 0.16 + (ty - c.by) * 0.2 - 0.4 * near, cz = tz * 0.3;
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1), v = 1 - u;
    const idle = c.th0 + (c.k1 * u + c.k3 * u * u * u) * curl + Math.sin(t * c.f + phase + u * 2.4) * c.sway * u;
    const th = lerp(idle, 0.75 + 1.9 * u * u, up);
    const qx = v * v * c.bx + 2 * v * u * cx + u * u * tx, qy = v * v * c.by + 2 * v * u * cy + u * u * ty, qz = 2 * v * u * cz + u * u * tz;
    buf[i * 3] = lerp(x, qx, reach); buf[i * 3 + 1] = lerp(y, qy, reach);
    buf[i * 3 + 2] = lerp(Math.sin(t * c.f * 0.7 + phase + u * 3.1) * c.zs * u, qz, reach);
    x += Math.cos(th) * c.ds; y += Math.sin(th) * c.ds;
  }
  for (let i = 0; i < n; i++) {
    const a = i > 0 ? i - 1 : 0, b = i < n - 1 ? i + 1 : n - 1;
    _d.set(buf[b * 3] - buf[a * 3], buf[b * 3 + 1] - buf[a * 3 + 1], buf[b * 3 + 2] - buf[a * 3 + 2]);
    const gap = _d.length() / (b - a);
    const r = lerp(c.r0, c.r1, i / (n - 1));
    _q.setFromUnitVectors(_X, _d.normalize());
    _p.set(buf[i * 3], buf[i * 3 + 1], buf[i * 3 + 2]);
    _s.set(Math.max(r, gap * 0.85), r, r);
    im.setMatrixAt(i, _m.compose(_p, _q, _s));
  }
  im.instanceMatrix.needsUpdate = true;
}

// ---------------------------------------------------------------- the six builders
// Each returns { root, head, headX, headY, face, mouth, yaw, rise, arm, far, farRest, legs(group), trunk, tick, faceFix }.
function seatedBody(parts, C, B, o) {
  // seat and chest, then a belly patch that pokes just far enough out of the seat to draw a clean oval in front
  parts.push(
    part(S(18, 12), C, { y: o.seatY, sx: o.seatX, sy: o.seatH, sz: o.seatZ }),
    part(S(16, 10), C, { x: 0.02, y: o.chestY, sx: o.chestX, sy: o.chestH, sz: o.chestZ })
  );
  if (B !== C) parts.push(part(S(14, 9), B, { x: o.seatX * 0.42, y: o.seatY + 0.03, sx: o.seatX * 0.67, sy: o.seatH * 0.68, sz: o.seatZ * 0.56 }));
  if (o.bib) parts.push(part(S(12, 8), B, { x: 0.02 + o.chestX * 0.44, y: o.chestY + 0.02, sx: o.chestX * 0.64, sy: o.chestH * 0.62, sz: o.chestZ * 0.5 }));
  // hip bulges that the stretchy legs grow out of
  parts.push(...sides((z) => [part(S(10, 6), C, { x: o.hipX, y: o.hipY + 0.02, z: o.hipZ * z, s: o.hipR })]));
}
// Two stretchy legs, added to the outer group so a planted foot ignores the body's lean.
// Seated: feet stick out in front. Standing: far foot forward, near foot back (a thrower's stance).
function makeLegs(g, key, o, r, legColor, footColor, fr, toe, nails = 0) {
  const legs = [];
  for (const z of [1, -1]) {
    const mesh = legMesh(key, r, legColor, footColor, fr, toe, nails);
    g.add(mesh);
    legs.push({ mesh, hx: o.hipX + 0.04, hy: o.hipY, hz: o.hipZ * z, fx: o.footX, fy: o.footY, fz: o.hipZ * z * 1.02, px: z > 0 ? -o.stance * 0.9 : o.stance, py: fr[1] * 0.9, pz: o.hipZ * z * 1.12 });
  }
  return legs;
}

function buildMonkey() {
  const C = COL.monkey, F = COL.monkeyFace, D = COL.monkeyDark, RED = COL.red, WH = COL.white;
  const root = new THREE.Group();
  const B = { seatY: 0.36, seatX: 0.34, seatH: 0.36, seatZ: 0.36, chestY: 0.64, chestX: 0.26, chestH: 0.27, chestZ: 0.27, hipX: 0.08, hipY: 0.18, hipZ: 0.27, hipR: 0.19, footX: 0.37, footY: 0.14, stance: 0.3 };
  root.add(cm('monkey-body', () => { const p = []; seatedBody(p, C, F, B); return p; }));
  const head = new THREE.Group(); head.position.set(0.04, 0.82, 0);
  const hx = 0.02, hy = 0.27;
  head.add(cm('monkey-head', () => [
    part(S(20, 14), C, { x: hx, y: hy, sx: 0.4, sy: 0.4, sz: 0.42 }),
    part(S(16, 10), F, { x: hx + 0.17, y: hy + 0.02, sx: 0.27, sy: 0.24, sz: 0.33 }),
    part(S(14, 9), F, { x: hx + 0.28, y: hy - 0.15, sx: 0.215, sy: 0.175, sz: 0.275 }),
    part(S(6, 4), D, { x: hx + 0.485, y: hy - 0.085, z: 0.04, s: 0.024 }),
    part(S(6, 4), D, { x: hx + 0.485, y: hy - 0.085, z: -0.04, s: 0.024 }),
    // red terry headband hugging the forehead, its knot at the back, and a spiky tuft above it
    part(G.torus(0.362, 0.052, 6, 22), RED, { x: hx, y: hy + 0.225, rx: HALF_PI, sy: 1.05, sz: 1.75 }),
    part(S(8, 5), COL.redDark, { x: hx - 0.4, y: hy + 0.21, sx: 0.05, sy: 0.07, sz: 0.06 }),
    part(G.cone(0.085, 0.22, 6), D, { x: hx + 0.06, y: hy + 0.46, rz: -0.55 }),
    part(G.cone(0.075, 0.2, 6), D, { x: hx - 0.06, y: hy + 0.46, rz: 0.05 }),
    part(G.cone(0.065, 0.17, 6), D, { x: hx + 0.16, y: hy + 0.41, rz: -1.0 }),
    part(S(8, 5), D, { x: hx + 0.0, y: hy + 0.37, sx: 0.16, sy: 0.07, sz: 0.14 }),
    ...sides((z) => [
      part(S(12, 8), C, { x: hx - 0.03, y: hy - 0.02, z: 0.44 * z, sx: 0.07, sy: 0.19, sz: 0.17 }),
      part(S(10, 6), COL.monkeyEar, { x: hx + 0.012, y: hy - 0.02, z: 0.47 * z, sx: 0.05, sy: 0.13, sz: 0.115 })
    ])
  ]));
  const face = addFace(head, { eyeR: 0.105, gap: 0.285, lidColor: F, browColor: 0x2a1205, mouthW: 0.2 }, hx + 0.408, hy + 0.045);
  const mouth = addMouth(head, face, hx + 0.492, hy - 0.2, -0.28, 1.45, COL.tongue);
  root.add(head);

  // long arms with red and white wristbands: the near one stretches, the far one is rigid and swings at the shoulder
  const bands = [[0.035, RED, 0.092], [0.03, WH, 0.094], [0.035, RED, 0.092]];
  const limb = new THREE.Mesh(limbGeo(0.07), toy(C)); limb.castShadow = true;
  const hand = handMesh('monkey-hand', 0.115, F, bands);
  root.add(limb, hand);
  const fx = 0.14, fy = -0.58, fz = -0.1;
  const farArm = cm('monkey-far', () => [
    limbPart(0.07, 0, 0, 0, fx, fy, fz, C), part(S(10, 6), F, { x: fx, y: fy, z: fz, s: 0.115 }),
    bandPart(0.092, 0.035, 0, 0, 0, fx, fy, fz, 0.72, RED), bandPart(0.094, 0.03, 0, 0, 0, fx, fy, fz, 0.775, WH), bandPart(0.092, 0.035, 0, 0, 0, fx, fy, fz, 0.83, RED)
  ]);
  farArm.position.set(0.06, 0.74, -0.3);
  root.add(farArm);

  const tailSpec = { n: 16, bx: -0.3, by: 0.24, bz: 0, ds: 0.067, th0: 2.75, k1: -0.9, k3: -4.4, r0: 0.07, r1: 0.05, sway: 0.24, zs: 0.08, f: 1.8 };
  const tail = makeChain(tailSpec.n, C);
  root.add(tail);
  return {
    root, head, headX: 0.06, headY: 1.09, face, mouth, yaw: -0.32, rise: 0.2,
    arm: { limb, hand, sx: 0.06, sy: 0.74, sz: 0.3, rx: 0.2, ry: 0.15, rz: 0.4 },
    far: farArm, farRest: Math.atan2(fy, fx),
    legs: (g) => makeLegs(g, 'monkey-leg', B, 0.085, C, F, [0.135, 0.075, 0.1], 0.05),
    tick(dt, t, st) { curlChain(tail, tailSpec, t, st.phase, 1 + st.energy, 1 + 0.12 * Math.sin(t * 0.9 + st.phase)); }
  };
}

function buildLlama() {
  const W = COL.llama, D = 0x6b4a2a, Fc = COL.llamaFace, W2 = COL.llamaShade, HOOF = 0x5a4632, PINK = 0xf7a9b4, TEAL = COL.teal, RED = COL.red, WH = COL.white;
  const root = new THREE.Group();
  const B = { hipX: 0.06, hipY: 0.15, hipZ: 0.2, hipR: 0.15, footX: 0.36, footY: 0.09, stance: 0.27 };
  root.add(cm('llama-body', () => {
    const r = makeRng(1101);
    const p = [part(S(16, 10), W, { y: 0.31, sx: 0.29, sy: 0.3, sz: 0.3 })];
    // wool: lumpy spheres all over the small body
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * 6.283 * 2.618, e = lerp(-0.4, 1.2, (i + 0.5) / 14);
      const k = Math.cos(e), rad = r.range(0.115, 0.15);
      p.push(part(S(10, 6), i % 4 === 1 ? W2 : W, { x: Math.cos(a) * k * 0.27, y: 0.32 + Math.sin(e) * 0.28, z: Math.sin(a) * k * 0.28, s: rad }));
    }
    p.push(part(S(10, 6), W, { x: -0.33, y: 0.28, s: 0.11 }));
    return p;
  }));
  // the head group pivots at the base of the long neck
  const head = new THREE.Group(); head.position.set(0.05, 0.5, 0);
  const hx = 0.15, hy = 0.74, k = 1.24;        // k: toy-sized head on the slim neck
  const ex = hx + 0.2 * k, ey = hy + 0.045 * k, ez = 0.115 * k;   // goggle centers sit just in front of the eyes
  head.add(cm('llama-head', () => {
    const p = [
      limbPart(0.1, 0.11, 0.62, 0, 0.0, 0.0, 0, W),
      part(S(18, 12), Fc, { x: hx, y: hy, sx: 0.185 * k, sy: 0.175 * k, sz: 0.185 * k }),
      part(S(14, 9), W, { x: hx + 0.2 * k, y: hy - 0.05 * k, sx: 0.17 * k, sy: 0.1 * k, sz: 0.115 * k }),
      part(S(8, 5), 0x8a6a55, { x: hx + 0.355 * k, y: hy - 0.025 * k, sx: 0.028 * k, sy: 0.03 * k, sz: 0.055 * k }),
      part(S(8, 5), 0x3a0f12, { x: hx + 0.21 * k, y: hy - 0.125 * k, sx: 0.12 * k, sy: 0.035 * k, sz: 0.08 * k }),
      part(G.box(0.03, 0.07, 0.044), 0xffffff, { x: hx + 0.345 * k, y: hy - 0.155 * k, z: 0.025 * k, s: k }),
      part(G.box(0.03, 0.07, 0.044), 0xffffff, { x: hx + 0.345 * k, y: hy - 0.155 * k, z: -0.025 * k, s: k }),
      // topknot between the ears
      part(S(10, 6), W, { x: hx - 0.02 * k, y: hy + 0.18 * k, s: 0.095 * k }), part(S(10, 6), W2, { x: hx - 0.09 * k, y: hy + 0.14 * k, z: -0.04, s: 0.085 * k }),
      part(S(10, 6), W, { x: hx + 0.02 * k, y: hy + 0.25 * k, s: 0.06 * k }),
      // teal swim goggles: frames around the eyes, a nose bridge, and a strap round the back of the head
      ...sides((z) => [part(G.torus(0.112, 0.032, 6, 16), TEAL, { x: ex, y: ey, z: ez * z, ry: HALF_PI, sz: 1.5 })]),
      part(G.capsule(0.03, 0.04, 2, 6), TEAL, { x: ex, y: ey + 0.02, rx: HALF_PI }),
      part(new THREE.SphereGeometry(1, 16, 2, -2.2, 4.4, 1.14, 0.24), COL.tealDark, { x: hx, y: hy, sx: 0.185 * k * 1.05, sy: 0.175 * k * 1.05, sz: 0.185 * k * 1.05 }),
      // banana ears
      ...sides((z) => [
        part(S(10, 6), Fc, { x: hx - 0.06 * k, y: hy + 0.2 * k, z: 0.15 * k * z, sx: 0.04 * k, sy: 0.1 * k, sz: 0.052 * k, rx: 0.55 * z }),
        part(S(8, 5), Fc, { x: hx - 0.06 * k, y: hy + 0.29 * k, z: 0.185 * k * z, sx: 0.032 * k, sy: 0.07 * k, sz: 0.04 * k, rx: 0.15 * z }),
        part(S(8, 5), PINK, { x: hx - 0.035 * k, y: hy + 0.21 * k, z: 0.155 * k * z, sx: 0.026 * k, sy: 0.085 * k, sz: 0.03 * k, rx: 0.55 * z })
      ]),
      // red scarf wrapped round the base of the neck, white snowflake dots
      part(G.torus(0.165, 0.062, 6, 18), RED, { x: 0.015, y: 0.1, rx: HALF_PI, sz: 1.25 }),
      ...[0.4, 1.5, 2.6, 3.7, 4.8, 5.9].map((a) => part(S(6, 4), WH, { x: 0.015 + Math.cos(a) * 0.222, y: 0.1 + Math.sin(a * 3) * 0.03, z: Math.sin(a) * 0.222, s: 0.026 }))
    ];
    // wool up the neck, kept slim so the neck still reads as a neck
    for (let i = 2; i < 9; i++) { const a = i * 2.4, u = i / 8, y = 0.03 + u * 0.47; p.push(part(S(10, 6), i % 3 === 0 ? W2 : W, { x: 0.005 + u * 0.09 + Math.cos(a) * 0.07, y, z: Math.sin(a) * 0.07, s: lerp(0.115, 0.08, u) })); }
    return p;
  }));
  const jaw = cm('llama-jaw', () => [part(S(12, 7), shade(W, -0.03), { x: 0.1 * k, y: -0.03 * k, sx: 0.13 * k, sy: 0.048 * k, sz: 0.092 * k })]);
  const jawY = hy - 0.11 * k;
  jaw.position.set(hx + 0.1 * k, jawY, 0);
  head.add(jaw);
  const face = addFace(head, { eyeR: 0.075 * k, gap: 2 * ez, lidColor: Fc, browColor: D, mouthW: 0 }, hx + 0.138 * k, ey);
  const lens = cm('llama-lens', () => sides((z) => [part(G.circle(0.1, 14), 0xffffff, { x: ex + 0.004, y: ey, z: ez * z, ry: HALF_PI })]), glassy(COL.lens, 0.5), false);
  lens.renderOrder = 2;
  head.add(lens);
  // the scarf tails trail behind the neck and flutter
  const scarf = cm('llama-scarf', () => [
    part(G.rbox(0.34, 0.11, 0.035, 0.015, 1), RED, { x: -0.19, y: -0.04, z: 0.03, rz: 0.35 }),
    part(G.rbox(0.3, 0.1, 0.035, 0.015, 1), COL.redDark, { x: -0.17, y: -0.1, z: -0.04, rz: 0.75 }),
    part(S(6, 4), WH, { x: -0.14, y: -0.02, z: 0.052, s: 0.024 }), part(S(6, 4), WH, { x: -0.27, y: -0.065, z: 0.052, s: 0.024 }),
    part(S(8, 5), COL.redDark, { x: -0.02, y: 0, s: 0.07 })
  ]);
  scarf.position.set(-0.14, 0.11, 0.06);
  head.add(scarf);
  root.add(head);

  const limb = new THREE.Mesh(limbGeo(0.058), toy(Fc)); limb.castShadow = true;
  const hand = handMesh('llama-hand', 0.075, HOOF, null);
  root.add(limb, hand);
  const fx = 0.11, fy = -0.3, fz = -0.03;
  const farArm = cm('llama-far', () => [limbPart(0.058, 0, 0, 0, fx, fy, fz, Fc), part(S(10, 6), HOOF, { x: fx, y: fy, z: fz, s: 0.075 })]);
  farArm.position.set(0.13, 0.5, -0.21);
  root.add(farArm);
  let chew = 1;
  return {
    root, head, headX: 0.2, headY: 1.24, face, yaw: -0.3, rise: 0.17,
    // the kit puts the brows where the goggle frames are: lift them so they rest on top of the frames
    faceFix() { face.browL.position.y += 0.045; face.browR.position.y += 0.045; face.browL.position.z += 0.03; face.browR.position.z += 0.03; },
    arm: { limb, hand, sx: 0.13, sy: 0.5, sz: 0.21, rx: 0.24, ry: 0.2, rz: 0.25 },
    far: farArm, farRest: Math.atan2(fy, fx),
    legs: (g) => makeLegs(g, 'llama-leg', B, 0.06, Fc, HOOF, [0.08, 0.075, 0.07], 0.02),
    tick(dt, t, st) {
      chew = damp(chew, st.busy ? 0 : 1, 6, dt);
      const open = Math.max(face.cur.open, st.shout);
      jaw.position.z = Math.sin(t * 5.4 + st.phase) * 0.024 * chew;
      jaw.position.y = jawY - (1 + Math.cos(t * 10.8 + st.phase)) * 0.006 * chew - open * 0.075;
      scarf.rotation.z = Math.sin(t * 5.1 + st.phase) * (0.12 + 0.3 * st.energy) - 0.25 * st.energy;
      scarf.rotation.y = Math.sin(t * 3.7 + st.phase) * (0.18 + 0.25 * st.energy);
    }
  };
}

function buildBoar() {
  const C = COL.boar, L = COL.boarLight, M = COL.boarMane, SN = COL.boarSnout, HOOF = COL.hoof, RED = COL.red;
  const root = new THREE.Group();
  const B = { seatY: 0.38, seatX: 0.38, seatH: 0.38, seatZ: 0.41, chestY: 0.65, chestX: 0.3, chestH: 0.28, chestZ: 0.33, hipX: 0.1, hipY: 0.19, hipZ: 0.31, hipR: 0.2, footX: 0.4, footY: 0.12, stance: 0.32 };
  root.add(cm('boar-body', () => {
    const p = [];
    seatedBody(p, C, L, B);
    // the mane carries on down the back
    for (let i = 0; i < 4; i++) { const u = i / 3; p.push(part(G.cone(0.075, 0.2, 5), M, { x: -0.2 - 0.1 * Math.sin(u * 2.2), y: 0.82 - u * 0.42, rz: 0.9 + u * 0.6 })); }
    return p;
  }));
  const head = new THREE.Group(); head.position.set(0.06, 0.78, 0);
  const hx = 0.02, hy = 0.27;
  head.add(cm('boar-head', () => [
    part(S(20, 14), C, { x: hx, y: hy, sx: 0.37, sy: 0.35, sz: 0.39 }),
    // jowly muzzle, then the flat pink snout with its nostrils
    part(S(16, 10), L, { x: hx + 0.2, y: hy - 0.14, sx: 0.26, sy: 0.2, sz: 0.31 }),
    part(S(14, 8), C, { x: hx + 0.33, y: hy - 0.02, sx: 0.17, sy: 0.15, sz: 0.2 }),
    part(G.cyl(0.15, 0.15, 0.07, 14), SN, { x: hx + 0.49, y: hy - 0.02, rz: HALF_PI, sz: 1.18 }),
    part(S(12, 6), SN, { x: hx + 0.52, y: hy - 0.02, sx: 0.035, sy: 0.145, sz: 0.172 }),
    ...sides((z) => [
      part(S(6, 4), shade(SN, -0.42), { x: hx + 0.552, y: hy - 0.01, z: 0.065 * z, sx: 0.016, sy: 0.045, sz: 0.032 }),
      // small tusks from the corners of the mouth
      part(G.cone(0.04, 0.15, 7), 0xfffbf0, { x: hx + 0.38, y: hy - 0.15, z: 0.225 * z, rz: 0.25, rx: -0.3 * z }),
      // pointed ears
      part(G.cone(0.1, 0.22, 8), C, { x: hx - 0.08, y: hy + 0.33, z: 0.26 * z, rx: 0.55 * z, rz: 0.2 }),
      part(G.cone(0.058, 0.15, 6), SN, { x: hx - 0.045, y: hy + 0.32, z: 0.26 * z, rx: 0.55 * z, rz: 0.2 })
    ]),
    // red bandana across the forehead, knot at the back; the spiky mane stands up behind it
    part(G.torus(0.335, 0.05, 6, 22), RED, { x: hx, y: hy + 0.2, rx: HALF_PI, sy: 1.05, sz: 1.8 }),
    part(S(8, 5), COL.redDark, { x: hx - 0.37, y: hy + 0.2, sx: 0.06, sy: 0.075, sz: 0.07 }),
    ...[0, 1, 2, 3, 4].map((i) => part(G.cone(0.085 - i * 0.006, 0.26 - i * 0.02, 5), M, { x: hx + 0.12 - i * 0.11, y: hy + 0.42 - i * i * 0.012, rz: -0.25 + i * 0.3 }))
  ]));
  const face = addFace(head, { eyeR: 0.1, gap: 0.3, lidColor: C, browColor: 0x1f1008, mouthW: 0.2 }, hx + 0.318, hy + 0.11, 0.12);
  const mouth = addMouth(head, face, hx + 0.445, hy - 0.225, -0.3, 1.5, COL.tongue);
  // the two tails of the bandana flutter behind the head
  const tails = cm('boar-bandana', () => [
    part(G.rbox(0.3, 0.1, 0.03, 0.015, 1), RED, { x: -0.17, y: 0.03, z: 0.03, rz: -0.25 }),
    part(G.rbox(0.26, 0.09, 0.03, 0.015, 1), COL.redDark, { x: -0.15, y: -0.06, z: -0.03, rz: 0.3 })
  ]);
  tails.position.set(hx - 0.4, hy + 0.2, 0);
  head.add(tails);
  root.add(head);

  const limb = new THREE.Mesh(limbGeo(0.085), toy(C)); limb.castShadow = true;
  const hand = handMesh('boar-hand', 0.105, HOOF, null);
  root.add(limb, hand);
  const fx = 0.14, fy = -0.36, fz = -0.04;
  const farArm = cm('boar-far', () => [limbPart(0.085, 0, 0, 0, fx, fy, fz, C), part(S(10, 6), HOOF, { x: fx, y: fy, z: fz, s: 0.105 })]);
  farArm.position.set(0.13, 0.7, -0.34);
  root.add(farArm);
  const tailSpec = { n: 12, bx: -0.37, by: 0.3, bz: 0, ds: 0.04, th0: 2.6, k1: -0.2, k3: -2.4, r0: 0.036, r1: 0.03, tuft: 0.075, sway: 0.5, zs: 0.16, f: 2.9 };
  const tail = makeChain(tailSpec.n, (i) => (i === tailSpec.n - 1 ? M : C));
  root.add(tail);
  return {
    root, head, headX: 0.12, headY: 1.05, face, mouth, yaw: -0.32, rise: 0.2,
    arm: { limb, hand, sx: 0.13, sy: 0.7, sz: 0.34, rx: 0.28, ry: 0.34, rz: 0.4 },
    far: farArm, farRest: Math.atan2(fy, fx),
    legs: (g) => makeLegs(g, 'boar-leg', B, 0.095, C, HOOF, [0.1, 0.085, 0.1], 0.03),
    tick(dt, t, st) {
      curlChain(tail, tailSpec, t, st.phase, 1 + st.energy, 1);
      tails.rotation.z = Math.sin(t * 6.3 + st.phase) * (0.14 + 0.35 * st.energy) + 0.3 * st.energy;
      tails.rotation.y = Math.sin(t * 4.1 + st.phase) * (0.2 + 0.3 * st.energy);
    }
  };
}

function buildRaccoon() {
  const C = COL.raccoon, Bc = COL.raccoonBelly, D = COL.raccoonDark, L = COL.raccoonLight, RING = COL.raccoonRing, NOSE = 0x1d1a20, LIME = COL.lime;
  const root = new THREE.Group();
  const B = { seatY: 0.33, seatX: 0.32, seatH: 0.33, seatZ: 0.33, chestY: 0.6, chestX: 0.24, chestH: 0.25, chestZ: 0.25, bib: true, hipX: 0.06, hipY: 0.16, hipZ: 0.25, hipR: 0.18, footX: 0.33, footY: 0.1, stance: 0.28 };
  root.add(cm('raccoon-body', () => { const p = []; seatedBody(p, C, Bc, B); return p; }));
  const head = new THREE.Group(); head.position.set(0.05, 0.76, 0);
  const hx = 0.03, hy = 0.26;
  head.add(cm('raccoon-head', () => [
    part(S(20, 14), C, { x: hx, y: hy, sx: 0.37, sy: 0.34, sz: 0.42 }),
    // pale brow band, then the black mask across the eyes, then the white muzzle
    part(S(14, 8), L, { x: hx + 0.13, y: hy + 0.11, sx: 0.25, sy: 0.12, sz: 0.37 }),
    ...sides((z) => [
      part(S(12, 8), D, { x: hx + 0.2, y: hy + 0.03, z: 0.165 * z, sx: 0.158, sy: 0.118, sz: 0.215, rx: -0.32 * z }),
      // cheek fluff
      part(G.cone(0.15, 0.3, 8), L, { x: hx + 0.1, y: hy - 0.13, z: 0.33 * z, rx: (HALF_PI + 0.35) * z }),
      part(G.cone(0.11, 0.22, 8), C, { x: hx + 0.02, y: hy - 0.02, z: 0.37 * z, rx: (HALF_PI + 0.1) * z }),
      // round ears with a pale rim
      part(S(12, 8), C, { x: hx - 0.03, y: hy + 0.31, z: 0.28 * z, sx: 0.07, sy: 0.14, sz: 0.135 }),
      part(S(10, 6), 0xe9a3ad, { x: hx + 0.012, y: hy + 0.305, z: 0.28 * z, sx: 0.05, sy: 0.095, sz: 0.09 }),
      // whiskers
      part(G.capsule(0.007, 0.2, 2, 5), L, { x: hx + 0.36, y: hy - 0.1, z: 0.27 * z, rx: HALF_PI - 0.12 * z }),
      part(G.capsule(0.007, 0.2, 2, 5), L, { x: hx + 0.36, y: hy - 0.14, z: 0.27 * z, rx: HALF_PI + 0.12 * z })
    ]),
    part(S(14, 9), L, { x: hx + 0.3, y: hy - 0.12, sx: 0.175, sy: 0.135, sz: 0.2 }),
    part(S(8, 5), NOSE, { x: hx + 0.47, y: hy - 0.075, sx: 0.04, sy: 0.036, sz: 0.058 }),
    // lime green terry headband
    part(G.torus(0.345, 0.05, 6, 22), LIME, { x: hx, y: hy + 0.2, rx: HALF_PI, sy: 1.12, sz: 1.7 })
  ]));
  const face = addFace(head, { eyeR: 0.105, gap: 0.31, lidColor: D, browColor: D, mouthW: 0.13 }, hx + 0.35, hy + 0.04);
  const mouth = addMouth(head, face, hx + 0.462, hy - 0.185, -0.25, 1.5, COL.tongue);
  root.add(head);

  const band = [[0.075, LIME, 0.09]];
  const limb = new THREE.Mesh(limbGeo(0.07), toy(C)); limb.castShadow = true;
  const hand = handMesh('raccoon-hand', 0.1, D, band);
  root.add(limb, hand);
  const fx = 0.1, fy = -0.46, fz = 0;
  const farArm = cm('raccoon-far', () => [limbPart(0.07, 0, 0, 0, fx, fy, fz, C), part(S(10, 6), D, { x: fx, y: fy, z: fz, s: 0.1 }), bandPart(0.09, 0.075, 0, 0, 0, fx, fy, fz, 0.74, LIME)]);
  farArm.position.set(0.14, 0.6, -0.2);
  root.add(farArm);
  // bushy ringed tail: fat in the middle, alternating bands
  const tailSpec = { n: 14, bx: -0.26, by: 0.13, bz: 0.02, ds: 0.082, th0: 2.75, k1: -1.3, k3: -2.4, r0: 0.085, r1: 0.075, bulge: 0.08, sway: 0.26, zs: 0.1, f: 1.5 };
  const tail = makeChain(tailSpec.n, (i) => (i >= 12 ? D : (i >> 1) % 2 === 0 ? RING : D));
  root.add(tail);
  return {
    root, head, headX: 0.08, headY: 1.02, face, mouth, yaw: -0.34, rise: 0.2,
    arm: { limb, hand, sx: 0.14, sy: 0.6, sz: 0.2, rx: 0.24, ry: 0.14, rz: 0.26 },
    far: farArm, farRest: Math.atan2(fy, fx),
    legs: (g) => makeLegs(g, 'raccoon-leg', B, 0.08, C, D, [0.115, 0.075, 0.095], 0.04),
    tick(dt, t, st) { curlChain(tail, tailSpec, t, st.phase, 1 + st.energy, 1 + 0.22 * Math.sin(t * 1.1 + st.phase)); }
  };
}

function buildElephant() {
  const C = COL.elephant, Bc = shade(C, 0.2), D = shade(C, -0.5), EAR = COL.elephantEar, NAIL = 0xfff6e0;
  const root = new THREE.Group();
  const B = { seatY: 0.47, seatX: 0.45, seatH: 0.47, seatZ: 0.47, chestY: 0.84, chestX: 0.35, chestH: 0.33, chestZ: 0.37, hipX: 0.12, hipY: 0.24, hipZ: 0.36, hipR: 0.25, footX: 0.5, footY: 0.17, stance: 0.38 };
  root.add(cm('elephant-body', () => {
    const p = [];
    seatedBody(p, C, Bc, B);
    // the near arm is rigid: the trunk does the holding
    p.push(limbPart(0.12, 0.12, 0.94, 0.4, 0.3, 0.5, 0.46, C), part(S(12, 8), C, { x: 0.3, y: 0.5, z: 0.46, s: 0.14 }),
      part(S(6, 4), NAIL, { x: 0.4, y: 0.47, z: 0.42, s: 0.035 }), part(S(6, 4), NAIL, { x: 0.4, y: 0.47, z: 0.5, s: 0.035 }));
    return p;
  }));
  const head = new THREE.Group(); head.position.set(0.06, 1.02, 0);
  const hx = 0.04, hy = 0.38;
  head.add(cm('elephant-head', () => [
    part(S(20, 14), C, { x: hx, y: hy, sx: 0.47, sy: 0.47, sz: 0.5 }),
    part(S(12, 8), C, { x: hx - 0.02, y: hy + 0.33, z: 0.17, s: 0.22 }), part(S(12, 8), C, { x: hx - 0.02, y: hy + 0.33, z: -0.17, s: 0.22 }),
    part(S(12, 8), C, { x: hx + 0.36, y: hy - 0.1, sx: 0.2, sy: 0.2, sz: 0.24 }),
    ...sides((z) => [part(G.cone(0.055, 0.28, 8), 0xfffbf0, { x: hx + 0.5, y: hy - 0.2, z: 0.2 * z, rz: -1.15 })])
  ]));
  const ear = (z) => {
    const m = cm('elephant-ear' + z, () => [
      part(S(16, 9), C, { y: -0.02, z: 0.36 * z, sx: 0.04, sy: 0.44, sz: 0.4 }),
      part(S(14, 8), EAR, { x: 0.022, y: -0.03, z: 0.37 * z, sx: 0.035, sy: 0.36, sz: 0.31 })
    ]);
    m.position.set(hx - 0.06, hy + 0.06, 0.4 * z);
    head.add(m); return m;
  };
  const earL = ear(1), earR = ear(-1);
  const face = addFace(head, { eyeR: 0.112, gap: 0.47, lidColor: C, browColor: D, mouthW: 0 }, hx + 0.4, hy + 0.12);
  const trunkSpec = { n: 16, bx: hx + 0.5, by: hy - 0.1, ds: 0.062, th0: -0.95, k1: -1.3, k3: 3.9, r0: 0.16, r1: 0.085, sway: 0.16, zs: 0.05, f: 1.6, buf: new Float32Array(16 * 3) };
  const trunk = makeChain(trunkSpec.n, (i) => (i === 15 ? shade(C, -0.12) : C));
  head.add(trunk);
  root.add(head);
  const fx = 0.18, fy = -0.44, fz = -0.06;
  const farArm = cm('elephant-far', () => [limbPart(0.12, 0, 0, 0, fx, fy, fz, C), part(S(12, 8), C, { x: fx, y: fy, z: fz, s: 0.14 }),
    part(S(6, 4), NAIL, { x: fx + 0.1, y: fy - 0.03, z: fz - 0.04, s: 0.035 }), part(S(6, 4), NAIL, { x: fx + 0.1, y: fy - 0.03, z: fz + 0.04, s: 0.035 })]);
  farArm.position.set(0.12, 0.94, -0.4);
  root.add(farArm);
  const tail = cm('elephant-tail', () => [limbPart(0.025, 0, 0, 0, -0.16, -0.14, 0, C), part(S(8, 5), D, { x: -0.18, y: -0.16, s: 0.055 })]);
  tail.position.set(-0.43, 0.5, 0);
  root.add(tail);
  return {
    root, head, headX: 0.1, headY: 1.4, face, yaw: -0.3, rise: 0.24,
    arm: null, far: farArm, farRest: Math.atan2(fy, fx),
    trunk: { im: trunk, spec: trunkSpec },
    legs: (g) => makeLegs(g, 'elephant-leg', B, 0.145, C, Bc, [0.17, 0.095, 0.16], 0.03, NAIL),
    tick(dt, t, st) {
      const flap = 0.22 + 0.2 * Math.sin(t * 2.4 + st.phase) + 0.35 * st.energy * Math.sin(t * 11);
      earL.rotation.y = flap - 0.5 * st.sad; earR.rotation.y = -flap + 0.5 * st.sad;
      tail.rotation.x = Math.sin(t * 3.3 + st.phase) * 0.6;
    }
  };
}

function buildCow() {
  const W = COL.cow, K = COL.cowSpot, N = COL.cowNose, HORN = 0xf6dfa6, GOLD = 0xffc420, RED = COL.red;
  const root = new THREE.Group();
  const B = { seatY: 0.38, seatX: 0.37, seatH: 0.38, seatZ: 0.39, chestY: 0.66, chestX: 0.28, chestH: 0.27, chestZ: 0.3, hipX: 0.08, hipY: 0.18, hipZ: 0.3, hipR: 0.19, footX: 0.4, footY: 0.12, stance: 0.31 };
  root.add(cm('cow-body', () => {
    const p = [];
    seatedBody(p, W, W, B);
    // spots pressed into the surface
    for (const [x, y, z, s] of [[-0.12, 0.6, 0.27, 0.16], [0.02, 0.22, 0.34, 0.13], [-0.3, 0.42, -0.1, 0.17], [-0.05, 0.56, -0.3, 0.15], [0.2, 0.7, -0.16, 0.1], [-0.22, 0.2, 0.2, 0.1]]) p.push(part(S(10, 6), K, { x, y, z, sx: s, sy: s * 0.9, sz: s * 0.8 }));
    // udder
    p.push(part(S(12, 8), N, { x: 0.3, y: 0.24, sx: 0.15, sy: 0.14, sz: 0.19 }));
    for (const [y, z] of [[0.2, 0.08], [0.2, -0.08], [0.31, 0.07], [0.31, -0.07]]) p.push(part(S(6, 4), shade(N, -0.12), { x: 0.44, y, z, sx: 0.045, sy: 0.03, sz: 0.03 }));
    // collar
    p.push(part(G.torus(0.235, 0.035, 6, 16), RED, { x: 0.05, y: 0.83, rx: HALF_PI }));
    return p;
  }));
  const head = new THREE.Group(); head.position.set(0.05, 0.84, 0);
  const hx = 0.04, hy = 0.27;
  head.add(cm('cow-head', () => [
    part(S(20, 14), W, { x: hx, y: hy, sx: 0.35, sy: 0.34, sz: 0.37 }),
    part(S(16, 10), N, { x: hx + 0.27, y: hy - 0.13, sx: 0.2, sy: 0.17, sz: 0.27 }),
    part(S(10, 6), K, { x: hx + 0.0, y: hy + 0.22, z: 0.2, sx: 0.2, sy: 0.14, sz: 0.17 }),
    part(S(10, 6), K, { x: hx - 0.2, y: hy + 0.0, z: -0.2, sx: 0.17, sy: 0.2, sz: 0.18 }),
    ...sides((z) => [
      part(S(6, 4), shade(N, -0.3), { x: hx + 0.45, y: hy - 0.09, z: 0.09 * z, sx: 0.025, sy: 0.035, sz: 0.045 }),
      part(G.cone(0.055, 0.17, 8), HORN, { x: hx - 0.04, y: hy + 0.36, z: 0.17 * z, rx: 0.45 * z }),
      part(S(10, 6), z > 0 ? K : W, { x: hx - 0.06, y: hy + 0.13, z: 0.4 * z, sx: 0.05, sy: 0.075, sz: 0.15, rx: -0.25 * z }),
      part(S(8, 5), N, { x: hx - 0.03, y: hy + 0.13, z: 0.41 * z, sx: 0.035, sy: 0.045, sz: 0.1, rx: -0.25 * z })
    ])
  ]));
  const face = addFace(head, { eyeR: 0.1, gap: 0.31, lidColor: W, browColor: K, mouthW: 0.2 }, hx + 0.298, hy + 0.1);
  const mouth = addMouth(head, face, hx + 0.455, hy - 0.2, -0.2, 1.3, COL.tongue);
  root.add(head);

  const bell = cm('cow-bell', () => [
    part(S(12, 8), GOLD, { y: -0.1, sx: 0.085, sy: 0.095, sz: 0.085 }),
    part(G.torus(0.085, 0.02, 5, 12), GOLD, { y: -0.15, rx: HALF_PI }),
    part(S(6, 4), GOLD, { y: -0.01, s: 0.03 }),
    part(G.box(0.02, 0.05, 0.11), 0x8a5a14, { x: 0.075, y: -0.12 }),
    part(S(6, 4), 0x8a5a14, { y: -0.2, s: 0.035 })
  ], glossVC);
  bell.position.set(0.29, 0.8, 0);
  root.add(bell);
  const limb = new THREE.Mesh(limbGeo(0.078), toy(W)); limb.castShadow = true;
  const hand = handMesh('cow-hand', 0.095, K, null);
  root.add(limb, hand);
  const fx = 0.16, fy = -0.36, fz = -0.05;
  const farArm = cm('cow-far', () => [limbPart(0.078, 0, 0, 0, fx, fy, fz, W), part(S(10, 6), K, { x: fx, y: fy, z: fz, s: 0.095 })]);
  farArm.position.set(0.12, 0.72, -0.31);
  root.add(farArm);
  const tailSpec = { n: 14, bx: -0.36, by: 0.3, bz: 0, ds: 0.05, th0: 2.5, k1: -0.4, k3: -1.2, r0: 0.038, r1: 0.032, tuft: 0.085, sway: 0.5, zs: 0.2, f: 2.6 };
  const tail = makeChain(tailSpec.n, (i) => (i === tailSpec.n - 1 ? K : W));
  root.add(tail);
  return {
    root, head, headX: 0.09, headY: 1.11, face, mouth, yaw: -0.32, rise: 0.2,
    arm: { limb, hand, sx: 0.12, sy: 0.72, sz: 0.31, rx: 0.28, ry: 0.36, rz: 0.36 },
    far: farArm, farRest: Math.atan2(fy, fx),
    legs: (g) => makeLegs(g, 'cow-leg', B, 0.082, W, K, [0.095, 0.085, 0.095], 0.03),
    tick(dt, t, st) {
      curlChain(tail, tailSpec, t, st.phase, 1 + st.energy, 1);
      bell.rotation.z = Math.sin(t * 3.4 + st.phase) * (0.16 + 0.5 * st.energy);
      bell.rotation.x = Math.cos(t * 2.7 + st.phase) * 0.1;
    }
  };
}

const BUILD = [buildMonkey, buildLlama, buildBoar, buildRaccoon, buildElephant, buildCow];
const THROW = 1, CHEER = 2, SAD = 3, HOP = 4;
const ANIM = { throw: THROW, cheer: CHEER, sad: SAD, hop: HOP };
const DUR = [0, 0.45, 1.0, 1.5, 0.42];
let animalSeed = 1;

// ---------------------------------------------------------------- factory and rig
export function createAnimal(kind) {
  kind = clamp(kind | 0, 0, 5);
  const a = BUILD[kind]();
  const group = new THREE.Group();            // the lead positions, turns and scales this
  const root = a.root, head = a.head, face = a.face, arm = a.arm, far = a.far, trunk = a.trunk, mouth = a.mouth || null;
  group.add(root);
  const legs = a.legs(group);
  const st = { phase: makeRng(0xA11 + animalSeed++ * 977).range(0, 6.28), aim: 0, energy: 0, sad: 0, up: 0, shout: 0, busy: false };
  const pouch = new THREE.Vector3();
  const holdR = TERD_R[kind] * 0.72;
  let aimT = 0, aimAngle = 0.6, hasPouch = false, reach = 0, stand = 0;
  let anim = 0, animT = 0, faceName = 'neutral';
  let lookX = 0, lookY = 0, hasLook = false, headYaw = a.yaw, headPitch = 0;
  const headRestY = head.position.y;

  function setFace(name) { if (name !== faceName) { faceName = name; face.set(name); } }

  function update(dt, t) {
    // one-shot timeline
    let hop = 0, sq = 1, lean = 0, shift = 0, up = 0, sad = 0, lunge = 0;
    if (anim !== 0) {
      animT += dt;
      const u = animT / DUR[anim];
      if (u >= 1) anim = 0;
      else if (anim === THROW) {
        lunge = u < 0.28 ? easeOutCubic(u / 0.28) : 1 - easeOutBack((u - 0.28) / 0.72);
        lean -= 0.3 * lunge; sq *= 1 + 0.13 * lunge; shift += 0.2 * lunge;
      } else if (anim === CHEER) {
        const h = Math.abs(Math.sin(u * Math.PI * 2));
        hop = 0.36 * h; sq *= 0.9 + 0.2 * h;
        up = Math.min(1, u * 9) * Math.min(1, (1 - u) * 6);
      } else if (anim === SAD) {
        sad = Math.min(1, u * 7) * Math.min(1, (1 - u) * 5);
        lean -= 0.12 * sad; sq *= 1 - 0.07 * sad;
      } else if (anim === HOP) {
        if (u < 0.22) sq *= 1 - 0.15 * Math.sin((u / 0.22) * HALF_PI);
        else if (u < 0.78) { const v = (u - 0.22) / 0.56; hop = 0.3 * Math.sin(v * Math.PI); sq *= 1.1 - 0.1 * v; }
        else sq *= 1 - 0.13 * Math.sin(((u - 0.78) / 0.22) * Math.PI);
      }
    }
    st.aim = damp(st.aim, aimT, 14, dt);
    stand = damp(stand, aimT > 0.05 || anim === THROW ? 1 : 0, 11, dt);
    st.sad = sad; st.up = up; st.busy = anim !== 0 || aimT > 0.05;
    st.energy = clamp(st.aim * 0.7 + (anim === CHEER || anim === HOP || anim === THROW ? 1 : 0));
    st.shout = clamp(Math.max(st.aim * 1.15, lunge, up * 0.7));
    if (anim === 0) setFace(aimT > 0.05 ? 'effort' : 'neutral');

    // body: breathe, rise into the stance, crouch and lean back from the target as the wind-up grows
    const sy = sq * (1 - 0.1 * st.aim) * (1 + Math.sin(t * 2.3 + st.phase) * 0.02);
    const sxz = 1 / Math.sqrt(sy);
    const leanZ = 0.27 * st.aim + lean;
    root.scale.set(sxz, sy, sxz);
    root.rotation.z = leanZ;
    root.position.set(shift - 0.1 * st.aim, hop + a.rise * stand, 0);

    // legs: hips follow the body, feet ride along while seated and stay planted once standing
    const ca = Math.cos(leanZ), sa = Math.sin(leanZ);
    for (let i = 0; i < 2; i++) {
      const L = legs[i];
      const hx = L.hx * sxz, hy = L.hy * sy, fx = L.fx * sxz, fy = L.fy * sy;
      const FX = fx * ca - fy * sa + root.position.x, FY = fx * sa + fy * ca + root.position.y;
      stretchBetween(L.mesh, hx * ca - hy * sa + root.position.x, hx * sa + hy * ca + root.position.y, L.hz * sxz,
        lerp(FX, L.px + shift * 0.25, stand), lerp(FY, L.py + hop, stand), lerp(L.fz * sxz, L.pz, stand), 1);
    }

    // head and eyes
    let yawT = 0.5, pitchT = 0.05;
    if (hasLook) {
      group.updateWorldMatrix(true, false);
      _v.set(lookX, lookY, 0); group.worldToLocal(_v);
      const dx = _v.x - a.headX, dy = _v.y - a.headY, dz = _v.z;
      yawT = Math.atan2(-dz, dx); pitchT = Math.atan2(dy, Math.sqrt(dx * dx + dz * dz));
    }
    const wantYaw = a.yaw + clamp(yawT - a.yaw, -1.3, 1.3) * 0.2;
    const wantPitch = clamp(pitchT, -0.5, 0.8) * 0.3 - 0.4 * sad - 0.12 * st.aim + 0.25 * up + 0.22 * lunge;
    headYaw = damp(headYaw, wantYaw, 8, dt); headPitch = damp(headPitch, wantPitch, 8, dt);
    head.rotation.set(0, headYaw, headPitch);
    head.position.y = headRestY - 0.03 * sad;
    face.look(clamp((yawT - headYaw) * 1.25, -1, 1), clamp((pitchT - headPitch) * 1.5 - 0.5 * sad, -1, 1));
    face.update(dt, t);
    if (a.faceFix) a.faceFix();
    if (mouth && mouth.hole) {
      // the shout: the kit's mouth is stretched taller and wider, with a tongue, while aiming hard and on the throw
      const s = st.shout, hole = mouth.hole;
      if (s > 0.02) {
        hole.visible = true;
        hole.scale.set(hole.scale.x * (1 + 0.18 * s), Math.max(hole.scale.y, 0.3) * (1 + 0.95 * s), hole.scale.z);
        if (s > 0.3) { if (mouth.lip) mouth.lip.visible = false; if (mouth.teeth) mouth.teeth.visible = true; }
      }
      if (mouth.tongue) {
        const show = s > 0.3 && !(mouth.lip && mouth.lip.visible);
        mouth.tongue.visible = show;
        if (show) { mouth.tongue.position.set(0, -mouth.w * hole.scale.y * 0.5, mouth.w * 0.12); mouth.tongue.scale.set(mouth.w * 0.62, mouth.w * hole.scale.y * 0.42, mouth.w * 0.2); }
      }
    }

    // the holding limb: wherever the lead says the terd is, the hand (or trunk tip) cups it from the animal's side
    reach = damp(reach, hasPouch ? 1 : 0, 16, dt);
    const point = clamp(st.aim * 3) * (1 - lunge);
    if (arm) {
      let ex = arm.rx + Math.sin(t * 2.3 + st.phase) * 0.012, ey = arm.ry, ez = arm.rz;
      const wind = st.aim * (1 - reach);
      if (wind > 0.001) { ex = lerp(ex, arm.sx - 0.34, wind); ey = lerp(ey, arm.sy + 0.2, wind); ez = lerp(ez, arm.sz + 0.12, wind); }
      if (up > 0.001) { ex = lerp(ex, arm.sx + 0.12, up); ey = lerp(ey, arm.sy + 0.46, up); ez = lerp(ez, arm.sz + 0.14, up); }
      if (lunge > 0.001) { ex = lerp(ex, arm.sx + 0.6, lunge); ey = lerp(ey, arm.sy + 0.36, lunge); ez = lerp(ez, arm.sz - 0.06, lunge); }
      if (reach > 0.001) {
        root.updateWorldMatrix(true, false);
        _w.copy(pouch); root.worldToLocal(_w);
        const dx = arm.sx - _w.x, dy = arm.sy - _w.y, dz = arm.sz - _w.z, dl = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        const k = Math.min(holdR / group.scale.x, dl * 0.6) / dl;
        ex = lerp(ex, _w.x + dx * k, reach); ey = lerp(ey, _w.y + dy * k, reach); ez = lerp(ez, _w.z + dz * k, reach);
      }
      stretchBetween(arm.limb, arm.sx, arm.sy, arm.sz, ex, ey, ez, 1);
      arm.hand.position.set(ex, ey, ez);
      arm.hand.quaternion.copy(arm.limb.quaternion);
    }
    // the other arm points along the shot while aiming, swings up to cheer and back on the throw
    if (far) far.rotation.z = lerp(Math.sin(t * 2.3 + st.phase + 1) * 0.04, aimAngle - a.farRest - leanZ, point) + 2.55 * up - 0.9 * lunge;
    if (trunk) {
      let tx = 0, ty = 0, tz = 0;
      if (reach > 0.001) {
        head.updateWorldMatrix(true, false); _w.copy(pouch); head.worldToLocal(_w);
        const c = trunk.spec, dx = c.bx - _w.x, dy = c.by - _w.y, dz = -_w.z, dl = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        const k = Math.min(holdR / group.scale.x, dl * 0.6) / dl;
        tx = _w.x + dx * k; ty = _w.y + dy * k; tz = _w.z + dz * k;
      }
      const curl = 1 + 0.16 * Math.sin(t * 1.3 + st.phase) + 0.35 * st.aim * (1 - reach) - 0.5 * lunge;
      trunkChain(trunk.im, trunk.spec, t, st.phase, curl, reach * (1 - lunge), tx, ty, tz, Math.max(up, lunge * 0.8));
    }
    a.tick(dt, t, st);
  }

  update(0, 0);
  return {
    group, update,
    // dirX, dirY is the launch direction; pouch is the world point where the terd is held (null: hands free).
    // The animal faces +X, so the wind-up always leans back along its own -X.
    setAim(strength01, dirX, dirY, pouchWorld) {
      aimT = clamp(strength01 || 0);
      hasPouch = !!pouchWorld;
      if (hasPouch) pouch.copy(pouchWorld);
      if (aimT > 0.02) aimAngle = clamp(Math.atan2(dirY || 0, Math.abs(dirX || 0) + 1e-6), -0.5, 1.25);
    },
    play(name) {
      const id = ANIM[name];
      if (!id) return;
      anim = id; animT = 0;
      setFace(id === SAD ? 'sad' : id === HOP ? 'neutral' : id === THROW ? 'effort' : 'happy');
    },
    lookAt(x, y) { lookX = x; lookY = y; hasLook = true; },
    dispose() {
      // fused geometry is cached per kind; the face and the bead chains are per instance
      face.whites.geometry.dispose(); face.pupilL.geometry.dispose(); face.lids.geometry.dispose();
      group.traverse((o) => { if (o.isInstancedMesh) o.dispose(); });
    }
  };
}
