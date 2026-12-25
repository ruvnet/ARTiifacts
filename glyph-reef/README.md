# Glyph Reef

Live ASCII scenes rasterised to a glyph grid: a reef, a jellyfish drift, a winter tree, a night rain walk,
a campfire, a spiral galaxy, a retro horizon, a turning sculpture, and a studio that redraws any picture you upload.

## Layout

| Path | What it is |
| --- | --- |
| `reef-core/` | Rust simulation and glyph rasteriser for every scene. No dependencies, no imports. Builds to WebAssembly, and from there to JavaScript. |
| `reef-core/src/lib.rs` | The reef scene, the `Stage` trait and the C ABI. |
| `reef-core/src/gfx.rs` | Shared glyph canvas: cells with a depth buffer, stroked lines, shaded chains and discs. |
| `reef-core/src/jelly.rs`, `tree.rs`, `rain.rs`, `fire.rs`, `galaxy.rs`, `synth.rs`, `sculpt.rs` | The other animated scenes. |
| `reef-core/src/photo.rs` | The studio: a host-supplied picture drawn as glyphs, with motion, edge strokes and colour modes. |
| `template.html` | The page: WebGPU, WebGL and Canvas renderers, the engine adapter, glyph effects, and the phone-first controls. |
| `build.js` | Translates the wasm to JavaScript, minifies it, and inlines both builds of the core into `dist/index.html`. |
| `package.json` | The two build tools: `binaryen` (wasm-opt, wasm2js) and `terser`. |
| `tests/e2e.py` | Headless Chromium check of the built page: renderers, scenes, effects, controls, storage, the studio, saving, fallbacks. |
| `tests/pictures/` | Three generated pictures the studio checks upload: a photo-like scene, line art on white, a dark logo on transparency. |

## Build

```sh
rustup target add wasm32-unknown-unknown
(cd reef-core && cargo build --release --target wasm32-unknown-unknown)
npm install            # binaryen and terser, build-time only
node build.js          # writes dist/index.html (about 830 KB) and dist/rv/*.wasm (1.0 MB, fetched only on demand)
```

## One core, two ways to run it

Some viewers forbid compiling WebAssembly (a content security policy without `wasm-unsafe-eval`, or
a phone in a hardened mode), and a visitor can also switch Sim to JavaScript by hand. Earlier
versions fell back to a hand-written JavaScript port of the reef alone, which left every other
scene locked. Now the build translates the wasm itself:

1. `wasm-opt` lowers the three post-1.0 features Rust emits (bulk memory, saturating float-to-int,
   sign extension) to plain WebAssembly 1.0.
2. `wasm2js` turns that module into JavaScript, which the build wraps as a factory, `GlyphCore()`.
3. `terser` minifies it to about 384 KB.

The page tries WebAssembly first and calls `GlyphCore()` only if that fails or Sim is set to
JavaScript. Both expose the same exports, so one adapter (`coreEngine`) serves both, and no scene or
option is ever locked. The JavaScript build draws the same frames (the end-to-end run compares all
nine scenes glyph for glyph) at two to four times the processor cost once warm: the reef costs about
6 ms a frame against 1.5 ms. If the simulation still falls behind, density steps down by itself.

The reason WebAssembly failed is kept and shown under Options, System.

## Test

```sh
(cd reef-core && cargo test --release)
python3 tests/e2e.py   # needs: pip install playwright, and a Chromium build (path at the top of the file)
```

`tests/e2e.py` runs 233 checks against `dist/index.html`: all 27 renderer and scene pairs with the full
effect chain on, the real controls on a 390 by 844 touch viewport, option storage (including options
saved by older versions and garbage), the no-GPU and reduced-motion fallbacks, both engines (every
scene's JavaScript frame equal to its WebAssembly frame, a run with WebAssembly blocked where each
chip must open its scene, and a visit that saved Sim as JavaScript), and the studio end to end:
upload, framing, tone, picture cycling, reload, drop, removal, and saving a PNG through a stubbed
host on both WebGL and WebGPU.

Six Rust tests:

- a four-minute reef soak across five grid, fish and arm configurations
- a 150-second soak of each other scene across three or more grids, with taps and the motion and colour settings changed mid-run
- paired fish do not sit on top of each other
- the big jellyfish stays in frame and comes to a call
- the studio inks the bright half of a known picture, keeps its colour, inverts on request and never inks a transparent margin
- the random generator and cell hash still produce their original values, which saved seeds depend on

