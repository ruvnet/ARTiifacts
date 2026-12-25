// World extra: "Porcelain Peak" (snow resort at pink sunset) and "Mount Flushmore" (volcano castle), plus their
// static ledges. Same conventions as world.js: scenery is unlit with haze baked into vertex colors and fused
// per parallax layer; only what sits at the play plane is lit.
import { THREE, G, clayVC, matteVC, part, fuse, canvasTex, makeRng, clamp, shade } from './kit.js';

const TAU = Math.PI * 2;
const DEFAULT_BOUNDS = { minX: -9.5, maxX: 9.5, maxY: 12 };
const LEDGE_DEPTH = 1.4;
const LIQUID_Y = -3.2;
const LIQUID_Z = 3.35;

// ================================================================ color and geometry helpers
const _col = new THREE.Color(), _mix = new THREE.Color(), _v = new THREE.Vector3();
// Inverse of the renderer's ACES tone map, so unlit scenery shows the palette instead of washing out.
const ACES_IN_INV = new THREE.Matrix3().set(0.59719, 0.35458, 0.04823, 0.076, 0.90834, 0.01566, 0.0284, 0.13383, 0.83777).invert();
const ACES_OUT_INV = new THREE.Matrix3().set(1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602).invert();

function unFilm(y) {
  const v = clamp(y, 0, 0.93);
  const a = 1 - 0.983729 * v, b = 0.0245786 - 0.432951 * v, c = -(0.000090537 + 0.238081 * v);
  return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
}

function grade(geo, amount = 0.85) {
  const c = geo.attributes.color;
  for (let i = 0; i < c.count; i++) {
    const r = c.getX(i), g = c.getY(i), b = c.getZ(i);
    _v.set(r, g, b).applyMatrix3(ACES_OUT_INV);
    _v.set(unFilm(_v.x), unFilm(_v.y), unFilm(_v.z)).applyMatrix3(ACES_IN_INV).multiplyScalar(0.6);
    c.setXYZ(i, r + (Math.max(0, _v.x) - r) * amount, g + (Math.max(0, _v.y) - g) * amount, b + (Math.max(0, _v.z) - b) * amount);
  }
  return geo;
}

// Fake key light (when lit) and distance haze, both written into the vertex colors.
function bake(geo, haze, amount, lit) {
  const n = geo.attributes.normal, c = geo.attributes.color;
  _mix.set(haze);
  for (let i = 0; i < c.count; i++) {
    const d = Math.max(0, -0.4 * n.getX(i) + 0.75 * n.getY(i) + 0.52 * n.getZ(i));
    const k = lit ? 0.7 + 0.42 * d : 1;
    _col.setRGB(c.getX(i) * k, c.getY(i) * k, c.getZ(i) * (lit ? k + 0.05 : 1)).lerp(_mix, amount);
    c.setXYZ(i, _col.r, _col.g, _col.b);
  }
  return geo;
}

// A list of parts that becomes one unlit mesh. add() is shaded like a solid, flat() keeps the exact color.
function painter(haze = 0xffffff, amount = 0) {
  const parts = [];
  return {
    parts,
    add(geo, color, t) { parts.push(bake(part(geo, color, t), haze, amount, true)); },
    flat(geo, color, t) { parts.push(bake(part(geo, color, t), haze, amount, false)); },
    poly(pts, color, z = 0) {
      const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
      const g = new THREE.ShapeGeometry(shape);
      this.flat(g, color, { z });
      g.dispose();
    },
    // thin straight bar from a to b in the XY plane
    line(a, b, width, color, z = 0) {
      const dx = b[0] - a[0], dy = b[1] - a[1];
      this.flat(G.plane(1, 1), color, { x: a[0] + dx / 2, y: a[1] + dy / 2, z, rz: Math.atan2(dy, dx), sx: Math.hypot(dx, dy), sy: width });
    }
  };
}

// Vertical gradient sheet in XY. stops = [[y, color], ...] ascending.
function gradient(x0, x1, stops, z) {
  const pos = [], col = [], nrm = [];
  for (let i = 0; i < stops.length - 1; i++) {
    const [y0, c0] = stops[i], [y1, c1] = stops[i + 1];
    for (const [x, y, c] of [[x0, y0, c0], [x1, y0, c0], [x1, y1, c1], [x0, y0, c0], [x1, y1, c1], [x0, y1, c1]]) {
      pos.push(x, y, z); nrm.push(0, 0, 1); _col.set(c); col.push(_col.r, _col.g, _col.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

// ================================================================ textures (module cache, shared)
const texCache = new Map();
function tex(key, w, h, draw) {
  let t = texCache.get(key);
  if (!t) {
    t = canvasTex(w, h, draw, { repeat: [1, 1] });
    texCache.set(key, t);
  }
  return t;
}
const css = (c, a = 1) => {
  const h = _col.set(c).getHex();
  return `rgba(${(h >> 16) & 255},${(h >> 8) & 255},${h & 255},${a})`;
};
const radialTex = (key, stops) => tex(key, 128, 128, (c) => {
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, a] of stops) g.addColorStop(at, `rgba(255,255,255,${a})`);
  c.clearRect(0, 0, 128, 128); c.fillStyle = g; c.fillRect(0, 0, 128, 128);
});
const glowTex = () => radialTex('xglow', [[0, 0.95], [0.25, 0.5], [0.6, 0.14], [1, 0]]);
const puffTex = () => radialTex('xpuff', [[0, 0.8], [0.55, 0.45], [1, 0]]);

function drawSnowTop(c, w, h) {
  const r = makeRng(1201);
  c.fillStyle = css(0xf1f2ff); c.fillRect(0, 0, w, h);
  for (let i = 0; i < 70; i++) {
    c.fillStyle = css(i % 3 ? 0xc3cdf6 : 0xffffff, 0.45);
    c.beginPath(); c.ellipse(r.range(20, w - 20), r.range(10, h - 10), r.range(6, 20), r.range(3, 8), 0, 0, TAU); c.fill();
  }
}

// Basalt slabs: the same crack network is drawn as dark grooves (map) or as glow on black (emissive map).
function drawCracks(c, w, h, glow) {
  const r = makeRng(1301), n = 4, s = w / n;
  c.fillStyle = css(glow ? 0x000000 : 0x51404a); c.fillRect(0, 0, w, h);
  const at = (i, j) => { const k = ((i + n) % n) * 7 + ((j + n) % n); return [i * s + Math.sin(k * 12.9) * s * 0.28, j * s + Math.cos(k * 7.7) * s * 0.28]; };
  c.lineCap = 'round';
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= n; j++) {
      for (const [di, dj] of [[1, 0], [0, 1]]) {
        const hot = r() < 0.4;
        c.strokeStyle = css(glow ? (hot ? 0xffffff : 0x000000) : hot ? 0xff8a20 : 0x2a1c24);
        c.lineWidth = hot ? 4 : 5;
        c.beginPath(); c.moveTo(...at(i, j)); c.lineTo(...at(i + di, j + dj)); c.stroke();
      }
    }
  }
}

// ================================================================ environment context
function makeContext(bounds, seed, haze) {
  const b = bounds && typeof bounds === 'object' ? bounds : DEFAULT_BOUNDS;
  const ctx = {
    bounds: b, haze, group: new THREE.Group(), owned: [], deco: [], anims: [], layers: [], rng: makeRng(seed),
    x0: b.minX - 30, x1: b.maxX + 30, cx: (b.minX + b.maxX) / 2
  };
  ctx.own = (r) => { ctx.owned.push(r); return r; };
  ctx.unlit = ctx.own(new THREE.MeshBasicMaterial({ vertexColors: true }));
  ctx.add = (parent, mesh, { deco = false, order = 0 } = {}) => {
    mesh.renderOrder = order; mesh.castShadow = false;
    parent.add(mesh);
    if (deco) ctx.deco.push(mesh);
    return mesh;
  };
  ctx.fused = (parent, parts, opts = {}) => {
    const m = fuse(parts, ctx.unlit, { cast: false });
    ctx.own(m.geometry);
    grade(m.geometry);
    return ctx.add(parent, m, opts);
  };
  ctx.layer = (z, follow, x = ctx.cx) => {
    const g = new THREE.Group();
    g.position.set(0, 0, z); ctx.group.add(g); ctx.layers.push({ g, follow, x });
    return g;
  };
  return ctx;
}

