# Angry Terds: module contract (v1)

The lead owns this file. Every agent builds against it. If you need a change, report it in your summary
instead of silently diverging. Files outside your ownership are read-only for you.

## Repo layout and ownership

```
/home/claude/angry-terds
  docs/                    DESIGN.md, CONTRACT.md, GOAL_PLAN.md (lead), adr/ (adr agent)
  crates/terd-core/        Rust sim core                              (core agent)
  web/src/sim/             core.js, session.js, constants.js          (core agent)
  web/src/levels/          levels.js                                  (level agent)
  web/src/render/kit.js    palette, materials, faces, helpers         (lead)
  web/src/render/boot.js   renderer creation, backend fallback        (lead)
  web/src/render/creatures.js   animals and terds                     (art: creatures leaf)
  web/src/render/foes.js        enemies                               (art: foes leaf)
  web/src/render/world.js       environment, blocks, launcher         (art: world leaf)
  web/src/render/vfx.js         particles, decals, debris             (art: vfx leaf)
  web/src/audio.js         procedural audio                           (audio agent)
  web/src/main.js, game.js, input.js, camera.js, ui/                  (lead)
  tools/                   build.mjs, shot.mjs, serve.mjs (lead), solve.mjs (level agent)
  tests/unit/              node:test files, one per owner
  tests/visual/            headless Chrome checks (lead, QA)
  artifacts/               screenshots and evidence
```

## Global rules

- Units are meters. Gameplay plane is XY, +Y up, +Z toward the camera. Ground top is y = 0.
- Angles are radians, counter-clockwise positive.
- Simulation runs at a fixed 1/60 s. Nothing in gameplay or VFX may use Math.random, Date.now or performance.now.
  Use the seeded RNG from `web/src/render/kit.js` (`rng()`), or the sim clock passed into `update(dt, t)`.
  The only exception is the lead's main loop (main.js), which reads the wall clock to pace frames and to pick
  the quality tier. Nothing downstream of it may.
- No allocation in per-frame paths: reuse vectors, pool particles.
- ES modules, plain JavaScript (no TypeScript), no new npm dependencies without asking the lead.
- three.js is pinned at r187. Import only as:
  `import * as THREE from 'three/webgpu'` and `import { ... } from 'three/tsl'`.
  Never import bare `'three'`. Addons from `'three/addons/...'` are allowed if they do not need WebGLRenderer.
- Renderer is `THREE.WebGPURenderer`, which runs on WebGPU or falls back to WebGL2. Therefore:
  no `ShaderMaterial`, no `RawShaderMaterial`, no `onBeforeCompile`, no GLSL strings, no `THREE.Points` size
  tricks, no `EffectComposer`. Use built-in materials or node materials with TSL. Particles are `InstancedMesh`.
- Verify every API name against `node_modules/three/build/three.webgpu.js` or `node_modules/three/src` before
  using it. Do not trust memory for r187.
- Do not run scripts from `/home/claude/skills-scout`. Its markdown files are reference reading only.
- The box has 2 CPU cores. Keep headless Chrome runs short: render single frames with the loop stopped.
- No em dashes in any player-facing text.

## Kinds (shared numeric ids)

Terds: 0 turd, 1 spit, 2 squirt, 3 hurl, 4 boulder, 5 cowpie. Sub-projectiles: 6 spit glob, 7 droplet.

| kind | radius | rel. density | max speed m/s | ability |
|------|--------|--------------|---------------|---------|
| 0 turd    | 0.30 | 1.0 | 17 | boost  |
| 1 spit    | 0.22 | 0.7 | 20 | split3 |
| 2 squirt  | 0.28 | 0.9 | 17 | spray  |
| 3 hurl    | 0.28 | 0.9 | 17 | acid   |
| 4 boulder | 0.46 | 2.6 | 15 | slam   |
| 5 cowpie  | 0.36 | 1.4 | 16 | bomb   |
| 6 glob    | 0.16 | 0.7 | n/a | none  |
| 7 droplet | 0.10 | 0.9 | n/a | none  |

Enemies: 0 soap (box 0.80 x 0.50), 1 tp (ball r 0.42), 2 spray (box 0.50 x 0.95), 3 toilet (box 1.30 x 1.50).
Materials: 0 wood, 1 glass, 2 stone. Shapes: 0 box (w, h), 1 ball (w = diameter), 2 triangle (isosceles, base w,
height h, apex up, origin at centroid: vertices (-w/2, -h/3), (w/2, -h/3), (0, 2h/3)).
Body classes: 0 static, 1 block, 2 enemy, 3 projectile (includes sub-projectiles).
Themes: 0 backyard, 1 bathroom, 2 sewer.

## 1. Rust core: C ABI (crates/terd-core, target wasm32-unknown-unknown, no wasm-bindgen)

One global world. All exports are `#[no_mangle] pub extern "C"`. The module must need zero imports
(instantiate with `{}`), so no std time, no random from the host, panic = abort.

