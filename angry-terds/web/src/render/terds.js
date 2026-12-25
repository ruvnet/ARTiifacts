// Terds: the eight projectile kinds. Each is built facing the camera (+Z) inside its collider circle,
// origin at the circle center. The terd owns group.rotation.z (bank in flight, physics roll once spent).
import { THREE, PAL, TERD_LOOK, G, glassy, clayVC, glossVC, matteVC, part, fuse, makeFace, makeRng, clamp, damp, shade } from './kit.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

// Collider radii, mirror of the "Kinds" table in docs/CONTRACT.md.
const RADIUS = [0.30, 0.22, 0.28, 0.28, 0.46, 0.36, 0.16, 0.10];

// ---------------------------------------------------------------- shared geometry (built once per kind)
const geoCache = new Map();
function cachedGeo(key, makeParts) {
  let g = geoCache.get(key);
  if (!g) { const m = fuse(makeParts()); g = m.geometry; geoCache.set(key, g); }
  return g;
}
function cachedMesh(key, makeParts, material, cast = true) {
  const m = new THREE.Mesh(cachedGeo(key, makeParts), material);
  m.castShadow = cast; m.receiveShadow = false;
  return m;
}

// A unit sphere pushed around by low-frequency noise: hand-rolled clay instead of a perfect ball.
function blobGeo(ws, hs, amp, seed) {
  let g = new THREE.SphereGeometry(1, ws, hs);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-4);
  const p = g.attributes.position, r = makeRng(seed);
  const a = r.range(0, 6.28), b = r.range(0, 6.28), c = r.range(0, 6.28);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = Math.sin(x * 2.6 + a) * Math.sin(y * 3.1 + b) + 0.6 * Math.sin(z * 3.4 + c + x * 1.7);
    const k = 1 + amp * n;
    p.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}

// Weld a geometry and push its vertices along their normals with the same noise (lumpy coils, not CG tubes).
function lumpy(geo, amp, seed) {
  geo.deleteAttribute('uv');
  let g = mergeVertices(geo, 1e-4);
  g.computeVertexNormals();
  const p = g.attributes.position, nrm = g.attributes.normal, r = makeRng(seed);
  const a = r.range(0, 6.28), b = r.range(0, 6.28);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = Math.sin(x * 23 + a) * Math.sin(y * 19 + b) + 0.5 * Math.sin((x + y) * 31 + z * 17);
    p.setXYZ(i, x + nrm.getX(i) * amp * n, y + nrm.getY(i) * amp * n, z + nrm.getZ(i) * amp * n);
  }
  g.computeVertexNormals();
  return g;
}

// Kit workaround: makeFace does not expose its mouth meshes, so find them among the face children.
function mouthOf(face) {
  const out = { lip: null, hole: null, teeth: null };
  for (const k of face.group.children) {
    if (k === face.whites || k === face.pupilL || k === face.pupilR || k === face.lids || k === face.browL || k === face.browR) continue;
    const type = k.geometry ? k.geometry.type : '';
    if (type === 'TorusGeometry') out.lip = k; else if (type === 'SphereGeometry') out.hole = k; else out.teeth = k;
  }
  return out;
}
// Kit workaround: one eye bigger than the other. The fused eye meshes hold the left eye first, then the right.
function enlargeRightEye(face, k, half) {
  for (const m of [face.whites, face.lids]) {
    const p = m.geometry.attributes.position;
    for (let i = p.count >> 1; i < p.count; i++) p.setXYZ(i, half + (p.getX(i) - half) * k, p.getY(i) * k, p.getZ(i) * k);
    p.needsUpdate = true; m.geometry.computeBoundingSphere();
  }
}

