// World: the three themed environments, building blocks, static ledges and the plunger slingshot.
// Background scenery is unlit with shading and haze baked into vertex colors (cheap, predictable colors);
// everything at the play plane is lit clay.
import { THREE, PAL, G, clay, clayVC, glossVC, matteVC, part, fuse, canvasTex, stretchBetween, makeRng, clamp, shade } from './kit.js';

export const LAUNCHER_REST_Y = 1.6;
const TAU = Math.PI * 2;
const BLOCK_DEPTH = 0.9;
const LEDGE_DEPTH = 1.4;

// ================================================================ geometry helpers
const _col = new THREE.Color(), _haze = new THREE.Color();

function geoFrom(pos, nrm, uv, col) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

// Flat unlit sheet in the XY plane: columns along x, rows from fromY(x) up to toY(x), vertex color by row.
function strip(x0, x1, cols, rows, fromY, toY, colorAt, z = 0) {
  const pos = [], nrm = [], uv = [], col = [];
  const put = (i, j) => {
    const x = x0 + ((x1 - x0) * i) / cols;
    const y = fromY(x) + ((toY(x) - fromY(x)) * j) / rows;
    pos.push(x, y, z); nrm.push(0, 0, 1); uv.push(x, y);
    _col.set(colorAt(x, y, j / rows)); col.push(_col.r, _col.g, _col.b);
  };
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      put(i, j); put(i + 1, j); put(i + 1, j + 1);
      put(i, j); put(i + 1, j + 1); put(i, j + 1);
    }
  }
  return geoFrom(pos, nrm, uv, col);
}

// Fake key light baked into vertex colors (cool shadows, optional glossy highlight), then hazed for distance.
function bake(geo, haze = 0xffffff, amount = 0, shine = 0) {
  const n = geo.attributes.normal, c = geo.attributes.color;
  _haze.set(haze);
  for (let i = 0; i < c.count; i++) {
    const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
    const d = Math.max(0, -0.4 * nx + 0.75 * ny + 0.52 * nz);
    const spark = shine * Math.pow(Math.max(0, -0.24 * nx + 0.45 * ny + 0.86 * nz), 24);
    const k = 0.72 + 0.38 * d;
    _col.setRGB(c.getX(i) * k + spark, c.getY(i) * (k + 0.015) + spark, c.getZ(i) * (k + 0.06) + spark).lerp(_haze, amount);
    c.setXYZ(i, _col.r, _col.g, _col.b);
  }
  return geo;
}

// The renderer tone maps with ACES, which washes unlit color out. Pre-apply the inverse so the screen shows
// the palette: amount 1 is exact, 0 leaves the color alone.
const ACES_IN_INV = new THREE.Matrix3().set(0.59719, 0.35458, 0.04823, 0.076, 0.90834, 0.01566, 0.0284, 0.13383, 0.83777).invert();
const ACES_OUT_INV = new THREE.Matrix3().set(1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602).invert();
const _v = new THREE.Vector3();
function unFilm(y) {
  const v = clamp(y, 0, 0.93);
  const a = 1 - 0.983729 * v, b = 0.0245786 - 0.432951 * v, c = -(0.000090537 + 0.238081 * v);
  return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
}
function grade(geo, amount) {
  const c = geo.attributes.color;
  for (let i = 0; i < c.count; i++) {
    const r = c.getX(i), g = c.getY(i), b = c.getZ(i);
    _v.set(r, g, b).applyMatrix3(ACES_OUT_INV);
    _v.set(unFilm(_v.x), unFilm(_v.y), unFilm(_v.z)).applyMatrix3(ACES_IN_INV).multiplyScalar(0.6);
    c.setXYZ(i, r + (Math.max(0, _v.x) - r) * amount, g + (Math.max(0, _v.y) - g) * amount, b + (Math.max(0, _v.z) - b) * amount);
  }
  return geo;
}

// A list of baked parts that becomes one unlit mesh: add(geometry, color, transform).
function painter(haze, amount, shine = 0) {
  const parts = [];
  return {
    parts, haze, amount,
    add(geo, color, t) { parts.push(bake(part(geo, color, t), haze, amount, shine)); },
    raw(geo) { parts.push(geo); }
  };
}

const tube = (p, a, b, r, color, seg = 10) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / len, dy / len, dz / len));
  const e = new THREE.Euler().setFromQuaternion(q);
  p.add(G.cyl(1, 1, 1, seg), color, { x: a[0] + dx / 2, y: a[1] + dy / 2, z: a[2] + dz / 2, rx: e.x, ry: e.y, rz: e.z, sx: r, sy: len, sz: r });
};

// ================================================================ textures (module cache, shared)
const texCache = new Map();
function tex(key, w, h, draw, repeatX = false, repeatY = false) {
  let t = texCache.get(key);
  if (!t) {
    t = canvasTex(w, h, draw);
    if (repeatX) t.wrapS = THREE.RepeatWrapping;
    if (repeatY) t.wrapT = THREE.RepeatWrapping;
    texCache.set(key, t);
  }
  return t;
}

const css = (c, a = 1) => {
  _col.set(c);
  const h = _col.getHex();
  return `rgba(${(h >> 16) & 255},${(h >> 8) & 255},${h & 255},${a})`;
};

function speckle(ctx, r, x, y, w, h, n, colors, min, max) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = colors[i % colors.length];
    ctx.beginPath();
    ctx.ellipse(x + r() * w, y + r() * h, r.range(min, max), r.range(min, max) * 0.8, r() * 3, 0, TAU);
    ctx.fill();
  }
}

// Draw at x and again one period left and right, so repeating textures have no seam.
const wrapped = (width, fn) => { fn(-width); fn(0); fn(width); };

const radialTex = (key, stops) => tex(key, 128, 128, (c) => {
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, a] of stops) g.addColorStop(at, `rgba(255,255,255,${a})`);
  c.fillStyle = g; c.fillRect(0, 0, 128, 128);
});

const glowTex = () => radialTex('glow', [[0, 0.95], [0.25, 0.5], [0.6, 0.14], [1, 0]]);
const puffTex = () => radialTex('puff', [[0, 0.75], [0.55, 0.45], [1, 0]]);
const bubbleTex = () => tex('bubble', 128, 128, (c) => {
  const g = c.createRadialGradient(64, 64, 30, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,0.08)'); g.addColorStop(0.85, 'rgba(210,240,255,0.55)');
  g.addColorStop(0.95, 'rgba(255,255,255,0.95)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(0, 0, 128, 128);
  c.fillStyle = 'rgba(255,255,255,0.95)';
  c.beginPath(); c.ellipse(42, 40, 14, 8, -0.7, 0, TAU); c.fill();
});

// ================================================================ environment themes
const THEMES = [
  { // backyard
    sky: [[-60, 0xc4f4f4], [3, 0xc4f4f4], [8, 0x8fe6f1], [17, 0x49d0ee], [34, 0x2fb0ea], [60, 0x1e86da]],
    haze: 0xa9e6f0, body: 0xffe27a, glow: 0xffefb0, sunAt: [8, 20, -55], sunR: 2.3,
    top: 0x7ed321, lip: [0x7ed321, 0x55b41c, 0x96e634], stone: [0x8a7767, 0x5b4a40, 0x9b8978], tuft: [0x55b41c, 0x96e634]
  },
  { // bathroom
    sky: [[-60, 0xf6cfa0], [2, 0xf5d0a8], [9, 0xf2b4b0], [18, 0xee8fb4], [34, 0xcf6cae], [60, 0x9a54a0]],
    haze: 0xf6bccb, body: 0xbfe8ff, glow: 0xffffff, sunAt: [4.5, 16.5, -38], sunR: 3,
    top: 0x6fc4cc, lip: [0xf4fbff, 0xe2f3f8, 0xffffff], stone: [0xffffff, 0xdff6ff, 0xffd9ea], tuft: [0xffffff, 0xdff6ff]
  },
  { // Sludge Fair
    sky: [[-60, 0x10123c], [0, 0x2a2a86], [6, 0x3c2a8a], [14, 0x241a62], [30, 0x140e40], [60, 0x0a0724]],
    haze: 0x3a2a78, body: 0xe4ffd0, glow: 0xa040ff, sunAt: [0, 0, -55], sunR: 1,
    top: 0x7a5a8c, lip: [0x7ed321, 0x55b41c, 0x96e634], stone: [0x7d5a8e, 0x5d3f70, 0x9474a4], tuft: [0x55b41c, 0x96e634]
  }
];

function skyColor(stops, y, out) {
  let i = 0;
  while (i < stops.length - 2 && y > stops[i + 1][0]) i++;
  const [y0, c0] = stops[i], [y1, c1] = stops[i + 1];
  return out.set(c0).lerp(_haze.set(c1), clamp((y - y0) / (y1 - y0)));
}

// ---------------------------------------------------------------- environment context
// Collects everything an environment owns so that update, setQuality and dispose stay trivial.
function makeContext(theme, bounds) {
  const th = THEMES[theme];
  const ctx = {
    theme, th, group: new THREE.Group(), owned: [], deco: [], anims: [], layers: [],
    grade: [0.92, 0.45, 0.85][theme], x0: bounds.minX - 30, x1: bounds.maxX + 30, cx: (bounds.minX + bounds.maxX) / 2,
    bounds, rng: makeRng(9001 + theme * 131)
  };
  ctx.material = (params) => { const m = new THREE.MeshBasicMaterial(params); ctx.owned.push(m); return m; };
  ctx.lit = (params) => { const m = new THREE.MeshStandardMaterial({ roughness: 0.9, ...params }); ctx.owned.push(m); return m; };
  ctx.unlit = ctx.material({ vertexColors: true });
  ctx.add = (parent, mesh, { deco = false, order = 0 } = {}) => {
    mesh.renderOrder = order;
    parent.add(mesh);
    if (deco) ctx.deco.push(mesh);
    return mesh;
  };
  ctx.fused = (parent, parts, opts = {}) => {
    const m = fuse(parts, opts.material || ctx.unlit, { cast: false, receive: !!opts.receive });
    ctx.owned.push(m.geometry);
    if (m.material.isMeshBasicMaterial && m.material.vertexColors) grade(m.geometry, ctx.grade);
    return ctx.add(parent, m, opts);
  };
  ctx.mesh = (parent, geo, material, opts = {}) => {
    ctx.owned.push(geo);
    const m = new THREE.Mesh(geo, material);
    m.castShadow = false; m.receiveShadow = !!opts.receive;
    return ctx.add(parent, m, opts);
  };
  ctx.layer = (z, follow) => {
    const g = new THREE.Group();
    g.position.z = z; ctx.group.add(g); ctx.layers.push({ g, follow });
    return g;
  };
  return ctx;
}

// Instanced billboards or puffs whose matrices are rewritten each frame by place(i, t, dummy).
function swarm(ctx, parent, geo, material, count, place, opts) {
  const im = new THREE.InstancedMesh(geo, material, count);
  const dummy = new THREE.Object3D();
  im.frustumCulled = false; im.castShadow = false; im.receiveShadow = false;
  ctx.owned.push(im);
  ctx.add(parent, im, opts);
  const step = (t) => {
    for (let i = 0; i < count; i++) {
      place(i, t, dummy);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
  };
  step(0);
  ctx.anims.push(step);
  return im;
}

function seeds(rng, count, make) {
  const list = [];
  for (let i = 0; i < count; i++) list.push(make(i, rng));
  return list;
}

const wrap = (v, half) => ((((v + half) % (half * 2)) + half * 2) % (half * 2)) - half;

// ---------------------------------------------------------------- sky, sun, clouds
function buildSky(ctx) {
  const { th } = ctx;
  const geo = strip(-260, 260, 1, 90, () => -60, () => 150, () => 0xffffff, -61);
  const pos = geo.attributes.position, col = geo.attributes.color, c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    skyColor(th.sky, pos.getY(i), c);
    col.setXYZ(i, c.r, c.g, c.b);
  }
  if (ctx.theme !== 1) grade(geo, ctx.grade);
  const params = { vertexColors: true };
  if (ctx.theme === 1) {
    params.map = tex('wall', 256, 256, drawWallTiles, true, true);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 7, uv.getY(i) / 7);
  }
  ctx.mesh(ctx.group, geo, ctx.material(params), { order: -10 });
}

function drawWallTiles(c, w, h) {
  const r = makeRng(41), n = 2, s = w / n;
  c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const v = 228 + r.int(-8, 8);
      c.fillStyle = `rgb(${v},${v},${v})`;
      c.beginPath(); c.roundRect(i * s + 4, j * s + 4, s - 8, s - 8, 12); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.75)';
      c.fillRect(i * s + 14, j * s + 10, s * 0.45, 5);
      c.fillRect(i * s + 10, j * s + 14, 5, s * 0.3);
    }
  }
}

function disc(ctx, x, y, z, r, material, order) {
  const m = ctx.mesh(ctx.group, new THREE.CircleGeometry(r, 40), material, { order });
  m.position.set(x, y, z);
  return m;
}

function buildGlow(ctx, x, y, z, size, color, opacity) {
  const mat = ctx.material({ map: glowTex(), color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending });
  const m = ctx.mesh(ctx.group, new THREE.PlaneGeometry(size, size), mat, { order: -7 });
  m.position.set(x, y, z);
  ctx.anims.push((t) => { m.scale.setScalar(1 + Math.sin(t * 0.9) * 0.04); });
}

function buildSunOrMoon(ctx) {
  const { th, theme } = ctx;
  const [x, y, z] = th.sunAt, r = th.sunR;
  buildGlow(ctx, x, y, z - 0.2, r * 7.5, th.glow, theme === 0 ? 0.85 : 0.5);
  if (theme === 1) return buildWindow(ctx, x, y, z, r);
  const p = painter(0xffffff, 0);
  const flatDisc = (color, px, py, pr, pz) => p.raw(part(G.circle(pr, 40), color, { x: px, y: py, z: pz }));
  flatDisc(th.body, 0, 0, r, 0);
  if (theme === 2) {
    flatDisc(0xc4e6ae, -0.6, 0.45, 0.45, 0.05);
    flatDisc(0xc4e6ae, 0.55, -0.35, 0.62, 0.05);
    flatDisc(0xc4e6ae, 0.35, 0.95, 0.24, 0.05);
  }
  const m = ctx.fused(ctx.group, p.parts, { order: -6, material: ctx.material({ vertexColors: true, color: new THREE.Color(1.7, 1.7, 1.7) }) });
  m.position.set(x, y, z);
}

