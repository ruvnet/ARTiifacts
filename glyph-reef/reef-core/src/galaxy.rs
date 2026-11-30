//! Spiral galaxy: a tilted disc of star particles, splatted additively so crowded regions glow.

use crate::gfx::Grid;
use crate::{clamp, fmod, lerp, wrap, Rng, Stage};
use std::f32::consts::TAU;

const RAMP: &[u8] = b".:;+*oO0#@";
// families: arm stars, nurseries, core, haze
const PAL: [[[f32; 3]; 4]; 4] = [
    [[120.0, 172.0, 255.0], [255.0, 112.0, 192.0], [255.0, 228.0, 164.0], [204.0, 172.0, 150.0]],
    [[255.0, 142.0, 72.0], [255.0, 222.0, 122.0], [255.0, 242.0, 212.0], [192.0, 92.0, 62.0]],
    [[92.0, 240.0, 192.0], [204.0, 255.0, 122.0], [238.0, 255.0, 228.0], [72.0, 152.0, 142.0]],
    [[192.0, 132.0, 255.0], [255.0, 132.0, 222.0], [255.0, 232.0, 250.0], [132.0, 102.0, 192.0]],
];

struct Sp {
    x: f32,
    y: f32,
    z: f32,
    lum: f32,
    white: f32,
    om: f32, // 0 for stars that ride the arm pattern
    ph: f32,
    kind: u8,
}
struct Star {
    idx: u32,
    ph: f32,
    k: f32,
}
struct Nova {
    x: f32,
    y: f32,
    age: f32,
}

pub struct Galaxy {
    g: Grid,
    rng: Rng,
    t: f64,
    turn: f64,
    spin: f32,
    kick: f32,
    accent: usize,
    cx: f32,
    cy: f32,
    rg: f32,
    roll: f32,
    stars: Vec<Sp>,
    sky: Vec<Star>,
    novas: Vec<Nova>,
    acc: Vec<[f32; 3]>,
    glyphs: u32,
}

fn gauss(r: &mut Rng) -> f32 {
    (r.next() + r.next() + r.next() - 1.5) * 1.15
}

impl Galaxy {
    pub fn new(cols: usize, rows: usize, aspect: f32, seed: u32, arms: f32, density: f32) -> Galaxy {
        let g = Grid::new(cols, rows, aspect);
        let mut rng = Rng(seed ^ 0x6A1A_C5E1);
        let w = g.w;
        let m = clamp(arms, 2.0, 6.0) as usize;
        // a tall frame gets the long axis on the diagonal, so the disc can be bigger
        let roll: f32 = if w < 0.85 { 1.01 } else { 0.24 };
        let ci = 0.5f32;
        let (sr, cr) = roll.sin_cos();
        let hx = (cr * cr + ci * ci * sr * sr).sqrt();
        let hy = (sr * sr + ci * ci * cr * cr).sqrt();
        let rg = (0.47 * w / hx).min(0.41 / hy);
        let n = ((5200.0 * clamp(density, 0.2, 3.0)) as usize).min(g.cols * g.rows * 2).max(60);
        let wind = match m {
            2 => 2.5,
            3 => 2.0,
            _ => 1.4,
        };
        let mut stars = Vec::with_capacity(n);
        for q in 0..n {
            let u = q as f32 / n as f32;
            let (r, th, z, lum, kind, om);
            if u < 0.50 {
                // arm stars on a log spiral, scattered more the further out they sit
                r = 0.08 + 0.92 * rng.next().powf(0.8);
                let k = (rng.next() * m as f32) as usize % m;
                th = k as f32 * TAU / m as f32 + wind * (r / 0.08).ln() + gauss(&mut rng) * (0.56 / (m as f32).sqrt()) * (0.55 + 0.6 * r);
                z = gauss(&mut rng) * 0.012;
                lum = 0.18 + 0.42 * rng.next();
                kind = 0u8;
                om = 0.0;
            } else if u < 0.56 {
                r = 0.22 + 0.7 * rng.next();
                let k = (rng.next() * m as f32) as usize % m;
                th = k as f32 * TAU / m as f32 + wind * (r / 0.08).ln() + gauss(&mut rng) * 0.07;
                z = gauss(&mut rng) * 0.008;
                lum = 0.7 + 0.5 * rng.next();
                kind = 1;
                om = 0.0;
            } else if u < 0.83 {
                r = (-(1.0 - rng.next() * 0.95).ln() * 0.36).min(1.05);
                th = rng.next() * TAU;
                z = gauss(&mut rng) * 0.016;
                lum = 0.14 + 0.22 * rng.next();
                kind = 3;
                om = 0.9 / (r + 0.25);
            } else {
                r = gauss(&mut rng).abs() * 0.11;
                th = rng.next() * TAU;
                z = gauss(&mut rng) * 0.05;
                lum = 0.45 + 0.45 * rng.next();
                kind = 2;
                om = 0.9 / (r + 0.25);
            }
            stars.push(Sp { x: r * th.cos(), y: r * th.sin(), z, lum, white: rng.next() * 0.45, om, ph: rng.next(), kind });
        }
        let mut sky = Vec::new();
        for _ in 0..(g.cols * g.rows / 170).max(4) {
            if let Some(idx) = g.index(rng.next() * w, rng.next()) {
                sky.push(Star { idx: idx as u32, ph: rng.next() * TAU, k: rng.next() });
            }
        }
        let acc = vec![[0.0; 3]; g.cols * g.rows];
        Galaxy { g, rng, t: 0.0, turn: 0.0, spin: 1.0, kick: 0.0, accent: 0, cx: w * 0.5, cy: 0.47, rg, roll, stars, sky, novas: Vec::new(), acc, glyphs: 0 }
    }

