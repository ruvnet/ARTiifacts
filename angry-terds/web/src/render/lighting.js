// Shared light rig so the gallery and the game light the cast the same way.
// Glossy toy look: warm key from the upper left front, cool rim from behind, bright sky fill. One preset per world.
import * as THREE from 'three/webgpu';

// 4 Stormwater Bay: the lagoon under a slate sky, cold key light, a pale rim from the breaks in the cloud
const STORM = { sky: 0xaab8d0, ground: 0x4f7f96, hemi: 1.15, key: 0xdfe8ff, keyI: 2.1, rim: 0xc6e2ff, rimI: 1.2, exposure: 1.0 };
const PRESETS = [
  // 0 Flush Falls: tropical noon over a turquoise lagoon
  { sky: 0xe4f8ff, ground: 0x58c9c2, hemi: 1.3, key: 0xfff1d0, keyI: 2.7, rim: 0x9ee9ff, rimI: 1.0, exposure: 1.04 },
  // 1 Porcelain Peak: pink and gold sunset on snow, cold blue bounce
  { sky: 0xffd9e4, ground: 0xa9c4ee, hemi: 1.25, key: 0xffd7a6, keyI: 2.5, rim: 0xb7c8ff, rimI: 1.1, exposure: 1.02 },
  // 2 Sludge Fair: purple night under string lights, glowing teal water
  { sky: 0xb7a6ff, ground: 0x2fb7a0, hemi: 1.05, key: 0xffd9a8, keyI: 2.4, rim: 0x7dffcf, rimI: 1.35, exposure: 1.06 },
  // 3 Mount Flushmore: orange dusk with lava light from below
  { sky: 0xffc59a, ground: 0xff6a2a, hemi: 1.1, key: 0xffe2b8, keyI: 2.5, rim: 0xff8a4a, rimI: 1.3, exposure: 1.03 }
];

export function createLighting(scene, theme = 0) {
  const p = theme === 4 ? STORM : PRESETS[theme] || PRESETS[0];
  const hemi = new THREE.HemisphereLight(p.sky, p.ground, p.hemi);
  const key = new THREE.DirectionalLight(p.key, p.keyI);
  key.position.set(-6, 14, 12);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.03;
  key.shadow.radius = 3;
  const rim = new THREE.DirectionalLight(p.rim, p.rimI);
  rim.position.set(8, 6, -10);
  scene.add(hemi, key, key.target, rim);

  return {
    hemi, key, rim, preset: p,
    // Fit the shadow frustum to the play area (world XY bounds), with the light following its center.
    setBounds(minX, maxX, maxY) {
      const cx = (minX + maxX) / 2;
      const half = (maxX - minX) / 2 + 2;
      key.position.set(cx - 6, 14, 12);
      key.target.position.set(cx, 1, 0);
      const cam = key.shadow.camera;
      cam.left = -half; cam.right = half; cam.top = Math.max(8, maxY * 0.7); cam.bottom = -6;
      cam.near = 1; cam.far = 50;
      cam.updateProjectionMatrix();
      key.target.updateMatrixWorld();
    },
    setShadowSize(size) {
      key.castShadow = size > 0;
      if (size > 0 && key.shadow.mapSize.x !== size) {
        key.shadow.mapSize.set(size, size);
        if (key.shadow.map) { key.shadow.map.dispose(); key.shadow.map = null; }
      }
    },
    dispose() { scene.remove(hemi, key, key.target, rim); }
  };
}