// Bathroom "sun": a round porthole window with a bright sky behind the panes.
function buildWindow(ctx, x, y, z, r) {
  const p = painter(0xffe0ea, 0);
  p.raw(part(G.circle(r, 40), 0x9fdcff, {}));
  for (const [px, py, pr] of [[-1.1, -0.6, 0.75], [-0.3, -0.35, 0.95], [0.6, -0.65, 0.7]]) p.raw(part(G.circle(pr, 20), 0xffffff, { x: px, y: py, z: 0.05 + pr * 0.02 }));
  p.add(G.rbox(0.26, r * 2, 0.3, 0.1, 2), 0xffffff, { z: 0.2 });
  p.add(G.rbox(r * 2, 0.26, 0.3, 0.1, 2), 0xffffff, { z: 0.2 });
  p.add(G.torus(r + 0.15, 0.36, 10, 44), 0xf7fbff, { z: 0.25 });
  p.add(G.torus(r + 0.62, 0.14, 8, 44), 0x7fd4de, { z: 0.15 });
  p.add(G.rbox(r * 2.7, 0.45, 0.8, 0.15, 2), 0xf7fbff, { y: -r - 0.8, z: 0.4 });
  const m = ctx.fused(ctx.group, p.parts, { order: -6 });
  m.position.set(x, y, z + 0.2);
}

function cloudGeo(top, under) {
  const p = [];
  const blobs = [[0, 0.25, 1.25], [-1.35, -0.05, 0.85], [1.4, -0.1, 0.9], [-2.3, -0.35, 0.55], [2.4, -0.35, 0.55], [0.6, 0.55, 0.85], [-0.55, 0.45, 0.75]];
  for (const [x, y, s] of blobs) p.push(part(G.sphere(1, 8, 5), top, { x, y, s, sz: 0.5 }));
  const g = fuse(p).geometry;
  const pos = g.attributes.position, col = g.attributes.color, c = new THREE.Color(), lo = new THREE.Color(under);
  for (let i = 0; i < pos.count; i++) {
    const k = clamp((pos.getY(i) + 0.55) / 1.3);
    c.setRGB(col.getX(i), col.getY(i), col.getZ(i)).lerp(lo, 1 - k);
    col.setXYZ(i, c.r, c.g, c.b);
  }
  return g;
}

function buildClouds(ctx) {
  const sewer = ctx.theme === 2;
  const data = seeds(ctx.rng, 15, (i, r) => ({
    x: -42 + ((i * 22) % 15) * 5.8 + r.range(-2, 2), y: 9 + (i % 8) * 4 + r.range(-1.2, 1.2),
    z: r.range(-52, -40), s: r.range(0.9, 1.9), v: r.range(0.18, 0.5)
  }));
  const geo = sewer ? cloudGeo(0x8d7fb8, 0x4b4580) : cloudGeo(0xffffff, 0xaad8f4);
  const mat = ctx.material({ vertexColors: true, transparent: sewer, opacity: sewer ? 0.55 : 1, depthWrite: !sewer });
  ctx.owned.push(geo);
  grade(geo, ctx.grade);
  swarm(ctx, ctx.group, geo, mat, data.length, (i, t, d) => {
    const c = data[i];
    d.position.set(wrap(c.x + c.v * t, 44), c.y, c.z);
    d.scale.set(c.s * (sewer ? 1.3 : 1), c.s * (sewer ? 0.55 : 0.8), c.s);
  }, { order: -5 });
}

// Bathroom: rising soap bubbles and soft steam. Sewer: green steam and stars.
function buildBubbles(ctx) {
  const data = seeds(ctx.rng, 26, (i, r) => ({ x: r.range(-15, 15), y: r.range(0, 30), z: r.range(-24, -8), s: r.range(0.45, 1.5), v: r.range(0.35, 0.9), p: r.range(0, 6) }));
  const mat = ctx.material({ map: bubbleTex(), transparent: true, opacity: 0.85, depthWrite: false });
  const geo = new THREE.PlaneGeometry(1, 1);
  ctx.owned.push(geo);
  swarm(ctx, ctx.group, geo, mat, data.length, (i, t, d) => {
    const b = data[i];
    d.position.set(b.x + Math.sin(t * 0.8 + b.p) * 0.4, ((b.y + b.v * t) % 30) + 0.5, b.z);
    d.scale.setScalar(b.s);
  }, { deco: true, order: 2 });
}

function buildSteam(ctx, color, opacity, height) {
  const data = seeds(ctx.rng, 16, (i, r) => ({ x: -18 + i * 2.4 + r.range(-1, 1), y: r.range(0, height), z: r.range(-26, -22), s: r.range(3, 6), v: r.range(0.25, 0.6) }));
  const mat = ctx.material({ map: puffTex(), color, transparent: true, opacity, depthWrite: false });
  const geo = new THREE.PlaneGeometry(1, 1);
  ctx.owned.push(geo);
  swarm(ctx, ctx.group, geo, mat, data.length, (i, t, d) => {
    const s = data[i], y = (s.y + s.v * t) % height;
    d.position.set(s.x + Math.sin(t * 0.4 + i) * 0.6, y - 1, s.z);
    d.scale.set(1.8, 0.65, 1).multiplyScalar(s.s * Math.sin(Math.PI * clamp(y / height)) + 0.01);
  }, { order: 1 });
}

function buildStars(ctx) {
  const p = [], r = makeRng(555);
  for (let i = 0; i < 90; i++) {
    const s = r.range(0.07, 0.2);
    p.push(part(G.circle(1, 6), i % 5 ? 0xd9e4ff : 0xfff3b0, { x: r.range(-45, 45), y: r.range(13, 60), z: -57, s }));
  }
  ctx.fused(ctx.group, p, { deco: true, order: -8 });
}

// ---------------------------------------------------------------- ground
function drawCourses(c, w, h, { mortar, faces, bw, bh, seed, stagger, shine }) {
  const r = makeRng(seed);
  c.fillStyle = css(mortar); c.fillRect(0, 0, w, h);
  for (let row = 0; row * bh < h; row++) {
    const depth = clamp((row * bh) / (h * 0.75));
    const off = stagger && row % 2 ? bw / 2 : 0;
    for (let i = 0; i * bw < w; i++) {
      const col = shade(faces[r.int(0, faces.length - 1)], -0.55 * depth);
      wrapped(w, (o) => {
        const x = i * bw + off + o, y = row * bh;
        c.fillStyle = css(col); c.beginPath(); c.roundRect(x + 3, y + 3, bw - 6, bh - 6, 7); c.fill();
        c.fillStyle = css(0xffffff, shine * (1 - depth)); c.fillRect(x + 10, y + 7, bw * 0.5, 4);
      });
    }
  }
}

const FRONT = [
  null,
  (c, w, h) => drawCourses(c, w, h, { mortar: 0x4f7f94, faces: [0x8fd4dc, 0x86ccd6, 0x62b4c4, 0x97d8de], bw: 128, bh: 80, seed: 62, stagger: false, shine: 0.6 }),
  (c, w, h) => { drawCourses(c, w, h, { mortar: 0x2a1440, faces: [0x8a4ea0, 0x6e3c8a, 0x7c468e, 0x9a5cac], bw: 110, bh: 58, seed: 63, stagger: true, shine: 0.35 }); speckle(c, makeRng(64), 0, 0, w, h * 0.3, 160, [css(0x2a1440, 0.4), css(0xc79ae0, 0.35)], 2, 6); }
];

const TOP = [
  (c, w, h) => { c.fillStyle = css(0x74cc1e); c.fillRect(0, 0, w, h); speckle(c, makeRng(71), 0, 0, w, h, 900, [css(0xa6ee3c, 0.8), css(0x3f9a1f, 0.5), css(0x8fe02a)], 1.5, 5); },
  (c, w, h) => { const r = makeRng(72), s = w / 4; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { c.fillStyle = css((i + j) % 2 ? 0x74c3cc : 0xb4dfe4); c.fillRect(i * s, j * s, s, s); c.strokeStyle = css(0x8fb7c4); c.lineWidth = 3; c.strokeRect(i * s, j * s, s, s); } speckle(c, r, 0, 0, w, h, 60, [css(0xffffff, 0.8)], 1, 3); },
  (c, w, h) => { drawCourses(c, w, h, { mortar: 0x3a2050, faces: [0x8e68a8, 0x7a5694, 0x9a74b0], bw: 64, bh: 64, seed: 73, stagger: true, shine: 0.25 }); speckle(c, makeRng(74), 0, 0, w, h, 16, [css(0x7ed321, 0.7), css(0x55b41c, 0.6)], 4, 15); }
];

function buildGround(ctx) {
  const { theme, x0, x1 } = ctx;
  const width = x1 - x0, mid = (x0 + x1) / 2;
  const top = tex('top' + theme, 256, 256, TOP[theme], true, true);
  const topGeo = new THREE.PlaneGeometry(width, 17, 1, 1).rotateX(-Math.PI / 2);
  const uv = topGeo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (width / 4), uv.getY(i) * (17 / 4));
  ctx.mesh(ctx.group, topGeo, ctx.lit({ map: top }), { receive: true }).position.set(mid, 0, -5.5);

  if (theme === 0) { rockFace(ctx); lagoonWater(ctx, LAGOON_WATER); }
  else if (theme === 2) { buildCliff(ctx, width, mid, 3.5); lagoonWater(ctx, CANAL_WATER); }
  else buildCliff(ctx, width, mid, 34);
  buildLip(ctx);
  buildTufts(ctx);
}

function buildCliff(ctx, width, mid, height) {
  const { theme } = ctx;
  const front = tex('front' + theme, 1024, 1024, FRONT[theme], true, false);
  const frontGeo = new THREE.PlaneGeometry(width, height);
  const fuv = frontGeo.attributes.uv;
  // the texture covers 16 x 20 units; below that the bottom row is clamped into a plain dark fill
  for (let i = 0; i < fuv.count; i++) fuv.setXY(i, fuv.getX(i) * (width / 16), fuv.getY(i) > 0.5 ? 1 : 1 - height / 20);
  ctx.mesh(ctx.group, frontGeo, ctx.lit({ map: front })).position.set(mid, -height / 2, 3);
}

// The rounded edge where the ground top meets its front face: grass scallops, tile nosing or mossy brick.
function buildLip(ctx) {
  const { theme, th, x0, x1 } = ctx;
  const r = makeRng(81 + theme), p = [];
  const step = theme === 1 ? 1 : 0.62;
  for (let x = x0, i = 0; x < x1; x += step, i++) {
    const color = th.lip[i % 3];
    if (theme === 1) {
      p.push(part(G.box(0.95, 0.3, 0.3), i % 2 ? 0x7fd4de : 0xf4fbff, { x, y: -0.17, z: 2.93 }));
      continue;
    }
    const drop = theme === 2 && r() < 0.14 ? r.range(1.8, 3.2) : r.range(0.75, 1.5);
    p.push(part(G.sphere(1, 7, 4), color, { x: x + r.range(-0.1, 0.1), y: -0.14, z: 2.92, sx: r.range(0.34, 0.46), sy: 0.14 * drop * (theme === 2 ? 1.5 : 1.3), sz: 0.16 }));
  }
  ctx.fused(ctx.group, p, { material: matteVC });
}

function buildTufts(ctx) {
  const { theme, th, x0, x1 } = ctx;
  const r = makeRng(91 + theme), p = [];
  for (let x = x0 + 20; x < x1 - 22; x += r.range(1.1, 2.4)) {
    const z = r.range(1.7, 2.7);
    if (theme === 1) {
      p.push(part(G.sphere(1, 8, 6), th.tuft[0], { x, y: 0.05, z, s: r.range(0.07, 0.13) }));
      p.push(part(G.sphere(1, 8, 6), th.tuft[1], { x: x + 0.16, y: 0.04, z: z + 0.1, s: r.range(0.04, 0.08) }));
      continue;
    }
    for (let k = -1; k <= 1; k++) p.push(part(G.cone(0.055, 0.24, 5), th.tuft[(k + 1) % 2], { x: x + k * 0.09, y: 0.1, z, rz: -k * 0.45 }));
  }
  ctx.fused(ctx.group, p, { material: matteVC, deco: true });
}

// ---------------------------------------------------------------- theme 0: Flush Falls
const PORCELAIN = 0xfbf7ef, ORANGE = 0xff7600, ORANGE_DARK = 0xd94f00;
const LEAF = [0x7ed321, 0x3f9a1f, 0x5cbc22], ROCK = [0x8a7767, 0x766456, 0x9b8978, 0x6a594d];

// A drooping palm or fern blade: a tapered, two-tone ribbon along its own +X axis.
function frondGeo(len, width, droop, light, dark) {
  const pos = [], nrm = [], uv = [], col = [], n = 5;
  const point = (i, side) => {
    const k = i / n, w = width * Math.sin(Math.PI * (0.12 + 0.86 * k)) * (i % 2 ? 1 : 0.72);
    return [len * k, len * (0.55 * k - droop * k * k) - (side ? Math.abs(side) * w * 0.35 : 0), side * w];
  };
  const put = (p, color) => {
    pos.push(p[0], p[1], p[2]); nrm.push(0, 0.8, 0.6); uv.push(0, 0);
    _col.set(color); col.push(_col.r, _col.g, _col.b);
  };
  for (let i = 0; i < n; i++) {
    for (const side of [-1, 1]) {
      const color = side < 0 ? dark : light;
      const a = point(i, 0), b = point(i + 1, 0), c = point(i + 1, side), d = point(i, side);
      for (const p of side < 0 ? [a, c, b, a, d, c] : [a, b, c, a, c, d]) put(p, color);
    }
  }
  return geoFrom(pos, nrm, uv, col);
}

function frond(p, x, y, z, len, turn, lift, tone = 0) {
  const g = frondGeo(len, len * 0.19, 0.75, LEAF[tone % 3], LEAF[1]);
  g.rotateZ(lift).rotateY(turn).translate(x, y, z);
  p.raw(bake(g, p.haze, p.amount));
}

