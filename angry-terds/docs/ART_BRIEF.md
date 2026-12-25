# Angry Terds: art brief (render modules)

> Status: this brief is for the procedural 3D art set (`node tools/build.mjs --art 3d`). The shipped build draws
> sprites cut from the reference paintings instead (ADR-013, `docs/style/STYLE.md`).

Read with docs/CONTRACT.md section 4 (the API) and docs/DESIGN.md "Art direction". This file is the look.

## Look in one line

Claymation toy diorama: chunky rounded forms, saturated warm palette, glossy wet terds, big expressive eyes with
heavy brows, cartoon gross-out that is cute and never realistic.

## Hard rules

1. Build everything from `web/src/render/kit.js`: `PAL`, `TERD_LOOK`, `clay / gloss / glassy / flat`, cached
   geometry `G.*`, `part()` + `fuse()` (vertex-colored fused meshes, one draw call per rigid part), `makeFace()`
   with `EXPR` expressions, `stretchBetween()`, `canvasTex()`, `makeRng()`, easing helpers. Read kit.js fully first.
   If you need a kit change, do not edit kit.js: tell the coordinator.
2. Camera looks down -Z at the XY gameplay plane from the front, slightly above, perspective FOV about 30.
3. Physics things (terds, enemies, blocks, statics) are built FACING THE CAMERA: their outline in XY must match
   the collider exactly (sizes in CONTRACT.md), centered on the origin, with the face on the +Z side.
   They rotate about Z with physics, so never assume "up".
4. Animals are not physics bodies. Forward is local +X, feet at y = 0. The lead turns them about Y by about
   -0.6 rad so they are seen in 3/4 view from the front right: design them to read from that angle.
5. Rigid parts get fused (`fuse`), only moving parts stay separate meshes. Budgets per instance:
   animal <= 18 draw calls / 9k triangles, terd <= 12 / 4k, enemy <= 14 / 6k, block <= 2 / 400,
   launcher <= 8, environment <= 45 draw calls / 60k triangles, all vfx <= 10 InstancedMesh, <= 700 live particles.
6. `update()` is allocation-free: no `new`, no array literals, no closures created per frame.
7. No Math.random, Date.now, performance.now. Use `makeRng(seed)` and the `t` passed to update.
8. Works on both backends of THREE.WebGPURenderer. No custom GLSL, no ShaderMaterial, no onBeforeCompile.
   Node materials and TSL are allowed only if you verified them on `--backend webgl` AND `--backend webgpu`.
9. Faces and tiny details do not cast shadows. Bodies do. The ground and blocks receive.
10. All characters are original. Do not imitate any existing game, film or brand character.

## Checking your work (mandatory, look at the images yourself with the Read tool)

```
node tools/shot.mjs "m=creatures&f=createAnimal&k=0,1,2,3,4,5&yaw=-0.6&t=1&spacing=2.4" artifacts/art/animals.png --w 1300 --h 420
node tools/shot.mjs "m=creatures&f=createTerd&k=0,1,2,3,4,5,6,7&y=0.6&spacing=1.3&t=0.5&cy=0.6" artifacts/art/terds.png --w 1200 --h 300
node tools/shot.mjs "m=foes&f=createEnemy&k=0,1,2,3&y=0.8&spacing=2&t=0.5&s={\"hp01\":1,\"threatDist\":9}" artifacts/art/foes.png --w 1000 --h 380
node tools/shot.mjs "mode=env&m=world&f=createEnvironment&k=0&t=1" artifacts/art/env0.png --w 1000 --h 600
node tools/shot.mjs "mode=vfx&m=vfx&do=v.splat(0,1,0,0,1,1)&t=0.25" artifacts/art/vfx-splat.png --w 700 --h 450
```
`tools/gallery.js` documents every query parameter (`pose`, `late`, `s`, `a`, `mid`, `theme`, camera overrides).
Add `--backend webgpu` to run the same shot on the WebGPU backend. The JSON it prints includes draw calls,
triangles and console errors; exit code 1 means the page logged an error. The box has 2 shared CPU cores:
take the shots you need, not dozens, and keep `--w/--h` modest.