```
tc_version() -> u32
tc_reset(gravity_y: f32, min_x: f32, max_x: f32, max_y: f32)
    clear everything, score = 0, frame = 0, rng reseeded. Creates the ground: static box whose top is y = 0,
    spanning min_x - 30 .. max_x + 30. Bodies leaving [min_x - 6, max_x + 6] or falling below y = -4 are removed
    (an enemy removed this way counts as killed).
tc_set_seed(seed: u32)
tc_add_static(x, y, w, h, angle) -> u32           id
tc_add_block(mat: u32, shape: u32, x, y, w, h, angle) -> u32
tc_add_enemy(kind: u32, x, y) -> u32
tc_launch(kind: u32, x, y, vx, vy) -> u32         id of the new projectile, which becomes the active projectile
tc_ability() -> u32                                1 if the active projectile's ability fired (once per projectile,
                                                   only before it is spent)
tc_step()                                          advance exactly 1/60 s, refill body and event buffers
tc_bodies_ptr() -> *const f32 ; tc_bodies_len() -> u32      number of bodies, stride 16
tc_events_ptr() -> *const f32 ; tc_events_len() -> u32      events of the last step, stride 8
tc_score() -> u32
tc_enemies_alive() -> u32
tc_active_projectile() -> u32                      id, or 0 when none is live and unspent
tc_settled() -> u32                                1 when no unspent projectile exists and every dynamic body has
                                                   been below 0.15 m/s and 0.3 rad/s for 30 consecutive frames
tc_frame() -> u32
tc_predict(x, y, vx, vy, steps: u32, every: u32) -> *const f32
    free-flight prediction using the exact integrator of the engine (no collisions). Writes x,y pairs for
    frames every, 2*every, ... <= steps. Count = floor(steps / every). Must match a real launch to 1e-3 m.
tc_predict_len() -> u32
```

Body buffer, stride 16 (f32): `[id, class, kind, shape, x, y, angle, hw, hh, hp01, vx, vy, angvel, flags, age, 0]`.
For balls hw = hh = radius. Flags bits: 1 sleeping, 2 ability used, 4 spent (has collided), 8 active projectile.
The buffer includes statics added with tc_add_static (class 0) but not the implicit ground.

Event buffer, stride 8 (f32): `[type, x, y, a, b, c, d, id]`

| type | name       | a            | b                 | c            | d        | id            |
|------|------------|--------------|-------------------|--------------|----------|---------------|
| 1    | IMPACT     | strength 0..1| class*8+kind of A | same for B   | normal angle | id of A   |
| 2    | DAMAGE     | amount       | hp01 after        | class        | kind     | body id       |
| 3    | BREAK      | score        | material          | shape        | angle    | body id (x, y = block center when it broke) |
| 4    | KILL       | score        | enemy kind        | 0            | 0        | body id       |
| 5    | EXPLOSION  | radius       | source kind code  | 0            | 0        | source id     |
| 6    | SPLAT      | terd kind    | normal x          | normal y     | strength | id of body hit (0 = ground) |
| 7    | ABILITY    | terd kind    | 0                 | 0            | 0        | projectile id |
| 8    | ZONE       | radius       | duration s        | terd kind    | 0        | zone id (acid)|
| 9    | SPENT      | terd kind    | 0                 | 0            | 0        | projectile id (it is about to vanish) |

For BREAK the renderer needs size: the JS wrapper keeps the last known hw, hh and angle per id, so BREAK carries
only what is in the table. IMPACT is emitted at most 12 times per step, strongest first, and only above a
small threshold, so audio and dust do not spam.

Gameplay rules owned by the core (all covered by cargo tests written first):
- Damage comes from contact impulse above a per-material threshold, scaled by attacker multipliers
  (see DESIGN.md "best against"). Stacks at rest take zero damage.
- hp reaching 0: blocks BREAK, enemies KILL. Spray enemies explode on death. Bomb and slam create EXPLOSION.
- Projectile becomes spent on first contact (SPLAT event), then vanishes after 3 s or when slow for 0.7 s.
- CCD on projectiles: a terd at max speed must never tunnel through a 0.2 m plank.
- Deterministic: same calls, same seed, same floats, on native and wasm.

## 2. JS sim layer (web/src/sim)

`constants.js`: exports `TERD`, `ENEMY`, `MAT`, `SHAPE`, `CLASS`, `EVT` (name to id maps), `TERD_INFO[]`,
`ENEMY_INFO[]` (name, radius or w/h, maxSpeed, ability), `STRIDE_BODY = 16`, `STRIDE_EVENT = 8`, `DT = 1/60`,
`MAX_PULL = 2.2`, `MIN_SPEED = 4`, and
`launchVelocity(kind, angleRad, power01) -> {vx, vy}` where speed = MIN_SPEED + (maxSpeed - MIN_SPEED) * power01.

`core.js`:
```js
export async function loadCore(wasmBytes /* ArrayBuffer | Uint8Array */) -> Core
class Core {
  reset({ gravityY = -9.81, minX, maxX, maxY }), setSeed(n)
  addStatic(x, y, w, h, a), addBlock(mat, shape, x, y, w, h, a), addEnemy(kind, x, y)
  launch(kind, x, y, vx, vy) -> id, ability() -> boolean, step()
  bodies -> Float32Array view (re-acquired if wasm memory grew), bodyCount
  events -> Float32Array view, eventCount
  score, enemiesAlive, activeProjectile, settled, frame
  predict(x, y, vx, vy, steps, every) -> Float32Array view of x,y pairs
}
```

