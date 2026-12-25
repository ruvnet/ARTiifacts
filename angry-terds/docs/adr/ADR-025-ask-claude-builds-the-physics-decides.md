# ADR-025: Ask Claude builds a level; the physics decides whether it is one

## Status
Accepted. Relates to ADR-023 and ADR-024.

## Date
2026-12-25

## Context
The page can ask Claude on the viewer's own account (the `sample` capability). A language model is good at "a glass
tower with the King on top" and bad at knowing whether that tower stands. The game has a physics core that knows
exactly that. So Claude proposes and the game disposes.

## Decision
- **Where:** an "Ask Claude" chip in the Workshop. The player writes a wish (or taps one of three), taps BUILD IT.
- **When it is there:** only if `claude.use('sample')` gives a function. Not signed in, not declared, switched off:
  no chip, and the game is whole without it. After a refusal of consent the chip is gone for the visit.
- **One call per tap** (`ask.js`). Never on load, never on a timer, never retried by code. `cache: false`, so the same
  wish gives a new level. STOP aborts it. The sheet says before the first use that it runs on the player's own Claude
  account and can take a minute.
- **The prompt** is fixed text: the stage, the catalogue with real sizes, the rules, one example. A unit test reads the
  sizes back out of the prompt and compares them with the catalogue, so the two cannot drift apart. The wish goes
  last, cut to 300 characters, one line, without markup or quote marks that could end its block, and named as a wish
  that changes nothing above it.
- **The answer is data, never instructions and never markup.**
  1. `fromWords`: only known piece names (looked up as own keys, so "constructor" is not a piece), numbers clamped and
     put on the grid, pieces let down onto what is under them, limits applied, whatever is still in the way removed.
     The result passes the same rules as a build made by hand, or there is no level.
  2. `standing`: the physics. While the build does not stay put, the piece that moves most is taken out, up to six.
  3. `solveInSlices`: the game tries to beat it, up to nine seconds, on the twin world (ADR-024). If it wins, that game
     becomes the level's proof, so the level has a code at once. If it does not, the level goes on the bench with
     "The game could not beat this one itself. Try it, or ask again." and has no code until the player beats it.
  4. Name and hint: `plain()` (one line, no angle brackets, 24 and 70 characters) and `textContent`.
- **Undo** brings back what was on the bench before.
- **Failures in words:** busy or at the limit, signed out, declined, garbled, would not stand. `cancelled` says nothing.

## Consequences
- A level from Claude is held to exactly the standard of a level from a stranger's code. The model cannot put
  anything on a player's screen but a build from the catalogue and two short lines of plain text.
- Each ask spends the player's own usage. The page declares `sample` and nothing else new.
- Tested without spending anything: a stand-in for `sample` answers with a level full of faults, fails with each of
  the platform's error codes, and is stopped half-way (`tests/unit/ask.test.mjs`, 300 random answers; the `workshop`
  group of `tests/visual/run.mjs`).
- Not verified here: a real answer from Claude inside the published page. The first real one is the owner's.

## Alternatives considered
- **Letting Claude write level data directly** in the game's own format: any field could be anything.
- **Refusing a level the solver cannot beat:** the solver is quick, not complete, and the player has already waited
  and paid for the answer. Saying so and leaving it on the bench is more honest and less wasteful.
- **Tools for Claude** (try a throw, move a piece): a three-round call takes 30 to 90 seconds and is not available
  everywhere. For building, one answer and a strict check is faster. The Coach uses them where it can (ADR-026).
