# ADR-030: A site of its own, served from one pinned commit

## Status
Accepted. Relates to ADR-019 and ADR-023.

## Date
2026-12-25

## Context
The game lived only as a Claude artifact. The request: deploy it to terds.ruv.io. The build is about 8 MB in 130
files. The tools at hand could call the Cloudflare API and push to GitHub, but could not hand Cloudflare the files
directly, and no upload token should pass through a chat.

## Decision
- **`site/` is the release**: the build's files unchanged (`tools/site.mjs`), what offline play needs (ADR-031), and
  `files.json`, which lists every file with its size and SHA-256. It is committed, so a release is a commit.
- **A small Worker serves it** (`deploy/worker.js`, Worker `angry-terds`, custom domain `terds.ruv.io`). It is pinned
  to one commit (`SITE_SHA`) of the repository the game's source lives in (`ruvnet/ARTiifacts`, folder
  `angry-terds/`) and to that commit's list (`MANIFEST_SHA256`). A file is fetched from
  raw.githubusercontent.com the first time it is asked for, checked against the list, and kept in KV under its hash.
  A file that does not match is neither kept nor served. Only listed paths exist; anything else is a 404 that never
  reaches GitHub. The list itself is served at `/files.json`, so anyone can check a release. GET and HEAD only.
- **Release**: push, run `tools/site.mjs`, set the two values. **Roll back**: set the previous two. Files shared between
  releases are stored once. After a release every file is asked for once from outside and compared with the local
  copy, so no visitor waits for GitHub.
- **Headers**: every answer is revalidated (`max-age=0, must-revalidate`, ETag from the hash) so a browser never mixes
  two releases; pages carry a Content-Security-Policy under which nothing loads from another host.
- **The same game**: `app.js`, `three.js`, `core.wasm`, art and audio are byte for byte the artifact's. Ask Claude
  exists only inside Claude: on the site the Workshop's Ask Claude, the Coach's second opinion and the Royal Decree
  are not shown. Progress is kept per site and is not shared with the artifact.

## Alternatives considered
- **Workers static assets**, uploaded directly: the right home for static files (no Worker run per request), but the
  upload needs the files or an upload token to pass through the conversation. Can replace this Worker later, from the
  same `site/` folder: connect the repository under Workers Builds, or run `wrangler deploy` (`deploy/wrangler.jsonc`).
- **GitHub Pages behind a CNAME**: no control over headers, and the service would not be on the owner's Cloudflare.
- **Proxying GitHub without a list**: any path of the repository would be served, and a changed file would go unnoticed.

## Consequences
Good: a release is one commit and two values; nothing unverified is served; rolling back is instant. Bad: every
request runs the Worker (static assets would not), and the first request for a file after a release depends on GitHub
being reachable.