function palm(p, x, y, z, height, lean) {
  let prev = [x, y, z];
  for (let i = 1; i <= 6; i++) {
    const k = i / 6, next = [x + lean * k * k, y + height * k, z];
    tube(p, prev, next, 0.26 - 0.1 * k, i % 2 ? 0xa9713c : 0x8f5c30, 7);
    prev = next;
  }
  for (let i = 0; i < 7; i++) frond(p, prev[0], prev[1], z, height * 0.46, (i / 7) * TAU + 0.3, i % 2 ? 0.25 : -0.05, i);
  for (const dx of [-0.2, 0.22]) p.add(G.sphere(0.22, 8, 6), 0x8a5a2b, { x: prev[0] + dx, y: prev[1] - 0.2, z: z + 0.2 });
}

const rockGeo = (() => { let g = null; return () => g || (g = new THREE.IcosahedronGeometry(1, 1)); })();

function boulder(p, x, y, z, sx, sy, sz, r) {
  p.add(rockGeo(), ROCK[r.int(0, 3)], { x, y, z, sx, sy, sz, rx: r.range(-0.3, 0.3), ry: r.range(0, 3), rz: r.range(-0.25, 0.25) });
}

function bush(p, x, y, z, s, r) {
  for (let i = 0; i < 6; i++) frond(p, x, y, z, s * r.range(0.8, 1.3), (i / 6) * TAU + r(), r.range(0.1, 0.7), i);
}

function hibiscus(p, x, y, z, s, color) {
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * TAU + 0.3;
    p.add(G.circle(1, 10), color, { x: x + Math.cos(a) * s * 0.8, y: y + Math.sin(a) * s * 0.8, z: z + k * 0.004, s: s * 0.72 });
  }
  p.add(G.circle(1, 8), 0x9c1430, { x, y, z: z + 0.03, s: s * 0.45 });
  p.add(G.sphere(1, 6, 5), 0xffd23f, { x: x + s * 0.3, y: y + s * 0.35, z: z + 0.15, s: s * 0.28 });
}

function flag(p, x, y, z, s) {
  p.add(G.cyl(0.07, 0.07, 2, 6), 0x8a4f1e, { x, y: y + s, z, sx: s, sy: s, sz: s });
  const g = new THREE.BufferGeometry();
  const v = [x, y + 2 * s, z, x, y + 1.25 * s, z, x + 1.25 * s, y + 1.65 * s, z];
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  p.add(g, ORANGE, {});
}

function railing(p, x, y, z, width) {
  const n = Math.max(2, Math.round(width / 0.7));
  for (let i = 0; i <= n; i++) p.add(G.box(0.13, 0.75, 0.13), 0xc9813a, { x: x - width / 2 + (width * i) / n, y: y + 0.37, z });
  p.add(G.box(width + 0.2, 0.14, 0.16), 0x8a4f1e, { x, y: y + 0.75, z });
}

// Orange tube slide spiralling down around a pedestal, with darker joint collars.
function slide(p, x, y, z, s, from) {
  const pts = [];
  for (let i = 0; i <= 14; i++) {
    const k = i / 14, a = from + k * TAU * 1.35, radius = (3.9 + k * 1.3) * s;
    pts.push(new THREE.Vector3(x + Math.cos(a) * radius, y + (6 - k * 5.6) * s, z + Math.sin(a) * radius * 0.7));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  p.add(new THREE.TubeGeometry(curve, 52, 0.72 * s, 8), ORANGE, {});
  const q = new THREE.Quaternion(), e = new THREE.Euler(), axis = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i <= 7; i++) {
    const at0 = curve.getPointAt(i / 7);
    e.setFromQuaternion(q.setFromUnitVectors(axis, curve.getTangentAt(i / 7)));
    p.add(G.torus(0.76 * s, 0.17 * s, 5, 12), ORANGE_DARK, { x: at0.x, y: at0.y, z: at0.z, rx: e.x, ry: e.y, rz: e.z });
  }
}

const lathe = (profile, seg = 24) => new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), seg);

// A waterfall sheet: streaked vertex colors, flaring slightly toward the splash.
const WATER_TONES = [0x6fe0ef, 0x46d0e6, 0x9aecf5, 0x38c6e0, 0x7fe4f1, 0x52d4e8];
function cascade(p, falls, x, top, bottom, z, width, tones = WATER_TONES) {
  for (let i = 0; i < 6; i++) {
    const u = i / 6 - 0.5 + 1 / 12;
    const g = strip(-width / 12, width / 12, 1, 6, () => bottom, () => top, () => tones[i]);
    const pos = g.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const k = (top - pos.getY(v)) / (top - bottom);
      pos.setXYZ(v, x + (u * width + pos.getX(v)) * (1 + 0.35 * k * k), pos.getY(v), z + k * 0.4 - u * u);
    }
    p.raw(g);
  }
  for (let i = 0; i < 7; i++) p.add(G.sphere(1, 8, 6), 0xf2feff, { x: x + (i / 6 - 0.5) * width * 1.5, y: bottom + 0.1, z: z + 0.5, s: width * (i % 2 ? 0.2 : 0.28), sy: width * 0.14 });
  falls.push({ x, top, bottom, z: z + 0.55, width });
}

// Falling white streaks over every waterfall of a layer (one draw call).
function fallStreaks(ctx, parent, falls) {
  const geo = G.sphere(1, 6, 4), mat = ctx.material({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false });
  swarm(ctx, parent, geo, mat, falls.length * 9, (i, t, d) => {
    const f = falls[(i / 9) | 0], k = (t * 0.8 + (i % 9) * 0.37) % 1;
    d.position.set(f.x + (((i * 5) % 9) / 9 - 0.45) * f.width * (1 + 0.3 * k), f.top - k * k * (f.top - f.bottom), f.z);
    d.scale.set(0.06 * f.width, 0.14 * f.width * (0.6 + k), 0.04);
  }, { order: 2 });
}

// Giant toilet water tower: pedestal, bowl with water, tank, optional raised lid, slide, railing and flag.
function toiletTower(p, falls, { x, y, z, s, lid, from }) {
  const t = (dx, dy, dz, more) => ({ x: x + dx * s, y: y + dy * s, z: z + dz * s, s, ...more });
  p.add(lathe([[2.1, -1], [1.7, 0.4], [1.15, 1.7], [1.2, 2.9], [1.8, 4]]), PORCELAIN, t(0, 0, 0));
  p.add(lathe([[1.7, 3.9], [2.7, 4.6], [3.25, 5.5], [3.45, 6.3], [3.1, 6.35]], 30), PORCELAIN, t(0, 0, 0));
  p.add(G.torus(3.2, 0.36, 8, 30), 0xffffff, t(0, 6.35, 0, { rx: Math.PI / 2 }));
  p.add(G.circle(3, 30), 0x49d0ee, t(0, 6.4, 0, { rx: -Math.PI / 2 }));
  p.add(G.rbox(3.8, 3.8, 1.9, 0.45, 3), PORCELAIN, t(-1.7, 8, -1.9));
  p.add(G.rbox(4.2, 0.65, 2.3, 0.28, 2), 0xffffff, t(-1.7, 10.1, -1.9));
  p.add(G.capsule(0.16, 0.9, 4, 8), 0xaebccd, t(-2.7, 8.9, -0.85, { rz: Math.PI / 2 }));
  if (lid) {
    p.add(G.sphere(1, 24, 14), PORCELAIN, t(1.4, 8.7, -2.2, { sx: 2.1 * s, sy: 2.5 * s, sz: 0.3 * s }));
    p.add(G.torus(1.7, 0.2, 6, 28), 0xcfd8e3, t(1.4, 8.7, -1.9, { sy: 1.18 * s }));
  }
  slide(p, x, y, z, s, from);
  railing(p, x - 1.7 * s, y + 10.4 * s, z - 1.2 * s, 3.8 * s);
  flag(p, x - 3 * s, y + 10.4 * s, z - 1.9 * s, s);
  cascade(p, falls, x + 1.3 * s, y + 6.3 * s, y - 0.2, z + 3.35 * s, 1.7 * s);
}

// A rocky islet with greenery, palms and a flag-and-railing lookout, sitting on the sea.
function islet(p, x, y, z, width, r) {
  for (let dx = -width / 2; dx <= width / 2; dx += 1.5) {
    boulder(p, x + dx, y - 0.6, z, r.range(1, 1.5), r.range(1.1, 1.7), 1.2, r);
    p.add(G.sphere(1, 9, 6), LEAF[r.int(0, 2)], { x: x + dx + 0.4, y: y + 0.55, z: z + 0.2, sx: r.range(0.8, 1.2), sy: 0.55, sz: 0.9 });
  }
}

function volcano(p, x, base, z, half, height, glow) {
  const top = (u) => base + height * Math.min(0.93, Math.pow(1 - Math.min(1, Math.abs(u - x) / half), 1.35));
  const tone = (px, py) => (px < x + Math.sin(py * 2.4) * 0.5 ? 0x7d8fa8 : 0x5f6f8e);
  const g = strip(x - half, x + half, 36, 4, () => base - 2, top, tone, z);
  p.raw(bake(g, p.haze, p.amount));
  if (!glow) return;
  for (const [dx, len, w] of [[-0.5, 0.5, 0.3], [0.45, 0.72, 0.36], [1.1, 0.35, 0.22]]) {
    const y = base + height * 0.93;
    tube(p, [x + dx * 0.5, y, z + 0.1], [x + dx * 1.3, y - height * len * 0.5, z + 0.1], w * 0.6, 0xff7a1f, 6);
    tube(p, [x + dx * 1.3, y - height * len * 0.5, z + 0.1], [x + dx * 1.7, y - height * len, z + 0.1], w * 0.35, 0xff9f2a, 6);
  }
  p.add(G.sphere(1, 10, 6), 0xffb23a, { x, y: base + height * 0.93, z: z + 0.1, sx: half * 0.11, sy: 0.35, sz: 0.4 });
}

function smokePlume(ctx, parent, x, y, z) {
  const geo = G.sphere(1, 10, 7), mat = ctx.material({ color: new THREE.Color(0xa9a4ba) });
  swarm(ctx, parent, geo, mat, 9, (i, t, d) => {
    const k = (t * 0.07 + i / 9) % 1;
    d.position.set(x + k * k * 4 + Math.sin(i * 2.1) * 0.5, y + k * 6.5, z);
    d.scale.setScalar((0.55 + 1.3 * k) * Math.min(1, (1 - k) * 3.5));
  });
}

// The sea behind everything: horizon at y = top, paler toward the viewer, with light bands and sparkles.
function sea(ctx, parent) {
  const p = painter(ctx.th.haze, 0), top = 3.5, r = makeRng(611);
  const a = new THREE.Color(0x128fb4), b = new THREE.Color(0x22c7d6), c = new THREE.Color(0x6fe4e2), out = new THREE.Color();
  p.raw(strip(ctx.x0 - 40, ctx.x1 + 40, 1, 14, () => -12, () => top, (x, y) => (y > top - 1.6 ? out.copy(b).lerp(a, (y - top + 1.6) / 1.6) : out.copy(c).lerp(b, clamp((y + 6) / 7.9)))));
  p.raw(strip(ctx.x0 - 40, ctx.x1 + 40, 1, 1, () => top - 0.05, () => top + 0.09, () => 0xc9f7f4, 0.02));
  for (let i = 0; i < 90; i++) {
    const depth = r(), y = top - 0.35 - depth * 6;
    p.add(G.circle(1, 8), depth < 0.4 ? 0x5fdbe2 : 0x9ff0ec, { x: r.range(-34, 34), y, z: 0.05, sx: 0.5 + depth * 1.8, sy: 0.04 + depth * 0.07 });
  }
  ctx.fused(parent, p.parts, { order: -4 });
  const spots = seeds(r, 34, () => ({ x: r.range(-22, 22), y: top - r.range(0.2, 4), p: r.range(0, 6) }));
  const mat = ctx.material({ color: 0xffffff });
  swarm(ctx, parent, G.circle(1, 4), mat, spots.length, (i, t, d) => {
    const s = spots[i], k = Math.max(0, Math.sin(t * 2.2 + s.p));
    d.position.set(s.x, s.y, 0.12);
    d.scale.set(0.22, 0.09, 1).multiplyScalar(k * k);
  }, { deco: true, order: -3 });
}

// Tropical plants and hibiscus along the back edge of the play island.
function backPlants(ctx, parent) {
  const p = painter(ctx.th.haze, 0.04), r = makeRng(641);
  const blooms = [0xff3b4e, 0xff5fa8, 0xff7a3d];
  for (let x = ctx.cx - 21; x < ctx.cx + 21; x += r.range(1.5, 2.6)) {
    const z = r.range(-11, -8);
    bush(p, x, 0.05, z, r.range(1, 1.7), r);
    if (r() < 0.55) hibiscus(p, x + r.range(-0.4, 0.8), r.range(0.45, 0.8), z + 1.3, r.range(0.22, 0.34), r.pick(blooms));
  }
  palm(p, ctx.bounds.maxX - 2.5, 0, -12.5, 6.2, 1.6);
  palm(p, ctx.bounds.minX - 0.5, 0, -12, 7.5, -1.2);
  ctx.fused(parent, p.parts);
}

