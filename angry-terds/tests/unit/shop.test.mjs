// What the Workshop keeps between visits (ADR-024): only what it would also take from a stranger.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadShop, storeShop } from '../../web/src/shop.js';
import { TYPE, emptyBuild, problems, wellFormed } from '../../web/src/levels/custom.js';

const KEY = 'angry-terds-shop-v1';
/** A stand-in for the browser's storage. */
function storage(start = {}) {
  const kept = new Map(Object.entries(start));
  globalThis.localStorage = { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => { kept.set(k, String(v)); }, removeItem: (k) => { kept.delete(k); } };
  return kept;
}
const GOOD = { world: 1, ground: 0, twist: 0, ammo: [0, 0, 1], pieces: [{ t: TYPE.crate, x: 0.9, y: 0, v: 1 }, { t: TYPE.potty, x: 0.9, y: 0.9, v: 0 }] };
const TAPE = [{ f: 60, k: 0, a: 3491, p: 6000, t: -1 }];

test('with no storage at all the bench is empty and nothing throws', () => {
  delete globalThis.localStorage;
  const shop = loadShop();
  assert.deepEqual(shop, { build: emptyBuild(), proof: null, name: '' });
  assert.doesNotThrow(() => storeShop({ build: GOOD, proof: null, name: 'x' }));
  globalThis.localStorage = { getItem() { throw new Error('private mode'); }, setItem() { throw new Error('full'); } };
  assert.deepEqual(loadShop().build, emptyBuild());
  assert.doesNotThrow(() => storeShop({ build: GOOD, proof: null, name: 'x' }));
});

test('a build, its proof and its name come back as they were kept', () => {
  const kept = storage();
  assert.ok(wellFormed(GOOD) && problems(GOOD).length === 0);
  storeShop({ build: GOOD, proof: { score: 12345, tape: TAPE }, name: 'Wobbly Tower' });
  assert.deepEqual([...kept.keys()], [KEY], 'its own key, apart from the save with the stars');
  assert.deepEqual(loadShop(), { build: GOOD, proof: { score: 12345, tape: TAPE }, name: 'Wobbly Tower' });
});

test('anything odd in storage is dropped, piece by piece', () => {
  const load = (value) => { storage({ [KEY]: typeof value === 'string' ? value : JSON.stringify(value) }); return loadShop(); };
  for (const junk of ['', 'not json', '[]', '42', 'null', '{"build":null}', { build: { ...GOOD, world: 99 } }, { build: { ...GOOD, ammo: [] } }, { build: { ...GOOD, pieces: [{ t: 999, x: 0, y: 0, v: 0 }] } },
    { build: { ...GOOD, pieces: 'many' } }]) {
    assert.deepEqual(load(junk), { build: emptyBuild(), proof: null, name: '' }, JSON.stringify(junk).slice(0, 60));
  }
  // a good build with a bad proof keeps the build
  for (const proof of [7, 'won', {}, { score: 1.5, tape: TAPE }, { score: '9', tape: TAPE }, { score: 9, tape: [{ f: -1, k: 0, a: 0, p: 0, t: -1 }] }, { score: 9, tape: 'x' }, { score: 9, tape: Array(99).fill(TAPE[0]) }]) {
    const shop = load({ build: GOOD, proof, name: 'x' });
    assert.deepEqual(shop.build, GOOD); assert.equal(shop.proof, null, JSON.stringify(proof).slice(0, 60));
  }
  // a proof does not outlive a build that no longer stands by the rules
  const floating = { ...GOOD, pieces: [{ t: TYPE.potty, x: 0.9, y: 3, v: 0 }] };
  assert.ok(wellFormed(floating) && problems(floating).length > 0);
  assert.equal(load({ build: floating, proof: { score: 9, tape: TAPE }, name: '' }).proof, null);
  // names are cut, and anything that is not text is no name
  assert.equal(load({ build: GOOD, name: 'n'.repeat(500) }).name.length, 28);
  assert.equal(load({ build: GOOD, name: { a: 1 } }).name, '');
  // what is kept beside build, proof and name is not carried along
  assert.deepEqual(Object.keys(load({ build: GOOD, extra: 'x', __proto__: { y: 1 } })).sort(), ['build', 'name', 'proof']);
});
