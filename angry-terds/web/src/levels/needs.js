// Which groups of pictures a stage needs. tools/build.mjs sorts the sprites into these groups; the game asks for a
// stage's groups before it starts. What a world's own scenery draws (its cable car, its big wheel) is in the world's group.
import { ENEMY } from '../sim/constants.js';

export function needs(stage) {
  const groups = new Set(['w' + stage.world]), has = (list, test = () => true) => (stage[list] ?? []).some(test);
  for (const kind of stage.ammo) groups.add('k' + kind);
  for (const p of stage.pickups ?? []) if (p.k === 'terd') groups.add('k' + p.kind);
  const pieces = [...stage.blocks, ...stage.enemies];
  if (has('bumpers') || has('movers') || has('rotors') || has('jets') || has('portals') || pieces.some((p) => p.tie) || stage.enemies.some((e) => e.k === ENEMY.bucket || e.boss)) groups.add('gear');   // a King's plunger and his guards' buckets are gear too
  if (has('decor') || stage.enemies.some((e) => e.k === ENEMY.toilet)) groups.add('castle');
  return [...groups];
}
