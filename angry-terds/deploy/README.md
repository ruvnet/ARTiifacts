# terds.ruv.io

The site is the folder `angry-terds/site/` of github.com/ruvnet/ARTiifacts at one pinned commit, served by the Cloudflare
Worker `angry-terds` (`worker.js`). See ADR-030 for why.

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

## Release

```
node tools/build.mjs && node tools/site.mjs     # prints the SHA-256 of site/files.json
git add -A && git commit -m "..." && git push
```

Then set `SITE_SHA` to the pushed commit and `MANIFEST_SHA256` to the printed hash: in the dashboard (Workers,
angry-terds, Settings, Variables), or put both in `wrangler.jsonc` and run `npx wrangler deploy` from this folder.

Check it, from the folder `angry-terds/`: `node tools/site-check.mjs https://terds.ruv.io` asks for every file once
and compares it with `site/`.

## Roll back

Set `SITE_SHA` and `MANIFEST_SHA256` back to the release before. Its files are still in KV.

| Release | `SITE_SHA` | `MANIFEST_SHA256` |
|---|---|---|