function environment(ctx) {
  return {
    group: ctx.group,
    update(dt, t, camera) {
      const shift = camera && camera.position ? camera.position.x - ctx.cx : 0;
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

// Instanced things whose matrices are rewritten each frame by place(i, t, dummy).
function swarm(ctx, parent, geo, material, count, place, opts) {
  const im = new THREE.InstancedMesh(geo, material, count);
  const dummy = new THREE.Object3D();
  im.frustumCulled = false; im.receiveShadow = false;
  ctx.own(im);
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

const seeds = (count, make) => Array.from({ length: count }, (_, i) => make(i));
const wrap = (v, half) => ((((v + half) % (half * 2)) + half * 2) % (half * 2)) - half;

// Soft translucent billboards (mist, steam, glow bands) drifting sideways.
function mist(ctx, parent, { color, opacity, y, z, size, count, spread = 40, additive = false }) {
  const mat = ctx.own(new THREE.MeshBasicMaterial({
    map: additive ? glowTex() : puffTex(), color, transparent: true, opacity, depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending
  }));
  const geo = ctx.own(new THREE.PlaneGeometry(1, 1));
  const data = seeds(count, (i) => ({ x: -spread / 2 + (spread * (i + 0.5)) / count, y: y + ctx.rng.range(-0.5, 0.5), s: ctx.rng.range(0.8, 1.3) }));
  swarm(ctx, parent, geo, mat, count, (i, t, d) => {
    const m = data[i];
    d.position.set(m.x + Math.sin(t * 0.17 + i * 1.7) * 1.2, m.y, z);
    d.scale.set(size * 2.4 * m.s, size * 0.7 * m.s, 1);
  }, { order: 1 });
}

function sun(ctx, x, y, r, color, core, glow) {
  const mat = ctx.own(new THREE.MeshBasicMaterial({ map: glowTex(), color: glow, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending }));
  const halo = ctx.add(ctx.group, new THREE.Mesh(ctx.own(new THREE.PlaneGeometry(r * 8, r * 8)), mat), { order: -7 });
  halo.position.set(x, y, -55.5);
  const p = painter();
  p.flat(G.circle(r, 40), color, {});
  p.flat(G.circle(r * 0.78, 40), core, { z: 0.05 });
  ctx.fused(ctx.group, p.parts, { order: -6 }).position.set(x, y, -55);
  ctx.anims.push((t) => { halo.scale.setScalar(1 + Math.sin(t * 0.9) * 0.04); });
}

function sky(ctx, stops) {
  ctx.fused(ctx.group, [gradient(-260, 260, stops, -61)], { order: -10 });
}

function cloudGeo(ctx, top, under) {
  const p = [];
  const blobs = [[0, 0.2, 1.2], [-1.4, -0.1, 0.85], [1.4, -0.12, 0.9], [-2.4, -0.35, 0.55], [2.5, -0.35, 0.55], [0.65, 0.55, 0.8], [-0.6, 0.45, 0.72]];
  for (const [x, y, s] of blobs) p.push(part(G.sphere(1, 10, 7), top, { x, y, s, sz: 0.4 }));
  const g = fuse(p).geometry;
  const pos = g.attributes.position, col = g.attributes.color;
  _mix.set(under);
  for (let i = 0; i < pos.count; i++) {
    const k = clamp((pos.getY(i) + 0.45) / 1.1);
    _col.setRGB(col.getX(i), col.getY(i), col.getZ(i)).lerp(_mix, 1 - k);
    col.setXYZ(i, _col.r, _col.g, _col.b);
  }
  return grade(ctx.own(g));
}

function clouds(ctx, top, under, list, flatten = 0.6) {
  const geo = cloudGeo(ctx, top, under);
  swarm(ctx, ctx.group, geo, ctx.unlit, list.length, (i, t, d) => {
    const c = list[i];
    d.position.set(wrap(c[0] + (0.12 + (i % 3) * 0.08) * t, 38), c[1], -50 + (i % 4));
    d.scale.set(c[2], c[2] * flatten, c[2] * 0.5);
  }, { order: -5 });
}

// Falling streaks over waterfalls or lava falls (one draw call per layer).
function streaks(ctx, parent, falls, color) {
  const mat = ctx.own(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false }));
  swarm(ctx, parent, G.sphere(1, 6, 4), mat, falls.length * 7, (i, t, d) => {
    const f = falls[(i / 7) | 0], k = (t * f.speed + (i % 7) * 0.37) % 1;
    d.position.set(f.x + (((i * 3) % 7) / 7 - 0.43) * f.width, f.top - k * k * (f.top - f.bottom), f.z);
    d.scale.set(0.05 * f.width, 0.3 + k * 0.5, 0.04);
  }, { order: 2 });
}

// ================================================================ shared ground pieces
function groundTop(ctx, params, tile) {
  const width = ctx.x1 - ctx.x0;
  const geo = ctx.own(new THREE.PlaneGeometry(width, 17).rotateX(-Math.PI / 2));
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (width / tile), uv.getY(i) * (17 / tile));
  const mat = ctx.own(new THREE.MeshStandardMaterial({ roughness: 0.92, ...params }));
  const m = ctx.add(ctx.group, new THREE.Mesh(geo, mat));
  m.position.set((ctx.x0 + ctx.x1) / 2, 0, -5.5);
  m.receiveShadow = true;
  return mat;
}

const facetGeo = (() => { let g = null; return () => g || (g = new THREE.IcosahedronGeometry(1, 0)); })();

function rock(p, color, x, y, z, sx, sy, sz, r) {
  p.add(facetGeo(), color, { x, y, z, sx, sy, sz, rx: r.range(-0.4, 0.4), ry: r.range(0, 3), rz: r.range(-0.3, 0.3) });
}

// Faceted rock courses forming the thick front face between the ground top and the liquid.
function cliffFace(ctx, p, colors, seed) {
  const r = makeRng(seed), lo = ctx.cx - 24, hi = ctx.cx + 24;
  const rows = [[-2.95, 0.05, 0.8], [-1.85, 0.18, 0.85], [-0.8, 0, 0.7]];
  rows.forEach(([y, jut, size], row) => {
    for (let x = lo + row * 0.6; x < hi; x += r.range(1.25, 1.85)) {
      rock(p, colors[r.int(0, colors.length - 1)], x, y + r.range(-0.2, 0.2), 2.3 + jut, r.range(0.9, 1.3), size * r.range(0.85, 1.15), 0.7, r);
    }
  });
}

// ================================================================ snow: scenery
const SNOW = 0xf7f3ff, SNOW_SHADE = 0xb9bdf0, PINE = 0x1f5c6e, PINE_DARK = 0x17455c, FLAG = 0xe23a4e;
const FAR_PINES = [0x4a6f9c, 0x5a83ad];

// A jagged peak: lit pink snow on the sun side, lavender shadow on the other, rock showing under the cap.
function peak(p, x, base, z, half, height, tones, r) {
  const [rockL, rockR, snowL, snowR] = tones;
  const at = (dx, h) => [x + dx * half, base + h * height];
  const top = at(r.range(-0.05, 0.05), 1);
  p.poly([at(-1, 0), at(-0.62, 0.3 + r.range(0, 0.1)), at(-0.42, 0.55), at(-0.2, 0.74), top, at(0.08, 0.5), at(0.02, 0)], rockL, z);
  p.poly([at(0.02, 0), at(0.08, 0.5), top, at(0.22, 0.78), at(0.4, 0.62), at(0.66, 0.32), at(1, 0)], rockR, z);
  p.poly([top, at(-0.2, 0.74), at(-0.42, 0.55), at(-0.5, 0.36), at(-0.25, 0.56), at(-0.16, 0.38), at(-0.02, 0.62), at(0.06, 0.46)], snowL, z + 0.05);
  p.poly([top, at(0.06, 0.46), at(0.18, 0.66), at(0.3, 0.42), at(0.4, 0.62), at(0.22, 0.78)], snowR, z + 0.05);
  p.poly([at(-0.05, 0.82), at(-0.17, 0.62), at(-0.09, 0.66), at(-0.13, 0.5), at(0, 0.7)], rockL, z + 0.08);
  for (const side of [-1, 1]) {
    const k = side * r.range(0.45, 0.6);
    p.poly([at(k, 0.36), at(k + 0.16 * side, 0.08), at(k + 0.05 * side, 0.14), at(k - 0.08 * side, 0), at(k - 0.02 * side, 0.2)], side < 0 ? snowL : snowR, z + 0.08);
  }
}

// Snow-covered pine: three skirts, each with a white cap.
function pine(p, x, y, z, s, segs = 8, tones = [PINE_DARK, PINE]) {
  p.add(G.cyl(0.1, 0.14, 0.5, 5), 0x5a3b3a, { x, y: y + 0.2 * s, z, s });
  for (let i = 0; i < 3; i++) {
    const w = 1 - i * 0.24, base = y + (0.35 + i * 0.62) * s;
    p.add(G.cone(0.82, 1.15, segs), tones[i % 2], { x, y: base + 0.55 * s, z, s: s * w, sy: s });
    p.add(G.cone(0.6, 0.62, segs), SNOW, { x, y: base + 0.9 * s * (0.78 + 0.22 * w), z: z + 0.04, s: s * w, sy: s * w });
  }
}

function forest(p, x0, x1, y, z, size, step, r, wobble = 0.4) {
  for (let x = x0; x < x1; x += step * r.range(0.7, 1.3)) pine(p, x, y + r.range(-wobble, wobble), z + r.range(-0.3, 0.3), size * r.range(0.7, 1.25), 6, FAR_PINES);
}

function snowMound(p, x, y, z, sx, sy, color = SNOW) {
  p.add(G.sphere(1, 14, 8), color, { x, y, z, sx, sy, sz: Math.min(sx, 1.5) });
}

function icicles(p, x0, x1, y, z, r, len = 0.7) {
  for (let x = x0; x < x1; x += r.range(0.22, 0.5)) {
    const l = len * r.range(0.3, 1.1);
    p.add(G.cone(0.09, 1, 5), r() < 0.5 ? 0xcdeeff : 0x9ed6f7, { x, y: y - l / 2, z, rz: Math.PI, sy: l });
  }
}

function flag(p, x, y, z, s) {
  p.add(G.cyl(0.07, 0.07, 1, 6), 0x6b4a52, { x, y: y + 1.1 * s, z, sx: s, sy: 2.2 * s, sz: s });
  const top = y + 2.2 * s;
  p.poly([[x, top], [x + 1.4 * s, top - 0.15 * s], [x + 1.25 * s, top - 0.95 * s], [x, top - 0.85 * s]], FLAG, z + 0.02);
  const fx = x + 0.68 * s, fy = top - 0.5 * s;
  for (let i = 0; i < 3; i++) p.flat(G.plane(1, 1), 0xffffff, { x: fx, y: fy, z: z + 0.05, rz: (i * Math.PI) / 3, sx: 0.55 * s, sy: 0.07 * s });
}

// Frozen waterfall: ribbed pale blue columns with icicle skirts.
function iceFall(p, x, top, bottom, z, width, r) {
  const tones = [0x8fcdf5, 0xbfe6ff, 0x6fb4ea, 0xd8f2ff];
  const n = 7;
  for (let i = 0; i < n; i++) {
    const w = width / n, cx = x - width / 2 + w * (i + 0.5), end = bottom + r.range(0, 0.9);
    p.add(G.capsule(0.5, 1, 3, 7), tones[i % 4], { x: cx, y: (top + end) / 2, z: z + r.range(0, 0.25), sx: w * 1.25, sy: (top - end) / 2, sz: 0.5 });
  }
  icicles(p, x - width / 2, x + width / 2, bottom + 0.8, z + 0.4, r, 1.1);
  for (let i = 0; i < 5; i++) snowMound(p, x + (i / 4 - 0.5) * width * 1.2, bottom, z + 0.5, width * 0.24, 0.35);
}

function snowCliff(p, x, top, z, width, r) {
  for (let y = -0.5; y < top - 0.6; y += 1.25) {
    for (let dx = -width / 2 + 0.6; dx < width / 2; dx += 1.35) rock(p, r() < 0.5 ? 0x7c7ba6 : 0x686892, x + dx + r.range(-0.3, 0.3), y + 0.4, z - 0.6, 1.05, 0.95, 0.8, r);
  }
  for (let y = 1.6; y < top - 1.5; y += 2.2) snowMound(p, x + r.range(-0.3, 0.3) * width, y + r.range(-0.3, 0.3), z + 0.2, r.range(0.9, 1.7), 0.38);
  for (let dx = -width / 2; dx <= width / 2; dx += 1.1) snowMound(p, x + dx, top - 0.1, z - 0.2, 0.95, r.range(0.35, 0.55));
  icicles(p, x - width / 2, x + width / 2, top - 0.35, z + 0.45, r, 0.8);
}

function chalet(p, x, y, z, s) {
  const at = (dx, dy, dz = 0, more = {}) => ({ x: x + dx * s, y: y + dy * s, z: z + dz * s, s, ...more });
  p.add(G.box(5, 0.5, 2.4), 0x9a96b4, at(0, 0.25));
  p.add(G.box(4.2, 2.2, 1.8), 0x8a4f35, at(0, 1.55));
  for (let i = 0; i < 5; i++) p.add(G.box(4.3, 0.1, 0.1), 0x6b3826, at(0, 0.7 + i * 0.42, 0.92));
  for (const dx of [-1.35, 0, 1.35]) {
    p.flat(G.plane(0.82, 0.92), 0x5c2f22, at(dx, 1.55, 0.98));
    p.flat(G.plane(0.64, 0.74), 0xffd45e, at(dx, 1.55, 1.0));
    p.flat(G.plane(0.07, 0.74), 0x8a4f35, at(dx, 1.55, 1.02));
    p.flat(G.plane(0.64, 0.07), 0x8a4f35, at(dx, 1.55, 1.02));
  }
  roof(p, x, y + 2.6 * s, z + s, s);
  p.add(G.box(5.3, 0.16, 0.2), 0x6b3826, at(0, 1.02, 1.35));
  for (let i = 0; i <= 10; i++) p.add(G.box(0.12, 0.55, 0.12), 0xa8663f, at(-2.55 + i * 0.51, 0.76, 1.35));
  for (let i = 0; i < 9; i++) p.flat(G.circle(0.09, 6), 0xffe58a, at(-2.2 + i * 0.55, 2.45 - Math.sin((i / 8) * Math.PI) * 0.18, 1.3));
}

function roof(p, x, y, z, s) {
  const at = (pts) => pts.map(([dx, dy]) => [x + dx * s, y + dy * s]);
  p.poly(at([[-2.9, 0], [0, 1.85], [2.9, 0]]), 0x6b3826, z);
  p.poly(at([[-1.7, 0], [0, 1.05], [1.7, 0]]), 0x8a4f35, z + 0.03);
  p.flat(G.circle(0.28, 8), 0xffd45e, { x, y: y + 0.45 * s, z: z + 0.06, s });
  p.poly(at([[-3.1, 0.02], [0, 2.1], [3.1, 0.02], [2.75, -0.1], [2.1, 0.25], [1.5, 0.5], [0, 1.7], [-1.4, 0.55], [-2.2, 0.22], [-2.7, -0.1]]), SNOW, z + 0.08);
  p.add(G.box(0.55, 1, 0.5), 0x7c7ba6, { x: x + 1.6 * s, y: y + 1.35 * s, z: z - 0.4 * s, s });
  p.add(G.sphere(0.45, 8, 6), SNOW, { x: x + 1.6 * s, y: y + 1.9 * s, z: z - 0.4 * s, s, sy: 0.45 * s });
}

// A little red gondola hanging from its cable at (0, 0).
function gondola(p, x, y, z, s) {
  const at = (dx, dy, dz = 0, more = {}) => ({ x: x + dx * s, y: y + dy * s, z: z + dz * s, s, ...more });
  p.add(G.box(0.14, 1, 0.14), 0x4a4562, at(0, -0.5));
  p.add(G.sphere(0.22, 8, 6), 0x4a4562, at(0, 0));
  p.add(G.rbox(1.9, 1.45, 1.1, 0.35, 2), FLAG, at(0, -1.65));
  p.add(G.rbox(2.05, 0.3, 1.2, 0.14, 2), SNOW, at(0, -0.93));
  for (const dx of [-0.55, 0, 0.55]) p.flat(G.plane(0.42, 0.55), 0xffe08a, at(dx, -1.45, 0.57));
  p.flat(G.plane(1.7, 0.09), SNOW, at(0, -1.93, 0.58));
}

// The near cable crossing the sky, with two gondolas riding it.
function cableCars(ctx) {
  const layer = ctx.layer(-13, 0.06);
  const a = [ctx.cx - 26, 20.5], b = [ctx.cx + 26, 11.5];
  const cable = painter();
  cable.line(a, b, 0.09, 0x4a3f63);
  cable.line([a[0], a[1] + 0.45], [b[0], b[1] + 0.45], 0.05, 0x6a5f86);
  ctx.fused(layer, cable.parts);
  const p = painter(ctx.haze, 0.1);
  gondola(p, 0, 0, 0, 1.3);
  const car = ctx.fused(layer, p.parts);
  const second = ctx.add(layer, new THREE.Mesh(car.geometry, ctx.unlit));
  const ride = (m, k) => {
    m.position.set(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, 0.1);
  };
  const step = (t) => {
    ride(car, (0.36 + t * 0.006) % 1); ride(second, (0.66 + t * 0.006) % 1);
    car.rotation.z = Math.sin(t * 1.1) * 0.035; second.rotation.z = Math.sin(t * 1.1 + 2) * 0.035;
  };
  step(0);
  ctx.anims.push(step);
}

function snowRanges(ctx) {
  const r = makeRng(1401), cx = ctx.cx;
  const far = ctx.layer(-45, 0.24);
  const a = painter(0xd9a8e0, 0.2);
  const tones = [0x8f7fcc, 0x6f66b4, 0xffd4de, 0xb89ae0];
  for (const [dx, half, h] of [[-27, 11, 11], [-14, 10, 15.5], [-4.5, 8, 10], [9, 11, 17], [21, 9, 12], [31, 10, 14]]) peak(a, cx + dx, -2, -dx * 0.01, half, h, tones, r);
  ctx.fused(far, a.parts);
  mist(ctx, far, { color: 0xffd6ee, opacity: 0.55, y: 2.6, z: 1, size: 5, count: 9, spread: 66 });
  const mid = ctx.layer(-30, 0.16);
  const b = painter(0xc3b4ee, 0.2);
  for (const [dx, half, h] of [[-18, 9, 9], [-7, 7, 6], [13, 10, 9.5], [24, 8, 7]]) peak(b, cx + dx, -2, -2, half, h, [0x7d7cc0, 0x6664a8, 0xf0e0f8, 0xb4b0e4], r);
  skiSlope(b, cx, r);
  ctx.fused(mid, b.parts);
  mist(ctx, mid, { color: 0xe8dcff, opacity: 0.5, y: 0.9, z: 1.5, size: 3.6, count: 8, spread: 48 });
}

// Snow hill with a piste, red gates, a distant lift line and its tiny gondolas.
function skiSlope(p, cx, r) {
  const at = (pts) => pts.map(([x, y]) => [cx + x, y]);
  p.poly(at([[-24, -3], [-24, 2.4], [-15, 4], [-8, 6.2], [-3, 4.4], [3, 2.6], [9, 3.3], [16, 1.8], [24, 3], [24, -3]]), 0xc9c6f2, 0);
  p.poly(at([[-9, 5.9], [-7.6, 6], [-4.2, 4], [0.5, 2.4], [2, 0.6], [6, -1], [0, -1], [-1.5, 1], [-4.5, 2.6]]), 0xeee7ff, 0.05);
  for (let i = 0; i < 6; i++) {
    const x = cx - 7.4 + i * 1.55, y = 5.3 - i * 0.78 + (i % 2) * 0.3;
    p.flat(G.plane(0.09, 0.7), FLAG, { x, y, z: 0.1 });
    p.flat(G.plane(0.45, 0.3), FLAG, { x: x + 0.2, y: y + 0.22, z: 0.1 });
  }
  for (let x = -22; x < 23; x += r.range(0.8, 1.5)) {
    if (x > -9 && x < 5) continue;
    pine(p, cx + x, r.range(0.2, 2.2), 0.6, r.range(0.55, 1), 5, FAR_PINES);
  }
  const a = [cx - 9.5, 8.4], b = [cx + 8, 3.4];
  p.line(a, b, 0.07, 0x55507a, 0.9);
  for (let i = 0; i <= 3; i++) {
    const x = a[0] + ((b[0] - a[0]) * i) / 3, y = a[1] + ((b[1] - a[1]) * i) / 3;
    p.flat(G.plane(0.22, y + 1), 0x55507a, { x, y: (y - 1) / 2, z: 0.85 });
  }
  for (const k of [0.2, 0.5, 0.8]) gondola(p, a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, 1, 0.55);
}

function snowResort(ctx) {
  const cx = ctx.cx, r = makeRng(1411), falls = [];
  const layer = ctx.layer(-18, 0.1);
  const p = painter(0xc9b8f0, 0.16);
  snowCliff(p, cx - 7.6, 7.6, -0.4, 8, r);
  iceFall(p, cx - 4.8, 7.2, -0.2, 0.5, 2.6, r);
  chalet(p, cx - 7, 7.8, -0.6, 1.2);
  flag(p, cx - 3, 7.7, 0, 1.4);
  flag(p, cx - 11.2, 7.8, 0.2, 1.2);
  snowCliff(p, cx + 10.4, 4.2, -0.4, 6, r);
  iceFall(p, cx + 8.6, 3.9, -0.2, 0.5, 2, r);
  flag(p, cx + 10, 4.4, 0, 1.2);
  for (const [dx, y, s] of [[-12, 7.8, 1.5], [-2.6, 0, 1.1], [-1.4, 0, 0.75], [11.8, 4.3, 1.7], [-13, 0, 2], [13.5, 0, 2.2], [5.5, 0, 0.9]]) pine(p, cx + dx, y, 0.6, s);
  forest(p, cx - 3, cx + 8, -0.2, -2.5, 0.8, 1.1, r, 0.25);
  ctx.fused(layer, p.parts);
  falls.push({ x: cx - 4.8, top: 7.1, bottom: 0.2, z: 1.5, width: 2.2, speed: 0.12 });
  streaks(ctx, layer, falls, 0xffffff);
}

// Pines and drifts just behind the play plane; tall only at the far sides.
function snowNear(ctx) {
  const cx = ctx.cx, r = makeRng(1421);
  const layer = ctx.layer(-9, 0.04);
  const p = painter(0xc9b8f0, 0.05);
  for (let x = cx - 24; x < cx + 24; x += r.range(1.6, 2.6)) snowMound(p, x, -0.15, r.range(-1.5, 1), r.range(1, 1.9), r.range(0.3, 0.75), r() < 0.5 ? 0xdfdcfb : 0xc9cbf6);
  for (const [dx, s, z] of [[-10.4, 2, 0], [-8.8, 1.2, 1], [-12.6, 1.8, 0.5], [10.2, 1.6, 0], [12.2, 2.3, -0.5], [8.8, 0.8, 1]]) pine(p, cx + dx, 0, z, s, 10);
  flag(p, cx - 7.4, 0, 0.8, 0.8);
  forest(p, cx - 24, cx - 14, 0, 0, 1.6, 1.8, r);
  forest(p, cx + 14, cx + 24, 0, 0, 1.6, 1.8, r);
  ctx.fused(layer, p.parts);
}

function snowfall(ctx) {
  const mat = ctx.own(new THREE.MeshBasicMaterial({ map: puffTex(), transparent: true, opacity: 0.95, depthWrite: false }));
  const geo = ctx.own(new THREE.PlaneGeometry(1, 1));
  const data = seeds(70, () => ({ x: ctx.rng.range(-18, 18), y: ctx.rng.range(0, 30), z: ctx.rng.range(-20, -4), s: ctx.rng.range(0.12, 0.3), v: ctx.rng.range(0.5, 1.2) }));
  swarm(ctx, ctx.group, geo, mat, data.length, (i, t, d) => {
    const f = data[i];
    d.position.set(f.x + Math.sin(t * 0.7 + i) * 0.5, 30 - ((f.y + f.v * t) % 30), f.z);
    d.scale.setScalar(f.s);
  }, { deco: true, order: 2 });
}

// ---------------------------------------------------------------- snow: ground and frozen lake
function snowLip(ctx) {
  const r = makeRng(1431), p = [];
  for (let x = ctx.x0; x < ctx.x1; x += 0.66) {
    p.push(part(G.sphere(1, 7, 5), 0xf4f4ff, { x: x + r.range(-0.1, 0.1), y: -0.2, z: 2.9, sx: r.range(0.55, 0.8), sy: r.range(0.22, 0.42), sz: 0.3 }));
  }
  const mat = ctx.own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, emissive: 0x70709c }));
  const m = fuse(p, mat, { cast: false, receive: true });
  ctx.own(m.geometry);
  ctx.group.add(m);
}

