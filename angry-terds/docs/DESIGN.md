# Angry Terds: design brief

> Status: this brief describes the first design (backyard, slingshot, six animals in 3D). The art direction
> changed during the build: see `docs/style/STYLE.md` (v2 and v3) and ADR-013 for what shipped. The core loop,
> feel targets and performance budget below still hold.

Process guide: `threejs-game-director` skill suite (found with `npx skills find`), read-only copies in
`/home/claude/skills-scout/refs/`. Phases: loop and feel, world and look, signature VFX, interface, triage and perf, QA and ship.

## Design brief

- Player promise: you are the zoo's revenge. Fling angry terds at the smug Clean Team until nothing sparkles.
- Target feeling: gleeful mess. Every shot ends in a splat, a crack, or a chain reaction.
- Primary verb: pull back, aim, release (touch anywhere, trajectory dots show the arc).
- Secondary verb: tap during flight to trigger the terd's ability.
- Every 5 to 30 seconds: one shot, one physics payoff.
- Across 1 to 5 minutes: clear a level, earn up to 3 stars, unlock the next level, meet a new animal or enemy.
- Lose, learn, restart: out of ammo with enemies standing. Retry is one tap and reloads in under a second.
- Reward: score, stars, leftover-ammo bonus. Risk: a wasted shot costs the 3-star line.
- A better player: picks weak materials, times abilities, uses explosive enemies for chain reactions.
- Next decision is communicated by: ammo queue (which animal is next), trajectory dots, enemy fear reactions.
- Non-goals: level editor, online leaderboards, in-app purchases, pinch zoom.

## Core loop contract

Player does PULL-AIM-RELEASE to achieve KILL ALL CLEAN TEAM ENEMIES while LIMITED AMMO creates risk;
success gives STARS + NEXT LEVEL, failure causes RETRY.

Proof obligations (each is a test):
1. Verb mapped to real input: pointer drag on the canvas fires a projectile (visual test with real pointer events).
2. Objective visible: enemy count and ammo queue in HUD.
3. Pressure in first minute: level 1 has 3 shots.
4. Reward changes state: stars and unlocks persist.
5. Failure teaches: lose screen shows enemies left.
6. Restart is fast: retry under 1 s.

## Cast (all original, procedural, no third-party IP)

Terds (projectiles) and their throwers:

| id | key     | Terd           | Thrower            | Tap ability                                  | Best against   |
|----|---------|----------------|--------------------|----------------------------------------------|----------------|
| 0  | turd    | Classic Turd   | Mango the monkey   | Fart Boost: +35% speed                       | wood           |
| 1  | spit    | Loogie         | Dolly the llama    | Triple Spit: splits into 3                   | glass          |
| 2  | squirt  | The Squirts    | Gus the hippo      | Spray: bursts into a cone of 8 droplets      | glass, enemies |
| 3  | hurl    | Hurl           | Hairball the cat   | Acid Splash: corrosive zone, damage over time| wood, enemies  |
| 4  | boulder | Dung Boulder   | Tiny the elephant  | Slam: dives straight down with a shockwave   | stone          |
| 5  | cowpie  | Cow Pie        | Bessie the cow     | Methane Bomb: explodes                       | everything     |

The Clean Team (enemies):

| id | key    | Name      | Shape           | Trait                                  |
|----|--------|-----------|-----------------|----------------------------------------|
| 0  | soap   | Soapy     | box 0.80 x 0.50 | slippery, weak                         |
| 1  | tp     | Rollo     | ball r 0.42     | rolls, medium                          |
| 2  | spray  | Spritz    | box 0.50 x 0.95 | explodes when destroyed (chain reaction)|
| 3  | toilet | Sir Flush | box 1.30 x 1.50 | boss, heavy, very tough                |

Materials: 0 wood (planks), 1 glass (weak, shatters), 2 stone (heavy, tough).

## Worlds and level plan (15 levels, 3 worlds x 5)

One new concept at a time, then combine, breathing room after pressure.

- World 1, Backyard (theme 0, sunny lawn, picket fence, hedges): L1 teach aiming (monkey, 1 soap in a wooden
  frame). L2 confirm (2 soaps, glass). L3 introduce llama + glass tower. L4 Rollo rolls. L5 twist: two towers, 4 shots.
- World 2, Bathroom Blitz (theme 1, giant tiled bathroom, bathtub skyline, soft pink and teal): L6 introduce hippo.
  L7 introduce Spritz chain reactions. L8 introduce cat acid vs wood bunker. L9 stone appears. L10 combo fortress.
- World 3, Sewer Showdown (theme 2, dusk green glow, pipes, brick): L11 introduce elephant vs stone. L12 introduce
  cow bomb. L13 mixed fortress. L14 pressure level, tight ammo. L15 boss: Sir Flush in a stone castle.

Spatial format: side view, 2.5D. Launcher on the left (x about -7), structures on the right (x from 1 to 10),
ground top at y = 0. Level width at most 22 units so a phone in portrait still frames it.

## Art direction

Claymation toy diorama. Chunky rounded forms, saturated warm palette, soft key light plus cool rim, gentle contact
shadows. Big expressive eyes with heavy brows. The gross-out is cartoon cute, never realistic: terds are glossy
chocolate swirls with furious faces, vomit is confetti-chunky lime, diarrhea is mustard caramel.

Signature moment: the splat. Every impact leaves a stain that stays on blocks, enemies and ground for the level.

Palette roles: terd brown #6b3f1d, mustard #d9a521, lime hurl #9bd430, spit mint #cfeee0, Clean Team porcelain
#f4f7fb with aqua #27c4d9 trim, soap pink #ff8fb3, danger red #e5443b, UI ink #2b1a0e, UI cream-free: buttons are
candy brown, toilet-seat white and plunger red.

## Feel targets (from game-feel reference)

- Launch response under 100 ms: band snap, fart, squash-stretch on release.
- Trauma shake (trauma squared): block break 0.15, enemy kill 0.3, explosion 0.7, cap 1.0.
- Hitstop: 70 ms at 0.05 scale on enemy kill and explosions only.
- Slow motion 0.35x for 0.8 s on the level's final kill.
- Camera follows the terd in flight, eases back to the launcher for the next shot.
- All randomness seeded. All time driven by the sim clock so tests and replays are deterministic.

## Performance budget (mobile first)

- 60 fps target on a mid-range phone, 30 fps floor. Draw calls under 220, triangles under 250k.
- DPR capped at 2 (tier 2), 1.5 (tier 1), 1 (tier 0). Shadow map 2048 / 1024 / off.
- Adaptive tier: measured frame time over the first 90 frames of play picks the tier, and it can step down later.
- Physics: fixed 1/60 s, at most 4 catch-up steps per frame.
