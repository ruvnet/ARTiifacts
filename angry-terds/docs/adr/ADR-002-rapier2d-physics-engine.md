# ADR-002: rapier2d inside our own crate, gameplay rules beside it

## Status
Accepted

## Date
2026-12-25

## Context
The game is a destructible stacking puzzle with fast projectiles. It needs stable stacks, continuous collision detection (CCD) and cross-platform determinism. The threejs-gameplay-systems physics guide names Rapier as the default for browser physics puzzles and stacks.

## Decision
Use the `rapier2d` Rust crate (current 0.36) as a dependency of `terd-core`, with determinism enabled. Damage, abilities, explosions and scoring are written in Rust next to it and driven by contact impulses. Projectiles use CCD.

## Alternatives considered
- Custom sequential-impulse solver: lost because stable stacking and CCD are costly to write and tune. It stays as the fallback for risk R1 (rapier2d does not build for wasm32 without wasm-bindgen).
- Box2D via emscripten: lost because it adds a second toolchain (C++ and emscripten) and puts gameplay rules across a language boundary from the Rust core.

## Consequences
Good:
- Mature broad phase, solver, sleeping and CCD.
- Rules read contact data directly, with no FFI cost.
- Cargo tests cover physics and rules together.

Bad:
- WASM size grows, and base64 inlining inflates it further.
- Behavior depends on rapier internals; a version upgrade can change outcomes and invalidate stored level solutions.
- Determinism depends on keeping the deterministic feature on and avoiding nondeterministic iteration in our rules.

## Verification
V-002 `cargo-physics-rules`: cargo tests pass for resting stacks taking zero damage, a max-speed terd not tunneling a 0.2 m plank, break and kill at zero hp, and `tc_predict` matching a real launch within 1e-3 m. V-002b: the wasm32 release build succeeds with zero imports.

Evidence: rapier2d 0.36.1 with `enhanced-determinism`; damage, ability and stability suites in `crates/terd-core/tests/` pass (40 tests); two retunes of block and terd mass are logged in `artifacts/tdd-core.md`.

## Related ADRs
ADR-001, ADR-005, ADR-007, ADR-008
