# Angry Terds

**Play: [terds.ruv.io](https://terds.ruv.io/)** (after one visit it plays with no connection, and it installs to the Home
Screen), or as a [Claude artifact](https://claude.ai/artifact/R2KXFGfigFf89fqQXivCb5) (with Ask Claude built in).

![Title, a first level, a King fight, the storm world and the Workshop](docs/screens/angry-terds.jpg)

A fling-and-destroy physics game. A monkey, a llama, a boar and a raccoon throw poop, spit, the runs and puke at
scared toilets across 50 levels in five worlds: Flush Falls, Porcelain Peak, Sludge Fair, Mount Flushmore and
Stormwater Bay, each ending with a Toilet King who fights back. Every level has a Remix and a Twist, which makes 150
solver-checked stages; an Endless mode and a Daily stage draw on 360 more, and the Workshop lets players build levels
and trade them as short codes.

- Deterministic simulation core in Rust (rapier2d) compiled to WebAssembly behind a zero-import C ABI.
- three.js r187 `WebGPURenderer`: WebGPU when the device has it, WebGL2 otherwise.
- Sprite art cut from six reference paintings (ADR-013). The paintings are not in this repository; the cut sprites are,
  in `web/assets`. A procedural 3D art set is kept behind the same interface (`--art 3d`).
- Levels (ADR-020, ADR-021): plungers, geysers, wind, drains, blades, boats, Bucketheads and things to catch in flight; Remixes
  mirror and re-arm a set, Twists change one rule; generated stages come from a bank of seeds that were checked beforehand.
- Physics (ADR-017): terds ricochet and then pop, hits jolt the neighbours, TNT, chains, lifts, a turning Ferris wheel and
  a cable car on an ice pillar; sets stand on islands and whatever falls off sinks.
- Backgrounds and voices (ADR-018): the paintings themselves move, and the cast hoots, screeches, snorts and giggles.
- Motion (ADR-014): throwers are two-piece cutout puppets that wind up and throw, blocks and toilets break into
  pieces of their own sprites, the painted falls flow, and every world has its own weather.
- Controls (ADR-015): a steadied drag with a visible pull band, keyboard aiming, a tap to hurry the world along.
- A small page that paints a loading screen at once and fetches the rest in groups (ADR-019): title first, then one world
  at a time. Our code is not minified. `--single` builds one self-contained file instead.
- Soundtrack and effects rendered by Pulse Studio (pulse.ruv.io), one tune per world and one for the boss (ADR-016).
- A game is its throws (ADR-023): replays and levels travel as short codes (`ATR1.`, `ATL1.`), checked by replaying them
  on the same physics. The Workshop (ADR-024) builds levels from 22 pieces and proves each one can be won before it is shared.
- A public Daily board on the site (ADR-032): a row is a replay code, the server checks only its form, and every device
  plays a row's throws back before it shows the score. No names, no accounts; a tap on a row watches that game.
- Kings with a move of their own (ADR-022): swat, breath, thrown plungers, guards, a shield.
- Ask Claude, where the page runs inside Claude (ADR-025 to ADR-027): it designs Workshop levels, gives the Coach a second
  opinion and writes Royal Decrees. The physics decides what is fair: every answer is checked by playing it.
- Stormwater Bay (ADR-028): gusts, long-range stages up to 13 m wide, rain and soft lightning. A throw can be called off.
- The title fits any frame, down to a 240 x 160 thumbnail (ADR-029).
- A site of its own (ADR-030): `deploy/worker.js` serves `site/` from one pinned commit of this repository, checking
  every file against its SHA-256.
- Offline play on the site (ADR-031): a service worker keeps the whole game, one store per build, nothing unchecked.

## Layout

```
docs/             DESIGN.md, CONTRACT.md, GOAL_PLAN.md, REVIEW-2026-12-25.md and -26.md, adr/ADR-001..032, style/STYLE.md, screens/
crates/terd-core  Rust core: physics, damage, abilities, scoring (cargo tests in tests/)
web/boot.js       first script of the page: downloads, progress, the loading screen
web/src/sim       constants.js, core.js (WASM wrapper), session.js (turn rules, renderer-free)
web/src/levels    world1..5.js (50 layouts), kit.js (their parts), variants.js (Remix, Twist), levels.js (all 150 stages),
                  custom.js (Workshop levels and their codes),
                  solved.js (star scores, test solutions), endless.js + bank.js (generated stages), needs.js (picture groups)
web/src/render    sprites.js (the shipped art), fx2d.js (painted breakage, dust, stars, splats), ambient.js (falls,
                  glows, clouds, weather), warp.js + warpfield.js (moving paintings), life.js (gulls, cars, lights),
                  stage.js (cliffs, water, wheel, chains, decor), gadgets.js (plungers, geysers, wind, drains, blades, boats, bubbles, searchlight), title.js (living title), layout2d.js, textures.js, art.js / art3d.js (art switch),
                  vfx.js, lighting.js, boot.js; kit.js, animals.js, terds.js, foes.js, world*.js (3D art set)
web/src           main.js, game.js, camera.js, input.js, aim.js, rules.js, save.js, audio.js, assets.js, ui/,
                  coach.js, decree.js, ask.js, shop.js, offline.js, share/ (codes), sim/replay.js, sim/solver.js
web/site          what only the site has: sw.js (offline play), start.js, head.html, icons/, og.jpg
site/             the built site, as terds.ruv.io serves it (made by tools/site.mjs), with files.json: every file's SHA-256
deploy/           worker.js (the Cloudflare Worker behind terds.ruv.io), daily.js (the Daily board's server), schema.sql,
                  wrangler.jsonc, README.md (release, roll back, clearing a day of the board)
web/assets        the sprites (WebP) and manifest.json, produced by tools/sprites
tools             build.mjs, site.mjs, site-check.mjs and live-board.mjs (checks of the live site), build-wasm.mjs, solve.mjs,
                  shot.mjs, gallery, sprites/ (matte, plates, build_assets)
tests/unit        node:test suites (core ABI, session rules, levels, audio, shell rules, sprite layout maths, controls,
                  the site's Worker and service worker, the Daily board against a real SQLite database)
tests/visual      headless Chrome validation of the built page (stepped clock, real pointer input)
artifacts         TDD logs, reports, captures, final-evidence.md
```

## Commands

```
npm install
node tools/build-wasm.mjs                 # cargo build (wasm32) + wasm-opt -> web/wasm/terd_core.wasm
npm run test:rust                         # cargo test --release
npm run test:js                           # node --test tests/unit/*.test.mjs
node tools/solve.mjs                      # level gate for all 150 stages: stable at rest, stored solutions win
node tools/solve.mjs --search --only w1-4,w1-4r,w1-4t   # after changing a layout: new solutions and star scores
node tools/bank.mjs 120                   # after changing the stage generator: refill the bank (about 8 minutes)
node tools/casual.mjs                     # how often a shaky-handed player wins each level
node tools/build.mjs                      # -> dist/ (page, scripts, core.wasm, art/, audio/)
node tools/build.mjs --single             # -> build/angry-terds.html, everything in one file
node tools/site.mjs                       # -> site/ from dist/: offline play, manifest, icons, files.json
node tests/visual/offline.mjs             # the site behind its Worker: store, play with no connection, update, a damaged file
node tools/site-check.mjs https://terds.ruv.io   # every file of the live site against site/
node tests/visual/frames.mjs              # the title at 20 frame sizes, from a 240 x 160 thumbnail to a desktop
node tests/visual/fill.mjs                # an iPhone Home Screen app whose page iOS made short: filled, controls clear, stars as pictures
node tools/load-time.mjs dist --net 4g    # first paint, PLAY ready and bytes on a throttled connection
node tests/visual/loading.mjs             # the loading screen, the loading order, files that fail
node tools/audio/render.mjs --pulse <copy of Pulse's public modules>   # optional: re-render web/audio
node tools/build.mjs --art 3d             # the same game with the procedural 3D art
node tests/visual/run.mjs --tag portrait --w 390 --h 780 --backend webgl
node tests/visual/run.mjs --tag landscape-webgpu --w 844 --h 390 --backend webgpu
```

Requires Rust with the `wasm32-unknown-unknown` target, Node 22 and Chrome (path in `CHROME`, default
`/usr/bin/google-chrome`) for the visual checks. `tests/visual/fill.mjs` also runs in WebKit, the engine of
iPhones, where a build is installed (`npx playwright-core install webkit`); without one it runs in Chrome only.

### Re-cutting the sprites (optional, the cut sprites are checked in under web/assets)

This needs the six reference paintings in `docs/style/`, which are not part of the repository.

```
python3 -m venv venv && ./venv/bin/pip install "torch==2.6.0" --index-url https://download.pytorch.org/whl/cpu
./venv/bin/pip install numpy opencv-python-headless pillow onnxruntime rembg && ./venv/bin/pip install --no-deps simple-lama-inpainting
./venv/bin/python tools/sprites/matte.py docs/style tools/sprites/boxes.json lab/isnet isnet-general-use
./venv/bin/python tools/sprites/plates.py docs/style tools/sprites/plates.json lab/isnet lab/plates
./venv/bin/python tools/sprites/build_assets.py docs/style lab web/assets
```

`matte.py` cuts the named boxes of `boxes.json` out of the paintings, `plates.py` removes HUD, characters and
gameplay structures from the four scenes, `build_assets.py` cleans edges, finds the tray tiles, builds the
derived sprites and writes `web/assets`. torch 2.6 is pinned because the inpainting model is a TorchScript file.

## How to play

Terds bounce, then burst. Break the TNT, snap the chains, drop the cable car, or knock the toilets into the water.

Drag anywhere to pull back: a band shows the pull, the dashed ring is full power, the knob goes from green to red.
Aim with the marching dotted arc and release to throw. Tap while the terd flies for its special move; tap again to
run the world three times faster until the next throw. Tap a tile in the tray to choose what to throw next.
Flush every toilet to win. Unused terds score a bonus. Up to three stars per stage.

Fly through a bubble to catch what is in it: one more throw, or 5,000 points. Beating a level opens its Remix and its
Twist (tabs on the map). Endless gives three hearts and stages that get harder; the Daily stage is the same for everyone
on the same date.

Keyboard: arrow keys aim (up and down turn the throw, left and right set the power, Shift for fine steps), Space or
Enter throws, Space in flight = special move then speed-up, 1 to 6 = pick a tile, P or Esc = pause, R = retry.
Vibration (where the device has it) can be switched off in Settings.

## Known limits

- One painted pose per thrower, cut in two layers: the throwing arm (the llama's head) turns about its joint, the
  rest is squash, lean and hop. There is no elbow and no frame animation.
- The dotted arc trails the finger by about 35 ms on purpose (it keeps the arc steady). A slow drag released
  while still moving is thrown from where the arc was 50 ms earlier; a lift-off jump over 14 px counts as aiming.
- Best runs, stars and the daily streak are kept in the browser, per site: terds.ruv.io and the Claude artifact do not
  share them. The Daily board is on terds.ruv.io only: a page inside Claude has no network of its own.
- The Daily board's server does not play the games it is sent. Made-up scores can be stored; no copy of the game
  shows them, but enough of them bury a day's real rows until the owner clears them (deploy/README.md). The same
  throws are on a board once; a copied game with one throw nudged is a game of its own. An independent review of
  the board is in docs/REVIEW-2026-12-26.md.
- Vibration uses the Vibration API: Android browsers have it, iOS Safari does not.
- Sprites are as sharp as the paintings: small pieces (blocks, toilets) soften on large screens.
- The animal and toilet voices are synthesized (tools/audio/throat.mjs), not recordings.
- The living title is drawn on upright screens only; wide screens show the still painting.
- Tested in headless Chrome on a software GPU (WebGL2 and WebGPU), in desktop Chrome, in WebKit's Linux build (one
  suite) and in the artifact viewer; not on a phone. The one screenshot from an iPhone so far showed two faults that
  none of those show.
- On an iPhone, iOS can lay a Home Screen app's page out shorter than the screen (WebKit bug 313800), which leaves a
  band at the bottom. The page then makes itself as tall as the screen, once, and keeps its controls out of the
  added part (docs/adr/ADR-033). Whether iOS draws there is not confirmed; if it does not, the band stays, in the
  colour of the scene above it. Settings on the site shows what the phone measures. The first attempt at this
  (release 5) flickered on an iPhone and was withdrawn after nine minutes: docs/INCIDENT-2026-12-26.md.
- A browser can keep the script of one release and run it with the page of the next. The two name their build and
  will not run mixed, and the site's page asks for its script by version (docs/adr/ADR-034). `three.js`, pictures
  and sounds are still asked for under plain addresses.
- The audio mix was checked by analysis only, not by ear.
- A pasted level code is checked by replaying its proof in one go: a long or hostile one can hold the page for a second or two.
- Offline play was tested in headless Chrome and in desktop Chrome, not on a phone. Safari may clear a site that is not
  on the Home Screen after weeks without a visit.

## Third parties

three.js (MIT), rapier2d and its Rust dependencies (Apache-2.0 or MIT), the fonts Titan One and Baloo 2 (SIL OFL 1.1).
See [THIRD_PARTY.md](THIRD_PARTY.md). The game's own code, art and music have no license file yet: all rights reserved
until one is added.
