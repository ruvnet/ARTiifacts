# TDD log: lead-owned shell (aim, save, camera, input)

Tests: tests/unit/shell.test.mjs (node:test). Written before the code they cover, or before the fix.

| test | red | green |
|------|-----|-------|
| aim: pulling back and down launches up and forward | ERR_MODULE_NOT_FOUND (web/src/aim.js did not exist; mapping lived inline in game.js) | extracted `aimFromDrag` into web/src/aim.js |
| aim: power clamps at 1, tiny drags keep the previous angle | same | same |
| aim: a drag toward the target cannot fire backward | same | clamp to the nearer limit around the circle |
| aim: only a real pull fires | same | `shouldFire` with FIRE_THRESHOLD 0.14 |
| save: defaults, merge and clamping | green on first run against the existing save.js | kept as a regression guard |
| save: storage that throws never breaks the game | green on first run | kept |
| camera: portrait frames the level, ground in the lower third | green on first run | kept |
| camera: landscape fits the sky the arc needs | RED: top of the needed sky was 2.1 px off screen (camera tilt not accounted for) | 3% headroom in `distForTop` |
| camera: menu framing lifts the scene, shake decays, can be disabled | green on first run | kept |
| input: one pointer at a time, every ending handled | green on first run | kept |

## Cross-module regressions caught by the suites

- Lowering TERD_INFO.maxSpeed (lead tuning for the compact phone layout) turned 4 session tests red: stored fixture
  solutions no longer reached their targets. Green after the level solver re-solved tests/fixtures/level-basic.json.
- Retune 1 (heavier terds, weaker wood and glass) turned "winning early pays 10000 per unused terd" red: its two
  hardcoded shots fell short. Green after replacing them with a pair found by the solver against the new wasm.

## Style v2 additions

| test | red | green |
|------|-----|-------|
| session: the player can choose which terd to throw next | TypeError: session.remaining is not a function | added `remaining()` and `select(kind)` to web/src/sim/session.js (splice-move keeps the order of the rest) |
| rules: live stars, where PLAY goes, map selection, map paths (4 tests) | ERR_MODULE_NOT_FOUND web/src/rules.js | wrote `web/src/rules.js` (liveStars, firstUnbeaten, mapSelection, mapPath), then moved the same logic out of game.js, main.js and ui.js onto it |

## Style v3 additions (sprite art)

| test | red | green |
|------|-----|-------|
| layout2d: nine-slice faces, background plate mapping, ledge window (6 tests) | ERR_MODULE_NOT_FOUND web/src/render/layout2d.js | wrote `nineSlice`, `plateMapping`, `stripWindow`; one test then failed on a 32-bit float comparison (0.15 vs 0.15000000596), fixed in the test with a 1e-6 tolerance |
| rules: title painting layout for tall and wide screens (2 tests) | TypeError: titleLayout is not a function | added `titleLayout(w, h)` to rules.js |

## Found by the visual run, not by unit tests

- Frozen canvas after many level loads (ADR-012).
- `on2.select is not a function`: a local named `on` shadowed the callbacks inside `setTray`. Caught by the tray step
  (real click on a tile), fixed by renaming the local.
- Result stars read as "not earned" in a capture: a 0.2 s CSS transition had not run because the stepped clock does
  not advance wall time. The test now waits before capturing and also counts `#rating svg.on`.

## Motion and controls pass (ADR-014, ADR-015)

Written first, seen red (11 of 11: `dragRange is not a function`, `createFollower is not a function`, and so on),
then made green in `web/src/aim.js` and `web/src/render/layout2d.js`. File: `tests/unit/controls.test.mjs`.

| test | what it pins down |
|------|-------------------|
| drag range: a longer pull on phones, capped on big screens | 42% of the short side, 110 to 240 px |
| drag range: starting near an edge shrinks the range | full power stays reachable beside the left and bottom edges |
| pointer smoothing: first sample snaps, slow drag is followed closely | at 140 px/s the aim point is within 6 px |
| pointer smoothing: a jerk as the finger lifts is mostly ignored | a 10 px jump in 6 ms moves the aim point under 3 px |
| pointer smoothing: a fast flick never lags by more than the limit | 12 px leash, converges within 200 ms |
| keyboard aim: steps stay inside the forward arc and the power range | clamps to MIN_ANGLE..MAX_ANGLE and 0.2..1 |
| pull band: the knob follows the finger out to the range ring | clamp to the ring, power 0..1 |
| marching arc: dots slide between predicted points and fade at both ends | no pop when the loop wraps |
| shatter: the cuts tile the sprite exactly | pieces of a broken sprite add up to the sprite, cuts are uneven |
| plate overlays: a painted rectangle lands on the same pixels | falls and glows stay registered under zoom, pan, mirror |
| ambient wrap: a drifting particle re-enters on the other side | weather wraps around the view without a seam |