// ---------------------------------------------------------------- per-kind builders
// Each returns { face, extras: Object3D[], tick(dt, t, energy) | null, faceFix(face) | null, align: boolean }.
function buildTurd(r, body) {
  const L = TERD_LOOK[0];
  body.add(cachedMesh('turd', () => [
    part(G.sphere(1, 18, 10), shade(L.base, -0.1), { x: 0, y: -0.43 * r, sx: 0.9 * r, sy: 0.47 * r, sz: 0.8 * r }),
    part(G.sphere(1, 16, 9), L.base, { x: 0.03 * r, y: 0.06 * r, sx: 0.72 * r, sy: 0.4 * r, sz: 0.64 * r, rz: 0.06 }),
    part(G.sphere(1, 14, 8), shade(L.base, 0.07), { x: -0.03 * r, y: 0.47 * r, sx: 0.48 * r, sy: 0.31 * r, sz: 0.44 * r, rz: -0.08 }),
    part(G.sphere(1, 10, 6), shade(L.base, 0.12), { x: 0.03 * r, y: 0.72 * r, sx: 0.24 * r, sy: 0.2 * r, sz: 0.23 * r }),
    part(G.sphere(1, 8, 5), L.light, { x: 0.17 * r, y: 0.84 * r, sx: 0.15 * r, sy: 0.11 * r, sz: 0.13 * r, rz: -0.5 }),
    // dark seams between the rounds so the swirl reads at small sizes
    part(G.sphere(1, 12, 4), L.dark, { x: 0.02 * r, y: -0.2 * r, sx: 0.76 * r, sy: 0.1 * r, sz: 0.68 * r }),
    part(G.sphere(1, 12, 4), L.dark, { y: 0.3 * r, sx: 0.5 * r, sy: 0.08 * r, sz: 0.46 * r })
  ], glossVC));
  const eyeR = 0.25 * r;
  const face = makeFace({ eyeR, gap: 0.6 * r, lidColor: L.base, browColor: 0x24120a, browW: eyeR * 2.5, mouthW: 0.42 * r, mouthY: -0.47 * r, expression: 'angry' });
  face.group.position.set(0.01 * r, 0.0, 0.6 * r);
  face.group.rotation.x = -0.36;
  face.browL.scale.set(1.9, 1, 1.9); face.browR.scale.set(1.9, 1, 1.9);
  body.add(face.group);
  return { face };
}

function buildSpit(r, body, mini) {
  const L = TERD_LOOK[mini ? 6 : 1];
  const key = mini ? 'glob' : 'spit';
  const shell = new THREE.Mesh(cachedGeo(key, () => [part(blobGeo(mini ? 14 : 18, mini ? 9 : 11, 0.05, 31), 0xffffff, { sx: 0.97 * r, sy: 0.93 * r, sz: 0.9 * r })]), glassy(mini ? 0xbfe8d6 : 0xb4e6d2, 0.74));
  shell.castShadow = true; shell.renderOrder = 2;
  const rr = makeRng(mini ? 77 : 78);
  const bubbles = cachedMesh(key + 'b', () => {
    const list = [];
    const n = mini ? 3 : 6;
    for (let i = 0; i < n; i++) {
      const a = rr.range(0, 6.28), d = rr.range(0.25, 0.62) * r, s = rr.range(0.1, 0.2) * r;
      list.push(part(G.sphere(1, 8, 5), i % 2 ? 0xffffff : L.dark, { x: Math.cos(a) * d, y: Math.sin(a) * d * 0.9 - 0.1 * r, z: rr.range(-0.3, 0.25) * r, s }));
    }
    list.push(part(G.sphere(1, 10, 6), 0x6fc7ae, { y: -0.14 * r, z: -0.12 * r, sx: 0.6 * r, sy: 0.52 * r, sz: 0.45 * r }));
    // wet highlight on the outside
    list.push(part(G.sphere(1, 8, 5), 0xffffff, { x: -0.42 * r, y: 0.6 * r, z: 0.52 * r, sx: 0.2 * r, sy: 0.1 * r, sz: 0.06 * r, rz: 0.6 }));
    return list;
  }, glossVC, false);
  body.add(bubbles, shell);
  const eyeR = (mini ? 0.3 : 0.27) * r;
  const face = makeFace({ eyeR, gap: (mini ? 0.72 : 0.66) * r, lidColor: shade(L.dark, 0.1), browColor: 0x2c6b5c, browW: eyeR * 2.2, mouthW: mini ? 0 : 0.34 * r, mouthY: -0.5 * r, mouthColor: 0x2c6b5c, expression: 'angry' });
  face.group.position.set(0, (mini ? 0.02 : 0.1) * r, 0.74 * r);
  face.browL.scale.set(1.5, 1, 1.5); face.browR.scale.set(1.5, 1, 1.5);
  body.add(face.group);
  return {
    face,
    tick(dt, t, energy) {
      const w = Math.sin(t * 9.5) * (0.035 + 0.05 * energy);
      shell.scale.set(1 + w, 1 - w, 1 + w * 0.5);
      bubbles.rotation.z = Math.sin(t * 2.3) * 0.25;
      bubbles.position.y = Math.sin(t * 3.1) * 0.03 * r;
    }
  };
}

