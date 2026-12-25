// Makes the background painting itself move: palms sway, flags flutter, smoke rolls, water ripples. The painting is
// drawn on a grid and only the texture coordinates of the grid points inside a few regions shift by a few pixels,
// fading to nothing at the edge of each region, so there is no seam and no extra picture to download.
import * as THREE from 'three/webgpu';
import { WARPS, TITLE_WARP, warpAt } from './warpfield.js';

const COLS = 46, ROWS = 58;

/** The grid the painting is drawn on. update() writes the texture coordinates for a plateMapping result. */
export function createWarp(theme, plateW, plateH, { still = false } = {}) {
  const regions = theme === 'title' ? TITLE_WARP : WARPS[theme] || [];
  const geometry = new THREE.PlaneGeometry(1, 1, COLS, ROWS);
  const uv = geometry.attributes.uv, base = Float32Array.from(uv.array);
  uv.setUsage(THREE.DynamicDrawUsage);
  const off = { x: 0, y: 0 };
  let every = 1, frame = 0;
  return {
    geometry,
    setQuality(tier) { every = tier === 0 ? 2 : 1; },
    update(t, map) {
      const move = !still && frame++ % every === 0;
      const a = uv.array;
      if (!move && !still && frame > 2) {                                   // between warp frames only follow the camera
        for (let i = 0; i < a.length; i += 2) {
          a[i] += map.offsetX + map.repeatX * base[i] - (this.ox + this.rx * base[i]);
          a[i + 1] += map.offsetY + map.repeatY * base[i + 1] - (this.oy + this.ry * base[i + 1]);
        }
      } else {
        for (let i = 0; i < a.length; i += 2) {
          const u = map.offsetX + map.repeatX * base[i], v = map.offsetY + map.repeatY * base[i + 1];
          if (still) { a[i] = u; a[i + 1] = v; continue; }
          const m = u - 2 * Math.floor(u / 2), flip = m > 1;                 // the painting repeats mirrored
          warpAt(regions, (flip ? 2 - m : m) * plateW, (1 - v) * plateH, t, off);
          a[i] = u + ((flip ? -1 : 1) * off.x) / plateW; a[i + 1] = v - off.y / plateH;
        }
      }
      this.ox = map.offsetX; this.rx = map.repeatX; this.oy = map.offsetY; this.ry = map.repeatY;
      uv.needsUpdate = true;
    },
    ox: 0, rx: 1, oy: 0, ry: 1,
    dispose() { geometry.dispose(); }
  };
}