Every soak asserts that state stays finite, glyphs stay printable ASCII and the frame never goes empty.

## First screen

The page opens on the Tree scene, its needles spelling `rUv` (`Needles: Classic` in the Scene tab brings the plain
glyphs back; in the core it is `reef_set(2, 1)`). The letter depends on the cell, not the needle, so rows stay
readable while the tree turns. three.js is fetched the first time the Studio opens, not on load.

## Deploying to xmas.ruv.io

`wrangler.jsonc` serves `dist/` as static assets on a Cloudflare Worker, with no server code, and claims
`xmas.ruv.io` as a custom domain. The `ruv.io` zone has to be in the account you deploy from.

```
npm install && node build.js
npx wrangler deploy
```

## Moving pictures (three.js)

All eight Studio pictures are real 3D scenes drawn by three.js 0.187 with its WebGPU renderer: Neon city, Visor,
Back alley, Night rider, Arcology, Neon gate, Data tunnel, Wire globe. Each frame is rendered into an off-screen
target, read back with `readRenderTargetPixelsAsync`, thickened by one pixel, gamma corrected with a black point,
then handed to the Rust core as the next frame of a moving picture (`image_alloc` + `reef_set(5, 1)`). The core
turns it into glyphs exactly as it does an uploaded photo, so every Studio control still applies.

- Shaders are written in TSL, three's node language, so one source compiles to WGSL on WebGPU and GLSL on
  WebGL 2: lit and blinking windows, a banded sun, a streaming ground grid, a rim-lit globe, data streams on
  the tunnel wall, searchlight cones, flickering signs, a scanning visor. All of them read one clock uniform
  set from the simulation time, so a frame is reproducible from seed and time.
- Glow: a `RenderPipeline` with three's bloom pass (`three/bloom.js`, 6 KB, built from
  `examples/jsm/tsl/display/BloomNode.js`). `3D glow: Sharp` in the Scene tab turns it off.
- Files: `dist/three/three.webgpu.js`, `three.core.js`, `three.tsl.js`, `bloom.js`, 1.16 MB minified in total,
  fetched from beside the page the first time the Studio opens. Nothing is fetched from another host.
- Backend: WebGPU where the browser has it; three.js falls back to WebGL 2 by itself. The System tab names the
  backend in use.
- Fallbacks: until the first 3D frame lands, and whenever three.js cannot load or start, the picture's still
  drawing is shown. If only `bloom.js` fails, the scenes run without glow. If the GPU device is lost the
  drawings take over and three.js is started again once, 2 s later. `3D pictures: Still` forces the drawings.
- Cost: see the measurements under "Glyph conversion on the GPU". An earlier version of this file quoted 1.4 to
  2.4 ms a frame; that was only the time the page's own thread spent, not the time the GPU took to finish.
- Match style judges a 3D picture by its still drawing, so its answer does not change from frame to frame.

## Glyph conversion on the GPU

The core's path reads the whole rendered scene back (two by four pixels a cell), thickens it on the CPU and hands
it to the Rust core. The GPU path adds one pass instead: a fragment for every glyph cell measures six tones inside
the cell, picks the glyph and the colour, and writes them into a grid one texel a cell. It is a render pass written
in TSL, not a compute shader, so the same source runs on WebGPU and WebGL 2.

| Tier | When | What crosses to the CPU |
| --- | --- | --- |
| direct | page renderer is WebGPU; three.js is started on that same device | nothing: the page's glyph shader binds the grid texture as it is |
| cells | any other pairing, or Trails, Mirror or a glyph set is on | the grid only, cols x rows x 4 bytes (an eighth of the scene) |
| core | 3D glyphs: Core, RuVector fit, Glitch, Rain, or a tap ripple in progress | the whole scene, as before |

- The shader ports the core's rules: tone ramp, contour strokes from the eight neighbouring cells (Edges), Drift and
  Wave, the five colour modes, exposure and contrast. Glitch, Rain and ripples stay in the core.
- Glyph fit in the shader is exact: a loop over all 94 shapes for every cell.
- Before the pass is trusted it is proved: one grid is drawn and read back inside a WebGPU error scope, and any
  validation error, out-of-range glyph or empty grid turns the path off with the reason shown in the System tab.
