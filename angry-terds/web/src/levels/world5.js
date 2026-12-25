// World 5, Stormwater Bay: the water park in a storm. The wind comes in gusts, the geysers in bursts, and at the
// end of it the King sits behind a shield that comes and goes. Everything the four worlds before it taught is here.
import {
  ball, blade, boat, boulder, box, bucketHead, cowpie, drain, frame, geyser, glass, gust, hang, hurl, isle, king, ledge, level,
  on, pad, potty, ring, rollo, spit, spritz, squirt, star, stone, tnt, turd, wood,
} from './kit.js';

const ringA = boat(-0.6, 0.7, 0.7), ringB = boat(4.8, 0.9, -0.8, 1.5);
/**
 * A long-range stage: its set reaches out to x = `to`, well past the strip that an upright phone shows large.
 * `mid` is the axis its Remix is mirrored about; the bounds make room to the right; `wide` tells the camera and the tests.
 */
const far = (to) => ({ wide: true, mid: Number(((to - 1.9) / 2).toFixed(2)), bounds: { minX: -9.5, maxX: 14, maxY: 12 } });

export default [
  level('w5-1', 'Batten Down', 4, [turd, turd, spit, turd], {
    hint: 'The wind comes in gusts. Throw in the lull.',
    statics: [isle(-1.9, 4.3)],
    jets: [gust(-1.1, 3.0, 2.0, 5.0, -14)],
    blocks: [
      ...frame(wood, 1.2, 0, 1.4, 1.2),
      box(glass, 1.2, 1.6, 0.9, 0.9),
      box(wood, 3.2, 0, 0.9, 0.9),
    ],
    enemies: [potty(1.2), potty(1.2, 2.5), potty(3.2, 0.9)],
  }),
  level('w5-2', 'Crosswind', 4, [turd, spit, turd], {
    hint: 'A tailwind up high. Lob it and let it ride.',
    statics: [isle(-1.9, 0.6), isle(2.0, 4.6)],
    jets: [gust(0.8, 5.0, 4.4, 2.4, 13, 3.4, 0.6)],
    blocks: [
      box(stone, -0.9, 0, 0.9, 0.9),
      ...frame(wood, 3.4, 0, 1.6, 1.3),
      ...frame(glass, 3.4, 1.7, 1.3, 1.0),
    ],
    enemies: [potty(-0.9, 0.9), potty(3.4), potty(3.4, 1.7), spritz(3.4, 3.1)],
    pickups: [star(1.3, 5.2)],
  }),
  level('w5-3', 'Lightning Rod', 4, [turd, boulder, turd], {
    hint: 'Snap the chain. The rod does the rest.',
    statics: [isle(-1.9, 4.3), ledge(1.4, 6.5, 2.0, 0.5)],
    blocks: [
      hang(ball(stone, 1.4, 4.3, 1.1), 6.5, 8),
      box(glass, 0.8, 0, 0.4, 1.4),
      box(glass, 2.0, 0, 0.4, 1.4),
      box(wood, 1.4, 1.4, 1.8, 0.4),
      box(glass, 0.8, 1.8, 0.4, 1.2),
      box(glass, 2.0, 1.8, 0.4, 1.2),
      box(wood, 1.4, 3.0, 1.8, 0.4),
      box(wood, 3.4, 0, 0.9, 0.9),
    ],
    enemies: [potty(1.4), potty(1.4, 1.8), rollo(3.4, 0.9)],
  }),
  // From here on the bay opens up: the sets stand on islands further and further out, and there is more of them.
  level('w5-4', 'Flood Warning', 4, [turd, squirt, turd, spit, turd, turd], {
    ...far(7.4),
    hint: 'Three rocks, each further out.',
    statics: [isle(-1.9, -0.4), isle(1.0, 3.0), isle(4.6, 7.4)],
    jets: [geyser(0.3, 3.4, 1.1, 42, 3, 0.5), geyser(3.8, 3.4, 1.1, 42, 3, 0.5)],
    blocks: [
      box(wood, -1.15, 0, 0.9, 0.9),
      ...frame(wood, 2.0, 0, 1.3, 1.1),
      ...frame(wood, 5.6, 0, 1.3, 1.2),
      box(glass, 5.6, 1.6, 0.9, 0.9),
      tnt(6.9),
    ],
    enemies: [potty(-1.15, 0.9), potty(2.0), spritz(2.0, 1.5), potty(5.6), potty(5.6, 2.5)],
  }),
  level('w5-5', 'Storm Drain', 4, [turd, turd, spit, turd], {
    ...far(7.8),
    hint: 'The far pit has no door. The drain is the way in.',
    statics: [isle(-1.9, 1.6), isle(4.4, 7.8)],
    portals: [drain(0.2, 3.8, 6.3, 4.6)],
    blocks: [
      box(wood, -0.9, 0, 0.9, 0.9),
      box(stone, 1.1, 0, 0.5, 1.6),
      box(stone, 5.0, 0, 0.5, 2.0),
      box(stone, 5.0, 2.0, 1.2, 0.4),
      box(stone, 7.5, 0, 0.4, 1.4),
    ],
    enemies: [potty(-0.9, 0.9), bucketHead(5.75), spritz(6.75), potty(5.0, 2.4)],
    pickups: [star(3.0, 5.6)],
  }),
  level('w5-6', 'Weather Vane', 4, [turd, cowpie, turd, spit, turd], {
    ...far(8.4),
    hint: 'Go under the vane, or over it and far beyond.',
    statics: [isle(-1.9, 2.6), isle(5.2, 8.4)],
    rotors: [...blade(0.9, 3.9, 2.4, 1.4, 2)],
    blocks: [
      tnt(-0.9),
      ...frame(stone, 0.9, 0, 1.6, 1.0),
      box(wood, 6.0, 0, 0.9, 0.9),
      box(wood, 6.0, 0.9, 0.9, 0.9),
      ...frame(wood, 7.5, 0, 1.3, 1.2),
    ],
    enemies: [potty(0.9), rollo(0.9, 1.4), bucketHead(6.0, 1.8), potty(7.5), potty(7.5, 1.6)],
  }),
  level('w5-7', 'Life Rings', 4, [turd, spit, turd, turd, turd], {
    ...far(8.6),
    hint: 'They bob about. Lead them a little.',
    statics: [isle(1.2, 3.2), isle(6.4, 8.6)],
    movers: [ringA, ringB],
    bumpers: [ring(4.8, 4.9)],
    blocks: [
      ...frame(wood, 2.2, 0, 1.3, 1.1),
      box(glass, 2.2, 1.5, 0.8, 0.8),
      box(stone, 7.0, 0, 0.5, 1.5),
      box(wood, 7.9, 0, 0.9, 0.9),
    ],
    enemies: [on(ringA, potty), on(ringB, potty), potty(2.2), spritz(2.2, 2.3), potty(7.9, 0.9)],
  }),
  level('w5-8', 'Eye of the Storm', 4, [turd, boulder, spit, cowpie, turd], {
    ...far(9.2),
    hint: 'Headwind down low, tailwind up high.',
    statics: [isle(-1.9, 3.4), isle(5.6, 9.2)],
    jets: [gust(-0.9, 1.6, 2.0, 2.6, -15, 3, 0.55), gust(3.2, 6.0, 4.2, 2.4, 13, 3, 0.55)],
    blocks: [
      box(stone, 0.6, 0, 0.5, 1.6),
      box(stone, 2.8, 0, 0.5, 1.6),
      box(wood, 1.7, 1.6, 2.7, 0.4),
      ...frame(stone, 6.6, 0, 1.4, 1.3),
      ...frame(wood, 6.6, 1.7, 1.3, 1.1),
      box(wood, 8.4, 0, 0.9, 0.9),
      tnt(8.4, 0.9),
    ],
    enemies: [potty(1.3), bucketHead(1.7, 2.0), potty(6.6), potty(6.6, 1.7), rollo(6.6, 3.2), spritz(8.4, 1.7)],
  }),
  level('w5-9', 'High Tide', 4, [turd, hurl, turd, spit, turd, cowpie], {
    ...far(9.2),
    hint: 'Plungers and geysers are stepping stones.',
    statics: [isle(-1.9, 0.4), isle(2.4, 4.8), isle(6.8, 9.2), ledge(-0.6, 4.2, 1.3, 0.4)],
    bumpers: [pad(-0.8), pad(3.15)],
    jets: [geyser(1.4, 3.0, 1.1, 42, 3.4, 0.5), geyser(5.8, 3.4, 1.1, 42, 3.4, 0.5)],
    blocks: [
      box(wood, 4.3, 0, 0.8, 0.9),
      box(stone, 7.4, 0, 0.5, 1.8),
      box(stone, 7.4, 1.8, 1.2, 0.4),
    ],
    enemies: [potty(-0.6, 4.6), potty(4.3, 0.9), spritz(7.4, 2.2), potty(8.4)],
    pickups: [star(5.8, 5.4)],
  }),
  level('w5-10', 'The Storm King', 4, [turd, cowpie, turd, boulder, turd, spit, cowpie], {
    ...far(9.4),
    hint: 'Nothing gets through his shield. Sink his throne.',
    statics: [isle(-1.9, 2.2), isle(4.4, 6.0), isle(8.0, 9.4), ledge(7.0, 6.9, 2.0, 0.5)],
    jets: [gust(3.3, 3.2, 1.8, 4.4, -12, 3.6, 0.45)],
    blocks: [
      ...frame(wood, 0.2, 0, 1.3, 1.1),
      tnt(1.55),
      tnt(4.95),
      box(stone, 7.0, 0, 3.2, 0.4),
      hang(ball(stone, 7.0, 4.6, 1.1), 6.9, 8),
      tnt(9.0),
    ],
    enemies: [king('shield')(7.0, 0.4), potty(0.2), bucketHead(0.2, 1.5)],
  }),
];
