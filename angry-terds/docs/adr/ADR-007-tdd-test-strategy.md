# ADR-007: TDD at three layers with a stepped sim clock

## Status
Accepted

## Date
2026-12-25

## Context
Physics gameplay is hard to check by eye, the build box has 2 CPU cores and no GPU, and real-time screenshots are flaky.

## Decision
Write tests first at three layers: (1) cargo tests for physics and rules; (2) `node:test` against the real WASM through the ABI; (3) headless Chrome visual validation with the render loop stopped and the sim clock stepped, using `window.__terd` hooks enabled by `window.__TERD_TEST__`. The core-loop proof uses real pointer events. All randomness is seeded and gameplay reads no wall clock.

## Alternatives considered
- Manual playtesting only: lost because it is not repeatable and leaves no evidence.
- Mocking the WASM in JS tests: lost because it would miss ABI and stride mistakes; TDD London style mocks still apply to collaborators outside the ABI.
- Real-time browser captures: lost because timing varies on a contended machine without a GPU.

## Consequences
Good:
- Failures reproduce exactly.
- Captures are cheap enough for 2 cores.

Bad:
- Test hooks add a code path that differs from live play (no requestAnimationFrame).
- Stepped captures do not measure frame rate or catch-up behavior.
- Headless results do not prove behavior on real phones.

## Verification
V-007 `test-run`: `npm test` (cargo and node suites) passes, and the visual run produces screenshots in `artifacts/` with no console errors. V-007b `no-wall-clock`: a search of gameplay and VFX code finds no `Math.random`, `Date.now` or `performance.now`.

Evidence: cargo 40 tests, node unit tests 62, visual validation up to 70 checks per run; red to green steps are logged in `artifacts/tdd-core.md` and `artifacts/tdd-shell.md`.

## Related ADRs
ADR-001, ADR-005, ADR-006, ADR-008