function snowFront(ctx) {
  const p = painter(), r = makeRng(1441);
  p.flat(G.plane(ctx.x1 - ctx.x0, 5), 0x4d4d74, { x: ctx.cx, y: -2.6, z: 2.1 });
  cliffFace(ctx, p, [0x8b89ac, 0x74729a, 0x9c99bb, 0x67668e], 1442);
  for (let x = ctx.cx - 22; x < ctx.cx + 22; x += r.range(2.4, 5)) {
    snowMound(p, x, -1.45 - r.range(0, 0.2), 3.1, r.range(0.5, 1), 0.17);
    icicles(p, x - 0.6, x + 0.6, -1.55, 3.25, r, 0.75);
  }
  icicles(p, ctx.cx - 20, ctx.cx + 20, -0.42, 3.15, r, 0.55);
  ctx.fused(ctx.group, p.parts);
}

// Jagged crack network across the ice; rows get wider apart toward the viewer.
function iceCracks(ctx, p, r) {
  let y = LIQUID_Y - 0.9;
  for (let row = 0; y > -23; row++) {
    const gap = 1 + row * 0.45;
    let prev = [ctx.cx - 24, y];
    for (let x = ctx.cx - 24; x < ctx.cx + 24; x += r.range(2, 4)) {
      const next = [x + 2, y + r.range(-0.3, 0.3) * gap];
      p.line(prev, next, 0.045, 0xf2fbff, LIQUID_Z + 0.04);
      if (r() < 0.5) p.line(next, [next[0] + r.range(-1.5, 1.5), next[1] - gap * r.range(0.5, 1)], 0.035, 0xe4f6ff, LIQUID_Z + 0.04);
      prev = next;
    }
    y -= gap;
  }
}

