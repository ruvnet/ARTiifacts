# ADR-003: three.js r187 WebGPURenderer with a WebGL2 fallback

## Status
Accepted

## Date
2026-12-25

## Context
The brief asks for high-end web graphics with WebGPU and WebGL, on phones where WebGPU support varies.

## Decision
Use `THREE.WebGPURenderer` from three.js r187. It uses WebGPU when available and otherwise its WebGL2 backend. There is one shading path: built-in materials and TSL node materials. No raw GLSL, no `ShaderMaterial` or `onBeforeCompile`, no `EffectComposer`. If initialization fails, `boot.js` retries with WebGL2 forced.

## Alternatives considered
- Classic WebGLRenderer only: lost because it gives no WebGPU path.
- Dual renderers with duplicated shaders: lost because every effect would be written and tested twice.
- 2D canvas: lost because it cannot deliver the lit, shadowed 3D diorama and 3D menu buttons.

## Consequences
Good:
- One set of materials serves both backends.
- Devices without WebGPU still play.

Bad:
- GLSL-based addons and examples cannot be used.
- r187 node APIs must be checked against the installed source.
- Headless test runs have no GPU, so the WebGPU path may only be attempted, not proven, in CI.
- Post effects are limited.

## Verification
V-003 `backend-boot`: headless Chrome renders a first frame on the WebGL2 backend and `__terd.info()` reports the backend; the WebGPU path is attempted and its result recorded. V-003b `shader-ban`: a source search finds no `ShaderMaterial`, `onBeforeCompile` or `EffectComposer`.

Evidence: the same build passes the visual run on WebGL2 and on WebGPU (reports under `artifacts/visual/`); captures of the same frames differ only by animation timing. One r187 trap found and recorded in ADR-012.

## Related ADRs
ADR-004, ADR-007, ADR-009, ADR-011
