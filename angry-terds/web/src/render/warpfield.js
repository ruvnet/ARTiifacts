// Which parts of each background painting move, and how. Plain maths, no renderer, so it can be tested.
// rect: painting pixels; edge: how many pixels it takes to fade in. amp in pixels, rate in radians per second.
//   sway: leans from side to side, more with distance from `pivot`; flutter: a wave running along x away from the pole;
//   hang: a banner, still at the top and loose at the bottom; billow: rolling smoke; flicker: flames;
//   ripple: moving water; haze: hot or misty air; swing: strings of lights lifting and falling.
export const WARPS = [
  [
    { type: 'sway', rect: [-60, -40, 305, 215], pivot: [40, 60], amp: 9, rate: 1.1, edge: 34 },
    { type: 'sway', rect: [-40, 265, 82, 372], pivot: [20, 372], amp: 6, rate: 1.4, edge: 18 },
    { type: 'sway', rect: [-40, 560, 96, 690], pivot: [20, 690], amp: 6, rate: 1.25, edge: 20 },
    { type: 'sway', rect: [350, 520, 462, 610], pivot: [410, 610], amp: 5, rate: 1.5, edge: 14 },
    { type: 'sway', rect: [555, 668, 668, 742], pivot: [610, 742], amp: 4, rate: 1.7, edge: 12 },
    { type: 'flutter', rect: [180, 122, 246, 172], amp: 6, rate: 7, edge: 8 },
    { type: 'flutter', rect: [470, 494, 516, 532], amp: 4.5, rate: 8, edge: 7 },
    { type: 'billow', rect: [604, 538, 724, 632], amp: 6, rate: 0.9, edge: 18 },
    { type: 'ripple', rect: [-80, 770, 1280, 1080], amp: 5, rate: 1.7, edge: 40 },
  ],
  [
    { type: 'sway', rect: [-60, -40, 286, 224], pivot: [40, 70], amp: 6, rate: 0.9, edge: 34 },
    { type: 'sway', rect: [-40, 390, 140, 700], pivot: [50, 700], amp: 5, rate: 0.8, edge: 30 },
    { type: 'sway', rect: [268, 715, 690, 858], pivot: [480, 858], amp: 3, rate: 1.0, edge: 20 },
    { type: 'sway', rect: [1090, 585, 1190, 850], pivot: [1134, 850], amp: 4, rate: 0.85, edge: 22 },
    { type: 'flutter', rect: [234, 222, 306, 296], amp: 6, rate: 7.5, edge: 9 },
    { type: 'flutter', rect: [296, 312, 344, 360], amp: 4.5, rate: 8.5, edge: 7 },
    { type: 'haze', rect: [660, 400, 1130, 860], amp: 12, rate: 0.35, edge: 90 },
    { type: 'billow', rect: [200, 100, 520, 260], amp: 5, rate: 0.3, edge: 50 },
  ],
  [
    { type: 'swing', rect: [250, 40, 880, 316], amp: 7, rate: 1.0, edge: 40 },
    { type: 'flutter', rect: [306, 368, 364, 418], amp: 5, rate: 7, edge: 7 },
    { type: 'flutter', rect: [408, 412, 466, 452], amp: 5, rate: 7.8, edge: 7 },
    { type: 'flutter', rect: [544, 456, 594, 492], amp: 4, rate: 8.4, edge: 6 },
    { type: 'flutter', rect: [600, 486, 648, 520], amp: 4, rate: 7.4, edge: 6 },
    { type: 'ripple', rect: [-80, 798, 1220, 1140], amp: 6, rate: 1.4, edge: 30 },
  ],
  [
    { type: 'billow', rect: [130, 58, 486, 392], amp: 11, rate: 0.75, edge: 50 },
    { type: 'flicker', rect: [262, 352, 402, 432], amp: 5, rate: 9, edge: 20 },
    { type: 'hang', rect: [600, 652, 716, 890], amp: 7, rate: 1.9, edge: 10 },
    { type: 'hang', rect: [950, 640, 1096, 885], amp: 7, rate: 1.7, edge: 10 },
    { type: 'flicker', rect: [528, 736, 616, 846], amp: 7, rate: 11, edge: 14 },
    { type: 'flicker', rect: [1066, 730, 1160, 846], amp: 7, rate: 10, edge: 14 },
    { type: 'haze', rect: [440, 440, 640, 610], amp: 4, rate: 1.6, edge: 34 },
    { type: 'ripple', rect: [240, 990, 1220, 1140], amp: 5, rate: 0.9, edge: 26 },
  ],
  // the storm: palms thrash, the water heaves, the smoke of the far volcano is torn sideways
  [
    { type: 'sway', rect: [-60, -40, 300, 190], pivot: [40, 60], amp: 15, rate: 1.9, edge: 36 },
    { type: 'sway', rect: [1010, -40, 1190, 150], pivot: [1120, 150], amp: 13, rate: 2.1, edge: 30 },
    { type: 'sway', rect: [1030, 225, 1190, 410], pivot: [1110, 410], amp: 11, rate: 1.7, edge: 26 },
    { type: 'sway', rect: [-40, 468, 84, 566], pivot: [20, 566], amp: 9, rate: 2.2, edge: 18 },
    { type: 'sway', rect: [972, 486, 1072, 578], pivot: [1020, 578], amp: 9, rate: 2.0, edge: 18 },
    { type: 'billow', rect: [500, 560, 680, 750], amp: 9, rate: 1.4, edge: 22 },
    { type: 'ripple', rect: [-80, 756, 1220, 1110], amp: 9, rate: 2.6, edge: 40 },
  ],
];

