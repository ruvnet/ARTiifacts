//! Winter tree: a conifer built from needle points on drooping boughs, turning under falling snow.

use crate::gfx::Grid;
use crate::{clamp, hash2, lerp, wrap, Rng, Stage};
use std::f32::consts::TAU;

const NAME: &[u8] = b"rUv"; // what the needles spell when lettering is on
const DIM: &[u8] = b".:;,'";
const MID: &[u8] = b"^v*x+~";
const HOT: &[u8] = b"%&#W@";
const ORB: &[u8] = b"oO0@";
const DRIFT: &[u8] = b".-_~.:\"'";
const ORB_COL: [[f32; 3]; 3] = [[236.0, 52.0, 56.0], [255.0, 204.0, 72.0], [206.0, 220.0, 240.0]];
// foliage families: dark, mid and bright needle colour
const FOLIAGE: [[[f32; 3]; 3]; 4] = [
    [[12.0, 54.0, 30.0], [48.0, 160.0, 78.0], [150.0, 226.0, 120.0]],
    [[22.0, 58.0, 84.0], [110.0, 184.0, 212.0], [232.0, 246.0, 252.0]],
    [[72.0, 44.0, 10.0], [214.0, 150.0, 40.0], [255.0, 232.0, 140.0]],
    [[72.0, 24.0, 52.0], [232.0, 110.0, 164.0], [255.0, 226.0, 236.0]],
];
const BULB_COL: [[f32; 3]; 5] = [[255.0, 76.0, 76.0], [255.0, 206.0, 70.0], [96.0, 176.0, 255.0], [116.0, 236.0, 128.0], [255.0, 126.0, 224.0]];

struct Pt {
    x: f32,
    y: f32,
    z: f32,
    nx: f32,
    ny: f32,
    nz: f32,
    base: f32,
    kind: u8, // 0 needle, 1 snow-dusted needle, 2 garland, 3 trunk
    h: u8,
}
struct Bulb {
    x: f32,
    y: f32,
    z: f32,
    col: u8,
    ph: f32,
    w: f32,
}
struct Orb {
    x: f32,
    y: f32,
    z: f32,
    r: f32,
    col: u8,
}
struct Flake {
    x: f32,
    y: f32,
    z: f32,
    vy: f32,
    ph: f32,
}
struct Star {
    idx: u32,
    ph: f32,
    k: f32,
}

pub struct Tree {
    g: Grid,
    still: Vec<u8>,
    t: f64,
    rng: Rng,
    pts: Vec<Pt>,
    bulbs: Vec<Bulb>,
    orbs: Vec<Orb>,
    flakes: Vec<Flake>,
    stars: Vec<Star>,
    psi: f32,
    kick: f32,
    lights: u32,
    wind: f32,
    accent: usize,
    letters: bool,
    s: f32,
    cx: f32,
    base_y: f32,
    glyphs: u32,
}

fn env(y: f32) -> f32 {
    0.40 * (1.0 - y).max(0.0).powf(0.9) + 0.012
}