## creatures.js: six animals and eight terd kinds

Animals are about 1.5 units tall (elephant 1.9), toy proportions: big head, small body, stubby limbs.
Each needs one unmistakable silhouette feature and secondary motion.

| kind | who | look | signature motion |
|------|-----|------|------------------|
| 0 | Mango the monkey | brown fur, tan face plate and belly, round ears, long arms | long curled tail sways |
| 1 | Dolly the llama | cream wool made of lumpy spheres, long neck, banana ears, topknot, buck teeth | jaw chews sideways |
| 2 | Gus the hippo | lavender, huge snout with nostrils, tiny ears, big belly, stubby legs | ears flick, stubby tail spins |
| 3 | Hairball the cat | orange tabby stripes, pointed ears, whiskers, cream belly | tail curls, cheeks puff |
| 4 | Tiny the elephant | blue-grey, big pink-lined ears, tusks, trunk | ears flap, trunk curls; the trunk is the reaching limb |
| 5 | Bessie the cow | white with black spots, pink snout, small horns, bell, udder | tail tuft swishes, bell swings |

Animation contract:
- `update(dt, t)`: breathing (about 2% scale), blinking via the face, ear and tail secondary motion.
- `setAim(strength01, dirX, dirY, pouch)`: lean away from the target, crouch (squash y, widen xz), expression
  'effort', and one stretchy front limb (trunk for the elephant) reaches to `pouch` (a world-space Vector3; convert
  with a reused vector and `group.worldToLocal`). `strength01 = 0` returns to idle. `pouch = null` means no reach.
- `play('throw')` about 0.45 s lunge forward with stretch, then settle; `play('cheer')` two hops, arms up, 'happy';
  `play('sad')` droop for 1.5 s; `play('hop')` one hop in place (the lead moves the group along the queue).
- `lookAt(x, y)`: world point; pupils (and a little head turn) follow it.

Terds: origin at the center of the collider circle, silhouette inside the radius, face on +Z, default 'angry'.

| kind | r | look |
|------|---|------|
| 0 Classic Turd | 0.30 | glossy chocolate swirl of three stacked rounds with a curled tip, thick furious brows |
| 1 Loogie | 0.22 | translucent mint blob with bubbles inside, wobbles, small mean face |
| 2 The Squirts | 0.28 | mustard caramel sloppy blob with drips, queasy and angry |
| 3 Hurl | 0.28 | lime blob studded with orange and yellow chunks, one eye bigger than the other |
| 4 Dung Boulder | 0.46 | big dark matte ball with straw bits and two orbiting flies, heavy brow |
| 5 Cow Pie | 0.36 | plump olive-brown swirled pat, a wisp of green gas on top, grumpy |
| 6 spit glob | 0.16 | mini loogie, eyes only |
| 7 droplet | 0.10 | mustard teardrop, no face |

`update(dt, t, s)` with `s = { vx, vy, angle, flying, spent, aiming }`. The terd owns `group.rotation.z`:
while flying and not spent it banks its nose into the velocity and stretches along it (up to 1.25, volume
preserving); once spent it follows `s.angle` (physics roll) and goes 'dizzy'; while aiming it squashes a little
and shows 'effort'. The lead only sets position.

## foes.js: the Clean Team (smug until scared)

Default expression 'smug'. `threatDist < 3` gives 'fear' and pupils track the threat. Below hp01 0.6: bruised
(bandage or purple bruise, one brow droops). Below 0.3: cracks and 'dizzy'. `hit(strength01)` squashes and flashes.

| kind | who | collider | look |
|------|-----|----------|------|
| 0 | Soapy | box 0.80 x 0.50 | pink rounded soap bar, embossed oval, three bubbles bobbing on top, smug grin |
| 1 | Rollo | ball r 0.42 | toilet paper roll seen end-on (axis toward the camera): eyes above the cardboard tube, the tube hole is the mouth, a loose paper tail flaps |
| 2 | Spritz | box 0.50 x 0.95 | blue aerosol can, yellow cap and nozzle, canvas label, sweats when scared |
| 3 | Sir Flush | box 1.30 x 1.50 | porcelain toilet in profile inside the box: tank on the right, bowl facing left toward the launcher, seat lid flaps like a jaw, small gold crown, aqua trim |

