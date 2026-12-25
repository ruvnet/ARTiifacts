//! Glyph Reef core: simulation and glyph rasteriser.
//!
//! No dependencies and no imports. The host calls `reef_init`, then `reef_step` and
//! `reef_render` each frame, and reads `cols * rows * 4` bytes (r, g, b, glyph) at `reef_cells`.
#![allow(clippy::too_many_arguments, clippy::many_single_char_names, clippy::needless_range_loop)]

use std::f32::consts::{PI, TAU};

mod fire;
mod galaxy;
mod gfx;
mod jelly;
mod photo;
mod rain;
mod sculpt;
mod synth;
mod tree;

const NN: usize = 12; // nodes per arm
const NS: usize = 22; // spine samples per fish
const ND: usize = 7; // collision discs per fish
const DISC_S: [f32; ND] = [0.07, 0.18, 0.31, 0.45, 0.59, 0.73, 0.88];
const TAU64: f64 = std::f64::consts::TAU;

// Glyph ramps, dark to bright. One family per material so surfaces read apart.
const ARM: &[u8] = b" .,:;coO0@";
const SCALE: &[u8] = b"xkX%&8#MW";
const BAND: &[u8] = b"zsS$$@@";
const SILT: &[u8] = b".:.,;.:";
const G_BAR: u8 = b'|' - 32;
const G_FWD: u8 = b'/' - 32;
const G_BCK: u8 = b'\\' - 32;
const G_DASH: u8 = b'-' - 32;

#[inline(always)]
pub(crate) fn clamp(x: f32, a: f32, b: f32) -> f32 {
    if x < a { a } else if x > b { b } else { x }
}
#[inline(always)]
pub(crate) fn lerp(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}
#[inline(always)]
pub(crate) fn sstep(a: f32, b: f32, x: f32) -> f32 {
    let t = clamp((x - a) / (b - a), 0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}
#[inline(always)]
pub(crate) fn wrap(t: f64, w: f64) -> f32 {
    fmod(t * w, TAU64) as f32
}
/// x modulo m for m > 0, by one floor. The `%` operator on floats is a library loop, which is
/// slow in WebAssembly and far slower once the module is translated to JavaScript.
#[inline(always)]
pub(crate) fn fmod(x: f64, m: f64) -> f64 {
    x - (x / m).floor() * m
}

pub(crate) struct Rng(pub(crate) u32);
impl Rng {
    pub(crate) fn next(&mut self) -> f32 {
        self.0 = self.0.wrapping_add(0x6D2B_79F5);
        let a = self.0;
        let mut t = (a ^ (a >> 15)).wrapping_mul(1 | a);
        t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t)) ^ t;
        ((t ^ (t >> 14)) as f64 / 4_294_967_296.0) as f32
    }
}
pub(crate) fn hash2(i: usize, j: usize) -> f32 {
    let mut h = (i as u32).wrapping_mul(374_761_393).wrapping_add((j as u32).wrapping_mul(668_265_263));
    h = (h ^ (h >> 13)).wrapping_mul(1_274_126_177);
    ((h ^ (h >> 16)) as f64 / 4_294_967_296.0) as f32
}

/// Smooth value noise on the integer lattice, 0 to 1. Inputs must stay above -4096.
#[inline]
pub(crate) fn vnoise(x: f32, y: f32) -> f32 {
    let (x, y) = (x + 4096.0, y + 4096.0);
    let (xi, yi) = (x.floor(), y.floor());
    let (fx, fy) = (x - xi, y - yi);
    let (ux, uy) = (fx * fx * (3.0 - 2.0 * fx), fy * fy * (3.0 - 2.0 * fy));
    let (i, j) = (xi as usize, yi as usize);
    lerp(lerp(hash2(i, j), hash2(i + 1, j), ux), lerp(hash2(i, j + 1), hash2(i + 1, j + 1), ux), uy)
}
/// Three octaves of value noise, 0 to 1.
#[inline]
pub(crate) fn fbm(x: f32, y: f32) -> f32 {
    0.5 * vnoise(x, y) + 0.3 * vnoise(x * 2.03 + 7.1, y * 2.03 + 3.7) + 0.2 * vnoise(x * 4.1 + 1.3, y * 4.1 + 9.2)
}
/// A scroll offset that stays small enough for the noise lattice however long the scene runs.
#[inline]
pub(crate) fn scroll(t: f64, speed: f64) -> f32 {
    fmod(t * speed, 1024.0) as f32
}

/// Stroke glyph for a world-space direction (y points down).
#[inline(always)]
pub(crate) fn stroke(dx: f32, dy: f32) -> u8 {
    let (ax, ay) = (dx.abs(), dy.abs());
    if ay < 0.404 * ax {
        G_DASH
    } else if ay > 3.49 * ax {
        G_BAR
    } else if dx * dy < 0.0 {
        G_FWD
    } else {
        G_BCK
    }
}

// Fish outline, all in body lengths. s runs 0 (nose) to 1 (tail root).
fn body_h(s: f32) -> f32 {
    if s <= 0.0 {
        return 0.0;
    }
    if s >= 1.0 {
        return 0.054;
    }
    if s < 0.38 {
        let u = 1.0 - s / 0.38;
        return 0.212 * (1.0 - u * u).powf(0.52);
    }
    let r = (s - 0.38) / 0.62;
    let e = r * r * (3.0 - 2.0 * r);
    0.212 - 0.158 * e.powf(0.85)
}
fn dorsal_h(s: f32) -> f32 {
    let mut a = 0.0;
    let mut b = 0.0;
    if s > 0.19 && s < 0.56 {
        a = 0.086 * (PI * (s - 0.19) / 0.37).sin().powf(0.6);
    }
    if s > 0.50 && s < 0.85 {
        b = 0.118 * (PI * (s - 0.50) / 0.35).sin().powf(0.7);
    }
    if a > b { a } else { b }
}
fn anal_h(s: f32) -> f32 {
    if s > 0.60 && s < 0.87 {
        0.098 * (PI * (s - 0.60) / 0.27).sin().powf(0.7)
    } else {
        0.0
    }
}

const LUT_N: usize = 1024;
struct Profiles {
    body: Vec<f32>,
    dorsal: Vec<f32>,
    anal: Vec<f32>,
}
impl Profiles {
    fn new() -> Profiles {
        let s = |i: usize| i as f32 / (LUT_N - 1) as f32;
        Profiles {
            body: (0..=LUT_N).map(|i| body_h(s(i.min(LUT_N - 1)))).collect(),
            dorsal: (0..=LUT_N).map(|i| dorsal_h(s(i.min(LUT_N - 1)))).collect(),
            anal: (0..=LUT_N).map(|i| anal_h(s(i.min(LUT_N - 1)))).collect(),
        }
    }
    #[inline(always)]
    fn at(t: &[f32], s: f32) -> f32 {
        let f = clamp(s, 0.0, 1.0) * (LUT_N - 1) as f32;
        let i = f as usize;
        let a = t[i];
        a + (t[i + 1] - a) * (f - i as f32)
    }
}

#[inline(always)]
fn paint(cells: &mut [u8], hits: &mut [Hit], frame: u32, pal: u32, idx: usize, glyph: u8, r: f32, g: f32, b: f32) {
    // colour families are channel remaps of the banded original, so shading and bars carry over
    let (r, g, b) = match pal {
        1 => (b, g, r),
        2 => (r, b * 0.6 + g * 0.2, g * 0.55 + r * 0.3),
        3 => (g * 0.8, r, b),
        _ => (r, g, b),
    };
    put(cells, idx, glyph, r, g, b);
    hits[idx].cover = frame;
}

#[inline(always)]
fn put(cells: &mut [u8], idx: usize, glyph: u8, r: f32, g: f32, b: f32) {
    let o = idx << 2;
    cells[o] = r as u8;
    cells[o + 1] = g as u8;
    cells[o + 2] = b as u8;
    cells[o + 3] = glyph;
}

struct Arm {
    b: usize,
    seg: f32,
    len: f32,
    z: f32,
    r: f32,
    nx: f32,
    ny: f32,
    amp: f32,
    blush: f32,
    w1: f32,
    w2: f32,
    kk: f32,
    p1: f32,
    p2: f32,
    dim: f32,
    wc: f32,
}

struct Fish {
    l: f32,
    x: f32,
    y: f32,
    vx: f32,
    vy: f32,
    face: f32,
    yaw: f32,
    c: f32,
    fore: f32,
    pitch: f32,
    bend: f32,
    phase: f32,
    pect: f32,
    hz: f32,
    effort: f32,
    speed: f32,
    tx: f32,
    ty: f32,
    vmax: f32,
    wait: f32,
    eye_x: f32,
    eye_y: f32,
    y_lo: f32,
    y_hi: f32,
    bubble_t: f32,
    sx: [f32; NS],
    sy: [f32; NS],
    tgx: [f32; NS],
    tgy: [f32; NS],
    nx: [f32; NS],
    ny: [f32; NS],
    sdx: [f32; NS],
    sdy: [f32; NS],
    sinv: [f32; NS],
    dx: [f32; ND],
    dy: [f32; ND],
    dr: [f32; ND],
}

/// Per-cell scratch. `stamp` marks the arm being rasterised, `cover` the frame in which a nearer
/// layer already painted the cell (the scene is drawn front to back, so covered cells are skipped).
#[derive(Clone, Copy, Default)]
#[repr(C)]
struct Hit {
    stamp: u32,
    cover: u32,
    e: f32,
    t: f32,
    rad: f32,
    vx: f32,
    vy: f32,
    _pad: u32,
}

struct Snow {
    x: f32,
    y: f32,
    vx: f32,
    ph: f32,
    k: f32,
}
struct Bubble {
    x: f32,
    y: f32,
    vy: f32,
    ph: f32,
    size: f32,
    life: f32,
}
struct Lure {
    on: bool,
    x: f32,
    y: f32,
    life: f32,
    owner: usize,
}