function buildLagoon(ctx) {
  const haze = ctx.th.haze, cx = ctx.cx, r = makeRng(651), falls = [], farFalls = [];
  sea(ctx, ctx.layer(-45, 0.24));
  const horizon = ctx.layer(-43, 0.22), pv = painter(haze, 0.22);
  volcano(pv, cx + 2.5, 3.1, 0, 7.5, 6.4, true);
  volcano(pv, cx + 10, 3.1, -0.5, 5, 3.8, false);
  volcano(pv, cx - 16, 3.1, -0.5, 6, 3.2, false);
  for (const [x, w] of [[cx + 1, 9], [cx + 12, 4], [cx - 17, 7]]) {
    for (let dx = -w / 2; dx < w / 2; dx += 1.1) pv.add(G.sphere(1, 7, 5), LEAF[r.int(0, 2)], { x: x + dx, y: 3.15, z: 0.5, sx: r.range(0.7, 1.2), sy: r.range(0.35, 0.75), sz: 0.6 });
  }
  ctx.fused(horizon, pv.parts);
  smokePlume(ctx, horizon, cx + 2.5, 9.2, -0.3);
  const far = ctx.layer(-30, 0.16), pf = painter(haze, 0.14, 0.2);
  islet(pf, cx - 1.5, 1.2, -1, 8, r);
  toiletTower(pf, farFalls, { x: cx - 1.5, y: 1.6, z: 0, s: 0.62, lid: true, from: 0.4 });
  for (const [x, h, lean] of [[cx - 5.5, 4, -0.8], [cx + 2.6, 3.4, 1], [cx + 13, 4.6, 0.9], [cx + 15.5, 3.6, -0.7]]) palm(pf, x, 1.4, 0.4, h, lean);
  islet(pf, cx + 14, 1.2, -0.5, 6, r);
  railing(pf, cx + 14, 1.9, 0.6, 3);
  flag(pf, cx + 12.6, 1.9, 0.3, 1.1);
  ctx.fused(far, pf.parts);
  fallStreaks(ctx, far, farFalls);
  const mid = ctx.layer(-17, 0.08), pm = painter(haze, 0, 0.18);
  islet(pm, cx - 9.5, 0.6, -1.5, 10, r);
  toiletTower(pm, falls, { x: cx - 8.2, y: 0.8, z: -1.5, s: 1.1, lid: false, from: 2.6 });
  palm(pm, cx - 13.8, 0.6, 0, 9, -1.6);
  palm(pm, cx - 4.2, 0.6, 1, 4.2, 1.3);
  for (const dx of [-12, -7, -5.2]) bush(pm, cx + dx, 1, 1.6, 1.5, r);
  islet(pm, cx + 15, 0.3, -1, 7, r);
  palm(pm, cx + 14, 0.6, 0, 7, 1.4);
  ctx.fused(mid, pm.parts);
  fallStreaks(ctx, mid, falls);
  backPlants(ctx, ctx.layer(0, 0));
}

// The front of the play island: stacked boulders with grassy ledges, down into the lagoon.
function rockFace(ctx) {
  const p = painter(0x2a8f9a, 0, 0.12), r = makeRng(661), lo = ctx.cx - 24, hi = ctx.cx + 24;
  p.raw(strip(ctx.x0, ctx.x1, 1, 1, () => -6, () => -0.1, () => 0x54443b, 2.2));
  const rows = [[-2.95, 0, 0.75], [-1.9, 0.12, 0.85], [-0.85, 0, 0.62]];
  rows.forEach(([y, jut, size], row) => {
    for (let x = lo + row * 0.5; x < hi; x += r.range(1.15, 1.7)) {
      boulder(p, x, y + r.range(-0.18, 0.18), 2.25 + jut, r.range(0.8, 1.15), size * r.range(0.8, 1.1), 0.7, r);
      if (row === 1 && r() < 0.22) bush(p, x, y + 0.2, 3, r.range(0.45, 0.75), r);
      if (row === 2 && r() < 0.6) p.add(G.sphere(1, 7, 5), LEAF[r.int(0, 2)], { x, y: -0.45, z: 2.8, sx: r.range(0.35, 0.6), sy: r.range(0.18, 0.5), sz: 0.25 });
    }
  });
  for (let x = lo; x < hi; x += r.range(4, 7)) {
    p.add(G.sphere(1, 9, 6), LEAF[r.int(0, 2)], { x, y: -2.15, z: 2.85, sx: r.range(0.6, 1), sy: 0.2, sz: 0.3 });
    if (r() < 0.6) hibiscus(p, x + 0.5, -1.95, 3.05, 0.2, 0xff3b4e);
  }
  ctx.fused(ctx.group, p.parts);
}

// Lagoon water in front of the island: a foam line at y = -3.2, then ever deeper teal with drifting wave bands.
const LAGOON_WATER = {
  stops: [[-36, 0x07606e], [-16, 0x0f8f9a], [-8, 0x17abbb], [-4.6, 0x22c7d6], [-3.2, 0x5fe0e4]],
  foam: 0xeafdff, fleck: 0xd4f9fb, ripple: 0xc8fbf8, shadow: [0x3f8f8c, 0x35a9ac]
};

function lagoonDetails(ctx, z) {
  const p = painter(0x1fb6c6, 0, 0.25), r = makeRng(681);
  const rocks = [[-5.5, -8.2, 1.5], [6.2, -11, 1.2], [-2, -16.5, 0.9], [12, -6.5, 1.4], [-13, -12, 1.6]];
  for (const [dx, y, s] of rocks) {
    const x = ctx.cx + dx;
    for (const [ox, w] of [[-0.8, 0.8], [0.3, 1.2], [1.25, 0.6]]) boulder(p, x + ox * s, y + w * s * 0.25, z + 0.5, w * s, w * s * 0.8, 0.5, r);
    p.add(G.circle(1, 20), 0xa4f0ee, { x: x + 0.2, y: y - 0.3 * s, z: z + 1.1, sx: 2.2 * s, sy: 0.13 * s });
    p.add(G.sphere(1, 9, 6), LEAF[0], { x: x + 0.3 * s, y: y + 0.82 * s, z: z + 0.7, sx: 1.15 * s, sy: 0.34 * s, sz: 0.5 });
    bush(p, x + 0.3 * s, y + s, z + 0.9, s * 1.1, r);
    hibiscus(p, x - 0.5 * s, y + s * 0.8, z + 1.3, 0.28 * s, 0xff3b4e);
  }
  // runaway toilet paper bobbing in the shallows
  for (const [dx, y] of [[2.8, -5.6], [-8, -5.2]]) {
    const x = ctx.cx + dx;
    p.add(G.cyl(0.55, 0.55, 0.75, 18), 0xfbf7ef, { x, y, z: z + 0.6, rx: 1.1, rz: 0.25 });
    p.add(G.torus(0.22, 0.07, 6, 14), 0xc9a27a, { x: x - 0.09, y: y + 0.34, z: z + 0.82, rx: -0.45 });
    p.add(G.box(1.5, 0.22, 0.05), 0xfbf7ef, { x: x + 1.05, y: y - 0.3, z: z + 0.6, rz: -0.12 });
  }
  const m = ctx.fused(ctx.group, p.parts, { order: 2, deco: true });
  ctx.anims.push((t) => { m.position.y = Math.sin(t * 1.3) * 0.06; });
}

// Shaky reflections of the island just below the foam line.
function reflections(ctx, p, surface, z, colors) {
  const r = makeRng(682);
  for (let x = ctx.cx - 26; x < ctx.cx + 26; x += r.range(0.5, 1)) {
    for (let k = 0; k < 3; k++) p.add(G.circle(1, 8), colors[k ? 1 : 0], { x: x + r.range(-0.3, 0.3), y: surface - 0.35 - k * 0.42 + r.range(-0.16, 0.16), z: z + 0.02 + k * 0.002, sx: r.range(0.3, 0.75) * (1 - k * 0.2), sy: 0.17 - k * 0.04 });
  }
}

function lagoonWater(ctx, look) {
  const surface = -3.2, z = 3.35;
  const stops = look.stops;
  const p = painter(0xffffff, 0), c = new THREE.Color();
  p.raw(strip(ctx.x0, ctx.x1, 1, 60, () => -36, () => surface, (x, y) => skyColor(stops, y, c), z));
  reflections(ctx, p, surface, z, look.shadow);
  ctx.fused(ctx.group, p.parts);
  if (ctx.theme === 0) lagoonDetails(ctx, z);
  const foam = painter(0xffffff, 0), r = makeRng(671);
  foam.raw(strip(ctx.cx - 30, ctx.cx + 30, 200, 1, (x) => surface - 0.14 - 0.06 * Math.sin(x * 4.1), (x) => surface + 0.06 + 0.07 * Math.sin(x * 2.7), () => look.foam, z + 0.04));
  for (let x = ctx.cx - 26; x < ctx.cx + 26; x += r.range(0.5, 1.4)) foam.add(G.circle(1, 8), look.fleck, { x, y: surface - r.range(0.25, 0.7), z: z + 0.05, sx: r.range(0.15, 0.55), sy: 0.045 });
  ctx.fused(ctx.group, foam.parts);
  for (const [dir, seed] of [[1, 672], [-1, 673]]) {
    const w = painter(0xffffff, 0), rw = makeRng(seed);
    for (let i = 0; i < 120; i++) {
      const depth = Math.pow(rw(), 1.3), y = surface - 0.8 - depth * 22;
      skyColor(stops, y, c).lerp(_haze.set(look.ripple), 0.42 - depth * 0.22);
      w.add(G.circle(1, 8), c.getHex(), { x: rw.range(-27, 27), y, z: z + 0.08, sx: rw.range(0.5, 1.9), sy: rw.range(0.035, 0.09) + depth * 0.06 });
    }
    const m = ctx.fused(ctx.group, w.parts, { order: 1 });
    ctx.anims.push((t) => { m.position.x = ctx.cx + Math.sin(t * 0.35 * dir + seed) * 0.8; });
    m.position.x = ctx.cx;
  }
}

// ---------------------------------------------------------------- theme 1: bathroom
function bathtub(p, x, y, s) {
  const white = 0x8fb8e8, rim = 0xd4e8ff, gold = 0xf2c14e;
  p.add(G.rbox(13, 4.4, 2, 1.6, 4), white, { x, y: y + 2.9 * s, s });
  p.add(G.rbox(14.4, 0.8, 2.4, 0.38, 3), rim, { x, y: y + 5.2 * s, s });
  p.add(G.rbox(11, 0.3, 0.2, 0.1, 1), 0xbfdcfa, { x, y: y + 4.1 * s, z: 1.05 * s, s });
  for (const dx of [-4.8, 4.8]) {
    p.add(G.sphere(0.75, 10, 8), gold, { x: x + dx * s, y: y + 0.85 * s, s, sy: 1.1 });
    p.add(G.sphere(0.45, 8, 6), gold, { x: x + dx * 1.1 * s, y: y + 0.2 * s, s, sx: 1.4, sy: 0.6 });
  }
  const r = makeRng(171);
  for (let i = 0; i < 22; i++) p.add(G.sphere(1, 12, 9), i % 3 ? 0xffffff : 0xe6f6ff, { x: x + (-5.8 + i * 0.55) * s, y: y + (5.6 + r.range(0, 0.7)) * s, z: r.range(-0.5, 0.5), s: r.range(0.45, 0.95) * s });
  tube(p, [x + 7.6 * s, y, -0.5], [x + 7.6 * s, y + 10 * s, -0.5], 0.28 * s, gold);
  tube(p, [x + 7.6 * s, y + 10 * s, -0.5], [x + 5.4 * s, y + 10 * s, -0.5], 0.28 * s, gold);
  p.add(G.cyl(0.9, 0.4, 0.7, 14), gold, { x: x + 5.4 * s, y: y + 9.6 * s, z: -0.5, s });
}

function bottle(p, x, y, w, h, color, cap, pump) {
  const d = w * 0.62;
  p.add(G.rbox(w, h, d, w * 0.3, 3), color, { x, y: y + h / 2 });
  p.add(G.rbox(w * 0.82, h * 0.4, 0.08, 0.04, 1), 0xfffaf0, { x, y: y + h * 0.45, z: d / 2 });
  p.add(G.circle(w * 0.2, 14), color, { x, y: y + h * 0.48, z: d / 2 + 0.06 });
  p.add(G.cyl(w * 0.22, w * 0.3, 0.35, 12), cap, { x, y: y + h + 0.1 });
  p.add(G.cyl(w * 0.2, w * 0.2, 0.55, 12), cap, { x, y: y + h + 0.5 });
  if (!pump) return;
  p.add(G.cyl(0.08, 0.08, 0.6, 8), cap, { x, y: y + h + 1 });
  p.add(G.rbox(w * 0.6, 0.22, 0.25, 0.08, 1), cap, { x: x - w * 0.18, y: y + h + 1.32 });
}

function towelRail(p, x, y) {
  const chrome = 0xc7d4e4;
  tube(p, [x - 2.1, y, 0], [x + 2.1, y, 0], 0.12, chrome);
  for (const dx of [-2.1, 2.1]) p.add(G.sphere(0.25, 12, 9), chrome, { x: x + dx, y });
  p.add(G.rbox(2.7, 2.5, 0.22, 0.1, 2), 0x8fd9d6, { x: x - 0.25, y: y - 1.15, z: 0.14 });
  p.add(G.rbox(2.72, 0.4, 0.3, 0.1, 1), 0x8fd9d6, { x: x - 0.25, y: y + 0.02, z: 0.05 });
  for (const dy of [-1.75, -2.05]) p.add(G.box(2.72, 0.14, 0.25), 0xffffff, { x: x - 0.25, y: y + dy, z: 0.15 });
  for (const dx of [-1.9, 1.9]) tube(p, [x + dx, -0.2, -0.1], [x + dx, y, -0.1], 0.08, chrome);
}

function duck(p, x, y, s) {
  p.add(G.sphere(1, 16, 12), 0xffd23f, { x, y: y + 0.7 * s, sx: 1.15 * s, sy: 0.75 * s, sz: 0.8 * s });
  p.add(G.sphere(0.6, 14, 10), 0xffd23f, { x: x - 0.55 * s, y: y + 1.55 * s, s });
  p.add(G.cone(0.28, 0.55, 10), 0xff8c2a, { x: x - 1.25 * s, y: y + 1.48 * s, rz: Math.PI / 2, s });
  p.add(G.sphere(0.1, 8, 6), PAL.ink, { x: x - 0.75 * s, y: y + 1.72 * s, z: 0.52 * s, s });
  p.add(G.cone(0.4, 0.8, 10), 0xffd23f, { x: x + 1.05 * s, y: y + 1.05 * s, rz: -0.9, s });
}