function frozenLake(ctx) {
  const stops = [[-40, 0x24509c], [-16, 0x3f7ecc], [-9, 0x6fb0ee], [-5, 0xa9cdfa], [LIQUID_Y, 0xe8d6fa]];
  const p = painter(), r = makeRng(1451);
  ctx.fused(ctx.group, [gradient(ctx.x0, ctx.x1, stops, LIQUID_Z)]);
  lakeMirror(ctx);
  iceCracks(ctx, p, r);
  p.flat(G.plane(ctx.x1 - ctx.x0, 0.16), 0xffffff, { x: ctx.cx, y: LIQUID_Y, z: LIQUID_Z + 0.06 });
  for (const [dx, y, s] of [[-6, -8.6, 1.1], [5.4, -12.5, 1.4], [11, -6.4, 0.9]]) {
    const x = ctx.cx + dx;
    p.flat(G.circle(1, 24), 0x5f8fd0, { x, y: y - 0.4 * s, z: LIQUID_Z + 0.1, sx: 2.1 * s, sy: 0.5 * s });
    for (const [ox, k] of [[-0.9, 0.7], [0, 1.1], [1, 0.6]]) rock(p, 0x74729a, x + ox * s, y + 0.1, LIQUID_Z + 0.5, k * s, k * s * 0.7, 0.4, r);
    for (const [ox, k] of [[-0.8, 0.9], [0.4, 1.2], [1.2, 0.6]]) snowMound(p, x + ox * s, y + 0.55 * s, LIQUID_Z + 0.9, k * s, 0.3 * s);
    pine(p, x + 0.3 * s, y + 0.55 * s, LIQUID_Z + 1.2, s * 0.8);
  }
  ctx.fused(ctx.group, p.parts, { deco: true });
  reflection(ctx, 0xffc9a0, 0xfff2c4, ctx.cx + 2.5);
}