    fn rate(&self) -> f32 {
        0.22 * self.spin * (1.0 + self.kick)
    }
}

impl Stage for Galaxy {
    fn step(&mut self, dt: f32) {
        let dt = clamp(dt, 0.0, 0.05);
        self.t += dt as f64;
        self.turn += (self.rate() * dt) as f64;
        self.kick *= (-dt / 1.5).exp();
        for n in self.novas.iter_mut() {
            n.age += dt;
        }
        self.novas.retain(|n| n.age < 2.4);
    }

    fn render(&mut self) {
        self.g.clear();
        let (cols, rows, cw, ch) = (self.g.cols, self.g.rows, self.g.cw, self.g.ch);
        let (cx, cy, rg, t) = (self.cx, self.cy, self.rg, self.t);
        let p = PAL[self.accent];
        for st in self.sky.iter() {
            let tw = 0.5 + 0.5 * (wrap(t, (0.5 + st.k) as f64) + st.ph).sin();
            let c = if tw > 0.92 { b'+' } else { b'.' };
            let b = 0.18 + 0.5 * tw * st.k;
            self.g.set(st.idx as usize, f32::MAX, c - 32, 150.0 * b, 165.0 * b, 215.0 * b);
        }
        for a in self.acc.iter_mut() {
            *a = [0.0; 3];
        }
        let incl = 1.047 + 0.06 * wrap(t, 0.11).sin();
        let (si, ci) = incl.sin_cos();
        let (sr, cr) = self.roll.sin_cos();
        let (sp, cp) = (fmod(self.turn, TAU as f64) as f32).sin_cos();
        let blink = (t * 0.6 % 1.0) as f32;
        for s in self.stars.iter() {
            let (x, y) = if s.om == 0.0 {
                (s.x * cp - s.y * sp, s.x * sp + s.y * cp)
            } else {
                let (so, co) = (fmod(s.om as f64 * self.turn, TAU as f64) as f32).sin_cos();
                (s.x * co - s.y * so, s.x * so + s.y * co)
            };
            let (u, v) = (x, y * ci - s.z * si);
            let (sx, sy) = (cx + rg * (u * cr - v * sr), cy + rg * (u * sr + v * cr));
            if !(sx >= 0.0 && sy >= 0.0) {
                continue;
            }
            let (i, j) = ((sx / cw) as usize, (sy / ch) as usize);
            if i >= cols || j >= rows {
                continue;
            }
            // a cheap triangle-wave twinkle, out of step from star to star
            let tri = ((blink + s.ph).fract() - 0.5).abs() * 2.0;
            let l = s.lum * (0.7 + 0.3 * tri);
            let c = p[s.kind as usize];
            let a = &mut self.acc[j * cols + i];
            a[0] += l * lerp(c[0], 255.0, s.white);
            a[1] += l * lerp(c[1], 255.0, s.white);
            a[2] += l * lerp(c[2], 255.0, s.white);
        }
        // a soft analytic glow for the core, so it reads as one bright mass
        let gr = rg * 0.20;
        let (i0, i1) = ((((cx - gr) / cw).max(0.0)) as usize, (((cx + gr) / cw) as usize).min(cols - 1));
        let (j0, j1) = ((((cy - gr) / ch).max(0.0)) as usize, (((cy + gr) / ch) as usize).min(rows - 1));
        for j in j0..=j1 {
            for i in i0..=i1 {
                let (dx, dy) = ((i as f32 + 0.5) * cw - cx, (j as f32 + 0.5) * ch - cy);
                // undo roll and tilt to measure distance in the disc plane
                let (u, v) = (dx * cr + dy * sr, (-dx * sr + dy * cr) / ci.max(0.2));
                let e = (-(u * u + v * v) / (gr * gr * 0.16)).exp() * 1.1;
                let a = &mut self.acc[j * cols + i];
                a[0] += e * p[2][0];
                a[1] += e * p[2][1];
                a[2] += e * p[2][2];
            }
        }
        for idx in 0..cols * rows {
            let a = self.acc[idx];
            let m = a[0].max(a[1]).max(a[2]);
            if m < 14.0 {
                continue;
            }
            let b = 1.0 - (-m / 255.0 * 0.8).exp();
            let gl = RAMP[((b * RAMP.len() as f32) as usize).min(RAMP.len() - 1)];
            let k = 255.0 * (0.38 + 0.62 * b) / m;
            self.g.set(idx, 1.0, gl - 32, a[0] * k, a[1] * k, a[2] * k);
        }
        for n in self.novas.iter() {
            let k = 1.0 - n.age / 2.4;
            let core = if k > 0.7 { b'@' } else if k > 0.4 { b'*' } else { b'+' };
            let c = [lerp(p[1][0], 255.0, k), lerp(p[1][1], 255.0, k), lerp(p[1][2], 255.0, k)];
            self.g.plot(n.x, n.y, 0.1, core, [c[0] * (0.4 + 0.6 * k), c[1] * (0.4 + 0.6 * k), c[2] * (0.4 + 0.6 * k)]);
            let len = (2.0 + 7.0 * (1.0 - k)) as i32;
            for s in 1..=len {
                let f = k * (1.0 - s as f32 / (len + 1) as f32);
                let (dx, dy) = (s as f32 * cw, s as f32 * ch);
                let cc = [c[0] * f, c[1] * f, c[2] * f];
                self.g.plot(n.x + dx, n.y, 0.1, b'-', cc);
                self.g.plot(n.x - dx, n.y, 0.1, b'-', cc);
                self.g.plot(n.x, n.y + dy, 0.1, b'|', cc);
                self.g.plot(n.x, n.y - dy, 0.1, b'|', cc);
                if s <= len / 2 {
                    self.g.plot(n.x + dx, n.y + dy, 0.1, b'\\', cc);
                    self.g.plot(n.x - dx, n.y - dy, 0.1, b'\\', cc);
                    self.g.plot(n.x + dx, n.y - dy, 0.1, b'/', cc);
                    self.g.plot(n.x - dx, n.y + dy, 0.1, b'/', cc);
                }
            }
            // the shock front, a thinning ring of points
            let rr = 0.22 * rg * (n.age / 2.4).sqrt();
            for q in 0..28 {
                let a = q as f32 / 28.0 * TAU;
                self.g.plot(n.x + rr * a.cos(), n.y + rr * a.sin(), 0.2, if k > 0.5 { b'o' } else { b'.' }, [c[0] * k * 0.6, c[1] * k * 0.6, c[2] * k * 0.6]);
            }
        }
        self.glyphs = self.g.count();
    }