// Chrome shower head hanging into the tall sky, dripping.
function showerHead(ctx) {
  const p = painter(ctx.th.haze, 0.18), x = -6.5, chrome = 0xb9c9e0;
  tube(p, [x - 16, 25, 0], [x, 25, 0], 0.4, chrome);
  p.add(G.sphere(0.55, 12, 9), chrome, { x, y: 25 });
  tube(p, [x, 25, 0], [x + 1.3, 22.6, 0], 0.4, chrome);
  p.add(G.cyl(0.55, 1.6, 1.4, 20), chrome, { x: x + 1.6, y: 22, rz: 0.45 });
  p.add(G.cyl(1.66, 1.66, 0.25, 20), 0x7fd4de, { x: x + 1.93, y: 21.35, rz: 0.45 });
  ctx.fused(ctx.group, p.parts, { order: -3 }).position.z = -30;
  const geo = G.sphere(1, 8, 6), mat = ctx.material({ color: 0x8fd8ff });
  swarm(ctx, ctx.group, geo, mat, 14, (i, t, d) => {
    const k = (t * 0.45 + i * 0.173) % 1, lane = (i % 5) - 2;
    d.position.set(x + 2.1 + lane * 0.55 + k * 1.2, 21 - k * k * 9 + lane * 0.22, -30);
    d.scale.set(0.11, 0.24, 0.11).multiplyScalar(1 - k * 0.6);
  }, { deco: true });
}

function buildBathroom(ctx) {
  const haze = ctx.th.haze, cx = ctx.cx;
  const far = ctx.layer(-30, 0.18);
  const pf = painter(haze, 0.14);
  bathtub(pf, cx + 2, -0.8, 1.05);
  for (let x = ctx.x0 - 10; x < ctx.x1 + 10; x += 2) {
    pf.add(G.box(1.9, 0.55, 0.3), (Math.round(x / 2) & 1) ? 0x6fc9d6 : 0xb99ae0, { x, y: 10.4, z: -5 });
  }
  ctx.fused(far, pf.parts);
  const mid = ctx.layer(-18, 0.1);
  const pm = painter(haze, 0.08);
  bottle(pm, cx - 9, -1, 2.2, 7.4, 0xff86b6, 0x8a5fd0, true);
  bottle(pm, cx - 6.7, -1, 1.8, 4.4, 0x6fd3c4, 0xffffff, false);
  bottle(pm, cx + 8.6, -1, 2.4, 6.2, 0xffb14a, 0xff5f8a, false);
  bottle(pm, cx + 11, -1, 1.9, 8.6, 0x9d8cf0, 0xffffff, true);
  bottle(pm, cx - 16, -1, 2.6, 6, 0x6fbdf5, 0xffd23f, false);
  bottle(pm, cx + 17, -1, 2.3, 5, 0x6fd3c4, 0xff86b6, true);
  ctx.fused(mid, pm.parts);
  const near = ctx.layer(-8, 0.04);
  const pn = painter(haze, 0);
  towelRail(pn, cx - 4, 3.2);
  duck(pn, cx + 3.2, -0.1, 1);
  bottle(pn, cx + 9.5, -0.1, 1.1, 2, 0x8fd9d6, 0xff86b6, true);
  bottle(pn, cx - 11, -0.1, 1.3, 2.6, 0xffd23f, 0x6fbdf5, false);
  ctx.fused(near, pn.parts);
  buildSteam(ctx, 0xffffff, 0.22, 22);
  showerHead(ctx);
  buildBubbles(ctx);
}

// ---------------------------------------------------------------- theme 2: Sludge Fair, a sewer carnival
const COPPER = 0xd9793c, COPPER_DARK = 0x9a4a24, ARCH_R = 12, ARCH_SPRING = 4;

function drawArchBricks(c, w, h) {
  drawCourses(c, w, h, { mortar: 0x6e6680, faces: [0xffffff, 0xd9d0ea, 0xc4bcd8, 0xece0f4], bw: 64, bh: 32, seed: 191, stagger: true, shine: 0.3 });
  speckle(c, makeRng(192), 0, 0, w, h, 90, [css(0x3a2a52, 0.35), css(0xffffff, 0.2)], 2, 9);
}

// The tunnel mouth: brick wall outside a huge arch, lighter and pinker near the opening.
function archWall(ctx, parent) {
  const pos = [], nrm = [], uv = [], col = [], cx = ctx.cx;
  const bands = [[0, 0x8a3fb4], [1.6, 0x5c2b86], [6, 0x401d66], [16, 0x2c1450], [45, 0x190b30]];
  // path along the intrados: up the left pier, over the arch, down the right pier
  const path = [[-ARCH_R, -8, -1, 0]];
  for (let i = 0; i <= 40; i++) {
    const a = Math.PI - (i / 40) * Math.PI;
    path.push([Math.cos(a) * ARCH_R, ARCH_SPRING + Math.sin(a) * ARCH_R, Math.cos(a), Math.sin(a)]);
  }
  path.push([ARCH_R, -8, 1, 0]);
  const put = (p, b) => {
    const x = cx + p[0] + p[2] * b[0], y = p[1] + p[3] * b[0];
    pos.push(x, y, 0); nrm.push(0, 0, 1); uv.push(x / 4, y / 4);
    _col.set(b[1]); col.push(_col.r, _col.g, _col.b);
  };
  for (let i = 0; i + 1 < path.length; i++) {
    for (let j = 0; j + 1 < bands.length; j++) {
      const a = path[i], b = path[i + 1], lo = bands[j], hi = bands[j + 1];
      put(a, lo); put(b, hi); put(a, hi);
      put(a, lo); put(b, lo); put(b, hi);
    }
  }
  const map = tex('archBrick', 256, 256, drawArchBricks, true, true);
  ctx.mesh(parent, grade(geoFrom(pos, nrm, uv, col), ctx.grade), ctx.material({ vertexColors: true, map }), { order: -2 });
}

function archTrim(ctx, parent) {
  const p = painter(ctx.th.haze, 0, 0.25), cx = ctx.cx;
  for (let i = 0; i <= 26; i++) {
    const a = (i / 26) * Math.PI;
    p.add(G.rbox(1.25, 1.2, 0.6, 0.2, 1), i % 2 ? 0x7d46a0 : 0x6a3a8c, { x: cx + Math.cos(a) * (ARCH_R + 0.62), y: ARCH_SPRING + Math.sin(a) * (ARCH_R + 0.62), z: 0.3, rz: a - Math.PI / 2 });
  }
  for (const side of [-1, 1]) {
    for (let y = ARCH_SPRING - 1.3; y > -3; y -= 1.3) p.add(G.rbox(1.2, 1.25, 0.6, 0.2, 1), 0x6a3a8c, { x: cx + side * (ARCH_R + 0.62), y, z: 0.3 });
  }
  p.add(G.torus(ARCH_R, 0.11, 5, 72, Math.PI), 0xd060ff, { x: cx, y: ARCH_SPRING, z: 0.55 });
  const r = makeRng(701);
  for (let i = 0; i < 18; i++) {
    const a = r.range(0.15, Math.PI - 0.15), x = cx + Math.cos(a) * (ARCH_R + 0.3), y = ARCH_SPRING + Math.sin(a) * (ARCH_R + 0.3), len = r.range(0.4, 1.5);
    p.add(G.sphere(1, 8, 6), 0x7ed321, { x, y, z: 0.65, sx: 0.45, sy: 0.17, sz: 0.2 });
    p.add(G.capsule(0.075, 1, 3, 6), 0x8fe02a, { x, y: y - len / 2, z: 0.7, sy: len });
  }
  ctx.fused(parent, p.parts);
}

// A fat copper pipe through the given points, with bolted flanges at both ends and at every bend.
function copperPipe(p, points, radius) {
  const pts = points.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const path = new THREE.CurvePath();
  for (let i = 0; i + 1 < pts.length; i++) path.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
  for (let i = 0; i + 1 < pts.length; i++) tube(p, points[i], points[i + 1], radius, COPPER, 14);
  const q = new THREE.Quaternion(), e = new THREE.Euler(), up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < pts.length; i++) {
    if (i > 0 && i + 1 < pts.length) p.add(G.sphere(1, 14, 10), COPPER, { x: pts[i].x, y: pts[i].y, z: pts[i].z, s: radius * 1.08 });
    const next = pts[i + 1] || pts[i - 1];
    const dir = next.clone().sub(pts[i]).normalize();
    e.setFromQuaternion(q.setFromUnitVectors(up, dir));
    const off = i > 0 && i + 1 < pts.length ? radius * 1.5 : 0.1;
    p.add(G.cyl(1, 1, 1, 16), COPPER_DARK, { x: pts[i].x + dir.x * off, y: pts[i].y + dir.y * off, z: pts[i].z + dir.z * off, rx: e.x, ry: e.y, rz: e.z, sx: radius * 1.22, sy: radius * 0.55, sz: radius * 1.22 });
  }
}

function fairPipes(ctx, parent) {
  const p = painter(ctx.th.haze, 0, 0.55), cx = ctx.cx, falls = [];
  copperPipe(p, [[cx - 7.4, 40, 0], [cx - 7.4, 14, 0], [cx - 10, 11.4, 0], [cx - 10, 7.4, 0], [cx - 8.2, 5.8, 0.4]], 0.95);
  copperPipe(p, [[cx - 30, 20, -0.5], [cx - 9, 20, -0.5], [cx - 9, 27, -0.5]], 0.55);
  copperPipe(p, [[cx + 7.5, 40, 0], [cx + 7.5, 17, 0], [cx + 9.5, 15, 0], [cx + 30, 15, 0]], 0.75);
  p.add(G.torus(1.05, 0.34, 8, 24), 0x8d7fa8, { x: cx - 8.2, y: 5.6, z: 1.2 });
  p.add(G.circle(1.05, 22), 0x0d2a24, { x: cx - 8.2, y: 5.6, z: 1.15 });
  p.add(G.sphere(1, 12, 8), 0x9bf23f, { x: cx - 8.2, y: 4.95, z: 1.45, sx: 0.85, sy: 0.32, sz: 0.3 });
  cascade(p, falls, cx - 8.2, 4.9, -0.3, 1.55, 1.3, [0x8ff24a, 0x74e440, 0xaefa66, 0x68da48, 0x98f452, 0x7cea42]);
  ctx.fused(parent, p.parts);
  fallStreaks(ctx, parent, falls);
}

// Sagging strings of warm bulbs with pulsing halos. spans: [x0, y0, x1, y1, sag]
function stringLights(ctx, parent, spans, size) {
  const p = painter(ctx.th.haze, 0), spots = [];
  for (const [x0, y0, x1, y1, sag] of spans) {
    const n = Math.round(Math.hypot(x1 - x0, y1 - y0) / 0.85);
    const at0 = (k) => [ctx.cx + x0 + (x1 - x0) * k, y0 + (y1 - y0) * k - sag * 4 * k * (1 - k), 0];
    for (let i = 0; i < n; i++) {
      const a = at0(i / n), b = at0((i + 1) / n);
      tube(p, a, b, 0.035, 0x2a1638, 4);
      p.raw(part(G.sphere(1, 6, 4), i % 4 ? 0xfff0b0 : 0xffc24a, { x: a[0], y: a[1] - 0.2 * size, z: 0.02, sx: 0.13 * size, sy: 0.17 * size, sz: 0.13 * size }));
      spots.push([a[0], a[1] - 0.2 * size]);
    }
  }
  ctx.fused(parent, p.parts);
  halos(ctx, parent, spots, 1.15 * size, 0xffa832);
}

function halos(ctx, parent, spots, size, color) {
  const mat = ctx.material({ map: glowTex(), color, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending });
  const geo = new THREE.PlaneGeometry(1, 1);
  ctx.owned.push(geo);
  swarm(ctx, parent, geo, mat, spots.length, (i, t, d) => {
    d.position.set(spots[i][0], spots[i][1], 0.1);
    d.scale.setScalar(size * (1 + 0.18 * Math.sin(t * 3 + i * 1.7)));
  }, { order: 2 });
}

// Striped carnival tent: walls, pointed roof, scalloped valance and a pennant.
function tent(p, spots, x, y, z, s, a, b) {
  const n = 12;
  for (let i = 0; i < n; i++) {
    const from = (i / n) * TAU, color = i % 2 ? a : b;
    p.add(new THREE.CylinderGeometry(2, 2, 2, 2, 1, true, from, TAU / n), shade(color, -0.12), { x, y: y + s, z, s });
    p.add(new THREE.ConeGeometry(2.6, 2.6, 2, 1, true, from, TAU / n), color, { x, y: y + 3.3 * s, z, s });
    const mid = from + TAU / n / 2;
    p.add(G.sphere(1, 6, 4), i % 2 ? b : a, { x: x + Math.sin(mid) * 2.45 * s, y: y + 1.95 * s, z: z + Math.cos(mid) * 2.45 * s, s: 0.42 * s, sy: 0.33 * s });
    if (Math.cos(mid) > -0.3) spots.push([x + Math.sin(mid) * 2.65 * s, y + 2.15 * s]);
  }
  p.raw(part(G.circle(1, 16), 0xffd36a, { x, y: y + 0.7 * s, z: z + 2.02 * s, sx: 0.75 * s, sy: 1.05 * s }));
  p.add(G.cyl(0.07, 0.07, 1.6, 6), 0xffc24a, { x, y: y + 5.3 * s, z, s });
  flag(p, x, y + 4.6 * s, z, 0.8 * s);
}

// A pink neon swirl: the carnival's unmistakable mascot sign.
function neonSwirl(p, x, y, z, s) {
  for (const [dy, w, h] of [[0, 1.15, 0.42], [0.55, 0.82, 0.36], [1.02, 0.5, 0.3]]) p.raw(part(G.torus(1, 0.13, 6, 24), 0xff8ae6, { x, y: y + dy * s, z, sx: w * s, sy: h * s, sz: s * 0.5 }));
  p.raw(part(G.torus(0.28, 0.07, 6, 12, Math.PI * 1.3), 0xff8ae6, { x: x + 0.08 * s, y: y + 1.45 * s, z, s }));
}