// Soft upside-down mountains and pink glints mirrored in the ice.
function lakeMirror(ctx) {
  const p = painter(), r = makeRng(1455), y = LIQUID_Y - 0.12;
  for (let x = ctx.cx - 24; x < ctx.cx + 24; x += r.range(2.2, 4)) {
    const half = r.range(1.2, 2.6), h = r.range(1.2, 4);
    p.poly([[x - half, y], [x, y - h], [x + half * 0.2, y - h * 0.65], [x + half, y]], r() < 0.5 ? 0xc2c6f6 : 0xcfd0fa, 0);
  }
  for (let i = 0; i < 40; i++) p.flat(G.circle(1, 8), i % 2 ? 0xf6d4f4 : 0xd4ecff, { x: ctx.cx + r.range(-22, 22), y: y - r.range(0.3, 9), z: 0.01, sx: r.range(0.5, 1.8), sy: 0.07 });
  ctx.fused(ctx.group, p.parts).position.z = LIQUID_Z + 0.02;
}

// Broken bright bars under the sun, shimmering sideways.
function reflection(ctx, color, core, x) {
  const p = painter(), r = makeRng(1461);
  for (let i = 0; i < 30; i++) {
    const k = i / 30, w = (2.6 - k * 1.2) * r.range(0.4, 1);
    p.flat(G.circle(1, 10), i % 3 ? color : core, { x: r.range(-0.7, 0.7) * (1 + k), y: LIQUID_Y - 0.4 - k * 13 + r.range(-0.15, 0.15), z: 0, sx: w * 0.8, sy: 0.07 + k * 0.05 });
  }
  const m = ctx.fused(ctx.group, p.parts, { order: 1 });
  m.position.set(x, 0, LIQUID_Z + 0.08);
  ctx.anims.push((t) => { m.position.x = x + Math.sin(t * 0.8) * 0.18; });
}

export function createSnowEnvironment(bounds) {
  const ctx = makeContext(bounds, 1100, 0xc9b8f0);
  sky(ctx, [[-60, 0xf6b9d0], [2, 0xffc4ba], [7, 0xffb3c8], [13, 0xe9a6e0], [20, 0xbda4f0], [30, 0x93a0f0], [50, 0x6f86e0], [150, 0x4f66c0]]);
  sun(ctx, ctx.cx + 4.5, 10, 2.2, 0xffe9a0, 0xfffbe0, 0xffc27a);
  clouds(ctx, 0xffd9e2, 0xc79be6, [[-12, 17, 1.6], [6, 21, 2.1], [15, 13, 1.3], [-4, 28, 1.7], [11, 33, 2.4], [-18, 24, 2], [2, 39, 1.5], [-9, 12, 1], [24, 27, 1.8]]);
  snowRanges(ctx);
  cableCars(ctx);
  snowResort(ctx);
  snowNear(ctx);
  groundTop(ctx, { map: tex('xsnow', 256, 256, drawSnowTop), color: 0xdde4ff, emissive: 0x40407a }, 7);
  snowLip(ctx);
  snowFront(ctx);
  frozenLake(ctx);
  snowfall(ctx);
  return environment(ctx);
}

// ================================================================ volcano: scenery
const BASALT = [0x4a3448, 0x3b2a3c, 0x574052, 0x332334];
const GOLD = 0xffc43d, BANNER = 0xc0182e, LAVA = 0xff7a14, LAVA_HOT = 0xffd03a;

// A ribbon of lava following a polyline, with a hot core.
function lavaStream(p, pts, width, z) {
  for (let i = 0; i < pts.length - 1; i++) {
    const w = width * (0.55 + (0.45 * i) / pts.length);
    p.line(pts[i], pts[i + 1], w, LAVA, z);
    p.line(pts[i], pts[i + 1], w * 0.4, LAVA_HOT, z + 0.03);
    p.flat(G.circle(w / 2, 8), LAVA, { x: pts[i + 1][0], y: pts[i + 1][1], z: z - 0.01 });
  }
}

function volcanoCone(p, x, base) {
  const at = (pts) => pts.map(([dx, y]) => [x + dx, base + y]);
  p.poly(at([[-14, 0], [-8, 5], [-4.5, 10], [-2.4, 13.4], [-1.2, 12.9], [0, 13.5], [1.3, 12.8], [2.5, 13.3], [4.2, 10.4], [8, 5.5], [15, 0]]), 0x8a3a5c, 0);
  p.poly(at([[0, 13.5], [1.3, 12.8], [2.5, 13.3], [4.2, 10.4], [8, 5.5], [15, 0], [4, 0], [2.6, 6]]), 0x6b2a50, 0.02);
  const line = (pts) => pts.map(([dx, y]) => [x + dx, base + y]);
  lavaStream(p, line([[-0.8, 13], [-1.6, 10.4], [-1.1, 8.4], [-3.2, 5.6], [-3, 3.4], [-5.5, 0]]), 0.85, 0.1);
  lavaStream(p, line([[0.6, 13], [1.2, 10.8], [3, 8.2], [2.6, 5.4], [4.6, 2.6], [5, 0]]), 0.7, 0.1);
  lavaStream(p, line([[1.8, 12.9], [3.4, 10.6], [5.6, 7.4], [6.2, 5.4]]), 0.45, 0.12);
  for (let i = -3; i <= 3; i++) p.flat(G.circle(0.6, 10), i % 2 ? LAVA : LAVA_HOT, { x: x + i * 0.65, y: base + 13 + (i % 2) * 0.2, z: 0.15 });
}

