// All 50 levels in their three versions. The layouts live in world1.js to world5.js and are made by hand with kit.js;
// star scores and test solutions are found by `node tools/solve.mjs --search` and stored in solved.js.
import world1 from './world1.js';
import world2 from './world2.js';
import world3 from './world3.js';
import world4 from './world4.js';
import world5 from './world5.js';
import { SOLVED } from './solved.js';
import { MODES, variant } from './variants.js';

export { EDGE } from './kit.js';
export { MODES, TWISTS } from './variants.js';
export const WORLD_NAMES = ['Flush Falls', 'Porcelain Peak', 'Sludge Fair', 'Mount Flushmore', 'Stormwater Bay'];
/** The map shows five levels to a page: two pages per world. */
export const PAGE = 5;
export const PAGE_NAMES = ['Flush Falls', 'The Deep End', 'Porcelain Peak', 'Brain Freeze', 'Sludge Fair', 'The Night Shift', 'Mount Flushmore', 'The Hot Seat', 'Stormwater Bay', 'Eye of the Storm'];

const LAYOUTS = [...world1, ...world2, ...world3, ...world4, ...world5];
const finish = (stage) => ({ ...stage, ...(SOLVED[stage.id] ?? { stars: [0, 0], solution: [] }) });

/** STAGES[mode][index]: 0 the originals, 1 the Remixes, 2 the Twists. */
export const STAGES = MODES.map((_, mode) => LAYOUTS.map((layout, index) => finish(variant(layout, index, mode))));
export const LEVELS = STAGES[0];
