# terds.ruv.io

The site is the folder `angry-terds/site/` of github.com/ruvnet/ARTiifacts at one pinned commit, served by the Cloudflare
Worker `angry-terds` (`worker.js`). See ADR-030 for why. The same Worker answers `/api/daily`, the Daily board
(`daily.js`, ADR-032), from a D1 database.

## What is where

| Thing | Value |
|---|---|
| Worker | `angry-terds` |
| Custom domain | `terds.ruv.io` (zone `ruv.io`) |
| KV namespace | `angry-terds-files`, bound as `FILES`: `file:<sha256>` holds a file, `list:<sha256>` a release's list |
| `REPO` | `ruvnet/ARTiifacts` |
| `SITE_PATH` | `angry-terds/site` |
| `SITE_SHA` | the commit whose `site/` is served |
| `MANIFEST_SHA256` | SHA-256 of that commit's `site/files.json` |
| D1 database | `angry-terds-daily` (`b33421e4-5ab3-4971-911b-551fe2f9c7b1`), bound as `DB`: the board's rows, schema in `schema.sql` |
| `SIMS` | the rules that have a board: the fingerprints `tools/build.mjs` prints ("rules ..."), separated by commas |
| `RATE` | rate limit binding, namespace `8301`: 20 posts a minute from one address |
| `READS` | rate limit binding, namespace `8302`: 120 reads a minute from one address, counting only reads that reach the database |

## Release

```
node tools/build.mjs && node tools/site.mjs     # prints the SHA-256 of site/files.json
git add -A && git commit -m "..." && git push
```

Then set `SITE_SHA` to the pushed commit and `MANIFEST_SHA256` to the printed hash: in the dashboard (Workers,
angry-terds, Settings, Variables), or put both in `wrangler.jsonc` and run `npx wrangler deploy` from this folder.
If the build printed other rules than the release before, add them to `SIMS` (keep the old ones for a day, so that
players who have not loaded the new release yet keep their board).

The Worker's own script is part of the release too: `site/_worker/worker.js` and `daily.js` are copies of this
folder's files, listed in `files.json`. `npx wrangler deploy` uploads them from this folder. Without wrangler they can
be deployed from the pinned commit itself: pin the commit, ask the live site for `/files.json` and both files once
(`node tools/site-check.mjs https://terds.ruv.io` does), which puts them in KV under their hashes, then upload the
Worker with those two KV values as its modules, checking each against the hash `files.json` gives. That is how
releases 3 and later were made.

Check it, from the folder `angry-terds/`: `node tools/site-check.mjs https://terds.ruv.io` asks for every file once
and compares it with `site/`. `node tools/live-look.mjs https://terds.ruv.io` then starts the live game in a clean
browser, wins the first level and reads today's board; it posts nothing and leaves nothing behind.

## The Daily board

Rows are replay codes; the Worker checks only their form, every copy of the game plays a row back before it shows
it (ADR-032). What the owner may want to do by hand, in the D1 console or with `npx wrangler d1 execute angry-terds-daily --remote --command "..."`:

```
SELECT day, sim, COUNT(*) AS rows, MAX(score) AS top FROM daily GROUP BY day, sim ORDER BY day DESC;   -- what is there
DELETE FROM daily WHERE day = 359 AND score > 200000;     -- made-up scores burying a day's real rows
DELETE FROM daily WHERE day = 359;                        -- or the whole day
-- after either: set the boards' counts right again (a board takes about 2,000 rows, by this count)
DELETE FROM boards WHERE day = 359;
INSERT INTO boards (day, sim, n) SELECT day, sim, COUNT(*) FROM daily WHERE day = 359 GROUP BY day, sim;
```

Days count from 1 January 2026 (25 December 2026 is day 358). The Worker answers a board from memory for a few
seconds, so a cleared day shows within five. To switch the board off, remove the `DB` binding: the game says the
board is having a rest and plays on.

