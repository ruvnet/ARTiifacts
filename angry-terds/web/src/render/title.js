// The title painting, alive: drawn on the same moving grid as the level backgrounds, with water that falls, drops that
// leap off the splash, and terds thrown at the glass. Only for upright screens, where the painting fills the view;
// everywhere else (and for reduced motion) the page's own still image stays.
import * as THREE from 'three/webgpu';
import { META } from '../assets.js';
import { tex } from './textures.js';
import { createWarp } from './warp.js';
import { makeFlow } from './ambient.js';

const FALLS = [
  { rect: [916, 226, 974, 382], color: 0xffffff, add: false, opacity: 0.5, speed: 0.9 },
  { rect: [900, 402, 980, 592], color: 0xffffff, add: false, opacity: 0.5, speed: 0.95 },
];
const THROWN = [['poop', 0.2, 'splat_runs', 0x8a5a3c], ['puke', 0.24, 'splat_puke', 0xffffff], ['runs', 0.22, 'splat_runs', 0xffffff], ['spit', 0.18, 'splat_spit', 0xffffff]];
const DROPS = 26;

export function createTitleScene(audio) {
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(0, 1, 0, -1, -50, 50);
  scene.background = new THREE.Color(0x19c3c9);
  const m = META.title_bg, warp = createWarp('title', m.w, m.h);
  const plate = new THREE.Mesh(warp.geometry, new THREE.MeshBasicMaterial({ map: tex('title_bg'), depthTest: false, depthWrite: false, toneMapped: false }));
  plate.frustumCulled = false; plate.renderOrder = -20; scene.add(plate);
  const identity = { offsetX: 0, offsetY: 0, repeatX: 1, repeatY: 1 };
  const flows = FALLS.map((d, i) => { const f = makeFlow(d, 31 + i * 7, scene); f.draw(0); f.meshes[0].visible = f.meshes[2].visible = false; return f; });
  const quad = new THREE.PlaneGeometry(1, 1);
  const sprite = (name, order) => { const s = new THREE.Mesh(quad, new THREE.MeshBasicMaterial({ map: tex(name), transparent: true, depthTest: false, depthWrite: false, toneMapped: false })); s.renderOrder = order; s.visible = false; s.frustumCulled = false; scene.add(s); return s; };
  const drops = Array.from({ length: DROPS }, () => ({ mesh: sprite('spit', 2), life: 0, x: 0, y: 0, vx: 0, vy: 0, s: 1 }));
  const shots = [0, 1].map(() => ({ fly: sprite('poop', 6), splat: sprite('splat_runs', 5), t: -1, def: THROWN[0], x0: 0, y0: 0, x1: 0, y1: 0 }));
  let w = 390, h = 780, art = { left: 0, width: 390 }, t = 0, next = 2.6, n = 0, frame = 0;
  const px = (x) => art.left + (x / m.w) * art.width, py = (y) => -(y / m.w) * art.width;
  const place = (mesh, x, y, sw, sh, a = 0) => { mesh.position.set(x, y, 0); mesh.scale.set(sw, sh, 1); mesh.rotation.z = a; };
  return {
    scene, camera,
    /** layout: the result of rules.titleLayout for a w x h screen. */
    resize(width, height, layout) {
      w = width; h = height; art = { left: layout.artLeft, width: layout.artW };
      camera.right = w; camera.bottom = -h; camera.updateProjectionMatrix();
      const H = (art.width * m.h) / m.w;
      place(plate, art.left + art.width / 2, -H / 2, art.width, H);
      flows.forEach((f) => { const [x0, y0, x1, y1] = f.def.rect; const q = f.meshes[1]; q.renderOrder = -10; q.position.set((px(x0) + px(x1)) / 2, (py(y0) + py(y1)) / 2, 0); q.scale.set(px(x1) - px(x0), py(y0) - py(y1), 1); });
    },
    update(dt) {
      t += dt; frame++;
      warp.update(t, identity);
      if (frame % 2 === 0) for (const f of flows) f.draw(t);
      // drops leap off the white water around the cast
      const u = art.width;
      for (const d of drops) {
        if (d.life <= 0) {
          if (Math.random() > dt * 2.2) { d.mesh.visible = false; continue; }
          d.x = px(180 + Math.random() * 790); d.y = py(930 - Math.random() * 40); d.vx = (Math.random() - 0.5) * u * 0.28; d.vy = u * (0.28 + Math.random() * 0.4); d.s = u * (0.012 + Math.random() * 0.022); d.life = 1.1; d.mesh.visible = true;
        }
        d.life -= dt; d.vy -= u * 1.15 * dt; d.x += d.vx * dt; d.y += d.vy * dt;
        d.mesh.material.opacity = Math.min(1, d.life * 3);
        place(d.mesh, d.x, d.y, d.s * 1.5, d.s, Math.atan2(d.vy, d.vx));
      }
      // every few seconds something is thrown at you: it grows, hits the glass, slides down and is washed off
      next -= dt;
      if (next <= 0) {
        next = 3.4 + Math.random() * 1.8;
        const s = shots[n % 2]; s.def = THROWN[n % THROWN.length]; n++;
        s.t = 0; const side = n % 2 ? 1 : -1;
        s.x0 = px(side > 0 ? 845 : 1010); s.y0 = py(side > 0 ? 560 : 830); s.x1 = w * (0.18 + Math.random() * 0.64); s.y1 = -h * (0.74 + Math.random() * 0.1);
        s.fly.material.map = tex(s.def[0]); s.splat.material.map = tex(s.def[2]); s.splat.material.color.set(s.def[3]); s.spin = (Math.random() - 0.5) * 14; s.hit = false; s.turn = Math.random() * 6.28;
      }
      for (const s of shots) {
        if (s.t < 0) continue;
        s.t += dt;
        const fm = META[s.def[0]], sm = META[s.def[2]], T = 0.75, size = w * s.def[1] * 1.9;
        if (s.t < T) {
          const k = s.t / T, z = 0.16 + 0.84 * k * k, x = s.x0 + (s.x1 - s.x0) * k, y = s.y0 + (s.y1 - s.y0) * k + Math.sin(k * Math.PI) * h * 0.13;
          s.fly.visible = true; place(s.fly, x, y, size * z, (size * z * fm.h) / fm.w, s.spin * s.t);
        } else {
          s.fly.visible = false;
          if (!s.hit) { s.hit = true; if (audio) audio.play('splat', { gain: 0.3 }); }
          const k = (s.t - T) / 2.6;
          if (k >= 1) { s.t = -1; s.splat.visible = false; continue; }
          const pop = Math.min(1, k * 16), sw = w * 0.62 * (0.6 + 0.4 * pop) * (1 + 0.12 * Math.max(0, 1 - k * 9));
          s.splat.visible = true; s.splat.material.opacity = Math.min(0.96, (1 - k) * 2.2);
          place(s.splat, s.x1, s.y1 - h * 0.09 * k * k, sw * (1 - 0.1 * k), ((sw * sm.h) / sm.w) * (1 + 0.5 * k), s.turn);
        }
      }
    },
  };
}
