# ADR-031: Offline play: one store per build, nothing kept unchecked

## Status
Accepted. Relates to ADR-019 and ADR-030.

## Date
2026-12-25

## Context
The request: include an offline mode. Inside Claude a page cannot run a service worker, so the artifact cannot work
without a connection. On its own site it can. The dangers of offline stores are well known: a store that mixes two
releases, a page that never updates, a damaged file kept for ever.

## Decision
- **Only the site has it.** `tools/site.mjs` adds `sw.js`, a web manifest and icons to `site/`, and puts one inline
  script (`web/site/start.js`) first in the page. The game's own files are the artifact's, byte for byte; `app.js`
  finds `terdSite` or does not (`web/src/offline.js` returns null inside Claude).
- **One store per build.** The build's name is a hash of everything the site is made of. The worker keeps a file only if
  its size and SHA-256 are the ones in the build's list, which is part of the worker itself. A store can therefore not
  hold two releases, and a damaged file is refused. A refused file is asked for once more past the browser's own cache,
  because a damaged copy there would otherwise be confirmed by the server for ever.
- **The first visit stores everything.** The worker stores the page and its scripts while they load; the page then
  asks for the rest in the background, one file at a time, behind whatever the game itself is loading, in the order
  the game will want it (`storeOrder`). About 8 MB. With a data saver on, it waits for a tap. Settings says where it
  stands: "Saving for offline play: 62%", then "Saved on this device (8.4 MB). Plays with no connection."
- **Later visits are answered from the store**, with or without a connection. The page asks for a newer release on
  every visit. A new worker stores the new start beside the old store and waits: the running game is never switched
  under the player. If it arrives while the game is still loading, the page asks for the switch at once and the worker
  agrees only if no other tab is open; otherwise Settings offers it ("A new version is ready. Tap to switch to it.")
  and the next visit takes it. A tab whose release was replaced by a tap in another tab is told, keeps its game, and
  loads again at its next title. Then the old store is dropped.
- **A stored page keeps the policy it was sent with**: the Content-Security-Policy and the other headers of the
  Worker's answer are stored with the page, so a page answered from the device is held to the same rules.
- **The network answers when the store cannot**: if the device's storage throws, a file is fetched as if there were no
  worker, and a failed write to the store is not an error.
- **An installed game** (Home Screen) asks the browser to keep its files when space runs short. A tab does not ask
  unprompted.
- **Tested in a real browser** against the real Worker (`tests/visual/offline.mjs`): first visit, no connection (first
  level, two Kings, the storm world's music), a release that arrives late, one that arrives early, a damaged file.

## Alternatives considered
- Storing files as the page happens to ask for them, without a list: simple, but a store can end up with two releases
  mixed, and nothing notices a damaged file.
- Taking a new release as soon as it is found (`skipWaiting` always): the running game would be served new files
  mid-level.
- A "download for offline" button only: most players would never press it. It is the fallback for data savers.

## Consequences
Good: after one visit the game plays anywhere; updates are whole or not at all. Bad: a first visit downloads all
8 MB even if the player only tries one level; a release costs every returning player a new store (unchanged files are
confirmed with the server, not downloaded again); Safari may still clear a site that is not on the Home Screen after
weeks without a visit.
