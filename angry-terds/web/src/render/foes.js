// The Clean Team: the four enemies. Each is built facing the camera (+Z) with its collider outline in XY,
// origin at the collider center. The lead owns the holder (position + rotation.z); we only move inner nodes.
import { THREE, PAL, G, clay, clayVC, glossVC, part, fuse, makeFace, makeRng, canvasTex, clamp, shade } from './kit.js';

const GOLD = 0xffc21f, SILVER = 0xc3ced9, CRACK = 0x170b1c, BRUISE = 0x7b3fae, PLASTER = 0xf0bd86;
const CHINA = 0xf6faff, CHINA_SHADE = 0xc3d2ea, LIP = 0x170606;
const ROYAL = 0xd81f2e, ROYAL_DARK = 0x8d1020, ERMINE = 0xfdfbf6;
const HIT_TIME = 0.15, TREMBLE_DIST = 3;

// ---------------------------------------------------------------- shared geometry (built once per key)
const geoCache = new Map();
function cachedMesh(key, makeParts, material = clayVC, cast = true) {
  let g = geoCache.get(key);
  if (!g) { g = fuse(makeParts()).geometry; geoCache.set(key, g); }
  const m = new THREE.Mesh(g, material);
  m.castShadow = cast; m.receiveShadow = false;
  return m;
}

// Glossier than glossVC with a small glow of its own, so porcelain stays white instead of grey under the rig.
const chinaVC = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.09 });
chinaVC.emissive.setRGB(0.045, 0.06, 0.1);

// Blue-grey shading baked into porcelain vertices that turn away from the key light (top front).
function coolShade(mesh) {
  const geo = mesh.geometry;
  if (geo.userData.cooled) return mesh;
  const col = geo.attributes.color, nrm = geo.attributes.normal;
  const china = new THREE.Color(CHINA), cool = new THREE.Color(0x9fb4d8), c = new THREE.Color();
  for (let i = 0; i < col.count; i++) {
    if (Math.abs(col.getX(i) - china.r) + Math.abs(col.getY(i) - china.g) > 0.01) continue;
    const away = clamp(1 - (nrm.getZ(i) * 0.75 + nrm.getY(i) * 0.45));
    c.copy(china).lerp(cool, away * 0.85);
    col.setXYZ(i, c.r, c.g, c.b);
  }
  geo.userData.cooled = true;
  return mesh;
}

// Thin dark segments along polylines lying on a surface; zAt(x, y) gives the surface depth.
function crackParts(lines, zAt, width) {
  const out = [];
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const [ax, ay] = line[i - 1], [bx, by] = line[i];
      const x = (ax + bx) / 2, y = (ay + by) / 2;
      const w = width * (1 - 0.18 * (i - 1));
      out.push(part(G.box(1, 1, 1), CRACK, { x, y, z: zAt(x, y), rz: Math.atan2(by - ay, bx - ax), sx: Math.hypot(bx - ax, by - ay) + w * 0.6, sy: w, sz: 0.016 }));
    }
  }
  return out;
}

// A purple shiner plus a crossed sticking plaster.
function woundParts(bruise, plaster) {
  const [bx, by, bz, br] = bruise, [px, py, pz, ps] = plaster;
  const strip = (rz, lift) => part(G.rbox(1, 0.34, 0.12, 0.12, 1), PLASTER, { x: px, y: py, z: pz + lift, s: ps, rz });
  return [
    part(G.sphere(1, 12, 6), BRUISE, { x: bx, y: by, z: bz, sx: br, sy: br * 0.72, sz: br * 0.22 }),
    strip(0.65, 0), strip(-0.65, 0.006),
    part(G.box(1, 1, 1), shade(PLASTER, -0.22), { x: px, y: py, z: pz + 0.012, s: ps * 0.26, rz: 0.65, sz: 0.1 })
  ];
}

