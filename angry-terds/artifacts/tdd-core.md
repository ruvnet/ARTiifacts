# TDD log: terd-core and web/src/sim (London-style: behavior first, at the public boundary)

Iteration ran with LTO off in /tmp/terd-dev for speed; the final runs below use the plain release profile.

## Batch A: world, stability, predict, lifecycle (red against an API skeleton, 6 failed, 2 passed vacuously)
- house_is_stable_at_rest: red (empty body buffer) -> green
- pyramid_of_15_wood_blocks_stable: red (empty buffer) -> green
- predict_matches_flight: red (0 of 60 floats) -> green
- deterministic_replay: red -> stayed red after batch A ("script must hit something") -> green with damage
- no_tunneling: vacuous pass on skeleton -> green against real CCD
- out_of_bounds_enemy_counts_as_kill: red -> green
- spent_projectile_vanishes: red -> green
- perf_smoke_120_bodies: print only, never red

## Batch B: damage (8 red, 2 passed vacuously)
- turd_damages_wood_pillar: red -> green
- spit_shatters_glass_and_punches_through: red -> green
- stone_shrugs_off_turd: vacuous pass (no damage yet) -> green
- direct_hit_kills_soap: red -> green (rolling-ball spin no longer counts as approach speed)
- small_drop_does_not_hurt_soap: vacuous pass -> green
- long_fall_hurts_soap: red -> green
- toilet_is_tough: red -> green
- heavy_block_landing_crushes_soap: red -> green
- score_accounting: red -> green
- impacts_are_capped_and_sorted: red -> green

## Batch C: abilities (11 red against ability() stub)
- boost_speeds_up_and_caps: red -> green
- split3_yields_three_globs_with_spread: red -> green
- spray_yields_eight_droplets_that_expire: red -> green
- acid_zone_eats_wood_but_barely_stone: red -> green
- hurl_without_tap_makes_zone_on_contact: red -> green
- slam_dives_and_shockwaves: red -> green
- bomb_kills_soap_nearby: red -> green
- cowpie_explodes_one_second_after_contact: red -> green
- ability_fires_once_and_not_after_spent: red -> green
- spray_enemy_chain_reaction: red -> green
- explosions_throw_light_bodies_further: red -> green

## Added after implementation as regression coverage (green on first run, no red phase)
- sleeping_stack_wakes_when_support_breaks
- ability_event_is_reported_by_the_next_step
- glob_breaking_nothing_keeps_stone_nearly_intact

## JS layer (red: ERR_MODULE_NOT_FOUND for core.js and session.js, both files)
- core.test.mjs (9): 8 green on first implementation; "views survive wasm memory growth" failed on an
  over-strict float equality in the test (1e-11 vs 0), tolerance fixed -> green
- session.test.mjs (9): green on first implementation; fixture solutions found by brute-force search

## Final: cargo test --release
```
     Running unittests src/lib.rs (target/release/build/terd-core/cafa8ba87ca61608/out/terd_core-cafa8ba87ca61608)
test result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s
     Running tests/abilities.rs (target/release/build/terd-core/f737e0d103e7c2ad/out/abilities-f737e0d103e7c2ad)
test result: ok. 14 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s
     Running tests/damage.rs (target/release/build/terd-core/90d75d4f5ab9f688/out/damage-90d75d4f5ab9f688)
test result: ok. 10 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s
     Running tests/stability.rs (target/release/build/terd-core/d224a3cb3199d229/out/stability-d224a3cb3199d229)
test result: ok. 8 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s
test result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s
```

## Final: node --test tests/unit/core.test.mjs tests/unit/session.test.mjs
```
# tests 18
# pass 18
# fail 0
# duration_ms 2829.65621
```

Note: `node --test tests/unit/` (the package.json test:js script) fails on Node 22 with MODULE_NOT_FOUND; use `node --test tests/unit/*.test.mjs`.

## Retune 1 (lead request: chunky pieces, launch speeds 11.5 to 15 m/s)

New tests in crates/terd-core/tests/retune.rs, run against the old tuning first:
- a plank at 11 / breaks at 13: red (37.6% at 11) -> still red with the starting constants (13 m/s did not break
  on the direct hit) -> green with wood K 5.8
- b 1x1 wood damage and shove: red (36.6%) -> green
- e soap dies from 8 m/s: red (19% hp left at 8) -> green
- c spit vs 0.4 x 1.6 glass, d stone vs turd and boulder, e toilet, g bomb vs plank: green on first run
  (already true before the retune), kept as regression coverage

Constants: terd base density 1.6 -> 2.4; block density [1.0,0.9,2.4] -> [0.7,0.6,2.2]; hp base [18,6,50] ->
[10,4,40]; hp per area [30,12,80] -> [16,7,60]; wood K 5.0 -> 5.8. J0 unchanged.

Changed expectations in existing tests:
- acid_zone_eats_wood_but_barely_stone: early sample 60 -> 30 frames (26 hp wood is gone within 1 s)
- glob_breaking_nothing_keeps_stone_nearly_intact: stone hp > 0.97 -> > 0.95 (measured 0.966)
- core.test.mjs launchVelocity: max speeds 17/20 -> 13/15, following the lead's constants.js (expected 9.5 at half spit)

Final: cargo test --release 39 passed (14 abilities, 10 damage, 7 retune, 8 stability); core.test.mjs 9/9.
Stale stored data only: session.test.mjs "winning early pays 10000" (fixture shots) and levels.test.mjs
"every stored solution wins" need re-solving (session fixture left as is per instruction).

## Retune 2 (enemy kind 0: soap bar -> Potty, a small toilet)

Tests changed first and run against the old tuning (red: small drop 22% damage, 2 m wood-block crush and plank
rest positions reflect the old 0.5 tall box, score 3350 vs 3400, house position), then tuned to green.
- size (0.80,0.50) -> (0.80,0.90); density 0.9 -> 0.7; friction 0.15 -> 0.5 (Min combine rule removed);
  hp 35 -> 40; J0 1.0 -> 1.5; K 35 -> 45
- new: wood_block_from_2m_crushes_potty (replaces stone-on-soap), potty_sits_stably_on_a_plank
- changed expectations: direct-hit speeds 9 -> 8 minimum; spawn heights 0.25 -> 0.45; score 350 -> 400
- fixture level-basic.json potty y 0.25 -> 0.45; web ids and ENEMY_INFO renamed

Final: cargo test --release 40 passed. Stored shot solutions not re-solved.
