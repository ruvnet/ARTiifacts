# ADR-024: The Workshop: levels built from a catalogue, codes that carry their own proof

## Status
Accepted. Relates to ADR-008, ADR-020, ADR-022 and ADR-023.

## Date
2026-12-25

## Context
Levels are plain data and the stability check already ran in the browser, so players can build and trade stages.
Two things must hold. A level that reaches someone else must be playable and beatable. And nothing in a code from a
stranger may be trusted: not its shape, not its numbers, not its claim to be fair.

## Decision
- **A build** (`levels/custom.js`) is `{ world, ground, twist, ammo, pieces }`. A piece is `{ t, x, y, v }`: one of 22
  types from a fixed catalogue (six blocks in three materials, powder, five toilets including a King with any of his
  moves, ring, trampoline, blade, geyser, wind, drain, star, spare terd, ledge, weight on a chain), the middle of it, the
  height of its bottom edge, and its variant. Positions are on a 5 cm grid inside a fixed area. Four ground plans.
  `toLevel()` turns a build into a level like any other. Nothing else can be in a build.
- **Rules before physics** (`problems`): at least one toilet; limits per kind (48 pieces, 7 toilets, 1 King, 7 throws, 6
  powder); every standing piece rests on the ground or on a piece that can carry it, with its middle over it; nothing
  overlaps; a geyser over open water; drains in pairs. The Workshop shows the first problem in words.
- **Building** (`ui/editor.js`): tap a piece, tap the stage. It lands on what is under the finger (`place`). A tap on a
  piece picks it; a drag moves it, with a frame that shows where it would land. A second tap on a piece's button turns
  it into its next kind. Undo (40 steps, kept across a test game), Remove, Eraser, Settle, Clear. The game itself draws
  the bench, frozen, so what is seen is what will be played.
- **The camera** frames the building site in what the panels leave free (`CameraRig.frameWithin`). Upright the width
  decides. Lying down the pieces go into a strip on the left and the view grows upward in steps as the build does.
- **TEST**: the rules, then `stability()` on the physics (five seconds at rest: nothing breaks, nothing drifts more than
  3 cm), then the builder plays it.
- **Proof.** The builder's winning game is the proof (ADR-023's tape). Only a beaten build has a code. A better game
  replaces the proof.
- **Level codes**: `ATL1.` and base64url of: format, world, ground, twist, throws, pieces at four bytes each, the proof's
  score and tape, checksum. 700 bytes at most. A five-piece level with a one-throw proof is 65 characters.
- **Opening a code** (`unpackLevel`, `proven`): checksum, shape, the same rules as the editor, then the proof is played
  on the physics. It is offered as a level only if that game wins. Stars come from the proof: half its score for two,
  three quarters for three. A stranger's level never touches the save: no stars, no unlocks.
- **What is kept** (`shop.js`): the bench, its proof and its name, under a key of its own, and read back through the
  same checks as a code.
- **A fast solver** (`sim/solver.js`, moved from `tools/` so the page has it too): `tryThrow` tries a throw on a snapshot of
  the world (ADR-022) and puts the world back; `candidates` aims at toilets, powder and weights; `quickSolve` is a beam
  search over them, 0.3 to 4.4 seconds per stage of the game on the build machine. `solveInSlices` runs it a few
  milliseconds at a time on `core.twin()`, a second world of the same physics, so the page stays alive and the stage
  on screen is never touched. `tools/solve.mjs` and the tests use the same file.

## Consequences
- Players can build, test, prove and trade levels with no server.
- A code cannot carry anything but a build from the catalogue and a tape. There is no text in it.
- Page: the script grew from 394 KB to 465 KB before compression, for replays, the Workshop, the solver and Ask Claude
  together.
- The fifth world joins the Workshop by itself when it arrives: `WORLDS` is the length of the list of worlds.
- Level codes are tied to the catalogue. New piece types go at the end of the list; sizes of old ones must not change.

## Alternatives considered
- **Free-form levels** (any size, any angle): no end of ways to build something that explodes on the first frame.
- **A code without a proof:** then "is this fair?" is the receiver's problem. With the proof the answer travels.
- **Proving by solver only:** the solver misses levels people can beat. The builder's own game is better evidence
  and costs nothing.
- **Checking in a worker:** a blob worker may not be allowed where the page is hosted. Slices on a twin world need
  nothing from the host.