// Kit workaround: makeFace does not expose its mouth meshes, so find them among the face children.
function mouthOf(face) {
  const out = { lip: null, hole: null, teeth: null };
  const known = [face.whites, face.pupilL, face.pupilR, face.lids, face.browL, face.browR];
  for (const k of face.group.children) {
    if (known.includes(k)) continue;
    const type = k.geometry.type;
    if (type === 'TorusGeometry') out.lip = k; else if (type === 'SphereGeometry') out.hole = k; else out.teeth = k;
  }
  return out;
}

// Face with heavy brows and a thick lip so it still reads at about 30 px.
function boldFace({ eyeR, gap, lidColor, mouthW, mouthY, x = 0, y, z }) {
  const face = makeFace({ eyeR, gap, lidColor, browColor: PAL.ink, browW: eyeR * 2.0, mouthW, mouthY, expression: 'smug' });
  face.group.position.set(x, y, z);
  face.browL.scale.set(1.8, 1, 1.8); face.browR.scale.set(1.8, 1, 1.8);
  if (mouthW > 0) {
    const { lip, hole } = mouthOf(face);
    lip.geometry = G.torus(mouthW / 2, eyeR * 0.3, 6, 16, Math.PI);
    lip.material = hole.material = clay(LIP, { rough: 0.7 });
    lip.rotation.z = Math.PI + 0.2;                       // lopsided smirk
  }
  return { face, eyeR };
}

// ---------------------------------------------------------------- Potty
function pottyBaseParts() {
  const profile = [[0.001, -0.45], [0.26, -0.45], [0.27, -0.41], [0.17, -0.36], [0.16, -0.32], [0.29, -0.24], [0.35, -0.15], [0.385, -0.11], [0.385, -0.08], [0.36, -0.062], [0.001, -0.062]];
  const lathe = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 24);
  const top = { y: -0.052, z: 0.07, rx: -Math.PI / 2 + 0.14, sy: 0.82 };
  const list = [
    part(lathe, CHINA, { z: 0.06, sz: 0.82 }),
    part(G.cyl(0.175, 0.175, 0.04, 18), CHINA_SHADE, { y: -0.335, z: 0.06, sz: 0.82 }),
    part(G.circle(0.2, 24), PAL.aquaDark, top),
    part(G.torus(0.215, 0.022, 4, 24), CHINA_SHADE, { ...top, rx: top.rx })
  ];
  lathe.dispose();
  return list;
}
function pottyTankParts() {
  return [
    part(G.rbox(0.68, 0.47, 0.34, 0.09, 2), CHINA, { y: 0.13, z: -0.07 }),
    part(G.rbox(0.76, 0.09, 0.4, 0.04, 2), CHINA, { y: 0.405, z: -0.07 }),
    part(G.box(0.68, 0.022, 0.345), CHINA_SHADE, { y: 0.355, z: -0.07 }),
    // silver flush handle and a painted glint
    part(G.sphere(1, 10, 8), 0x8c9bac, { x: 0.342, y: 0.27, z: 0.09, s: 0.055 }),
    part(G.rbox(0.11, 0.046, 0.045, 0.02, 1), SILVER, { x: 0.345, y: 0.245, z: 0.14, rz: -0.5 }),
    part(G.sphere(1, 8, 5), 0xffffff, { x: -0.27, y: 0.3, z: 0.098, sx: 0.022, sy: 0.055, sz: 0.012 })
  ];
}

// Front surface of Potty's bowl: radius narrows from the seat down to the neck.
function bowlZ(x, y) {
  const radius = 0.17 + 0.175 * clamp((y + 0.32) / 0.19);
  return 0.072 + 0.82 * Math.sqrt(Math.max(0, radius * radius - x * x));
}