impl Tree {
    pub fn new(cols: usize, rows: usize, aspect: f32, seed: u32, lights: f32, snow: f32) -> Tree {
        let mut g = Grid::new(cols, rows, aspect);
        let w = g.w;
        let mut rng = Rng(if seed == 0 { 7 } else { seed });
        let s = (0.96 * w / 0.86).min(0.70);
        let (cx, base_y) = (w * 0.5, 0.88);
        let (mut pts, mut bulbs, mut orbs) = (Vec::with_capacity(16000), Vec::new(), Vec::new());

        let tiers = 34;
        for ti in 0..tiers {
            let y0 = 0.10 + 0.86 * (ti as f32 / (tiers - 1) as f32);
            let nb = (4.0 + 10.0 * (1.0 - y0)).round() as usize;
            for j in 0..nb {
                let az = ti as f32 * 2.399_963 + j as f32 * TAU / nb as f32 + (rng.next() - 0.5) * 0.5;
                let len = env(y0) * (0.72 + 0.4 * rng.next());
                let droop = 0.16 + 0.12 * rng.next();
                let (ca, sa) = (az.cos(), az.sin());
                let sag = |f: f32| y0 - droop * len * f * (1.6 - f);
                let n = (len / 0.011).ceil().max(2.0) as usize;
                for q in 0..=n {
                    let f = 0.12 + 0.88 * q as f32 / n as f32;
                    let needles = 2 + (rng.next() * 2.2) as usize;
                    for _ in 0..needles {
                        let (ox, oy, oz) = ((rng.next() - 0.5) * 0.034, (rng.next() - 0.5) * 0.026, (rng.next() - 0.5) * 0.034);
                        let snowy = f > 0.45 && oy > 0.002 && rng.next() < 0.32;
                        pts.push(Pt {
                            x: ca * f * len + ox,
                            y: sag(f) + oy,
                            z: sa * f * len + oz,
                            nx: ca * 0.75,
                            ny: 0.55 + if oy > 0.0 { 0.3 } else { -0.2 },
                            nz: sa * 0.75,
                            base: 0.32 + 0.42 * f + 0.26 * rng.next(),
                            kind: snowy as u8,
                            h: (rng.next() * 255.0) as u8,
                        });
                    }
                }
                if rng.next() < 0.42 {
                    bulbs.push(Bulb { x: ca * len * 0.97, y: sag(0.97) + 0.006, z: sa * len * 0.97, col: (rng.next() * 5.0) as u8 % 5, ph: rng.next() * TAU, w: 1.2 + 2.6 * rng.next() });
                }
                if y0 > 0.2 && y0 < 0.8 && rng.next() < 0.11 {
                    orbs.push(Orb { x: ca * len * 0.9, y: sag(0.9) - 0.026, z: sa * len * 0.9, r: 0.014 + 0.010 * rng.next(), col: (rng.next() * 3.0) as u8 % 3 });
                }
            }
        }
        for u in 0..620 {
            // a tinsel spiral
            let f = u as f32 / 620.0;
            let ang = f * TAU * 5.0;
            let y = 0.14 + 0.76 * f - 0.012 * (ang * 3.0).sin();
            let r = env(y) * 0.9;
            pts.push(Pt { x: ang.cos() * r, y, z: ang.sin() * r, nx: ang.cos(), ny: 0.3, nz: ang.sin(), base: 0.85, kind: 2, h: (u % 251) as u8 });
        }
        for u in 0..60 {
            // the leader shoot that carries the star
            let (f, ang) = (u as f32 / 60.0, u as f32 * 2.4);
            pts.push(Pt { x: ang.cos() * 0.006, y: 0.94 + 0.06 * f, z: ang.sin() * 0.006, nx: ang.cos(), ny: 0.6, nz: ang.sin(), base: 0.8, kind: 0, h: u as u8 });
        }
        for u in 0..180 {
            let (f, ang) = (u as f32 / 180.0, u as f32 * 2.4);
            pts.push(Pt { x: ang.cos() * 0.02, y: 0.15 * f - 0.01, z: ang.sin() * 0.02, nx: ang.cos(), ny: 0.2, nz: ang.sin(), base: 0.7, kind: 3, h: u as u8 });
        }

        // the snowfield and its fixed scatter of stars
        let mut stars = Vec::new();
        for i in 0..g.cols {
            let wx = (i as f32 + 0.5) * g.cw;
            let d = (wx - cx) / (0.3 * s);
            let top = base_y + 0.012 - 0.014 * (-d * d).exp() + 0.004 * (wx * 40.0).sin();
            for j in 0..g.rows {
                let wy = (j as f32 + 0.5) * g.ch;
                let h = hash2(i, j);
                let idx = j * g.cols + i;
                if wy > top {
                    if h > 0.8 {
                        continue;
                    }
                    let band = 0.5 + 0.5 * (wy * 90.0 + (wx * 12.0).sin() * 2.0).sin();
                    let (ex, ey) = ((wx - cx) / (0.36 * s), (wy - base_y - 0.03) / 0.04);
                    let shadow = if ex * ex + ey * ey < 1.0 { 0.4 } else { 1.0 };
                    let b = (0.3 + 0.45 * band) * shadow * clamp(1.0 - (wy - top) / 0.3, 0.45, 1.0);
                    g.set(idx, f32::MAX, DRIFT[(h * 40.0) as usize % DRIFT.len()] - 32, 190.0 * b, 214.0 * b, 244.0 * b);
                } else if wy < 0.7 && h < 0.012 {
                    stars.push(Star { idx: idx as u32, ph: h * 500.0, k: hash2(j, i) });
                }
            }
        }
        let still = g.cells.clone();
        let nf = (70.0 * clamp(snow, 0.1, 4.0) * (w / 0.6).max(1.0)) as usize;
        let flakes = (0..nf).map(|_| Flake { x: rng.next() * w, y: rng.next(), z: rng.next() * 1.1 - 0.55, vy: 0.05 + 0.07 * rng.next(), ph: rng.next() * TAU }).collect();
        Tree { g, still, t: 0.0, rng, pts, bulbs, orbs, flakes, stars, psi: 0.6, kick: 0.0, lights: lights.round().clamp(0.0, 2.0) as u32, wind: 1.0, accent: 0, letters: false, s, cx, base_y, glyphs: 0 }
    }