    fn cells(&self) -> &[u8] {
        &self.g.cells
    }
    fn lure(&mut self, x: f32, y: f32) {
        if !(x.is_finite() && y.is_finite()) {
            return;
        }
        if self.novas.len() >= 5 {
            self.novas.remove(0);
        }
        let jit = self.rng.next() * 0.002;
        self.novas.push(Nova { x: clamp(x, 0.0, self.g.w) + jit, y: clamp(y, 0.0, 1.0), age: 0.0 });
        self.kick = (self.kick + 1.2).min(4.0);
    }
    fn stat(&self, i: u32) -> f32 {
        match i {
            0 => self.g.w,
            1 => self.rate().to_degrees(),
            3 => self.stars.len() as f32,
            4 => self.novas.len() as f32,
            5 => self.glyphs as f32,
            6 => self.t as f32,
            _ => 0.0,
        }
    }
    fn set(&mut self, param: u32, v: f32) {
        if param == 0 && v.is_finite() {
            self.spin = clamp(v, 0.0, 3.0);
        }
        if param == 1 && v.is_finite() {
            self.accent = clamp(v, 0.0, 3.0) as usize;
        }
    }
    fn finite(&self) -> bool {
        self.turn.is_finite() && self.kick.is_finite() && self.novas.iter().all(|n| (n.x + n.y + n.age).is_finite())
    }
}