function buildPotty(body) {
  body.add(coolShade(cachedMesh('potty', () => [...pottyBaseParts(), ...pottyTankParts()], chinaVC)));
  const face = boldFace({ eyeR: 0.12, gap: 0.27, lidColor: CHINA_SHADE, mouthW: 0.24, mouthY: -0.17, y: 0.215, z: 0.102 });
  return {
    ...face, tick: () => {},
    wound: () => woundParts([-0.245, 0.045, 0.106, 0.07], [0.25, 0.37, 0.14, 0.15]),
    cracks: () => [
      ...crackParts([[[-0.33, 0.33], [-0.25, 0.23], [-0.31, 0.14], [-0.24, 0.05], [-0.28, -0.03]], [[0.32, 0.12], [0.24, 0.06], [0.3, -0.02]]], () => 0.104, 0.036),
      ...crackParts([[[0.02, -0.23], [0.11, -0.27], [0.03, -0.32], [0.09, -0.37]]], bowlZ, 0.034)
    ]
  };
}

// ---------------------------------------------------------------- Rollo
const rollProfile = [[0.001, -0.3], [0.36, -0.3], [0.405, -0.275], [0.42, -0.22], [0.42, 0.22], [0.405, 0.275], [0.36, 0.3], [0.001, 0.3]];
function rollParts() {
  const lathe = new THREE.LatheGeometry(rollProfile.map(([x, y]) => new THREE.Vector2(x, y)), 32);
  const list = [
    part(lathe, PAL.tp, { rx: Math.PI / 2 }),
    // rolled layers on the end face
    part(G.torus(0.372, 0.009, 4, 40), PAL.tpShade, { z: 0.298 }),
    part(G.torus(0.403, 0.008, 4, 40), shade(PAL.tpShade, -0.1), { z: 0.275 })
  ];
  lathe.dispose();
  return list;
}
function tubeParts() {
  return [
    part(G.circle(0.135, 28), LIP, { z: 0.004 }),
    part(G.torus(0.147, 0.038, 8, 32), shade(PAL.tpCore, -0.25), { z: 0.006 }),
    part(G.sphere(1, 12, 6), 0xd9606e, { y: -0.085, z: 0.008, sx: 0.07, sy: 0.032, sz: 0.012 })
  ];
}
function tailStrip(key, len) {
  return cachedMesh(key, () => [
    part(G.rbox(len + 0.03, 0.17, 0.03, 0.012, 2), PAL.tp, { x: len / 2 }),
    part(G.box(0.012, 0.15, 0.008), shade(PAL.tpShade, -0.2), { x: len * 0.82, z: 0.017 }),
    part(G.box(len * 0.9, 0.012, 0.008), PAL.tpShade, { x: len / 2, y: -0.062, z: 0.017 })
  ]);
}

function buildTail(body) {
  const root = tailStrip('tail0', 0.15), tip = tailStrip('tail1', 0.13);
  root.position.set(0.34, -0.06, 0.25);
  tip.position.set(0.15, 0, 0.004);
  root.add(tip); body.add(root);
  return (t, fear) => {
    const speed = fear ? 17 : 4.2;
    root.rotation.z = -0.62 + Math.sin(t * speed) * 0.16;
    tip.rotation.z = -0.35 + Math.sin(t * speed - 1.3) * 0.34;
  };
}

