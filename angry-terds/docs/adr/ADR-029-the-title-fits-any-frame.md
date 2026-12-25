# ADR-029: The title fits any frame

## Status
Accepted. Relates to ADR-011 and ADR-013.

## Date
2026-12-25

## Context
The profile card on claude.ai shows the live page in a frame of about 367 x 245. The title gave its buttons what was
left beside the painting, 116 px there, and laid them out with minimum sizes meant for a phone: they ran into each
other and PLAY left the top of the frame. The same happened, less visibly, on a tablet held sideways (236 px for the
buttons) and on a small phone held sideways.

## Decision
- **The buttons get room first** (`rules.titleLayout`): beside the art they keep 300 px, or 40% of a frame too small
  for that, and the art gives way: it is drawn smaller, flush left, with the painting's own water under it.
- **One size the words fit at.** The menu is laid out for a PLAY button at least 240 px wide (`PLAY_MIN`), the smallest
  at which every label fits its button, with or without DECREE. Below 286 px (`PLAY_ROOMY`) the four modes go without
  their small print.
- **Smaller frames show the same menu scaled down** (`ui.fitMenu`, `rules.fitScale`): the menu is measured and fitted to
  its box with one transform, up to full size and never larger. It is fitted again whenever its own size or its box
  changes (DECREE appears, a note is shown, pictures arrive), through a ResizeObserver.
- `tests/visual/frames.mjs` opens the title at 20 frame sizes, from a 240 x 160 thumbnail to a desktop, with and
  without DECREE: every button inside the frame, none overlapping, every word inside its button, the menu as large as
  its box allows, and nothing scaled on a phone.

## Alternatives considered
- A separate "poster" for tiny frames (art, logo, PLAY only): looks good, but hides the modes from anyone who really
  has a small window, and is a second layout to keep right.
- Working the scale out from constants instead of measuring: the menu's size depends on fonts, pictures and which
  buttons are shown; a table of numbers would drift from the styles.
- Scaling the whole interface in small frames: every position set from script (the pull ring, popups, the Workshop)
  would have to be divided by the same factor. Too wide a change for what the card needs.

## Consequences
Good: the card, tablets and small sideways phones show a tidy title; phones at their usual sizes are unchanged.
Bad: in a frame as small as the card the labels are tiny, and the map and the stage are still cramped there: the card
is for looking, Open is for playing.