- Read-backs run one at a time with a 4 s limit, and a three.js start that is overtaken by a renderer change is
  discarded. Both came from a real stall found while testing.
- The scene is drawn at four by six pixels a cell. If the frame rate stays under 40 for 3 s it drops to two by three.

### Glyph fit: what was measured

`Glyph fit test` in the System tab (and `__reef.bench()`) times three matchers on the same cells of the picture on
show. Headless Chrome on a software GPU, 130 x 153 grid, 700 to 1,900 structured cells a frame:

| Matcher | Time a frame | Picks the true nearest glyph |
| --- | --- | --- |
| 4096-entry table (built once by ruvector) | 0.1 ms | 54 to 61% of cells, 7 to 11% more shape error |
| Scan of all 94 shapes in JavaScript | 1 to 4 ms | 100% |
| RuVector index searched for every cell | 11 to 40 ms | 100% |

So the table was fast and wrong for four cells in ten, and an index is the slow way to search 94 vectors. The
default (`Glyph fit: Exact`) is therefore a plain scan inside the Rust core (`vecs_alloc` + `reef_set(7, 1)`), with
`Table` and `RuVector` kept as options so the comparison can be rerun. RuVector fit works through `reef_set(6, 1)`
and `reef_probe()`, which publish every cell's six tones after a render.

### Frame time: what was measured

Same machine, whole frames awaited to completion, milliseconds, two to four runs:

| Path | WebGPU (SwiftShader) | WebGL 2 (SwiftShader) |
| --- | --- | --- |
| core | 325 to 410 | 144 to 178 |
| GPU, full scale | 344 to 394 (direct) | 173 to 211 (cells) |
| GPU, half scale | 224 to 313 | 134 to 156 |
| putting a finished grid on screen (every path pays it) | 129 to 217 | 73 to 88 |

On a software GPU the read-back was never the bottleneck: rasterising the scene and the page's own glyph and bloom
passes are. At full scale the GPU path is within noise of the core; at half scale it is 10 to 30% faster. None of
this says what a phone GPU will do. Run the test on the device and read the line it prints.

### Where the approach came from

Found with `npx skills find` (skills CLI 1.9.1) and read as reference only; no code from them is shipped and
none of their scripts were run.

- `dgreenheck/webgpu-claude-skill@webgpu-threejs-tsl`: TSL node materials, `RenderPipeline` bloom, device loss.
- `iart-ai/web-animation-skills@ascii-animation`: injectable time and fixed seed for reproducible frames.
- `cloudai-x/threejs-skills@threejs-postprocessing`: read, not used (it targets the older WebGL composer).

## Scenes

| Id | Scene | Option a | Option b | Colour family | Motion setting | Tap |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | Reef | fish, 1 to 3 | arm density | fish: 0 clown, 1 azure, 2 rose, 3 lime, 4 mixed | current | drops food |
| 1 | Jellyfish | jellies, 1 to 5 | tentacle density | big jellyfish: 0 violet, 1 rose, 2 teal, 3 amber | current | calls the big one over |
| 2 | Tree | lights: 0 off, 1 warm, 2 colour | snow amount | foliage: 0 green, 1 frost, 2 gold, 3 blossom | wind | spins the tree |
| 3 | Rain | rain amount | wind: 0 calm to 2 gale | umbrella: 0 red, 1 yellow, 2 teal, 3 violet | walking pace | lightning |
| 4 | Fire | size, 0.7 to 1.5 | spark rate | flame: 0 ember, 1 blue, 2 green, 3 violet | wind | stokes the fire |
| 5 | Galaxy | arms: 2, 3 or 5 | star density | 0 classic, 1 ember, 2 emerald, 3 orchid | spin | a supernova where you tap |
| 6 | Horizon | sun: 0 stripes, 1 ring, 2 twin | terrain: 0 flat, 1 hills, 2 peaks | 0 sunset, 1 neon, 2 toxic, 3 gold | speed | a burst of speed and a comet |
| 7 | Sculpt | form: 0 torus, 1 links, 2 gyroid, 3 blob, 4 cube | finish: 0 matte, 1 gloss, 2 bands | material: 0 pearl, 1 gold, 2 jade, 3 rose | spin | spins it |
| 8 | Studio | motion: 0 still, 1 drift, 2 wave, 3 glitch, 4 rain | edges: 0 off, 1 soft, 2 bold | 0 photo, 1 vivid, 2 mono, 3 poster, 4 invert | motion | a ripple from the tap |