// Mouth shapes for the tube hole: width, height, tilt, teeth showing.
const HOLE = { smug: [1.3, 0.5, 0.2, 1], fear: [0.92, 1.12, 0, 0], sad: [0.95, 0.55, -0.1, 0], dizzy: [1.0, 0.85, -0.22, 0], ouch: [1.12, 1.12, 0, 0] };
function buildRoll(body) {
  body.add(cachedMesh('roll', rollParts));
  const face = boldFace({ eyeR: 0.115, gap: 0.27, lidColor: shade(PAL.tpShade, -0.14), mouthW: 0, mouthY: 0, y: 0.18, z: 0.303 });
  const hole = cachedMesh('tube', tubeParts, clayVC, false);
  const teeth = cachedMesh('tpteeth', () => [part(G.rbox(0.2, 0.062, 0.018, 0.012, 2), 0xffffff)], glossVC, false);
  hole.position.set(0, -0.125, 0.3);
  body.add(hole, teeth);
  const flap = buildTail(body);
  const tick = (t, mood, dt) => {
    const shape = HOLE[mood];               // indexed, not destructured: no per-frame iterator
    const w = shape[0], h = shape[1], tilt = shape[2], grin = shape[3];
    const k = 1 - Math.exp(-14 * dt);
    hole.scale.x += (w - hole.scale.x) * k; hole.scale.y += (h - hole.scale.y) * k;
    hole.rotation.z += (tilt - hole.rotation.z) * k;
    teeth.visible = grin === 1;
    teeth.rotation.z = hole.rotation.z;
    teeth.position.set(-Math.sin(hole.rotation.z) * 0.14 * hole.scale.y * 0.62, -0.125 + Math.cos(hole.rotation.z) * 0.14 * hole.scale.y * 0.62, 0.318);
    flap(t, mood === 'fear');
  };
  return {
    ...face, tick,
    wound: () => woundParts([-0.27, -0.14, 0.296, 0.09], [0.25, -0.19, 0.31, 0.17]),
    cracks: () => crackParts([[[-0.3, 0.27], [-0.25, 0.14], [-0.31, 0.06], [-0.22, -0.03], [-0.25, -0.1]], [[0.02, -0.41], [0.07, -0.33], [0.0, -0.28], [0.04, -0.24]], [[0.4, 0.08], [0.3, 0.05], [0.25, -0.05]]], () => 0.308, 0.036)
  };
}

// ---------------------------------------------------------------- Spritz
const CAN_R = 0.25, CAN_SZ = 1.2;
const canZ = (x) => CAN_SZ * Math.sqrt(Math.max(0, CAN_R * CAN_R - x * x));
function canParts() {
  return [
    part(G.cyl(CAN_R - 0.008, CAN_R - 0.008, 0.69, 24), PAL.spray, { y: -0.11, sz: CAN_SZ }),
    part(G.cyl(CAN_R, CAN_R, 0.05, 24), SILVER, { y: -0.45, sz: CAN_SZ }),
    part(G.cyl(CAN_R, CAN_R, 0.045, 24), SILVER, { y: 0.235, sz: CAN_SZ }),
    part(G.dome(CAN_R - 0.012, 24, 6), SILVER, { y: 0.255, sy: 0.34, sz: CAN_SZ }),
    part(G.cyl(0.145, 0.16, 0.11, 20), PAL.sprayCap, { y: 0.37 }),
    part(G.rbox(0.13, 0.085, 0.13, 0.025, 2), shade(PAL.sprayCap, -0.12), { y: 0.4325 }),
    part(G.rbox(0.11, 0.042, 0.05, 0.012, 2), PAL.danger, { x: -0.09, y: 0.44 }),
    part(G.box(0.025, 0.38, 0.01), shade(PAL.spray, 0.5), { x: -0.18, y: 0.02, z: canZ(-0.18) - 0.004, ry: -0.8 })
  ];
}

let labelMat = null;
function drawLabel(c, w, h) {
  c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h);
  c.fillStyle = '#ffd23f'; c.fillRect(0, 0, w, 14); c.fillRect(0, h - 14, w, 14);
  c.fillStyle = '#1f5fa8'; c.font = '900 50px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText('SPRITZ', w / 2, h / 2 + 2);
}
function labelMesh() {
  if (!labelMat) labelMat = new THREE.MeshStandardMaterial({ map: canvasTex(256, 96, drawLabel), roughness: 0.45 });
  let g = geoCache.get('label');
  if (!g) {
    g = new THREE.CylinderGeometry(CAN_R, CAN_R, 0.19, 20, 1, true, -1.15, 2.3).scale(1, 1, CAN_SZ);
    geoCache.set('label', g);
  }
  const m = new THREE.Mesh(g, labelMat);
  m.position.y = -0.31;
  return m;
}

function buildDrops(body) {
  const make = () => cachedMesh('drop', () => [
    part(G.sphere(1, 10, 8), 0xe4f8ff, { s: 0.045 }),
    part(G.cone(0.04, 0.085, 10), 0xe4f8ff, { y: 0.056 })
  ], glossVC, false);
  const drops = [make(), make()];
  body.add(...drops);
  return (t, fear) => {
    for (let i = 0; i < 2; i++) {
      const d = drops[i], k = (t * 1.6 + i * 0.5) % 1, side = i ? 1 : -1;
      d.visible = fear;
      d.position.set(side * (0.27 + k * 0.07), 0.2 - k * 0.22, 0.2);
      d.rotation.z = side * 0.5;
      d.scale.setScalar(1.15 - k * 0.45);
    }
  };
}

