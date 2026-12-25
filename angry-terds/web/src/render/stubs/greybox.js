// Greybox stand-ins for the art modules. Same API as the contract, primitive shapes only.
// The build swaps these in for any art module that does not exist yet, so gameplay can be tested first.
import { THREE, G, PAL, TERD_LOOK, clay, gloss, glassy, flat, mesh, makeFace, stretchBetween } from '../kit.js';

export const LAUNCHER_REST_Y = 1.6;
const ANIMAL_COLORS = [PAL.monkey, PAL.llama, PAL.hippo, PAL.cat, PAL.elephant, PAL.cow];
const TERD_R = [0.30, 0.22, 0.28, 0.28, 0.46, 0.36, 0.16, 0.10];
const ENEMY_DIM = [[0.8, 0.5], [0.84, 0.84], [0.5, 0.95], [1.3, 1.5]];
const ENEMY_COL = [PAL.soap, PAL.tp, PAL.spray, PAL.porcelain];
const MAT_COL = [PAL.wood, PAL.glass, PAL.stone];

export function createAnimal(kind) {
  const group = new THREE.Group();
  const body = mesh(G.sphere(0.5, 20, 14), clay(ANIMAL_COLORS[kind]), { y: 0.5 });
  const head = mesh(G.sphere(0.38, 20, 14), clay(ANIMAL_COLORS[kind]), { y: 1.15, x: 0.1 });
  const face = makeFace({ eyeR: 0.09, gap: 0.24, lidColor: ANIMAL_COLORS[kind] });
  face.group.position.set(0.36, 0.05, 0); face.group.rotation.y = Math.PI / 2; head.add(face.group);
  group.add(body, head);
  let aim = 0, anim = null, animT = 0;
  return {
    group,
    update(dt, t) {
      face.update(dt, t);
      let hop = 0;
      if (anim) { animT += dt; const d = anim === 'cheer' ? 0.9 : 0.45; if (animT >= d) anim = null; else hop = Math.abs(Math.sin((animT / d) * Math.PI * (anim === 'cheer' ? 2 : 1))) * 0.35; }
      body.scale.set(1 + aim * 0.1, (1 - aim * 0.15) * (1 + Math.sin(t * 2.4) * 0.02), 1 + aim * 0.1);
      group.rotation.z = aim * 0.25; body.position.y = 0.5 + hop; head.position.y = 1.15 + hop - aim * 0.1;
    },
    setAim(s) { aim = s; face.set(s > 0.05 ? 'effort' : 'neutral'); },
    play(name) { anim = name; animT = 0; face.set(name === 'sad' ? 'sad' : name === 'cheer' ? 'happy' : 'angry'); },
    lookAt() {}, dispose() {}
  };
}

export function createTerd(kind) {
  const group = new THREE.Group();
  const r = TERD_R[kind];
  const inner = new THREE.Group(); group.add(inner);
  inner.add(mesh(G.sphere(r, 20, 14), gloss(TERD_LOOK[kind].base)));
  let face = null;
  if (kind < 7) { face = makeFace({ eyeR: r * 0.3, gap: r * 0.72, lidColor: TERD_LOOK[kind].base, expression: 'angry' }); face.group.position.set(0, r * 0.1, r * 0.82); inner.add(face.group); }
  return {
    group,
    update(dt, t, s) {
      if (face) { face.update(dt, t); face.set(s.spent ? 'dizzy' : s.aiming ? 'effort' : 'angry'); }
      if (s.spent) { group.rotation.z = s.angle || 0; inner.scale.set(1, 1, 1); }
      else if (s.flying) { const sp = Math.hypot(s.vx, s.vy); const k = Math.min(0.25, sp * 0.015); group.rotation.z = Math.atan2(s.vy, s.vx) * 0.35; inner.scale.set(1 + k, 1 - k * 0.5, 1 - k * 0.5); }
      else { group.rotation.z = 0; inner.scale.set(1, 1, 1); }
    },
    setExpression(name) { if (face) face.set(name); }, dispose() {}
  };
}