// The fairground on its bridge: railing, tents, and dim culverts with glowing grates below.
function fairground(ctx, parent) {
  const p = painter(ctx.th.haze, 0.08, 0.2), spots = [], cx = ctx.cx;
  p.add(G.box(60, 2.2, 1.5), 0x55307a, { x: cx, y: 1.3, z: -0.6 });
  p.add(G.box(60, 0.35, 1.9), 0x8a55a8, { x: cx, y: 2.45, z: -0.5 });
  for (let x = cx - 24; x <= cx + 24; x += 8) {
    p.add(G.circle(1.55, 22), 0x2fe6c4, { x, y: 0.75, z: 0.2, sy: 0.95 });
    for (let dx = -1.1; dx <= 1.2; dx += 0.55) p.add(G.box(0.16, 2.5, 0.1), 0x241038, { x: x + dx, y: 0.7, z: 0.3 });
    p.add(G.torus(1.65, 0.3, 6, 22, Math.PI), 0x9a5cc0, { x, y: 0.75, z: 0.35 });
  }
  tent(p, spots, cx - 2.6, 2.6, -2.5, 1.1, 0xff3f8e, 0xffd9ec);
  tent(p, spots, cx + 4.6, 2.6, -3.5, 0.9, 0x9a4cff, 0xe6ccff);
  tent(p, spots, cx - 9, 2.6, -4, 0.8, 0xff7a1f, 0xffe3b0);
  tent(p, spots, cx + 12, 2.6, -2, 0.95, 0x22c7d6, 0xd6fbff);
  p.raw(part(G.circle(1, 24), 0x3a0f5a, { x: cx - 2.6, y: 5.35, z: 0.45, s: 1.15 }));
  neonSwirl(p, cx - 2.6, 4.75, 0.6, 0.85);
  for (let x = cx - 24; x <= cx + 24; x += 0.9) p.add(G.box(0.12, 0.9, 0.12), 0x3a1c58, { x, y: 3.05, z: 0.2 });
  p.add(G.box(50, 0.14, 0.14), 0x6a3a8c, { x: cx, y: 3.5, z: 0.2 });
  ctx.fused(parent, p.parts);
  halos(ctx, parent, spots, 1, 0xffb23a);
}

// Sweeping searchlight beams behind the tents.
function beams(ctx, parent) {
  const map = tex('beam', 64, 256, (c) => {
    for (let x = 0; x < 64; x++) {
      const g = c.createLinearGradient(0, 256, 0, 0), k = Math.sin((Math.PI * (x + 0.5)) / 64);
      g.addColorStop(0, `rgba(255,255,255,${0.9 * k})`); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.fillRect(x, 0, 1, 256);
    }
  });
  const mat = ctx.material({ map, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending });
  const geo = new THREE.PlaneGeometry(2.6, 18).translate(0, 9, 0);
  ctx.owned.push(geo);
  const list = [[-5, 0.35, 0x40e0ff], [-1, -0.2, 0xff4fd0], [3.5, 0.25, 0x9a6cff], [7, -0.38, 0x40e0ff]];
  const im = swarm(ctx, parent, geo, mat, list.length, (i, t, d) => {
    d.position.set(ctx.cx + list[i][0], 2, 0);
    d.rotation.set(0, 0, list[i][1] + Math.sin(t * 0.45 + i * 1.9) * 0.16);
  }, { deco: true, order: -3 });
  list.forEach((b, i) => im.setColorAt(i, _col.set(b[2])));
}

// Colored light smeared down the water, shimmering.
function shimmer(ctx, parent, count, z, top, depth, seed) {
  const r = makeRng(seed), colors = [0xffc24a, 0xff5fd0, 0xfff0b0, 0x8a6cff];
  const list = seeds(r, count, (i) => ({ x: ctx.cx - 14 + (((i / 6) | 0) * 7.3) % 28 + r.range(-0.3, 0.3), k: (i % 6) / 6, w: r.range(0.8, 1.9), p: r.range(0, 6) }));
  const mat = ctx.material({ map: puffTex(), transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending });
  const geo = new THREE.PlaneGeometry(1, 1);
  ctx.owned.push(geo);
  const im = swarm(ctx, parent, geo, mat, count, (i, t, d) => {
    const s = list[i];
    d.position.set(s.x + Math.sin(t * 1.6 + s.p) * 0.18, top - s.k * depth - 0.25, z);
    d.scale.set(s.w * (1 + 0.2 * Math.sin(t * 2.3 + s.p)), 0.36, 1);
  }, { order: 3 });
  list.forEach((s, i) => im.setColorAt(i, _col.set(colors[((i / 6) | 0) % 4])));
}

function canal(ctx, parent) {
  const p = painter(ctx.th.haze, 0), top = 0.9, out = new THREE.Color(), lo = new THREE.Color(0x19d0b4), hi = new THREE.Color(0x145e86);
  p.raw(strip(ctx.x0 - 30, ctx.x1 + 30, 1, 8, () => -12, () => top, (x, y) => out.copy(lo).lerp(hi, clamp((y + 1) / 1.9))));
  p.raw(strip(ctx.x0 - 30, ctx.x1 + 30, 1, 1, () => top - 0.05, () => top + 0.1, () => 0x9affe8, 0.02));
  ctx.fused(parent, p.parts, { order: -1 });
}

// Iron mooring ring, moss clumps and slime on the front of the quay.
function quayDetails(ctx) {
  const p = painter(ctx.th.haze, 0, 0.35), r = makeRng(721);
  for (const dx of [-7.5, 1.5, 10]) {
    const x = ctx.cx + dx;
    p.add(G.rbox(0.75, 0.85, 0.2, 0.12, 1), 0x8a5a4a, { x, y: -1.1, z: 3.05 });
    p.add(G.torus(0.52, 0.13, 8, 20), 0xc0764a, { x, y: -1.75, z: 3.22 });
    p.add(G.sphere(0.2, 10, 8), 0xe09a5a, { x, y: -1.15, z: 3.2 });
  }
  for (let x = ctx.cx - 22; x < ctx.cx + 22; x += r.range(1.6, 4)) {
    const y = r.range(-2.9, -2.2);
    p.add(G.sphere(1, 9, 6), r.pick([0x5cb81c, 0x7ed321]), { x, y, z: 3.02, sx: r.range(0.35, 0.9), sy: r.range(0.14, 0.26), sz: 0.16 });
  }
  ctx.fused(ctx.group, p.parts);
}

const CANAL_WATER = {
  stops: [[-36, 0x071a3a], [-16, 0x0a3a62], [-8, 0x0f7a8c], [-4.6, 0x14b8ac], [-3.2, 0x3fe8c8]],
  foam: 0xbaffee, fleck: 0x7ff5dc, ripple: 0xa8fff0, shadow: [0x1f8f8c, 0x187078]
};

function buildFair(ctx) {
  buildStars(ctx);
  buildGlow(ctx, ctx.cx - 1, 3, -40, 30, 0xa040ff, 0.5);
  beams(ctx, ctx.layer(-30, 0.16));
  canal(ctx, ctx.layer(-25, 0.14));
  const fair = ctx.layer(-22, 0.11);
  fairground(ctx, fair);
  shimmer(ctx, fair, 36, 0.8, 0.9, 1.4, 731);
  const wall = ctx.layer(-14, 0.05);
  archWall(ctx, wall);
  archTrim(ctx, wall);
  fairPipes(ctx, ctx.layer(-12.6, 0.05));
  const lights = ctx.layer(-10.5, 0.035);
  stringLights(ctx, lights, [[-13, 12, 0, 9.6, 1.4], [0, 9.6, 13, 11.5, 1.3]], 1);
  stringLights(ctx, lights, [[-12, 17.5, 11, 15.5, 2.2], [-12, 24, 12, 25, 2.6]], 1);
  quayDetails(ctx);
  shimmer(ctx, ctx.group, 48, 3.5, -3.4, 8, 732);
}

const BUILDERS = [buildLagoon, buildBathroom, buildFair];

export function createEnvironment(theme = 0, bounds = { minX: -11, maxX: 12, maxY: 13 }) {
  const id = THEMES[theme] ? theme : 0;
  const ctx = makeContext(id, bounds);
  buildSky(ctx);
  if (id !== 2) buildSunOrMoon(ctx);
  if (id === 0) buildClouds(ctx);
  buildGround(ctx);
  BUILDERS[id](ctx);
  return {
    group: ctx.group,
    update(dt, t, camera) {
      const shift = camera ? camera.position.x - ctx.cx : 0;
      for (let i = 0; i < ctx.layers.length; i++) ctx.layers[i].g.position.x = shift * ctx.layers[i].follow;
      for (let i = 0; i < ctx.anims.length; i++) ctx.anims[i](t);
    },
    setQuality(tier) {
      for (let i = 0; i < ctx.deco.length; i++) ctx.deco[i].visible = tier > 0;
    },
    dispose() {
      ctx.group.removeFromParent();
      for (const r of ctx.owned) r.dispose();
      ctx.owned.length = 0;
    }
  };
}

// ================================================================ blocks
// Block texture atlas: rows 0..0.75 (top of the canvas) are the face, the bottom quarter is the edge / end band.
function drawWood(c, w, h) {
  const r = makeRng(301), face = h * 0.75;
  c.fillStyle = css(0xd58a3c); c.fillRect(0, 0, w, h);
  for (let i = 0; i < 46; i++) {
    const y = r() * face, amp = r.range(1, 7), ph = r() * 6, k = r.int(1, 3);
    c.strokeStyle = css(i % 3 ? 0x9c5a22 : 0xf2b362, r.range(0.35, 0.8));
    c.lineWidth = r.range(1.5, 6);
    c.beginPath();
    for (let x = 0; x <= w; x += 8) c[x ? 'lineTo' : 'moveTo'](x, y + Math.sin((x / w) * TAU * k + ph) * amp);
    c.stroke();
  }
  for (let i = 0; i < 6; i++) {
    const x = r() * w, y = r.range(0.08, 0.92) * face;
    wrapped(w, (o) => {
      for (let k = 3; k > 0; k--) {
        c.strokeStyle = css(0x7a461e, 0.85); c.lineWidth = 2.5;
        c.beginPath(); c.ellipse(x + o, y, k * 7, k * 3.2, 0, 0, TAU); c.stroke();
      }
    });
  }
  c.fillStyle = css(0xb36b2c); c.fillRect(0, face, w, h - face);
  c.strokeStyle = css(0x6e401c, 0.85); c.lineWidth = 4;
  for (let x = -40; x < w + 40; x += 85) for (let k = 1; k < 6; k++) { c.beginPath(); c.arc(x, h + 24, k * 22, Math.PI, TAU); c.stroke(); }
}

function drawStone(c, w, h) {
  const r = makeRng(302);
  c.fillStyle = css(0xa7a09c); c.fillRect(0, 0, w, h);
  speckle(c, r, 0, 0, w, h, 130, [css(0x8a7f79, 0.5), css(0xc9c3be, 0.5)], 8, 26);
  speckle(c, r, 0, 0, w, h, 1100, [css(0x6a5d55, 0.8), css(0xe0dbd4, 0.85), css(0x827870)], 1, 4.2);
}

// Ice: a clear aqua face with a paler heart; the bottom band is the near-opaque white used for rims and strokes.
function drawGlass(c, w, h) {
  const face = h * 0.75;
  c.clearRect(0, 0, w, h);
  c.fillStyle = 'rgba(128,226,246,0.62)'; c.fillRect(0, 0, w, face);
  const r = makeRng(303);
  for (let i = 0; i < 16; i++) {
    const x = r() * w, y = r() * face, size = r.range(30, 80);
    wrapped(w, (o) => {
      c.fillStyle = 'rgba(214,250,255,0.22)';
      c.beginPath(); c.ellipse(x + o, y, size, size * 0.45, -0.8, 0, TAU); c.fill();
    });
  }
  c.fillStyle = 'rgba(244,254,255,0.97)'; c.fillRect(0, face, w, h - face);
}

const MAT_DRAW = [drawWood, drawGlass, drawStone];
const blockMats = new Map();
const TINT = [0xffffff, 0xe2dcd8, 0xb4aaa6];

function blockMaterial(mat, level) {
  const key = mat * 3 + level;
  let m = blockMats.get(key);
  if (m) return m;
  const map = tex('block' + mat, 512, 512, MAT_DRAW[mat], true, false);
  const glass = mat === 1;
  m = new THREE.MeshStandardMaterial({
    map, vertexColors: true, color: TINT[level],
    roughness: glass ? 0.06 : mat === 2 ? 0.8 : 0.45, metalness: 0,
    transparent: glass, depthWrite: !glass, opacity: glass ? 0.92 + level * 0.04 : 1,
    emissive: glass ? 0x1b5266 : mat === 0 ? 0x1c0c02 : 0x000000
  });
  blockMats.set(key, m);
  return m;
}

// Collider outline, counter-clockwise, with slightly clipped corners.
function outlineOf(shape, w, h) {
  if (shape === 1) {
    const pts = [];
    for (let i = 0; i < 28; i++) pts.push([(Math.cos((i / 28) * TAU) * w) / 2, (Math.sin((i / 28) * TAU) * w) / 2]);
    return pts;
  }
  const corners = shape === 2 ? [[-w / 2, -h / 3], [w / 2, -h / 3], [0, (2 * h) / 3]] : [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
  const cut = Math.min(0.045, w * 0.12, h * 0.12);
  const pts = [];
  corners.forEach((c, i) => {
    for (const other of [corners[(i + corners.length - 1) % corners.length], corners[(i + 1) % corners.length]]) {
      const len = Math.hypot(other[0] - c[0], other[1] - c[1]);
      pts.push([c[0] + ((other[0] - c[0]) / len) * cut, c[1] + ((other[1] - c[1]) / len) * cut]);
    }
  });
  return pts;
}

// Split long edges so chips have vertices to move.
function subdivide(pts, step) {
  const out = [];
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length];
    const n = Math.min(5, Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });
  return out;
}

// The outline moved inward by a bevel width, with optional seeded chips.
function insetOf(pts, amount, chip) {
  return pts.map((p, i) => {
    const a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length];
    let e1x = p[0] - a[0], e1y = p[1] - a[1], e2x = b[0] - p[0], e2y = b[1] - p[1];
    const l1 = Math.hypot(e1x, e1y), l2 = Math.hypot(e2x, e2y);
    e1x /= l1; e1y /= l1; e2x /= l2; e2y /= l2;
    let nx = -e1y - e2y, ny = e1x + e2x;
    const l = Math.hypot(nx, ny) || 1;
    nx /= l; ny /= l;
    const cos = Math.max(0.5, nx * -e1y + ny * e1x);
    const d = amount / cos + (chip ? chip() : 0);
    return [p[0] + nx * d, p[1] + ny * d];
  });
}

