# ADR-001: Deterministic Rust/WASM simulation core behind a zero-import C ABI

## Status
Accepted

## Date
2026-12-25

## Context
The browser game, node tests and level solver must run one simulation and get the same floats. The page ships as one file, and per-frame paths must not allocate.

## Decision
The simulation is a Rust crate (`crates/terd-core`) built for `wasm32-unknown-unknown` with no wasm-bindgen. It exports `tc_*` C functions and needs zero imports (instantiated with `{}`). It holds one global world and advances in fixed 1/60 s steps. Body state (stride 16) and events (stride 8) are read as zero-copy Float32Array views over WASM memory. Time and randomness never come from the host.

## Alternatives considered
- JS physics (cannon-es, matter.js): lost because rules and physics would not sit in one deterministic compiled core; cannon-es is also a 3D engine for a side-view 2D plane.
- Prebuilt `@dimforge/rapier2d-compat` with rules in JS: lost because damage and scoring would cross the JS boundary per contact and split the source of truth.
- wasm-bindgen glue: lost because generated glue and imports add a build step and code to a module that only needs numbers and two buffers.

## Consequences
Good:
- Native cargo tests and browser runs exercise the same code.
- Instantiation is trivial, so the module can be inlined and loaded anywhere.
- No per-frame serialization.

Bad:
- The ABI, strides and event table are maintained by hand on both sides.
- Views detach when WASM memory grows and must be re-acquired.
- One global world means no parallel simulations within one instance.
- With `panic = abort`, a core panic ends the instance.

## Verification
V-001 `wasm-zero-imports`: `WebAssembly.Module.imports(module)` returns an empty list. V-001b `determinism`: the same calls and seed give identical body buffers across two wasm runs and match native output.

Evidence: `web/wasm/terd_core.wasm` is 1,324,827 bytes with 0 imports (asserted by `tools/build-wasm.mjs`); cargo tests 40/40; stored solutions replay to the same result in Node (`tools/solve.mjs`) and in the browser (`levels` step of `tests/visual/run.mjs`, 15/15).

## Related ADRs
ADR-002, ADR-004, ADR-005, ADR-007
