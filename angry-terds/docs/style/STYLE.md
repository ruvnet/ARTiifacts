# Style direction v2 (from the user's three reference images, sent mid-build)

References (look at them with the Read tool): `ref-gameplay.png` (lagoon gameplay and HUD), `ref-title.png` (title),
`ref-map.png` (level map), and three more sent later: `ref-snow.png` (snow resort world), `ref-sewer.png` (sewer
carnival world), `ref-volcano.png` (volcano castle world with the Toilet King boss and his health bar). They replace the earlier "backyard" direction and the palette notes in DESIGN.md.

IMPORTANT: `ref-map.png` shows two bird characters riding the slides. They belong to another game (Angry Birds)
and must NOT be drawn, imitated or referenced anywhere. Everything else in the references is fair style guidance.

## The look

Glossy, saturated casual-mobile 3D cartoon. Tropical toilet water park: turquoise sea, rocky islands with lush
grass and palms, giant white toilet water towers with orange tube slides and waterfalls, a smoking volcano on the
horizon, puffy clouds, hibiscus flowers, toilet paper streamers. Warm sunlight, bright rim light, soft shadows.

Palette: sea turquoise #22c7d6 / deep teal #0f8f9a, sky #49d0ee to #b8f1f4, grass #7ed321 / #3f9a1f,
rock #8a7767 / #5b4a40, porcelain #fbf7ef with cool shade #cfd8e3, slide orange #ff8a1f / #e2600e,
wood #c9813a / #8a4f1e, ice-glass #9fe9f7, poop brown #7a4321 / #4a2612, puke lime #a6e22e,
UI purple (outlines and panels) #4a1f4f / #2f1233, UI teal #1fb8a8 / #0e8f8c, UI orange #ff8a1f / #ef5f0c,
cream text #fff3d9, star gold #ffcf33.

## Cast (v2, per the references)

- Animals throw BY HAND. There is no slingshot any more. Each terd type has its thrower:
  0 Poop: Mango the monkey (red terry headband, red-and-white wristbands, big shouting mouth)
  1 Spit: Dolly the llama (teal swim goggles, red scarf with snowflakes)
  2 Runs: Bruno the boar, a warthog (brown, pink snout, small tusks, spiky mane, red bandana). The hippo is gone.
  3 Puke: Rascal the raccoon (grey, black mask, ringed tail, lime green headband and wristbands). The cat is gone.
  4 Dung boulder: Tiny the elephant, 5 Cow pie: Bessie the cow (bonus types for later levels, same glossy style).
- Enemy kind 0 is "Potty": a small scared toilet, collider box 0.80 x 0.90. Soapy is gone.
- Enemy kind 3 is the Toilet King (the boss in ref-volcano.png): gold crown with red gems, red royal cape with
  ermine trim, a plunger scepter, furious shouting face. Collider box 1.30 x 1.50.
- Wood squares read as crates (frame and X brace), glass reads as ice, statics are themed rock ledges.
- The Ferris wheel and the cable car in the references are set pieces we do not simulate: levels stay block towers.

## Worlds (theme ids)

0 "Flush Falls": tropical toilet water park lagoon (ref-gameplay.png, ref-title.png, ref-map.png)
1 "Porcelain Peak": snowy ski resort at pink sunset, pines, chalet, cable cars, frozen lake, ice (ref-snow.png)
2 "Sludge Fair": sewer carnival, purple brick arches, copper pipes, string lights, tents, glowing teal water (ref-sewer.png)
3 "Mount Flushmore": volcano at sunset, lava falls, dark cracked rock, castle walls, banners, braziers (ref-volcano.png)


## Style v3 (current): the paintings themselves, as sprites

Asked for "sprites and exact style", the game now draws with pieces cut from the six paintings above
(`tools/sprites`, ADR-013). What comes from where:

| in the game | cut from |
|---|---|
| monkey, poop in flight, three toilets, crate, plank, post, ice, tray tiles, pause button, gold star, lagoon plate, grass ground, water | ref-gameplay |
| boar, the runs in flight, Toilet King, stone, lava, volcano plate, rock ground, poop icon | ref-volcano |
| raccoon, puke in flight, sewer plate, brick ground, glowing water | ref-sewer |
| llama, spit in flight, snow plate, snow ground, ice | ref-snow |
| title painting, logo, PLAY button, trophy / map / gear buttons, toilet paper roll (Rollo) | ref-title |
| back button, monkey head map marker | ref-map |

Derived from those, never drawn from scratch: Rollo's and the red crate's face (a toilet's face), the red crate
(the painted crate, tinted), Dung and Pie (the painted poop, recoloured), the King's pedestal (a toilet's foot),
blank tray tiles (inpainted), crack overlays and block bevels (code).

Not used: the two riders on the slides of ref-map. They are Angry Birds characters; no pixels from them are in the game.
Not in the levels: the Ferris wheel and the cable car (removed from the plates; the levels use blocks and ledges).

## Motion (v4, ADR-014)

- Throwers: body layer plus throwing-arm layer (`<name>_body`, `<name>_part`, pivot and hand in the manifest).
  Arms wind up underarm, down and back, and scoop forward on release. The llama rears its head and spits.
- Breakage: pieces of the broken sprite itself, the painted dust puff, the painted gold star. Hits leave the
  painted splats as stains (poop is the runs splat tinted brown).
- Backgrounds: streaks on the painted waterfall, slime fall and lava falls; glows on suns, neon, crater, torches;
  two drifting clouds over the lagoon; pollen, snow, spores, embers in front. Rectangles are plate pixels in
  `web/src/render/ambient.js`.
- No new characters or shapes are drawn: every moving piece is cut from the six paintings or is a soft dot.

