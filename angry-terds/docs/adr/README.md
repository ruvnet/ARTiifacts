# Architecture Decision Records

All dated 2026-12-25. Accepted unless marked; ADR-009 is superseded by ADR-013, and ADR-004 by ADR-019 for the shipped page. ADRs are binding unless superseded by a newer Accepted ADR.

| ADR | Title | Depends on / relates to |
|-----|-------|-------------------------|
| [ADR-001](ADR-001-deterministic-rust-wasm-core.md) | Deterministic Rust/WASM simulation core behind a zero-import C ABI | ADR-002, ADR-004, ADR-005, ADR-007 |
| [ADR-002](ADR-002-rapier2d-physics-engine.md) | rapier2d inside our own crate, gameplay rules beside it | ADR-001, ADR-005, ADR-007, ADR-008 |
| [ADR-003](ADR-003-threejs-webgpurenderer.md) | three.js r187 WebGPURenderer with a WebGL2 fallback | ADR-004, ADR-007, ADR-009, ADR-011 |
| [ADR-004](ADR-004-single-file-packaging.md) | One self-contained index.html | ADR-001, ADR-003, ADR-009 |
| [ADR-005](ADR-005-renderer-free-session.md) | Renderer-free Session state machine owns turn rules | ADR-001, ADR-007, ADR-008 |
| [ADR-006](ADR-006-mobile-first-input-camera.md) | Mobile-first input and camera | ADR-001, ADR-007, ADR-008 |
| [ADR-007](ADR-007-tdd-test-strategy.md) | TDD at three layers with a stepped sim clock | ADR-001, ADR-005, ADR-006, ADR-008 |
| [ADR-008](ADR-008-levels-as-data-solver-gate.md) | Levels are data, validated by a solver | ADR-002, ADR-005, ADR-006, ADR-007 |
| [ADR-009](ADR-009-procedural-only-assets.md) | Procedural-only original assets | ADR-003, ADR-004, ADR-011 |
| [ADR-010](ADR-010-delivery-process.md) | GOAP plan and nested agent swarm with a written contract | ADR-007, ADR-008 |
| [ADR-011](ADR-011-performance-budget-quality-tiers.md) | Performance budget and adaptive quality tiers | ADR-003, ADR-007, ADR-009 |
| [ADR-012](ADR-012-no-per-level-precompile.md) | Warm the renderer once at boot, never precompile per level | ADR-003, ADR-007 |
| [ADR-013](ADR-013-sprite-art-from-reference-paintings.md) | Sprite art cut from the supplied reference paintings (supersedes ADR-009) | ADR-003, ADR-004, ADR-011 |
| [ADR-014](ADR-014-cutout-puppets-painted-effects-living-plates.md) | Cutout puppets, painted effects and living backgrounds | ADR-013, ADR-011 |
| [ADR-015](ADR-015-steadied-aim-pull-band-keys-and-hurry-up.md) | Steadied drag aiming, pull band, keyboard aim and a hurry-up tap | ADR-006, ADR-007 |
| [ADR-016](ADR-016-pulse-studio-soundtrack.md) | Soundtrack and effects rendered by Pulse Studio | ADR-004 |
| [ADR-017](ADR-017-ricochet-pops-and-moving-sets.md) | Ricochet, pops and moving sets on islands | ADR-002, ADR-006, ADR-008 |
| [ADR-018](ADR-018-living-paintings-and-voices.md) | Paintings that move, and voices for the cast | ADR-014, ADR-016 |
| [ADR-019](ADR-019-small-page-files-in-groups-loading-screen.md) | A small page that loads its files in groups, behind an animated loading screen | ADR-003, ADR-004, ADR-011 |
| [ADR-020](ADR-020-forty-levels-three-versions-new-pieces.md) | Forty levels in three versions each, built from new pieces | ADR-008, ADR-017 |
| [ADR-021](ADR-021-endless-and-daily-from-a-checked-bank.md) | Endless and the Daily stage draw from a bank of checked seeds | ADR-008, ADR-020 |
| [ADR-022](ADR-022-a-king-who-fights-back.md) | A King who fights back, one move per world, inside the fixed step | ADR-001, ADR-017, ADR-020 |
| [ADR-023](ADR-023-a-game-is-its-throws-replays-and-codes.md) | A game is the list of its throws: replays, and codes that carry them | ADR-001, ADR-005, ADR-022 |
| [ADR-024](ADR-024-the-workshop-level-codes-with-proof.md) | The Workshop: levels built from a catalogue, codes that carry their own proof | ADR-008, ADR-020, ADR-022, ADR-023 |
| [ADR-025](ADR-025-ask-claude-builds-the-physics-decides.md) | Ask Claude builds a level; the physics decides whether it is one | ADR-023, ADR-024 |
| [ADR-026](ADR-026-the-coach-tries-throws-on-the-physics.md) | The Coach tries throws on the physics; Claude may give a second opinion | ADR-022, ADR-024, ADR-025 |
| [ADR-027](ADR-027-the-royal-decree-claude-sets-the-rules.md) | The Royal Decree: Claude sets the rules of a challenge, the court makes it fair | ADR-020, ADR-022, ADR-024, ADR-025 |
| [ADR-028](ADR-028-stormwater-bay-long-range-stages-and-calling-a-throw-off.md) | Stormwater Bay: gusts, long-range stages, and calling a throw off | ADR-015, ADR-018, ADR-020, ADR-022 |
| [ADR-029](ADR-029-the-title-fits-any-frame.md) | The title fits any frame | ADR-011, ADR-013 |
| [ADR-030](ADR-030-a-site-of-its-own-served-from-one-pinned-commit.md) | A site of its own, served from one pinned commit | ADR-019, ADR-023 |
| [ADR-031](ADR-031-offline-play-one-store-per-build.md) | Offline play: one store per build, nothing kept unchecked | ADR-019, ADR-030 |
| [ADR-032](ADR-032-a-public-daily-board-rows-are-replays.md) | A public Daily board on the site: a row is a replay, and every device confirms what it shows | ADR-021, ADR-023, ADR-030, ADR-031 |
| [ADR-033](ADR-033-the-page-fills-an-iphone-screen-itself.md) | The page fills an iPhone's screen itself when iOS lays it out short; a star is a plain picture | ADR-029, ADR-030, ADR-031, ADR-034 |
| [ADR-034](ADR-034-the-page-and-the-script-name-their-build.md) | The page and the script name their build; the site's page asks for its script by version; a failed start says what failed | ADR-030, ADR-031, ADR-033 |