function buildSpray(body) {
  body.add(cachedMesh('can', canParts, glossVC), labelMesh());
  const face = boldFace({ eyeR: 0.115, gap: 0.245, lidColor: shade(PAL.spray, -0.2), mouthW: 0.22, mouthY: -0.185, y: 0.055, z: 0.29 });
  const sweat = buildDrops(body);
  return {
    ...face, tick: (t, mood) => sweat(t, mood === 'fear'),
    wound: () => woundParts([0.14, -0.13, canZ(0.14) - 0.008, 0.07], [-0.11, 0.245, 0.315, 0.13]),
    cracks: () => crackParts([[[0.21, 0.22], [0.15, 0.17], [0.2, 0.08], [0.14, 0.0]], [[-0.24, -0.04], [-0.14, -0.1], [-0.17, -0.17], [-0.08, -0.22]]], (x) => canZ(x) + 0.012, 0.04)
  };
}

// ---------------------------------------------------------------- Toilet King
function kingToiletParts() {
  const profile = [[0.001, -0.55], [0.2, -0.53], [0.31, -0.44], [0.4, -0.27], [0.43, -0.14], [0.43, -0.09], [0.4, -0.065], [0.001, -0.065]];
  const lathe = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 18);
  const list = [
    part(lathe, CHINA, { z: 0.1, sz: 0.76 }),
    part(G.cyl(0.2, 0.29, 0.22, 12), CHINA, { y: -0.625, z: 0.08, sz: 0.85 }),
    part(G.cyl(0.3, 0.3, 0.035, 12), GOLD, { y: -0.732, z: 0.08, sz: 0.85 }),
    // tank and lid carry the face
    part(G.rbox(0.82, 0.57, 0.4, 0.1, 2), CHINA, { y: 0.21, z: -0.06 }),
    part(G.rbox(0.9, 0.09, 0.46, 0.04, 1), CHINA, { y: 0.535, z: -0.06 }),
    part(G.sphere(1, 6, 4), 0x8c9bac, { x: 0.33, y: 0.415, z: 0.15, s: 0.038 }),
    part(G.box(0.1, 0.034, 0.033), SILVER, { x: 0.33, y: 0.4, z: 0.175, rz: -0.45 })
  ];
  lathe.dispose();
  return list;
}

function crownParts() {
  const list = [
    part(G.dome(0.17, 12, 4), ROYAL, { y: 0.63, sy: 0.55 }),
    part(G.cyl(0.215, 0.19, 0.075, 18), GOLD, { y: 0.615 })
  ];
  const points = [[-0.19, 0.04, 0.07, 0.35], [-0.1, 0.16, 0.075, 0.14], [0, 0.19, 0.085, 0], [0.1, 0.16, 0.075, -0.14], [0.19, 0.04, 0.07, -0.35]];
  for (const [x, z, h, rz] of points) {
    list.push(part(G.cone(0.058, h, 6), GOLD, { x, y: 0.645 + h / 2, z, rz }));
    list.push(part(G.sphere(1, 5, 3), 0xffe48a, { x: x - Math.sin(rz) * h / 2, y: 0.65 + h, z, s: 0.025 }));
  }
  for (const [x, z] of [[-0.12, 0.168], [0, 0.208], [0.12, 0.168]]) {
    list.push(part(G.sphere(1, 6, 4), PAL.danger, { x, y: 0.615, z, sx: 0.034, sy: 0.03, sz: 0.018 }));
  }
  return list;
}

