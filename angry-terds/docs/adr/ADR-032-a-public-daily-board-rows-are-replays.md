# ADR-032: A public Daily board on the site: a row is a replay, and every device confirms what it shows

## Status
Accepted. Relates to ADR-021 (the stage of the day), ADR-023 (a game is the list of its throws), ADR-030 and ADR-031
(the site).

## Date
2026-12-26

## Context
The request: a shared leaderboard for the Daily stage. Two facts decided where and how.

- **Not inside Claude.** An artifact's shared storage (runtime contract 0.2.111, `db`) lets signed-in visitors read,
  but only the owner and people the owner invites can write. A public board cannot live there. A page inside Claude
  has no network of its own either, so it cannot reach a server of ours.
- **The site has a server**, but a small one: a Worker that may be on a plan with 10 ms of CPU a request. Playing a
  game back takes about that on a fast machine and needs the 1 MB physics core. The Worker cannot be the referee.

What makes a board possible at all: the physics is deterministic, so a game is the list of its throws (ADR-023), and
the game already packs a game into a replay code of a few hundred bytes that anyone can play back.

## Decision
- **Where:** on terds.ruv.io only. `GET` and `POST /api/daily` on the site's own Worker (`deploy/daily.js`), rows in a
  D1 database (`deploy/schema.sql`). Inside Claude `createBoard` gives null and no way to a board is shown.
- **A row is a replay code**: one device's best game of one day's stage under one set of rules. The day and the
  score are read from the code, so a row cannot say one thing and hold another.
- **The server checks the form, the device checks the game.** The Worker reads a code the way the game does
  (format, checksum, ranges: the same as `unpackReplay` and `validTape`, held to each other by a test) and keeps it.
  A device that shows a board plays each row's throws back on a spare physics core first, best first, one row a
  turn, and shows a row as confirmed only if the stage is won with exactly that score. A row that does not hold up
  is taken out and counted ("2 scores did not hold up when played back"). A player's place is counted among the
  rows the device confirmed, never taken from the server.
- **No names, no accounts.** A device makes a random 128-bit key at its first post and keeps it. The server keeps
  only 80 bits of a hash of it, enough for that device to better its own row and nobody else's. The board shows a
  name made from the hash ("Sneaky Raccoon 42"). Addresses are not stored; the rate limit by address is
  Cloudflare's binding, which keeps counts, not rows.
- **Posting is a tap.** Nothing is sent until the player taps POST MY SCORE; the sheet says what a post holds.
- **Rules have a fingerprint.** `tools/build.mjs` hashes the physics core and every file of the simulation and the
  stages (`sim`, 8 hex). A board belongs to a day and a fingerprint, so two builds that could not confirm each
  other's games never share one. The Worker gives a board only to the fingerprints named in `SIMS`, so nobody can
  open boards of their own.
- **Bounds:** a post is at most 4 KB, read no further than that; 2,000 rows a day and fingerprint; 30 days kept; 30
  rows sent, 10 shown; the very same throws are on a board once (a copied code is refused); a day at most one from
  the server's own.
- **The board is not the game.** `/api/` never throws into the Worker's file serving, and the page treats every
  failure as words in the sheet ("The board is having a rest"). With the board down, off or out of reach the game
  plays as before.
- **A release is one commit, the Worker's script included.** `site/_worker/` holds the Worker's modules, listed in
  `files.json`. They are deployed from the pinned commit by their hashes (deploy/README.md), not typed or uploaded
  from a desk.

## Consequences
- A real, public board with no account system, no personal data and no server that has to be trusted: tamper with
  the database and every device still shows only games that play back true.
- **Known limit: vandalism by volume.** Well-formed codes with made-up scores are stored. No device shows them, but
  thirty of them above the real rows mean the real rows of that day reach nobody. The rate limit slows this; one
  SQL statement clears a day (deploy/README.md). The cure is a referee on the server: the simulation and the core
  inside a Worker with the CPU to run them. The rows already hold everything that would need.
- **Known limit: near copies.** A copied code is refused, a copied game with one throw nudged is a game that wins
  with its own score. That is cheating a casual board cannot see.
- The day is the device's own calendar day, as it always was for the Daily stage.
- Confirming costs the viewer about 10 ms a row (a two-throw game), 3 seconds at most in all; what is not confirmed
  in that time is not shown. A hostile row of the longest length a code allows costs up to about 1.7 s once.
- A release that changes the physics or the stages starts new boards, and its fingerprint has to be added to
  `SIMS`. A release that changes pictures, sound or screens keeps the boards.

## Tests
`tests/unit/daily.test.mjs` (18, the server against a real SQLite database), `tests/unit/board.test.mjs` (12, the
page side, and the page against the real server module), `tests/visual/board.mjs` (41, the real Worker and a real
browser: reach, confirm, drop, watch, post, better, reload, sideways, down, no connection).