// Accumulates a beveled prism; uvFace and uvSide map into the atlas, tint is a vertex color multiplier.
function mesher(uvFace, uvSide) {
  const pos = [], nrm = [], uv = [], col = [];
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3();
  const tri = (a, b, c, side, tint) => {
    n.crossVectors(e1.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]), e2.set(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize();
    for (const v of [a, b, c]) {
      pos.push(v[0], v[1], v[2]); nrm.push(n.x, n.y, n.z);
      if (typeof tint === 'number') col.push(tint, tint, tint); else col.push(tint[0], tint[1], tint[2]);
      uv.push(...(side ? uvSide(v, side) : uvFace(v)));
    }
  };
  const quad = (a, b, c, d, side, tint) => { tri(a, b, c, side, tint); tri(a, c, d, side, tint); };
  return { tri, quad, build: () => geoFrom(pos, nrm, uv, col) };
}

function atlasMapping(shape, w, h) {
  const tall = shape === 0 && h > w;
  const phase = ((w * 7.31 + h * 3.17 + shape * 0.41) % 1 + 1) % 1;
  const cross = shape === 1 ? w / 2 : Math.max(tall ? w / 2 : (2 * h) / 3, 0.3);
  const vk = Math.min(0.3, 0.36 / cross);
  const uvFace = (v) => {
    const along = tall ? v[1] : v[0], across = tall ? -v[0] : v[1];
    return [along / 3 + phase, 0.635 + across * vk];
  };
  // side: {along, end} of the edge being built
  const uvSide = (v, side) => {
    const s = side.ax * v[0] + side.ay * v[1];
    return [side.end ? v[2] * 0.6 + s * 0.6 : s / 3 + phase, side.end ? 0.02 + 0.21 * clamp((v[2] + 0.45) / 0.9) : 0.05 + 0.15 * clamp((v[2] + 0.45) / 0.9)];
  };
  return { uvFace, uvSide, tall };
}

const at = (p, z) => [p[0], p[1], z];

function prismWalls(m, outer, inner, mat, shape, tall) {
  const zf = BLOCK_DEPTH / 2, bevelZ = zf - 0.07;
  const glass = mat === 1;
  for (let i = 0; i < outer.length; i++) {
    const j = (i + 1) % outer.length;
    const a = outer[i], b = outer[j];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const ax = (b[0] - a[0]) / len, ay = (b[1] - a[1]) / len;
    const end = mat === 0 && shape === 0 && (tall ? Math.abs(ax) > 0.8 : Math.abs(ay) > 0.8);
    const side = { ax, ay, end };
    const lit = glass ? [0.45, 0.82, 0.95] : end ? 0.62 : 0.78;
    m.quad(at(a, -zf), at(b, -zf), at(b, bevelZ), at(a, bevelZ), side, lit);
    m.quad(at(a, bevelZ), at(b, bevelZ), at(inner[j], zf), at(inner[i], zf), side, glass ? 0.95 : end ? 0.8 : mat === 2 ? 1.2 : 1.18);
  }
}

function fan(m, pts, z, center, tint) {
  for (let i = 0; i < pts.length; i++) m.tri(at(center, z), at(pts[i], z), at(pts[(i + 1) % pts.length], z), null, tint);
}

const ring = (m, outer, inner, z, tint) => {
  for (let i = 0; i < outer.length; i++) {
    const j = (i + 1) % outer.length;
    m.quad(at(outer[i], z), at(outer[j], z), at(inner[j], z), at(inner[i], z), null, tint);
  }
};

// Wood wheel and millstone: concentric bands on the disc face.
function discFace(m, inner, mat) {
  const z = BLOCK_DEPTH / 2;
  const scaled = (k) => inner.map((p) => [p[0] * k, p[1] * k]);
  const bands = mat === 0
    ? [[1, 0.86, 0.42], [0.86, 0.3, 1.04], [0.3, 0.2, 0.45]]
    : mat === 1 ? [[1, 0.84, [0.3, 0.72, 0.9]], [0.84, 0.77, 1.35], [0.77, 0.4, 1]]
      : [[1, 0.82, 0.55], [0.82, 0.64, 1.1], [0.64, 0.24, 0.92]];
  for (const [a, b, tint] of bands) ring(m, scaled(a), scaled(b), z, tint);
  fan(m, scaled(bands[2][1]), z, [0, 0], mat === 0 ? 0.9 : mat === 1 ? 1 : 0.34);
}

// Dark (or deep aqua) rim around a flat face; returns the outline of what is left inside it. The outlines are
// convex and centered on their centroid, so scaling inward can never fold over, even at clipped corners.
function rimmed(m, inner, shape, w, h, width, tint) {
  const t = Math.min(width, Math.min(w, h) * 0.17);
  const tri = 1 - Math.min(0.4, t / (h / 3));
  const kx = shape === 2 ? tri : 1 - (2 * t) / w, ky = shape === 2 ? tri : 1 - (2 * t) / h;
  const next = inner.map((p) => [p[0] * kx, p[1] * ky]);
  ring(m, inner, next, BLOCK_DEPTH / 2, tint);
  return next;
}

// A flat bar from a to b on the face, mapped like a face quad unless side selects the edge band.
function bar(m, a, b, width, z, tint, side = null) {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * width / 2, ny = (dx / len) * width / 2;
  m.quad([a[0] - nx, a[1] - ny, z], [b[0] - nx, b[1] - ny, z], [b[0] + nx, b[1] + ny, z], [a[0] + nx, a[1] + ny, z], side, tint);
}

// Near-square wood: a plank panel inside a raised frame with an X brace.
function crate(m, inner, w, h) {
  const z = BLOCK_DEPTH / 2, board = Math.min(w, h) * 0.15;
  const x = w / 2 - 0.07 - board / 2, y = h / 2 - 0.07 - board / 2;
  const panel = rimmed(m, inner, 0, w, h, 0.03, 0.3);
  fan(m, panel, z, [0, 0], 0.62);
  for (const dir of [-1, 1]) {
    bar(m, [-x, -y * dir], [x, y * dir], board + 0.05, z + 0.008 + dir * 0.001, 0.28);
    bar(m, [-x, -y * dir], [x, y * dir], board, z + 0.012 + dir * 0.001, 1.05);
  }
  const frame = [[[-x - board / 2, y], [x + board / 2, y]], [[-x - board / 2, -y], [x + board / 2, -y]], [[-x, -y + board / 2], [-x, y - board / 2]], [[x, -y + board / 2], [x, y - board / 2]]];
  frame.forEach(([a, b], i) => {
    bar(m, a, b, board + 0.04, z + 0.016, 0.3);
    bar(m, a, b, board, z + 0.02 + (i % 2) * 0.001, 1.12);
  });
}

// Ice highlight strokes: a corner bracket up left and a short glint down right, in the white atlas band.
function glints(m, shape, w, h) {
  const z = BLOCK_DEPTH / 2 + 0.01, s = Math.min(w, h), t = Math.max(0.03, s * 0.075);
  const white = { ax: 1, ay: 0, end: false };
  const stroke = (a, b, width) => bar(m, a, b, width, z, 1.5, white);
  if (shape === 2) {
    stroke([-w * 0.24, -h * 0.12], [-w * 0.04, h * 0.34], t);
    stroke([w * 0.14, -h * 0.2], [w * 0.26, -h * 0.2], t * 0.8);
    return;
  }
  const hx = shape === 1 ? w * 0.27 : w / 2 - 0.13 - t / 2, hy = shape === 1 ? w * 0.27 : h / 2 - 0.13 - t / 2;
  if (hx <= 0.02 || hy <= 0.02) return stroke(w > h ? [-w * 0.3, h * 0.08] : [-w * 0.1, h * 0.3], w > h ? [w * 0.05, h * 0.08] : [-w * 0.1, -h * 0.05], t);
  stroke([-hx, hy - Math.min(hy * 1.1, 0.5)], [-hx, hy], t);
  stroke([-hx, hy], [-hx + Math.min(hx * 0.9, 0.45), hy], t);
  stroke([hx - s * 0.2, -hy], [hx, -hy + s * 0.2], t * 0.7);
}

// Faceted rock face: a raised center with uneven shading per triangle.
function rockFacets(m, pts, r) {
  const z = BLOCK_DEPTH / 2;
  const cx = r.range(-0.05, 0.05), cy = r.range(-0.03, 0.03);
  for (let i = 0; i < pts.length; i++) m.tri([cx, cy, z + 0.035], at(pts[i], z), at(pts[(i + 1) % pts.length], z), null, r.range(0.82, 1.16));
}

function nails(m, shape, w, h) {
  const z = BLOCK_DEPTH / 2 + 0.028;
  const r = Math.min(0.055, Math.min(w, h) * 0.13);
  let spots;
  if (shape === 1) spots = [0, 1, 2, 3].map((i) => [Math.cos(i * 1.5708 + 0.8) * w * 0.3, Math.sin(i * 1.5708 + 0.8) * w * 0.3]);
  else if (shape === 2) spots = [[-w * 0.26, -h * 0.2], [w * 0.26, -h * 0.2], [0, h * 0.34]];
  else if (Math.abs(w - h) < 0.3) spots = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [x * (w / 2 - 0.07 - Math.min(w, h) * 0.075), y * (h / 2 - 0.07 - Math.min(w, h) * 0.075)]);
  else spots = [-1, 1].map((s) => (w > h ? [s * (w / 2 - 0.16), 0] : [0, s * (h / 2 - 0.16)]));
  for (const [x, y] of spots) {
    const head = [], glint = [];
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU;
      head.push([x + Math.cos(a) * r, y + Math.sin(a) * r]);
      glint.push([x - r * 0.25 + Math.cos(a) * r * 0.4, y + r * 0.25 + Math.sin(a) * r * 0.4]);
    }
    fan(m, head, z, [x, y], 0.08);
    fan(m, glint, z + 0.003, [x - r * 0.25, y + r * 0.25], 0.85);
  }
}

function blockGeo(mat, shape, w, h) {
  const map = atlasMapping(shape, w, h);
  const m = mesher(map.uvFace, map.uvSide);
  const r = makeRng(Math.round(w * 977 + h * 3571 + shape * 13));
  const stone = mat === 2;
  const bevel = Math.min(mat === 1 ? 0.075 : mat === 2 ? 0.085 : 0.065, Math.min(w, h) * 0.2);
  const rough = stone && shape !== 1;
  const outer = rough ? subdivide(outlineOf(shape, w, h), 0.42) : outlineOf(shape, w, h);
  const inner = insetOf(outer, bevel, rough ? () => r.range(-0.02, 0.07) * Math.min(1, Math.min(w, h) * 2) : null);
  prismWalls(m, outer, inner, mat, shape, map.tall);
  blockFace(m, mat, shape, w, h, inner, r);
  return m.build();
}

const isCrate = (mat, shape, w, h) => mat === 0 && shape === 0 && w / h >= 0.8 && w / h <= 1.25;

function blockFace(m, mat, shape, w, h, inner, r) {
  const z = BLOCK_DEPTH / 2;
  if (shape === 1) discFace(m, inner, mat);
  else if (isCrate(mat, shape, w, h)) crate(m, inner, w, h);
  else if (mat === 0) fan(m, rimmed(m, inner, shape, w, h, 0.045, 0.42), z, [0, 0], 1.04);
  else if (mat === 1) {
    const lip = rimmed(m, inner, shape, w, h, 0.075, [0.28, 0.7, 0.88]);
    fan(m, rimmed(m, lip, shape, w * 0.85, h * 0.85, 0.035, 1.35), z, [0, 0], 1);
  }
  else rockFacets(m, rimmed(m, inner, shape, w, h, 0.06, 0.55), r);
  if (mat === 0) nails(m, shape, w, h);
  if (mat === 1) glints(m, shape, w, h);
}

// ---------------------------------------------------------------- cracks
function crackTree(c, r, x, y, angle, len, width, depth) {
  c.lineWidth = width;
  c.beginPath(); c.moveTo(x, y);
  for (let i = 0; i < 4; i++) {
    angle += r.range(-0.6, 0.6);
    x += (Math.cos(angle) * len) / 4; y += (Math.sin(angle) * len) / 4;
    c.lineTo(x, y);
    if (depth > 0 && i === 1) {
      c.stroke();
      crackTree(c, r, x, y, angle + r.sign() * r.range(0.7, 1.2), len * 0.6, width * 0.65, depth - 1);
      c.lineWidth = width; c.beginPath(); c.moveTo(x, y);
    }
  }
  c.stroke();
}

// Cracks on a 3 x 3 grid of seeds so even a 0.4 wide plank gets its share. 256 px = 1 world unit.
function drawCracks(c, w, h, mat, level) {
  const paint = (color, offset, extra) => {
    const r = makeRng(400 + level);
    c.strokeStyle = color; c.lineCap = 'round'; c.lineJoin = 'round';
    const n = level === 1 ? 2 : 3, cell = w / n;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const x = (i + r.range(0.25, 0.75)) * cell, y = (j + r.range(0.25, 0.75)) * cell, a = r.range(0, TAU);
        const width = (level === 1 ? 8 : 13) + extra, len = cell * (level === 1 ? 0.5 : 0.62);
        for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) {
          const s = makeRng(1000 + i * 17 + j * 5);
          crackTree(c, s, x + ox + offset, y + oy + offset, a, len, width, 1);
          if (level === 2) crackTree(c, s, x + ox + offset, y + oy + offset, a + 3, len * 0.8, width * 0.8, 1);
        }
      }
    }
  };
  c.clearRect(0, 0, w, h);
  const glass = mat === 1;
  paint(glass ? 'rgba(20,70,105,0.75)' : 'rgba(255,240,215,0.3)', 4, -3);
  paint(glass ? '#ffffff' : css(mat === 0 ? 0x2f1606 : 0x252a33), 0, 0);
}

const crackMats = new Map();
function crackMaterial(mat, level) {
  const key = mat * 3 + level;
  let m = crackMats.get(key);
  if (!m) {
    const map = tex('crack' + key, 512, 512, (c, w, h) => drawCracks(c, w, h, mat, level), true, true);
    m = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false });
    crackMats.set(key, m);
  }
  return m;
}