pub struct World {
    cols: usize,
    rows: usize,
    w: f32,
    cw: f32,
    ch: f32,
    t: f64,
    glyphs: u32,
    cx: f32,
    dome_by: f32,
    dome_rx: f32,
    dome_ry: f32,
    surge_amp: f32,
    surge_w: f32,
    surge_k: f32,
    accent: u32,
    cells: Vec<u8>,
    still: Vec<u8>,
    hits: Vec<Hit>,
    touched: Vec<u32>,
    stamp_id: u32,
    frame: u32,
    x: Vec<f32>,
    y: Vec<f32>,
    px: Vec<f32>,
    py: Vec<f32>,
    rx: Vec<f32>,
    ry: Vec<f32>,
    arms: Vec<Arm>,
    order: Vec<usize>,
    front_start: usize,
    fishes: Vec<Fish>,
    lure: Lure,
    snow: Vec<Snow>,
    bubbles: Vec<Bubble>,
    ray_idx: Vec<u32>,
    ray_u: Vec<f32>,
    ray_f: Vec<f32>,
    fade_row: Vec<f32>,
    tip_r: [f32; NN],
    prof: Profiles,
    rng: Rng,
}

fn pick_target(f: &mut Fish, rng: &mut Rng, w: f32, cx: f32) {
    let hx = (0.5 * w - 0.47 * f.l).max(0.05);
    let side = if f.x > cx { -1.0 } else { 1.0 };
    let (a, b, c, d) = (rng.next(), rng.next(), rng.next(), rng.next());
    f.tx = cx + side * hx * (0.25 + 0.75 * a) * if b < 0.8 { 1.0 } else { -0.4 };
    f.ty = lerp(f.y_lo, f.y_hi, c);
    f.vmax = 0.10 + 0.14 * d;
}

fn build_spine(f: &mut Fish) {
    let l = f.l;
    let (sp, cp) = f.pitch.sin_cos();
    let (efx, efy) = (f.c * cp, -sp); // nose direction, foreshortened by yaw
    let (edx, edy) = (-f.c * sp, -cp); // dorsal direction
    let sway = f.yaw.sin(); // side-to-side beat shows only mid-turn
    f.fore = (efx * efx + efy * efy).sqrt();
    for i in 0..NS {
        let s = i as f32 / (NS - 1) as f32;
        let xi = (0.42 - s) * l;
        let (wv, wc) = (f.phase - 5.2 * s).sin_cos();
        let eta = l * ((0.005 + 0.045 * s * s) * f.effort * wv + f.bend * (s - 0.3) * (s - 0.3) * 0.5);
        f.sx[i] = f.x + xi * efx + eta * edx - sway * l * 0.06 * s * s * f.effort * wc;
        f.sy[i] = f.y + xi * efy + eta * edy;
    }
    for i in 0..NS {
        let a = if i > 0 { i - 1 } else { 0 };
        let b = if i < NS - 1 { i + 1 } else { NS - 1 };
        let (mut tx, mut ty) = (f.sx[b] - f.sx[a], f.sy[b] - f.sy[a]);
        let tl = (tx * tx + ty * ty).sqrt().max(1e-6);
        tx /= tl;
        ty /= tl;
        let (mut nx, mut ny) = (ty, -tx);
        if nx * edx + ny * edy < 0.0 {
            nx = -nx;
            ny = -ny;
        }
        f.tgx[i] = tx;
        f.tgy[i] = ty;
        f.nx[i] = nx;
        f.ny[i] = ny;
    }
    for k in 0..NS - 1 {
        f.sdx[k] = f.sx[k + 1] - f.sx[k];
        f.sdy[k] = f.sy[k + 1] - f.sy[k];
        f.sinv[k] = 1.0 / (f.sdx[k] * f.sdx[k] + f.sdy[k] * f.sdy[k] + 1e-12);
    }
    for q in 0..ND {
        let fi = DISC_S[q] * (NS - 1) as f32;
        let k = fi as usize;
        let t = fi - k as f32;
        f.dx[q] = f.sx[k] + (f.sx[k + 1] - f.sx[k]) * t;
        f.dy[q] = f.sy[k] + (f.sy[k + 1] - f.sy[k]) * t;
        f.dr[q] = body_h(DISC_S[q]) * l * 0.92;
    }
    let es = 0.095 * (NS - 1) as f32;
    let ek = es as usize;
    let et = es - ek as f32;
    f.eye_x = f.sx[ek] + (f.sx[ek + 1] - f.sx[ek]) * et + f.nx[ek] * 0.055 * l;
    f.eye_y = f.sy[ek] + (f.sy[ek + 1] - f.sy[ek]) * et + f.ny[ek] * 0.055 * l;
}

impl World {
    pub fn new(cols: usize, rows: usize, aspect: f32, seed: u32, nfish: usize, arm_scale: f32) -> World {
        let (cols, rows) = (cols.max(8), rows.max(8));
        let w = if aspect.is_finite() && aspect > 0.05 { aspect } else { 1.0 };
        let (cw, ch) = (w / cols as f32, 1.0 / rows as f32);
        let nc = cols * rows;
        let mut rng = Rng(if seed == 0 { 7 } else { seed });
        let cx = w / 2.0;
        let l0 = clamp(0.64 * w, 0.24, 0.5);
        let (dome_by, dome_rx, dome_ry) = (1.02, clamp(0.52 * w, 0.26, 0.62), 0.30);

        // anemone: arms rooted on a dome by a golden-angle spiral
        let scale = clamp(arm_scale, 0.3, 2.5);
        let na = ((62.0 * (dome_rx / 0.29).sqrt() * scale).round() as usize).clamp(24, 200);
        let n = na * NN;
        let (mut x, mut y, mut px, mut py) = (vec![0.0f32; n], vec![0.0f32; n], vec![0.0f32; n], vec![0.0f32; n]);
        let (mut rx, mut ry) = (vec![0.0f32; n], vec![0.0f32; n]);
        let mut arms = Vec::with_capacity(na);
        for i in 0..na {
            let u = (i as f32 + 0.5) / na as f32;
            let th = (1.0 - u * 0.93).acos();
            let lon = i as f32 * 2.399_963 + rng.next() * 0.35;
            let (sx, sy, sz) = (th.sin() * lon.cos(), th.cos(), th.sin() * lon.sin());
            let (root_x, root_y) = (cx + dome_rx * sx, dome_by - dome_ry * sy + 0.035 * sz);
            let (mut dx, mut dy, dz) = (sx * 0.8, sy * 0.8 + 0.75, sz * 0.8);
            let dl = (dx * dx + dy * dy + dz * dz).sqrt();
            dx /= dl;
            dy /= dl;
            let len = (0.34 + 0.30 * rng.next()) * (0.80 + 0.20 * sy);
            let fore = (dx * dx + dy * dy).sqrt().max(0.35);
            let a0 = (-dy).atan2(dx);
            let curl = (rng.next() - 0.5) * 1.3 + sx * 0.5;
            let seg = len * fore / (NN - 1) as f32;
            let b = i * NN;
            let (mut qx, mut qy) = (root_x, root_y);
            for k in 0..NN {
                x[b + k] = qx;
                px[b + k] = qx;
                rx[b + k] = qx;
                y[b + k] = qy;
                py[b + k] = qy;
                ry[b + k] = qy;
                let ang = a0 + curl * ((k + 1) as f32 / (NN - 1) as f32).powf(1.6);
                qx += ang.cos() * seg;
                qy += ang.sin() * seg;
            }
            let r = (0.0118 + 0.0045 * rng.next()) * clamp((w / 0.56).sqrt(), 1.0, 1.35);
            let amp = len * (0.035 + 0.04 * rng.next());
            let blush = if rng.next() < 0.3 { 0.55 + 0.45 * rng.next() } else { 0.0 };
            let w1 = 0.55 + 0.6 * rng.next();
            let w2 = 1.1 + 0.9 * rng.next();
            let kk = 2.2 + 1.6 * rng.next();
            let p1 = rng.next() * TAU;
            let p2 = rng.next() * TAU;
            arms.push(Arm {
                b,
                seg,
                len: len * fore,
                z: sz,
                r,
                nx: -a0.sin(),
                ny: a0.cos(),
                amp,
                blush,
                w1,
                w2,
                kk,
                p1,
                p2,
                dim: lerp(0.34, 1.0, sstep(-1.0, 0.55, sz)),
                // far arms pass behind the fish, near ones part around it
                wc: sstep(-0.3, -0.1, sz) * (1.0 - sstep(0.5, 0.95, sz)),
            });
        }
        let mut order: Vec<usize> = (0..na).collect();
        order.sort_by(|&p, &q| arms[p].z.partial_cmp(&arms[q].z).unwrap_or(std::cmp::Ordering::Equal));
        let front_start = order.iter().position(|&i| arms[i].z >= 0.0).unwrap_or(na);

        // drifting things
        let np = (64.0 * (w / 0.56).max(1.0)).round() as usize;
        let mut snow = Vec::with_capacity(np);
        for _ in 0..np {
            let sx = rng.next() * w;
            let sy = rng.next();
            let vx = (rng.next() - 0.5) * 0.01;
            let ph = rng.next() * TAU;
            let k = rng.next();
            snow.push(Snow { x: sx, y: sy, vx, ph, k });
        }

        // fish: a dominant one plus smaller companions, each holding its own depth band
        let nfish = nfish.clamp(1, 3);
        const SIZE: [f32; 3] = [1.0, 0.72, 0.56];
        const BAND_Y: [(f32, f32); 3] = [(0.36, 0.58), (0.20, 0.40), (0.30, 0.64)];
        const START: [(f32, f32); 3] = [(-0.05, 0.46), (0.16, 0.28), (-0.2, 0.56)];
        let mut fishes = Vec::with_capacity(nfish);
        for i in 0..nfish {
            let (y_lo, y_hi) = if nfish == 1 { (0.33, 0.56) } else { BAND_Y[i] };
            let (ox, oy) = if nfish == 1 { (-0.05, 0.44) } else { START[i] };
            let mut f = Fish {
                l: l0 * SIZE[i],
                x: cx + ox * w,
                y: oy,
                vx: 0.0,
                vy: 0.0,
                face: if i == 1 { -1.0 } else { 1.0 },
                yaw: if i == 1 { PI } else { 0.0 },
                c: if i == 1 { -1.0 } else { 1.0 },
                fore: 1.0,
                pitch: 0.0,
                bend: 0.0,
                phase: i as f32 * 2.1,
                pect: i as f32 * 1.3,
                hz: 1.0,
                effort: 0.3,
                speed: 0.0,
                tx: cx + ox * w,
                ty: oy,
                vmax: 0.16,
                wait: 0.6 + 0.7 * i as f32,
                eye_x: 0.0,
                eye_y: 0.0,
                y_lo,
                y_hi,
                bubble_t: 2.5 + 1.7 * i as f32,
                sx: [0.0; NS],
                sy: [0.0; NS],
                tgx: [0.0; NS],
                tgy: [0.0; NS],
                nx: [0.0; NS],
                ny: [0.0; NS],
                sdx: [0.0; NS],
                sdy: [0.0; NS],
                sinv: [0.0; NS],
                dx: [0.0; ND],
                dy: [0.0; ND],
                dr: [0.0; ND],
            };
            build_spine(&mut f);
            pick_target(&mut f, &mut rng, w, cx);
            fishes.push(f);
        }

        // the mound never changes, and the light shafts only ever touch a fixed scatter of cells
        let mut still = vec![0u8; nc * 4];
        for i in 0..cols {
            let wx = (i as f32 + 0.5) * cw;
            let dn = (wx - cx) / (dome_rx * 1.1);
            let top = dome_by - dome_ry * (1.0 - dn * dn).max(0.0).sqrt() + 0.012 * (wx * 31.0).sin();
            let j0 = (top / ch).floor().max(0.0) as usize;
            for j in j0..rows {
                let h = hash2(i, j);
                if h > 0.93 {
                    continue;
                }
                let depth = (j as f32 + 0.5) * ch - top;
                let b = clamp(1.0 - depth / 0.28, 0.3, 1.0) * (0.55 + 0.45 * h);
                put(&mut still, j * cols + i, SILT[(h * 7.5) as usize % SILT.len()] - 32, 16.0 + 16.0 * b, 26.0 + 30.0 * b, 40.0 + 44.0 * b);
            }
        }
        let (mut ray_idx, mut ray_u, mut ray_f) = (Vec::new(), Vec::new(), Vec::new());
        for j in 0..(rows as f32 * 0.62).floor() as usize {
            let wy = (j as f32 + 0.5) * ch;
            for i in 0..cols {
                if hash2(i, j) > 0.11 || still[((j * cols + i) << 2) + 3] != 0 {
                    continue;
                }
                ray_idx.push((j * cols + i) as u32);
                ray_u.push((i as f32 + 0.5) * cw - wy * 0.42);
                ray_f.push(1.0 - wy / 0.62);
            }
        }
        let fade_row = (0..rows).map(|j| 1.0 - 0.78 * sstep(0.6, 1.0, (j as f32 + 0.5) * ch)).collect();
        let mut tip_r = [0.0f32; NN];
        for k in 0..NN {
            let tt = k as f32 / (NN - 1) as f32;
            tip_r[k] = 1.0 - 0.3 * tt + 0.42 * sstep(0.8, 1.0, tt); // taper, then a bulb at the tip
        }

        let mut world = World {
            cols,
            rows,
            w,
            cw,
            ch,
            t: 0.0,
            glyphs: 0,
            cx,
            dome_by,
            dome_rx,
            dome_ry,
            surge_amp: 0.11,
            accent: 0,
            surge_w: 0.85,
            surge_k: 5.0,
            cells: vec![0u8; nc * 4],
            still,
            hits: vec![Hit::default(); nc],
            touched: vec![0u32; nc],
            stamp_id: 0,
            frame: 0,
            x,
            y,
            px,
            py,
            rx,
            ry,
            arms,
            order,
            front_start,
            fishes,
            lure: Lure { on: false, x: 0.0, y: 0.0, life: 0.0, owner: 0 },
            snow,
            bubbles: Vec::with_capacity(64),
            ray_idx,
            ray_u,
            ray_f,
            fade_row,
            tip_r,
            prof: Profiles::new(),
            rng,
        };
        for _ in 0..150 {
            world.step(1.0 / 60.0); // settle so the first frame is already alive
        }
        world
    }

