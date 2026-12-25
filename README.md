# ARTiifacts

Source for interactive artifacts.

| Project | What it is |
| --- | --- |
| [glyph-reef](glyph-reef/) | Live ASCII animation: nine scenes from one Rust core (WebAssembly, with a JavaScript build of the same core as fallback), WebGPU / WebGL / Canvas renderers, a Studio that turns photos and three.js scenes into glyphs, and glyph conversion on the GPU. |
| [angry-terds](angry-terds/) | A slingshot physics game, played at [terds.ruv.io](https://terds.ruv.io/): animals fling terds at toilets across 50 levels in five worlds (150 solver-checked stages), with a level Workshop, replays as codes and offline play. Rust/WebAssembly physics (rapier2d), three.js on WebGPU or WebGL2, sprites cut from paintings. |

Each project folder carries its own README, build script and tests. Built output is committed (`dist/`, or `site/` for
angry-terds) so a project can be served as it is.
