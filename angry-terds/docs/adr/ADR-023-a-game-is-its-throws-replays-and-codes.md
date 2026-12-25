# ADR-023: A game is the list of its throws: replays, and codes that carry them

## Status
Accepted. Relates to ADR-001, ADR-005 and ADR-022.

## Date
2026-12-25

## Context
The physics is deterministic (ADR-001): the same stage and the same throws at the same frames give the same game,
on any machine. So a whole game can be kept as a few bytes, shown again, passed to someone else, and checked by
whoever receives it. A shared leaderboard and the proof inside a level code (ADR-024) both need exactly that.

## Decision
- **The tape.** `Session` keeps every throw as `{ f, k, a, p, t }`: the frame it was made at, the terd, angle and power in
  1/10000, and the frames from the throw to the tap (-1 for none). `fire()` rounds angle and power to 1/10000 before the
  physics sees them, so what is on the tape is what was thrown.
- **Playing one back** (`sim/replay.js`). `TapePlayer.act()` makes each throw when its frame comes. `runTape(core, stage,
  tape)` plays a whole game as fast as the machine goes, for checking. A tape from outside must pass `validTape`: at
  most 40 throws, frames rising and below 15 minutes, numbers whole and in range.
- **The end of a tape is not the end of a game.** A game can be won long after its last throw (a slow collapse, a
  puddle of acid). The session ends the game as it always does. Only when it has not ended 40 seconds after the last
  throw is the replay given up as unfinished (`TapePlayer.over`).
- **Replay codes** (`share/replay-code.js`): `ATR1.` and base64url of: format, the stage (an id such as `w3-10t`, a Daily
  day, an Endless seed and stage number, or a whole level code), the score and stars the sender claims, the tape, and
  an FNV-1a checksum (`share/bytes.js`). A code that was cut off or mistyped fails the checksum and is refused. 1200
  bytes at most. A one-throw replay of a stage is 39 characters, a six-throw King fight 93.
- **Watching.** `game.watch(tape)` plays the tape on the stage that is loaded. Waits between throws run ten times
  faster; a tap toggles the usual hurry-up; the badge at the top stops the show. Nothing from a watched game is saved.
  The result sheet shows the score the physics gave. If the code claimed another, it says so.
- **Where it shows.** The result sheet has two small buttons: an eye (see that game again) and a share arrow (its
  code). The title has CODE, which takes a replay code or a level code.
- **A reload of the page** (a republish does that) comes back to a stage of the game or to the Workshop. A stranger's
  level and a replay are not kept across it: their codes are what lasts.

## Consequences
- A few lines in `Session`; no change to the core.
- A score can be checked by anyone who has the tape. That is what the Daily leaderboard will rest on.
- Replays are tied to the stage data: if a stage is re-tuned, old replays of it end differently. The sheet then
  shows what the physics gives now, and says the code claimed otherwise.
- Found while testing: after a reload into a level the loading screen let go before the level was there. It now
  holds until the stage or the Workshop has taken over (`tests/visual/loading.mjs`).

## Alternatives considered
- **Recording positions frame by frame:** thousands of times larger and it proves nothing.
- **Trusting the score in a code:** then a leaderboard is a list of whatever people typed.
- **Ending a replay with its tape:** the first version did. A game won by its last throw was reported as lost with the
  score of that moment, because the toilet was still falling.