    fn burp(&mut self, fi: usize, n: usize) {
        let (nx, ny) = (self.fishes[fi].sx[0], self.fishes[fi].sy[0]);
        for _ in 0..n {
            if self.bubbles.len() >= 64 {
                break;
            }
            let (a, b, c, d) = (self.rng.next(), self.rng.next(), self.rng.next(), self.rng.next());
            self.bubbles.push(Bubble { x: nx + (a - 0.5) * 0.01, y: ny - 0.004, vy: -(0.07 + 0.07 * b), ph: c * TAU, size: d, life: 0.0 });
        }
    }

    fn step_fish(&mut self, fi: usize, dt: f32) {
        let (w, cx) = (self.w, self.cx);
        let bob = 0.010 * wrap(self.t, 1.25).cos() * if fi == 1 { -1.0 } else { 1.0 };
        // keep clear of the other fish
        let (mut push_x, mut push_y) = (0.0f32, 0.0f32);
        for oi in 0..self.fishes.len() {
            if oi == fi {
                continue;
            }
            let (ox, oy, ol) = (self.fishes[oi].x, self.fishes[oi].y, self.fishes[oi].l);
            let (mx, my, ml) = (self.fishes[fi].x, self.fishes[fi].y, self.fishes[fi].l);
            let (ddx, ddy) = (mx - ox, my - oy);
            let (rx, ry) = (0.42 * (ml + ol), 0.24 * (ml + ol));
            let q = (ddx / rx) * (ddx / rx) + (ddy / ry) * (ddy / ry);
            if q < 1.0 {
                let k = (1.0 - q) * 0.5;
                push_y += if ddy >= 0.0 { k } else { -k };
                push_x += if ddx >= 0.0 { k * 0.4 } else { -k * 0.4 };
            }
        }
        let mut eaten = false;
        let mut burps = 0usize;
        {
            let lure = &mut self.lure;
            let rng = &mut self.rng;
            let f = &mut self.fishes[fi];
            let l = f.l;
            let (mut tx, mut ty, mut vmax) = (f.tx, f.ty, f.vmax);
            let chasing = lure.on && lure.owner == fi;
            if chasing {
                let ddx = lure.x - f.x;
                if ddx > 0.03 {
                    f.face = 1.0;
                } else if ddx < -0.03 {
                    f.face = -1.0;
                }
                tx = lure.x - f.face * 0.40 * l * f.c.abs();
                ty = lure.y;
                vmax = 0.34;
                let (ex, ey) = (f.sx[0] - lure.x, f.sy[0] - lure.y);
                if (ex * ex + ey * ey).sqrt() < 0.032 {
                    eaten = true;
                    burps = 4;
                    f.wait = 1.2;
                    f.tx = f.x;
                    f.ty = clamp(f.y, f.y_lo, f.y_hi);
                }
            }
            let (dx, dy) = (tx - f.x, ty - f.y);
            let dist = (dx * dx + dy * dy).sqrt() + 1e-6;
            if !chasing {
                if dist < 0.035 {
                    f.wait -= dt;
                    if f.wait <= 0.0 {
                        pick_target(f, rng, w, cx);
                        f.wait = 0.7 + 2.6 * rng.next();
                    }
                } else if dist > 0.06 {
                    if dx > 0.035 {
                        f.face = 1.0;
                    } else if dx < -0.035 {
                        f.face = -1.0;
                    }
                }
            }
            let yaw_t = if f.face > 0.0 { 0.0 } else { PI };
            let dyaw = yaw_t - f.yaw;
            let turning = dyaw.abs() > 0.02;
            f.yaw += clamp(dyaw, -4.4 * dt, 4.4 * dt);
            let cr = f.yaw.cos();
            f.c = if cr >= 0.0 { cr.abs().max(0.26) } else { -cr.abs().max(0.26) };
            let spd = vmax.min(dist * 1.8);
            let align = (cr * if dx > 0.0 { 1.0 } else { -1.0 }).max(0.0);
            let kv = 1.0 - (-dt / 0.5).exp();
            f.vx += (dx / dist * spd * (0.3 + 0.7 * align) - f.vx) * kv + push_x * dt;
            f.vy += (dy / dist * spd * (0.55 + 0.45 * align) - f.vy) * kv + push_y * dt;
            f.x += f.vx * dt;
            f.y += f.vy * dt + bob * dt;
            f.y = clamp(f.y, 0.14, 0.78);
            f.speed = (f.vx * f.vx + f.vy * f.vy).sqrt();
            let want = clamp(0.24 + f.speed / 0.2 * 0.8 + if turning { 0.3 } else { 0.0 }, 0.2, 1.25);
            f.effort += (want - f.effort) * (1.0 - (-dt / 0.3).exp());
            f.hz = 0.7 + 1.9 * f.effort;
            f.phase = (f.phase + TAU * f.hz * dt) % TAU;
            f.pect = (f.pect + TAU * (1.5 - 0.5 * (f.speed / 0.2).min(1.0)) * dt) % TAU;
            let pt = clamp((-f.vy).atan2(f.vx.abs() + 0.06) * 0.85, -0.55, 0.55);
            f.bend += (clamp((pt - f.pitch) * 1.4, -0.6, 0.6) - f.bend) * (1.0 - (-dt / 0.25).exp());
            f.pitch += (pt - f.pitch) * (1.0 - (-dt / 0.35).exp());
            build_spine(f);
            f.bubble_t -= dt;
            if f.bubble_t <= 0.0 {
                burps += 1 + (rng.next() * 2.4) as usize;
                f.bubble_t = 2.5 + 4.0 * rng.next();
            }
        }
        if eaten {
            self.lure.on = false;
        }
        if burps > 0 {
            self.burp(fi, burps);
        }
    }

