# ADR-006: Mobile-first input and camera

## Status
Accepted

## Date
2026-12-25

## Context
The main device is a phone held in portrait, where a slingshot near the screen edge is a small target and a wide level is hard to frame.

## Decision
Aim by pulling back from anywhere on the screen. Trajectory dots come from the engine's own integrator (`tc_predict`). A tap during flight triggers the ability. A portrait-first camera director frames the whole level for aiming and follows the terd in flight. Levels are capped at 22 units wide. Input is handled as pointer events.

## Alternatives considered
- Drag from the slingshot only: lost because it forces a precise touch on a small target that the thumb then covers.
- Landscape lock: lost because it adds friction and most casual phone play is one-handed portrait.
- Pinch zoom: lost because it competes with aiming gestures and the camera director already frames the level.

## Consequences
Good:
- One gesture plus one tap is easy to learn.
- Dots match real free flight.
- No camera controls to teach.

Bad:
- Portrait framing makes characters small (risk R6).
- The width cap limits level design.
- Touch-anywhere can clash with HUD buttons, which must consume their own pointer events.
- Dots ignore collisions, so they do not predict bounces.

## Verification
V-006 `pointer-core-loop`: real pointer drag on the canvas fires a projectile and a tap in flight triggers the ability. V-006b `portrait-framing`: portrait and landscape captures show launcher and all structures during aim. V-006c: `tc_predict` matches a launch within 1e-3 m; every level spans at most 22 units.

Evidence: aiming, firing, tapping, tray selection and pausing are driven by real pointer events in `tests/visual/run.mjs` at 390 x 780 and 844 x 390; camera framing rules have unit tests. Not tested on a physical phone.

## Related ADRs
ADR-001, ADR-007, ADR-008
