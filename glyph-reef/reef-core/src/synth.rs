//! Retro horizon: a wireframe floor rolling toward a striped sun, with ridges rising either side.

use crate::gfx::Grid;
use crate::{clamp, fbm, hash2, lerp, sstep, stroke, wrap, Rng, Stage};
use std::f32::consts::TAU;

const NX: i32 = 12; // floor lines each side of the centre line
const NZ: usize = 22; // lines across the floor
const DZ: f32 = 0.24;
const FOC: f32 = 0.52;
const CAM: f32 = 0.115;
const SUN: &[u8] = b"@@#%&8=~-";
// families: floor near, floor far, sun top, sun bottom, ridge
const PAL: [[[f32; 3]; 5]; 4] = [
    [[255.0, 64.0, 204.0], [96.0, 44.0, 188.0], [255.0, 232.0, 96.0], [255.0, 64.0, 144.0], [124.0, 64.0, 204.0]],
    [[44.0, 240.0, 255.0], [34.0, 84.0, 204.0], [240.0, 255.0, 255.0], [64.0, 144.0, 255.0], [64.0, 94.0, 224.0]],
    [[152.0, 255.0, 64.0], [24.0, 124.0, 64.0], [255.0, 255.0, 124.0], [84.0, 224.0, 64.0], [44.0, 152.0, 94.0]],
    [[255.0, 192.0, 64.0], [144.0, 72.0, 24.0], [255.0, 246.0, 204.0], [255.0, 144.0, 44.0], [172.0, 104.0, 54.0]],
];

struct Star {
    idx: u32,
    ph: f32,
    k: f32,
}
struct Comet {
    x: f32,
    y: f32,
    vx: f32,
    vy: f32,
    age: f32,
}

pub struct Synth {
    g: Grid,
    rng: Rng,
    t: f64,
    travel: f64,
    sun: u32,
    amp: f32,
    speed: f32,
    boost: f32,
    accent: usize,
    cx: f32,
    hy: f32,
    xs: f32,
    sky: Vec<Star>,
    comet: Option<Comet>,
    vx: Vec<f32>,
    vy: Vec<f32>,
    vz: Vec<f32>,
    glyphs: u32,
}

#[allow(clippy::too_many_arguments)]
fn draw_sun(g: &mut Grid, x0: f32, y0: f32, r: f32, hy: f32, striped: bool, ring: bool, top: [f32; 3], bot: [f32; 3], t: f64) {
    let (cw, ch, cols, rows) = (g.cw, g.ch, g.cols, g.rows);
    let reach = if ring { r * 1.3 } else { r };
    let i0 = (((x0 - reach) / cw).floor().max(0.0)) as usize;
    let i1 = (((x0 + reach) / cw).floor().max(0.0) as usize).min(cols - 1);
    let j0 = (((y0 - reach) / ch).floor().max(0.0)) as usize;
    let j1 = (((y0 + reach).min(hy) / ch).floor().max(0.0) as usize).min(rows - 1);
    let slide = (t * 0.22 % 1.0) as f32;
    let tick = (t * 3.0) as usize % 1024;
    for j in j0..=j1 {
        let y = (j as f32 + 0.5) * ch;
        if y >= hy {
            continue;
        }
        for i in i0..=i1 {
            let (dx, dy) = ((i as f32 + 0.5) * cw - x0, y - y0);
            let d = (dx * dx + dy * dy).sqrt() / r;
            let v = clamp((dy + r) / (2.0 * r), 0.0, 1.0);
            let c = [lerp(top[0], bot[0], v), lerp(top[1], bot[1], v), lerp(top[2], bot[2], v)];
            let idx = j * cols + i;
            if ring {
                if d < 0.84 {
                    g.set(idx, 90.0, 0, 0.0, 0.0, 0.0); // the dark disc hides the stars behind it
                } else if d <= 1.0 {
                    g.set(idx, 90.0, b"#%@"[(hash2(i, j) * 3.0) as usize % 3] - 32, c[0], c[1], c[2]);
                } else if d <= 1.3 {
                    let f = (1.3 - d) / 0.3;
                    if hash2(i * 5 + 3 + tick, j * 3 + tick * 7) < f * 0.55 {
                        let k = 0.3 + 0.5 * f;
                        g.set(idx, 90.0, b"'.*:"[(hash2(j, i) * 4.0) as usize % 4] - 32, c[0] * k, c[1] * k, c[2] * k);
                    }
                }
                continue;
            }
            if d > 1.0 {
                continue;
            }
            if striped && v > 0.42 {
                let band = (v * 9.0 - slide).rem_euclid(1.0);
                if band < 0.14 + 0.5 * sstep(0.42, 1.0, v) {
                    g.set(idx, 90.0, 0, 0.0, 0.0, 0.0);
                    continue;
                }
            }
            let k = 0.72 + 0.28 * (1.0 - d);
            g.set(idx, 90.0, SUN[((v * 9.0) as usize).min(8)] - 32, c[0] * k, c[1] * k, c[2] * k);
        }
    }
}

