// Things that live in the background paintings: gulls, cable cars, twinkling bulbs, searchlights, a far-off Ferris
// wheel, eruptions. Positions are pixels of each world's painting, so they stay glued to it as the camera moves.
import * as THREE from 'three/webgpu';
import { META } from '../assets.js';
import { tex, softDot } from './textures.js';
import { plateRect } from './layout2d.js';

const QUAD = new THREE.PlaneGeometry(1, 1);
const TAU = Math.PI * 2;
const BULBS = [[278, 178], [315, 198], [357, 213], [400, 222], [443, 226], [480, 224], [509, 221], [541, 214], [575, 207], [610, 197], [642, 186], [677, 174], [716, 156],
  [755, 134], [793, 105], [821, 75], [217, 258], [259, 280], [296, 293], [335, 297], [369, 293], [400, 282], [427, 267], [455, 247]];

function mat(map, color, opacity, additive) {
  return new THREE.MeshBasicMaterial({ map, color, opacity, transparent: true, depthWrite: false, depthTest: false, toneMapped: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
}
// A gull from two brush strokes; the wing beat is a change of height.
function gullTexture() {
  const c = document.createElement('canvas'); c.width = 96; c.height = 40;
  const g = c.getContext('2d');
  g.lineCap = 'round'; g.lineJoin = 'round';
  const wings = () => { g.beginPath(); g.moveTo(6, 16); g.quadraticCurveTo(26, 2, 47, 26); g.quadraticCurveTo(70, 2, 90, 16); };
  g.strokeStyle = 'rgba(38,70,110,0.55)'; g.lineWidth = 9; wings(); g.stroke();
  g.strokeStyle = '#ffffff'; g.lineWidth = 6; wings(); g.stroke();
  g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(49, 25, 11, 5, 0.1, 0, TAU); g.fill();
  g.fillStyle = '#ffb43a'; g.beginPath(); g.moveTo(59, 23); g.lineTo(67, 26); g.lineTo(59, 28); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function beamTexture() {
  const w = 32, h = 64, d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = y / (h - 1), spread = 0.12 + 0.88 * v, u = Math.abs((x + 0.5) / w - 0.5) * 2 / spread;
    d.set([255, 255, 255, u >= 1 ? 0 : 255 * Math.pow(1 - u, 1.5) * Math.pow(1 - v, 0.8)], (y * w + x) * 4);
  }
  const t = new THREE.DataTexture(d, w, h); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

export function createLife(theme, group, { still = false } = {}) {
  const pm = META['plate_' + theme], owned = [], acts = [];
  const own = (x) => { owned.push(x); return x; };
  const add = (material, order, geo = QUAD) => {
    const m = new THREE.Mesh(geo, own(material));
    m.frustumCulled = false; m.renderOrder = order; group.add(m);
    return m;
  };
  // Places a w x h (painting pixels) sprite centred on (x, y), turned by a.
  const put = (mesh, plate, map, x, y, w, h, a = 0) => {
    const r = plateRect(map, pm.w, pm.h, [x - w / 2, y - h / 2, x + w / 2, y + h / 2], 0);
    mesh.position.set(plate.position.x + (r.cx - 0.5) * plate.scale.x, plate.position.y + (r.cy - 0.5) * plate.scale.y, plate.position.z);
    mesh.scale.set(r.w * plate.scale.x, r.h * plate.scale.y, 1); mesh.rotation.z = a;
  };
  let wheelOn = true;

  if (theme === 0) {
    const t = own(gullTexture());
    for (let i = 0; i < 6; i++) {
      const m = add(mat(t, 0xffffff, 1, false), -19.1);
      const flock = i < 4, k = flock ? i : i * 3;
      acts.push((dt, time, plate, map) => {
        const span = pm.w + 500, dir = flock ? 1 : -1, speed = flock ? 46 : 33;
        const x = ((time * speed + k * 38 + (flock ? 150 : 900 + i * 260)) % span) - 250;
        const X = dir > 0 ? x : pm.w - x, y = (flock ? 330 : 430 + i * 12) + Math.sin(time * 0.6 + i) * 22 + (flock ? Math.abs(i - 1.5) * 17 : 0);
        const beat = Math.sin(time * (flock ? 6.4 : 5) + i * 1.3), glide = Math.sin(time * 0.5 + i) > 0.35 ? 0.25 : 1;
        put(m, plate, map, X, y, dir * (flock ? 40 : 28), (flock ? 17 : 12) * (0.72 + 0.5 * beat * glide), Math.sin(time * 0.7 + i) * 0.08);
      });
    }
  } else if (theme === 1) {
    const cm = META.cabin;
    for (let i = 0; i < 3; i++) {
      const m = add(mat(tex('cabin'), 0xe8dcf4, 1, false), -19.1);
      acts.push((dt, time, plate, map) => {
        const x = ((time * 17 + i * 420 + 330) % 1260) + 60, y = 88 + (x - 100) * 0.2425, w = 66, h = (w * cm.h) / cm.w;
        const a = Math.sin(time * 1.4 + i * 2) * 0.05;
        put(m, plate, map, x - Math.sin(a) * h * 0.4, y + h * 0.42, w, h, a);
      });
    }
  } else if (theme === 2) {
    const bulbs = new THREE.InstancedMesh(QUAD, own(mat(softDot(), 0xffd98a, 0.85, true)), BULBS.length);
    bulbs.frustumCulled = false; bulbs.renderOrder = -19.1; group.add(bulbs); own(bulbs);
    const _m = new THREE.Matrix4();
    acts.push((dt, time, plate, map) => {
      for (let i = 0; i < BULBS.length; i++) {
        const [bx, by] = BULBS[i], chase = Math.max(0, Math.sin(time * 2.6 - i * 0.7));
        const swing = 7 * Math.sin(time + bx * 0.011);
        const s = 30 + 44 * chase * chase, r = plateRect(map, pm.w, pm.h, [bx - s / 2, by - s / 2 - swing, bx + s / 2, by + s / 2 - swing], 0);
        _m.makeScale(r.w * plate.scale.x, r.h * plate.scale.y, 1);
        _m.setPosition(plate.position.x + (r.cx - 0.5) * plate.scale.x, plate.position.y + (r.cy - 0.5) * plate.scale.y, plate.position.z);
        bulbs.setMatrixAt(i, _m);
      }
      bulbs.instanceMatrix.needsUpdate = true;
    });
    const beam = own(beamTexture()), geo = own(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0));
    [[484, 520, 0x4aa8ff, 0.42, 0], [494, 520, 0xd65aff, 0.36, 2.1], [330, 470, 0xff8ad0, 0.26, 4]].forEach(([x, y, color, rate, ph]) => {
      const m = add(mat(beam, color, 0.55, true), -19.5, geo);
      acts.push((dt, time, plate, map) => {
        put(m, plate, map, x, y, 190, 430, 0);
        m.rotation.z = Math.sin(time * rate + ph) * 0.55; m.material.opacity = 0.42 + 0.16 * Math.sin(time * 1.7 + ph);
      });
    });
    // a second big wheel, far off in the dark; hidden in the levels that have a real one
    const tint = 0x7a64b0, wx = 850, wy = 640, r = 150, k = r / 210;
    const wheel = add(mat(tex('wheel'), tint, 0.9, false), -19.3), hub = add(mat(tex('wheel_hub'), tint, 1, false), -19.27);
    const legs = [1, -1].map((side) => ({ side, mesh: add(mat(tex('wheel_leg'), tint, 1, false), -19.28) }));
    acts.push((dt, time, plate, map) => {
      for (const m of [wheel, hub, legs[0].mesh, legs[1].mesh]) m.visible = wheelOn;
      if (!wheelOn) return;
      put(wheel, plate, map, wx, wy, r * 2.2, r * 2.2, time * 0.16);
      put(hub, plate, map, wx, wy, 126 * k, 126 * k, 0);
      for (const l of legs) put(l.mesh, plate, map, wx - l.side * 102 * k, wy + 185 * k, l.side * 180 * k, 262 * k, 0);
    });
  } else {
    // eruptions: a glow at the crater, then glowing lumps on ballistic arcs
    const lumps = [], n = 16;
    for (let i = 0; i < n; i++) {
      const m = add(mat(softDot(), i % 3 ? 0xff9a2a : 0xffe07a, 1, true), -19.1);
      m.visible = false; lumps.push({ m, x: 0, y: 0, vx: 0, vy: 0, life: 0 });
    }
    const glow = add(mat(softDot(), 0xff7a2a, 0, true), -19.15);
    let next = 1.5, heat = 0;
    acts.push((dt, time, plate, map) => {
      next -= dt; heat = Math.max(0, heat - dt * 0.9);
      if (next <= 0) {
        next = 3.4 + Math.random() * 3.2; heat = 1;
        for (const l of lumps) { l.x = 322 + (Math.random() - 0.5) * 40; l.y = 396; l.vx = (Math.random() - 0.5) * 190; l.vy = -150 - Math.random() * 210; l.life = 1.5 + Math.random() * 0.9; l.s = 14 + Math.random() * 20; l.m.visible = true; }
      }
      put(glow, plate, map, 322, 396, 200 + 170 * heat, 150 + 150 * heat); glow.material.opacity = 0.25 + 0.65 * heat;
      for (const l of lumps) {
        if (l.life <= 0) { l.m.visible = false; continue; }
        l.life -= dt; l.vy += 260 * dt; l.x += l.vx * dt; l.y += l.vy * dt;
        l.m.material.opacity = Math.min(1, l.life * 1.6); put(l.m, plate, map, l.x, l.y, l.s, l.s);
      }
    });
  }

  return {
    /** The level has its own Ferris wheel, so the painted-in one stays away. */
    setWheel(on) { wheelOn = on; },
    update(dt, t, plate, map) {
      if (still) { dt = 0; t = 3; }              // reduced motion: everything holds still but stays glued to the painting
      for (const act of acts) act(dt, t, plate, map);
    },
    info() { return acts.length; },
    dispose() { for (const x of owned) x.dispose(); }
  };
}