    #[inline(always)]
    fn project(&self, x: f32, y: f32, z: f32, sp: f32, cp: f32) -> (f32, f32, f32) {
        let (xr, zr) = (x * cp + z * sp, -x * sp + z * cp);
        let k = 1.0 + 0.14 * zr;
        (self.cx + xr * self.s * k, self.base_y - (0.45 + (y - 0.45) * k) * self.s + zr * self.s * 0.09, zr)
    }
}

impl Stage for Tree {
    fn step(&mut self, dt: f32) {
        let dt = clamp(dt, 0.0, 0.05);
        self.t += dt as f64;
        self.psi = (self.psi + (0.35 + self.kick) * dt).rem_euclid(TAU);
        self.kick *= (-dt / 1.3).exp();
        let w = self.g.w;
        let gust = wrap(self.t, 0.8);
        for f in self.flakes.iter_mut() {
            f.y += f.vy * (0.75 + 0.5 * (f.z + 0.55)) * dt;
            f.x += (self.wind * 0.045 + 0.012 * (gust + f.ph).sin()) * dt;
            if f.y > 0.93 {
                f.y = -0.02;
                f.x = self.rng.next() * w;
            }
            if f.x > w {
                f.x -= w;
            } else if f.x < 0.0 {
                f.x += w;
            }
        }
    }