If the schema changes (`schema.sql`), change the database before the Worker that needs it is deployed. Release 4
replaced the first schema while the board was an hour old and empty.

## Roll back

Set `SITE_SHA` and `MANIFEST_SHA256` back to the release before. Its files are still in KV. It takes a minute, and it
comes before any fix: on 2026-12-26 the fifth release was live from 10:25 to 10:34 local time, flickered on an iPhone
and failed to start in a Safari tab (docs/INCIDENT-2026-12-26.md), and the fourth was put back first.

A device that already holds a release keeps it until its service worker has fetched the one now pinned: the next
opening starts the fetch, and the opening after that runs it (or the same one, if the game had not started yet).
So putting a release back reaches a phone one or two openings later, the same as a new release does.

| Release | `SITE_SHA` | `MANIFEST_SHA256` |
|---|---|---|
| 2026-12-25, build `868179e88bda`: first release, with offline play | `977b57031ed486377b7eb52c41d32d84f47db453` | `b0410b9de1fac60c40c6d3719cdb227723450a354a443c6bcc98b2087a63b97f` |
| 2026-12-25, build `fa17641c495a`: fixes from the independent review | `c73511a3603703768714a016edbc0802c3dce94a` | `7217fd4f35691bbe986d71c43417e72b8079a53ae85b45ef4a669a40a576d48f` |
| 2026-12-26, build `4a0f0c227aa0`, rules `51145932`: the Daily board, first version (its database schema is gone: do not roll back to it) | `e274b220c93625a4221f1fb12b6c2828a7ddff18` | `caabb3a161bbd19d04df1b9f74a1ce3e521f18750f74ef6c1f6ba79fc57c3907` |
| 2026-12-26, build `c600acafb437`, rules `51145932`: the Daily board after its independent review (put back for an hour and a quarter on 2026-12-26, see below) | `c6eb359e9a8dc99cbc86cd22f41a46680edf7f49` | `39bc93ca4b31c83c18dce4605fdfd8759ddc9a050fae2d0feafddf02ccecdeb2` |
| 2026-12-26, build `8b73915d292c`, rules `51145932`: fills an iPhone Home Screen app's screen, stars as plain pictures. WITHDRAWN after nine minutes: it flickers on an iPhone Home Screen app. Do not roll back to it | `55f257529209bf97fa762a0b20b59bc3294d2eba` | `63403d1bbad7f0c4ad0c715abe4e215f0af6bc8064c95e1bfa435425f325c577` |
| 2026-12-26, build `ed3691ad7596`, rules `51145932`: the fill decides once; page and script name their build; the site's page asks for its script by version (live) | `ff3c116ce031145a930771723ff6b08d59af9395` | `26fb6dbe7df4e5106faaa783999a1c8a0b351c13926f8485aa8d2c15a0f28de7` |

The fifth and sixth releases changed the two settings only: their script is the fourth's. What is deployed since the fourth release is the pair `worker.js` (SHA-256 `8dd4aad520cb89329f0ee421127a5dd40b7abfc75fcf007289b987c46a7920c0`)
and `daily.js` (`c34f4b99fed9594e7acf127bdc01134b7216ad83db5d89cfba37e1aa93da4905`), taken from KV under those hashes after the
release was pinned. To roll back to a release from before the board, the script of that release has to be deployed
too (its `worker.js` alone, from that commit); the board's rows stay in D1 untouched.

A browser that held the first release took the second by itself on its next visit (checked in desktop Chrome: one
reload, the old store gone).

`node tools/live-board.mjs https://terds.ruv.io` checks the live board from a clean browser through to a real post.
It leaves two rows (one of them made up, to see it dropped) and prints the hashes to delete them by. Run on
release 4: 11 of 11, and a copy of the posted game under another key was refused.

The KV namespace's id is `bf0f2af6658145439fee9317a0f866a4`. The Worker has no workers.dev address.