// The title painting (1135 x 2043): the cast breathes, tails and palms sway, the paper streams, the pool ripples.
export const TITLE_WARP = [
  { type: 'sway', rect: [-70, -60, 292, 168], pivot: [20, 60], amp: 11, rate: 1.1, edge: 34 },
  { type: 'sway', rect: [1005, -60, 1210, 128], pivot: [1135, 30], amp: 9, rate: 1.3, edge: 26 },
  { type: 'sway', rect: [1030, 245, 1210, 392], pivot: [1135, 330], amp: 7, rate: 1.2, edge: 24 },
  { type: 'flutter', rect: [190, 64, 250, 112], amp: 6, rate: 7, edge: 8 },
  { type: 'flutter', rect: [904, 142, 946, 180], amp: 4, rate: 8, edge: 6 },
  { type: 'billow', rect: [655, 372, 790, 448], amp: 6, rate: 0.9, edge: 18 },
  { type: 'nod', rect: [262, 380, 760, 800], amp: 6, rate: 2.0, edge: 110 },
  { type: 'sway', rect: [365, 390, 606, 486], pivot: [490, 486], amp: 7, rate: 2.0, edge: 18 },
  { type: 'nod', rect: [730, 420, 960, 670], amp: 8, rate: 2.6, edge: 50 },
  { type: 'sway', rect: [214, 736, 372, 914], pivot: [350, 890], amp: 13, rate: 1.7, edge: 24 },
  { type: 'nod', rect: [30, 420, 300, 720], amp: 6, rate: 1.6, edge: 60 },
  { type: 'sway', rect: [62, 432, 246, 526], pivot: [160, 526], amp: 7, rate: 3.1, edge: 16 },
  { type: 'flicker', rect: [-40, 622, 176, 750], amp: 6, rate: 9, edge: 26 },
  { type: 'nod', rect: [812, 630, 1066, 830], amp: 6, rate: 2.3, edge: 50 },
  { type: 'sway', rect: [728, 752, 850, 900], pivot: [850, 870], amp: 11, rate: 2.1, edge: 22 },
  { type: 'hang', rect: [984, 776, 1108, 956], amp: 8, rate: 1.9, edge: 16 },
  { type: 'flutter', rect: [-10, 750, 148, 842], amp: 8, rate: 2.6, edge: 18 },
  { type: 'flutter', rect: [1006, 596, 1170, 706], amp: 8, rate: 2.2, edge: 18 },
  { type: 'hang', rect: [-40, 1120, 230, 2100], amp: 16, rate: 1.0, edge: 40 },
  { type: 'billow', rect: [900, 975, 1220, 1330], amp: 9, rate: 0.8, edge: 40 },
  { type: 'ripple', rect: [-80, 915, 1215, 2160], amp: 9, rate: 1.6, edge: 90 },
];

