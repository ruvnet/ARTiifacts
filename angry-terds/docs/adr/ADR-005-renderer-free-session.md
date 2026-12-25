# ADR-005: Renderer-free Session state machine owns turn rules

## Status
Accepted

## Date
2026-12-25

## Context
Turn flow (aim, flight, won, lost), ammo, bonuses and stars are needed by the game, node tests and the level solver. Copies would drift.

## Decision
`web/src/sim/session.js` owns these rules over the Core wrapper and has no renderer, DOM or wall-clock dependency. The game, node tests and `tools/solve.mjs` all drive it, so a solver solution replays bit-identically in the browser.

## Alternatives considered
- Rules inside the game loop or UI: lost because tests and the solver could not run them without a browser.
- Turn rules inside the Rust core: lost because the lead chose a JS Session; the core keeps physics, damage, abilities and scoring.

## Consequences
Good:
- Win, lose and star logic is testable in node.
- Solutions are a compact list of angle, power and tap frame.
- Rendering cannot change outcomes.

Bad:
- Rules are split between Rust (per step) and JS (per turn), and the boundary must stay clear.
- The browser must apply inputs on sim frames, never on wall time, or replays diverge.
- Changing a phase timer can invalidate stored solutions.

## Verification
V-005 `session-rules`: node tests against the real WASM cover win, lose, stars, leftover-ammo bonus and determinism. V-005b `replay-parity`: a stored level solution gives the same result and score in node and in the browser through `window.__terd`.

Evidence: `tests/unit/session.test.mjs` and the solver drive `Session` without a renderer; `Session.remaining()` and `Session.select()` were added test-first for the ammo tray.

## Related ADRs
ADR-001, ADR-007, ADR-008