    fn step_arms(&mut self, dt: f32) {
        let damp = 0.0018f32.powf(dt);
        let dt2 = dt * dt;
        let ts = wrap(self.t, self.surge_w as f64);
        let tm = wrap(self.t, 0.23);
        let nf = self.fishes.len();
        for ai in 0..self.arms.len() {
            let a = &self.arms[ai];
            let b = a.b;
            let (b1, b2) = (wrap(self.t, a.w1 as f64), wrap(self.t, a.w2 as f64));
            for k in 1..NN {
                let i = b + k;
                let tk = k as f32 / (NN - 1) as f32;
                let (rx, ry) = (self.rx[i], self.ry[i]);
                let sg = self.surge_amp * a.len * tk * tk.sqrt() * (ts - rx * self.surge_k + 0.6 * (tm + rx * 3.1).sin()).sin();
                let wob = a.amp * tk * ((b1 - tk * a.kk + a.p1).sin() + 0.5 * (b2 - tk * a.kk * 1.7 + a.p2).sin());
                let (tx, ty) = (rx + sg + wob * a.nx, ry + wob * a.ny + sg.abs() * 0.25);
                let (x, y) = (self.x[i], self.y[i]);
                let (mut vx, mut vy) = ((x - self.px[i]) * damp, (y - self.py[i]) * damp);
                let ks = lerp(70.0, 10.0, tk) * dt2;
                vx += (tx - x) * ks;
                vy += (ty - y) * ks;
                if a.wc > 0.0 {
                    for f in self.fishes.iter() {
                        let wake_r = 0.55 * f.l;
                        let mut dm = 1e9f32;
                        for q in 0..ND {
                            let (ex, ey) = (x - f.dx[q], y - f.dy[q]);
                            let d = ex * ex + ey * ey;
                            if d < dm {
                                dm = d;
                            }
                        }
                        dm = dm.sqrt();
                        if dm < wake_r {
                            let wk = 1.0 - dm / wake_r;
                            vx += f.vx * dt * wk * wk * 0.8 * a.wc;
                            vy += f.vy * dt * wk * wk * 0.8 * a.wc;
                        }
                    }
                }
                self.px[i] = x;
                self.py[i] = y;
                self.x[i] = x + vx;
                self.y[i] = y + vy;
            }
            for _ in 0..2 {
                if a.wc > 0.0 {
                    for k in 2..NN {
                        let i = b + k;
                        for fq in 0..nf {
                            let f = &self.fishes[fq];
                            for q in 0..ND {
                                let (ex, ey) = (self.x[i] - f.dx[q], self.y[i] - f.dy[q]);
                                let rr = f.dr[q] + a.r * 0.6;
                                let d2 = ex * ex + ey * ey;
                                if d2 < rr * rr {
                                    let d = d2.sqrt().max(1e-6);
                                    let p = (rr - d) / d * 0.55 * a.wc;
                                    self.x[i] += ex * p;
                                    self.y[i] += ey * p;
                                }
                            }
                        }
                    }
                }
                for k in 1..NN {
                    let i = b + k;
                    let j = i - 1;
                    let (ex, ey) = (self.x[i] - self.x[j], self.y[i] - self.y[j]);
                    let d = (ex * ex + ey * ey).sqrt().max(1e-6);
                    let corr = (d - a.seg) / d;
                    let (wj, wi) = if k == 1 { (0.0, 1.0) } else { (0.4, 0.6) };
                    self.x[j] += ex * corr * wj;
                    self.y[j] += ey * corr * wj;
                    self.x[i] -= ex * corr * wi;
                    self.y[i] -= ey * corr * wi;
                }
            }
        }
    }

    fn step_drift(&mut self, dt: f32) {
        let sv = wrap(self.t, self.surge_w as f64).cos() * 0.02 * (self.surge_amp / 0.11);
        let w = self.w;
        for p in self.snow.iter_mut() {
            p.x += (p.vx + sv * (0.4 + p.k)) * dt;
            p.y += (0.004 + 0.008 * p.k) * dt;
            if p.y > 1.0 {
                p.y = 0.0;
                p.x = self.rng.next() * w;
            }
            if p.x < 0.0 {
                p.x += w;
            } else if p.x > w {
                p.x -= w;
            }
        }
        for q in self.bubbles.iter_mut() {
            q.life += dt;
            q.y += q.vy * dt;
            q.x += (q.ph + q.life * 5.0).sin() * 0.012 * dt;
        }
        self.bubbles.retain(|q| q.y >= -0.02 && q.life <= 12.0);
        if self.lure.on {
            self.lure.y = (self.lure.y + 0.012 * dt).min(0.8);
            self.lure.life += dt;
            if self.lure.life > 14.0 {
                self.lure.on = false;
            }
        }
    }

    pub fn step(&mut self, dt: f32) {
        let dt = clamp(dt, 0.0, 0.05);
        self.t += dt as f64;
        for fi in 0..self.fishes.len() {
            self.step_fish(fi, dt);
        }
        self.step_arms(dt);
        self.step_drift(dt);
    }

    fn draw_backdrop(&mut self) {
        self.cells.copy_from_slice(&self.still);
        let (p1, p2) = (wrap(self.t, 0.21), wrap(self.t, 0.13));
        for q in 0..self.ray_idx.len() {
            // light shafts, slanting with the key light
            let u = self.ray_u[q];
            let v = ((u * 9.0 + p1).sin() * 0.55 + (u * 23.0 - p2 + 1.7).sin() * 0.45) * self.ray_f[q];
            if v < 0.2 {
                continue;
            }
            let b = (v - 0.2) * 1.3;
            put(&mut self.cells, self.ray_idx[q] as usize, G_BCK, 8.0 + 26.0 * b, 16.0 + 46.0 * b, 30.0 + 84.0 * b);
        }
        let (cols, rows) = (self.cols as i32, self.rows as i32);
        for p in self.snow.iter() {
            let (ci, cj) = ((p.x / self.cw) as i32, (p.y / self.ch) as i32);
            if ci < 0 || ci >= cols || cj < 0 || cj >= rows {
                continue;
            }
            let tw = 0.5 + 0.5 * (wrap(self.t, (0.7 + p.k) as f64) + p.ph).sin();
            let gl = if tw > 0.93 {
                b'*'
            } else if tw > 0.8 {
                b'+'
            } else if p.k > 0.6 {
                b'\''
            } else {
                b'.'
            };
            let b = 0.35 + 0.65 * tw;
            put(&mut self.cells, (cj * cols + ci) as usize, gl - 32, 60.0 * b, 104.0 * b, 150.0 * b);
        }
    }

