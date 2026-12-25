# ADR-014: Cutout puppets, painted effects and living backgrounds

## Status
Accepted. Refines ADR-013 (it removes that record's "one painted pose per thrower" limit for the throwing arm).

## Date
2026-12-25

## Context
After the sprite art shipped the request was "improve animations and controls". With one painted pose per thrower,
motion was squash, lean and hop on a single quad; breakage and dust were the procedural 3D particles left from the
first art pass, which do not match the paintings; the backgrounds were still pictures.

## Decision
- Throwers are two-piece cutout puppets. `tools/sprites/build_assets.py` (`rig`) splits each painted thrower into a
  body layer and a throwing-arm layer (head and neck for the llama) with a shoulder pivot and a hand point in the
  manifest. `createAnimal` turns the limb about the pivot.
- Arms wind up underarm: down past the knees and back until the hand is 135 degrees down and behind, then scoop
  forward and up on release. Overarm was tried first and rejected: with short arms and big heads the terd crosses
  the face at half power and hides behind the body at full power. The llama rears its head back and spits.
- The held terd follows the hand through the turn (`hand(out)`), so wind-up, pull band and dotted arc agree.
- Breakage is painted: a block or toilet flies apart in pieces of its own sprite (`render/fx2d.js`, cuts from
  `layout2d.shards`), with the painted dust puff, the painted gold star and the painted splats as stains.
  The procedural droplets, trails and explosions stay.
- Backgrounds live (`render/ambient.js`): streaks slide down the painted waterfall, slime fall and five lava falls;
  glows breathe on the suns, the neon sign, the crater and the torches; two clouds drift over the lagoon; pollen, snow,
  spores or embers float in front of the stage. Overlays are placed on the painting's own pixels through
  `layout2d.plateRect`, so they stay registered at every zoom, pan and mirrored repeat.
- Small motion everywhere else: the dotted arc marches, terds squash on impact, toilets hop when a terd comes near,
  blocks punch and shed chips when they crack, throwers get a soft contact shadow, tray tiles pop.
- Under `prefers-reduced-motion` the backgrounds hold still: the falls keep their streaks but do not move, glows
  are steady, clouds stay put, there is no weather, and the dotted arc does not march.
- The 3D art set (`--art 3d`) keeps its own procedural animation; every new hook is optional on the art interface.

## Alternatives considered
- Frame-by-frame sprites: there is one painted pose per character and no image model here to paint more.
- Skeletal mesh deformation of the sprite: more code and texture stretching for little gain at this size.
- Scrolling the fall overlay with a texture offset: its soft top and bottom edges would scroll with it. A 24 x 96
  texture redrawn every second frame keeps the edges fixed and costs about 2,300 pixels per fall.
- A video or animated WebP background: larger page, no parallax, no control over timing.

## Consequences
Good: the throw reads as a throw; breakage matches the art; each world moves. 24 to 28 draw calls, about 1,600
triangles, no new download (11 more sprites, +160 KB).
Bad: the arm is rigid (no elbow); the underarm pose turns the painted arm upside down at full power; the fall
rectangles are hand-placed per painting (`ambient.js`) and must be re-measured if a plate is re-cut.

## Verification
Unit tests for the cuts, the plate rectangle mapping and the wrap (`tests/unit/controls.test.mjs`); visual checks
"the thrower winds its arm down and back", "a toilet bursts into pieces of its own painting" and one per world for
its background life (`tests/visual/run.mjs`, group `motion`), and group `reduced` for the calm variant.

Evidence: see `artifacts/final-evidence.md`.
