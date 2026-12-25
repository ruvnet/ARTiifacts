# ADR-013: Sprite art cut from the supplied reference paintings

## Status
Accepted. Supersedes ADR-009 (procedural-only assets) for the shipped build.

## Date
2026-12-25

## Context
The first two art passes were procedural 3D models. The direction then changed twice: "use this image style" with six
reference paintings, then "use sprites and exact style". Procedural geometry cannot reach a painted look. The paintings
themselves contain everything the game shows: four throwers, toilets, a Toilet King, four terds, blocks, four
worlds, a title screen, buttons and tray tiles.

## Decision
- The shipped art is 2D sprites cut from the six reference paintings in `docs/style/`, drawn as textured quads by
  three.js (WebGPU or WebGL2) with no lighting and no tone mapping, so colours stay as painted.
- The cutting is scripted and repeatable (`tools/sprites/`): `matte.py` (subject mattes with rembg / IS-Net),
  `plates.py` (LaMa inpainting removes HUD, characters, projectiles, aim dots and gameplay structures from each scene),
  `build_assets.py` (edge clean-up, colour bleed, tiles found by colour, nine-slice block faces, manifest with anchors).
- Sprites are inlined in the page as WebP data URIs through a virtual module (`terd-assets`).
- The render interface from `docs/CONTRACT.md` is unchanged. `render/art.js` exports the sprite implementation;
  `node tools/build.mjs --art 3d` swaps in the procedural models (`render/art3d.js`).
- Title and level map are DOM layers made of the same paintings; the 3D canvas renders only during play.
- Things the paintings do not contain are derived from them, never drawn from scratch: Rollo (the title's toilet paper
  roll with a toilet's face), the explosive crate (the painted crate, tinted, same face), Dung and Pie (the painted
  poop, recoloured), the King's pedestal (a common toilet's foot, scaled), crack overlays and block bevels (code).
- Not used: the two riders on the map painting. They are Angry Birds characters; nothing from that region is cut.

## Alternatives considered
- Keep procedural 3D and add outlines and gradients: cannot match a painting.
- Generate new sprites with an image model: no such tool in this environment, and style drift between sprites.
- Use each painting whole as a level backdrop: the paintings are 9 world units wide at character scale, the levels 15.

## Consequences
Good: the game looks like the references; 18 to 26 draw calls and about 1,500 triangles per frame; page 3.8 MB.
Bad: one painted pose per thrower, so motion is squash, lean and hop rather than frame animation; small sprites
(blocks are 24 to 100 pixels in the source) soften on large screens; inpainted areas of the plates are softer than
painted ones; the cutting tools need Python with torch (CPU), rembg and LaMa and are not part of `npm test`.

## Verification
Contact sheet of all sprites (`artifacts/art/sprites-sheet.png`), captures of all four worlds on WebGL2 and WebGPU,
unit tests for the layout maths (`tests/unit/layout2d.test.mjs`).

Evidence: see `artifacts/final-evidence.md`.
