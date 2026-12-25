// Dev-only gallery: renders render-module factories under the game's light rig, one frame, clock stepped by hand.
// Query parameters (all optional except m):
//   m=<module in web/src/render, no .js>   f=<factory export>   k=0,1,2 (first argument per item, laid out in a row)
//   a=<JSON array of extra factory args>   spacing=2.2   y=<lift each item>   yaw=<rotate each item about Y>
//   t=<seconds to simulate at 1/60>        s=<JSON state passed as third arg to update>
//   pose=<JS run per item before stepping: (o, i, THREE, scene)>   late=<JS run per item after stepping>
//   mode=row|vfx|env   do=<JS for vfx mode: (v, THREE, scene)>   midAt=<s> mid=<JS run once at that time: (v, items, THREE, scene)>
//   bounds=<JSON for env mode>   theme=0|1|2   backend=auto|webgl|webgpu   floor=0 to hide the floor
//   fov, dist, cx, cy, lift : camera overrides
import * as THREE from 'three/webgpu';
import { createRenderer, renderInfo } from '/web/src/render/boot.js';
import { createLighting } from '/web/src/render/lighting.js';

const q = new URLSearchParams(location.search);
const num = (k, d) => (q.has(k) ? parseFloat(q.get(k)) : d);
const json = (k, d) => (q.has(k) ? JSON.parse(q.get(k)) : d);

window.__ready = (async () => {
  const theme = num('theme', 0) | 0;
  const { renderer, backend } = await createRenderer(document.getElementById('stage'), { prefer: q.get('backend') || 'auto' });
  renderer.setPixelRatio(num('dpr', 1));
  renderer.setSize(innerWidth, innerHeight, false);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color([0x8fd0f5, 0xffe3f0, 0x2f3b4a][theme] ?? 0x8fd0f5);
  const light = createLighting(scene, theme);
  const mode = q.get('mode') || 'row';
  const mod = await import(`/web/src/render/${q.get('m')}.js`);
  const items = [];
  const kinds = (q.get('k') || '0').split(',').map(Number);
  const extra = json('a', []);
  const spacing = num('spacing', 2.2);
  const state = json('s', {});
  let vfx = null;
  let bounds = json('bounds', { minX: -11, maxX: 12, maxY: 13 });
  if (mode === 'row') {
    kinds.forEach((k, i) => {
      const o = mod[q.get('f')](k, ...extra);
      const g = o.group || o.mesh || o;
      const holder = new THREE.Group();
      holder.position.set((i - (kinds.length - 1) / 2) * spacing, num('y', 0), 0);
      g.rotation.y += num('yaw', 0);
      holder.add(g); scene.add(holder); items.push(o);
    });
    const half = (kinds.length * spacing) / 2 + 2;
    light.setBounds(-half, half, 8);
  } else if (mode === 'vfx') {
    vfx = mod.createVfx(scene, { tier: 2 });
    light.setBounds(-6, 6, 8);
  } else if (mode === 'env') {
    const o = mod.createEnvironment(kinds[0], bounds);
    scene.add(o.group); items.push(o);
    light.setBounds(bounds.minX, bounds.maxX, bounds.maxY);
  }
  if (mode !== 'env' && q.get('floor') !== '0') {
    const floor = new THREE.Mesh(new THREE.BoxGeometry(80, 1, 30), new THREE.MeshStandardMaterial({ color: [0x7ac356, 0xbfe6ea, 0x4a5a4a][theme] ?? 0x7ac356, roughness: 0.95 }));
    floor.position.y = -0.5; floor.receiveShadow = true; scene.add(floor);
  }
  const aspect = innerWidth / innerHeight;
  const fov = num('fov', 30);
  const camera = new THREE.PerspectiveCamera(fov, aspect, 0.1, 400);
  let width = mode === 'env' ? (bounds.maxX - bounds.minX) : mode === 'vfx' ? 8 : kinds.length * spacing + 0.6;
  let cx = num('cx', mode === 'env' ? (bounds.minX + bounds.maxX) / 2 : 0);
  let cy = num('cy', mode === 'env' ? 3.5 : 0.8);
  const hfov = 2 * Math.atan(Math.tan((fov * Math.PI) / 360) * aspect);
  const dist = num('dist', (width / 2) / Math.tan(hfov / 2));
  camera.position.set(cx, cy + num('lift', 0.6), dist);
  camera.lookAt(cx, cy, 0);
  camera.updateMatrixWorld();

  const run = (src, ...args) => { if (src) return new Function('o', 'i', 'THREE', 'scene', 'items', src)(...args); };
  items.forEach((o, i) => run(q.get('pose'), o, i, THREE, scene, items));
  if (vfx && q.get('do')) new Function('v', 'THREE', 'scene', q.get('do'))(vfx, THREE, scene);
  const T = num('t', 0), dt = 1 / 60, midAt = num('midAt', -1);
  let midDone = false, frames = 0;
  for (let t = 0; t < T - 1e-9; t += dt) {
    if (!midDone && midAt >= 0 && t >= midAt) { midDone = true; new Function('v', 'items', 'THREE', 'scene', q.get('mid') || '')(vfx, items, THREE, scene); }
    for (const o of items) if (o.update) o.update(dt, t, mode === 'env' ? camera : state);
    if (vfx) vfx.update(dt, t);
    frames++;
  }
  items.forEach((o, i) => run(q.get('late'), o, i, THREE, scene, items));
  const t0 = performance.now();
  renderer.render(scene, camera);
  if (renderer.info && renderer.info.reset) renderer.info.reset();
  renderer.render(scene, camera);
  const ms = performance.now() - t0;
  window.__info = { backend, ...renderInfo(renderer), items: items.length, simFrames: frames, twoFramesMs: Math.round(ms) };
  return window.__info;
})().catch((e) => { console.error('GALLERY FAILED: ' + (e && e.stack || e)); return { error: String(e && e.stack || e) }; });