function buildSquirt(r, body) {
  const L = TERD_LOOK[2];
  body.add(cachedMesh('squirt', () => [
    part(blobGeo(18, 11, 0.07, 12), L.base, { y: 0.1 * r, sx: 0.93 * r, sy: 0.8 * r, sz: 0.8 * r }),
    part(G.sphere(1, 10, 6), L.dark, { x: -0.52 * r, y: -0.52 * r, sx: 0.36 * r, sy: 0.3 * r, sz: 0.4 * r }),
    part(G.sphere(1, 10, 6), L.dark, { x: 0.02 * r, y: -0.62 * r, sx: 0.42 * r, sy: 0.3 * r, sz: 0.5 * r }),
    part(G.sphere(1, 10, 6), L.dark, { x: 0.52 * r, y: -0.48 * r, sx: 0.34 * r, sy: 0.3 * r, sz: 0.4 * r }),
    part(G.sphere(1, 8, 5), L.dark, { x: -0.3 * r, y: -0.84 * r, sx: 0.11 * r, sy: 0.14 * r, sz: 0.11 * r }),
    part(G.sphere(1, 8, 5), L.dark, { x: 0.36 * r, y: -0.8 * r, sx: 0.1 * r, sy: 0.16 * r, sz: 0.1 * r }),
    part(G.sphere(1, 8, 5), L.light, { x: -0.3 * r, y: 0.66 * r, z: 0.3 * r, sx: 0.3 * r, sy: 0.16 * r, sz: 0.22 * r, rz: 0.5 }),
    part(G.sphere(1, 8, 5), L.light, { x: 0.42 * r, y: 0.5 * r, z: 0.2 * r, sx: 0.2 * r, sy: 0.12 * r, sz: 0.18 * r, rz: -0.7 }),
    // queasy green cheeks
    part(G.sphere(1, 8, 5), 0xb9b83a, { x: -0.58 * r, y: -0.14 * r, z: 0.55 * r, sx: 0.17 * r, sy: 0.11 * r, sz: 0.08 * r }),
    part(G.sphere(1, 8, 5), 0xb9b83a, { x: 0.58 * r, y: -0.14 * r, z: 0.55 * r, sx: 0.17 * r, sy: 0.11 * r, sz: 0.08 * r })
  ], glossVC));
  const eyeR = 0.25 * r;
  const face = makeFace({ eyeR, gap: 0.62 * r, lidColor: L.base, browColor: 0x5a3a08, browW: eyeR * 2.3, mouthW: 0.36 * r, mouthY: -0.48 * r, mouthColor: 0x5a3a08, expression: 'angry' });
  face.group.position.set(0, 0.2 * r, 0.7 * r);
  face.browL.scale.set(1.6, 1, 1.6); face.browR.scale.set(1.6, 1, 1.6);
  const m = mouthOf(face);
  if (m.lip) m.lip.rotation.z = Math.PI + 0.3;          // crooked, queasy mouth
  body.add(face.group);
  return { face };
}

function buildHurl(r, body) {
  const L = TERD_LOOK[3];
  const rr = makeRng(303);
  body.add(cachedMesh('hurl', () => {
    const list = [part(blobGeo(18, 11, 0.06, 44), L.base, { sx: 0.91 * r, sy: 0.87 * r, sz: 0.82 * r })];
    list.push(part(G.sphere(1, 8, 5), L.light, { x: -0.36 * r, y: 0.6 * r, z: 0.36 * r, sx: 0.3 * r, sy: 0.15 * r, sz: 0.2 * r, rz: 0.5 }));
    // chunks: orange and yellow cubes pressed into the surface, kept off the face
    const spots = [[-0.74, 0.3], [-0.62, -0.5], [0.78, 0.12], [0.6, -0.55], [0.1, 0.8], [0.52, 0.66], [-0.16, -0.84], [-0.86, -0.1], [0.3, -0.8], [-0.44, 0.74], [0.86, -0.24]];
    spots.forEach(([x, y], i) => {
      const z = Math.sqrt(Math.max(0.02, 1 - x * x - y * y)) * 0.84;
      const s = rr.range(0.12, 0.19) * r;
      list.push(part(G.box(1, 1, 1), i % 3 === 0 ? PAL.hurlChunk2 : PAL.hurlChunk, { x: x * 0.86 * r, y: y * 0.82 * r, z: z * r * 0.93, s, rx: rr.range(0, 3), ry: rr.range(0, 3), rz: rr.range(0, 3) }));
    });
    list.push(part(G.sphere(1, 8, 5), L.dark, { x: 0.2 * r, y: -0.84 * r, z: 0.1 * r, sx: 0.1 * r, sy: 0.12 * r, sz: 0.1 * r }));
    return list;
  }, glossVC));
  const eyeR = 0.2 * r, half = 0.3 * r, big = 1.55;
  const face = makeFace({ eyeR, gap: half * 2, lidColor: L.base, browColor: 0x3d5f0c, browW: eyeR * 2.4, mouthW: 0.4 * r, mouthY: -0.6 * r, mouthColor: 0x3d5f0c, expression: 'angry' });
  enlargeRightEye(face, big, half);
  face.group.position.set(-0.06 * r, 0.08 * r, 0.72 * r);
  face.browL.scale.set(1.6, 1, 1.6); face.browR.scale.set(1.6, big, 1.6);
  body.add(face.group);
  return {
    face,
    // runs after face.update: the kit resets pupil and brow transforms every frame
    faceFix() {
      const p = face.pupilR, b = face.browR;
      p.scale.multiplyScalar(big);
      p.position.set(half + (p.position.x - half) * big, p.position.y * big, p.position.z * big);
      b.position.y *= big; b.position.z *= big;
    }
  };
}

