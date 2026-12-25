# ADR-015: Steadied drag aiming, pull band, keyboard aim and a hurry-up tap

## Status
Accepted. Extends ADR-006 (mobile-first input and camera).

## Date
2026-12-25

## Context
Aiming was a raw drag with full power at 30% of the short screen side (117 px on a 390 px phone). Three problems:
power was hard to judge on so short a pull, the finger's jump as it lifts off the glass moved the shot, and nothing
on screen showed where the drag began or how far it could go. There was no way to aim without a pointer, and the
wait after a spent terd could not be shortened.

## Decision
- Full power is 42% of the short side (110 to 240 px). A drag that starts close to the left or bottom edge gets a
  shorter range: a pull straight back and a pull 45 degrees down must both reach full power before the finger
  meets the edge of the screen (`aim.dragRange`). The floor is 70 px; closer to an edge than that there is no
  usable range, and the ring on screen shows it.
- The arc is drawn from a steadied point, not the raw finger: it chases the finger with a 32 ms time constant and
  is never more than 12 px behind (`aim.createFollower`), so it does not jitter under a resting finger.
- The shot is decided on release, in two cases (`follower.release`). If the finger moved 14 px or less in the last
  50 ms, that movement is the twitch of lifting off the glass: the shot is taken from where the aim point was
  before it. If it moved further, it was still aiming: the shot is taken from exactly where it let go, so a quick
  flick counts in full. The follower runs on the frame clock, so stepped tests are deterministic.
- A pull band is drawn in the HUD: a dot where the drag began, a dashed ring at full power, a band to a knob under
  the finger that goes green to red with power and grey while the pull is too short to fire.
- Keyboard: arrow keys turn the aim and set the power in steps (Shift for fine steps) starting from the last
  throw's power; Space or Enter throws. During flight Space is the trick, as before.
- A tap during flight that cannot trigger a trick (already used, or none) runs the world three times faster until
  the next throw. A badge offers it after 0.9 s of waiting and shows while it runs.
- Vibration where the device supports it (throw, kill, explosion, full power, win), with its own switch in
  Settings. It is not tied to reduced motion, which is about what moves on screen.

## Alternatives considered
- Averaging the last few pointer samples: depends on the event rate; a time constant does not.
- Smoothing alone (the first version of this pass): a twitch leaks into the shot at about 40% per frame that
  runs before the release event, and a flick released within one frame lost up to 12 px. Review found both;
  the release rule above replaced it.
- Always firing with the sample from 50 ms before release: wrong for a deliberate fast drag or flick.
- A fixed slingshot anchor at the thrower: thumbs would cover the thrower on a phone; drag-anywhere stays (ADR-006).
- Skipping straight to the next throw instead of speeding up: physics still has to run for the score to be right.

## Consequences
Good: finer power control, shots no longer move on release, the pull is visible, the game is playable from the
keyboard, waits are a third as long on request.
Bad: the arc trails the finger by about 35 ms (up to 12 px on a fast drag); a slow drag released while still
moving fires from where the arc was 50 ms earlier (a few pixels back); a lift-off jump larger than 14 px counts
as aiming; iOS Safari has no vibration API, so that part is Android only.

## Verification
Unit tests for the range (flat and 45 degree pulls from a grid of start points on three screen sizes), the
follower (slow drag, twitch with frames in between, flick, steady drag, hold, tap), keyboard steps, the pull band
and the marching arc (`tests/unit/controls.test.mjs`). Visual checks with real pointer and key events, group
`controls` in `tests/visual/run.mjs`: range, settle, band under the finger, a two-frame twitch on release, a
one-frame flick, speed-up, keys.

Evidence: see `artifacts/final-evidence.md`.