`session.js` (renderer-free rules, shared by the game, the tests and the level solver):
```js
export class Session {
  constructor(core, level)       // resets the core and loads the level
  phase                          // 'aim' | 'flight' | 'won' | 'lost'
  ammo                           // level.ammo copy; ammoIndex; ammoLeft; currentKind (or -1)
  fire(angleRad, power01) -> id  // only in 'aim'
  tap() -> boolean               // ability, only in 'flight'
  step() -> number               // one core step, advances the phase machine, returns eventCount
  score, enemiesAlive, frame
  result                         // null until ended, then { won, score, stars, ammoUsed, bonus }
}
```
Phase rules: 'flight' until the active projectile is spent plus 1.0 s (or gone). Then 'aim' if ammo is left.
Win when enemiesAlive == 0 and (settled or 2 s have passed since the last kill); bonus 10000 per unused terd.
Lose when ammo is exhausted, nothing is in flight, the world is settled (or 8 s passed) and enemies remain.
Stars: 1 for a win, 2 if score >= level.stars[0], 3 if score >= level.stars[1].

## 3. Level schema (web/src/levels/levels.js exports `LEVELS`, an array of 40, and `STAGES[mode][index]`)

```js
{ id: 'w1-1', name: 'First Flush', world: 0,
  launcher: { x: -7, y: 1.6 },          // launch origin (pouch rest position)
  ammo: [0, 0, 0],                       // terd kinds in firing order
  bounds: { minX: -11, maxX: 12, maxY: 13 },
  statics: [{ x, y, w, h, a }],          // extra platforms; ground is implicit
  blocks:  [{ m, s, x, y, w, h, a }],    // material, shape, center, size, angle
  enemies: [{ k, x, y }],
  stars: [twoStarScore, threeStarScore],
  hint: 'Pull back, aim, let it rip.',
  solution: [{ angle, power, tapFrame }] // found by tools/solve.mjs, replays deterministically to a win
}
```