// Dark billows rising from the crater, lit orange underneath.
function plume(ctx, parent, x, y) {
  const p = [];
  for (const [dx, dy, s] of [[0, 0, 1], [-0.7, -0.2, 0.65], [0.75, -0.15, 0.7], [0.15, 0.65, 0.65]]) p.push(part(G.sphere(1, 10, 7), 0x54314c, { x: dx, y: dy, s }));
  const geo = ctx.own(fuse(p).geometry);
  const pos = geo.attributes.position, col = geo.attributes.color;
  _mix.set(0xc4486a);
  for (let i = 0; i < pos.count; i++) {
    _col.setRGB(col.getX(i), col.getY(i), col.getZ(i)).lerp(_mix, clamp(0.35 - pos.getY(i)) * 0.9);
    col.setXYZ(i, _col.r, _col.g, _col.b);
  }
  grade(geo);
  swarm(ctx, parent, geo, ctx.unlit, 16, (i, t, d) => {
    const k = (t * 0.035 + i / 16) % 1;
    d.position.set(x + k * k * 9 + Math.sin(i * 2.4) * (0.3 + k * 1.6), y + k * 22, -0.5 + (i % 3) * 0.3);
    d.scale.setScalar((0.9 + 2.8 * k) * Math.min(1, (1 - k) * 4, k * 10 + 0.5));
  });
}

// Stepped dark cliff built from blocky columns, with lit ledges.
function darkCliff(p, x, z, width, height, r) {
  const n = Math.round(width / 1.3);
  for (let i = 0; i < n; i++) {
    const cx = x - width / 2 + (i + 0.5) * (width / n);
    const h = height * (1 - 0.55 * Math.abs(i / (n - 1) - 0.5) * 2 * r.range(0.6, 1.2));
    p.add(G.cyl(0.8, 1, 1, 6), BASALT[r.int(0, 3)], { x: cx, y: h / 2 - 1, z: z + r.range(-0.5, 0.5), sx: 1.05, sy: h + 2, sz: 0.9, ry: r.range(0, 1) });
    p.add(G.cyl(0.85, 0.82, 0.22, 6), 0x8a5468, { x: cx, y: h, z: z + 0.1, ry: r.range(0, 1) });
    for (let y = r.range(0.5, 2); y < h - 0.8; y += r.range(1.6, 3)) {
      rock(p, BASALT[r.int(0, 3)], cx + r.range(-0.4, 0.4), y, z + 0.8, 1, 0.6, 0.6, r);
      p.add(G.box(1.5, 0.16, 0.5), 0x8a5468, { x: cx, y: y + 0.55, z: z + 0.9, rz: r.range(-0.1, 0.1) });
    }
  }
}

function lavaFall(p, falls, x, top, bottom, z, width) {
  p.flat(G.plane(width * 1.3, top - bottom), 0xd93c0c, { x, y: (top + bottom) / 2, z });
  p.flat(G.plane(width, top - bottom), LAVA, { x, y: (top + bottom) / 2, z: z + 0.02 });
  for (const [dx, w] of [[-0.25, 0.22], [0.15, 0.14]]) p.flat(G.plane(width * w, top - bottom), LAVA_HOT, { x: x + dx * width, y: (top + bottom) / 2, z: z + 0.04 });
  p.add(G.capsule(0.25, width, 3, 8), LAVA_HOT, { x, y: top, z, rz: Math.PI / 2 });
  for (let i = 0; i < 5; i++) p.flat(G.circle(width * (i % 2 ? 0.15 : 0.22), 12), i % 2 ? 0xffe27a : LAVA_HOT, { x: x + (i / 4 - 0.5) * width * 1.3, y: bottom + 0.1, z: z + 0.2, sy: 0.6 });
  falls.push({ x, top, bottom, z: z + 0.3, width, speed: 0.22 });
}

function volcanoFar(ctx) {
  const cx = ctx.cx, r = makeRng(3401);
  const far = ctx.layer(-44, 0.23);
  const a = painter(0xf2704a, 0.22);
  volcanoCone(a, cx - 5, -1);
  for (let x = cx - 40; x < cx + 40; x += r.range(2, 3.4)) {
    const h = r.range(2.4, 6);
    a.poly([[x - 2, -3], [x - 0.3, h], [x + 0.2, h - 0.8], [x + 0.6, h - 0.3], [x + 2.2, -3]], 0x9a3f60, 0.4);
  }
  ctx.fused(far, a.parts);
  plume(ctx, far, cx - 5, 12.6);
  mist(ctx, far, { color: 0xff8a3a, opacity: 0.5, y: 12.8, z: 1.5, size: 3, count: 1, spread: -10, additive: true });
  mist(ctx, far, { color: 0xffa860, opacity: 0.45, y: 1.6, z: 2, size: 4.5, count: 9, spread: 64 });
}

function volcanoCliffs(ctx) {
  const cx = ctx.cx, r = makeRng(3411), falls = [];
  const layer = ctx.layer(-30, 0.16);
  const p = painter(0xe8604c, 0.24);
  darkCliff(p, cx - 11.5, 0, 9, 17, r);
  darkCliff(p, cx + 14, 0, 9, 13, r);
  lavaFall(p, falls, cx - 9.8, 13, 8, 1.6, 2);
  lavaFall(p, falls, cx - 8.4, 8, 3.6, 1.8, 2.2);
  lavaFall(p, falls, cx - 7, 3.6, -0.5, 2, 2.6);
  lavaFall(p, falls, cx + 11.5, 8.5, -0.5, 1.8, 2);
  for (const dx of [-4.5, 0.5]) p.add(G.cyl(0.9, 1.1, 4.5, 6), BASALT[0], { x: cx + dx, y: 1, z: 0 });
  p.add(G.torus(2.5, 0.65, 5, 14, Math.PI), BASALT[2], { x: cx - 2, y: 1.4, z: 0 });
  lavaFall(p, falls, cx - 2, 3.4, -0.5, -0.5, 1.2);
  ctx.fused(layer, p.parts);
  streaks(ctx, layer, falls, 0xfff0a0);
}

// ---------------------------------------------------------------- volcano: castle
function toiletCrest(p, x, y, z, s) {
  const at = (pts) => pts.map(([dx, dy]) => [x + dx * s, y + dy * s]);
  p.poly(at([[-0.42, 0.55], [0.02, 0.55], [0.02, 0.05], [-0.42, 0.05]]), GOLD, z);
  p.poly(at([[-0.5, 0.05], [0.52, 0.05], [0.42, -0.2], [0.18, -0.32], [0.24, -0.6], [-0.3, -0.6], [-0.18, -0.32], [-0.4, -0.2]]), GOLD, z);
  p.poly(at([[-0.48, 0.66], [0.08, 0.66], [0.08, 0.57], [-0.48, 0.57]]), GOLD, z);
}

function banner(p, x, y, z, w, h) {
  const shape = (grow) => [[x - w / 2 - grow, y], [x + w / 2 + grow, y], [x + w / 2 + grow, y - h - grow], [x, y - h * 0.8 - grow * 1.6], [x - w / 2 - grow, y - h - grow]];
  p.poly(shape(0.12), GOLD, z);
  p.poly(shape(0), BANNER, z + 0.02);
  p.line([x - w * 0.68, y + 0.08], [x + w * 0.68, y + 0.08], 0.18, GOLD, z + 0.04);
  toiletCrest(p, x, y - h * 0.4, z + 0.05, w * 0.6);
}

function battlements(p, x0, x1, y, z, depth) {
  p.add(G.box(1, 1, 1), 0x7a5a70, { x: (x0 + x1) / 2, y: y - 0.2, z, sx: x1 - x0 + 0.3, sy: 0.4, sz: depth + 0.3 });
  const n = Math.max(2, Math.floor((x1 - x0) / 1.1));
  for (let i = 0; i <= n; i += 1) {
    const x = x0 + ((x1 - x0) * i) / n;
    p.add(G.box(0.62, 0.75, 1), 0x66485e, { x, y: y + 0.35, z, sz: depth });
    p.add(G.box(0.7, 0.14, 1), GOLD, { x, y: y + 0.76, z, sz: depth * 1.05 });
  }
}

function stoneWall(p, x0, x1, top, z, r) {
  p.add(G.box(x1 - x0, top + 1, 1), 0x4c354a, { x: (x0 + x1) / 2, y: (top - 1) / 2, z });
  for (let y = 0, row = 0; y < top - 0.7; y += 0.75, row++) {
    for (let x = x0 + (row % 2) * 0.6 + 0.6; x < x1 - 0.5; x += 1.2) {
      p.add(G.box(1.06, 0.62, 0.14), BASALT[r.int(0, 2)], { x, y: y + 0.35, z: z + 0.54 });
    }
  }
}