## Dependency list

Direct prerequisites (the table above also lists non-blocking relations).

- ADR-001: none
- ADR-002: ADR-001
- ADR-003: none
- ADR-004: ADR-001, ADR-003
- ADR-005: ADR-001, ADR-002
- ADR-006: ADR-001
- ADR-007: ADR-001, ADR-005
- ADR-008: ADR-002, ADR-005, ADR-007
- ADR-009: ADR-003, ADR-004
- ADR-010: none
- ADR-011: ADR-003, ADR-009
- ADR-012: ADR-003
- ADR-013: ADR-003, ADR-004
- ADR-014: ADR-013
- ADR-015: ADR-006
- ADR-016: ADR-004
- ADR-017: ADR-002, ADR-006, ADR-008
- ADR-018: ADR-014, ADR-016
- ADR-019: ADR-003, ADR-004, ADR-011
- ADR-020: ADR-008, ADR-017
- ADR-021: ADR-008, ADR-020
- ADR-022: ADR-001, ADR-017, ADR-020
- ADR-023: ADR-001, ADR-005, ADR-022
- ADR-024: ADR-008, ADR-020, ADR-022, ADR-023
- ADR-025: ADR-023, ADR-024
- ADR-026: ADR-022, ADR-024, ADR-025
- ADR-027: ADR-020, ADR-022, ADR-024, ADR-025
- ADR-028: ADR-015, ADR-018, ADR-020, ADR-022
- ADR-029: ADR-011, ADR-013
- ADR-030: ADR-019, ADR-023
- ADR-031: ADR-019, ADR-030
- ADR-032: ADR-021, ADR-023, ADR-030, ADR-031
- ADR-033: ADR-029, ADR-030, ADR-031, ADR-034
- ADR-034: ADR-030, ADR-031, ADR-033
