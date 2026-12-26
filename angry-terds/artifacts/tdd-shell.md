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

## Passes 9 to 11: Kings, the Workshop, Ask Claude, the storm world, the site

| tests | what they drove |
|-------|-----------------|
| `tests/kings.rs`, `session.test.mjs` (snapshots, the tape) | five moves for the King behind one ABI call; a replay is the list of throws and must end when the game does, not when the tape does |
| `shop.test.mjs`, `solver.test.mjs` (11), `ask.test.mjs` (10) | level codes with a proof; words that are not pieces (`constructor`) refused by own-key lookups; Claude's answers only ever looked up in the game's tables |
| `coach.test.mjs` (8), `decree.test.mjs` (7) | the Coach's think leaves no trace; a decree that cannot be won is softened by the court, and says so |
| `levels.test.mjs` for 150 stages: long-range rules, casual win rates | a 0.3 m ledge, an island past 4.6 m on a compact stage, a level won 97% of the time and one won 10% |
| `shell.test.mjs`: the title in small and squarish frames, `fitScale`, the cancel ring's threshold, input aborts | written after the profile card showed the bug; the rule "buttons get room first" came from the test list of frame sizes |
| `worker.test.mjs` (12, written with the Worker) | only listed paths exist; a tampered file and a wrong list are refused; the per-isolate list cache hid two test mistakes until every test got a list of its own |
| `offline.test.mjs` (9), `tests/visual/offline.mjs` (30, real browser, real Worker code) | the browser does not look for a new worker on every visit, so the page asks; a damaged copy in the browser's own cache was confirmed by the server for ever until the worker asked again past it; the build's name did not change when only the start script did |
| `tests/visual/frames.mjs` (325 checks, 20 frame sizes) | small print wider than its button wherever PLAY is at its smallest: dropped there (`PLAY_ROOMY`) |
| `sw.test.mjs` (12): the service worker in a stand-in for a worker's world, pass 12 | written after the review; four of the twelve fail on the first release, as the review said: a stored page had lost its policy headers, storage that is closed or full failed every file, and a page that was only loading could switch a release under another tab |
| `daily.test.mjs` (18): the board's server against a real SQLite database, pass 13 | the day's old rows were dropped once per isolate, which no test could see twice: now on the first row of a new board; a 100 MB post would have been read whole before its length was looked at: now read no further than 4 KB; a 48-bit hash of the key could be matched by trying keys, so a stranger could have replaced a row: 80 bits |
| `board.test.mjs` (12): names, the key, rows from the server, confirming in turns; the page against the real server module, pass 13 | the page showed the server's rank, which counts rows no device shows ("You are number 6" beside two rows): the place is counted among confirmed rows |
| `tests/visual/board.mjs` (41): real Worker, real browser, pass 13 | the first run tested a stale build (site made from an old dist): the gate script builds both in order |
| after the independent review of the board, pass 13: `daily.test.mjs` (23), `board.test.mjs` (14), `tests/visual/board.mjs` (46) | six spellings of one game were taken as six rows (stars byte, numbers with spare bytes, a spare bit in the last letter); a throw added after the win, or a tap that did nothing, played back to the same score and got a tick; the page marked its own post as confirmed without playing it; two posts of the same throws at one instant gave "down" instead of "taken"; a full board was found by counting 2,000 rows |
| `tests/visual/offline.mjs` (39): two tabs added, pass 12 | a second tab finds a new release and must not take it while the first plays; a tap in the second switches it; the first is told, keeps its game, and follows at its next title |
| `worker.test.mjs` (13), `shell.test.mjs` (24), pass 12 | a failed write to KV answered 502 with the checked list in hand; an Endless seed above one billion came back as one billion, so a resumed run changed its stages |
| `fill.test.mjs` rewritten after release 5 flickered on an iPhone (29 with its twelve devices), pass 15 | the stand-in now ANSWERS: its page height follows the document, late, with a resize event, as the phone's did. Written first, the test "the iPhone: its page reads taller once the document is, and the fill stays" failed on the released script with 251 changes of the page in ten seconds. Twelve kinds of device, some made up to be hostile, must each hold still; a device that answers every fill by changing its width is what the counter is for. Going through the script for any way left to change the page twice found one: a refusal was remembered under a name that held the height, so a short view that read another height at each look would have been tried again and again. The name now leaves the height out, and a device like that is among the twelve |
| `tests/visual/fill.mjs` (69 with WebKit): the browser page answers too, pass 15 | with the released script swapped in, the same harness shows 32 changes a second; with the new one, one. The harness's own first version set the insets a frame too late, so the script's first look (the one that fills at once) had never been exercised in a browser |
| `tests/visual/loading.mjs` (40): a page and a script from two releases, a fault of the game's own, no graphics device, pass 15 | the first capture of the new sheet showed the loading screen instead: it sits above the sheet until it has cleared. The test now waits for that, and a picture without a source no longer shows its description through the sheet |
| `tests/visual/offline.mjs` (42): the site's page asks for its script by version; a kept older script is never asked for, pass 15 | the suite's made-up later releases had to learn to name their own script, or every one of them would have been a mixed page |
| `fill.test.mjs` (12): the fill script in a stand-in page with its own screen, insets, store and clock, pass 14 (superseded by the row above: its page held still, which is why it passed) | written before the script was wired in. The stand-in's view has a height of its own, which is what made the scroll check testable: the same numbers with a view of 812 must end with the page back at its own height. Two tests came from asking what a real view might do that the stand-in did not: answer before it has shown anything, and call its resting place something other than 0 |
| `tests/visual/fill.mjs` (58 with WebKit, 29 without): a page that is told an iPhone's numbers, pass 14 | the first look in WebKit showed the stars drawn there, so the test cannot show the fault the iPhone has; it checks that a star is a loaded picture and that no reference to the old symbol is left |

Looking at the captures and the live pages found what no check did: storm water foam that looked like a net; the
Coach's gold arc with nothing to say what it was (reported by the player as a "weird second line"); plain http not
sent on to https on the new site.

What no check here could find: the first screenshot from an iPhone showed a band below the page (iOS lays a Home
Screen app's page out 62 points short) and no stars (an SVG reference to a shared image, which iPhones did not
draw). Headless Chrome and WebKit's Linux build show neither. Both fixes went out untested on the device they are
for; Settings now carries the numbers a screenshot needs to settle it.