function buildBoulder(r, body) {
  const L = TERD_LOOK[4];
  const rr = makeRng(909);
  body.add(cachedMesh('boulder', () => {
    const list = [part(blobGeo(18, 11, 0.035, 5), L.base, { s: 0.96 * r })];
    const lumps = [[-0.5, 0.55, 0.3], [0.62, 0.36, 0.26], [0.45, -0.6, 0.3], [-0.66, -0.36, 0.26], [0.0, 0.84, 0.22]];
    for (const [x, y, s] of lumps) {
      const z = Math.sqrt(Math.max(0.02, 1 - x * x - y * y));
      list.push(part(G.sphere(1, 8, 5), L.dark, { x: x * 0.9 * r, y: y * 0.9 * r, z: z * 0.84 * r, sx: s * r, sy: s * 0.8 * r, sz: s * 0.45 * r }));
    }
    for (let i = 0; i < 8; i++) {
      const a = rr.range(0, 6.28), d = rr.range(0.5, 0.86);
      const x = Math.cos(a) * d, y = Math.sin(a) * d, z = Math.sqrt(Math.max(0.02, 1 - x * x - y * y));
      list.push(part(G.box(0.34, 0.035, 0.035), i % 2 ? PAL.straw : shade(PAL.straw, -0.18), { x: x * 0.93 * r, y: y * 0.93 * r, z: z * 0.93 * r, s: r * rr.range(0.8, 1.2), rz: rr.range(0, 3.14), ry: -x * 0.9 }));
    }
    // heavy brow ridge
    list.push(part(G.sphere(1, 10, 6), L.dark, { y: 0.43 * r, z: 0.76 * r, sx: 0.56 * r, sy: 0.12 * r, sz: 0.2 * r }));
    return list;
  }, matteVC));
  const eyeR = 0.2 * r;
  const face = makeFace({ eyeR, gap: 0.52 * r, lidColor: L.base, browColor: 0x17100a, browW: eyeR * 2.5, mouthW: 0.36 * r, mouthY: -0.46 * r, expression: 'angry' });
  face.group.position.set(0, 0.1 * r, 0.86 * r);
  face.browL.scale.set(1.9, 1, 1.9); face.browR.scale.set(1.9, 1, 1.9);
  body.add(face.group);
  // two flies on tilted orbits
  const flyParts = () => [
    part(G.sphere(1, 6, 4), 0x1c1c22, { sx: 0.05, sy: 0.04, sz: 0.04 }),
    part(G.sphere(1, 5, 3), 0xe8f4ff, { x: -0.01, y: 0.04, z: 0.035, sx: 0.045, sy: 0.012, sz: 0.03, rx: 0.5 }),
    part(G.sphere(1, 5, 3), 0xe8f4ff, { x: -0.01, y: 0.04, z: -0.035, sx: 0.045, sy: 0.012, sz: 0.03, rx: -0.5 })
  ];
  const flyA = cachedMesh('fly', flyParts, glossVC, false), flyB = cachedMesh('fly', flyParts, glossVC, false);
  const flies = new THREE.Group(); flies.add(flyA, flyB);
  return {
    face, extras: [flies],
    tick(dt, t) {
      const a = t * 3.1, b = t * 2.5 + 2.1, R = r * 1.3;
      flyA.position.set(Math.cos(a) * R * 0.8, Math.sin(a * 1.9) * r * 0.2 + r * 1.0, Math.sin(a) * R * 0.6);
      flyA.rotation.y = -a - 1.57; flyA.scale.y = 1 + Math.sin(t * 60) * 0.5;
      flyB.position.set(Math.cos(-b) * R, Math.sin(b * 1.7) * r * 0.25 + r * 0.72, Math.sin(-b) * R * 0.7);
      flyB.rotation.y = b + 1.57; flyB.scale.y = 1 + Math.cos(t * 57) * 0.5;
    }
  };
}

