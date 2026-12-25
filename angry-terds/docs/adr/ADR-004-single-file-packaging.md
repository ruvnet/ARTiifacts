# ADR-004: One self-contained index.html

## Status
Superseded by ADR-019 for the shipped page. `node tools/build.mjs --single` still produces the one-file page.

## Date
2026-12-25

## Context
The artifact host's content security policy allows only listed CDNs, and the page must be one document.

## Decision
Ship a single `index.html`. Our code is bundled with esbuild, unminified, so it stays readable. three.js loads from the pinned jsDelivr URL (three@0.187.0, older than two weeks at build time). The WASM is inlined as base64. Fonts come from Google Fonts with a fallback stack.

## Alternatives considered
- Multi-file publish: lost because the delivery requirement is one document.
- Inlining three.js: lost because it bloats the page and buries our code, while the pinned CDN copy is allowed by the policy.
- Minified bundle: lost because the readable source is part of the showcase and the size saved is small next to the engine and WASM.

## Consequences
Good:
- One file to publish and inspect.
- Exact version pin makes builds repeatable.
- No WASM fetch or MIME type problems.

Bad:
- The game does not start if jsDelivr is unreachable.
- Base64 adds about a third to the WASM size.
- Unminified code is larger to download.
- The host CSP may block WASM compilation (risk R3); boot must detect this and show a clear message.

## Verification
V-004 `single-file-build`: the build output is one HTML file whose only external requests are the pinned jsDelivr three.js URL and Google Fonts. V-004b `csp-boot`: the published artifact starts and runs the WASM core.

Evidence: `dist/index.html` is about 3.8 MB (sprite art 1.3 MB of WebP, WASM 1.3 MB, both base64); it boots in the real artifact viewer with no console errors and PLAY starts level 1.

## Related ADRs
ADR-001, ADR-003, ADR-009