    fn render(&mut self) {
        self.g.load(&self.still);
        for st in self.stars.iter() {
            let tw = 0.5 + 0.5 * (wrap(self.t, (0.6 + st.k) as f64) + st.ph).sin();
            let ch = if tw > 0.9 { b'*' } else if st.k > 0.5 { b'+' } else { b'.' };
            let b = 0.25 + 0.75 * tw;
            self.g.set(st.idx as usize, f32::MAX, ch - 32, 120.0 * b, 150.0 * b, 210.0 * b);
        }
        let (sp, cp) = self.psi.sin_cos();
        for i in 0..self.pts.len() {
            let p = &self.pts[i];
            let (sx, sy, zr) = self.project(p.x, p.y, p.z, sp, cp);
            let (nxr, nzr) = (p.nx * cp + p.nz * sp, -p.nx * sp + p.nz * cp);
            let diff = (-0.42 * nxr + 0.58 * p.ny + 0.68 * nzr).max(0.0);
            let depth = 0.5 + 0.5 * clamp(zr / 0.84 + 0.5, 0.0, 1.0);
            let b = clamp(p.base * (0.3 + 0.7 * diff) * depth * 1.3, 0.0, 0.999);
            let set = if b < 0.3 { DIM } else if b < 0.62 { MID } else { HOT };
            let (ch, c) = match p.kind {
                1 => (if b > 0.5 { b"*#%"[p.h as usize % 3] } else { set[p.h as usize % set.len()] }, [lerp(90.0, 236.0, b), lerp(120.0, 246.0, b), lerp(140.0, 252.0, b)]),
                2 => (if p.h & 1 == 0 { b'~' } else { b'=' }, [255.0 * (0.4 + 0.6 * b), 200.0 * (0.4 + 0.6 * b), 84.0 * (0.4 + 0.6 * b)]),
                3 => (if p.h & 1 == 0 { b'#' } else { b'|' }, [120.0 * depth, 82.0 * depth, 52.0 * depth]),
                _ => (
                    set[p.h as usize % set.len()],
                    {
                        let f = &FOLIAGE[self.accent];
                        let (lo, hi, u) = if b < 0.55 { (f[0], f[1], b / 0.55) } else { (f[1], f[2], (b - 0.55) / 0.45) };
                        [lerp(lo[0], hi[0], u), lerp(lo[1], hi[1], u), lerp(lo[2], hi[2], u)]
                    },
                ),
            };
            // lettering: a needle takes the letter that belongs to its cell, so rows read as text while the tree turns under them
            let ch = match (self.letters && p.kind == 0, self.g.index(sx, sy)) {
                (true, Some(idx)) => NAME[(idx % self.g.cols + 2 * (idx / self.g.cols)) % NAME.len()],
                _ => ch,
            };
            self.g.plot(sx, sy, -zr, ch, c);
        }
        for i in 0..self.orbs.len() {
            let o = &self.orbs[i];
            let (sx, sy, zr) = self.project(o.x, o.y, o.z, sp, cp);
            let depth = 0.55 + 0.45 * clamp(zr / 0.84 + 0.5, 0.0, 1.0);
            self.g.disc(sx, sy, o.r * self.s * (1.0 + 0.14 * zr), -zr - o.r - 0.01, ORB, ORB_COL[o.col as usize], (-0.55, -0.83), depth);
        }
        if self.lights > 0 {
            for i in 0..self.bulbs.len() {
                let bu = &self.bulbs[i];
                let (sx, sy, zr) = self.project(bu.x, bu.y, bu.z, sp, cp);
                let tw = 0.5 + 0.5 * (wrap(self.t, bu.w as f64) + bu.ph).sin();
                let k = (0.4 + 0.6 * tw) * (0.6 + 0.4 * clamp(zr / 0.84 + 0.5, 0.0, 1.0));
                let c = if self.lights == 1 { [255.0, 214.0, 132.0] } else { BULB_COL[bu.col as usize] };
                let cw = self.g.cw;
                self.g.plot(sx, sy, -zr - 0.03, if tw > 0.55 { b'@' } else if tw > 0.25 { b'*' } else { b'+' }, [c[0] * k * 1.25, c[1] * k * 1.25, c[2] * k * 1.25]);
                if tw > 0.4 {
                    // a faint halo either side, so a lit bulb reads wider than one glyph
                    self.g.plot(sx - cw, sy, -zr - 0.025, b'(', [c[0] * k * 0.5, c[1] * k * 0.5, c[2] * k * 0.5]);
                    self.g.plot(sx + cw, sy, -zr - 0.025, b')', [c[0] * k * 0.5, c[1] * k * 0.5, c[2] * k * 0.5]);
                }
            }
        }
        // the star on top, drawn as a small cross of strokes
        let (sx, sy, _) = self.project(0.0, 1.022, 0.0, sp, cp);
        let tw = 0.75 + 0.25 * wrap(self.t, 3.1).sin();
        let (cw, ch) = (self.g.cw, self.g.ch);
        for &(dx, dy, gl, k) in &[(0.0f32, 0.0f32, b'@', 1.0f32), (-1.0, 0.0, b'=', 1.0), (1.0, 0.0, b'=', 1.0), (0.0, -1.0, b'|', 1.0), (0.0, 1.0, b'|', 0.85), (-2.0, 0.0, b'-', 0.8), (2.0, 0.0, b'-', 0.8), (-3.0, 0.0, b'-', 0.5), (3.0, 0.0, b'-', 0.5), (-1.0, -1.0, b'\\', 0.7), (1.0, -1.0, b'/', 0.7), (-1.0, 1.0, b'/', 0.6), (1.0, 1.0, b'\\', 0.6), (0.0, -2.0, b'|', 0.7), (-2.0, -1.0, b'.', 0.4), (2.0, -1.0, b'.', 0.4)] {
            self.g.plot(sx + dx * cw, sy + dy * ch, -9.0, gl, [255.0 * k * tw, 232.0 * k * tw, 128.0 * k * tw]);
        }
        for f in self.flakes.iter() {
            let near = f.z + 0.55;
            let ch = if near > 0.8 { b'*' } else if near > 0.4 { b'+' } else { b'.' };
            let b = 0.4 + 0.55 * near;
            self.g.plot(f.x, f.y, -f.z, ch, [200.0 * b, 216.0 * b, 244.0 * b]);
        }
        self.glyphs = self.g.count();
    }

    fn cells(&self) -> &[u8] {
        &self.g.cells
    }
    fn lure(&mut self, x: f32, _y: f32) {
        self.kick = clamp(self.kick + if x < self.cx { -2.6 } else { 2.6 }, -5.0, 5.0);
    }
    fn stat(&self, i: u32) -> f32 {
        match i {
            0 => self.g.w,
            1 => (0.35 + self.kick).to_degrees(),
            3 => self.pts.len() as f32,
            4 => self.bulbs.len() as f32,
            5 => self.glyphs as f32,
            6 => self.t as f32,
            _ => 0.0,
        }
    }
    fn set(&mut self, param: u32, v: f32) {
        if param == 0 && v.is_finite() {
            self.wind = clamp(v, 0.0, 3.0);
        }
        if param == 1 && v.is_finite() {
            self.accent = clamp(v, 0.0, 3.0) as usize;
        }
        if param == 2 {
            self.letters = v >= 0.5;
        }
    }
    fn finite(&self) -> bool {
        (self.psi + self.kick).is_finite() && self.flakes.iter().all(|f| (f.x + f.y).is_finite())
    }
}
