// Renderer boot: three.js WebGPURenderer on WebGPU when the device really has it, otherwise its WebGL2 backend.
// A failed WebGPU init gets a fresh canvas, because a canvas that handed out a 'webgpu' context cannot give WebGL2.
import * as THREE from 'three/webgpu';

const withTimeout = (promise, ms) => Promise.race([
  promise, new Promise((resolve) => setTimeout(() => resolve(null), ms))
]);

async function webgpuUsable() {
  try {
    if (typeof navigator === 'undefined' || !navigator.gpu) return false;
    const adapter = await withTimeout(navigator.gpu.requestAdapter(), 2500);
    return !!adapter;
  } catch (e) {
    return false;
  }
}

function makeCanvas(container) {
  const canvas = document.createElement('canvas');
  canvas.className = 'stage-canvas';
  canvas.setAttribute('aria-label', 'Angry Terds play field');
  container.appendChild(canvas);
  return canvas;
}

async function tryInit(container, forceWebGL) {
  const canvas = makeCanvas(container);
  try {
    const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, alpha: false, forceWebGL, powerPreference: 'high-performance' });
    await renderer.init();
    return renderer;
  } catch (e) {
    canvas.remove();
    throw e;
  }
}

// prefer: 'auto' | 'webgpu' | 'webgl'. toneMapped: false for the sprite art, whose colours must stay as painted.
export async function createRenderer(container, { prefer = 'auto', toneMapped = true } = {}) {
  let forceWebGL = prefer === 'webgl';
  if (!forceWebGL && !(await webgpuUsable())) forceWebGL = true;
  let renderer;
  let fellBack = false;
  try {
    renderer = await tryInit(container, forceWebGL);
  } catch (e) {
    if (forceWebGL) throw e;
    fellBack = true;
    renderer = await tryInit(container, true);
  }
  const backend = renderer.backend && renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl2';
  renderer.toneMapping = toneMapped ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  return { renderer, canvas: renderer.domElement, backend, fellBack };
}

// Quality tiers: 0 low, 1 medium, 2 high. Decorative effects degrade first, readability never.
export const TIERS = [
  { dpr: 1.0, shadow: 0, particles: 0.45, deco: 0.4 },
  { dpr: 1.5, shadow: 1024, particles: 0.75, deco: 0.75 },
  { dpr: 2.0, shadow: 2048, particles: 1.0, deco: 1.0 }
];

export function applyTier(renderer, tier, width, height) {
  const q = TIERS[tier] || TIERS[1];
  const dpr = Math.min(typeof devicePixelRatio === 'number' ? devicePixelRatio : 1, q.dpr);
  renderer.setPixelRatio(dpr);
  renderer.setSize(width, height, false);
  renderer.shadowMap.enabled = q.shadow > 0;
  return q;
}

export function renderInfo(renderer) {
  const r = renderer.info && renderer.info.render ? renderer.info.render : {};
  return { drawCalls: r.drawCalls != null ? r.drawCalls : (r.calls || 0), triangles: r.triangles || 0 };
}
