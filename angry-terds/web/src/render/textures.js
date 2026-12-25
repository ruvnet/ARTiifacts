// Decodes the inlined sprite images once and hands out three.js textures for them.
import * as THREE from 'three/webgpu';
import { URLS } from '../assets.js';

const images = new Map();
const textures = new Map();

/** Decodes every sprite before the first frame, so nothing pops in later. */
export async function preloadImages(names) {
  await Promise.all(names.map(async (name) => {
    if (images.has(name)) return;
    const img = new Image();
    img.decoding = 'async';
    img.src = URLS[name];
    try { await img.decode(); }
    catch (e) { await new Promise((resolve, reject) => { if (img.complete && img.naturalWidth) resolve(); else { img.onload = resolve; img.onerror = () => reject(new Error('sprite failed to decode: ' + name)); } }); }
    images.set(name, img);
  }));
}

/** Which of these sprites are decoded and can be drawn. */
export const hasImages = (names) => names.every((n) => images.has(n));

function make(name, wrapS, wrapT) {
  // drawing with a sprite of a world that was never loaded is a mistake in the loading groups (tools/build.mjs)
  if (!images.has(name)) console.error('sprite not loaded: ' + name);
  const t = new THREE.Texture(images.get(name));
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = wrapS; t.wrapT = wrapT;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** A shared, clamped texture for a sprite. */
export function tex(name) {
  let t = textures.get(name);
  if (!t) { t = make(name, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping); textures.set(name, t); }
  return t;
}

/** A texture of its own (own offset and repeat) for scrolling or tiling surfaces. mirror: 'x' | 'xy'. Dispose it yourself. */
export function ownTex(name, mirror = 'x') {
  return make(name, THREE.MirroredRepeatWrapping, mirror === 'xy' ? THREE.MirroredRepeatWrapping : THREE.ClampToEdgeWrapping);
}

/** A soft round white dot, shared: contact shadows, glows, snow, embers. */
let dot = null;
export function softDot() {
  if (dot) return dot;
  const n = 32, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const a = Math.max(0, 1 - Math.hypot((x + 0.5) / n - 0.5, (y + 0.5) / n - 0.5) * 2);
    data.set([255, 255, 255, Math.round(255 * a * a * (3 - 2 * a))], (y * n + x) * 4);
  }
  dot = new THREE.DataTexture(data, n, n);
  dot.colorSpace = THREE.SRGBColorSpace; dot.magFilter = THREE.LinearFilter; dot.minFilter = THREE.LinearFilter; dot.needsUpdate = true;
  return dot;
}
