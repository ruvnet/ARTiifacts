# ADR-019: A small page that loads its files in groups, behind an animated loading screen

## Status
Accepted. Supersedes the single-file rule of ADR-004 for the shipped page; `--single` still builds one file. The CDN
part of ADR-003 no longer applies: three.js travels with the game.

## Date
2026-12-25

## Context
The player asked for faster loading with a loading window and animation. The page was one 8.6 MB HTML file: every world,
every tune and the physics core inlined as base64, plus 3.9 MB of three.js from a CDN. Nothing could be painted or
started until all of it had arrived. Measured with `tools/load-time.mjs` (gzip, 9 Mbit/s, 85 ms, processor slowed four
times): 7.1 s of empty screen, PLAY after 8.6 to 9.0 s, 6.4 MB moved. On slow 4G: 34 s empty, PLAY after 36 s.

## Decision
- **Small page first.** `index.html` (175 KB) holds the markup, styles, fonts, the loading screen with its four pictures and
  `web/boot.js`, which starts every other download before the first script has arrived.
- **Groups.** `tools/build.mjs` sorts the files: `start` (physics core, title, effects) and one group per world, worked out
  from the level data. PLAY needs `start` only. Then come the world of the next level, the sounds, and the other worlds.
- **Smaller parts.** three.js is cut to the 42 names the game uses and minified (3.9 MB to 0.8 MB). The physics core is
  built for size: 29% smaller, compiles faster, the same results on all 15 stored solutions and the same time per step.
  Five sprites nobody draws are no longer shipped.
- **In parallel.** The core compiles while it downloads, the graphics device starts and the pictures are decoded at the
  same time. While the title is up the next world's sprites go to the graphics card one per frame.
- **The loading screen.** A terd rides the end of a filling pipe toward a toilet that panics as it gets close, dives in,
  and the screen clears from there. The bar follows bytes. Scripts give no byte count, so they are estimated until they
  arrive. The bar never runs backwards. Movement is CSS transforms, so it goes on while the processor is busy.
- **The loading window.** The same card over the dimmed game when a level needs a world that is not here yet, and for the
  first frames of a world. A file that fails is asked for three times, then the window offers "Try again".

## Consequences
- Same test, after: first paint 0.4 s, PLAY after about 3.0 s, 1.5 MB. Slow 4G: 0.9 s and 7.5 to 8 s, 1.2 MB.
- 113 files instead of one. A later update only sends the files that changed.
- A sprite missing from its group shows up as a console error, and `tests/visual/loading.mjs` enters every world that way.
- The numbers come from an emulated phone. The real host's compression, caching and distance are not known here.

## Alternatives considered
- Only a loading screen on the old file: it could not even be drawn before 8.6 MB had arrived in order.
- One binary pack per group: fewer requests, but one changed sprite resends the pack, and nobody can look inside.
- Fetching the scripts for an exact bar and starting them from memory: a second download if the browser does not cache.