Also added: `save: vibration is on by default, stays on for saves made before it existed, and can be turned off`.

### Found by the visual run in this pass

- The selected tray tile jumped to the bottom left corner: the new pop class was named `pop`, which is also the
  score popup class (`position: absolute; left: 0; top: 0`). Renamed to `picked`.
- The pull band never showed: it was an `<svg hidden>` and `svg.hidden = false` does not clear the attribute
  (the `hidden` property belongs to HTML elements). The SVG now sits inside a `<div id="pull">`.
- Score popups from the previous level floated over the next one for a second. `ui.clearPops()` on level load.
- Overarm wind-up put the terd over the thrower's face at half power and behind its body at full power. Replaced
  with an underarm sling (ADR-014). Seen in captures, not something a unit test would catch.

### Found by the independent review in this pass (ruflo-core:reviewer), all fixed

| finding | red test first | fix |
|---------|----------------|-----|
| Near the left edge a flat pull topped out at 0.8 to 0.9 power: the range was 1.25 times the room | `drag range: a flat pull and a 45 degree pull reach full power wherever the drag starts` (failed on a grid of start points) | range is now at most the room to the left and 1.41 times the room below |
| A lift-off twitch leaked into the shot when a frame ran before the release event; a one-frame flick lost 12 px | `release: a twitch ... even when frames run in between`, `release: a deliberate move fires exactly where the finger let go`, `release: after holding still ...` (3 failed: `release is not a function`) | `follower.release()`: twitch of 14 px or less in the last 50 ms rewinds to the aim before it, anything larger fires from the finger |
| Terds squashed at launch and when split pieces appeared (velocity jump from a view at rest) | none (render side); covered by reading | ignore the first step of a view |
| Fall overlays were solid rectangles for the first one to three frames of a world | none; visible only as a flash | each flow is drawn once when it is created |
| Reduced motion did not calm the backgrounds | visual group `reduced` | `createAmbient(..., { still })` |
| Arrow keys did nothing while a button had focus; Alt+Left was swallowed | none | arrows aim whatever has focus and blur it; modifier combinations are left to the browser |
| The vibration switch did nothing under reduced motion | none | vibration no longer depends on reduced motion |

## Pass 6: ricochet, sets, voices

Not strictly red first this time: the core changes were written, then their tests in the same sitting; the tests then
drove the tuning. Three of the new tests and three older ones failed on the first run.

| tests | what they drove |
|-------|-----------------|
| `tests/ricochet.rs`: 13 tests for bounce back, bumper, pop, jolt, TNT chain, lift and spin, basket ride, chain snap, seesaw, splash, cable car, terd past a basket | tuning, `rebound`, `queue_pop`, `queue_push`, movers, ties, edge |
| older tests that failed on the new impulses (toilet too soft, block broken at 11 m/s, two explosions became three) | damage gains lowered until the old expectations held; the one test that counted explosions now counts the cans' own |
| `levels.test.mjs`: width strip, islands under every piece, variety, casual win rate | 15 new layouts; overlaps in w2-1, w3-2, w3-3 and w4-3 found by the stability gate and fixed |
| `setpieces.test.mjs`, `warp.test.mjs` | static kinds, mover timing, SPLASH, TNT source, ten quiet seconds per level, voices without clicks, no motion at region edges |
| visual group `sets` (13 checks) | found: level 7 ring cut off at the right edge, sets drawn at 31 px per unit; launcher moved to x = -4 |

## Pass 7: loading

`tests/visual/loading.mjs` (18 checks) found one real bug: PLAY pressed while the start screen was still clearing opened
the loading window, and the start screen's own timer closed it again. The timer is now cancelled.

## Pass 8: forty levels, versions, Endless, Daily

| tests | what they drove |
|-------|-----------------|
| `tests/gadgets.rs` (12, written before the code) | jets, drains, blades, trampolines, Bucketheads, wind, rubber, boom, giants. Two failed on the first run and set the push of a jet and a Buckethead's health |
| `levels.test.mjs` (now over 120 stages), `endless.test.mjs` (9) | overlaps and drift in four new layouts; a generator bug: every bridge touched its neighbours, so no stage had one |
| `shell.test.mjs`: saves of the 15-level game, versions, map selection | save format 2 keyed by level id |
| visual groups `gadgets` and `modes`, 40 x 3 replays | map stayed on the wrong tab after a run; hearts not updated behind the result sheet |
| `loading.mjs`: 14 stages with every other picture refused | real bug: the snow world and the fair draw the cable car and the wheel in their scenery, which were in other groups. The game would have stopped for a returning player |

Looking at the captures found what no check did: headwind drawn inside out, so it could not be seen; walls the colour of
snow; two pairs of drains in the same colour; small islands drawn as plain blocks.
