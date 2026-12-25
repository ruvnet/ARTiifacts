# ADR-020: Forty levels in three versions each, built from new pieces

## Status
Accepted. Extends ADR-008 (levels as data, solver gate) and ADR-017 (moving sets).

## Date
2026-12-25

## Context
The player asked for more levels, and for variation on the existing ones, "to create a lot more game play". The game had
15 levels. Hand-made levels are the best content, but each takes work, and a level that has been beaten once has little
left to give.

## Decision
- **Forty levels**, ten to a world: the 15 old ones and 25 new, in `web/src/levels/world1.js` to `world4.js`, made with the
  helpers in `kit.js`. Each new piece gets a level that introduces it. Every world ends with the King.
- **New pieces in the Rust core**: jets (geysers and wind), drains (a terd goes into one and drops out of the other at 45%
  of its speed), spinning blades, trampolines, and Bucketheads who take two hits. Jets move only what already moves, so
  stacks beside them stay at rest. A terd that has touched nothing for eight seconds is taken off the stage, which ends
  endless falls through two drains.
- **Things to catch** in flight (a spare terd, a star worth 5,000) live in the JS session, because they are rules, not physics.
- **Three versions of every level**, made by `variants.js` from the same data:
  - *Remix*: the set mirrored, other terds, one crate turned into TNT, small wood and glass swapped, a Buckethead added.
  - *Twist*: the original set with one rule changed: low or strong gravity, headwind, tailwind, rubber terds, explosive
    terds, giant terds, everything of glass, or the lights out. `tc_set_rules` carries wind, bounce, boom and size.
  Both open when the original is beaten and keep their own stars: 360 in all.
- **Same gate for all 120.** Rest stability, no overlaps, the phone strip, a stored winning game, and a win rate for the
  casual player (at least 75% on the first three levels, 33% on other originals, 25% on versions).
- **Progress is stored by level id.** A save of the 15-level game is read once, its stars land on the right levels, and
  whatever was open stays open. The old entry is left in place.

## Consequences
- 120 checked stages from 40 layouts. A change to one layout changes three stages, so `solve.mjs --search` must follow it.
- Mirroring can break a level that leans on where the thrower stands. `flips: false` keeps such a set as it is (w2-9).
- Core 950,921 to 955,874 bytes. Seven new sprites, 25 KB, cut from the reference paintings.
- Pictures are grouped by what a stage needs (`needs.js`), not only by world, since any terd can now turn up anywhere.

## Alternatives considered
- Only new hand-made levels: better per level, but one third of the play for the same work.
- Random changes on every replay: nothing could be checked beforehand, and scores could not be compared.
- Trajectory preview through drains: it gave the answer away. The arc stops at the drain and both ends light up.
