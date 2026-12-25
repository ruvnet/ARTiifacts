# ADR-016: Soundtrack and effects rendered by Pulse Studio

## Status
Accepted. The synthesizer in `audio.js` stays as the fallback.

## Date
2026-12-25

## Context
All audio was synthesized live from oscillators and noise. The request was to use pulse.ruv.io for music and effects.
Pulse has two sides. Its cloud side renders with hosted music models and was not open to this project on this date.
Its studio side is a full audio engine that bounces projects offline in the browser with no account.

## Decision
- Compose for the Pulse engine: six original 16 bar tunes (title, one per world, the Toilet King), win and lose
  stings, and 38 effect takes, as data in `tools/audio/score.mjs` and `recipes.mjs`.
- `tools/audio/render.mjs` runs Pulse's own public modules in headless Chrome, bounces, levels and writes MP3s to
  `web/audio`. No key, wallet or production data is read or changed.
- Loops: three passes are rendered, the middle one kept, its last 50 ms faded into what preceded it, with a copied
  guard on both sides, so decoder padding cannot cause a gap. Effects share one sheet with a sync click at the start.
- Any missing, still-decoding or undecodable sound falls back to the synthesizer. At most two tracks stay decoded.
- Samples used: Pulse synths, Live Room and chamber strings (CC0, Versilian), nylon and steel guitar (CC0, Meta Open
  Sound), and Pulse's own generated fal banks. The CC BY piano and bass banks are deliberately not used.

## Alternatives considered
- Changing anything in the production service to obtain cloud renders: not ours to do. Rejected.
- Cloud renders: not available today, see above. The pack format accepts any loop, so they can replace a tune later.

## Consequences
Good: a tune per world, seamless loops, reproducible, free. Bad: page grows from 4.0 to 7.5 MB; about 12 MB of memory
per decoded track; Pulse's modules are not vendored, so re-rendering needs a local copy of them.

## Correction, same day
The first release was silent on the user's phone. The unlock listened only for the finger going down, which WebKit does
not count as a gesture, and a pending `resume()` blocked every retry. Tests missed it because the harness runs Chrome
with autoplay restrictions off. Now every press, lift, touchend and click asks again, a stuck context is replaced, and
the page requests the `playback` audio session so the iPhone silent switch does not mute it.

Second correction: still silent. WebKit ignores `navigator.audioSession` in embedded frames without microphone access
(bug 249577), and artifact frames send `microphone=()`, so the silent switch still applied. A looping silent media
element now starts with the first tap on Apple devices, and Settings has a switch that plays everything through a media
element (saved), plus a line stating the real audio state.

## Verification
`tests/unit/audio.test.mjs` (pack tests), loop correlation at the splice 0.994 or better, -16 LUFS on every track,
melody within 1 dB of or above its backing (450 Hz to 3.2 kHz), playback of all six tracks in Chrome. Not judged by ear.
