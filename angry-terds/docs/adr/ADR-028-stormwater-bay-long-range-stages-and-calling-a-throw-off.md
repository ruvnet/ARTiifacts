# ADR-028: Stormwater Bay: gusts, long-range stages, and calling a throw off

## Status
Accepted. Relates to ADR-015, ADR-018, ADR-020 and ADR-022.

## Date
2026-12-25

## Context
Three requests came together: a fifth world, harder levels with wider and further distances and more complex sets, and
a way to cancel a throw. All the art is cut from six paintings, and none of them shows a fifth place.

## Decision
- **A fifth world from the paintings we have**: the water park under a storm. Its plate is the title painting's park,
  graded to a thunderstorm at dusk with the cast taken out; its cliffs, isles, strip and water are graded from world
  one's (`tools/sprites/storm.py`). Dark cloud rows, rain, three falls and its own light. Ten levels, `web/src/levels/world5.js`, with a Remix and a Twist each: 150 stages in all.
- **Gusts** (`kit.gust`): wind that comes and goes on the core's clock (the periodic jets the core already had), drawn
  as streaks that fade in and out, with a sound when it rises. The first three levels teach it on compact stages.
- **Long-range stages** (`wide: true`, levels 4 to 10 of the world): the far set stands 7.4 to 9.4 m out instead of 4.6,
  with islands, plungers, geysers or boats in between as stepping stones, two or three structures, up to seven throws
  and tailwind where the distance needs it. Rules in `tests/unit/levels.test.mjs`: only late in the last world, growing
  wider level by level, every toilet in reach of the terds the stage gives.
- **The camera** holds the thrower and the arc while aiming and follows the terd out (window 11.5 m on a wide stage).
  On an upright phone a wide stage is drawn smaller: a tip says once per visit that sideways shows it larger.
- **The Storm King** sits behind his shield (ADR-022) on a stone slab over open water. Nothing gets through the shield;
  the throne can be sunk. The hint says so.
- **Lightning is gentle on purpose**: at most two soft flashes per event, events at least 6.5 s apart, on the background
  plate only, none under reduced motion. Thunder follows 0.35 to 0.95 s later.
- **Calling a throw off.** The ring around the first touch is larger (pull threshold 0.14 to 0.2 of full power) and,
  once the pull has left it and comes back, turns red and says "let go to cancel". Also: a second finger, a right
  click, or Esc while aiming (Esc still pauses when nothing is being aimed). No arc is drawn inside the ring.
- Endless and the Daily stage keep drawing on the first four worlds: their bank of checked seeds was built for those.

## Alternatives considered
- Waiting for a seventh painting: the request was to build now. The storm is an honest regrade, and a painting can
  replace the scenery later without touching the levels.
- Zooming the whole wide stage into view while aiming: the thrower becomes too small to aim with a thumb.
- A cancel button on screen: it sits under the thumb or far from it. Coming back to where the drag began is the
  gesture players already try.

## Consequences
Good: 30 more stages, a new kind of level (distance), throws can be taken back three ways. Bad: wide stages are small
on an upright phone; the storm world reuses world one's shapes; the cancel ring makes very short throws impossible
(below a fifth of full power, where nothing useful could be thrown anyway).