    fn draw_arm(&mut self, ai: usize) {
        let a = &self.arms[ai];
        self.stamp_id = self.stamp_id.wrapping_add(1);
        if self.stamp_id == 0 {
            self.hits.iter_mut().for_each(|h| h.stamp = 0);
            self.stamp_id = 1;
        }
        let (id, frame) = (self.stamp_id, self.frame);
        let (cols, rows, cw, ch) = (self.cols, self.rows, self.cw, self.ch);
        let b = a.b;
        let mut n = 0usize;
        for k in 0..NN - 1 {
            let (ax, ay, bx, by) = (self.x[b + k], self.y[b + k], self.x[b + k + 1], self.y[b + k + 1]);
            let t0 = k as f32 / (NN - 1) as f32;
            let dtt = 1.0 / (NN - 1) as f32;
            let rm = a.r * 1.3;
            let ra = a.r * self.tip_r[k];
            let rb = a.r * self.tip_r[k + 1] - ra;
            let i0 = (((ax.min(bx) - rm) / cw).floor() as i32).max(0);
            let i1 = (((ax.max(bx) + rm) / cw).floor() as i32).min(cols as i32 - 1);
            let j0 = (((ay.min(by) - rm) / ch).floor() as i32).max(0);
            let j1 = (((ay.max(by) + rm) / ch).floor() as i32).min(rows as i32 - 1);
            let (dx, dy) = (bx - ax, by - ay);
            let inv = 1.0 / (dx * dx + dy * dy + 1e-12);
            for j in j0..=j1 {
                let wy = (j as f32 + 0.5) * ch;
                for i in i0..=i1 {
                    let wx = (i as f32 + 0.5) * cw;
                    let tau = clamp(((wx - ax) * dx + (wy - ay) * dy) * inv, 0.0, 1.0);
                    let (vx, vy) = (wx - (ax + dx * tau), wy - (ay + dy * tau));
                    let rad = ra + rb * tau;
                    let (d2, r2) = (vx * vx + vy * vy, rad * rad);
                    if d2 > r2 {
                        continue;
                    }
                    let e2 = d2 / r2;
                    let idx = j as usize * cols + i as usize;
                    // SAFETY: i and j are clamped to the grid, so idx < cols * rows, the length of every
                    // scratch buffer; n counts distinct cells, so it stays below that length too.
                    unsafe {
                        let h = self.hits.get_unchecked_mut(idx);
                        if h.cover == frame {
                            continue;
                        }
                        if h.stamp != id {
                            h.stamp = id;
                            *self.touched.get_unchecked_mut(n) = idx as u32;
                            n += 1;
                        } else if e2 >= h.e {
                            continue;
                        }
                        h.e = e2;
                        h.t = t0 + dtt * tau;
                        h.rad = rad;
                        h.vx = vx;
                        h.vy = vy;
                    }
                }
            }
        }
        let dim_f = a.dim;
        let back = 1.0 - dim_f;
        for q in 0..n {
            let idx = self.touched[q] as usize;
            let h = &mut self.hits[idx];
            h.cover = frame;
            let (e2, tt, rad) = (h.e, h.t, h.rad);
            let d = e2.sqrt() * rad;
            let id1 = if d > 1e-6 { 1.0 / d } else { 0.0 };
            let (ux, uy) = (h.vx * id1, h.vy * id1);
            let light = -(ux * 0.55 + uy * 0.83);
            let shade = (0.6 + 0.4 * (1.0 - e2).max(0.0).sqrt()) * (0.82 + 0.18 * light);
            let fade = self.fade_row[idx / cols];
            let mut bb = (0.07 + 0.93 * tt * (0.78 + 0.22 * tt)) * shade * fade;
            let ext = ux.abs() * cw + uy.abs() * ch;
            let glyph = if rad - d < ext * 0.85 && rad > ext * 1.2 {
                bb *= 0.95 + 0.35 * light;
                stroke(-uy, ux)
            } else {
                let li = (bb * (0.55 + 0.45 * dim_f) * ARM.len() as f32 * 1.08).max(0.0) as usize;
                ARM[li.min(ARM.len() - 1)] - 32
            };
            let _ = bb;
            let (mut r, mut g, mut bl);
            if tt < 0.4 {
                let u = tt / 0.4;
                r = lerp(20.0, 40.0, u);
                g = lerp(44.0, 110.0, u);
                bl = lerp(66.0, 128.0, u);
            } else if tt < 0.75 {
                let u = (tt - 0.4) / 0.35;
                r = lerp(40.0, 112.0, u);
                g = lerp(110.0, 196.0, u);
                bl = lerp(128.0, 190.0, u);
            } else {
                let u = (tt - 0.75) / 0.25;
                r = lerp(112.0, 236.0 + 19.0 * a.blush, u);
                g = lerp(196.0, 250.0 - 54.0 * a.blush, u);
                bl = lerp(190.0, 238.0 - 10.0 * a.blush, u);
            }
            let m = (0.4 + 0.6 * shade) * fade * dim_f;
            let lum = (r + g + bl) / 3.0;
            r = lerp(r, lum * 0.62, back * 0.6) * m;
            g = lerp(g, lum * 0.72, back * 0.6) * m;
            bl = lerp(bl, lum * 1.3, back * 0.6) * m;
            put(&mut self.cells, idx, glyph, clamp(r, 12.0, 255.0), clamp(g, 20.0, 255.0), clamp(bl, 32.0, 255.0));
        }
    }

    fn draw_fish(&mut self, fi: usize) {
        let f = &self.fishes[fi];
        let prof = &self.prof;
        let frame = self.frame;
        let pal = if self.accent >= 4 { fi as u32 % 3 } else { self.accent };
        let hits = &mut self.hits;
        let cells = &mut self.cells;
        let (cols, rows, cw, ch) = (self.cols, self.rows, self.cw, self.ch);
        let l = f.l;
        let nsm = NS - 1;
        let (mut x0, mut x1, mut y0, mut y1) = (1e9f32, -1e9f32, 1e9f32, -1e9f32);
        for k in 0..NS {
            x0 = x0.min(f.sx[k]);
            x1 = x1.max(f.sx[k]);
            y0 = y0.min(f.sy[k]);
            y1 = y1.max(f.sy[k]);
        }
        let pad = 0.34 * l;
        let far2 = 0.33 * l * 0.33 * l;
        let inv_l = 1.0 / l;
        let fore = f.fore;
        let i0 = (((x0 - pad) / cw).floor() as i32).max(0);
        let i1 = (((x1 + pad) / cw).floor() as i32).min(cols as i32 - 1);
        let j0 = (((y0 - pad) / ch).floor() as i32).max(0);
        let j1 = (((y1 + pad) / ch).floor() as i32).min(rows as i32 - 1);
        let (t1x, t1y, n1x, n1y, p1x, p1y) = (f.tgx[nsm], f.tgy[nsm], f.nx[nsm], f.ny[nsm], f.sx[nsm], f.sy[nsm]);
        let tail_fore = (0.8 * (f.phase - 5.2).sin()).cos();
        let pect_a = -0.5 + 0.42 * f.pect.sin();
        let (hi_x, hi_y) = (f.eye_x - 0.012 * l, f.eye_y - 0.012 * l);
        let (axx, axy) = (f.sx[nsm] - f.sx[0], f.sy[nsm] - f.sy[0]);
        let axi = 1.0 / (axx * axx + axy * axy + 1e-12);
        let reach2 = 0.42 * l * 0.42 * l;
        let (c1, c2) = (wrap(self.t, 1.7), wrap(self.t, 1.1));
        for j in j0..=j1 {
            let wy = (j as f32 + 0.5) * ch;
            let crow = c1 + 2.5 * (wy * 34.0 - c2).sin();
            for i in i0..=i1 {
                let wx = (i as f32 + 0.5) * cw;
                let idx = j as usize * cols + i as usize;
                if hits[idx].cover == frame {
                    continue;
                }

                // tail fan, in the frame of the last spine point
                let (rx, ry) = (wx - p1x, wy - p1y);
                let ta = (rx * t1x + ry * t1y) * inv_l / fore;
                if ta > 0.0 {
                    let tb = (rx * n1x + ry * n1y) * inv_l;
                    let oa = ta + 0.095;
                    let rho = (oa * oa + tb * tb).sqrt();
                    let q = tb.atan2(oa) / 0.56;
                    if q > -1.0 && q < 1.0 {
                        let rmax = 0.095 + 0.205 * tail_fore * (1.0 - 0.2 * q * q);
                        if rho < rmax {
                            let (cth, sth) = (oa / rho, tb / rho);
                            let gl = stroke(cth * fore * t1x + sth * n1x, cth * fore * t1y + sth * n1y);
                            if rmax - rho < 0.03 {
                                paint(cells, hits, frame, pal, idx, gl, 60.0, 46.0, 100.0);
                            } else {
                                let st = if (((q + 1.0) * 9.0) as i32) & 1 == 1 { 1.0 } else { 0.8 };
                                let v = (0.72 + 0.28 * (1.0 - rho / rmax)) * st;
                                paint(cells, hits, frame, pal, idx, gl, 250.0 * v, 112.0 * v, 20.0 * v);
                            }
                            continue;
                        }
                    }
                }

                // one cheap reject against the body axis, then the nearest point on the spine
                let ua = clamp(((wx - f.sx[0]) * axx + (wy - f.sy[0]) * axy) * axi, 0.0, 1.0);
                let (qx, qy) = (wx - (f.sx[0] + axx * ua), wy - (f.sy[0] + axy * ua));
                if qx * qx + qy * qy > reach2 {
                    continue;
                }
                let (mut best, mut bk, mut bt, mut bvx, mut bvy) = (1e9f32, 0usize, 0.0f32, 0.0f32, 0.0f32);
                for k in 0..nsm {
                    let (ax, ay) = (f.sx[k], f.sy[k]);
                    let tau = clamp(((wx - ax) * f.sdx[k] + (wy - ay) * f.sdy[k]) * f.sinv[k], 0.0, 1.0);
                    let (vx, vy) = (wx - (ax + f.sdx[k] * tau), wy - (ay + f.sdy[k] * tau));
                    let d2 = vx * vx + vy * vy;
                    if d2 < best {
                        best = d2;
                        bk = k;
                        bt = tau;
                        bvx = vx;
                        bvy = vy;
                    }
                }
                if best > far2 {
                    continue;
                }
                let s = (bk as f32 + bt) / nsm as f32;
                let tx = f.tgx[bk] + (f.tgx[bk + 1] - f.tgx[bk]) * bt;
                let ty = f.tgy[bk] + (f.tgy[bk + 1] - f.tgy[bk]) * bt;
                let nx = f.nx[bk] + (f.nx[bk + 1] - f.nx[bk]) * bt;
                let ny = f.ny[bk] + (f.ny[bk + 1] - f.ny[bk]) * bt;
                let dist = best.sqrt() * inv_l;
                let n = if bvx * nx + bvy * ny >= 0.0 { dist } else { -dist };
                let h = Profiles::at(&prof.body, s);

                // eye
                let (ex, ey) = (wx - f.eye_x, wy - f.eye_y);
                let de = (ex * ex + ey * ey).sqrt() * inv_l;
                if de < 0.041 && dist <= h {
                    if (wx - hi_x).abs() < cw * 0.5 && (wy - hi_y).abs() < ch * 0.5 {
                        paint(cells, hits, frame, pal, idx, b'*' - 32, 255.0, 255.0, 255.0);
                    } else if de < 0.024 {
                        paint(cells, hits, frame, pal, idx, b'@' - 32, 44.0, 46.0, 84.0);
                    } else {
                        paint(cells, hits, frame, pal, idx, b'O' - 32, 255.0, 232.0, 160.0);
                    }
                    continue;
                }
                // mouth
                if s > 0.004 && s < 0.06 && dist <= h && (n + 0.022 + s * 0.22).abs() < 0.008 {
                    paint(cells, hits, frame, pal, idx, G_DASH, 70.0, 40.0, 60.0);
                    continue;
                }

                // pectoral fin, fanning over the flank
                if s > 0.02 && s < 0.98 {
                    let (fx, fy) = (s - 0.31, n + 0.07);
                    let r = (fx * fx + fy * fy).sqrt();
                    if r < 0.18 && r > 0.012 {
                        let dq = (fy.atan2(fx) - pect_a) / 0.6;
                        if dq > -1.0 && dq < 1.0 {
                            let rr = 0.172 * (1.0 - 0.25 * dq * dq);
                            if r < rr {
                                let gl = stroke(fx / r * fore * tx + fy / r * nx, fx / r * fore * ty + fy / r * ny);
                                if rr - r < 0.02 {
                                    paint(cells, hits, frame, pal, idx, gl, 74.0, 52.0, 108.0);
                                } else {
                                    let v = 0.78 + 0.22 * ((((dq + 1.0) * 6.0) as i32) & 1) as f32;
                                    paint(cells, hits, frame, pal, idx, gl, 255.0 * v, 216.0 * v, 136.0 * v);
                                }
                                continue;
                            }
                        }
                    }
                }

                if dist <= h {
                    // body
                    let q = n / h;
                    let q2 = q * q;
                    let d1 = (s - (0.205 + 0.035 * q2)).abs() - 0.040;
                    let d2 = (s - (0.515 - 0.045 * (1.0 - q2))).abs() - 0.047;
                    let d3 = (s - 0.905).abs() - 0.030;
                    let dm = d1.min(d2).min(d3);
                    let caust = 0.5 + 0.5 * (wx * 52.0 + crow + s * 9.0).sin();
                    let light = 0.5 + 0.5 * q;
                    let lum = clamp(0.14 + 0.46 * light + 0.22 * (1.0 - q2).max(0.0).sqrt() + 0.26 * caust * (0.35 + 0.65 * light), 0.0, 0.999);
                    if dm > -0.007 && dm < 0.013 {
                        paint(cells, hits, frame, pal, idx, stroke(nx, ny), 56.0, 42.0, 92.0);
                    } else if dm <= -0.007 {
                        paint(cells, hits, frame, pal, idx, BAND[(lum * BAND.len() as f32) as usize] - 32, lerp(118.0, 255.0, lum), lerp(128.0, 252.0, lum), lerp(170.0, 244.0, lum));
                    } else {
                        let gl = SCALE[(lum * SCALE.len() as f32) as usize] - 32;
                        if lum < 0.5 {
                            let u = lum * 2.0;
                            paint(cells, hits, frame, pal, idx, gl, lerp(196.0, 255.0, u), lerp(60.0, 118.0, u), lerp(14.0, 20.0, u));
                        } else {
                            let u = lum * 2.0 - 1.0;
                            paint(cells, hits, frame, pal, idx, gl, 255.0, lerp(118.0, 158.0, u), lerp(20.0, 48.0, u));
                        }
                    }
                    continue;
                }

                // median fins
                let o = dist - h;
                if n > 0.0 {
                    let hd = Profiles::at(&prof.dorsal, s);
                    if o < hd {
                        let gl = stroke(nx * 0.85 + tx * 0.55 * fore, ny * 0.85 + ty * 0.55 * fore);
                        if hd - o < 0.017 {
                            paint(cells, hits, frame, pal, idx, gl, 70.0, 52.0, 112.0);
                        } else {
                            let v = 0.70 + 0.26 * (((s * 46.0) as i32) & 1) as f32;
                            paint(cells, hits, frame, pal, idx, gl, 244.0 * v, 96.0 * v, 16.0 * v);
                        }
                    }
                } else {
                    let ha = Profiles::at(&prof.anal, s);
                    if o < ha {
                        let gl = stroke(-nx * 0.8 + tx * 0.6 * fore, -ny * 0.8 + ty * 0.6 * fore);
                        if ha - o < 0.02 {
                            paint(cells, hits, frame, pal, idx, gl, 60.0, 46.0, 100.0);
                        } else {
                            let v = 0.7 + 0.24 * (((s * 46.0) as i32) & 1) as f32;
                            paint(cells, hits, frame, pal, idx, gl, 240.0 * v, 100.0 * v, 18.0 * v);
                        }
                    } else if s > 0.3 && s < 0.6 && o < 0.11 {
                        let sp = s - 0.33 - o * 0.9;
                        if sp > 0.0 && sp < 0.09 * (1.0 - o / 0.11) {
                            let gl = stroke(-nx * 0.6 + tx * 0.8 * fore, -ny * 0.6 + ty * 0.8 * fore);
                            if o > 0.085 || sp < 0.012 {
                                paint(cells, hits, frame, pal, idx, gl, 60.0, 46.0, 100.0);
                            } else {
                                paint(cells, hits, frame, pal, idx, gl, 236.0, 98.0, 18.0);
                            }
                        }
                    }
                }
            }
        }
    }

