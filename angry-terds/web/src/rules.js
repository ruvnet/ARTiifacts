// Small pure rules of the game shell, kept apart from the DOM and the renderer so they can be unit tested.

// Stars shown on the HUD while playing: a progress read-out against the level's [two star, three star] scores.
export function liveStars(score, [two, three]) {
  return score >= three ? 3 : score >= two ? 2 : score >= two * 0.4 ? 1 : 0;
}

// Where PLAY goes: the first unlocked level that has no stars yet, else the last unlocked one.
export function firstUnbeaten(save) {
  const open = Math.min(save.unlocked, save.stars.length);
  for (let i = 0; i < open; i++) if (save.stars[i] === 0) return i;
  return Math.max(0, open - 1);
}

// Where PLAY goes once every original level is beaten: the first Remix without stars, then the first Twist.
export function nextUp(save, count) {
  if (save.stars.slice(0, count).every((s) => s > 0)) for (let mode = 1; mode < 3; mode++) {
    const i = save.more[mode - 1].stars.findIndex((s) => s === 0);
    if (i >= 0) return { index: i, mode };
  }
  return { index: firstUnbeaten(save), mode: 0 };
}

// A Remix or a Twist opens as soon as its original is beaten.
export const isOpen = (save, index, mode) => (mode ? save.stars[index] > 0 : index < save.unlocked);

// Which node the level map opens on: the level you just lost stays selected, otherwise the next one to beat.
// In a Remix or Twist: the next one that is open and has no stars, looking onward from the one just played.
export function mapSelection(from, save, mode = 0) {
  if (mode && from >= 0) {
    const { stars } = save.more[mode - 1], n = stars.length;
    for (let k = 0; k < n; k++) { const i = (from + k) % n; if (!stars[i] && isOpen(save, i, mode)) return i; }
    return from;
  }
  return from >= 0 && from < save.unlocked && save.stars[from] === 0 ? from : firstUnbeaten(save);
}

// Node positions for n levels of one world, in percent of the map box.
// tall: a path winding up from the bottom (phones held upright). wide: a path running left to right.
const ZIG = [28, 52, 72, 46, 66];
const WAVE = [66, 40, 62, 36, 60];
export function mapPath(n) {
  const tall = [], wide = [];
  for (let k = 0; k < n; k++) {
    tall.push([ZIG[k % ZIG.length], n === 1 ? 50 : 84 - (k * 68) / (n - 1)]);
    wide.push([n === 1 ? 50 : 13 + (k * 74) / (n - 1), WAVE[k % WAVE.length]]);
  }
  return { tall, wide };
}

// Title screen layout. The title painting is 1135 x 2043 pixels: the art (logo, cast, water park) fills the top
// 1040 rows, the rest is open water for the buttons. Returns pixel positions for a w x h screen.
//   tall screens: the painting covers the screen, centred; buttons sit on the water below the cast
//   wide screens: the art sits on the left, as tall as the screen wherever that leaves the buttons room beside it;
//                 in a narrower frame (a preview card, a tablet, a small window) the art gives way and shows more water
// The buttons are laid out for a PLAY button at least PLAY_MIN wide, the smallest size all their words fit at. A frame
// too small for that shows the same menu scaled down: the page measures it and fits it to its box (fitScale).
const PAINT_W = 1135, PAINT_H = 2043, ART_H = 1040, LOGO = { x: 232, y: 6, w: 652 };
export const PLAY_MIN = 240;
export const PLAY_ROOMY = 286;  // from this width on, the small print under ENDLESS, DAILY, BUILD and CODE fits its button too
const MENU_ROOM = 300;      // what the buttons take beside the art at their smallest full size
const MENU_SHARE = 0.4;     // and the most of a small frame's width they claim for it
export function titleLayout(w, h) {
  const wide = w / h > 0.9;
  if (!wide) {
    const s = Math.max(w / PAINT_W, h / PAINT_H);
    const artW = PAINT_W * s, artLeft = (w - artW) / 2;
    return {
      wide, artW, artLeft, logo: { left: artLeft + LOGO.x * s, top: LOGO.y * s, width: LOGO.w * s },
      menuTop: Math.min(1066 * s, h * 0.6), menuLeft: 0, menuW: w, ...play(Math.min(729 * s * 1.04, w * 0.84))
    };
  }
  let s = h / ART_H, artW = PAINT_W * s;
  let artLeft = Math.max(0, Math.min(w * 0.33 - artW / 2, w * 0.62 - artW));
  let menuLeft = artLeft + artW * 0.94;
  const room = Math.min(MENU_ROOM, w * MENU_SHARE);
  if (w - menuLeft < room) {            // the buttons would be squeezed: a smaller picture, flush left
    menuLeft = w - room; artW = menuLeft / 0.94; s = artW / PAINT_W; artLeft = 0;
  }
  const menuW = w - menuLeft;
  return {
    wide, artW, artLeft, logo: { left: artLeft + LOGO.x * s, top: LOGO.y * s, width: LOGO.w * s },
    menuTop: 0, menuLeft, menuW, ...play(Math.min(menuW * 0.8, 320))
  };
}
// PLAY's width, never under the smallest the words fit at, and whether the buttons go without their small print.
const play = (wish) => { const playW = Math.max(PLAY_MIN, wish); return { playW, tight: playW < PLAY_ROOMY }; };

// How much of its own size a w x h block is shown at to fit a boxW x boxH box: full size at most, never larger.
export function fitScale(boxW, boxH, w, h) {
  return w > 0 && h > 0 && boxW > 0 && boxH > 0 ? Math.min(1, boxW / w, boxH / h) : 1;
}
