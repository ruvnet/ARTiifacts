# GOAP plan: ship Angry Terds

Produced with the `ruflo-goals:goal-plan` skill. Trajectory and tasks are recorded in the ruflo-ai-team run
(coordination state) and with the `ruflo` CLI v3.88.1 (swarm + memory, namespace `goap-plans`).
The ruflo-core MCP hooks named by the skill (trajectory-start/step/end, memory_store) are not connected in this
session, so the CLI and the ai-team tools stand in for them.

```
Goal: "Angry Terds" published as a single-file, mobile-first artifact. Rust/WASM deterministic core,
      three.js r187 WebGPU renderer with WebGL2 fallback, 6 animals, 6 terds, 4 enemies, 15 levels,
      intro with 3D buttons, ADRs, TDD evidence, visual validation of gameplay.

Current State: empty repo. rustc 1.100 + wasm32 target, Node 22, Chrome headless, npm + crates.io reachable,
      2 CPU cores, no GPU. three r187 and rapier2d 0.36 available. Game dev skill suite fetched via npx skills.

Goal State (all must hold):
  G1 core_wasm_built        terd_core.wasm exists, zero imports, cargo tests green
  G2 session_rules_tested   node tests green for win / lose / stars / determinism
  G3 renderer_boots         first frame renders on WebGL2 backend in headless Chrome; WebGPU path attempted
  G4 cast_built             6 animals, 8 terd kinds, 4 enemies, blocks, 3 themes, vfx: gallery screenshots reviewed
  G5 audio_built            all sound names render non-silent, no NaN
  G6 levels_validated       15 levels: stable at rest, solver solution replays to a win
  G7 shell_playable         intro, level select, HUD, aim, fire, ability, win, lose, retry via real pointer input
  G8 visual_validated       portrait and landscape captures of menu, aim, flight, impact, win; no console errors
  G9 adrs_written           ADR-001..011 accepted, evidence linked
  G10 published             artifact live, source bundle delivered

Plan Cost: about 9 agent work-streams, critical path = A1 -> A2 -> A6 -> A8 -> A9 -> A10

Steps:
  A0  recon + skills + contract   pre: none                      eff: contract_ready            cost 1  (lead)
  A1  rust core, TDD              pre: contract_ready            eff: G1                        cost 5  (core agent)
  A2  session + JS wrapper, TDD   pre: G1                        eff: G2                        cost 2  (core agent)
  A3  render boot + kit + harness pre: contract_ready            eff: G3, harness_ready         cost 2  (lead)
  A4  art tree (nested, depth 2)  pre: harness_ready             eff: G4                        cost 6  (art coordinator -> 4 leaves)
  A5  audio                       pre: contract_ready            eff: G5                        cost 2  (audio agent)
  A6  levels + solver             pre: G2                        eff: G6                        cost 4  (level agent)
  A7  ADRs                        pre: contract_ready            eff: G9 (evidence added at A9) cost 1  (adr agent)
  A8  shell + integration + build pre: G2, G3 (G4, G5, G6 as they land)  eff: G7                cost 5  (lead)
  A9  verification                pre: G7                        eff: G8                        cost 3  (lead + independent verifier)
  A10 publish + deliver           pre: G8                        eff: G10                       cost 1  (lead)

Parallelism: A1, A3, A5, A7 start together. A4 starts when the harness is ready. A6 starts when G2 lands.
  With 2 cores, heavy jobs (cargo, headless Chrome) are kept short and staggered.

Risk Factors (replan triggers):
  R1 rapier2d does not build for wasm32 without wasm-bindgen      -> fallback: custom sequential-impulse solver
  R2 WebGPURenderer WebGL2 fallback misbehaves in headless Chrome  -> fallback: classic WebGLRenderer path
  R3 WASM blocked by the artifact CSP                              -> detect at boot, show a clear message; verify on publish
  R4 art modules diverge in style or API                           -> kit.js owned by lead, gallery review gate
  R5 levels unsolvable or trivial                                  -> solver gate: must be solvable, random-shot win rate under 35%
  R6 mobile portrait framing too small                             -> camera director zooms on action; levels capped at 22 units wide
  R7 CPU contention slows agents                                   -> stagger, single-frame captures, release-mode tests only

Fallback: if the art tree is late, ship with the cast that passed the gallery gate and mark the rest in the report.
```

## Replan log (GOAP monitor and replan)