export function createEnemy(kind) {
  const group = new THREE.Group();
  const [w, h] = ENEMY_DIM[kind];
  const mat = clay(ENEMY_COL[kind], { unique: true });
  const body = kind === 1 ? mesh(G.cyl(w / 2, w / 2, 0.7, 24), mat, { rx: Math.PI / 2 }) : mesh(G.rbox(w, h, 0.7, 0.1), mat);
  group.add(body);
  const face = makeFace({ eyeR: Math.min(w, h) * 0.16, gap: Math.min(w, h) * 0.5, lidColor: ENEMY_COL[kind], expression: 'smug' });
  face.group.position.set(0, h * 0.1, 0.36); group.add(face.group);
  let flashT = 0;
  return {
    group,
    update(dt, t, s) {
      face.update(dt, t);
      face.set(s.hp01 < 0.3 ? 'dizzy' : s.threatDist < 3 ? 'fear' : s.hp01 < 0.6 ? 'sad' : 'smug');
      if (s.threatDist < 6) face.look((s.threatX - group.parent.position.x) * 0.3, (s.threatY - group.parent.position.y) * 0.3);
      if (flashT > 0) { flashT = Math.max(0, flashT - dt); mat.emissive.setScalar(flashT * 3); const k = 1 + flashT; group.scale.set(k, 1 / k, 1); } else group.scale.set(1, 1, 1);
    },
    hit(strength) { flashT = 0.12 + 0.1 * strength; },
    dispose() { mat.dispose(); }
  };
}

export function createEnvironment(theme, bounds) {
  const group = new THREE.Group();
  const sky = [0x49d0ee, 0xf3b7cf, 0x241845, 0xf08a4f][theme] ?? 0x49d0ee;
  const groundCol = [PAL.grass, 0xeaf4ff, 0x5a4a7a, 0x4a3a3a][theme] ?? PAL.grass;
  const back = mesh(G.plane(400, 200), flat(sky), { z: -40, y: 40, cast: false });
  const ground = mesh(G.box(bounds.maxX - bounds.minX + 60, 7, 17), clay(groundCol, { rough: 0.95 }), { x: (bounds.minX + bounds.maxX) / 2, y: -3.5, z: -5.5, cast: false, receive: true });
  group.add(back, ground);
  return { group, update() {}, setQuality() {}, dispose() {} };
}

export function createBlock(mat, shape, w, h) {
  const group = new THREE.Group();
  const material = mat === 1 ? glassy(PAL.glass, 0.5, { unique: true }) : clay(MAT_COL[mat], { unique: true });
  let geo;
  if (shape === 1) geo = G.cyl(w / 2, w / 2, 0.9, 24);
  else if (shape === 2) { const s = new THREE.Shape(); s.moveTo(-w / 2, -h / 3); s.lineTo(w / 2, -h / 3); s.lineTo(0, (2 * h) / 3); s.closePath(); geo = new THREE.ExtrudeGeometry(s, { depth: 0.9, bevelEnabled: false }); geo.translate(0, 0, -0.45); }
  else geo = G.rbox(w, h, 0.9, 0.05, 2);
  const m = mesh(geo, material, { receive: true });
  if (shape === 1) m.rotation.x = Math.PI / 2;
  group.add(m);
  return { group, setDamage(level) { material.color.set(MAT_COL[mat]).multiplyScalar(1 - level * 0.22); }, dispose() { material.dispose(); } };
}

export function createStatic(w, h, theme) {
  const group = new THREE.Group();
  group.add(mesh(G.box(w, h, 1.4), clay([PAL.dirt, 0x9fb6d6, 0x6e5a8a, 0x4a3f44][theme] ?? PAL.dirt), { receive: true }));
  return { group, dispose() {} };
}

// world-extra.js stand-ins (snow and volcano worlds)
export const createSnowEnvironment = (bounds) => createEnvironment(1, bounds);
export const createVolcanoEnvironment = (bounds) => createEnvironment(3, bounds);
export const createExtraStatic = (w, h, theme) => createStatic(w, h, theme);