    fn draw_floaters(&mut self) {
        let (cols, rows) = (self.cols as i32, self.rows as i32);
        for q in self.bubbles.iter() {
            let (ci, cj) = ((q.x / self.cw).floor() as i32, (q.y / self.ch).floor() as i32);
            if ci < 0 || ci >= cols || cj < 0 || cj >= rows {
                continue;
            }
            let g = if q.life < 0.25 {
                b'.'
            } else if q.size > 0.66 {
                b'O'
            } else if q.size > 0.3 {
                b'o'
            } else {
                b'.'
            };
            let b = clamp(1.1 - q.life * 0.08, 0.4, 1.0);
            put(&mut self.cells, (cj * cols + ci) as usize, g - 32, 168.0 * b, 222.0 * b, 244.0 * b);
        }
        if self.lure.on {
            let (ci, cj) = ((self.lure.x / self.cw).floor() as i32, (self.lure.y / self.ch).floor() as i32);
            if ci >= 0 && ci < cols && cj >= 0 && cj < rows {
                let b = 0.75 + 0.25 * wrap(self.t, 9.0).sin();
                put(&mut self.cells, (cj * cols + ci) as usize, b'*' - 32, 255.0 * b, 214.0 * b, 112.0 * b);
            }
        }
    }

    pub fn render(&mut self) {
        self.draw_backdrop();
        self.frame = self.frame.wrapping_add(1);
        if self.frame == 0 {
            self.hits.iter_mut().for_each(|h| h.cover = 0);
            self.frame = 1;
        }
        // Front to back: near arms, then the fish (dominant one nearest), then the far arms.
        // Every layer is opaque, so a cell painted once is finished for this frame.
        for q in (self.front_start..self.order.len()).rev() {
            self.draw_arm(self.order[q]);
        }
        for fi in 0..self.fishes.len() {
            self.draw_fish(fi);
        }
        for q in (0..self.front_start).rev() {
            self.draw_arm(self.order[q]);
        }
        self.draw_floaters();
        self.glyphs = self.cells.chunks_exact(4).filter(|c| c[3] != 0).count() as u32;
    }

    pub fn lure(&mut self, x: f32, y: f32) {
        let (lx, ly) = (clamp(x, 0.03 * self.w, 0.97 * self.w), clamp(y, 0.12, 0.76));
        let mut best = (0usize, 1e9f32);
        for (i, f) in self.fishes.iter().enumerate() {
            let d = (f.x - lx) * (f.x - lx) + (f.y - ly) * (f.y - ly);
            if d < best.1 {
                best = (i, d);
            }
        }
        self.lure = Lure { on: true, x: lx, y: ly, life: 0.0, owner: best.0 };
    }

    pub fn cells(&self) -> &[u8] {
        &self.cells
    }
    pub fn stat(&self, i: u32) -> f32 {
        let f = &self.fishes[0];
        match i {
            0 => self.w,
            1 => f.hz,
            2 => f.speed / f.l,
            3 => self.arms.len() as f32,
            4 => self.fishes.len() as f32,
            5 => self.glyphs as f32,
            6 => self.t as f32,
            7 => f.x,
            8 => f.y,
            9 => f.c,
            _ => 0.0,
        }
    }
    pub fn set(&mut self, param: u32, v: f32) {
        if param == 0 && v.is_finite() {
            self.surge_amp = 0.11 * clamp(v, 0.0, 3.0);
        }
        if param == 1 && v.is_finite() {
            self.accent = clamp(v, 0.0, 4.0) as u32;
        }
    }
    pub fn finite(&self) -> bool {
        self.fishes.iter().all(|f| (f.x + f.y + f.pitch + f.phase + f.vx + f.vy).is_finite()) && self.x.iter().chain(self.y.iter()).all(|v| v.is_finite())
    }
    pub fn dome(&self) -> (f32, f32, f32) {
        (self.dome_by, self.dome_rx, self.dome_ry)
    }
}

// ---------- scenes ----------

/// What the host needs from a scene. Stats: 0 world width, 1 headline figure, 3 and 4 scene counts,
/// 5 glyphs drawn, 6 time. Settings: 0 motion multiplier, 1 colour family; the studio adds
/// 2 exposure in stops and 3 contrast.
pub trait Stage {
    fn step(&mut self, dt: f32);
    fn render(&mut self);
    fn cells(&self) -> &[u8];
    /// Eight bytes a cell, for scenes that publish what they measured inside each one. Empty unless asked for.
    fn probe(&self) -> &[u8] {
        &[]
    }
    fn lure(&mut self, x: f32, y: f32);
    fn stat(&self, i: u32) -> f32;
    fn set(&mut self, param: u32, v: f32);
    fn finite(&self) -> bool;
}

impl Stage for World {
    fn step(&mut self, dt: f32) {
        World::step(self, dt)
    }
    fn render(&mut self) {
        World::render(self)
    }
    fn cells(&self) -> &[u8] {
        World::cells(self)
    }
    fn lure(&mut self, x: f32, y: f32) {
        World::lure(self, x, y)
    }
    fn stat(&self, i: u32) -> f32 {
        World::stat(self, i)
    }
    fn set(&mut self, param: u32, v: f32) {
        World::set(self, param, v)
    }
    fn finite(&self) -> bool {
        World::finite(self)
    }
}

