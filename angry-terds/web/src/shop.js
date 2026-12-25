// What the Workshop keeps between visits: the build being worked on, the game that proved it, and the codes that
// were opened last. Kept apart from the main save so that a mistake here can never cost anyone their stars.
import { emptyBuild, problems, wellFormed } from './levels/custom.js';
import { validTape } from './sim/replay.js';

const KEY = 'angry-terds-shop-v1';

/** { build, proof }: what was left on the bench, or an empty build. Anything odd in storage is dropped. */
export function loadShop() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && wellFormed(raw.build)) {
      const proof = raw.proof && validTape(raw.proof.tape) && Number.isInteger(raw.proof.score) ? { score: raw.proof.score, tape: raw.proof.tape } : null;
      return { build: raw.build, proof: proof && !problems(raw.build).length ? proof : null, name: typeof raw.name === 'string' ? raw.name.slice(0, 28) : '' };
    }
  } catch (e) { /* no storage here, or not ours */ }
  return { build: emptyBuild(), proof: null, name: '' };
}

export function storeShop(shop) {
  try { localStorage.setItem(KEY, JSON.stringify({ build: shop.build, proof: shop.proof, name: shop.name })); } catch (e) { /* private mode, a full disk: the bench is simply not kept */ }
}