| when | trigger | new state | replan |
|------|---------|-----------|--------|
| A4 start | `ruflo-agent:nested-coordinator`, `ruflo-agent:nested-leaf` and `ruflo-adr:adr-architect` agent types failed to load from their plugins | plugin agent types unavailable | same roles run on `ruflo-core:coder` and a general agent with the nested-coordinator brief |
| A4 +30 min | art coordinator reported that sub-agents in this session have no Agent/Task tool, so depth-2 spawning is impossible; it was building modules serially | nesting unavailable, A4 on a slow serial path | flattened the tree: coordinator keeps animals, terds, smoke test and cohesion pass; lead spawned foes, world and vfx leaves in parallel |
| A8 greybox | first playable capture showed stingy destruction with chunky phone-first blocks | feel below target | Retune 1 sent to core-smith (heavier terds, weaker wood and glass), level-designer re-solves after the new wasm lands |
| A3 | portrait framing made a 22-unit level too small (17 px per unit) | readability risk R6 confirmed | levels compacted to about 14.5 units (launcher at x = -4.5), max launch speeds lowered to match |
| A4/A6, 10:14 to 10:23 | the user supplied six reference paintings ("use this image style") | art direction v1 (backyard, slingshot) obsolete | style v2: four worlds, hand throwing, new cast, new HUD, level map; all art agents re-briefed, levels remapped to four worlds |
| A8 | captures after loading many levels showed frozen frames | renderer state leaked by an un-awaited `compileAsync` | removed per-level precompile, one awaited warm-up at boot (ADR-012) |
| A6/A8, 10:48 | the user asked for "sprites and exact style" | procedural 3D cannot match a painting | style v3: sprites cut from the paintings with a scripted matte / inpaint pipeline, drawn behind the unchanged render contract (ADR-013); title and map became paintings in the page; the 3D art stays as `--art 3d` |
| A9 | `ruflo-ai-team:verifier` agent type failed to load | plugin agent type unavailable | independent review run on `ruflo-core:reviewer` |
| pass 4, 11:47 | the user asked to "improve animations and controls" | sprite art had one rigid pose per thrower, 3D-era particles, still backgrounds, raw drag aiming | new goal state: puppets that throw, painted breakage, living worlds, steadied aim with a visible pull, keyboard aim, hurry-up (ADR-014, ADR-015); plan: pure helpers test-first, then sprites, effects, game wiring, UI, visual checks, review |
| pass 4 | captures showed an overarm wind-up covering the thrower's face at half power | precondition "the throw reads clearly" not met | replanned to an underarm sling; arm no longer switches layers |
| pass 4 | independent review found the range rule and the release smoothing did not do what ADR-015 said | effects of two actions not achieved | both redone test-first (`dragRange`, `follower.release`), ADR reworded to what the code guarantees |
| pass 6, 13:33 | the user asked for more animation, monkey noises, a better width on phones, ricochets and knock-on effects, livelier backgrounds, more complex sets | levels were one storey on flat ground, 14.6 units wide; the physics knew no moving parts | order: core first (test-first), then set pieces cut from the paintings, 15 new levels solved against it, renderer, voices, checks (ADR-017, ADR-018) |
| pass 6 | `tools/casual.mjs` showed 1% wins on the wheel level | precondition "easy to play" not met | terds pass the baskets; ammo, walls and lift speeds eased; the casual win rate became a test |
| pass 7, 15:10 | the user asked for faster loading with a loading modal and animation | one 8.6 MB file: 7 s of empty screen on 4G | measured first (`tools/load-time.mjs`), then split into groups, trimmed three.js and the core, loading screen and window (ADR-019) |
| pass 8, 16:00 | the user asked for more levels and more variation on the existing ones, "a lot more game play" | 15 levels, each played once | core pieces test-first, then 25 layouts, Remix and Twist from the same data, a checked bank for Endless and Daily, art, map, saves (ADR-020, ADR-021) |
| pass 8 | the casual player won 0 to 8% of the drain level and 3% of the icicle level | precondition "easy to play" not met | terds leave a drain at 45% speed so they drop on what is below; icicles became stone weights; both levels rebuilt |
| pass 8 | mirroring put a back wall in front of the thrower | effect "a Remix is playable" not achieved on w2-9 | `flips: false` keeps such a set the right way round |
| pass 9, 17:13 | the user chose from a list of improvements: sounds for the new pieces, a King who fights back, a level editor with share codes, replays, a shared Daily ranking, a fifth world, ruvnet tools | geysers and wind were silent; the King was a passive toilet; nothing could be built or shared | core first (King moves, snapshots, VERSION 4), then the tape of a game, the Workshop and its codes; the pass was run on a ruflo board |
| pass 9 | a won replay ended on "The physics says otherwise" | effect "a replay shows the game that was played" not achieved: the tape's end was reported while the last toilet was still falling | the tape is over only when the game is (`TapePlayer.over`) |
| pass 10, 17:54 | the user asked for Ask Claude to be part of building, play and the rules | Ask Claude only existed around the page | Claude designs Workshop levels, gives the Coach a second opinion, writes Royal Decrees; in each case the physics checks the answer by playing it (ADR-025 to ADR-027) |
| pass 11, 20:30 and 20:36 | the user asked for wider and further distances on harder levels, and for a way to cancel a throw | every set stood within 4.6 m; a throw could only be called off by a gesture nobody knew | Stormwater Bay with long-range stages up to 9.4 m out; a cancel ring that says so, a second finger, right click, Esc (ADR-028) |
| pass 11 | the casual player won 97% of one storm level and 10% of another | precondition "fun and easy to play" not met at either end | throws, TNT and Bucketheads retuned stage by stage until all thirty sat between 32% and 95% |
| pass 11, 20:57 | the user showed the title in the small preview of the claude.ai profile card: buttons on top of each other | the title assumed a phone or larger; the card is 367 x 245 | the buttons get room first and the menu is fitted to its box (ADR-029); shipped at once as a fix of its own, checked on the real card |
| pass 11, 21:17 | the user asked for offline mode and a deployment to terds.ruv.io | an artifact cannot run a service worker; the tools could not hand Cloudflare 8 MB of files | a site of its own with a service worker, one store per build; a Worker that serves one pinned commit and checks every file (ADR-030, ADR-031) |
| pass 11 | creating a repository and opening a pull request were refused for this connection | action "publish the source" not available as planned | the user chose their existing repository; the branch was pushed and the pull request left for the user to open |
| pass 11, 22:02 | the user found the controls worse: "weird second line" | the Coach's gold arc stayed on screen with no word about what it was | his bubble says what the gold dots are, a second whistle clears them, the arc steps back while the player aims |
| pass 12, 22:41 | an independent review of everything that takes outside input found three medium and six low faults, none critical or high (docs/REVIEW-2026-12-25.md) | the plan had no step between "gates pass" and "released" in which someone who had not written the code tried to break it | eight fixed and released, each with a test that fails on the release before; one kept as a known limit. Checked: an artifact's shared storage takes writes only from its owner and invited contributors, so a public Daily board cannot live there; left to the owner to decide |
| pass 13, 06:31 | the owner said to keep pushing after the question about a public Daily board | an artifact's shared storage takes no writes from the public; the site's Worker may have 10 ms of CPU a request, too little to replay a game | the board is on the site only, a row is a replay code, the Worker checks its form and every device replays a row before it shows it (ADR-032); D1 database, a fingerprint of the rules per build, the Worker's own modules shipped in the release and deployed by hash |
| pass 13, 07:40 | an independent review of the live board found one high, two medium and two low faults (docs/REVIEW-2026-12-26.md) | the board had gone live on its author's review alone: the step that found nine faults the day before was skipped for an endpoint open to anyone | all five acted on and released an hour after the first release: one spelling per game, a row known by its throws, a row confirmed only if it plays back to exactly its throws, the rules kept with a saved game, a counted cap, answers from memory, a limit on reads |
| pass 14, 09:20 | the owner sent a screenshot from the iPhone's Home Screen app: "space along the bottom" | goal state "plays full screen on a phone" was never observed: nothing had been seen on a phone, and the screenshot showed two faults, a 62 point band below the page (an open iOS bug, WebKit 313800) and no stars at all | the page makes itself as tall as the screen when it is short by its status bar, keeps every control out of the added part, and goes back if the taller page scrolls; stars are plain pictures; Settings says what the phone measures (ADR-033). Not confirmed on a device: the next screenshot decides whether the reserve at the bottom can go |
| pass 15, 10:30 | nine minutes after release 5 the owner reported flicker in the Home Screen app, and a start-up error in Safari | two preconditions of "released" were never true: "the fill holds still on a device" (the tests held the device still instead: a page that answers a taller document with a taller height sent the script round in a loop, about 25 changes a second) and "a browser runs the page and the script of one release" (Safari ran a kept older script with the new page). Release 4 was put back within four minutes | the fill decides once per frame and never judges a filled page, with a counter behind it; test devices answer, and ten kinds must hold still; the page and the script name their build and refuse to run mixed; the site's page asks for its script by version; a failed start says what failed (ADR-033 second form, ADR-034, docs/INCIDENT-2026-12-26.md). Replan rule added: putting the last release back comes before any fix |