// Red cape behind the tank with a wavy hem and ermine edging.
function capeParts() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.42, 0.22);
  shape.quadraticCurveTo(-0.62, -0.2, -0.68, -0.68);
  for (let i = 0; i < 4; i++) shape.quadraticCurveTo(-0.51 + i * 0.34, -0.78, -0.34 + i * 0.34, -0.69);
  shape.quadraticCurveTo(0.62, -0.2, 0.42, 0.22);
  const cloth = new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: false, curveSegments: 3 });
  const list = [part(cloth, ROYAL, { z: -0.31 })];
  cloth.dispose();
  list.push(...ermineParts());
  return list;
}
function ermineParts() {
  const path = [[-0.43, 0.18], [-0.56, -0.24], [-0.66, -0.64], [-0.34, -0.69], [0, -0.7], [0.34, -0.69], [0.66, -0.64], [0.56, -0.24], [0.43, 0.18]];
  const curve = new THREE.CatmullRomCurve3(path.map(([x, y]) => new THREE.Vector3(x, y, -0.22)));
  const tube = new THREE.TubeGeometry(curve, 36, 0.065, 6);
  const list = [part(tube, ERMINE)];
  tube.dispose();
  const p = new THREE.Vector3();
  for (let i = 1; i < 14; i++) {
    curve.getPointAt(i / 14, p);
    list.push(part(G.sphere(1, 5, 3), 0x241820, { x: p.x + (i % 2 ? 0.018 : -0.018), y: p.y, z: p.z + 0.064, sx: 0.017, sy: 0.026, sz: 0.012 }));
  }
  return list;
}

// A porcelain arm ending in a clenched fist; side -1 is the raised fist, +1 holds the scepter.
function armParts(side) {
  const x = side * 0.55, y = 0.13;
  const list = [
    part(G.capsule(0.055, 0.13, 2, 8), CHINA_SHADE, { x: side * 0.47, y: 0.07, z: 0.02, rz: -side * 1.05 }),
    part(G.sphere(1, 8, 6), CHINA, { x, y, z: 0.09, sx: 0.1, sy: 0.095, sz: 0.085 })
  ];
  for (let i = 0; i < 2; i++) list.push(part(G.sphere(1, 6, 4), CHINA, { x: x - side * 0.035, y: y + 0.03 - i * 0.065, z: 0.165, sx: 0.06, sy: 0.034, sz: 0.03 }));
  return list;
}
function scepterParts() {
  const profile = [[0.001, 0], [0.045, 0.01], [0.075, 0.05], [0.085, 0.1], [0.14, 0.14], [0.14, 0.18], [0.001, 0.19]];
  const lathe = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 12);
  const list = [
    part(G.cyl(0.028, 0.028, 0.68, 8), GOLD, { x: 0.57, y: 0.19, z: 0.11 }),
    part(G.sphere(1, 6, 4), GOLD, { x: 0.57, y: -0.16, z: 0.11, s: 0.05 }),
    part(G.cyl(0.05, 0.05, 0.04, 10), GOLD, { x: 0.57, y: 0.52, z: 0.11 }),
    part(lathe, ROYAL, { x: 0.57, y: 0.53, z: 0.11 }),
    part(G.circle(0.11, 12), ROYAL_DARK, { x: 0.57, y: 0.722, z: 0.11, rx: -Math.PI / 2 })
  ];
  lathe.dispose();
  return list;
}

// The shouting mouth: dark cavity, teeth and tongue, scaled as one per mood.
function shoutParts() {
  return [
    part(G.sphere(1, 12, 8), LIP, { sx: 0.18, sy: 0.115, sz: 0.03 }),
    part(G.sphere(1, 8, 5), 0xe0485c, { y: -0.055, z: 0.022, sx: 0.11, sy: 0.048, sz: 0.018 }),
    part(G.box(0.23, 0.04, 0.018), 0xffffff, { y: 0.077, z: 0.032 })
  ];
}