## world.js: environment, blocks, statics, launcher

`createEnvironment(theme, bounds)`: sky backdrop (unlit gradient), sun or moon with glow, drifting clouds or steam,
three parallax layers that get lighter and bluer with distance, theme props, and the ground: top surface at
y = 0, thick front face down to y = -7 (a portrait phone shows a lot of ground), spanning bounds plus 30 on each
side and z from -14 to +3, receiving shadows. Only low foreground tufts may sit at z > 1.5 and they must stay below y = 0.3.
`update(dt, t, camera)` drifts clouds and shifts parallax layers with `camera.position.x`.

| theme | name | sky | props |
|-------|------|-----|-------|
| 0 | Backyard | noon blue to pale | rolling hedges, picket fence, a tree, flowers, a zoo sign |
| 1 | Bathroom Blitz | pink to cream tile wall with a round window | giant bathtub silhouette, shampoo bottle towers, towel rail, tile floor ground |
| 2 | Sewer Showdown | dusk violet to toxic green | brick arches, fat pipes dripping goo, grates, glowing puddles, brick ground |

`createBlock(mat, shape, w, h)`: depth 0.9, slightly beveled. Wood: plank grain (canvasTex), darker ends, nail
dots. Glass: translucent with bright edges and a diagonal sheen. Stone: speckled grey, chipped bevel.
Ball shape is a disc with its axis toward the camera (wood wheel, glass orb, millstone). Triangle is a prism
with the contract's vertices. `setDamage(1)` adds light cracks, `setDamage(2)` heavy cracks and a darker tint
(an overlay mesh is fine). Scale UVs by size so grain never stretches. Cache geometry by (mat, shape, w, h).

`createStatic(w, h, theme)`: chunky ledge, depth 1.4: grass-topped dirt, tiled shelf, or brick with a pipe.

`createLauncher(theme)`: a slingshot made of two toilet plungers planted in a mound (wooden handles in a V,
red rubber cups as the fork tips) with underwear-elastic bands and a small pouch. Origin at the ground,
fork tips near y = 1.75, pouch rest at exactly y = `LAUNCHER_REST_Y = 1.6` (export this constant).
`setPouch(x, y, visible)` takes WORLD coordinates. With `visible = false` the bands run fork to fork with a slight
sag. `update(dt, t)` gives the bands a damped twang after release.

## vfx.js: pooled, instanced, juicy

Signature moment: the splat. Stains stay for the whole level.
- `splat(x, y, kind, nx, ny, strength)`: droplet burst in the hemisphere around the normal, color from
  `TERD_LOOK[kind].splat`, plus a flat ground decal when y < 0.35.
- `stain(object3D, localX, localY, kind, localZ = 0.47)`: a splat decal parented to a block or enemy so it moves
  with it. At most 3 per object, 90 overall (recycle the oldest).
- `debris(x, y, mat, shape, w, h, angle)`: shards sized to the block: wood splinters, glass slivers that glint,
  stone chunks with dust.
- `poof(x, y, enemyKind)`: soap bubbles rising, toilet paper streamers and squares, blue mist with a flying cap,
  porcelain chunks with a water ring.
- `explosion(x, y, radius)`: flash, shockwave ring, smoke puffs, sparks. `ring(x, y, radius)`: shockwave only.
- `trail(x, y, vx, vy, kind)`: called every frame while a terd flies: kind-specific specks, drips or gas.
- `acid(x, y, radius, duration)`: bubbling lime pool that lasts `duration`.
- `dust(x, y, strength)`, `confetti(x, y)`.
- Fade by shrinking (instance color cannot carry alpha) unless you verified a node-material alpha on both backends.
- `setQuality(tier)` scales counts (0.45, 0.75, 1.0). `clear()` empties every pool.
