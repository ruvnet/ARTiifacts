# ADR-008: Levels are data, validated by a solver

## Status
Accepted

## Date
2026-12-25

## Context
Fifteen physics levels tuned by hand can easily ship unstable, unwinnable or trivial.

## Decision
Levels live as data in `web/src/levels/levels.js`. `tools/solve.mjs` validates each one through Session: it is stable at rest, has a stored solution that wins, takes its star thresholds from solver scores, and stays under a random-shot win rate ceiling (35%, goal plan risk R5).

## Alternatives considered
- Hand-tuned levels with manual playtests: lost because every physics change would require replaying all levels by hand.
- Levels as code or with custom per-level logic: lost because the solver could not check them uniformly.
- Level editor: a stated non-goal.

## Consequences
Good:
- Every shipped level is provably winnable.
- Physics or tuning changes that break a level are caught.
- Adding a level needs no engine code.

Bad:
- Solver runs cost CPU time on a 2-core box.
- A found solution can be frame-exact, so solvable does not mean easy for a person.
- Random-shot rate is a rough proxy for difficulty, not for fun.
- Core changes require re-solving and re-deriving stars.

## Verification
V-008 `level-gate`: for all 15 levels, rest test passes (no damage or kills without a shot), the stored solution replays to a win, `level.stars` matches solver-derived thresholds, and random-shot win rate is under 35%.

Evidence: `node tools/solve.mjs` passes 15/15 and the same stored solutions win in the browser; random-shot win rates per level are in `artifacts/levels/report.md`.

## Related ADRs
ADR-002, ADR-005, ADR-006, ADR-007