const smooth = (v) => (v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v));

/** How far (in painting pixels) the picture is shifted at (x, y) at time t. Adds into out {x, y}. */
export function warpAt(regions, x, y, t, out) {
  out.x = 0; out.y = 0;
  for (let i = 0; i < regions.length; i++) {
    const r = regions[i], q = r.rect;
    if (x <= q[0] || x >= q[2] || y <= q[1] || y >= q[3]) continue;
    const k = smooth(Math.min(x - q[0], q[2] - x, y - q[1], q[3] - y) / r.edge), a = r.amp * k, ph = i * 1.7;
    switch (r.type) {
      case 'sway': {
        const reach = Math.min(1, Math.hypot(x - r.pivot[0], y - r.pivot[1]) / (0.6 * Math.max(q[2] - q[0], q[3] - q[1])));
        const s = Math.sin(t * r.rate + ph + x * 0.006) + 0.35 * Math.sin(t * r.rate * 2.7 + y * 0.03);
        out.x += a * reach * s; out.y += a * 0.45 * reach * Math.sin(t * r.rate * 1.3 + ph + x * 0.02);
        break;
      }
      case 'flutter': {
        const u = (x - q[0]) / (q[2] - q[0]);
        out.y += a * u * Math.sin(u * 5.5 - t * r.rate + ph); out.x += a * 0.3 * u * Math.sin(t * r.rate * 0.7 + ph);
        break;
      }
      case 'hang': {
        const v = (y - q[1]) / (q[3] - q[1]);
        out.x += a * v * Math.sin(v * 4 - t * r.rate * 1.6 + ph) + a * v * 0.6 * Math.sin(t * r.rate * 0.6 + ph);
        break;
      }
      case 'billow':
        out.x += a * (Math.sin(y * 0.028 + t * r.rate + ph) + 0.5 * Math.sin(y * 0.061 + x * 0.03 - t * r.rate * 1.7));
        out.y += a * (Math.cos(x * 0.031 + t * r.rate * 0.8) + 0.5 * Math.sin(x * 0.057 + y * 0.04 + t * r.rate * 1.5));
        break;
      case 'flicker':
        out.x += a * 0.6 * Math.sin(y * 0.11 + t * r.rate); out.y += a * (0.6 * Math.sin(t * r.rate * 1.3 + x * 0.09) + 0.4 * Math.sin(t * r.rate * 2.1 + ph));
        break;
      case 'ripple': {
        const near = 0.35 + 0.65 * ((y - q[1]) / (q[3] - q[1]));
        out.x += a * near * Math.sin(y * 0.085 + t * r.rate + Math.sin(x * 0.012) * 1.5);
        out.y += a * 0.45 * near * Math.sin(x * 0.02 + y * 0.05 - t * r.rate * 0.8);
        break;
      }
      case 'nod':
        out.x += a * 0.45 * Math.sin(t * r.rate * 0.5 + ph); out.y += a * Math.sin(t * r.rate + ph);
        break;
      case 'haze':
        out.x += a * Math.sin(y * 0.02 + t * r.rate + ph); out.y += a * 0.5 * Math.sin(x * 0.017 - t * r.rate * 1.3);
        break;
      default:                                                             // swing
        out.y += a * Math.sin(t * r.rate + x * 0.011) + a * 0.3 * Math.sin(t * r.rate * 2.3 + x * 0.03);
        out.x += a * 0.35 * Math.sin(t * r.rate * 0.8 + x * 0.009);
    }
  }
  return out;
}