impl Synth {
    pub fn new(cols: usize, rows: usize, aspect: f32, seed: u32, sun: f32, terrain: f32) -> Synth {
        let g = Grid::new(cols, rows, aspect);
        let mut rng = Rng(seed ^ 0x5E17_70A1);
        let w = g.w;
        let hy = 0.58;
        let mut sky = Vec::new();
        for _ in 0..(g.cols * g.rows / 150).max(4) {
            if let Some(idx) = g.index(rng.next() * w, rng.next() * (hy - 0.03)) {
                sky.push(Star { idx: idx as u32, ph: rng.next() * TAU, k: rng.next() });
            }
        }
        let amp = if terrain < 0.5 { 0.0 } else if terrain < 1.5 { 0.19 } else { 0.36 };
        let n = (2 * NX as usize + 1) * (NZ + 1);
        Synth { g, rng, t: 0.0, travel: 0.0, sun: clamp(sun, 0.0, 2.0) as u32, amp, speed: 1.0, boost: 0.0, accent: 0, cx: w * 0.5, hy, xs: clamp(w / 1.1, 0.42, 1.2), sky, comet: None, vx: vec![0.0; n], vy: vec![0.0; n], vz: vec![0.0; NZ + 1], glyphs: 0 }
    }

    fn rate(&self) -> f32 {
        0.9 * self.speed * (1.0 + self.boost)
    }
    fn ridge(&self, x: f32) -> f32 {
        let gap = 1.0 - 0.62 * (-((x - self.cx) / (self.g.w * 0.24)).powi(2)).exp();
        self.hy - (0.030 + 0.085 * fbm(x * 4.2 / self.xs + 3.0, 1.7)) * gap
    }
}

impl Stage for Synth {
    fn step(&mut self, dt: f32) {
        let dt = clamp(dt, 0.0, 0.05);
        self.t += dt as f64;
        self.travel += (self.rate() * dt) as f64;
        self.boost *= (-dt / 1.2).exp();
        let done = match self.comet.as_mut() {
            Some(c) => {
                c.age += dt;
                c.x += c.vx * dt;
                c.y += c.vy * dt;
                c.age > 1.1
            }
            None => false,
        };
        if done {
            self.comet = None;
        }
    }

