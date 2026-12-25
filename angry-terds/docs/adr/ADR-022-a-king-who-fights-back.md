# ADR-022: A King who fights back, one move per world, inside the fixed step

## Status
Accepted. Relates to ADR-001, ADR-017 and ADR-020.

## Date
2026-12-25

## Context
The King was the same passive toilet in all four worlds: 380 health and nothing else. A boss should ask the player for
something the levels before it did not. Whatever he does must replay exactly, because solutions, the casual-play gate
and replays all run the same core.

## Decision
- **In the core** (`crates/terd-core/src/boss.rs`, version 4): `tc_set_boss(enemy, move)` makes an enemy a boss. His move runs
  at the start of every 1/60 s step, before the physics, from the frame number and the bodies alone. No clock, no
  randomness of its own.
- **Five moves**, one per world, each with a way round that the hint names:
  1. **Swat.** A terd that comes down on him within 1.7 units is batted back. Then he needs six seconds. A flat throw
     gets under his guard.
  2. **Breath.** Every 5.2 seconds he breathes in for one second and blows for 1.2: a headwind through a box in front of
     him, with the push rules of any jet.
  3. **Plunger.** He works out where a terd that is coming for him will be, commits to that spot, and throws a plunger to
     meet it. One plunger every five seconds. Dung is too heavy to bat away and a boosted terd too fast: both break
     the plunger and go on. A throw that is on him in under a quarter of a second catches him out.
  4. **Guards.** At 70% and at 40% health a Buckethead drops in beside him, where there is room.
  5. **Shield.** Up for 3.4 seconds, down for 2.6. While it is up nothing hurts him and what is thrown at it glances
     off. Sinking still kills him.
- **What he reports:** event 13 (`BOSS`) with the move and what happened, and two body flags (power on, about to change),
  so the game can draw and play it without guessing at timings.
- **Snapshots:** `tc_snapshot` and `tc_restore` copy the whole world. A copy goes on exactly as the original would
  (`a_snapshot_goes_on_exactly_as_the_world_it_was_taken_from`). They exist for trying throws out (the Coach).
- **Balance:** King stages have up to seven throws. The casual-play gate (ADR-020) holds for them: originals 33% or
  more, other versions 25% or more. The casual player now also goes for powder crates, as people do.

## Consequences
- The twelve King stages were searched again and their star scores changed. The other 108 stages replay bit for bit:
  none of the new code runs for a stage without a boss.
- Core 982 KB (was 956 KB).
- A boss move is one more thing a level code can carry (ADR-024), so it is in the restricted schema from the start.
- The plunger is a fifth block material that levels cannot use. It is removed when it meets a terd or after 1.6 seconds.

## Alternatives considered
- **Scripted in JavaScript** on top of the core: easy to write, but then the solver, the gate and replays would each need
  the same script, kept in step by hand.
- **A plunger that stays where it lands:** after three throws the pile in front of him stops every low shot.
- **Swat or plunger on every throw:** the casual win rate fell to 5%. The breather after each is what makes the fight a
  rhythm instead of a wall.
