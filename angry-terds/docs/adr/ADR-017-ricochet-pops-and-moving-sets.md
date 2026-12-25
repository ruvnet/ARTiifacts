# ADR-017: Ricochet, pops and moving sets on islands

## Status
Accepted. Extends ADR-002 and ADR-008 (physics core, levels). Changes the level layout rules of ADR-006.

## Date
2026-12-25

## Context
The player asked for better ricochets, hits that affect the things around them, explosions, a narrower field for a
phone held upright and more complex sets. Terds landed like beanbags (restitution 0.2 averaged with the surface),
only the thing that was hit reacted, and every level was a row of small houses up to 14.6 units wide on flat ground,
about 27 pixels per unit on a 390 px phone.

## Decision
- **Ricochet.** Each terd kind has its own restitution (0.3 to 0.62) and the bouncier surface wins (`Max` rule). A first
  hit that does not smash its target always throws the terd back at a share of the closing speed (`REBOUND`), even
  off a plank lighter than itself. Damage gains were lowered to match the harder impulses.
- **Knock-on.** The first hit jolts everything within 1.3 units. A dying toilet bursts and pushes its neighbours.
  Explosions are stronger and add lift and spin. 0.5 to 1 s after its first hit a terd swells and pops: a small blast
  with its own damage. TNT crates (material 3) go off when broken and set each other off.
- **Moving sets** in the core, so the solver and the game see the same thing: kinematic movers on an ellipse (lifts,
  Ferris wheel baskets with walls), revolute ties (chains, snapped by a hard hit or a blast), bumper rings, and a cable
  car (enemy kind 4) balanced on an ice pillar. Terds fly past the baskets and hit only the passengers.
- **Islands.** The thrower stands on a cliff that ends at `edge`; sets stand on islands past it. What falls in sinks
  (`SPLASH`), and an enemy that sinks counts.
- **Width.** Launcher at x = -4, everything else between -2 and 4.6. Sets grow upward. The whole set stays on screen
  while deciding, aiming and flying: about 35 pixels per unit on a 390 px phone, 30% larger than before.
- **Difficulty is measured.** `tools/casual.mjs` plays each level like a person: every throw aims at a standing toilet
  with a shaky hand. The gate is 75% wins on the first three levels and 35% on every level.

## Consequences
- ABI version 2: `tc_set_edge`, `tc_add_bumper`, `tc_add_mover`, `tc_add_tie`; events `SPLASH` 10 and `SNAP` 11; body
  field 15 is the fuse. All stored solutions were searched again.
- `settled` allows riders the speed of their basket, otherwise a level with a wheel would never end.
- The first cut of the wheel level was won 1% of the time by the casual player because empty baskets stopped every throw.
  The random-shot rate (2.5%) hid the reason; the casual player showed it.

## Alternatives considered
- Slow motion or particles only, with the old physics: looks livelier, plays the same.
- Rapier's motors for the wheel: a driven joint can stall or drift, and stored solutions need exact timing.
