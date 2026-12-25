// World 3, Sludge Fair: wheels, moving targets, chains; then turnstiles, fountains, mirrors, a train and more drains.
import {
  blade, boat, box, bucketHead, cowpie, drain, king, frame, geyser, glass, hang, hurl, isle, ledge, level, lift, on, potty,
  ring, rollo, spare, spit, spritz, star, stone, tnt, turd, wheel, wood,
} from './kit.js';

const bigWheel = wheel(1.3, 3.5, 2.05, 0.24, [0, 2, 4]);
const smallWheel = wheel(2.1, 2.9, 1.6, -0.3, [1, 4]);
const duckA = lift(1.2, 1.7, 1.6, 0, 0.6, 0), duckB = lift(1.2, 3.3, 1.6, 0, 0.45, Math.PI);
const liftB = lift(2.9, 3.0, 0, 1.6, 0.6, Math.PI, 1.1);
const duckC = boat(-1.0, 0.25, 0.8, 0, 1.2), duckD = boat(0.9, 0.25, 0.8, 0, 1.2);
const cars = [-0.75, 0.75, 2.25].map((x) => lift(x, 1.7, 0.55, 0, 0.8, 0, 1.25));
const stand = lift(1.2, 2.3, 0, 0.55, 0.7, 0, 2.0);