// Mouth per mood: width, height, tilt, shout pulse amount.
const SHOUT = { angry: [1, 1, 0, 0.14], fear: [0.66, 1.1, 0, 0.08], dizzy: [0.85, 0.55, -0.25, 0], ouch: [1.1, 1.15, 0, 0] };
function buildKingRig(body) {
  body.add(coolShade(cachedMesh('king', kingToiletParts, chinaVC)), cachedMesh('crown', crownParts, glossVC));
  body.add(cachedMesh('cape', capeParts, clayVC));
  const fist = coolShade(cachedMesh('fist', () => armParts(-1), chinaVC));
  const scepter = coolShade(cachedMesh('hand', () => armParts(1), chinaVC));
  scepter.add(cachedMesh('scepter', scepterParts, glossVC));
  const mouth = cachedMesh('shout', shoutParts, glossVC, false);
  mouth.position.set(0, 0.07, 0.14);
  body.add(fist, scepter, mouth);
  return { fist, scepter, mouth };
}

function buildKing(body) {
  const { fist, scepter, mouth } = buildKingRig(body);
  const face = boldFace({ eyeR: 0.125, gap: 0.29, lidColor: CHINA_SHADE, mouthW: 0, mouthY: 0, y: 0.31, z: 0.142 });
  face.face.browL.scale.set(2.1, 1.1, 2.1); face.face.browR.scale.set(2.1, 1.1, 2.1);
  let w = 1, h = 1;
  const tick = (t, mood, dt) => {
    const shape = SHOUT[mood] || SHOUT.angry;
    const k = 1 - Math.exp(-14 * dt);
    w += (shape[0] - w) * k; h += (shape[1] - h) * k;
    mouth.scale.set(w, h * (1 + Math.sin(t * 9) * shape[3]), 1);
    mouth.rotation.z = shape[2];
    const rage = mood === 'angry' ? 1 : 0.25;
    fist.position.y = Math.sin(t * 9) * 0.022 * rage;
    scepter.position.y = Math.sin(t * 4.5) * 0.018 * rage;
    if (mood === 'angry') { face.face.browL.rotation.z -= 0.16; face.face.browR.rotation.z += 0.16; }
  };
  return {
    ...face, tick,
    wound: () => woundParts([-0.3, 0.09, 0.145, 0.08], [0.14, -0.3, 0.44, 0.2]),
    cracks: () => [
      ...crackParts([[[-0.39, 0.42], [-0.29, 0.31], [-0.37, 0.22], [-0.27, 0.11], [-0.33, 0.04]], [[0.39, 0.3], [0.3, 0.22], [0.36, 0.14], [0.27, 0.06]]], () => 0.146, 0.042),
      ...crackParts([[[-0.2, -0.11], [-0.11, -0.2], [-0.19, -0.29], [-0.09, -0.38], [-0.13, -0.45]]], (x, y) => kingBowlZ(x, y) + 0.014, 0.042)
    ]
  };
}
// Front surface of the king's bowl.
function kingBowlZ(x, y) {
  const radius = 0.2 + 0.23 * clamp((y + 0.53) / 0.39);
  return 0.112 + 0.76 * Math.sqrt(Math.max(0, radius * radius - x * x));
}

// ---------------------------------------------------------------- shared behavior
const BUILD = [buildPotty, buildRoll, buildSpray, buildKing];

// Per-instance material clones so one enemy can flash white without flashing its twins.
function ownMaterials(root) {
  const clones = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    let m = clones.get(o.material);
    if (!m) { m = o.material.clone(); clones.set(o.material, m); }
    o.material = m;
  });
  return [...clones.values()];
}

// Per kind: resting face, and how close a flying terd must be to scare it (Potty worries about any in the air).
const REST = ['smug', 'smug', 'smug', 'angry'];
const FEAR_AT = [50, 3, 3, 2];

function moodOf(kind, s, flashing) {
  if (flashing) return 'ouch';
  const hp = s && s.hp01 != null ? s.hp01 : 1;
  if (hp < 0.3) return 'dizzy';
  if (s && s.threatDist < FEAR_AT[kind]) return 'fear';
  return hp < 0.6 && REST[kind] !== 'angry' ? 'sad' : REST[kind];
}