/// Scene ids: 0 reef, 1 jellyfish, 2 tree, 3 rain, 4 fire, 5 galaxy, 6 synth, 7 sculpt, 8 studio.
/// `a` and `b` are the scene's two options. The studio draws the picture last handed to `image_alloc`.
pub fn make(scene: u32, cols: usize, rows: usize, aspect: f32, seed: u32, a: f32, b: f32) -> Box<dyn Stage> {
    make_with(scene, cols, rows, aspect, seed, a, b, &[], 0, 0)
}

#[allow(clippy::too_many_arguments)]
pub fn make_with(scene: u32, cols: usize, rows: usize, aspect: f32, seed: u32, a: f32, b: f32, image: &[u8], iw: usize, ih: usize) -> Box<dyn Stage> {
    let (cols, rows) = (cols.clamp(8, 1024), rows.clamp(8, 1024));
    let (a, b) = (if a.is_finite() { a } else { 1.0 }, if b.is_finite() { b } else { 1.0 });
    match scene {
        1 => Box::new(jelly::Jelly::new(cols, rows, aspect, seed, a, b)),
        2 => Box::new(tree::Tree::new(cols, rows, aspect, seed, a, b)),
        3 => Box::new(rain::Rain::new(cols, rows, aspect, seed, a, b)),
        4 => Box::new(fire::Fire::new(cols, rows, aspect, seed, a, b)),
        5 => Box::new(galaxy::Galaxy::new(cols, rows, aspect, seed, a, b)),
        6 => Box::new(synth::Synth::new(cols, rows, aspect, seed, a, b)),
        7 => Box::new(sculpt::Sculpt::new(cols, rows, aspect, seed, a, b)),
        8 => Box::new(photo::Photo::new(cols, rows, aspect, seed, a, b, image, iw, ih)),
        _ => Box::new(World::new(cols, rows, aspect, seed, a.max(1.0) as usize, b)),
    }
}

// ---------- C ABI for the WebAssembly host ----------

static mut STAGE: *mut Box<dyn Stage> = std::ptr::null_mut();
static mut IMAGE: Vec<u8> = Vec::new();
static mut IMAGE_W: usize = 0;
static mut IMAGE_H: usize = 0;

/// Reserve room for an RGBA picture of `w` by `h` pixels and return where to write it.
/// The studio scene (id 8) reads it at the next `stage_init`. Each side is capped at 2048.
#[no_mangle]
pub extern "C" fn image_alloc(w: u32, h: u32) -> *mut u8 {
    let (w, h) = ((w as usize).min(2048), (h as usize).min(2048));
    unsafe {
        let img = &mut *std::ptr::addr_of_mut!(IMAGE);
        if img.len() != w * h * 4 {
            img.clear();
            img.resize(w * h * 4, 0);
        }
        IMAGE_W = w;
        IMAGE_H = h;
        img.as_mut_ptr()
    }
}

pub(crate) fn image_now() -> (&'static [u8], usize, usize) {
    unsafe { ((*std::ptr::addr_of!(IMAGE)).as_slice(), IMAGE_W, IMAGE_H) }
}
static mut SHAPE: [u8; 4096] = [0; 4096];

/// Where the host writes the glyph-shape table: 4096 glyph codes (ASCII minus 32, 0 for none), one
/// for every pattern of six tones at four levels each, two across and three down, first tone in the low bits.
#[no_mangle]
pub extern "C" fn shape_alloc() -> *mut u8 {
    std::ptr::addr_of_mut!(SHAPE) as *mut u8
}
static mut VECS: [f32; 570] = [0.0; 570];

/// Where the host writes the ink of every glyph in its font: 95 glyphs (ASCII minus 32), six numbers each,
/// the share of ink in the cell's two columns by three rows, scaled so the fullest part of the fullest glyph is 1.
#[no_mangle]
pub extern "C" fn vecs_alloc() -> *mut f32 {
    std::ptr::addr_of_mut!(VECS) as *mut f32
}
pub(crate) fn glyph_vecs() -> [f32; 570] {
    unsafe { *std::ptr::addr_of!(VECS) }
}
pub(crate) fn shape_table() -> [u8; 4096] {
    unsafe { *std::ptr::addr_of!(SHAPE) }
}

fn stage() -> Option<&'static mut Box<dyn Stage>> {
    unsafe { STAGE.as_mut() }
}

