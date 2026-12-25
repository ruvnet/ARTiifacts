# ADR-026: The Coach tries throws on the physics; Claude may give a second opinion

## Status
Accepted. Relates to ADR-022, ADR-024 and ADR-025.

## Date
2026-12-25

## Context
A stuck player wants a hint, not a walkthrough. The core can copy its whole world and put it back (ADR-022), so the
game can try a throw from exactly where it stands and undo it. That makes advice a matter of measurement.
Ask Claude is on the page (ADR-025). It can add what a one-throw search lacks: a plan for the throws that are left,
and a voice.

## Decision
- **The whistle** on the stage (or the C key). `coach.js` `think()` takes up to 14 aimed throws (`candidates` of ADR-024:
  at every toilet, powder crate and chained weight, flat and lobbed, at three strengths, with the taps worth trying),
  tries each with `tryThrow`, and keeps the best: a win, then toilets down, then points.
- **The stage holds still while he thinks** (`game.thinking`), a few milliseconds of trials per frame, so every throw
  is judged from the same moment. Every trial is undone: a unit test compares the whole body buffer before and after.
- **What the player gets:** the throw as a gold dotted arc under their own, a larger dot where the tap belongs, and one
  line in the game's words ("Lob it at the powder. Tap just before it lands. One toilet down."). The arc is the game's
  own preview, so wind and jets count. It goes when the throw is made or another terd is taken in hand. The player
  still makes the throw.
- **A second opinion** ("Ask Claude" in the Coach's bubble; one call per tap, on the player's account). Claude gets the
  stage in words (`describe`: terds in hand and to come, toilets with health, powder, weights, blocks by material, the
  King's move, the twist) and the six best tried throws with what the physics said of each. No text of a player's is
  in the prompt. It answers with the number of a listed throw and one line.
- **Where the page can lend tools** (`sample.limits().tools`), Claude may call `try_throw` up to five times: each is one
  `tryThrow` on the page's physics, answered with plain facts. It may then propose a throw of its own.
- **Claude's throw is tried before it is shown.** It stands only if the physics values it at 80% or more of the best
  listed throw. Otherwise the listed pick is shown. Under Claude's line the bubble always says what the physics says:
  "Claude. The physics says: one toilet down."
- **Stop** ends the question; the Coach's own advice comes back. Failures are said in words and his advice stands.

## Consequences
- Measured on the build machine: a player who makes exactly the Coach's throw every time wins 38 of the 40 original
  stages (not w3-5 and not the last King). One think is at most 14 trials: 0.35 to 1.3 seconds there, 0.63 in the
  middle. A phone will take two to three times as long.
- Free and unlimited. It does not change scores or stars.
- No Coach during a replay, in the Workshop, or once a game is over.
- Not verified here: a real answer from Claude, and whether the published page is lent tools. Both paths are tested
  with a stand-in (`tests/unit/coach.test.mjs`, the `coach` group of `tests/visual/run.mjs`).

## Alternatives considered
- **Showing the stored solution:** only the 120 built-in stages have one, and only from the first throw. The Coach
  works from any position, in Endless, the Daily, and levels from the Workshop.
- **Letting Claude aim unaided:** a language model guessing angles is worse than fourteen measured throws. Its
  strength here is choosing between measured throws and explaining the choice.
- **A deeper search for the Coach** (two throws ahead): four times the thinking time on a phone for stages the
  one-throw advice already wins.
