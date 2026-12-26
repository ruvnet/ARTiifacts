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
and compares it with `site/`.

## The Daily board

Rows are replay codes; the Worker checks only their form, every copy of the game plays a row back before it shows
it (ADR-032). What the owner may want to do by hand, in the D1 console or with `npx wrangler d1 execute angry-terds-daily --remote --command "..."`:

```
SELECT day, sim, COUNT(*) AS rows, MAX(score) AS top FROM daily GROUP BY day, sim ORDER BY day DESC;   -- what is there
DELETE FROM daily WHERE day = 359 AND score > 200000;     -- made-up scores burying a day's real rows
DELETE FROM daily WHERE day = 359;                        -- or the whole day
```

Days count from 1 January 2026 (25 December 2026 is day 358). To switch the board off, remove the `DB` binding: the
game says the board is having a rest and plays on.

## Roll back

Set `SITE_SHA` and `MANIFEST_SHA256` back to the release before. Its files are still in KV.

| Release | `SITE_SHA` | `MANIFEST_SHA256` |
|---|---|---|
| 2026-12-25, build `868179e88bda`: first release, with offline play | `977b57031ed486377b7eb52c41d32d84f47db453` | `b0410b9de1fac60c40c6d3719cdb227723450a354a443c6bcc98b2087a63b97f` |
| 2026-12-25, build `fa17641c495a`: fixes from the independent review (live) | `c73511a3603703768714a016edbc0802c3dce94a` | `7217fd4f35691bbe986d71c43417e72b8079a53ae85b45ef4a669a40a576d48f` |

The Worker's script changed with the second release (a failed write to KV is no longer an error): what is deployed is
`worker.js` as of that commit, SHA-256 `805bc405838c6df206b667cbe74f9da2e97a5302e9953c0984a00571c1df3851`. A browser that held the first
release took the second by itself on its next visit (checked in desktop Chrome: one reload, the old store gone).

The KV namespace's id is `bf0f2af6658145439fee9317a0f866a4`. The Worker has no workers.dev address.