// Pupils follow a world direction even though the holder tumbles.
function aimEyes(face, group, s, mood) {
  let dx = -1, dy = 0.15;
  if (mood === 'fear' && s) {
    // s.x, s.y is the enemy's own world position (game.js passes it); fall back to the holder when it is absent
    const ox = s.x != null ? s.x : group.parent ? group.parent.position.x : 0;
    const oy = s.y != null ? s.y : group.parent ? group.parent.position.y : 0;
    dx = s.threatX - ox; dy = s.threatY - oy;
  }
  const len = Math.hypot(dx, dy) || 1;
  const a = group.parent ? -group.parent.rotation.z : 0;
  const c = Math.cos(a) / len, n = Math.sin(a) / len;
  const reach = mood === 'fear' ? 1 : 0.6;
  face.look((dx * c - dy * n) * reach, (dx * n + dy * c) * reach);
}

// Applied after face.update, which rewrites the brows every frame.
function poseBrows(built, mood, hurt) {
  const { face, eyeR } = built;
  if (mood === 'smug') face.browR.position.y += eyeR * 0.3;          // one raised, superior brow
  if (hurt) {
    face.browL.position.y -= eyeR * 0.28;
    face.browL.rotation.z -= 0.3;
  }
}

function assemble(kind) {
  const group = new THREE.Group(), body = new THREE.Group();
  group.add(body);
  const built = BUILD[kind](body);
  body.add(built.face.group);
  const wound = cachedMesh('wound' + kind, built.wound, clayVC, false);
  // the cracked look includes the wound, so only one of the two overlays is ever drawn (keeps the King at 14 draws)
  const cracks = cachedMesh('cracks' + kind, () => [...built.wound(), ...built.cracks()], clayVC, false);
  wound.visible = cracks.visible = false;
  body.add(wound, cracks);
  return { group, body, built, wound, cracks, materials: ownMaterials(group) };
}

export function createEnemy(kind) {
  kind = clamp(kind | 0, 0, 3);
  const { group, body, built, wound, cracks, materials } = assemble(kind);
  const { face } = built;
  const glows = materials.map((m) => m.emissive.clone());
  const phase = makeRng(0xC1EA + kind * 977).range(0, 6.28);
  let hitT = 0, hitK = 0, mood = '', tremble = false;

  function pulse(dt, t) {
    hitT = Math.max(0, hitT - dt);
    const u = hitT / HIT_TIME;
    const squash = Math.sin(u * Math.PI) * 0.22 * hitK;
    const breathe = Math.sin(t * 2.4 + phase) * 0.012;
    body.scale.set(1 + squash - breathe * 0.5, 1 - squash + breathe, 1 + squash * 0.5);
    body.position.x = tremble ? Math.sin(t * 55 + phase) * 0.009 : 0;
    const glow = u * u * 0.85 * hitK;
    for (let i = 0; i < materials.length; i++) materials[i].emissive.copy(glows[i]).addScalar(glow);
  }

  function update(dt, t, s) {
    const next = moodOf(kind, s, hitT > HIT_TIME * 0.2);
    if (next !== mood) { mood = next; face.set(mood); }
    tremble = mood === 'fear' && s.threatDist < TREMBLE_DIST;
    const hp = s && s.hp01 != null ? s.hp01 : 1;
    wound.visible = hp < 0.6 && hp >= 0.3;
    cracks.visible = hp < 0.3;
    aimEyes(face, group, s, mood);
    face.update(dt, t);
    poseBrows(built, mood, hp < 0.6);
    built.tick(t + phase, mood, dt);
    pulse(dt, t);
  }

  function hit(strength01 = 1) {
    hitK = 0.4 + 0.6 * clamp(strength01);
    hitT = HIT_TIME;
  }

  function dispose() {
    // fused body geometry is shared per kind; only the face geometry and material clones are per instance
    face.whites.geometry.dispose(); face.pupilL.geometry.dispose(); face.lids.geometry.dispose();
    for (const m of materials) m.dispose();
  }

  update(0, 0, null);
  return { group, update, hit, dispose };
}
