# ADR-027: The Royal Decree: Claude sets the rules of a challenge, the court makes it fair

## Status
Accepted. Relates to ADR-020, ADR-022, ADR-024 and ADR-025.

## Date
2026-12-25

## Context
The game has many dials: 40 stages, nine twists, six terds, five moves for the King. Ask Claude can turn them for
one player, from that player's record, and say it in character. What it must not be able to do is set a challenge
that cannot be won, or put anything on screen that is not the game's own.

## Decision
- **DECREE on the title**, only where Claude is (`claude.use('sample')`). One call per tap, stoppable, never repeated
  by code. The sheet says first whose account it uses.
- **Claude chooses from lists** (`decree.js`): a world and stage number, a twist or none, three to six terds, the
  King's move (it counts in a throne room), and a rule: win in at most N throws, win with at least S points, or none.
  Plus a title and the decree in the King's voice. The prompt holds the player's record as numbers (stars per world,
  stages beaten, best Endless stage, Daily streak) and nothing the player typed.
- **Every choice is looked up** in the game's own tables (`decreeFrom`). Unknown words fall back to "none", numbers are
  clamped, and the title and words go through `plain()` and `textContent`. The stage is the game's own stage with the
  twist, the terds and the King's move changed (`decreeStage`); Claude writes no level data.
- **The court** (`main.js court`) has the physics try the decree on the twin world (ADR-024): it must stand still, and the
  solver must win it within 4.5 seconds. If not, the twist goes; if still not, the terds and the King's move are as
  the stage has them, which the stored solution wins. The rule is bent to what the winning game shows can be done
  (`fair`): more throws allowed, or 90% of the solver's score. The sheet says what was softened.
- **The verdict** (`kept`): "The King is furious!" if the game was won by the rule, "Not by the Decree" if it was won
  another way, "The King is pleased" if it was lost. Stars come from the solver's score.
- **Nothing is saved.** No stars, no unlocks, no record. A decree can be watched again from its result sheet, but
  it has no replay code: there is no code that names its stage.

## Consequences
- The King's challenge is always one that the game itself has just won, by the rule it states.
- A decree costs one call on the player's account and up to about ten seconds of checking.
- Tested with a stand-in (`tests/unit/decree.test.mjs`, the `decree` group of `tests/visual/run.mjs`): a fair decree, one
  that must be softened, an answer that is none, a busy Claude, Stop, a refusal. Not verified: a real answer.

## Alternatives considered
- **Free-form rules** ("no poop in the first ten seconds"): each needs code to judge it. Three rule kinds that the
  game can check cover most of what a player would call a challenge.
- **Raw numbers for gravity and wind:** the nine twists are tuned and tested; a free number is a way to make a
  stage that the solver, and a person, cannot read.
- **Keeping decrees in the save:** it would make Claude's output part of a player's permanent record.