class Spiral extends THREE.Curve {
  constructor(r) { super(); this.r = r; }
  // a coil winding inward over a low dome, like a pat seen from above, turned to face the camera
  getPoint(u, target = new THREE.Vector3()) {
    const r = this.r, a = Math.PI * 0.5 - (1 - u) * Math.PI * 2 * 2.35, rho = (0.83 - 0.7 * u) * r;
    const z = 0.4 * r * Math.sqrt(Math.max(0, 1 - (rho / (1.02 * r)) ** 2));
    return target.set(Math.cos(a) * rho, Math.sin(a) * rho, z);
  }
}
function buildCowpie(r, body) {
  const L = TERD_LOOK[5];
  body.add(cachedMesh('cowpie', () => {
    const sp = new Spiral(r);
    const a = sp.getPoint(0), b = sp.getPoint(1);
    return [
      part(blobGeo(20, 8, 0.03, 8), L.dark, { sx: 0.97 * r, sy: 0.96 * r, sz: 0.46 * r }),
      part(lumpy(new THREE.TubeGeometry(sp, 50, 0.15 * r, 5, false), 0.01 * r / 0.36, 3), L.base, {}),
      part(G.sphere(1, 8, 5), L.base, { x: a.x, y: a.y, z: a.z, s: 0.15 * r }),
      part(G.sphere(1, 8, 5), L.light, { x: b.x, y: b.y + 0.03 * r, z: b.z + 0.03 * r, s: 0.17 * r })
    ];
  }, glossVC));
  const face = makeFace({ eyeR: 0.2 * r, gap: 0.56 * r, lidColor: L.base, browColor: 0x1f1708, browW: 0.2 * r * 2.4, mouthW: 0.36 * r, mouthY: -0.5 * r, expression: 'angry' });
  face.group.position.set(0, 0.02 * r, 0.56 * r);
  face.browL.scale.set(1.9, 1, 1.9); face.browR.scale.set(1.9, 1, 1.9);
  body.add(face.group);
  const gas = cachedMesh('gas', () => [
    part(G.sphere(1, 8, 5), 0xffffff, { x: -0.03, y: 0.0, s: 0.075 }),
    part(G.sphere(1, 7, 4), 0xffffff, { x: 0.06, y: 0.1, s: 0.055 }),
    part(G.sphere(1, 6, 4), 0xffffff, { x: -0.02, y: 0.18, s: 0.036 })
  ], glassy(0x9bd430, 0.6), false);
  gas.renderOrder = 3;
  return {
    face, extras: [gas],
    tick(dt, t) {
      const k = (t * 0.55) % 1;
      gas.position.set(Math.sin(t * 2.2) * 0.03, r * 1.02 + k * 0.1, 0.05);
      gas.rotation.z = Math.sin(t * 1.7) * 0.3;
      const s = 0.75 + 0.45 * Math.sin(k * Math.PI);
      gas.scale.set(s, s, s);
    }
  };
}

function buildDroplet(r, body) {
  const L = TERD_LOOK[7];
  body.add(cachedMesh('droplet', () => [
    part(G.sphere(1, 10, 7), L.base, { x: 0.18 * r, s: 0.8 * r }),
    part(G.cone(0.62 * r, 0.95 * r, 9), L.base, { x: -0.5 * r, rz: Math.PI / 2 }),
    part(G.sphere(1, 6, 4), L.light, { x: 0.36 * r, y: 0.3 * r, z: 0.5 * r, s: 0.22 * r })
  ], glossVC));
  return { face: null };
}

const BUILD = [buildTurd, (r, b) => buildSpit(r, b, false), buildSquirt, buildHurl, buildBoulder, buildCowpie, (r, b) => buildSpit(r, b, true), buildDroplet];
let terdSeed = 1;