function crackGeo(shape, w, h) {
  const phase = (w * 0.63 + h * 0.29) % 1;
  const m = mesher((v) => [v[0] / 2 + 0.5 + phase, v[1] / 2 + 0.5 + phase], () => [0, 0]);
  const pts = insetOf(outlineOf(shape, w, h), Math.min(0.02, w * 0.05, h * 0.05), null);
  fan(m, pts, BLOCK_DEPTH / 2 + 0.042, [0, 0], 1);
  return m.build();
}

const blockGeos = new Map();
export function createBlock(mat = 0, shape = 0, w = 1, h = 1) {
  const key = `${mat}|${shape}|${w.toFixed(3)}|${h.toFixed(3)}`;
  let geo = blockGeos.get(key);
  if (!geo) { geo = { body: blockGeo(mat, shape, w, h), crack: crackGeo(shape, w, h) }; blockGeos.set(key, geo); }
  const group = new THREE.Group();
  const body = new THREE.Mesh(geo.body, blockMaterial(mat, 0));
  body.castShadow = true; body.receiveShadow = true;
  const crack = new THREE.Mesh(geo.crack, crackMaterial(mat, 1));
  crack.visible = false; crack.castShadow = false; crack.renderOrder = 3;
  if (mat === 1) body.renderOrder = 2;
  group.add(body, crack);
  return {
    group,
    setDamage(level) {
      const l = level <= 0 ? 0 : level >= 2 ? 2 : 1;
      body.material = blockMaterial(mat, l);
      crack.visible = l > 0;
      if (l > 0) crack.material = crackMaterial(mat, l);
    },
    // geometry, textures and materials are shared between blocks and stay cached
    dispose() { group.removeFromParent(); }
  };
}

// ================================================================ static ledges
// Every part stays inside the w x h outline so the ledge matches its collider.
function ledgeGrass(w, h, r) {
  const d = LEDGE_DEPTH, cap = Math.min(0.24, h * 0.4), body = h - cap, p = [];
  p.push(part(G.box(w - 0.1, h - cap * 0.6, d - 0.3), 0x5b4a40, { y: -cap * 0.3 }));
  const n = Math.max(1, Math.round(w / Math.max(0.42, body * 1.1))), step = w / n;
  for (let i = 0; i < n; i++) {
    const bw = step * 1.04 - (i === 0 || i === n - 1 ? step * 0.04 : 0), bh = body * r.range(0.86, 1);
    p.push(part(G.rbox(bw, bh, d - r.range(0.04, 0.22), Math.min(bw, bh) * 0.36, 2), r.pick([0x9b8674, 0x8a7767, 0xa9947f, 0x7d6a5b]), { x: -w / 2 + step * (i + 0.5), y: -h / 2 + bh / 2 }));
  }
  p.push(part(G.rbox(w, cap, d, cap * 0.45, 2), 0x7ed321, { y: h / 2 - cap / 2 }));
  const tufts = Math.max(2, Math.round(w / 0.28));
  for (let i = 0; i < tufts; i++) {
    const s = w / tufts;
    p.push(part(G.sphere(1, 8, 6), i % 2 ? 0x7ed321 : 0x5cbc22, { x: -w / 2 + s * (i + 0.5), y: h / 2 - cap, z: d / 2 - 0.1, sx: s * 0.5, sy: Math.min(h * 0.3, r.range(0.08, 0.2)), sz: 0.1 }));
  }
  return p;
}

function ledgeTiles(w, h) {
  const d = LEDGE_DEPTH, cap = Math.min(0.2, h * 0.3), p = [];
  p.push(part(G.box(w - 0.08, h - cap, d - 0.16), 0x7aa6b4, { y: -cap / 2 }));
  p.push(part(G.rbox(w, cap, d, cap * 0.4, 2), 0xf8fcff, { y: h / 2 - cap / 2 }));
  const bh = h - cap, nx = Math.max(1, Math.round(w / 0.5)), ny = Math.max(1, Math.round(bh / 0.5));
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      const tw = w / nx, th = bh / ny;
      p.push(part(G.rbox(tw - 0.035, th - 0.035, 0.12, 0.035, 1), (i + j) % 2 ? 0x4fc6d4 : 0xf2fbff, { x: -w / 2 + tw * (i + 0.5), y: -h / 2 + th * (j + 0.5), z: d / 2 - 0.09 }));
    }
  }
  return p;
}

// Mossy purple quay stone with slime drips.
function ledgeBrick(w, h, r) {
  const d = LEDGE_DEPTH, cap = Math.min(0.2, h * 0.34), body = h - cap, p = [];
  p.push(part(G.box(w - 0.06, h - 0.06, d - 0.2), 0x2a1440, { y: -0.01 }));
  const ny = Math.max(1, Math.round(body / 0.34)), bh = body / ny;
  for (let j = 0; j < ny; j++) {
    const nx = Math.max(1, Math.round(w / 0.68)), bw = w / nx;
    const cuts = [-w / 2];
    for (let x = -w / 2 + (j % 2 ? bw / 2 : bw); x < w / 2 - 0.05; x += bw) cuts.push(x);
    cuts.push(w / 2);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const len = cuts[i + 1] - cuts[i];
      p.push(part(G.rbox(len - 0.03, bh - 0.03, d - 0.05, 0.08, 1), r.pick([0xa766c0, 0x8c50a8, 0x9a5cb0, 0xb478c8]), { x: cuts[i] + len / 2, y: -h / 2 + bh * (j + 0.5) }));
    }
  }
  p.push(part(G.rbox(w, cap, d, cap * 0.4, 2), 0x7a5a94, { y: h / 2 - cap / 2 }));
  for (let x = -w / 2 + 0.14; x < w / 2 - 0.1; x += r.range(0.2, 0.55)) {
    const len = Math.min(r.range(0.08, 0.3), h * 0.45);
    p.push(part(G.sphere(1, 8, 6), r.pick([0x7ed321, 0x96e634]), { x, y: h / 2 - cap * 0.7, z: d / 2 - 0.07, sx: 0.18, sy: cap * 0.36, sz: 0.09 }));
    p.push(part(G.capsule(0.045, 1, 3, 6), 0x8fe02a, { x, y: h / 2 - cap - len / 2, z: d / 2 - 0.05, sy: len * 0.8 }));
  }
  return p;
}

const LEDGES = [ledgeGrass, ledgeTiles, ledgeBrick];
const ledgeGeos = new Map();

export function createStatic(w = 3, h = 0.6, theme = 0) {
  const id = LEDGES[theme] ? theme : 0;
  const key = `${id}|${w.toFixed(3)}|${h.toFixed(3)}`;
  let geo = ledgeGeos.get(key);
  if (!geo) {
    geo = fuse(LEDGES[id](w, h, makeRng(Math.round(w * 733 + h * 191 + id)))).geometry;
    ledgeGeos.set(key, geo);
  }
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(geo, id === 1 ? glossVC : clayVC);
  mesh.castShadow = true; mesh.receiveShadow = true;
  group.add(mesh);
  return { group, dispose() { group.removeFromParent(); } };
}

// ================================================================ launcher
const FORK_X = 0.52, FORK_Y = 1.72, FORK_Z = 0.24, POUCH_R = 0.3;
const MOUNDS = [[PAL.dirt, PAL.grass], [0x9fdfe4, 0xffffff], [0x6e6254, 0x7cc83c]];

function moundParts(theme) {
  const [base, top] = MOUNDS[theme], r = makeRng(501 + theme);
  const p = [
    part(G.dome(1, 20, 6), base, { sx: 0.82, sy: 0.3, sz: 0.62 }),
    part(G.dome(1, 16, 5), top, { y: 0.19, sx: 0.55, sy: 0.17, sz: 0.44 })
  ];
  for (let i = 0; i < 13; i++) {
    const a = (i / 13) * TAU, s = r.range(0.08, 0.15);
    p.push(part(G.sphere(1, 8, 6), i % 3 ? base : top, { x: Math.cos(a) * 0.76, y: s * 0.4, z: Math.sin(a) * 0.55, s }));
  }
  return p;
}

// One toilet plunger: handle from the mound up into a red bell cup whose mouth is the fork tip.
function plungerParts(side) {
  const tipX = side * FORK_X, z = side * FORK_Z;
  const tilt = -side * 0.27;
  const lean = (d) => [tipX - side * d * Math.sin(0.27), FORK_Y - d * Math.cos(0.27), z * (1 - d * 0.35)];
  const foot = lean(1.62), neck = lean(0.24);
  const rod = (a, b, r, color) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / len, dy / len, dz / len));
    const e = new THREE.Euler().setFromQuaternion(q);
    return part(G.cyl(1, 1, 1, 10), color, { x: a[0] + dx / 2, y: a[1] + dy / 2, z: a[2] + dz / 2, rx: e.x, ry: e.y, rz: e.z, sx: r, sy: len, sz: r });
  };
  const bell = new THREE.LatheGeometry([[0.001, -0.25], [0.09, -0.24], [0.1, -0.16], [0.21, -0.12], [0.26, -0.03], [0.27, 0.05], [0.215, 0.05], [0.18, -0.04], [0.001, -0.07]].map(([x, y]) => new THREE.Vector2(x, y)), 18);
  const at0 = lean(0.02);
  const parts = [
    rod(foot, neck, 0.085, PAL.wood),
    rod(lean(0.92), lean(0.82), 0.097, PAL.woodLight),
    rod(lean(1.14), lean(1.08), 0.094, PAL.woodDark),
    part(bell, PAL.plunger, { x: at0[0], y: at0[1], z: at0[2], rz: tilt }),
    part(G.torus(0.243, 0.038, 6, 20), PAL.plungerDark, { x: tipX, y: FORK_Y + 0.02, z, rx: Math.PI / 2, ry: tilt }),
    // elastic knotted around the neck of the cup
    part(G.torus(0.108, 0.034, 6, 14), 0xf6f6f2, { x: lean(0.21)[0], y: lean(0.21)[1], z: lean(0.21)[2], rx: Math.PI / 2, ry: tilt })
  ];
  bell.dispose();
  return parts;
}

// Underwear elastic: unit length, hanging down -Y from its pivot, white with a red and a blue stripe.
let bandGeometry = null;
function bandGeo() {
  if (!bandGeometry) {
    bandGeometry = fuse([
      part(G.box(0.1, 1, 0.035), 0xfbfaf4, { y: -0.5 }),
      part(G.box(0.02, 1, 0.042), 0xe5443b, { x: -0.022, y: -0.5 }),
      part(G.box(0.02, 1, 0.042), 0x2f7fe0, { x: 0.022, y: -0.5 })
    ]).geometry;
  }
  return bandGeometry;
}

// A cradle of cotton curved around the terd on its -X side; rotation.z aims the opening at the forks.
let pouchGeometry = null;
function pouchGeo() {
  if (!pouchGeometry) {
    const p = [];
    for (let i = 0; i < 9; i++) {
      const a = Math.PI + (i - 4) * 0.25;
      const x = Math.cos(a) * POUCH_R, y = Math.sin(a) * POUCH_R;
      const h = 0.4 - Math.abs(i - 4) * 0.03;
      p.push(part(G.box(0.1, 0.095, 1), i === 4 ? 0xe9e2d2 : 0xfbfaf4, { x, y, rz: a - Math.PI, sz: h }));
    }
    for (const z of [-0.14, 0.14]) p.push(part(G.box(0.05, 0.05, 0.05), 0xe5443b, { x: -POUCH_R - 0.035, z }));
    pouchGeometry = fuse(p).geometry;
  }
  return pouchGeometry;
}

export function createLauncher(theme = 0) {
  const id = MOUNDS[theme] ? theme : 0;
  const group = new THREE.Group();
  const body = fuse([...moundParts(id), ...plungerParts(-1), ...plungerParts(1)], clayVC, { cast: true, receive: true });
  const meshOf = (geo) => { const m = new THREE.Mesh(geo, clayVC); m.castShadow = true; return m; };
  const bandL = meshOf(bandGeo()), bandR = meshOf(bandGeo()), pouch = meshOf(pouchGeo());
  group.add(body, bandL, bandR, pouch);
  const forkLeft = new THREE.Vector3(-FORK_X + 0.05, FORK_Y - 0.19, -FORK_Z - 0.02);
  const forkRight = new THREE.Vector3(FORK_X - 0.05, FORK_Y - 0.19, FORK_Z + 0.02);
  const local = new THREE.Vector3();
  let pulled = false, offX = 0, offY = 0, age = 10;

  function band(mesh, fork, x, y, z) {
    const len = stretchBetween(mesh, fork.x, fork.y, fork.z, x, y, z);
    const thin = clamp(1.3 - len * 0.16, 0.95, 1.25);
    mesh.scale.set(thin, len, thin);
  }
  // pouch center at (x, y): orient the cradle toward the forks and tie both bands to its back
  function pose(x, y) {
    const dx = -x, dy = FORK_Y - y;
    const aim = Math.hypot(dx, dy) < 0.25 ? Math.PI / 2 : Math.atan2(dy, dx);
    pouch.position.set(x, y, 0);
    pouch.rotation.z = aim;
    const bx = x - Math.cos(aim) * POUCH_R, by = y - Math.sin(aim) * POUCH_R;
    band(bandL, forkLeft, bx, by, -0.16);
    band(bandR, forkRight, bx, by, 0.16);
  }
  pose(0, LAUNCHER_REST_Y);

  return {
    group, forkLeft, forkRight,
    setPouch(x, y, visible) {
      if (!visible) {
        if (pulled) { pulled = false; age = 0; offX = local.x; offY = local.y - LAUNCHER_REST_Y; }
        return;
      }
      group.updateWorldMatrix(true, false);
      group.worldToLocal(local.set(x, y, 0));
      pulled = true;
      pose(local.x, local.y);
    },
    update(dt) {
      if (pulled || age >= 1.2) return;
      age += dt;
      const k = age >= 1.2 ? 0 : Math.exp(-5 * age) * Math.cos(34 * age);
      pose(offX * k, LAUNCHER_REST_Y + offY * k);
    },
    dispose() {
      group.removeFromParent();
      body.geometry.dispose();
    }
  };
}
