# ADR-033: The page fills an iPhone's screen itself when iOS lays it out short; a star is a plain picture

## Status
Accepted, and not yet confirmed on a device. Relates to ADR-029 (the title in any frame), ADR-030 and ADR-031 (the
site).

## Date
2026-12-26

## Context
The owner's report, from the Home Screen app on an iPhone (402 x 874 points): "space along the bottom", with a
screenshot. It shows two faults.

**A flat band, 62 points tall, at the bottom of the screen.** What the screenshot and the open bug reports say:

- The band is exactly as tall as the status bar's inset, and the page starts at the very top, under the status bar.
- Its colour is the page's own background (`--sky`), not either colour of the manifest. So the view that draws the
  page covers the band; the page is just not laid out there.
- WebKit bug 313800 (open since iOS 26.3.1, no reply from an engineer): a Home Screen app with `viewport-fit=cover`
  and `black-translucent` gets `screen.height` 874, a page 812 tall, top inset 62, bottom inset 34. iOS sizes the
  page as if the status bar took room, then draws it under the status bar anyway. Bug 336512 is the same thing after
  a sideways launch (59 of 430 points).
- What others tried without effect: `100vh`, `100dvh`, `-webkit-fill-available`, other status bar styles. One report
  says a frame sized `100lvh` is laid out to the full height and drawn only to the page's.
- Not known: whether iOS draws a taller document in the band. There is no iPhone to try it on here, and no browser
  in the test environment reproduces the fault.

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
2. **Controls keep out of the added part.** In `html.fill` the bottom inset the layout uses (`--safe-b`) is the
   larger of the system's and the gap. If iOS will not draw there after all, what shows is what showed before, and
   nothing that can be pressed is hidden.
3. **A check by scrolling.** A page that fills its view cannot be scrolled. A moment after the page was made taller
   it is asked to scroll by the height of the added part. If it moves, the view is not as tall as the screen: the
   page is put back, takes its own height again, and those sizes are not tried again in that visit. The question
   is asked once more after the page has been shown, because a view that has shown nothing yet has nothing to
   scroll. A page that did not move is never moved: where it rests is measured, not assumed to be called 0.
4. **Where nothing is drawn, the colour fits.** The page's background in `html.fill` is the colour at the foot of
   what is on screen (title, map, each world, the Workshop, dimmed behind a sheet), not the sky.
5. **A star is a plain picture**: `<img class="star">`, lit with `.on`. The `<symbol>` is gone.
6. **Settings says what was measured**, on the site only: screen, page, insets, what was done or why not, where
   the page rests if that is not 0, and the build's name. One screenshot of it answers what could not be tested here.

## Consequences
- If iOS draws the added part: the picture covers the screen, and the controls sit 28 points higher than they could
  (62 instead of 34 above the bottom edge). When a device confirms it, the reserve can go.
- If it does not: the band is still there, in the colour of the water or the lava above it, and the controls move
  down 34 points to the edge of what shows.
- The camera needs no change: the ground line is a share of the height, and the tray keeps its distance to it.
- Every other page is untouched: a browser tab, the game inside Claude, Android, an iPad window beside another app.
- Tested with a page that is told an iPhone's numbers (`tests/visual/fill.mjs`, in Chrome and, where installed, in
  WebKit) and in a stand-in page (`tests/unit/fill.test.mjs`). Neither shows what iOS does with the added part.

## Alternatives considered
- **Dropping `black-translucent`.** The page would start below the status bar and end at the bottom. iOS reads the
  setting when the icon is added, so every player would have to remove the icon and add it again, which deletes the
  progress saved in the app. Launched sideways, that kind of install has its band at the top.
- **Laying the controls out over the added part at once.** If iOS does not draw there, the tray is cut in half.
- **Only painting the band.** It is what the reports call cosmetic; it is kept as the fallback (point 4), not as the
  fix.
- **Waiting for a proof before filling** (a touch that begins in the band). It would need the player to touch a band
  that shows nothing. The scroll check asks the view the same question with no one's help.
