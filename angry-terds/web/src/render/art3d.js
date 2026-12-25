// The procedural 3D art, behind the same interface as the sprite art (see art.js).
import { createEnvironment as env } from './world.js';
import { createSnowEnvironment, createVolcanoEnvironment, createExtraStatic } from './world-extra.js';
import * as THREE from 'three/webgpu';
import { createStatic as stat } from './world.js';

export { createAnimal, createTerd } from './creatures.js';
import { createEnemy as foe } from './foes.js';
export const createEnemy = (kind) => foe(kind === 5 ? 0 : kind);
export { createBlock } from './world.js';
// The set pieces only exist as sprites; the 3D art plays the same levels without drawing them.
const nothing = () => ({ group: new THREE.Group(), mesh: new THREE.Group(), turn() {}, angle() { return 0; }, span() {}, twang() {}, pass() {}, point() {}, look() {}, at() { return [0, 0]; }, update() {}, dispose() {} });
export const createTitleScene = () => null;
export const createBossFx = () => null;
export const createWheel = nothing, createChain = nothing, createCable = nothing, createDecor = nothing, createGeyser = nothing, createWind = nothing, createDrain = nothing, createPickup = nothing, createDark = nothing;
export const ART = { flat: false, toneMapped: true };
// the 3D models know four worlds: the storm world is shown as the lagoon it is a storm over
export const createEnvironment = (theme, bounds) => (theme === 1 ? createSnowEnvironment(bounds) : theme === 3 ? createVolcanoEnvironment(bounds) : env(theme > 3 ? 0 : theme, bounds));
export const createStatic = (w, h, theme) => (theme === 1 || theme === 3 ? createExtraStatic(w, h, theme) : stat(w, h, theme > 3 ? 0 : theme));