// ---------------------------------------------------------------- factory
export function createTerd(kind) {
  kind = clamp(kind | 0, 0, 7);
  const r = RADIUS[kind];
  const group = new THREE.Group();            // the lead sets position, the terd owns rotation.z
  const spin = new THREE.Group(), stretch = new THREE.Group(), unspin = new THREE.Group(), body = new THREE.Group();
  group.add(spin); spin.add(stretch); stretch.add(unspin); unspin.add(body);
  const built = BUILD[kind](r, body);
  const face = built.face;
  const tick = built.tick || null, faceFix = built.faceFix || null;
  const upright = new THREE.Group();          // counter-rotated: flies and gas stay above a rolling terd
  upright.userData.deco = true;               // outside the collider on purpose
  group.add(upright);
  if (built.extras) for (const e of built.extras) upright.add(e);
  const align = kind === 7;                   // the droplet has no face to keep upright: it points along its path
  const phase = makeRng(0x7E2D + terdSeed++ * 131).range(0, 6.28);

  let mode = 0;                               // 0 idle, 1 aiming, 2 flying, 3 spent
  let st = 1, axis = 0, tilt = 0, rollOff = 0, squashT = 0, impactAxis = 0;

  function update(dt, t, s) {
    const vx = (s && s.vx) || 0, vy = (s && s.vy) || 0;
    const speed = Math.sqrt(vx * vx + vy * vy);
    const next = s && s.spent ? 3 : s && s.flying ? 2 : s && s.aiming ? 1 : 0;
    if (next !== mode) {
      if (next === 3) {
        rollOff = group.rotation.z - (s.angle || 0);
        while (rollOff > Math.PI) rollOff -= Math.PI * 2;
        while (rollOff < -Math.PI) rollOff += Math.PI * 2;
        squashT = 0.3; impactAxis = axis;
        if (face) face.set('dizzy');
      } else if (next === 1) { if (face) face.set('effort'); }
      else if (face) face.set('angry');
      mode = next;
    }
    let targetSt = 1, wob = 0;
    if (mode === 2) {
      const velA = Math.atan2(vy, vx);
      if (align) tilt = velA;
      else {
        const want = speed > 0.5 ? clamp(Math.atan2(vy, Math.abs(vx)), -1.1, 1.1) * 0.62 * (vx >= 0 ? 1 : -1) : 0;
        tilt = damp(tilt, want, 12, dt);
      }
      group.rotation.z = tilt;
      axis = velA - tilt;
      targetSt = 1 + 0.25 * clamp(speed / 13);
      if (face) face.look(Math.cos(axis) * 0.8, Math.sin(axis) * 0.8);
      st = damp(st, targetSt, 14, dt);
    } else if (mode === 3) {
      rollOff = damp(rollOff, 0, 9, dt);
      group.rotation.z = (s.angle || 0) + rollOff;
      axis = impactAxis;
      if (squashT > 0) {
        squashT = Math.max(0, squashT - dt);
        const u = 1 - squashT / 0.3;
        st = 1 - 0.3 * Math.exp(-5 * u) * Math.cos(u * 17);
      } else st = damp(st, 1, 14, dt);
      if (face) face.look(0, 0);
    } else {
      tilt = damp(tilt, 0, 10, dt);
      group.rotation.z = tilt;
      axis = Math.PI / 2;
      if (mode === 1) { targetSt = 0.86; wob = Math.sin(t * 38 + phase) * 0.012; if (face) face.look(0.7, 0.35); }
      else { targetSt = 1 + Math.sin(t * 2.6 + phase) * 0.025; if (face) face.look(0.45, 0.1); }
      st = damp(st, targetSt, 14, dt) + wob;
    }
    const k = 1 / Math.sqrt(st);
    upright.rotation.z = -group.rotation.z;
    spin.rotation.z = axis; unspin.rotation.z = -axis;
    stretch.scale.set(st, k, k);
    if (face) { face.update(dt, t); if (faceFix) faceFix(); }
    if (tick) tick(dt, t, mode === 2 ? clamp(speed / 13) : 0);
  }

  update(0, 0, null);
  return {
    group, update,
    setExpression(name) { if (face) face.set(name); },
    dispose() {
      // body geometry is shared per kind and stays cached; only the per-instance face meshes are owned
      if (face) { face.whites.geometry.dispose(); face.pupilL.geometry.dispose(); face.lids.geometry.dispose(); }
    }
  };
}
