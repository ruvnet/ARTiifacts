# ARTiifacts

Source for interactive artifacts.

| Project | What it is |
| --- | --- |
| [glyph-reef](glyph-reef/) | Live ASCII animation: nine scenes from one Rust core (WebAssembly, with a JavaScript build of the same core as fallback), WebGPU / WebGL / Canvas renderers, a Studio that turns photos and three.js scenes into glyphs, and glyph conversion on the GPU. |

[![Glyph Reef: eight three.js scenes drawn as live ASCII glyphs](glyph-reef/docs/scenes.jpg)](glyph-reef/)

Each project folder carries its own README, build script and tests. Built output is committed under `dist/` so a
project can be served as it is.