    fn render(&mut self) {
        self.g.clear();
        let (cols, rows, cw, ch, w) = (self.g.cols, self.g.rows, self.g.cw, self.g.ch, self.g.w);
        let (cx, hy, t) = (self.cx, self.hy, self.t);
        let p = PAL[self.accent];
        for st in self.sky.iter() {
            let tw = 0.5 + 0.5 * (wrap(t, (0.5 + st.k) as f64) + st.ph).sin();
            let c = if tw > 0.9 { b'*' } else if st.k > 0.55 { b'+' } else { b'.' };
            let b = 0.2 + 0.6 * tw;
            self.g.set(st.idx as usize, f32::MAX, c - 32, lerp(160.0, p[0][0], 0.3) * b, lerp(170.0, p[0][1], 0.3) * b, lerp(215.0, p[0][2], 0.3) * b);
        }
        let r = (0.17f32).min(w * 0.34);
        match self.sun {
            1 => draw_sun(&mut self.g, cx, hy - r * 0.78, r * 0.8, hy, false, true, p[2], p[3], t),
            2 => {
                draw_sun(&mut self.g, cx - r * 0.42, hy - r * 0.24, r * 0.82, hy, true, false, p[2], p[3], t);
                draw_sun(&mut self.g, cx + r * 0.82, hy - r * 0.98, r * 0.34, hy, false, false, p[2], p[3], t);
            }
            _ => draw_sun(&mut self.g, cx, hy - r * 0.28, r, hy, true, false, p[2], p[3], t),
        }
        // the far skyline: a stroked ridge, hatched below so it hides whatever sits behind it
        let jh = ((hy / ch) as usize).min(rows - 1);
        for i in 0..cols {
            let x = (i as f32 + 0.5) * cw;
            let (ya, yr, yb) = (self.ridge(x - cw), self.ridge(x), self.ridge(x + cw));
            let jr = ((yr / ch).max(0.0) as usize).min(jh);
            let gl = if yr < ya && yr < yb { b'^' - 32 } else { stroke(2.0 * cw, yb - ya) };
            self.g.set(jr * cols + i, 60.0, gl, p[4][0], p[4][1], p[4][2]);
            for j in jr + 1..=jh {
                let h = hash2(i * 3 + 5, j * 7 + 3);
                if h < 0.28 {
                    self.g.set(j * cols + i, 60.0, b":|.'"[(h * 40.0) as usize % 4] - 32, p[4][0] * 0.32, p[4][1] * 0.32, p[4][2] * 0.32);
                } else {
                    self.g.set(j * cols + i, 60.0, 0, 0.0, 0.0, 0.0);
                }
            }
        }
        for i in 0..cols {
            let gl = if hash2(i, 9) < 0.82 { b'=' } else { b'-' };
            self.g.set(jh * cols + i, 55.0, gl - 32, lerp(p[1][0], p[0][0], 0.5), lerp(p[1][1], p[0][1], 0.5), lerp(p[1][2], p[0][2], 0.5));
        }
        // the floor: project a sheet of vertices, then stroke its lines far to near
        let frac = (self.travel % DZ as f64) as f32;
        let row0 = (self.travel / DZ as f64).floor() as i64;
        let dx = 0.17 * self.xs;
        let nxv = 2 * NX as usize + 1;
        for j in 0..=NZ {
            let z = (0.05 + j as f32 * DZ - frac).max(0.045);
            let rj = (row0 + j as i64).rem_euclid(4000) as f32;
            self.vz[j] = z;
            for ii in 0..nxv {
                let xw = (ii as i32 - NX) as f32 * dx;
                let lift = if self.amp > 0.0 { self.amp * sstep(0.22 * self.xs, self.xs, xw.abs()) * (0.2 + 0.8 * fbm(ii as f32 * 0.55 + 20.0, rj * 0.5)) } else { 0.0 };
                self.vx[j * nxv + ii] = cx + FOC * xw / z;
                self.vy[j * nxv + ii] = hy + FOC * (CAM - lift) / z;
            }
        }
        let shade = |z: f32| -> [f32; 3] {
            let k = clamp(1.0 - (z - 0.15) / 4.6, 0.0, 1.0);
            let b = 0.30 + 0.70 * k * k;
            [lerp(p[1][0], p[0][0], k) * b, lerp(p[1][1], p[0][1], k) * b, lerp(p[1][2], p[0][2], k) * b]
        };
        let off = |x0: f32, y0: f32, x1: f32, y1: f32| (x0 < -0.02 && x1 < -0.02) || (x0 > w + 0.02 && x1 > w + 0.02) || (y0 > 1.02 && y1 > 1.02) || (y0 < 0.0 && y1 < 0.0);
        for j in (0..=NZ).rev() {
            let z = self.vz[j];
            let c = shade(z);
            if j >= 1 {
                for ii in 0..nxv - 1 {
                    let (a, b) = (j * nxv + ii, j * nxv + ii + 1);
                    let (x0, y0, x1, y1) = (self.vx[a], self.vy[a], self.vx[b], self.vy[b]);
                    if !off(x0, y0, x1, y1) {
                        self.g.line(x0, y0, x1, y1, z, c, c);
                    }
                }
            }
            if j < NZ {
                let c1 = shade(self.vz[j + 1]);
                for ii in 0..nxv {
                    let (a, b) = (j * nxv + ii, (j + 1) * nxv + ii);
                    let (x0, y0, x1, y1) = (self.vx[a], self.vy[a], self.vx[b], self.vy[b]);
                    if !off(x0, y0, x1, y1) {
                        self.g.line(x0, y0, x1, y1, (z + self.vz[j + 1]) * 0.5, c, c1);
                    }
                }
            }
        }
        if let Some(c) = self.comet.as_ref() {
            let k = 1.0 - c.age / 1.1;
            self.g.plot(c.x, c.y, 0.01, b'*', [255.0 * k, 255.0 * k, 255.0 * k]);
            let gl = stroke(c.vx, c.vy);
            for s in 1..12 {
                let f = k * (1.0 - s as f32 / 12.0);
                let (x, y) = (c.x - c.vx * 0.012 * s as f32, c.y - c.vy * 0.012 * s as f32);
                if let Some(idx) = self.g.index(x, y) {
                    self.g.set(idx, 0.02, gl, lerp(p[2][0], 255.0, f) * f, lerp(p[2][1], 255.0, f) * f, lerp(p[2][2], 255.0, f) * f);
                }
            }
        }
        self.glyphs = self.g.count();
    }

    fn cells(&self) -> &[u8] {
        &self.g.cells
    }
    fn lure(&mut self, _x: f32, _y: f32) {
        self.boost = (self.boost + 1.5).min(3.0);
        let w = self.g.w;
        self.comet = Some(Comet { x: self.rng.next() * w * 0.5, y: 0.04 + self.rng.next() * 0.16, vx: 0.55 * w.max(0.5), vy: 0.15, age: 0.0 });
    }
    fn stat(&self, i: u32) -> f32 {
        match i {
            0 => self.g.w,
            1 => self.rate(),
            3 => (NZ * (2 * NX as usize + 1)) as f32,
            4 => self.sky.len() as f32,
            5 => self.glyphs as f32,
            6 => self.t as f32,
            _ => 0.0,
        }
    }
    fn set(&mut self, param: u32, v: f32) {
        if param == 0 && v.is_finite() {
            self.speed = clamp(v, 0.0, 3.0);
        }
        if param == 1 && v.is_finite() {
            self.accent = clamp(v, 0.0, 3.0) as usize;
        }
    }
    fn finite(&self) -> bool {
        self.travel.is_finite() && self.boost.is_finite() && self.comet.as_ref().map_or(true, |c| (c.x + c.y).is_finite())
    }
}