How the newer scenes draw:

- **Fire** is stateless: a teardrop mask times scrolling value noise gives heat per cell, heat picks glyph and colour.
- **Galaxy** splats about 5,200 star particles additively into a float buffer, then tone-maps each cell to a glyph, so crowded cells glow.
- **Horizon** projects a 25 by 23 sheet of vertices and strokes its edges far to near with direction-aware glyphs.
- **Sculpt** sphere-traces one ray per cell against a signed distance function (at most 30 steps), shades from the surface normal, then strokes wherever a cell sits in front of its neighbour.
- **Studio** averages the picture into one block per cell at start-up, so a frame is one fetch per cell plus a Sobel pass for edge strokes.

To add a scene, implement `Stage` in a new module and give it an id in `make`.

## Host interface

The wasm module exports `memory` and these functions:

| Export | Purpose |
| --- | --- |
| `stage_init(scene, cols, rows, aspect, seed, a, b)` | Build a scene. `a` and `b` are its two options. |
| `reef_init(cols, rows, aspect, seed, fish, arm_scale)` | Shorthand for scene 0. |
| `reef_step(dt)` | Advance the simulation by `dt` seconds (clamped to 0.05). |
| `reef_render()` | Rasterise into the cell buffer. |
| `reef_cells()` | Pointer to `cols * rows * 4` bytes: r, g, b, glyph (ASCII code minus 32). |
| `reef_lure(x, y)` | A tap at a world position. |
| `image_alloc(w, h)` | Reserve an RGBA picture of `w` by `h` pixels (each capped at 2048) and return where to write it. The studio reads it at the next `stage_init`. Alpha below about 94% marks a pixel as outside the picture. |
| `reef_set(param, value)` | `param` 0 sets the scene's motion multiplier, 1 its colour family. The studio adds 2 exposure in stops and 3 contrast. All apply live. |
| `reef_stat(i)` | 0 world width, 1 headline rate, 3 and 4 scene counts, 5 glyphs, 6 time. |

The JavaScript build exports the same names. The cell buffer pointer is stable until the next init. Memory can grow during a step,
which detaches any `Uint8Array` view on it, so the host rebuilds its view when
`view.buffer !== memory.buffer`.

## Page options

The controls are built for a phone: the canvas fills the screen, a dock at thumb reach holds the scene
chips and six actions (Options, Pause, Remix, Reset, Save or Copy, Hide), and Options opens a sheet with five tabs.
The dock is drawn as a text-mode table: one frame with plus signs on its corners and square cells that share borders.
Reset unfolds a row of three scopes (Look, Scene, All) and Undo, which takes back the last reset or remix.
Each action cell carries a one-colour line icon over its label, and arrows at either end of the scene row page it.
The options sheet floats over the scene, which stays full screen behind it. Glyph size (Huge to Tiny) and Font are under Glyphs;
Menu size and Menu font, which scale and restyle every control, are under System.
In the Studio scene the dock grows a row: Upload image, Next picture, Remove.

| Tab | Options |
| --- | --- |
| Scene | scene, its two options, its colour family, Shuffle (new layout seed); the Studio adds picture, framing, exposure, contrast |
| Motion | speed, the scene's motion setting, trails, mirror (off, mirror, kaleido) |
| Glyphs | glyph style (Classic, Binary, Ramp, Code, Words), the words to draw with, font, density |
| Colour | look (Natural plus seven grades), hue rotation, hue cycle, backdrop, bloom, CRT |
| System | renderer, simulation engine, fullscreen, export (Save PNG, Save text, Copy text), reset |

Remix picks a new look, backdrop, hue, glyph style, trails, mirror, colour family and seed in one tap.
Options persist in `localStorage` under `glyph-reef-options`; unknown or out-of-range values are dropped on load.

### ruvector and rvlite

Two of the author's vector stores run in the page as WebAssembly, fetched from `rv/` beside it on first use.
The `ruvector` npm package itself is Node-native and cannot run in a browser, so its browser build `@ruvector/wasm` is used.