function brazier(p, flames, x, y, z, s) {
  p.add(G.cyl(0.12, 0.2, 0.9, 8), GOLD, { x, y: y + 0.45 * s, z, s });
  p.add(G.cyl(0.55, 0.25, 0.45, 12), 0xd99a2a, { x, y: y + 1.05 * s, z, s });
  p.add(G.torus(0.55, 0.08, 5, 14), GOLD, { x, y: y + 1.27 * s, z, s, rx: Math.PI / 2 });
  flames.push({ x, y: y + 1.25 * s, z: z + 0.1, s });
}

function chain(p, x, y, z, links) {
  for (let i = 0; i < links; i++) p.add(G.torus(0.19, 0.06, 5, 10), 0xc9902e, { x, y: y - i * 0.3, z, ry: i % 2 ? 1.2 : 0, sy: 1.25 });
}

function gate(p, x, z) {
  p.flat(G.circle(1.5, 24), 0xff8a1a, { x, y: 1.5, z });
  p.flat(G.plane(3, 2), 0xff8a1a, { x, y: 0.5, z });
  for (let dx = -1.2; dx <= 1.21; dx += 0.6) p.flat(G.plane(0.13, 3), 0x3a2030, { x: x + dx, y: 1.3, z: z + 0.05 });
  for (const y of [0.6, 1.7]) p.flat(G.plane(2.9, 0.13), 0x3a2030, { x, y, z: z + 0.06 });
  p.add(G.torus(1.65, 0.3, 6, 20, Math.PI), 0x8a667c, { x, y: 1.5, z: z + 0.1 });
}

function tower(p, x, top, z, w, r) {
  stoneWall(p, x - w / 2, x + w / 2, top, z, r);
  battlements(p, x - w / 2, x + w / 2, top, z, 1.2);
  p.flat(G.plane(0.35, 0.7), 0xffb23a, { x, y: top - 1.2, z: z + 0.66 });
  p.flat(G.circle(0.175, 8), 0xffb23a, { x, y: top - 0.85, z: z + 0.66 });
}

// Animated two-tone flames for every brazier (two draw calls).
function fire(ctx, parent, flames) {
  const profile = [[0, -0.2], [0.34, 0], [0.4, 0.25], [0.24, 0.62], [0.08, 0.9], [0, 1.15]].map(([x, y]) => new THREE.Vector2(x, y));
  const shell = new THREE.LatheGeometry(profile, 8);
  [[LAVA, 1, 0], [0xffe066, 0.55, 0.45]].forEach(([color, size, z]) => {
    const geo = grade(ctx.own(part(shell, color, {})));
    swarm(ctx, parent, geo, ctx.unlit, flames.length, (i, t, d) => {
      const f = flames[i], k = 1 + Math.sin(t * 11 + i * 2.3 + z * 5) * 0.16 + Math.sin(t * 17 + i) * 0.08;
      d.position.set(f.x, f.y, f.z + z);
      d.rotation.z = Math.sin(t * 7 + i * 1.9) * 0.1;
      d.scale.set(size * f.s, size * f.s * k * 1.15, size * f.s * 0.7);
    });
  });
  shell.dispose();
}

function castle(ctx) {
  const cx = ctx.cx, r = makeRng(3421), flames = [];
  const layer = ctx.layer(-17, 0.09);
  const p = painter(0xe66a50, 0.17);
  stoneWall(p, cx + 0.6, cx + 9.4, 5.4, -0.4, r);
  battlements(p, cx + 1.4, cx + 8.6, 5.4, -0.4, 1.2);
  tower(p, cx + 1.2, 7.8, 0.2, 2.4, r);
  tower(p, cx + 8.9, 9.4, 0.2, 2.8, r);
  gate(p, cx + 5, 0.3);
  banner(p, cx + 2.8, 4.9, 0.85, 1.35, 3.2);
  banner(p, cx + 7.2, 4.9, 0.85, 1.35, 3.2);
  banner(p, cx + 8.9, 8.2, 0.9, 1.4, 3.2);
  toiletCrest(p, cx + 5, 4.5, 0.9, 1.35);
  for (const x of [1.8, 8.2]) { chain(p, cx + x, 4.4, 1.1, 12); brazier(p, flames, cx + x, -0.1, 1.5, 1.2); }
  brazier(p, flames, cx + 1.2, 8.6, 0.4, 0.9);
  for (let i = 0; i < 7; i++) lavaStream(p, [[cx + 0.9 + i * 1.3, r.range(1, 5)], [cx + 1.2 + i * 1.3, r.range(0.6, 3)]], 0.09, 0.42);
  darkCliff(p, cx - 11, 0, 6, 7, r);
  brazier(p, flames, cx - 9, 4.6, 1.2, 1);
  banner(p, cx - 11, 6, 1.2, 1.2, 2.8);
  darkCliff(p, cx + 15.5, -0.5, 6, 8, r);
  ctx.fused(layer, p.parts);
  fire(ctx, layer, flames);
}

function crystal(p, x, y, z, s, lean) {
  p.add(G.cyl(0.3, 0.36, 1, 6), 0xd91e4a, { x: x - lean * 0.5 * s, y: y + 0.5 * s, z, s, rz: lean });
  p.add(G.cone(0.3, 0.55, 6), 0xff5a78, { x: x - lean * 1.25 * s, y: y + 1.25 * s, z, s, rz: lean });
}

function volcanoNear(ctx) {
  const cx = ctx.cx, r = makeRng(3431);
  const layer = ctx.layer(-9, 0.04);
  const p = painter(0xd9604c, 0.08);
  for (let x = cx - 24; x < cx + 24; x += r.range(1.4, 3)) {
    const edge = Math.abs(x - cx) > 8, h = edge ? r.range(1.8, 4.5) : r.range(0.25, 0.7);
    p.add(G.cone(1, 1, 5), BASALT[r.int(0, 3)], { x, y: h / 2 - 0.2, z: r.range(-1, 1), sx: edge ? 0.9 : 0.6, sy: h, sz: 0.7, rz: r.range(-0.15, 0.15), ry: r.range(0, 2) });
    rock(p, BASALT[r.int(0, 3)], x + 0.8, 0.05, 0.6, r.range(0.5, 1), r.range(0.25, 0.5), 0.6, r);
  }
  for (const [dx, s, lean] of [[-7.8, 1.5, 0.3], [-7.1, 1, -0.3], [-8.5, 0.9, 0.7], [8, 1.1, -0.35], [8.6, 0.75, 0.3]]) crystal(p, cx + dx, 0, 1.4, s, lean);
  ctx.fused(layer, p.parts);
}

function embers(ctx) {
  const geo = grade(ctx.own(part(G.circle(1, 4), 0xffc43d, {})));
  const data = seeds(60, () => ({ x: ctx.rng.range(-18, 18), y: ctx.rng.range(0, 30), z: ctx.rng.range(-24, -3), s: ctx.rng.range(0.04, 0.11), v: ctx.rng.range(0.5, 1.6) }));
  swarm(ctx, ctx.group, geo, ctx.unlit, data.length, (i, t, d) => {
    const e = data[i];
    d.position.set(e.x + Math.sin(t * 1.3 + i) * 0.6, (e.y + e.v * t) % 30, e.z);
    d.scale.setScalar(e.s * (0.6 + 0.4 * Math.sin(t * 6 + i * 3)));
  }, { deco: true });
}

// ---------------------------------------------------------------- volcano: ground and lava lake
function basaltFront(ctx) {
  const p = painter(), r = makeRng(3441);
  ctx.fused(ctx.group, [gradient(ctx.x0, ctx.x1, [[-4, 0xffd23f], [-2, 0xf2580c], [-0.2, 0x7a1c14]], 2.1)]);
  cliffFace(ctx, p, BASALT, 3442);
  for (let x = ctx.x0; x < ctx.x1; x += 1.15) p.add(G.box(1.08, 0.34, 0.5), BASALT[r.int(0, 3)], { x, y: -0.2 - r.range(0, 0.06), z: 2.75, rz: r.range(-0.05, 0.05) });
  for (let x = ctx.cx - 20; x < ctx.cx + 20; x += r.range(3.5, 7)) {
    const bend = x + r.range(-0.6, 0.6);
    lavaStream(p, [[x, -0.35], [bend, -1.4], [x + r.range(-0.5, 0.5), -2.3], [bend + 0.2, LIQUID_Y]], 0.26, 3.2);
  }
  ctx.fused(ctx.group, p.parts);
}

function grassTufts(ctx) {
  const r = makeRng(3451), p = [];
  for (let x = ctx.cx - 20; x < ctx.cx + 20; x += r.range(1.4, 3.2)) {
    const z = r.range(1.7, 2.7);
    for (let k = -2; k <= 2; k++) p.push(part(G.cone(0.04, 0.26, 4), k % 2 ? 0xd9a02c : 0xf2c14e, { x: x + k * 0.07, y: 0.11 - Math.abs(k) * 0.015, z, rz: -k * 0.35 }));
  }
  const m = fuse(p, matteVC, { cast: false });
  ctx.own(m.geometry);
  ctx.add(ctx.group, m, { deco: true });
}