#[no_mangle]
pub extern "C" fn stage_init(scene: u32, cols: u32, rows: u32, aspect: f32, seed: u32, a: f32, b: f32) {
    unsafe {
        if !STAGE.is_null() {
            drop(Box::from_raw(STAGE));
            STAGE = std::ptr::null_mut();
        }
        let img = &*std::ptr::addr_of!(IMAGE);
        STAGE = Box::into_raw(Box::new(make_with(scene, cols as usize, rows as usize, aspect, seed, a, b, img, IMAGE_W, IMAGE_H)));
    }
}
#[no_mangle]
pub extern "C" fn reef_init(cols: u32, rows: u32, aspect: f32, seed: u32, fish: u32, arm_scale: f32) {
    stage_init(0, cols, rows, aspect, seed, fish as f32, arm_scale);
}
#[no_mangle]
pub extern "C" fn reef_step(dt: f32) {
    if let Some(s) = stage() {
        s.step(dt);
    }
}
#[no_mangle]
pub extern "C" fn reef_render() {
    if let Some(s) = stage() {
        s.render();
    }
}
#[no_mangle]
pub extern "C" fn reef_cells() -> *const u8 {
    stage().map_or(std::ptr::null(), |s| s.cells().as_ptr())
}
#[no_mangle]
pub extern "C" fn reef_lure(x: f32, y: f32) {
    if let Some(s) = stage() {
        s.lure(x, y);
    }
}
/// The studio's per-cell measurements after a render, or null when they are not being kept (see setting 6):
/// six tones (0 to 255, two across and three down) then 1 where the cell has structure, then a spare byte.
#[no_mangle]
pub extern "C" fn reef_probe() -> *const u8 {
    stage().map_or(std::ptr::null(), |s| if s.probe().is_empty() { std::ptr::null() } else { s.probe().as_ptr() })
}
#[no_mangle]
pub extern "C" fn reef_stat(i: u32) -> f32 {
    stage().map_or(0.0, |s| s.stat(i))
}
#[no_mangle]
pub extern "C" fn reef_set(param: u32, v: f32) {
    if let Some(s) = stage() {
        s.set(param, v);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lcg(s: &mut u32) -> f32 {
        *s = s.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        *s as f32 / 4_294_967_296.0
    }

    #[test]
    fn soak_stays_finite_and_ascii() {
        for &(c, r, a, nf, sc) in &[(146usize, 137usize, 0.609f32, 1usize, 1.0f32), (146, 137, 0.609, 2, 1.0), (284, 79, 2.0, 3, 1.6), (234, 213, 0.61, 3, 1.6), (24, 16, 0.8, 2, 0.6)] {
            let mut w = World::new(c, r, a, 7, nf, sc);
            let mut s = 12345u32;
            for i in 0..60 * 240 {
                if i % 400 == 0 {
                    let (x, y) = (lcg(&mut s) * a, lcg(&mut s));
                    w.lure(x, y);
                }
                if i == 5000 {
                    w.set(0, 2.0);
                }
                w.step(1.0 / 60.0);
                if i % 7 == 0 {
                    w.render();
                }
                assert!(w.finite(), "non-finite state at step {i} for {c}x{r}");
            }
            w.render();
            assert!(w.cells().chunks_exact(4).all(|p| p[3] < 95), "glyph outside printable ASCII");
            assert!(w.glyphs > 100, "scene went empty");
            for f in &w.fishes {
                assert!(f.x > -0.3 * a && f.x < 1.3 * a && f.y > 0.1 && f.y < 0.8, "fish left the tank");
            }
        }
    }

    #[test]
    fn fish_stay_apart() {
        let mut w = World::new(146, 137, 0.609, 7, 2, 1.0);
        let mut close = 0;
        for _ in 0..60 * 120 {
            w.step(1.0 / 60.0);
            let (a, b) = (&w.fishes[0], &w.fishes[1]);
            if (a.x - b.x).abs() < 0.2 * (a.l + b.l) && (a.y - b.y).abs() < 0.1 * (a.l + b.l) {
                close += 1;
            }
        }
        assert!(close < 60 * 120 / 10, "fish overlapped for {close} steps");
    }

    #[test]
    fn every_scene_soaks_clean() {
        // scene, grid, aspect, option a, option b
        for &(scene, c, r, a, pa, pb) in &[
            (1u32, 146usize, 137usize, 0.609f32, 3.0f32, 1.0f32),
            (1, 284, 79, 2.0, 5.0, 1.8),
            (1, 24, 16, 0.8, 1.0, 0.6),
            (2, 146, 137, 0.609, 2.0, 1.0),
            (2, 284, 79, 2.0, 0.0, 2.4),
            (2, 24, 16, 0.8, 1.0, 0.4),
            (3, 146, 137, 0.609, 1.0, 1.0),
            (3, 284, 79, 2.0, 2.4, 2.0),
            (3, 24, 16, 0.8, 0.4, 0.0),
            (4, 146, 137, 0.609, 1.0, 1.0),
            (4, 284, 79, 2.0, 1.5, 2.4),
            (4, 24, 16, 0.8, 0.7, 0.4),
            (5, 146, 137, 0.609, 2.0, 1.0),
            (5, 284, 79, 2.0, 5.0, 2.0),
            (5, 24, 16, 0.8, 3.0, 0.5),
            (6, 146, 137, 0.609, 0.0, 1.0),
            (6, 284, 79, 2.0, 2.0, 2.0),
            (6, 24, 16, 0.8, 1.0, 0.0),
            (7, 146, 137, 0.609, 0.0, 1.0),
            (7, 284, 79, 2.0, 2.0, 2.0),
            (7, 100, 90, 0.7, 1.0, 0.0),
            (7, 100, 90, 0.7, 3.0, 1.0),
            (7, 24, 16, 0.8, 4.0, 1.0),
            (8, 146, 137, 0.609, 1.0, 1.0),
            (8, 284, 79, 2.0, 2.0, 2.0),
            (8, 100, 90, 0.7, 3.0, 0.0),
            (8, 24, 16, 0.8, 4.0, 1.0),
        ] {
            let mut st = make(scene, c, r, a, 7, pa, pb);
            let mut s = 4242u32;
            for i in 0..60 * 150 {
                if i % 300 == 0 {
                    let (x, y) = (lcg(&mut s) * a, lcg(&mut s));
                    st.lure(x, y);
                }
                if i == 3000 {
                    st.set(0, 2.0);
                }
                if i == 6000 {
                    st.set(0, 0.0);
                }
                if i % 1500 == 0 {
                    st.set(1, (i / 1500 % 5) as f32);
                }
                st.step(1.0 / 60.0);
                if i % 5 == 0 {
                    st.render();
                }
                assert!(st.finite(), "scene {scene} went non-finite at step {i} on {c}x{r}");
            }
            st.render();
            assert_eq!(st.cells().len(), c * r * 4);
            assert!(st.cells().chunks_exact(4).all(|p| p[3] < 95), "scene {scene}: glyph outside printable ASCII");
            assert!(st.stat(5) > 40.0, "scene {scene} went empty on {c}x{r}");
            assert!(st.stat(1).is_finite());
        }
    }

    #[test]
    fn studio_draws_the_picture_it_is_given() {
        // left half white, right half black, with a red square in the corner
        let (iw, ih) = (120usize, 160usize);
        let mut img = vec![0u8; iw * ih * 4];
        for y in 0..ih {
            for x in 0..iw {
                let o = (y * iw + x) * 4;
                let v = if x < iw / 2 - 1 { 255 } else { 0 }; // the edge falls inside cell 29, not between cells
                let red = x < 20 && y < 20;
                img[o] = if red { 255 } else { v };
                img[o + 1] = if red { 0 } else { v };
                img[o + 2] = if red { 0 } else { v };
                img[o + 3] = 255;
            }
        }
        let (c, r) = (60usize, 40usize);
        let mut st = make_with(8, c, r, 0.83, 7, 0.0, 0.0, &img, iw, ih);
        st.step(1.0 / 60.0);
        st.render();
        let cell = |i: usize, j: usize| {
            let o = (j * c + i) * 4;
            let p = st.cells();
            (p[o], p[o + 1], p[o + 2], p[o + 3])
        };
        assert!(cell(15, 20).3 != 0 && cell(15, 20).0 > 150, "the white half should be inked and bright");
        assert_eq!(cell(45, 20).3, 0, "the black half should stay empty");
        let (r0, g0, _, gl) = cell(3, 2);
        assert!(gl != 0 && r0 > 120 && g0 < r0 / 2, "the red corner should come out red, got {r0} {g0}");
        // invert swaps which half is inked, and a tap must not disturb finiteness
        st.set(1, 4.0);
        st.lure(0.4, 0.5);
        for _ in 0..30 {
            st.step(1.0 / 60.0);
        }
        st.set(0, 0.0);
        st.render();
        assert!(st.finite());
        assert!(st.stat(3) == iw as f32 && st.stat(4) == ih as f32);
        let ink = |st: &Box<dyn Stage>, i0: usize, i1: usize| (i0..i1).filter(|&i| st.cells()[(20 * c + i) * 4 + 3] != 0).count();
        assert!(ink(&st, 40, 58) > 14 && ink(&st, 6, 26) < 4, "invert should ink the dark half");

        // shape matching: a cell bright on its left and dark on its right should take the table's answer
        unsafe {
            let t = std::slice::from_raw_parts_mut(shape_alloc(), 4096);
            for (k, v) in t.iter_mut().enumerate() {
                let q = |n: usize| (k >> (2 * n)) & 3;
                *v = if q(0) + q(2) + q(4) >= 6 && q(1) + q(3) + q(5) <= 3 { b'|' - 32 } else { 0 };
            }
        }
        let mut st = make_with(8, c, r, 0.83, 7, 0.0, 0.0, &img, iw, ih);
        st.set(4, 1.0);
        st.step(1.0 / 60.0);
        st.render();
        let bars = (6..r - 1).filter(|&j| st.cells()[(j * c + 29) * 4 + 3] == b'|' - 32).count();
        assert!(bars == r - 7, "shape matching should put a bar where a cell is bright on its left only, got {bars} rows");
        st.set(4, 0.0);
        st.render();
        assert!(!(0..c * r).any(|q| st.cells()[q * 4 + 3] == b'|' - 32), "with shape matching off the table must not be used");

        // a see-through margin stays empty in every colour mode, inverted or not
        for y in 0..ih {
            for x in 0..iw {
                if y < 40 {
                    img[(y * iw + x) * 4 + 3] = 0;
                }
            }
        }
        for mode in [0.0f32, 4.0] {
            let mut st = make_with(8, c, r, 0.83, 7, 0.0, 1.0, &img, iw, ih);
            st.set(1, mode);
            st.step(1.0 / 60.0);
            st.render();
            let top = (0..c * 8).filter(|&q| st.cells()[q * 4 + 3] != 0).count();
            assert_eq!(top, 0, "the margin was inked in colour mode {mode}");
            assert!(st.stat(5) > 100.0, "the picture below the margin should still draw");
        }
    }

    #[test]
    fn jellyfish_stays_in_frame_and_answers_a_call() {
        let mut st = make(1, 146, 137, 0.609, 7, 3.0, 1.0);
        st.lure(0.15, 0.2);
        let mut best = 9.0f32;
        for _ in 0..60 * 40 {
            st.step(1.0 / 60.0);
            let (x, y) = (st.stat(7), st.stat(8));
            assert!(x > 0.0 && x < 0.609 && y > 0.05 && y < 0.85, "hero jellyfish left the frame");
            best = best.min(((x - 0.15) * (x - 0.15) + (y - 0.2) * (y - 0.2)).sqrt());
        }
        assert!(best < 0.12, "hero jellyfish never came near the call, closest {best}");
    }

    #[test]
    fn studio_publishes_cell_tones_only_when_asked() {
        let (c, r, iw, ih) = (20usize, 10usize, 40usize, 40usize);
        let mut img = vec![0u8; iw * ih * 4];
        for y in 0..ih {
            for x in 0..iw {
                let v = if x % 2 == 0 { 255 } else { 0 }; // bright left half of every cell, dark right half
                let o = (y * iw + x) * 4;
                img[o..o + 4].copy_from_slice(&[v, v, v, 255]);
            }
        }
        let mut st = make_with(8, c, r, 1.0, 7, 0.0, 0.0, &img, iw, ih);
        st.render();
        assert!(st.probe().is_empty());
        st.set(6, 1.0);
        st.render();
        let p = st.probe();
        assert_eq!(p.len(), c * r * 8);
        let mid = (5 * c + 10) * 8;
        assert!(p[mid] > 200 && p[mid + 1] < 50 && p[mid + 6] == 1, "{:?}", &p[mid..mid + 8]);
        st.set(6, 0.0);
        assert!(st.probe().is_empty());
    }

    #[test]
    fn studio_exact_fit_picks_the_nearest_glyph() {
        // every cell is bright on the left and dark on the right; glyph 'L' is given exactly that ink, so it must win
        let (c, r, iw, ih) = (20usize, 10usize, 40usize, 40usize);
        let mut img = vec![0u8; iw * ih * 4];
        for y in 0..ih {
            for x in 0..iw {
                let v = if x % 2 == 0 { 255 } else { 0 };
                let o = (y * iw + x) * 4;
                img[o..o + 4].copy_from_slice(&[v, v, v, 255]);
            }
        }
        unsafe {
            let v = std::slice::from_raw_parts_mut(vecs_alloc(), 570);
            for x in v.iter_mut() {
                *x = 0.5;
            }
            let g = (b'L' - 32) as usize * 6;
            v[g..g + 6].copy_from_slice(&[1.0, 0.0, 1.0, 0.0, 1.0, 0.0]);
        }
        let mut st = make_with(8, c, r, 1.0, 7, 0.0, 0.0, &img, iw, ih);
        st.set(7, 1.0);
        st.render();
        let cells = st.cells();
        let hits = (0..c * r).filter(|i| cells[i * 4 + 3] == b'L' - 32).count();
        assert!(hits > c * r * 8 / 10, "{} of {}", hits, c * r);
    }

    #[test]
    fn tree_needles_spell_the_name_when_asked() {
        let (c, r) = (100usize, 110usize);
        let mut st = make(2, c, r, 0.5, 7, 2.0, 1.0);
        let spelled = |st: &dyn Stage| {
            let cells = st.cells();
            (0..c * r).filter(|i| cells[i * 4 + 3] + 32 == b"rUv"[(i % c + 2 * (i / c)) % 3]).count()
        };
        st.render();
        assert!(spelled(&*st) < 200, "{}", spelled(&*st));
        st.set(2, 1.0);
        st.render();
        assert!(spelled(&*st) > 800, "{}", spelled(&*st));
        st.set(2, 0.0);
        st.render();
        assert!(spelled(&*st) < 200);
    }

    #[test]
    fn rng_and_hash_are_stable() {
        // Reference values fixed when the generator was first written, scaled by 1e6 and floored.
        // Saved seeds and layouts depend on these never changing.
        let mut r = Rng(7);
        let v: Vec<u32> = (0..4).map(|_| (r.next() * 1e6) as u32).collect();
        assert_eq!(v, vec![11_704, 61_958, 976_907, 699_028]);
        assert_eq!((hash2(3, 5) * 1e6) as u32, 94_906);
        assert_eq!((hash2(120, 77) * 1e6) as u32, 519_153);
    }
}