Since ADR-017 a level also has `edge` (where the thrower's cliff ends) and may have:

```js
  bumpers: [{ k: 1, x, y, w, h }],                       // springy ring, w = diameter
  movers:  [{ k: 3|4, w, h, cx, cy, rx, ry, rate, phase }], // lift or wheel basket on an ellipse, rate in rad/s
  wheel:   { cx, cy, r, phase },                         // draw a Ferris wheel; its baskets are the first movers
  cables:  [{ x0, y0, x1, y1 }], decor: [{ name: 'banner'|'bowl'|'gate', x, y, h }], // drawn only
  // on a block or an enemy: tie: { x, y, snap } hangs it on a chain; rides: true marks a passenger of a mover
```

Load order, which fixes the ids: statics, bumpers, movers, blocks, enemies. Launcher `{ x: -4, y: 1.6 }`, bounds
-9.5 to 9.5, sets within x -2 to 4.6. New C ABI: `tc_set_edge(x)`, `tc_add_bumper(kind, x, y, w, h, a)`,
`tc_add_mover(kind, w, h, cx, cy, rx, ry, rate, phase)`, `tc_add_tie(id, x, y, snap)`. New events: `SPLASH` 10
`[x, y, class, kind, speed, halfWidth, id]`, `SNAP` 11 `[x, y, ..., id]`. `EXPLOSION` source codes: 0 to 4 a terd that
popped, 5 pie, 12 Spritz, 20 TNT. Body field 15 is the seconds left on a terd's fuse. Material 3 is TNT, enemy 4 the
cable car, static kinds 0 to 4 ledge, bumper, pad, lift, basket.

## 4. Render modules (web/src/render)

All factories return plain objects. `group` is a THREE.Group. `update(dt, t)` must be allocation-free.
Every mesh sets castShadow / receiveShadow sensibly. Lights, camera and renderer belong to the lead.
Use `kit.js` for palette, clay materials, eyes, brows, canvas textures and the seeded rng so the cast is cohesive.
The look, the viewing conventions, per-instance budgets and the gallery commands are in docs/ART_BRIEF.md.
Physics things (terds, enemies, blocks) face the camera (+Z) and match their collider outline in XY.
Animals face +X and are turned to a 3/4 view by the lead.

`creatures.js`
```js
createAnimal(kind /* 0..5 */) -> {
  group,                    // origin at the feet, faces +X, about 1.5 units tall (elephant 1.9), built around z = 0
  update(dt, t),            // idle: breathing, blinking, ear / tail motion
  setAim(strength01, dirX, dirY, pouch /* THREE.Vector3 in world space or null */),
                            // wind-up: lean back, crouch, one stretchy front limb (or trunk) reaches to the pouch
  play(name),               // 'throw' | 'cheer' | 'sad' | 'hop' : one-shots that blend back to idle
  lookAt(x, y),             // eyes and head track a world point
  dispose() }
createTerd(kind /* 0..7 */) -> {
  group,                    // origin at the center of the physics circle, radius from TERD_INFO
  update(dt, t, s),         // s = { vx, vy, angle, flying, spent, aiming }. The terd owns group.rotation.z:
                            // flying: bank into velocity and stretch; spent: follow s.angle; the lead only sets position
  setExpression(name),      // 'angry' | 'effort' | 'ouch' | 'dizzy'
  dispose() }
```

`foes.js`
```js
createEnemy(kind /* 0..3 */) -> {
  group,                    // origin at the center of the physics shape, exact sizes from the table above
  update(dt, t, s),         // s = { hp01, vx, vy, threatX, threatY, threatDist }: blink, track threat,
                            // fear face when threatDist < 3, bruised look below hp01 0.6, cracked below 0.3
  hit(strength01),          // flash and squash one-shot
  dispose() }
```

`world.js`
```js
createEnvironment(theme, bounds) -> { group, update(dt, t, camera), setQuality(tier), dispose() }
    // sky, sun, clouds, 3 parallax layers, ground with top at y = 0 and a thick front face, foreground props.
    // Gameplay happens at z = 0; nothing in front of z = 1.5 may cover the play area.
createBlock(mat, shape, w, h) -> { group, setDamage(level /* 0, 1, 2 */), dispose() }   // depth (z) 0.9
createStatic(w, h, theme) -> { group, dispose() }                                       // ledge, depth 1.4
export const LAUNCHER_REST_Y = 1.6   // pouch rest height above the launcher origin
createLauncher(theme) -> { group, forkLeft, forkRight /* THREE.Vector3 local band anchors */,
    setPouch(x, y, visible) /* world coords of the pouch */, update(dt, t), dispose() }
    // a slingshot built from two toilet plungers and underwear elastic; origin at ground, pouch rest about 1.6 up
```

`vfx.js`
```js
createVfx(scene, { tier }) -> {
  splat(x, y, kind, nx, ny, strength), stain(object3D, localX, localY, kind, localZ = 0.47) /* attached decal, capped */,
  debris(x, y, mat, shape, w, h, angle), poof(x, y, enemyKind), explosion(x, y, radius),
  trail(x, y, vx, vy, kind) /* call per frame while flying */, acid(x, y, radius, duration),
  dust(x, y, strength), confetti(x, y), ring(x, y, radius) /* shockwave */,
  update(dt, t), clear(), setQuality(tier), dispose() }
```

## 5. Audio (web/src/audio.js)

```js
createAudio() -> {
  unlock() -> Promise,      // call inside a tap handler; creates or resumes the AudioContext; never throws
  setMuted(bool), setMusicOn(bool), ready /* boolean */,
  play(name, { gain = 1, pitch = 1, pan = 0 } = {}),
  music(name /* 'menu' | 'game' | null */), duck(amount01), update(dt) }
```
Sound names: ui_tap, ui_back, stretch, launch, fart, whoosh, ability_boost, ability_split, ability_spray,
ability_acid, ability_slam, ability_bomb, splat, hit_wood, hit_glass, hit_stone, break_wood, break_glass,
break_stone, enemy_hit, enemy_die_soap, enemy_die_tp, enemy_die_spray, enemy_die_toilet, explosion, acid,
star, win, lose, score_tick, animal_0 .. animal_5 (short voice blips). All synthesized, no samples, no network.

## 6. Test hooks

When `window.__TERD_TEST__` is true before boot, the game does not start requestAnimationFrame. Instead:
`window.__terd = { ready /* Promise */, frame(n = 1) /* step n sim frames and render once */, goto(levelIndex),
menu(), state(), fire(angleDeg, power01), tap(), info() /* backend, draw calls, triangles */ }`.

## 7. Reporting format for every agent

Return at most 250 words: files written, what you ran and what you saw (test counts, screenshots you looked at),
deviations from this contract, open risks. No transcripts.


## 9. Additions made during the build (style v2 and v3)

**Art switch.** `web/src/game.js` imports all art from `web/src/render/art.js`:
`createAnimal, createTerd, createEnemy, createEnvironment, createBlock, createStatic, ART`.
`art.js` re-exports `sprites.js` (shipped). `tools/build.mjs --art 3d` resolves it to `art3d.js` (procedural models).
`ART = { flat, toneMapped }`: `flat` art is drawn unlit, unrotated and at its own size; `toneMapped: false` turns
renderer tone mapping off so sprite colours stay as painted.

**Extra members of flat art objects** (optional for 3D art):

```js
createAnimal(kind) -> { ...contract, flat: true,
  handRest: { x, y },   // where the hand is at rest, in the animal's own space (origin between the feet)
  reachBack,            // how far the sprite extends behind that origin
  hand(out) }           // world position of the hand in the current pose; the held terd is placed there
createEnvironment(theme, bounds) -> { ...contract, sky }   // sky: fallback clear colour
```

**Session.** `remaining() -> [{ kind, count }]` in firing order, `select(kind) -> boolean` brings the first terd of
that kind to the front (only in phase 'aim').

**Scene modes.** `game.mode`: 'level' while playing; 'menu' on title and map with flat art (nothing is rendered,
the page shows the paintings); 'title' and 'map' with 3D art.

**Sprites.** `web/assets/<name>.webp` and `web/assets/manifest.json` (`{ w, h }` plus, per kind of sprite,
`hand`, `feet`, `pivot`, `height` for throwers, `feet` for ground tiles, `anchor` and `focus` for plates, `art` for the
title painting). They reach the code as `URLS` and `META` from `web/src/assets.js` (virtual module `terd-assets`).

**Test hooks added.** `__terd.select(kind)`, `__terd.levelList()`, `state().mode`, `state().kind`, `state().selected`.

## 10. Additions for motion and controls (ADR-014, ADR-015)

Art interface, all optional (the 3D art set does not implement them, callers check first):

- `createAnimal(kind)`: `limbAngle()` radians the arm or head has turned; `hand(out)` now follows that turn.
- `createTerd(kind)`: `squash(strength01)` on impact.
- `createEnemy(kind)`: `sprite()` -> `{ name, w, h, ox, oy }` of the frame on show (for the shatter).
- `createBlock(...)`: `sprite` = `{ name, w, h }`, `update(dt)` (crack punch).
- `createEnvironment(...)`: `info()` -> `{ flows, glows, clouds, weather }`.
- `render/fx2d.js` `createFx2d(scene)`: `shatter, chips, puff, stars, splash, stain, release, count, update, clear,
  setQuality, dispose`. Used only when `ART.flat`.

Game intents: `pointerDown / pointerMove / pointerUp / cancelAim` (unchanged), `keyAim(dAngle, dPower)`, `keyFire()`,
`tapOrSkip()` (trick if one is left, else run 3x until the next throw), `buzz(pattern)`.

UI: `setPull(sx, sy, x, y, maxPx, power, armed)` or `setPull(null)`, `showSkip(null | 'offer' | 'on')`,
`clearPops()`, `setToggles(sound, music, haptics)`. Save gains `haptics` (default true).

Test hooks added to `window.__terd`: `tapOrSkip()`, `aim()` -> `{ active, keys, angle, power, lastPower, maxPx,
fast }`, `motion()` -> `{ hand, arm, pieces, stains, ambient, fast }`.

## 11. Loading (ADR-019)

`web/boot.js` is inlined before everything else and exposes `terdBoot`: `load(group)`, `file(path, low)`, `url(path)`,
`names(group)`, `core()`, `here(script)`, `ready(0..1)`, `open(title, tip, group)`, `close()`, `stuck(text, again)`, `busy`.
Groups: `start`, `w0` to `w3` (tools/build.mjs decides what is in them). `URLS[name]` gives a blob address once the sprite's
group is here and the plain file path before that. `tex(name)` may only be called for sprites that were preloaded. In
test mode (`__TERD_TEST__`) all worlds are loaded before `__terd.ready` resolves, so `goto(i)` stays synchronous.

## 12. New pieces, versions and generated stages (ADR-020, ADR-021)

Core (`tc_version()` is 3):
```
tc_set_rules(wind, bounce, boom: u32, size)      after tc_reset, before the first launch; 0, 1, 0, 1 = normal
tc_add_rotor(w, h, x, y, rate, phase) -> id      STATIC kind 5: a bar that spins about its middle
tc_add_jet(x, y, w, h, ax, ay, period, duty)     a box that pushes what moves; period 0 = always on, and in the preview
tc_add_portal(ax, ay, bx, by, r)                 two drains; event 12 WARP: x, y in, a, b out, c = kind
```
Enemy 5 is the Buckethead (0.80 x 1.05). STATIC kind 2 is a trampoline. Load order, and so ids: statics, bumpers, movers,
rotors, blocks, enemies (`firstPieceId(level)`).

Level fields added: `rotors`, `jets`, `portals`, `pickups` (`{ k: 'terd', kind, x, y }` or `{ k: 'star', x, y }`), `twist`
(`{ key, name, tip, icon, gravity, wind, bounce, boom, size, dark }`), `mode` (0 original, 1 Remix, 2 Twist, 3 generated),
`flips: false`, and `skin: 'boat'` on a mover. Session: `pickups[i].taken`, `extra` (points from stars).

`game.loadLevel(stage, label)` takes the stage itself. `ui.buildMap({ pages, levels, record, open, note, twist, selected, mode })`.
`ui.showResult({ ..., main: { label, icon, act }, more })`; the button's `act` comes back through `on.result(act)`.
Save format 2 keeps `levels: { id: [stars, best, remix stars, remix best, twist stars, twist best] }`, `open`, `endless`, `daily`.
Picture groups: `start`, `w0` to `w3`, `k0` to `k5` (the cast of a terd), `gear`, `castle`; `needs(stage)` lists them.
Test hooks: `goto(i, mode)`, `endless(run)`, `daily(day)`, `saved()`, `levelList(mode)`.

## 13. A King who fights back; snapshots; the tape of a game (ADR-022, ADR-023)
- **Core version 4.** New calls: `tc_set_boss(id, move) -> 0|1` (move 1 swat, 2 breath, 3 plunger, 4 guards, 5 shield;
  the enemy must exist), `tc_snapshot()` and `tc_restore() -> 0|1` (a copy of the whole world, restored as often as wanted).
- **Event 13 `BOSS`**: `[13, x, y, move, did, c, d, id]`, id = the King. `did`: breath 0 rest, 1 breathes in, 2 blows; plunger
  1 winds up (c, d = the spot he aims at), 2 lets go (c = the plunger's id); swat 2 (c, d = the way he sent it); guards 2
  (x, y = where the guard lands, c = its id); shield 1 up, 3 up and about to drop, 0 down, 2 down and about to rise, 4 a
  hit it stopped (x, y = where).
- **Body flags** 16 (`power`: he blows, or his shield is up) and 32 (`soon`: that is about to change, or he winds up).
- **Block material 4, plunger**: thrown by the King only. `tc_add_block` accepts it; level data must not use it.
- **Level data:** an enemy may carry `boss: 1..5` (`king('swat')(x, bottom)` in kit.js). `Session` calls `core.setBoss` for it.
  A stage with a boss may have up to seven throws.
- **Solutions** may carry `wait` on a throw: frames to wait on top of the usual 60 before it is made. The solver uses it
  where a King blows or shields; `window.__terd.replay` honours it.
- **Session.tape**: every throw as `{ f, k, a, p, t }`: the frame it was made at, the terd, angle and power in 1/10000
  (`fire` rounds to that, so a tape replays exactly), frames to the tap or -1. `sim/replay.js` plays one back
  (`runTape`, `TapePlayer`) and checks one from outside (`validTape`). `share/bytes.js` and `share/replay-code.js` turn
  bytes into codes with a checksum (`ATR1.…`).
- **Renderer:** `createEnemy(kind, boss)` (a King with a move turns his plunger hand to the thrower and has `lunge()`),
  `createBossFx(move, theme)` (breath, shield; null for the others), `createBlock(4, …)` is the thrown plunger.
- **Sounds:** `king_swat`, `king_blow`, `king_throw`, `plunger_hit`, `king_summon`, `shield_up`, `shield_down`,
  `shield_hit`, `king_laugh`, `king_ouch`; and for the pieces of ADR-020 `geyser_on`, `jet_lift`, `gust`, `drain_in`,
  `drain_out`, `bonk`, `sproing`, `bubble_pop`, `blade_hit`. `motion().heard` lists what the game asked for, `bossActs`
  counts BOSS events and `boss` says which breath or shield is on show.

## 14. Replays to watch, the Workshop, level codes, Ask Claude (ADR-023, ADR-024, ADR-025)
- **Core:** `Core.twin()` resolves a second world built from the same compiled module. Nothing is shared with the first.
- **Replays:** `TapePlayer.end` is the last throw's frame plus 2400; `TapePlayer.over(session)` is true when the tape did
  not fit or the game has not ended by then. `game.watch(tape)` plays one on the loaded stage; `game.onTapeEnd(failed)`
  fires only for those two cases. Otherwise the game ends through `onEnd` as always. `app.kind === 'watch'`.
- **Replay codes** `ATR1.`: u8 format 1; u8 kind (0 stage id, 1 daily day u32, 2 endless seed u32 + n u16, 3 a level
  code); u32 score; u8 stars; u8 throws; per throw varint frame delta, u8 terd, i16 angle, u16 power, varint tap + 1;
  u32 FNV-1a of all before it. base64url, no padding. Text in a code is ASCII with a u16 length.
- **A build:** `{ world, ground, twist, ammo: [0..5], pieces: [{ t, x, y, v }] }`. `PIECES[t]` gives `key, group, w, h, kinds`
  and what it may do (`stands`, `holds`, `wet`, `air`, `fixed`). x is the middle, y the bottom edge, both multiples of
  0.05 inside `AREA`. `TYPE[key]` is the index. The order of `PIECES`, `GROUNDS` and `TWIST_KEYS` is part of the code
  format: add at the end only.
- **Level codes** `ATL1.`: u8 format 1; u8 world, ground, twist; u8 n + n terds; u8 m + m pieces of four bytes (type,
  (x + 3.2) / 0.05, y / 0.05, variant); u32 proof score; u8 throws and the tape as above; checksum.
- **Functions of `levels/custom.js`:** `place(build, t, x, y, skip)` (where a piece would land, or null), `settle(build)`,
  `problems(build)` (sentences), `wellFormed(build)`, `toLevel(build)`, `packLevel(build, proof)`, `unpackLevel(code)`,
  `proven(core, build, proof, runTape)` (the level with its stars, or null), `standing(core, build, stability)`,
  `proofFrom(core, build, shots, replay, runTape)`, `fromWords(raw)` (a build from a loose description, or null),
  `tallest(build)`.
- **Solver** (`sim/solver.js`): `tryThrow(session, shot)`, `candidates(session, rng, limit)`, `quickSolve` (a generator),
  `solveNow`, `solveInSlices(core, level, { signal, budget, slice, onStep })`. A shot is `{ angle, power, tapFrame, wait }`.
- **Ask Claude** (`ask.js`): `sampler()` (the page's `sample`, or null; asked for once), `buildPrompt(wish, worlds)`,
  `askForLevel(sample, wish, worlds, { signal })` resolving `{ build, name, hint }` or rejecting `{ code }`, `sorry(code)`,
  `gone(code)`, `plain(text, most)`. The page declares the capability `sample`.
- **Camera:** `CameraRig.frameWithin(x0, x1, top, { l, r, t, b })` frames a rectangle between panels (pixels).
  `game.freeze({ top, insets })` holds the stage still under the Workshop.
- **Kept in the browser:** `angry-terds-shop-v1` = `{ build, proof, name }`, apart from the save.
- **Screens and elements:** `#editor` (`ui.show('build')`), `#ask`, `#codes`, `#replay-badge`, `#btn-build`, `#btn-codes`,
  `#btn-watch`, `#btn-share`. Sounds asked for: `place`, `erase`, `nope`, `coach`.
- **Test hooks:** `workshop(build)`, `bench()`, `at(x, y)`, `openCode(text)`, `last()`, `watching()`, `cutCode()`.

## 15. The Coach, the Decree, the storm world, the title in any frame, the site (ADR-026 to ADR-031)
- **Coach** (`coach.js`): `think(session, { rng, limit, prior })` (a generator of tried throws), `thinkNow`, `outcome`,
  `lineFor`, `describe`, `coachPrompt`, `shotFrom`, `askCoach(sample, session, tried, { signal })` (Claude may try at
  most five throws through the tool `try_throw`; its own throw stands only at 80% of the best listed value).
- **Decree** (`decree.js`): `playerRecord`, `decreePrompt`, `decreeFrom(raw, worlds)`, `decreeStage(base, decree)`,
  `ruleLine`, `kept`, `fair`, `terms`, `askDecree`. A decree is played as kind `decree`; nothing of it is saved.
- **Gusts:** `kit.gust(x, y, w, h, ax, period = 3.2, duty = 0.5)` is a wind jet with `period` and `duty`; the core's
  `Jet::is_on(time)` decides, the renderer eases `up` from the same clock. Core unchanged (VERSION 4).
- **Long-range stages:** a level may carry `wide: true`, `mid` (the mirror line of its Remix) and wider `bounds`
  (`maxX` 14). Only levels 4 to 10 of world index 4. `game.motion().fit`, `.ppu` report how a stage is framed.
- **Calling a throw off:** `aim.FIRE_THRESHOLD = 0.2`; `input` reports `abort` (second pointer, right button, context
  menu); `game.abortAim()`, `game.cancelAim(said)`, `motion().cancels`; `ui.setPull(sx, sy, x, y, maxPx, power, armed,
  offer, zone)`; elements `#pull-zone`, `#pull-cancel`.
- **Title layout** (`rules.js`): `titleLayout(w, h)` returns `{ wide, tight, artW, artLeft, logo, menuTop, menuLeft,
  menuW, playW }`; `PLAY_MIN = 240`, `PLAY_ROOMY = 286`; `fitScale(boxW, boxH, w, h)`. The page sets `--menu-k` on
  `#title` (`ui.fitMenu`); the menu's own box is `#title .menu`, its content `#title .menu-in`.
- **The site** (`tools/site.mjs` -> `site/`): `files.json` = `{ site, build, files: { path: { bytes, sha256 } } }`.
  The page gets `globalThis.terdSite = { build, sizes, reg, waiting, started, update(), onchange }` from
  `web/site/start.js`; inside Claude it is undefined. `sw.js` holds `BUILD` and `FILES: path -> [bytes, sha256]`,
  stores under `terds-<build>`, and understands the messages `terds:update` and `terds:build`.
- **Offline** (`offline.js`): `createOffline(site, { boot, onChange, env })` -> `{ state, look(), save({ asked }), tap(),
  words() }` or null; `storeOrder(groups, paths)`, `offlineWords(state)`, `pathIn(address, root)`. `state.phase` is one
  of `idle, saving, ready, held, failed, none`. Element `#btn-offline` in Settings; test hooks `offline()`, `offlineSave()`.
- **The Worker** (`deploy/worker.js`): bindings `FILES` (KV), `REPO`, `SITE_SHA`, `MANIFEST_SHA256`. KV keys
  `file:<sha256>` and `list:<sha256>`. Answers carry `x-terds-release` (the first 12 characters of the commit).

## 16. The Daily board (ADR-032)

On the site only. Inside Claude `createBoard` returns null, `__terd.board()` is null and no way in is shown.

- **Server** (`deploy/daily.js`, reached through `deploy/worker.js` for every path under `/api/`):
  - `GET /api/daily?day=<days since 2026-01-01>&sim=<8 hex>` gives `{ ok: true, day, rows: [{ who, code, at }] }`:
    at most 30 rows, best first, the earlier of two equal scores first. `who` is 20 hex, `code` a replay code.
  - `POST /api/daily` with JSON `{ key: <32 hex>, sim: <8 hex>, code: "ATR1..." }` gives `{ ok: true, who, best }`.
    Kept only if it betters that device's row. The code must be in the one spelling the game writes; the same
    throws under another key are refused (`taken`), whatever score or stars are claimed for them.
  - A refusal is `{ ok: false, why }`: `form`, `code`, `day`, `rules` (400), `elsewhere` (403), `path` (404),
    `method` (405), `taken` (409), `long` (413), `type` (415), `slow` (429), `full`, `off`, `down` (503).
  - Bindings: `DB` (D1), `SIMS` (fingerprints that have a board, separated by commas), `RATE` and `READS` (optional
    rate limits by address: posts, and reads that reach the database).
  - Table `daily (day, sim, who, score, code, run, at)`, primary key `(day, sim, who)`, unique `(day, sim, run)`;
    `run` is 32 hex of a SHA-256 over the bytes of the throws. Table `boards (day, sim, n)` counts a board's rows.
  - A board is answered from the isolate's memory for 5 s (300 s for days before yesterday); a post forgets the
    answer in the isolate that took it. `forget()` is for tests.
- **Page** (`web/src/board.js`): `createBoard(site, { sim })` gives `{ sim, me(), load(day), post(code) }`.
  `rowsFrom(data, day)` keeps only well-formed codes of a Daily game of that day, one per player, best first.
  `confirmRows(rows, { holds, show, known, want = 10, budget = 3000 })` plays rows back one a turn; a row is
  `wait`, then `ok` or gone. `holds` (main.js) asks for a win with the row's score and stars and `sameThrows` between
  the throws played and the throws listed. `withMine(rows, { who, code }, day)` puts the device's own fresh post
  among rows the server still answered from memory. Errors are `BoardError` with `kind`: `offline`, `slow`, `full`, `down`, `taken`,
  `rules`, `refused`; `boardWords(error)` is what the sheet says.
- **Device:** localStorage `angry-terds-board-key` holds the key (made at the first post). The save's `daily` has
  `code` (the best game of day `last` that fits a code), `posted` (the score of it the board has) and `sim` (the
  rules it was played under; under other rules `code` and `posted` are dropped at start).
- **Rules fingerprint:** `SIM` from the build's virtual module `terd-sim`: SHA-256 over `web/src/sim/*.js`,
  `web/src/levels/*.js` and the physics core, first 8 hex. `tools/build.mjs` prints it ("rules ...").
- **Sheet:** `ui.showBoard`, `boardRows`, `boardStatus`, `boardPost`, `setBoard`. Rows are built with textContent.
  Handlers: `board`, `boardPost`, `boardClose`, `boardWatch(i)`; the result sheet's second button for a Daily game
  is `{ label: 'DAILY BOARD', act: 'board' }`.
- **Test hooks:** `__terd.board()` gives `{ open, day, sim, status, bad, post, door, rows: [{ place, name, score, state }] }`,
  `__terd.boardOpen(day)`.
- **Site build:** `site/_worker/worker.js` and `daily.js` are the Worker's modules; `files.json` names them in
  `worker`, the main module first. A device does not store them.

## 17. The height of the page on an iPhone; stars (ADR-033)

- **`web/fill.js`** is a plain script, inlined by `tools/build.mjs` before `web/boot.js`. It sets
  `globalThis.terdFill = { fillFor, check, state, say, onchange }`.
  - `fillFor({ standalone, sw, sh, iw, ih, top, bottom, atTop })` gives `{ gap, full, why }`. `gap` 0 leaves the page
    alone and `why` says why: `tab`, `window`, `fits`, `odd`, `edge`, `bar`, `end`. Otherwise `why` is `short` and
    the page should be `full` CSS pixels tall, `gap` more than it is. It is only ever asked about a page that is
    not filled.
  - **The rule:** a fill is decided once, from the page as it was before, and stands for its frame (the same kind
    of page, as wide as it was, within 8 pixels). A filled page is never judged by what it measures. A change of
    frame gives the fill up; a new one needs two looks that agree, 100 ms apart. Only the first look of a page
    fills at once.
  - **The counter:** a frame filled a third time within four seconds, or seven fills within a minute, turn the
    script off until the page is loaded again (`why` is `unsteady`, `frozen` is true). A frame's name is the kind of
    page and its width in steps of 8 pixels; a refusal (`scrolls`) is kept under that name too.
  - `state()` gives `{ on, gap, full, why, sure, shown, was, frozen, fills, seen }`. `was` is the height the fill
    was decided from. `shown`: the page then read as tall as the screen. `sure`: that, or the page was asked to
    scroll and did not move. `why` is `scrolls` after one that did (final for the visit), `turned` while the page is
    measured again after a turn. `seen` is the latest measurement. `say()` is the line Settings shows.
    `onchange(state)` is called when any of it changes.
  - The scroll question is asked only of a filled page that still reads short: 640 ms after the fill and once more
    at 2.4 s. The page is scrolled back only if the question moved it. Nothing listens for `scroll`; a page that a
    text field moved is put back on `focusout`, when nobody is typing.
  - It keeps `angry-terds-top` = `1` on the device once the app was seen lying under the status bar.
- **Styles.** `--edge-t`, `--edge-r`, `--edge-b`, `--edge-l` are the insets as the system gives them. `--safe-t` and
  the other three are what the layout keeps clear of; they are the same except in `html.fill`, where `--safe-b` is
  the larger of `--edge-b` and `--fill-gap`. In `html.fill` the document, `#app` and `#loader` are `--fill-h` tall,
  and the page's own background is `--foot`: the colour at the foot of what is on screen. `html.shown` is set with
  `state().shown` and styles nothing yet. `data-world` on the root element names the world on screen
  (`ui.setWorld`).
- **Rule for anything placed at the bottom:** use `--safe-b`, never `env(safe-area-inset-bottom)` or `--edge-b`.
  That is what keeps it out of a part of the screen iOS may not draw.
- **A star** is `<img class="star">` with the sprite `star` as its source, lit by the class `on`. Rows of three are
  made by `STARS(n)` in `web/src/ui/ui.js`. There is no `#i-star` symbol. A picture without a source is hidden, so
  none shows its description while its file is on the way.
- **Settings** has `#screen-info`: `ui.setScreen(words)`, on the site only: `terdFill.say()` and the build's name.

## 18. Two halves of one build; a start that fails (ADR-034)

- `tools/build.mjs` names the build: twelve hex digits of a SHA-256 over the script, the page's template,
  `web/fill.js` and `web/boot.js`. The page has it as `terdBoot.made`, the script as `MADE` from the module
  `terd-made`. The script has the name in exactly one place, as long as the placeholder it replaces.
- `web/src/main.js` compares the two before anything else. If they differ: one `location.reload()`, remembered in
  `sessionStorage` under `terds-mixed` (cleared by a start that works); after that, or where nothing can be
  remembered, the sheet, with LOAD IT AGAIN going to the same page with `?fresh=<MADE>-<time>`.
- `tools/site.mjs` writes `./app.js?v=<12 hex of the script's SHA-256>` into the site's page, in the preload and in
  the script tag. `deploy/worker.js` and `web/site/sw.js` go by the path alone.
- The sheet (`#fatal`, `#fatal-msg`, `#fatal-detail`, `#fatal-again`) is written by `sheet(message, detail, again)`
  in `web/src/main.js`, which needs only the first three and makes the button itself where a page has none. The
  browser is named as the cause only for an error marked `needs: 'graphics'` or where `WebAssembly` is missing.