export default [
  level('w3-1', 'The Big Wheel', 2, [turd, turd, spit, turd, turd], {
    hint: 'Wait for the basket, then throw.',
    statics: [isle(-1.7, 4.3)],
    ...bigWheel,
    blocks: [
      tnt(1.3, 0),
      box(wood, -0.9, 0, 0.5, 0.5),
      box(wood, 3.7, 0, 0.5, 0.5),
    ],
    enemies: [...bigWheel.enemies],
  }),
  level('w3-2', 'Shooting Gallery', 2, [turd, spit, turd, hurl, turd], {
    hint: 'Moving targets. Lead them a little.',
    statics: [isle(-1.9, 4.3), ledge(1.2, 5.9, 4.6, 0.6)],
    movers: [duckA, duckB],
    blocks: [
      box(wood, -1.5, 0, 0.5, 0.9),
      box(wood, 3.9, 0, 0.5, 0.9),
      box(wood, 0.8, 0, 0.8, 0.5),
      box(wood, 1.6, 0, 0.8, 0.5),
    ],
    enemies: [on(duckA, potty), on(duckB, potty), rollo(1.2, 0.5), hang(potty(1.2, 4.6), 5.95, 0)],
  }),
  level('w3-3', 'Boom Boxes', 2, [turd, hurl, turd, turd], {
    hint: 'Puke: tap to drop an acid cloud that eats wood.',
    statics: [isle(-1.9, 1.0), isle(2.0, 4.3)],
    movers: [liftB],
    blocks: [
      box(stone, -1.5, 0, 0.4, 1.4),
      tnt(-0.25),
      box(stone, 0.5, 0, 0.4, 1.4),
      box(wood, -0.5, 1.4, 2.6, 0.4),
      ...frame(glass, -0.5, 1.8, 1.4, 1.2),
      box(wood, -0.5, 3.4, 0.8, 0.8),
      tnt(2.6),
      box(wood, 3.9, 0, 0.8, 0.8),
    ],
    enemies: [spritz(-1.0), potty(-0.5, 1.8), on(liftB, potty), rollo(3.9, 0.8)],
  }),
  level('w3-4', 'Last Ride', 2, [turd, spit, turd, hurl, turd], {
    hint: 'Break a chain and see what lands where.',
    statics: [isle(-1.9, 4.3), ledge(-0.9, 5.4, 1.8, 0.6)],
    ...smallWheel,
    blocks: [
      hang(box(stone, -0.9, 3.2, 0.9, 0.9), 5.4, 2.4),
      box(wood, -1.5, 0, 0.4, 1.3),
      box(wood, -0.3, 0, 0.4, 1.3),
      box(wood, -0.9, 1.3, 1.6, 0.4),
      tnt(2.1, 0, 0.7),
    ],
    enemies: [...smallWheel.enemies, potty(-0.9), potty(-0.9, 1.7)],
  }),
  level('w3-5', 'Revolving Door', 2, [turd, spit, turd, turd, turd], {
    hint: 'Wait for the gap. Or let the blades do the work.',
    statics: [isle(-1.9, 4.3)],
    rotors: blade(-0.3, 2.7, 2.6, 1.3),
    blocks: [
      box(wood, -1.4, 0, 0.5, 0.9),
      ...frame(wood, 2.8, 0, 1.7, 1.3),
      ...frame(wood, 2.8, 1.7, 1.4, 1.2),
      box(wood, 2.8, 3.3, 0.8, 0.8),
    ],
    enemies: [potty(-0.3), bucketHead(2.8, 1.7), potty(2.8, 4.1)],
    pickups: [star(-0.2, 4.7)],
  }),
  level('w3-6', 'Duck Pond', 2, [turd, spit, turd, hurl, turd], {
    hint: 'The fountains come and go. Time them.',
    statics: [isle(2.6, 4.4)],
    movers: [duckC, duckD],
    jets: [geyser(-0.05, 5.0, 0.7, 46, 3, 0.55), geyser(1.95, 5.0, 0.7, 46, 3, 0.55)],
    blocks: [
      ...frame(wood, 3.5, 0, 1.3, 1.3),
      box(wood, 3.5, 1.7, 0.8, 0.8),
    ],
    enemies: [on(duckC, potty), on(duckD, potty), potty(3.5), rollo(3.5, 2.5)],
    pickups: [spare(0.95, 4.4)],
  }),
  level('w3-7', 'Hall of Mirrors', 2, [turd, turd, spit, turd, turd], {
    hint: 'Everything comes back at you here. Use it.',
    statics: [isle(-1.9, 4.4)],
    bumpers: [ring(-1.1, 4.4, 1.0), ring(1.3, 5.5, 1.1), ring(3.8, 4.2, 1.1)],
    blocks: [
      box(stone, -0.3, 0, 0.5, 1.2),
      box(stone, 1.3, 0, 0.5, 1.2),
      box(stone, 2.9, 0, 0.5, 1.2),
    ],
    enemies: [potty(0.5), potty(2.1), potty(3.8)],
    pickups: [star(2.5, 3.2)],
  }),
  level('w3-8', 'Ghost Train', 2, [turd, spit, turd, hurl, turd], {
    hint: 'All aboard. TNT on the line.',
    statics: [isle(-1.9, 4.3), ledge(0.75, 5.9, 2.6, 0.6)],
    movers: cars,
    blocks: [
      hang(box(stone, 0.75, 3.7, 0.9, 0.9), 5.9, 2.4),
      tnt(-0.75),
      tnt(2.25),
      box(wood, 3.8, 0, 0.8, 0.9),
    ],
    enemies: [on(cars[0], potty), on(cars[1], bucketHead), on(cars[2], potty)],
  }),
  level('w3-9', "Plumber's Nightmare", 2, [turd, hurl, turd, spit, turd], {
    hint: 'Two pairs of drains. Purple to purple, gold to gold.',
    statics: [isle(-1.9, 1.1), isle(2.0, 4.4)],
    portals: [drain(-0.7, 3.0, 3.0, 6.0), drain(1.55, 3.2, -1.2, 5.6)],
    blocks: [
      box(wood, -1.4, 0, 0.8, 0.9),
      ...frame(wood, 0.2, 0, 1.2, 1.2),
      box(stone, 2.4, 0, 0.5, 1.3),
      box(stone, 4.0, 0, 0.5, 1.3),
      box(wood, 3.2, 1.3, 2.2, 0.4),
      tnt(3.2, 1.7),
    ],
    enemies: [potty(-1.4, 0.9), potty(0.2), potty(3.2), rollo(3.2, 2.5)],
    pickups: [star(1.0, 5.2)],
  }),
  level('w3-10', 'The Ringmaster', 2, [turd, cowpie, turd, spit, turd, cowpie, turd], {
    hint: 'He bats terds away. A boosted poop goes through.',
    statics: [isle(-1.9, 4.3)],
    movers: [stand],
    decor: [{ name: 'banner', x: -1.55, y: 3.8, h: 2.0 }, { name: 'banner', x: 3.95, y: 3.8, h: 2.0 }],
    blocks: [
      // the powder is stacked up to where his swing comes down
      box(wood, 0.7, 0, 0.8, 0.5),
      box(wood, 1.7, 0, 0.8, 0.5),
      tnt(0.7, 0.5),
      tnt(1.7, 0.5),
      box(wood, -1.2, 0, 0.9, 1.2),
      box(wood, 3.6, 0, 0.9, 1.2),
    ],
    enemies: [on(stand, king('throw')), potty(-1.2, 1.2), bucketHead(3.6, 1.2)],
  }),
];
