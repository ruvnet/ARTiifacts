# ADR-012: Warm the renderer once at boot, never precompile per level

## Status
Accepted

## Date
2026-12-25

## Context
`loadLevel()` used to call `renderer.compileAsync(scene, camera)` without waiting for it, to avoid a shader hitch on the
first frame of a level. Visual validation then showed frozen frames: the HUD moved on, the canvas kept an old image.
In three.js r187 `compileAsync` works through its list item by item and holds renderer state (render target, MRT,
call depth, current render context) between `_beginPreCompile()` and `_finishPreCompile()`. The source says so itself:
the state "must be restored ... before yielding to the main thread, otherwise it leaks into renders executed in the
meantime". Two things broke that rule in our use: a render in the same task as the call (the stepped test clock), and a
second `loadLevel()` while the first precompile was still running (retry, next level). After that the renderer kept
drawing into its internal target and the canvas never updated again.

## Decision
- No `compileAsync` in `loadLevel()`, `loadTitle()` or `loadMap()`.
- One awaited `compileAsync` at boot, before the frame loop starts, so nothing renders while it runs.
- Later pipelines compile on first use. With the sprite art (ADR-013) there are only a handful of basic materials.

## Alternatives considered
- Await `compileAsync` inside `loadLevel`: makes level loading async everywhere (input, tests, hot reload) and still
  races with a quick retry.
- Guard with a "compiling" flag and skip renders meanwhile: hides the first frames of every level and still breaks if an
  item throws between begin and finish (for example a material disposed by a fast level change).

## Consequences
Good: no frozen canvas, level loads stay synchronous and testable.
Bad: a first-use compile can cost a few milliseconds on the first frame that shows a new material.

## Verification
`tests/visual/run.mjs` loads all 15 levels back to back in one task and then captures eight of them; before this change
every capture after the loop showed the frame of an earlier level, after it each capture shows its own level.

Evidence: the reproduction is the `levels` step of the visual run; captures `*-level-*.png` under `artifacts/visual/v3-portrait/` show four different worlds after 15 consecutive loads.
