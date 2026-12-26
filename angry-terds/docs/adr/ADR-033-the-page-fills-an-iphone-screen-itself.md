# ADR-033: The page fills an iPhone's screen itself when iOS lays it out short; a star is a plain picture

## Status
Accepted, in its second form. The first form shipped as release 5 and was withdrawn nine minutes later: it made the
owner's iPhone flicker (docs/INCIDENT-2026-12-26.md). What is still not confirmed on a device: that iOS draws the
part of the page that is added. Relates to ADR-029 (the title in any frame), ADR-030 and ADR-031 (the site), ADR-034.

## Date
2026-12-26

## Context
The owner's report, from the Home Screen app on an iPhone (402 x 874 points): "space along the bottom", with a
screenshot. It shows two faults.

**A flat band, 62 points tall, at the bottom of the screen.** What the screenshots and the open bug reports say:

- The band is exactly as tall as the status bar's inset, and the page starts at the very top, under the status bar.
- Its colour is the page's own background (`--sky`), not either colour of the manifest. So the view that draws the
  page covers the band; the page is just not laid out there.
- WebKit bug 313800 (open since iOS 26.3.1, no reply from an engineer): a Home Screen app with `viewport-fit=cover`
  and `black-translucent` gets `screen.height` 874, a page 812 tall, top inset 62, bottom inset 34. iOS sizes the
  page as if the status bar took room, then draws it under the status bar anyway. Bug 336512 is the same thing after
  a sideways launch (59 of 430 points).
- What others tried without effect: `100vh`, `100dvh`, `-webkit-fill-available`, other status bar styles. One report
  says a frame sized `100lvh` is laid out to the full height and drawn only to the page's.

**What the owner's phone showed when release 5 made the document taller** (a second screenshot, taken while the
screen flickered):

- A taller document is answered with a taller page: `innerHeight` goes from 812 to the full 874. Release 5 read that
  as "the page fits" and took the fill away; the height fell back, it filled again, and so on, about 25 times a
  second in a model of the device and 32 times a second in a browser set up to answer the same way.
- In the moments without the fill, boxes placed with `position: fixed` were still laid out 874 tall and with the
  ordinary bottom inset, and were drawn only down to 812, where the document ended. So what iOS draws follows the
  height of the document, not of the boxes: the reason the fix is to make the document tall.
- Not seen: a still picture of the filled state. The flicker made that impossible.

**No stars anywhere** (under the score, on the result sheet). Every star was `<svg><use href="#i-star">`, pointing at
one `<symbol>` holding one `<image>` whose address is a blob. Chrome draws that, and so does WebKit's Linux build.
The iPhone drew nothing. Every other sprite is an `<img>` or a background, and those show.

## Decision
1. **The page makes itself as tall as the screen** (`web/fill.js`, the first script of the page, so that nothing is
   laid out at the short height first). It does so only when all of this holds:
   - the page runs as a Home Screen app (`navigator.standalone`), and is as wide as the screen;
   - it is short by 12 to 140 points, and its bottom inset is above zero, which says the view reaches the bottom
     edge of the screen;
   - upright: it is short by the top inset, to within 2 points: it lies under the status bar it was sized for;
   - sideways, where there is no status bar to go by: the app was seen upright in that state before (kept on the
     device), because the other kind of install puts the band at the top, where nothing can be added.
   Then `html.fill` is set with `--fill-h` and `--fill-gap`: the document, the game and the loading screen become
   `--fill-h` tall.
2. **The decision is made once, from what the page measures before it is filled, and it stands until the phone is
   turned or the window changes.** A filled page is never judged by what it measures while filled: those numbers
   are the device's answer to the fill, not a fact about the device. After a turn the fill is given up, and the page
   is measured again once two looks agree.
3. **A counter stands behind that rule.** A frame that is filled a third time within four seconds, or seven fills
   within a minute, turn the script off until the page is loaded again. Nothing in the script does that; the
   counter is for what nobody thought of. A frame is named by the kind of page and its width, not its height, so a
   frame that was refused or is being counted stays the same frame however its height reads from look to look.
4. **Controls keep out of the added part.** In `html.fill` the bottom inset the layout uses (`--safe-b`) is the
   larger of the system's and the gap. If iOS will not draw there after all, what shows is what showed before, and
   nothing that can be pressed is hidden.
5. **One of two answers is looked for after filling.** If the page then reads as tall as the screen, that is taken
   as the view having taken the taller document (`html.shown`), and nothing more is asked. If it still reads short,
   the page is asked to scroll by the added height: a page that fills its view cannot be scrolled. If it moves, the
   view is not as tall as the screen, and the fill is taken away for the rest of the visit. A page that did not
   move is never moved; where it rests is measured, not assumed to be called 0. Nothing listens for scrolling.
6. **Where nothing is drawn, the colour fits.** The page's background in `html.fill` is the colour at the foot of
   what is on screen (title, map, each world, the Workshop, dimmed behind a sheet), not the sky.
7. **A star is a plain picture**: `<img class="star">`, lit with `.on`. The `<symbol>` is gone.
8. **Settings says what was measured**, on the site only: screen, the page before and after, insets, what was done
   or why not, and the build's name. One screenshot of it answers what cannot be tested here.

## Consequences
- If iOS draws the added part, as the second screenshot suggests it will: the picture covers the screen, and the
  controls sit 28 points higher than they could (62 instead of 34 above the bottom edge). `html.shown` is already
  set in that case and styles nothing yet: once a phone has confirmed the picture, it is the switch that lets the
  controls down.
- If it does not: the band is still there, in the colour of the water or the lava above it, and the controls move
  down 34 points to the edge of what shows.
- The camera needs no change: the ground line is a share of the height, and the tray keeps its distance to it.
- Every other page is untouched: a browser tab, the game inside Claude, Android, an iPad window beside another app.
- Tests: the stand-in page and the browser page now ANSWER what is done to them, the way the phone did, and twelve
  kinds of device (the phone's, and made-up worse ones) must each end with a page that holds still
  (`tests/unit/fill.test.mjs`, `tests/visual/fill.mjs`). Both suites fail on release 5's script. Neither shows what
  iOS does with the added part.

## Alternatives considered
- **Dropping `black-translucent`.** The page would start below the status bar and end at the bottom. iOS reads the
  setting when the icon is added, so every player would have to remove the icon and add it again, which deletes the
  progress saved in the app. Launched sideways, that kind of install has its band at the top.
- **Letting the controls use the added part as soon as the page reads full.** Likely right, by the second
  screenshot. Held back for one release: the only evidence is a picture of the state between two fills.
- **Reading the layout height instead of the page height** (`documentElement.clientHeight`), in the hope that it
  does not answer. It may not. A rule that does not depend on which number answers is safer than a better number.
- **Only painting the band.** It is what the reports call cosmetic; it is kept as the fallback (point 6), not as the
  fix.
- **Waiting for a proof before filling** (a touch that begins in the band). It would need the player to touch a band
  that shows nothing.
