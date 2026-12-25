// Dev-only smoke test of the face kit: one blob per expression.
import { THREE, G, PAL, clay, gloss, mesh, part, fuse, glossVC, makeFace, EXPR, shade } from './kit.js';
const NAMES = Object.keys(EXPR);
export function createDemo(i) {
  const group = new THREE.Group();
  const col = [PAL.turd, PAL.soap, PAL.hurl, PAL.mustard, PAL.porcelain, PAL.spit, PAL.cat, PAL.hippo, PAL.elephant][i % 9];
  const body = fuse([part(G.sphere(0.5, 28, 20), col, { y: 0.5, sy: 0.92 }), part(G.sphere(0.2, 14, 10), shade(col, -0.25), { y: 1.0, x: 0.05, sy: 0.7 })], glossVC);
  group.add(body);
  const face = makeFace({ eyeR: 0.13, gap: 0.33, lidColor: col, expression: NAMES[i % NAMES.length] });
  face.group.position.set(0, 0.6, 0.46);
  group.add(face.group);
  return { group, face, update(dt, t) { face.update(dt, t); } };
}
