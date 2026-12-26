# ADR-034: The page and the script name their build; the site's page asks for its script by version; a failed start says what failed

## Status
Accepted. Relates to ADR-030 and ADR-031 (the site, its Worker and service worker), ADR-033.

## Date
2026-12-26

## Context
Five minutes after release 5 went live, the owner's iPhone showed this in Safari: "The game needs WebGL2 or WebGPU and
WebAssembly. Try another browser or update this one.", and below it
`null is not an object (evaluating '$("star-img").setAttribute')`.

- The phone lacked nothing. The page was release 5's and the script was release 4's: Safari had kept the older
  `app.js` and ran it with the new page. Release 5 had removed the element the old script looked for.
- The Worker is not the cause. It answers every file with `max-age=0, must-revalidate` and an ETag, and gives a 304
  only for the file it would send (checked again). Nor is the service worker: it serves page and script from one
  store per build. A browser can still hand a page a script it kept: when it restores a tab, or walks its history,
  it takes what it has without asking. Which of these Safari did is not known.
- The same page address and the same script address across releases make such a mix possible in both directions.
  Earlier releases only added to the page, so an older script never missed anything. That was luck.
- The message blamed the browser for every kind of failed start.

## Decision
1. **Both halves carry the name of the build they were made in.** `tools/build.mjs` hashes the script and everything
   the page is made from (the template, `web/fill.js`, `web/boot.js`) into twelve hex digits. The page holds it as
   `terdBoot.made`, the script as `MADE` (module `terd-made`). The script compares the two before it touches the
   page. A page from before this decision has no name, which also counts as different.
2. **If they differ, nothing of the game starts.** The page is loaded again, once, without a word: a reload asks the
   server afresh, which is usually enough. If the halves still differ, the sheet says "Two versions of the game got
   mixed up in this browser", shows both names, and LOAD IT AGAIN goes to the same page at an address with
   `?fresh=...`, which no kept copy can answer. The one automatic reload is remembered in `sessionStorage`; where
   that cannot be written, there is no automatic reload at all, so nothing can go round in circles.
3. **The site's page asks for its script at an address that names the script's bytes**: `./app.js?v=<12 hex of its
   SHA-256>` (`tools/site.mjs`), in the preload and in the script tag. A script kept under the plain address, or
   under another version's, is never what a new page is handed. The Worker and the service worker go by the path
   alone, so they answer the same file whatever follows the question mark. The artifact's page keeps the plain
   address: its files are released together by the platform.
4. **A failed start says what failed.** The browser is blamed only when the graphics device would not start (the
   error is marked where the renderer is created) or there is no WebAssembly. Anything else is "a fault in the
   game, not in your browser or your phone", with the error underneath and LOAD IT AGAIN. The sheet is written with
   what every release of the page has had, and makes its own button on a page that has none.

## Consequences
- An older page with this script, and this page with any other script, are both caught before a single element is
  looked up.
- `three.js` is imported by the script under its plain address. It has been the same file since the first release.
  When it changes, an older copy kept by a browser would not be caught by any of this: the script's import of a
  name the old file lacks fails while the page is still loading, before any of the game's code runs. Known, not
  solved here; the fix would be to give that import a versioned address too.
- Pictures and sounds are asked for under plain addresses as well. A kept older picture cannot stop the game; it
  can look wrong until the service worker has stored the release, which checks every file against its hash.
- Tests: `tests/visual/loading.mjs` serves a page from another release, and one with no name: one automatic
  reload, then the sheet, and LOAD IT AGAIN starts the game once the right page is there. It also covers a fault
  of the game's own and a browser with no graphics. `tests/visual/offline.mjs` answers the plain address with a
  script that throws, as a kept copy would, and the game starts without ever asking for it.

## Alternatives considered
- **Only the versioned address.** It stops the new page from getting an old script. It does nothing for an old page
  that asks under the plain address and gets the new script.
- **Only the names.** It catches every mix, but each one costs a reload, and a browser that keeps answering from
  what it kept would land on the sheet every time.
- **The Worker serving old versions by hash.** Every file of every release is still in KV. But an address that can
  call up any old page is a way to bring back a release with a known fault, on our own origin.
- **File names with the hash in them** (`app.3f2a....js`). The cleanest form, and the service worker's list, the
  Worker's list and the artifact all go by fixed paths. A query leaves those as they are.
