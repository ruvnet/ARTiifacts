# ADR-011: Performance budget and adaptive quality tiers

## Status
Accepted

## Date
2026-12-25

## Context
The target is mobile first: decorative 3D effects can easily exceed a mid-range phone's frame time.

## Decision
Target 60 fps on a mid-range phone with a 30 fps floor. Keep draw calls under 220 and triangles under 250k. Quality tiers set DPR cap 2 / 1.5 / 1 and shadow map 2048 / 1024 / off for tiers 2 / 1 / 0. The tier is picked from frame time over the first 90 frames of play and can step down later. Physics runs at fixed 1/60 s with at most 4 catch-up steps per frame. Decorative effects degrade before readability.

## Alternatives considered
- Fixed single quality level: lost because it either wastes strong phones or stalls weak ones.
- Manual quality menu only: lost because casual players will not tune it before judging the game.

## Consequences
Good:
- Weak devices stay playable.
- Art agents have numeric limits.
- Readability of targets, dots and HUD is protected.

Bad:
- Visuals differ between devices.
- A short measurement window can misjudge a device (warm-up, thermal throttling).
- Frame timing needs a wall clock in the render layer; it must not reach gameplay.
- On very slow devices the step cap makes the game run in slow motion.
- No step up is specified.

## Verification
V-011 `render-budget`: `__terd.info()` shows draw calls under 220 and triangles under 250k on the heaviest level in each theme. V-011b `tier-behavior`: each tier applies its DPR and shadow settings. Frame rate on a real phone is unproven until measured there.

Evidence: with the sprite art a frame is 18 to 26 draw calls and about 1,500 triangles (budget 320 draw calls); measured in headless Chrome on a software GPU, not on a phone.

## Related ADRs
ADR-003, ADR-007, ADR-009
