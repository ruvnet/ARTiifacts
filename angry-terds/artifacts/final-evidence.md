# Final evidence

Written by tools/evidence.mjs. Build: dist/, page 207 KB plus its files.

## Unit and core tests

- cargo test --release: not rerun in this pass: the core is unchanged since update 1 (core.wasm sha256 514cfffe, VERSION 4)
- node --test tests/unit/*.test.mjs: 250/250 (23 for the Daily board's server and 14 for its page side, against a real SQLite database and the real physics)
- node tools/solve.mjs: 150/150 stages pass

## Visual validation of gameplay (headless Chrome, stepped clock, real pointer input)

| run | viewport | backend | checks | captures | draw calls | console errors |
|---|---|---|---|---|---|---|
| v12 | 390 x 780 | webgl | 243/243 | 102 | 45 / 51 / 72 / 52 | 0 |
| v12-land | 844 x 390 | webgl | 241/241 | 102 | 46 / 53 / 76 / 56 | 0 |
| v12-gpu | 390 x 780 | webgpu | 243/243 | 102 | 45 / 51 / 72 / 52 | 0 |
| v5-loading | 390 x 780 | webgl | 28/28 | 9 |  | 0 |

### Checks of v12

- pass: boot
- pass: backend
- pass: 50 levels
- pass: five worlds
- pass: title is not flat
- pass: title painting is up
- pass: play enabled
- pass: all buttons of the title are on screen
- pass: trophies sheet: a row per world, Endless and the daily streak
- pass: inside Claude there is no Daily board and no way to one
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
- pass: a ring a fifth of the range wide marks where the touch began
- pass: pulled out of the ring, the arc is there and nothing offers to cancel
- pass: back inside it, the ring turns red and says so, and the arc is gone
- pass: the words are on the screen, beside the ring
- pass: letting go there throws nothing, and says so
- pass: a plain tap is not announced as a cancelled throw
- pass: the next pull throws as usual
- pass: the right mouse button calls the throw off
- pass: and letting go of the left one afterwards throws nothing
- pass: a second finger calls the throw off
- pass: and nothing is thrown when the first finger lifts
- pass: Esc calls an aim off and does not pause
- pass: it calls a keyboard aim off too
- pass: with nothing to call off, Esc pauses
- pass: a toilet bursts into pieces of its own painting
- pass: the pieces are gone again once things settle
- pass: lagoon: the waterfall falls, clouds drift, pollen floats
- pass: snow world: it snows
- pass: sewer: slime pours, neon flickers, spores rise
- pass: volcano: five lava falls, embers, fire glow
- pass: storm: the falls run full, dark clouds drive over, it rains
- pass: the storm flashes and thunders
- pass: a gust comes and goes, and is heard when it comes
- pass: every set is on screen whole while the player decides
- pass: the sets are drawn large
- pass: long-range stages are drawn smaller, and still large enough to read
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
- pass: level solutions: 50 of 50 win in the browser with two stars or more
- pass: Remix solutions: 50 of 50 win in the browser with two stars or more
- pass: Twist solutions: 50 of 50 win in the browser with two stars or more
- pass: boss bar shows on the last level
- pass: a long-range stage shows thrower and far island together
- pass: and is drawn smaller than a compact one, by no more than its width asks for
- pass: upright, the view closes in on the terd as it flies out
- pass: the first long-range stage of a visit says that sideways shows it larger, later ones do not
- pass: a plunger throws a terd back up
- pass: the fountain lifts a terd
- pass: a steady fountain is always up
- pass: a pulsing fountain comes and goes
- pass: a terd goes down one drain and comes out of the other
- pass: a terd in a bubble is one more throw
- pass: in the dark the light sweeps the set
- pass: and follows a terd in flight
- pass: the badge names the Twist
- pass: the first King swats a lobbed terd back
- pass: his swat and his laugh are heard
- pass: the second King is not blowing at first
- pass: then he blows
- pass: and a terd thrown into his breath comes back
- pass: his breath is heard
- pass: the third King bats a terd away with a plunger
- pass: a boosted terd breaks his plunger and goes on
- pass: the fourth King calls a guard when he is hurt
- pass: a plunger pad goes sproing
- pass: a fountain is heard when it comes on
- pass: and when it lifts a terd
- pass: a drain gulps and spits
- pass: a bucket goes bonk
- pass: wind is heard in gusts
- pass: BUILD and CODE are on the title, inside the screen
- pass: the Workshop opens on an empty bench and says what is missing
- pass: where there is no room nothing is put down, and it says so
- pass: tapped pieces land on what is under the finger
- pass: a tap on a piece picks it instead of putting another one inside it
- pass: a dragged piece shows where it would land
- pass: and lands there
- pass: Undo puts it back
- pass: another ground plan lets everything down again, and what has nothing under it goes
- pass: a build that falls down by itself is not played
- pass: TEST plays the build
- pass: a reload during a test would come back to the Workshop
- pass: beating it gives it a proof
- pass: and a code to pass on
- pass: a pasted level code is proved by the physics and played
- pass: a reload during a stranger's level would come back to the title
- pass: a damaged code is refused in words
- pass: so is anything else
- pass: the game that was played has a replay code
- pass: a pasted replay code is watched, not played
- pass: there is no Coach to whistle for during a replay
- pass: a tap during a replay throws nothing
- pass: the replay ends as the game did, to the point
- pass: and its sheet says so
- pass: and nothing of it is saved
- pass: BACK leaves the replay
- pass: the result sheet gives that game as a replay code
- pass: COPY answers, whether or not the browser lets the page write to the clipboard
- pass: and closing it brings the result sheet back
- pass: the eye on the result sheet shows that game again
- pass: with the same score
- pass: a replay whose game was never finished is given up and says so
- pass: and nobody can throw on its stage
- pass: Ask Claude sends the rules and the wish, with nothing in the wish that could end it early
- pass: the answer is repaired and stands: unknown pieces, clashes and floaters are gone
- pass: its name and hint are shown as plain text
- pass: the game has beaten it itself before the player sees it, so it has a code at once
- pass: and that code holds up like any other
- pass: a level of Claude's is played from its code like one built by hand
- pass: Undo brings the old build back
- pass: STOP during the check leaves the bench alone and says nothing
- pass: a level the game cannot beat itself is put on the bench with a warning, and has no code
- pass: a busy Claude is said in words, and the bench is left alone
- pass: a player who says no does not see the button again
- pass: the page says it is in the Workshop when it is about to be reloaded
- pass: after the reload the Workshop is open again with the bench as it was
- pass: where Claude is, the title has DECREE, and three buttons still fit in the row
- pass: the sheet says whose account it uses before anything is asked
- pass: Claude is told the record in numbers and given lists to choose from
- pass: the decree is shown in plain text, with what it means in the game's terms
- pass: the court has tried it: the stage is as decreed and the rule is one that can be kept
- pass: OBEY plays it
- pass: the verdict follows the rule: kept, won another way, or lost
- pass: a decree can be watched again but has no code
- pass: DONE goes back to the title, and nothing of it is in the save
- pass: a decree that cannot be kept is softened, and the sheet says how
- pass: an answer that is no decree is said so
- pass: a busy Claude is said in words
- pass: while the King thinks the button says STOP
- pass: STOP ends the question and no decree arrives later
- pass: a player who says no does not see DECREE again
- pass: the whistle is on the stage, under the score, clear of everything else up there
- pass: the Coach thinks and leaves the game exactly as it was
- pass: he shows a throw as a gold arc and says what it does
- pass: with Claude there, a second opinion is on offer
- pass: his words say what the gold dots are and how to be rid of them
- pass: a drag that starts on the Coach's words still aims
- pass: a second whistle puts the gold arc and his words away
- pass: and a third brings the same advice back
- pass: his arc starts at the sling and rises or falls as the throw does
- pass: while Claude is asked the stage stands still and a Stop is offered
- pass: Claude got the stage in words and the throws the physics had judged
- pass: its pick is shown as plain text, with what the physics says of it
- pass: and the gold arc is now that throw
- pass: Stop ends the question and brings the Coach's own advice back
- pass: a busy Claude is said in words and the Coach's advice stands
- pass: with the tool, Claude's tries run on the page's physics and come back as plain facts
- pass: a throw of Claude's that does nothing loses to what the physics already knew
- pass: after all that asking, nothing in the game has moved
- pass: the advised throw does what the Coach said it would
- pass: a player who does what the Coach says wins the first stage
- pass: and once it is over the Coach is quiet
- pass: a whistle in mid-flight gets a word, not a think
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
- pass: ten pages, the last two the storm world's, under its own painting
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
| w1-10 Royal Visit | yes | 3 | 76068 |
| w2-1 Thin Ice | yes | 3 | 35634 |
| w2-2 Frozen Thrones | yes | 3 | 40000 |
| w2-3 Bank Shot | yes | 3 | 43325 |
| w2-4 Cable Car | yes | 3 | 47741 |
| w2-5 Cold Storage | yes | 3 | 54609 |
| w2-6 Ski Jump | yes | 3 | 48712 |
| w2-7 Blizzard | yes | 3 | 41744 |
| w2-8 Snowballs | yes | 3 | 37048 |
| w2-9 Down the Drain | yes | 3 | 43976 |
| w2-10 The Ice Palace | yes | 3 | 68010 |
| w3-1 The Big Wheel | yes | 3 | 41682 |
| w3-2 Shooting Gallery | yes | 3 | 45829 |
| w3-3 Boom Boxes | yes | 3 | 51485 |
| w3-4 Last Ride | yes | 3 | 47149 |
| w3-5 Revolving Door | yes | 3 | 49910 |
| w3-6 Duck Pond | yes | 3 | 56039 |
| w3-7 Hall of Mirrors | yes | 3 | 46389 |
| w3-8 Ghost Train | yes | 3 | 46055 |
| w3-9 Plumber's Nightmare | yes | 3 | 55078 |
| w3-10 The Ringmaster | yes | 3 | 39212 |
| w4-1 Drop the Load | yes | 3 | 43518 |
| w4-2 Wrecking Ball | yes | 3 | 40645 |
| w4-3 Geyser Alley | yes | 3 | 46938 |
| w4-4 Chain Gang | yes | 3 | 30075 |
| w4-5 Powder Keg | yes | 3 | 44328 |
| w4-6 Crossfire | yes | 3 | 51784 |
| w4-7 Lava Lift | yes | 3 | 57774 |
| w4-8 Hot Potato | yes | 3 | 36980 |
| w4-9 The Guard Room | yes | 3 | 55603 |
| w4-10 The Toilet King | yes | 3 | 72134 |
| w5-1 Batten Down | yes | 3 | 32495 |
| w5-2 Crosswind | yes | 3 | 30871 |
| w5-3 Lightning Rod | yes | 3 | 24806 |
| w5-4 Flood Warning | yes | 3 | 60823 |
| w5-5 Storm Drain | yes | 3 | 44206 |
| w5-6 Weather Vane | yes | 3 | 56100 |
| w5-7 Life Rings | yes | 3 | 48910 |
| w5-8 Eye of the Storm | yes | 3 | 62709 |
| w5-9 High Tide | yes | 3 | 52343 |
| w5-10 The Storm King | yes | 3 | 77564 |
| w1-1r First Flush | yes | 3 | 39985 |
| w1-2r Rinse and Repeat | yes | 3 | 44094 |
| w1-3r Spit Take | yes | 3 | 43781 |
| w1-4r Plunger Party | yes | 3 | 38340 |
| w1-5r Three Storey Throne | yes | 3 | 41374 |
| w1-6r Fountain of Doom | yes | 3 | 42469 |
| w1-7r Rubber Ring Regatta | yes | 3 | 42815 |
| w1-8r Meet Buckethead | yes | 3 | 54562 |
| w1-9r Domino Dump | yes | 3 | 45194 |
| w1-10r Royal Visit | yes | 3 | 59342 |
| w2-1r Thin Ice | yes | 3 | 27802 |
| w2-2r Frozen Thrones | yes | 3 | 42207 |
| w2-3r Bank Shot | yes | 3 | 46052 |
| w2-4r Cable Car | yes | 3 | 40584 |
| w2-5r Cold Storage | yes | 3 | 47175 |
| w2-6r Ski Jump | yes | 3 | 45762 |
| w2-7r Blizzard | yes | 3 | 34169 |
| w2-8r Snowballs | yes | 3 | 39698 |
| w2-9r Down the Drain | yes | 3 | 46851 |
| w2-10r The Ice Palace | yes | 3 | 90137 |
| w3-1r The Big Wheel | yes | 3 | 43967 |
| w3-2r Shooting Gallery | yes | 3 | 48379 |
| w3-3r Boom Boxes | yes | 3 | 53700 |
| w3-4r Last Ride | yes | 3 | 49196 |
| w3-5r Revolving Door | yes | 3 | 49343 |
| w3-6r Duck Pond | yes | 3 | 59527 |
| w3-7r Hall of Mirrors | yes | 3 | 56930 |
| w3-8r Ghost Train | yes | 3 | 56049 |
| w3-9r Plumber's Nightmare | yes | 3 | 58119 |
| w3-10r The Ringmaster | yes | 3 | 71733 |
| w4-1r Drop the Load | yes | 3 | 36610 |
| w4-2r Wrecking Ball | yes | 3 | 43058 |
| w4-3r Geyser Alley | yes | 3 | 51594 |
| w4-4r Chain Gang | yes | 3 | 51447 |
| w4-5r Powder Keg | yes | 3 | 56978 |
| w4-6r Crossfire | yes | 3 | 56170 |
| w4-7r Lava Lift | yes | 3 | 59867 |
| w4-8r Hot Potato | yes | 3 | 61022 |
| w4-9r The Guard Room | yes | 3 | 66539 |
| w4-10r The Toilet King | yes | 3 | 72100 |
| w5-1r Batten Down | yes | 3 | 45459 |
| w5-2r Crosswind | yes | 3 | 50454 |
| w5-3r Lightning Rod | yes | 3 | 35407 |
| w5-4r Flood Warning | yes | 3 | 53606 |
| w5-5r Storm Drain | yes | 3 | 47457 |
| w5-6r Weather Vane | yes | 3 | 49648 |
| w5-7r Life Rings | yes | 3 | 54063 |
| w5-8r Eye of the Storm | yes | 3 | 67237 |
| w5-9r High Tide | yes | 3 | 42850 |
| w5-10r The Storm King | yes | 3 | 91630 |
| w1-1t First Flush | yes | 3 | 30052 |
| w1-2t Rinse and Repeat | yes | 3 | 33362 |
| w1-3t Spit Take | yes | 3 | 54151 |
| w1-4t Plunger Party | yes | 3 | 39980 |
| w1-5t Three Storey Throne | yes | 3 | 38727 |
| w1-6t Fountain of Doom | yes | 3 | 39139 |
| w1-7t Rubber Ring Regatta | yes | 3 | 55311 |
| w1-8t Meet Buckethead | yes | 3 | 51941 |
| w1-9t Domino Dump | yes | 3 | 21959 |
| w1-10t Royal Visit | yes | 3 | 56857 |
| w2-1t Thin Ice | yes | 3 | 35862 |
| w2-2t Frozen Thrones | yes | 3 | 50000 |
| w2-3t Bank Shot | yes | 3 | 53047 |
| w2-4t Cable Car | yes | 3 | 37741 |
| w2-5t Cold Storage | yes | 3 | 51066 |
| w2-6t Ski Jump | yes | 3 | 49014 |
| w2-7t Blizzard | yes | 3 | 40860 |
| w2-8t Snowballs | yes | 3 | 31692 |
| w2-9t Down the Drain | yes | 3 | 43976 |
| w2-10t The Ice Palace | yes | 3 | 67834 |
| w3-1t The Big Wheel | yes | 3 | 41682 |
| w3-2t Shooting Gallery | yes | 3 | 45082 |
| w3-3t Boom Boxes | yes | 3 | 38679 |
| w3-4t Last Ride | yes | 3 | 47149 |
| w3-5t Revolving Door | yes | 3 | 51375 |
| w3-6t Duck Pond | yes | 3 | 55294 |
| w3-7t Hall of Mirrors | yes | 3 | 47118 |
| w3-8t Ghost Train | yes | 3 | 55453 |
| w3-9t Plumber's Nightmare | yes | 3 | 55068 |
| w3-10t The Ringmaster | yes | 3 | 67581 |
| w4-1t Drop the Load | yes | 3 | 37070 |
| w4-2t Wrecking Ball | yes | 3 | 40645 |
| w4-3t Geyser Alley | yes | 3 | 38907 |
| w4-4t Chain Gang | yes | 3 | 39951 |
| w4-5t Powder Keg | yes | 3 | 44328 |
| w4-6t Crossfire | yes | 3 | 55996 |
| w4-7t Lava Lift | yes | 3 | 57184 |
| w4-8t Hot Potato | yes | 3 | 39139 |
| w4-9t The Guard Room | yes | 3 | 58432 |
| w4-10t The Toilet King | yes | 3 | 78212 |
| w5-1t Batten Down | yes | 3 | 32167 |
| w5-2t Crosswind | yes | 3 | 31755 |
| w5-3t Lightning Rod | yes | 3 | 34879 |
| w5-4t Flood Warning | yes | 3 | 51740 |
| w5-5t Storm Drain | yes | 3 | 40080 |
| w5-6t Weather Vane | yes | 3 | 56943 |
| w5-7t Life Rings | yes | 3 | 39775 |
| w5-8t Eye of the Storm | yes | 3 | 64174 |
| w5-9t High Tide | yes | 3 | 52343 |
| w5-10t The Storm King | yes | 3 | 77377 |

## Other checks

- Title at 20 frame sizes, with and without DECREE (tests/visual/frames.mjs): 325/325
- The Daily board from end to end (tests/visual/board.mjs): 46/46. The real Worker with a real SQLite database behind a real browser: reached from Trophies and from the Daily's result sheet; another player's true game is shown with a tick only after its throws were played back; five kinds of made-up row are dropped and counted (a made-up score, one weak throw claiming 999,999, a real game with a throw added after the win, a real game claiming other stars, a real game listing a tap that never did anything), another day's game and a row that is no code are no rows at all; a row is watched and the board comes back; one tap posts, the row is marked You and its place counted among confirmed rows; a better game betters the row, a worse one leaves nothing to post; after a reload the device knows its row; sideways ten rows stand in two columns; on short screens the list scrolls and the sheet stays inside the frame; a board that is down or out of reach says so and the game plays on
- The site behind its Worker in a real browser (tests/visual/offline.mjs): 40/40, with the Worker's own two modules in the release and outside what a device stores
- The live site https://terds.ruv.io: 138/138 files match site/ byte for byte (tools/site-check.mjs), release c6eb359e9a8d, build c600acafb437, rules 51145932
- The live board from a clean browser through the network (tools/live-board.mjs): 11/11. The server took a well-formed row with a made-up score, the live page did not show it and said one did not hold up; today's stage was won with the solver's throws and posted with the button; the row came back confirmed as You; a copy of that game under another key with other stars claimed was refused (409 taken). The rows were then deleted: the board starts empty
- The live API by hand: an empty day, unknown rules (400 rules), bad form (400), text/plain (415), another origin (403), PUT (405), another path (404), answers are JSON with no-store and nosniff
- The deployed Worker is the committed pair of modules: read from KV under the hashes the pinned release lists, checked, uploaded, and found again in what Cloudflare holds. Bindings: DB, SIMS, RATE, READS
- Independent review of the Daily board (docs/REVIEW-2026-12-26.md): no critical finding, one high, two medium, two low; all five acted on in release 4, each with a test
- Independent review of release 2 (docs/REVIEW-2026-12-25.md): no critical or high findings; eight of nine fixed
- Bank: 360 generated stages stand still, overlap nowhere and are won by the casual player within the set range

## Not verified

- Play on a physical phone (touch feel, frame rate, WebGPU on iOS and Android).
- The audio mix by ear (it was checked by offline analysis only).
- Long sessions (memory over many level loads was not profiled).
- The Daily board on a phone, and with real players: every check of it ran in headless Chrome.
- The two rate limits (20 posts and 120 database reads a minute from one address): the bindings are deployed, the limits were not driven to their edge on the live site.
- A second review of the fixes made after the board's independent review: the reviewer saw the first version.
- Offline play and Add to Home Screen on a phone (checked in headless and desktop Chrome only).
- A real answer from Claude in the published page (the Ask Claude paths were tested against a stand-in).
- That the second line the owner saw while aiming on an iPhone was the Coach's gold arc: it is the only line added since the version that worked better, but no capture from the phone was seen.
- Why claude.ai showed its own notice (This browser isn't supported) on the owner's phone two minutes after a publish: whether a version still in review is refused to that browser was not proven.
- Not built: a referee on the server (the simulation inside the Worker), which is what would keep made-up scores and near copies out of the database altogether.
- Not built: a RuVector memory for the Coach.
- The Claude artifact was not updated with these two releases: nothing in them changes the game inside Claude, where there is no board.
