# Final evidence

Written by tools/evidence.mjs. Build: dist/, page 182 KB plus its files.

## Unit and core tests

- cargo test --release: 65 passed
- node --test tests/unit/*.test.mjs: 116 passed
- node tools/solve.mjs: 120/120 stages pass

## Visual validation of gameplay (headless Chrome, stepped clock, real pointer input)

| run | viewport | backend | checks | captures | draw calls | console errors |
|---|---|---|---|---|---|---|
| v6-portrait | 390 x 780 | webgl | 121/121 | 75 | 42 / 49 / 70 / 50 | 0 |
| v6-landscape | 844 x 390 | webgl | 121/121 | 75 | 43 / 51 / 74 / 54 | 0 |
| v6-portrait-webgpu | 390 x 780 | webgpu | 121/121 | 75 | 42 / 49 / 70 / 50 | 0 |
| v5-loading | 390 x 780 | webgl | 19/19 | 7 |  | 0 |

### Checks of v6-portrait

- pass: boot
- pass: backend
- pass: 40 levels
- pass: four worlds
- pass: title is not flat
- pass: title painting is up
- pass: play enabled
- pass: all buttons of the title are on screen
- pass: trophies sheet: a row per world, Endless and the daily streak
- pass: settings sheet opens
- pass: the screen behind an open sheet is inert
- pass: Escape closes the settings sheet
- pass: sound toggle flips
- pass: sheets close again
- pass: PLAY starts level 1
- pass: hud visible
- pass: tray shows the terds
- pass: still aiming while held
- pass: the drag hint leaves once a real drag starts
- pass: release fires (real input)
- pass: first shot scored or returned to aim
- pass: tray tile selects another terd (real click)
- pass: selected tile is highlighted
- pass: selected terd is the one thrown
- pass: full power takes a longer pull (42% of the short side)
- pass: the aim settles on the finger
- pass: the pull band is drawn under the finger with its range ring
- pass: the thrower winds its arm down and back
- pass: a twitch of the finger on release does not move the shot
- pass: the pull band goes away on release
- pass: a quick flick is thrown with all of its pull
- pass: a tap after the trick hurries the world along (three steps a frame)
- pass: the speed-up badge shows while it runs
- pass: normal speed returns with the next throw
- pass: an arrow key starts aiming with the last power
- pass: arrows change angle and power in steps
- pass: keyboard aiming shows the arc but no pull band
- pass: Space throws what the arrows aimed
- pass: a toilet bursts into pieces of its own painting
- pass: the pieces are gone again once things settle
- pass: lagoon: the waterfall falls, clouds drift, pollen floats
- pass: snow world: it snows
- pass: sewer: slime pours, neon flickers, spores rise
- pass: volcano: five lava falls, embers, fire glow
- pass: every set is on screen whole while the player decides
- pass: the sets are drawn large
- pass: world 1: the background moves by itself
- pass: world 2: the background moves by itself
- pass: world 3: the background moves by itself
- pass: world 4: the background moves by itself
- pass: the Ferris wheel turns
- pass: left alone, the monkey fidgets and makes noises
- pass: a short throw splashes into the lagoon
- pass: a terd thrown at a wall bounces back
- pass: then it bursts
- pass: the monkey screeched as it threw
- pass: the cable car falls when its pillar goes
- pass: pause
- pass: sim frozen while paused
- pass: Space on the focused RESUME button resumes
- pass: stored solution wins level 1
- pass: three stars shown for a three star win
- pass: result sheet shown
- pass: progress saved
- pass: winning a level offers its Remix
- pass: the result sheet fits the screen
- pass: NEXT loads level 2
- pass: wasting all terds loses
- pass: RETRY restarts the level fast
- pass: level solutions: 40 of 40 win in the browser with two stars or more
- pass: Remix solutions: 40 of 40 win in the browser with two stars or more
- pass: Twist solutions: 40 of 40 win in the browser with two stars or more
- pass: boss bar shows on the last level
- pass: a plunger throws a terd back up
- pass: the fountain lifts a terd
- pass: a steady fountain is always up
- pass: a pulsing fountain comes and goes
- pass: a terd goes down one drain and comes out of the other
- pass: a terd in a bubble is one more throw
- pass: in the dark the light sweeps the set
- pass: and follows a terd in flight
- pass: the badge names the Twist
- pass: TRY THE REMIX plays the Remix of the same level
- pass: after the Remix the Twist is offered, or the next level
- pass: the map opens on the Remix tab
- pass: the Twist tab says what the Twist is
- pass: PLAY on that tab starts the Twist
- pass: ENDLESS starts a run with three hearts
- pass: a lost stage costs a heart
- pass: and the same stage comes again
- pass: no free restart in a run
- pass: leaving goes to the title, and the run waits there
- pass: without hearts the run is over
- pass: DAILY starts the stage of the day
- pass: map visible
- pass: map shows the world painting
- pass: a locked page says so instead of offering PLAY
- pass: back on page 1 the first unbeaten level is selected
- pass: tapping a node selects it
- pass: map PLAY starts the selected level
- pass: tapping the selected node plays it
- pass: terd kind 0 can be brought to hand
- pass: terd kind 0 ability fires on tap
- pass: terd kind 1 can be brought to hand
- pass: terd kind 1 ability fires on tap
- pass: terd kind 2 can be brought to hand
- pass: terd kind 2 ability fires on tap
- pass: terd kind 3 can be brought to hand
- pass: terd kind 3 ability fires on tap
- pass: terd kind 4 can be brought to hand
- pass: terd kind 4 ability fires on tap
- pass: terd kind 5 can be brought to hand
- pass: terd kind 5 ability fires on tap
- pass: reduced motion: it does not snow, the sun glow stays
- pass: reduced motion: the lava falls are drawn but there are no embers
- pass: reduced motion: the game plays the same
- pass: draw calls within budget (320) on level 10
- pass: draw calls within budget (320) on level 28
- pass: draw calls within budget (320) on level 33
- pass: draw calls within budget (320) on level 40
- pass: no console errors

### Stored solutions replayed in the browser

| level | won | stars | score |
|---|---|---|---|
| w1-1 First Flush | yes | 3 | 29659 |
| w1-2 Rinse and Repeat | yes | 3 | 33393 |
| w1-3 Spit Take | yes | 3 | 44151 |
| w1-4 Plunger Party | yes | 3 | 39980 |
| w1-5 Three Storey Throne | yes | 3 | 39745 |
| w1-6 Fountain of Doom | yes | 3 | 38752 |
| w1-7 Rubber Ring Regatta | yes | 3 | 55352 |
| w1-8 Meet Buckethead | yes | 3 | 52120 |
| w1-9 Domino Dump | yes | 3 | 41109 |
| w1-10 Royal Visit | yes | 3 | 46980 |
| w2-1 Thin Ice | yes | 3 | 35634 |
| w2-2 Frozen Thrones | yes | 3 | 40000 |
| w2-3 Bank Shot | yes | 3 | 43325 |
| w2-4 Cable Car | yes | 3 | 47741 |
| w2-5 Cold Storage | yes | 3 | 54609 |
| w2-6 Ski Jump | yes | 3 | 48712 |
| w2-7 Blizzard | yes | 3 | 41744 |
| w2-8 Snowballs | yes | 3 | 37048 |
| w2-9 Down the Drain | yes | 3 | 43976 |
| w2-10 The Ice Palace | yes | 3 | 46876 |
| w3-1 The Big Wheel | yes | 3 | 41682 |
| w3-2 Shooting Gallery | yes | 3 | 45829 |
| w3-3 Boom Boxes | yes | 3 | 51485 |
| w3-4 Last Ride | yes | 3 | 47149 |
| w3-5 Revolving Door | yes | 3 | 49910 |
| w3-6 Duck Pond | yes | 3 | 56039 |
| w3-7 Hall of Mirrors | yes | 3 | 46389 |
| w3-8 Ghost Train | yes | 3 | 46055 |
| w3-9 Plumber's Nightmare | yes | 3 | 55078 |
| w3-10 The Ringmaster | yes | 3 | 45361 |
| w4-1 Drop the Load | yes | 3 | 43518 |
| w4-2 Wrecking Ball | yes | 3 | 40645 |
| w4-3 Geyser Alley | yes | 3 | 46938 |
| w4-4 Chain Gang | yes | 3 | 30075 |
| w4-5 Powder Keg | yes | 3 | 44328 |
| w4-6 Crossfire | yes | 3 | 51784 |
| w4-7 Lava Lift | yes | 3 | 57774 |
| w4-8 Hot Potato | yes | 3 | 36980 |
| w4-9 The Guard Room | yes | 3 | 55603 |
| w4-10 The Toilet King | yes | 3 | 61588 |
| w1-1r First Flush | yes | 3 | 39985 |
| w1-2r Rinse and Repeat | yes | 3 | 44094 |
| w1-3r Spit Take | yes | 3 | 43781 |
| w1-4r Plunger Party | yes | 3 | 38340 |
| w1-5r Three Storey Throne | yes | 3 | 41374 |
| w1-6r Fountain of Doom | yes | 3 | 42469 |
| w1-7r Rubber Ring Regatta | yes | 3 | 42815 |
| w1-8r Meet Buckethead | yes | 3 | 54562 |
| w1-9r Domino Dump | yes | 3 | 45194 |
| w1-10r Royal Visit | yes | 3 | 38812 |
| w2-1r Thin Ice | yes | 3 | 27802 |
| w2-2r Frozen Thrones | yes | 3 | 42207 |
| w2-3r Bank Shot | yes | 3 | 46052 |
| w2-4r Cable Car | yes | 3 | 40584 |
| w2-5r Cold Storage | yes | 3 | 47175 |
| w2-6r Ski Jump | yes | 3 | 45762 |
| w2-7r Blizzard | yes | 3 | 34169 |
| w2-8r Snowballs | yes | 3 | 39698 |
| w2-9r Down the Drain | yes | 3 | 46851 |
| w2-10r The Ice Palace | yes | 3 | 49742 |
| w3-1r The Big Wheel | yes | 3 | 43967 |
| w3-2r Shooting Gallery | yes | 3 | 48379 |
| w3-3r Boom Boxes | yes | 3 | 53700 |
| w3-4r Last Ride | yes | 3 | 49196 |
| w3-5r Revolving Door | yes | 3 | 49343 |
| w3-6r Duck Pond | yes | 3 | 59527 |
| w3-7r Hall of Mirrors | yes | 3 | 56930 |
| w3-8r Ghost Train | yes | 3 | 56049 |
| w3-9r Plumber's Nightmare | yes | 3 | 58119 |
| w3-10r The Ringmaster | yes | 3 | 49573 |
| w4-1r Drop the Load | yes | 3 | 36610 |
| w4-2r Wrecking Ball | yes | 3 | 43058 |
| w4-3r Geyser Alley | yes | 3 | 51594 |
| w4-4r Chain Gang | yes | 3 | 51447 |
| w4-5r Powder Keg | yes | 3 | 56978 |
| w4-6r Crossfire | yes | 3 | 56170 |
| w4-7r Lava Lift | yes | 3 | 59867 |
| w4-8r Hot Potato | yes | 3 | 61022 |
| w4-9r The Guard Room | yes | 3 | 66539 |
| w4-10r The Toilet King | yes | 3 | 72367 |
| w1-1t First Flush | yes | 3 | 30052 |
| w1-2t Rinse and Repeat | yes | 3 | 33362 |
| w1-3t Spit Take | yes | 3 | 54151 |
| w1-4t Plunger Party | yes | 3 | 39980 |
| w1-5t Three Storey Throne | yes | 3 | 38727 |
| w1-6t Fountain of Doom | yes | 3 | 39139 |
| w1-7t Rubber Ring Regatta | yes | 3 | 55311 |
| w1-8t Meet Buckethead | yes | 3 | 51941 |
| w1-9t Domino Dump | yes | 3 | 21959 |
| w1-10t Royal Visit | yes | 3 | 46980 |
| w2-1t Thin Ice | yes | 3 | 35862 |
| w2-2t Frozen Thrones | yes | 3 | 50000 |
| w2-3t Bank Shot | yes | 3 | 53047 |
| w2-4t Cable Car | yes | 3 | 37741 |
| w2-5t Cold Storage | yes | 3 | 51066 |
| w2-6t Ski Jump | yes | 3 | 49014 |
| w2-7t Blizzard | yes | 3 | 40860 |
| w2-8t Snowballs | yes | 3 | 31692 |
| w2-9t Down the Drain | yes | 3 | 43976 |
| w2-10t The Ice Palace | yes | 3 | 56040 |
| w3-1t The Big Wheel | yes | 3 | 41682 |
| w3-2t Shooting Gallery | yes | 3 | 45082 |
| w3-3t Boom Boxes | yes | 3 | 38679 |
| w3-4t Last Ride | yes | 3 | 47149 |
| w3-5t Revolving Door | yes | 3 | 51375 |
| w3-6t Duck Pond | yes | 3 | 55294 |
| w3-7t Hall of Mirrors | yes | 3 | 47118 |
| w3-8t Ghost Train | yes | 3 | 55453 |
| w3-9t Plumber's Nightmare | yes | 3 | 55068 |
| w3-10t The Ringmaster | yes | 3 | 45007 |
| w4-1t Drop the Load | yes | 3 | 37070 |
| w4-2t Wrecking Ball | yes | 3 | 40645 |
| w4-3t Geyser Alley | yes | 3 | 38907 |
| w4-4t Chain Gang | yes | 3 | 39951 |
| w4-5t Powder Keg | yes | 3 | 44328 |
| w4-6t Crossfire | yes | 3 | 55996 |
| w4-7t Lava Lift | yes | 3 | 57184 |
| w4-8t Hot Potato | yes | 3 | 39139 |
| w4-9t The Guard Room | yes | 3 | 58432 |
| w4-10t The Toilet King | yes | 3 | 62111 |

## Other checks

- Bank: 360 generated stages stand still, overlap nowhere and are won by the casual player within the set range
- Load time, emulated, processor 4x slower: 4G first paint 0.3 to 0.5 s, PLAY 3.0 to 3.1 s, 1.5 MB; slow 4G 0.9 s, 7.7 s, 1.2 MB
- The page starts in the artifact viewer from its own files without errors

## Not verified

- Play on a physical phone (touch feel, frame rate, WebGPU on iOS and Android).
- The audio mix by ear (it was checked by offline analysis only).
- Long sessions (memory over many level loads was not profiled).