export function createLauncher() {
  const group = new THREE.Group();
  const wood = clay(PAL.woodDark);
  group.add(mesh(G.cyl(0.07, 0.09, 1.2, 10), wood, { y: 0.6 }));
  group.add(mesh(G.cyl(0.06, 0.07, 0.8, 10), wood, { x: -0.22, y: 1.5, rz: 0.4 }), mesh(G.cyl(0.06, 0.07, 0.8, 10), wood, { x: 0.22, y: 1.5, rz: -0.4 }));
  const forkLeft = new THREE.Vector3(-0.36, 1.82, 0.12), forkRight = new THREE.Vector3(0.36, 1.82, -0.12);
  const bandMat = clay(0xf2f2f2, { rough: 0.9 });
  const bandL = mesh(G.limb(0.035, 1), bandMat, { cast: false }), bandR = mesh(G.limb(0.035, 1), bandMat, { cast: false });
  const pouch = mesh(G.sphere(0.12, 10, 8), clay(PAL.turdDark), { sz: 0.5, cast: false });
  group.add(bandL, bandR, pouch);
  const local = new THREE.Vector3();
  const rest = () => { stretchBetween(bandL, forkLeft.x, forkLeft.y, forkLeft.z, 0, LAUNCHER_REST_Y, 0); stretchBetween(bandR, forkRight.x, forkRight.y, forkRight.z, 0, LAUNCHER_REST_Y, 0); pouch.position.set(0, LAUNCHER_REST_Y, 0); };
  rest();
  return {
    group, forkLeft, forkRight,
    setPouch(x, y, visible) {
      if (!visible) { rest(); return; }
      local.set(x, y, 0); group.worldToLocal(local);
      stretchBetween(bandL, forkLeft.x, forkLeft.y, forkLeft.z, local.x, local.y, 0); stretchBetween(bandR, forkRight.x, forkRight.y, forkRight.z, local.x, local.y, 0);
      pouch.position.set(local.x, local.y, 0);
    },
    update() {}, dispose() {}
  };
}

export function createVfx(scene) {
  const N = 160;
  const im = new THREE.InstancedMesh(G.sphere(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), N);
  im.frustumCulled = false; im.castShadow = false; scene.add(im);
  const p = new Float32Array(N * 6); const life = new Float32Array(N); let next = 0;
  const m = new THREE.Matrix4(), c = new THREE.Color();
  const hide = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < N; i++) im.setMatrixAt(i, hide);
  let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  function emit(x, y, vx, vy, color, size, ttl) { const i = next; next = (next + 1) % N; p[i * 6] = x; p[i * 6 + 1] = y; p[i * 6 + 2] = vx; p[i * 6 + 3] = vy; p[i * 6 + 4] = size; life[i] = ttl; p[i * 6 + 5] = ttl; im.setColorAt(i, c.set(color)); if (im.instanceColor) im.instanceColor.needsUpdate = true; }
  function burst(x, y, n, speed, color, size = 1) { for (let i = 0; i < n; i++) { const a = rnd() * 6.283, s = speed * (0.3 + rnd()); emit(x, y, Math.cos(a) * s, Math.sin(a) * s + speed * 0.4, color, size * (0.6 + rnd()), 0.5 + rnd() * 0.5); } }
  return {
    splat(x, y, kind, nx, ny, strength) { burst(x, y, 6 + ((strength * 8) | 0), 4, TERD_LOOK[kind].splat, 1.2); },
    stain() {}, debris(x, y, mat) { burst(x, y, 10, 5, MAT_COL[mat], 1.6); }, poof(x, y, k) { burst(x, y, 14, 4, ENEMY_COL[k], 1.8); },
    explosion(x, y, r) { burst(x, y, 30, 4 * r, 0xffc24a, 2.2); }, trail(x, y, vx, vy, kind) { if (rnd() < 0.5) emit(x, y, -vx * 0.05, -vy * 0.05, TERD_LOOK[kind].light, 0.8, 0.35); },
    acid(x, y, r) { burst(x, y, 16, 2 * r, PAL.hurl, 1.5); }, dust(x, y, s) { burst(x, y, 4 + ((s * 6) | 0), 2, 0xd8c8a8, 1.3); }, confetti(x, y) { burst(x, y, 30, 7, 0xff5a8a, 1.4); }, ring(x, y, r) { burst(x, y, 18, 3 * r, 0xffffff, 1); },
    update(dt) {
      for (let i = 0; i < N; i++) { if (life[i] <= 0) continue; life[i] -= dt; p[i * 6 + 3] -= 9.8 * dt; p[i * 6] += p[i * 6 + 2] * dt; p[i * 6 + 1] += p[i * 6 + 3] * dt; const s = life[i] > 0 ? p[i * 6 + 4] * Math.max(0, life[i] / p[i * 6 + 5]) : 0; m.makeScale(s, s, s); m.setPosition(p[i * 6], p[i * 6 + 1], 0.6); im.setMatrixAt(i, m); }
      im.instanceMatrix.needsUpdate = true;
    },
    clear() { life.fill(0); for (let i = 0; i < N; i++) im.setMatrixAt(i, hide); im.instanceMatrix.needsUpdate = true; }, setQuality() {}, dispose() { scene.remove(im); }
  };
}