// An irregular dark crust plate with a glowing rim.
function crust(p, x, y, rx, ry, r) {
  const ring = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU, k = r.range(0.65, 1.15);
    ring.push([x + Math.cos(a) * rx * k, y + Math.sin(a) * ry * k]);
  }
  p.poly(ring.map(([px, py]) => [x + (px - x) * 1.22, y + (py - y) * 1.35]), 0xffc22a, 0);
  p.poly(ring, r() < 0.5 ? 0x7a2418 : 0x93301a, 0.02);
}

function lavaLake(ctx) {
  const stops = [[-40, 0x9c1c12], [-18, 0xd93c0c], [-9, 0xff6a0a], [-5, 0xff8c14], [LIQUID_Y, 0xffc838]];
  ctx.fused(ctx.group, [gradient(ctx.x0, ctx.x1, stops, LIQUID_Z)]);
  const foam = painter();
  foam.flat(G.plane(ctx.x1 - ctx.x0, 0.2), 0xfff19a, { x: ctx.cx, y: LIQUID_Y, z: LIQUID_Z + 0.05 });
  ctx.fused(ctx.group, foam.parts);
  [[1, 3461], [-1, 3462]].forEach(([dir, seed]) => {
    const p = painter(), r = makeRng(seed);
    for (let i = 0; i < 40; i++) {
      const depth = Math.pow(r(), 1.1), y = LIQUID_Y - 1 - depth * 19;
      crust(p, r.range(-25, 25), y, r.range(0.7, 1.9) * (0.7 + depth), r.range(0.18, 0.36) + depth * 0.45, r);
    }
    for (let i = 0; i < 45; i++) p.flat(G.circle(1, 8), 0xffd23f, { x: r.range(-26, 26), y: LIQUID_Y - 0.5 - r() * 20, z: -0.01, sx: r.range(0.3, 1.2), sy: 0.06 });
    const m = ctx.fused(ctx.group, p.parts, { order: 1 });
    m.position.set(ctx.cx, 0, LIQUID_Z + (dir > 0 ? 0.1 : 0.16));
    ctx.anims.push((t) => { m.position.x = ctx.cx + Math.sin(t * 0.18 * dir + seed) * 1.1; m.position.y = Math.sin(t * 0.9 + seed) * 0.07; });
  });
}

export function createVolcanoEnvironment(bounds) {
  const ctx = makeContext(bounds, 3100, 0xe66a50);
  sky(ctx, [[-60, 0xc2302c], [1, 0xff9a2a], [6, 0xffb03a], [11, 0xff7a3c], [18, 0xe8465a], [28, 0xb02a62], [45, 0x6e1c56], [150, 0x2c0c34]]);
  sun(ctx, ctx.cx + 7, 8.5, 3.2, 0xffd44a, 0xffec8a, 0xff9a30);
  clouds(ctx, 0xff8a5c, 0x9c2a5c, [[-11, 19, 1.5], [12, 23, 2], [16, 15, 1.4], [-19, 29, 2.2], [3, 36, 2], [-7, 42, 1.6], [21, 33, 1.8]], 0.34);
  volcanoFar(ctx);
  volcanoCliffs(ctx);
  castle(ctx);
  volcanoNear(ctx);
  const top = groundTop(ctx, {
    map: tex('xbasalt', 256, 256, (c, w, h) => drawCracks(c, w, h, false)),
    emissiveMap: tex('xbasaltGlow', 256, 256, (c, w, h) => drawCracks(c, w, h, true)), emissive: 0xff6a10
  }, 6);
  ctx.anims.push((t) => { top.emissiveIntensity = 0.85 + Math.sin(t * 1.4) * 0.2; });
  basaltFront(ctx);
  grassTufts(ctx);
  lavaLake(ctx);
  embers(ctx);
  return environment(ctx);
}

// ================================================================ static ledges
// Stones tiled inside the w x h rectangle so the XY outline stays exact.
function ledgeStones(parts, w, h, colors, gap, r) {
  const rows = Math.max(1, Math.round(h / 0.46)), rh = h / rows;
  for (let j = 0; j < rows; j++) {
    let x = -w / 2;
    while (x < w / 2 - 1e-4) {
      let cw = rh * r.range(0.9, 1.7);
      if (w / 2 - x - cw < rh * 0.6) cw = w / 2 - x;
      const depth = LEDGE_DEPTH - r.range(0.08, 0.16);
      const tone = colors[r.int(0, colors.length - 1)];
      parts.push(part(G.rbox(1, 1, 1, 0.14, 1), tone, {
        x: x + cw / 2, y: -h / 2 + rh * (j + 0.5), z: (depth - LEDGE_DEPTH) / 2, sx: cw - gap, sy: rh - (j === 0 || j === rows - 1 ? gap / 2 : gap), sz: depth
      }));
      stoneBump(parts, x + cw / 2, -h / 2 + rh * (j + 0.5), cw, rh, shade(tone, 0.08), r);
      x += cw;
    }
  }
}

// A faceted knob on a stone's front face, small enough to stay inside its cell.
function stoneBump(parts, x, y, cw, rh, color, r) {
  const rad = Math.min(cw, rh) * 0.4;
  parts.push(part(facetGeo(), color, { x, y, z: LEDGE_DEPTH / 2 - 0.14, sx: Math.min(cw * 0.42, rad * 1.5), sy: rad, sz: 0.14, rz: r.range(-0.15, 0.15) }));
}

function snowCap(parts, w, h, r) {
  const cap = Math.min(0.3, h * 0.42), top = h / 2;
  parts.push(part(G.rbox(w, cap, LEDGE_DEPTH + 0.04, 0.09, 2), SNOW, { y: top - cap / 2 }));
  for (let x = -w / 2 + 0.2; x <= w / 2 - 0.19; x += r.range(0.28, 0.5)) {
    const rad = Math.min(r.range(0.11, 0.18), h * 0.2);
    parts.push(part(G.sphere(1, 10, 7), SNOW, { x, y: top - cap, z: LEDGE_DEPTH / 2 - 0.06, s: rad, sz: rad * 0.7 }));
    const len = Math.min(r.range(0.12, 0.36), h - cap - 0.05);
    if (len > 0.08 && r() < 0.6) parts.push(part(G.cone(0.05, 1, 5), 0xbfe6ff, { x, y: top - cap - len / 2, z: LEDGE_DEPTH / 2 + 0.03, rz: Math.PI, sy: len }));
  }
}

function basaltCap(parts, glow, w, h, r) {
  const cap = Math.min(0.2, h * 0.3), top = h / 2;
  parts.push(part(G.rbox(w, cap, LEDGE_DEPTH + 0.04, 0.05, 1), 0x6a4c62, { y: top - cap / 2 }));
  for (let x = -w / 2 + 0.3; x < w / 2 - 0.3; x += r.range(0.45, 0.9)) {
    glow.push(part(G.box(0.045, cap * 0.95, 0.04), LAVA_HOT, { x, y: top - cap / 2, z: LEDGE_DEPTH / 2 + 0.02, rz: r.range(-0.6, 0.6) * 0.8 }));
  }
}

export function createExtraStatic(w = 3, h = 1, theme = 1) {
  const group = new THREE.Group(), r = makeRng(5000 + theme), lit = [], glow = [], owned = [];
  const snow = theme !== 3;
  // recessed core: dark mortar for snow rock, molten for basalt (it shows through the seams)
  const core = part(G.box(w - 0.14, h - 0.14, LEDGE_DEPTH - 0.6), snow ? shade(0x74729a, -0.45) : LAVA, {});
  (snow ? lit : glow).push(core);
  ledgeStones(lit, w, h, snow ? [0x8b89ac, 0x74729a, 0x9c99bb] : BASALT, snow ? 0.02 : 0.06, r);
  if (snow) snowCap(lit, w, h, r); else basaltCap(lit, glow, w, h, r);
  const body = fuse(lit, snow ? matteVC : clayVC, { cast: true, receive: true });
  group.add(body); owned.push(body.geometry);
  if (glow.length) {
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true });
    const m = fuse(glow, mat, { cast: false });
    grade(m.geometry);
    group.add(m); owned.push(m.geometry, mat);
  }
  return {
    group,
    dispose() {
      group.removeFromParent();
      for (const res of owned) res.dispose();
      owned.length = 0;
    }
  };
}