- **Glyph shapes, `@ruvector/wasm` 0.2.1.** Each glyph is a 6-number vector: how much ink sits in each of six parts of
  its cell. They go into a `VectorDB(6, 'euclidean', hnsw)`. The page asks it for the nearest glyph to each of the 4096
  possible six-part tone patterns (four levels each) and hands the answers to the core as a table (`shape_alloc`,
  setting 4). The core uses the table only for cells that have structure, two or more levels apart, and the tone ramp
  elsewhere. Building the table takes about 80 ms per font; a frame costs six extra reads per cell.
- **Style memory, `rvlite` 0.2.8.** A style is a set of options filed under an 8-number description of the picture it was
  made on (brightness, contrast, saturation, warmth, edge density, dark, bright and mid fractions). Match style searches
  an `RvLite` index by cosine distance for the three nearest and steps through them. Save stores the current style
  under the current picture, in `localStorage` (`glyph-reef-styles`, 40 at most).

Measured, not claimed: with 95 glyphs and at most 48 styles an exhaustive scan gives the same answers in similar time
(the end-to-end run compares the ruvector table with a scan, entry for entry). The stores earn their place only if these
collections grow. Where they cannot load, the page uses that scan and says so under Options, System.
On a smooth photograph Shape fit changes few glyphs; it shows on line art and hard edges.

### First screen and demo

The page opens on the Studio with a demo running: every 7 seconds it applies the next of eight
styles (`DEMOS` in `template.html`) to the built-in pictures and names it in a caption. Pause, or
opening Options, holds it on the current style. Changing any setting, Remix, Next picture or the
Demo button turns it off and leaves that style in place to work from; uploading a picture turns it
off for good. Options saved before this version open on the Studio once (`v: 2` marks the new format).

### Studio pictures

A picture reaches the Studio from the file picker, a drop on the page, or a paste. The page scales it
to at most 1024 pixels a side, then for each grid hands the core `cols * 2` by `rows * 4` pixels: two
samples across and four down for every cell. Fit shows the whole picture and leaves the margin
transparent; Fill covers the screen. On load the page checks two things: a dark picture on a
see-through background is put on white paper, and a picture with a light border turns Invert on, so
drawings on white come out as bright strokes on an empty screen.

Nothing is uploaded anywhere. A copy of at most 640 pixels a side is kept in `localStorage` under
`glyph-reef-image` so the picture is still there next visit; Remove deletes it. Eight built-in
pictures, all cyberpunk in one neon palette (Neon city, Visor, Back alley, Night rider, Arcology, Neon gate, Augmented eye, Wire globe), are drawn with canvas calls at the screen's own shape.

### Saving

Save PNG and Save text go through the host's `downloads` capability (`claude.use("downloads")`), which
the artifact declares. Where that is missing the dock button reads Copy and copies the frame as text.
WebGPU frames are read back from the composite pass; WebGL and Canvas frames come from `toBlob` in the
same task as a redraw.

### Glyph effects

`post(cells)` runs on the CPU between the engine and the renderer and returns the engine's buffer
untouched when nothing is switched on. In order:

1. **Mirror**: copies the left half over the right (and, for kaleido, the top over the bottom), swapping
   glyphs that have a twin (`/` and `\`, brackets, `b` and `d`).
2. **Glyph style**: swaps every glyph for the one of nearest ink weight in the chosen set. Ink weight is
   measured from the atlas, so it follows the font. Words mode spells the text over the heavy glyphs in
   reading order and leaves the light ones as texture.
3. **Trails**: an empty cell keeps a fading copy of what was last drawn there, thinning to `:` then `.`.

Copy and `text()` read the post-effect frame, so what you copy is what you see.

### Colour grade

The renderers share one grade, applied after bloom: a look is three hues picked by luminance (shadow,
mid, highlight) while brightness stays the scene's own, then a hue-rotation matrix, then scanlines and
grain. The WGSL composite pass, the WebGL fragment shader and the Canvas path (`grade()`) implement the
same maths.

## Renderers

- **WebGPU**: glyph pass at full resolution, quarter-resolution bloom (downsample plus two separable
  blurs), then a composite pass with the colour grade and CRT treatment. Frames are dropped, not queued,
  when more than two are still in flight on the GPU.
- **WebGL**: one pass, with a nine-tap glow sampled from the cell texture.
- **Canvas 2D**: `fillText` per glyph at a reduced grid, graded per colour in JavaScript. No bloom or CRT.

A lost GPU context is rebuilt up to twice before the page falls back to the next renderer.
