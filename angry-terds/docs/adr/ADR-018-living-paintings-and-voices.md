# ADR-018: Paintings that move, and voices for the cast

## Status
Accepted. Extends ADR-014 (puppets, living plates) and ADR-016 (soundtrack).

## Date
2026-12-25

## Context
The player asked for more animation, more animated backgrounds and monkey noises. The backgrounds are single
paintings, the cast has one pose each, and Pulse Studio has no animal voices.

## Decision
- **Warped plates.** The background is drawn on a 46 x 58 grid. Inside named regions (palms, flags, banners, smoke,
  flames, light strings, water) the texture coordinates shift by a few pixels, fading to zero at the region's edge
  (`warpfield.js`, plain maths, unit tested). No extra pictures, no shader code, the same on WebGPU and WebGL2.
- **Life** in painting coordinates (`life.js`): gulls, cable cars, chasing bulbs, searchlights, a far-off wheel, eruptions.
- **Stage** (`stage.js`): cliffs and islands cut from the paintings, waves that answer splashes, floating rings, the
  Ferris wheel, chains, cables, banners and torches.
- **Puppets**: tails, ribbons and scarf ends are layers of their own on a damped spring; eyelids blink; idle throwers
  taunt, scratch, stomp and hop; toilets blink, sweat, lean away, and dance after a miss.
- **Title**: on upright screens the painting is drawn by the renderer on the same kind of grid, and terds hit the glass.
- **Voices**: `tools/audio/throat.mjs`, a small formant synthesizer (glottal pulse, breath, four gliding resonances),
  rendered offline to the same sheet as the Pulse effects. 33 calls: hoots, screeches, chatter, laughs and whimpers for the
  monkey, calls for the llama, boar and raccoon, screams and giggles for the toilets, a roar for the King.

## Consequences
- Grid work costs about 0.5 to 1 ms of script per frame in the test machine; the low tier updates it every other frame.
- Reduced motion turns off warps, life, waves, fidgets and the live title.
- The voices are synthetic. They were checked by spectrogram and level, not by ear.
- The page is 8.6 MB, 1.1 MB more than before (sprites and a longer effects sheet). The limit is 16 MB.

## Alternatives considered
- Recorded animal sounds: licences to track, and no network at run time.
- Sprite sheets of animated backgrounds: tens of megabytes for four worlds.
