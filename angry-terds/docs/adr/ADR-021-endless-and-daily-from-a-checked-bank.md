# ADR-021: Endless and the Daily stage draw from a bank of checked seeds

## Status
Accepted. Relates to ADR-008 and ADR-020.

## Date
2026-12-25

## Context
Forty levels end. A mode that goes on needs generated stages, and generated stages can be impossible, unstable or dull.

## Decision
- **Generator** (`web/src/levels/endless.js`): a seed picks a ground plan, two or three of seven buildings, something for the
  gap (geyser, boat, lift, bridge, blade) and something for the sky (ring, weight, wind, drain, pickup). Three difficulties;
  the upper two can add a Twist.
- **Bank** (`bank.js`, written by `tools/bank.mjs`): 120 seeds per difficulty. A seed gets in only if the stage stands still for
  five seconds, overlaps nowhere, fits the strip, differs from all others, and the casual player wins 55 to 100%, 40 to
  97% or 27 to 90% of 24 games. The game never plays a seed from outside the bank.
- **Endless**: three hearts, a loss costs one and repeats the stage, every fifth stage gives one back. Difficulty rises at
  stages 5 and 11. A run is saved after every stage. There is no free restart inside a run.
- **Daily**: the date picks the stage, so everyone gets the same one. Harder at the weekend. Days in a row are counted.

## Consequences
- 360 more stages for 4 KB of seeds and 10 KB of code.
- A change to the generator changes what every seed makes, so the bank must be refilled: about eight minutes on two cores.
  `tests/unit/endless.test.mjs` replays the stability check on all 360 and the win rate on a sample.
- The date comes from the player's own clock and results stay on the device. There is no shared ranking.

## Alternatives considered
- Checking seeds on the phone while playing: a second or more of waiting per stage, and no control over difficulty.
- A shared leaderboard: needs a server and a way to stop made-up scores. Left for later.
