//! Campfire: a noise-driven flame over crossed logs, with embers, smoke and a ring of stones.

use crate::gfx::{Fill, Grid};
use crate::{clamp, fbm, hash2, lerp, scroll, sstep, vnoise, wrap, Rng, Stage};
use std::f32::consts::{PI, TAU};

const HAZE: &[u8] = b".':,";
const LICK: &[u8] = b"^!|il*";
const CORE: &[u8] = b"%&$#@";
const WOOD: &[u8] = b"=#%&";
const ROCK: &[u8] = b"coO0";
const POOL: &[u8] = b".,:;=";
const SMOKE: &[u8] = b"~-.,";
// flame families: rim, body, hot, core
const PAL: [[[f32; 3]; 4]; 4] = [
    [[150.0, 24.0, 8.0], [240.0, 92.0, 16.0], [255.0, 184.0, 44.0], [255.0, 246.0, 200.0]],
    [[14.0, 36.0, 150.0], [34.0, 118.0, 240.0], [100.0, 204.0, 255.0], [228.0, 247.0, 255.0]],
    [[8.0, 86.0, 36.0], [34.0, 188.0, 76.0], [156.0, 242.0, 112.0], [238.0, 255.0, 216.0]],
    [[74.0, 18.0, 134.0], [156.0, 64.0, 236.0], [228.0, 134.0, 255.0], [251.0, 232.0, 255.0]],
];

struct Ember {
    x: f32,
    y: f32,
    vx: f32,
    vy: f32,
    age: f32,
    life: f32,
    ph: f32,
}
struct Puff {
    x: f32,
    y: f32,
    age: f32,
    life: f32,
    ph: f32,
}
struct Star {
    idx: u32,
    ph: f32,
    k: f32,
}

pub struct Fire {
    g: Grid,
    still: Vec<u8>,
    rng: Rng,
    t: f64,
    cx: f32,
    base: f32,
    size: f32,
    sparks: f32,
    wind: f32,
    accent: usize,
    flare: f32,
    embers: Vec<Ember>,
    puffs: Vec<Puff>,
    stars: Vec<Star>,
    spawn: f32,
    smoke: f32,
    glyphs: u32,
}

fn ramp4(p: &[[f32; 3]; 4], heat: f32) -> [f32; 3] {
    let (a, b, u) = if heat < 0.4 {
        (p[0], p[1], (heat - 0.1) / 0.3)
    } else if heat < 0.72 {
        (p[1], p[2], (heat - 0.4) / 0.32)
    } else {
        (p[2], p[3], (heat - 0.72) / 0.28)
    };
    let u = clamp(u, 0.0, 1.0);
    [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)]
}

impl Fire {
    pub fn new(cols: usize, rows: usize, aspect: f32, seed: u32, size: f32, sparks: f32) -> Fire {
        let mut g = Grid::new(cols, rows, aspect);
        let mut rng = Rng(seed ^ 0x51F1_2E07);
        let w = g.w;
        let base = 0.82;
        // the flame must fit the frame, so a narrow screen caps the size
        let size = clamp(size, 0.5, 1.8).min(w * 3.0).max(0.35);
        let (cols, rows) = (g.cols, g.rows);
        // ground: sparse earth texture under a faint horizon
        let j0 = ((base / g.ch) as usize).min(rows - 1);
        for j in j0..rows {
            for i in 0..cols {
                let h = hash2(i * 3 + 7, j * 5 + 1);
                let on = if j == j0 { h < 0.45 } else { h < 0.15 };
                if on {
                    let ch = if j == j0 { b"_.-_"[(h * 40.0) as usize % 4] } else { b".,'_\""[(h * 97.0) as usize % 5] };
                    let k = 0.5 + 0.9 * hash2(j, i);
                    g.set(j * cols + i, f32::MAX, ch - 32, 54.0 * k, 46.0 * k, 44.0 * k);
                }
            }
        }
        let still = g.cells.clone();
        let mut stars = Vec::new();
        for _ in 0..(cols * rows / 240).max(4) {
            let (x, y) = (rng.next() * w, rng.next() * (base - 0.06));
            if let Some(idx) = g.index(x, y) {
                stars.push(Star { idx: idx as u32, ph: rng.next() * TAU, k: rng.next() });
            }
        }
        Fire { g, still, rng, t: 0.0, cx: w * 0.5, base, size, sparks: clamp(sparks, 0.0, 3.0), wind: 1.0, accent: 0, flare: 0.0, embers: Vec::new(), puffs: Vec::new(), stars, spawn: 0.0, smoke: 0.0, glyphs: 0 }
    }

    fn height(&self) -> f32 {
        (0.40 * self.size * (1.0 + 0.24 * self.flare.min(2.0))).min(self.base - 0.07)
    }
    fn half_width(&self) -> f32 {
        0.10 * self.size * (1.0 + 0.10 * self.flare.min(2.0))
    }

    fn ember(&mut self, burst: bool) {
        if self.embers.len() >= 600 {
            return;
        }
        let (hf, wf) = (self.height(), self.half_width());
        let k = if burst { 1.6 } else { 1.0 };
        let e = Ember {
            x: self.cx + (self.rng.next() - 0.5) * wf * 1.3,
            y: self.base - hf * (0.12 + 0.55 * self.rng.next()),
            vx: (self.rng.next() - 0.5) * 0.09 * k,
            vy: -(0.13 + 0.20 * self.rng.next()) * k,
            age: 0.0,
            life: 0.9 + 2.3 * self.rng.next(),
            ph: self.rng.next() * 40.0,
        };
        self.embers.push(e);
    }
}

impl Stage for Fire {
    fn step(&mut self, dt: f32) {
        let dt = clamp(dt, 0.0, 0.05);
        self.t += dt as f64;
        self.flare *= (-dt / 1.6).exp();
        let (hf, wf) = (self.height(), self.half_width());
        self.spawn += dt * 9.0 * self.sparks * (0.7 + 1.6 * self.flare);
        while self.spawn >= 1.0 {
            self.spawn -= 1.0;
            self.ember(false);
        }
        let (wind, ts) = (self.wind, scroll(self.t, 0.8));
        for e in self.embers.iter_mut() {
            e.age += dt;
            let curl = vnoise(e.y * 9.0 + e.ph, ts) - 0.5;
            e.vx += (wind * 0.07 + curl * 0.5 - e.vx * 0.9) * dt;
            e.vy += (-0.03 - e.vy) * 0.6 * dt;
            e.x += e.vx * dt;
            e.y += e.vy * dt;
        }
        self.embers.retain(|e| e.age < e.life && e.y > -0.05);
        self.smoke += dt * 2.4 * self.size;
        while self.smoke >= 1.0 {
            self.smoke -= 1.0;
            if self.puffs.len() < 80 {
                let p = Puff { x: self.cx + wind * 0.10 * hf + (self.rng.next() - 0.5) * wf, y: self.base - hf * (0.85 + 0.2 * self.rng.next()), age: 0.0, life: 3.0 + 1.6 * self.rng.next(), ph: self.rng.next() };
                self.puffs.push(p);
            }
        }
        let sway = wrap(self.t, 0.7);
        for p in self.puffs.iter_mut() {
            p.age += dt;
            p.y -= (0.045 + 0.03 * p.ph) * dt;
            p.x += (wind * 0.05 + 0.02 * (sway + p.ph * 6.0).sin()) * dt;
        }
        self.puffs.retain(|p| p.age < p.life && p.y > -0.03);
    }

    fn render(&mut self) {
        self.g.load(&self.still);
        let (cols, rows, cw, ch) = (self.g.cols, self.g.rows, self.g.cw, self.g.ch);
        let (cx, base, size, t) = (self.cx, self.base, self.size, self.t);
        let (hf, wf) = (self.height(), self.half_width());
        let p = PAL[self.accent];
        let flick = 0.80 + 0.2 * vnoise(scroll(t, 7.0), 3.3) + 0.25 * self.flare.min(2.0);
        for st in self.stars.iter() {
            let tw = 0.5 + 0.5 * (wrap(t, (0.6 + st.k) as f64) + st.ph).sin();
            let c = if tw > 0.9 { b'*' } else if st.k > 0.5 { b'+' } else { b'.' };
            let b = 0.2 + 0.6 * tw;
            self.g.set(st.idx as usize, f32::MAX, c - 32, 150.0 * b, 160.0 * b, 200.0 * b);
        }
        // firelight pooled on the ground
        let pr = 0.36 * size.sqrt();
        let j0 = ((base / ch) as usize).min(rows - 1);
        for j in j0..rows {
            let y = (j as f32 + 0.5) * ch;
            let vy = (y - base - 0.02) / (pr * 0.42);
            if vy.abs() >= 1.0 {
                continue;
            }
            for i in 0..cols {
                let vx = ((i as f32 + 0.5) * cw - cx) / pr;
                let d = (vx * vx + vy * vy).sqrt();
                if d >= 1.0 {
                    continue;
                }
                let k = (1.0 - d) * (1.0 - d) * flick;
                if hash2(i * 3 + 1, j * 7 + 2) < 0.2 + 0.6 * k {
                    let gl = POOL[((k * 5.0) as usize).min(4)];
                    self.g.set(j * cols + i, 50.0, gl - 32, p[1][0] * k * 0.9, p[1][1] * k * 0.9, p[1][2] * k * 0.9);
                }
            }
        }
        // the flame
        let lean = self.wind * 0.16;
        let reach = wf * 1.9 + lean.abs() * hf * 1.1;
        let i0 = (((cx - reach) / cw).floor().max(0.0)) as usize;
        let i1 = (((cx + reach) / cw).floor() as usize).min(cols - 1);
        let ja = (((base - hf * 1.3) / ch).floor().max(0.0)) as usize;
        let jb = (((base + ch) / ch).floor() as usize).min(rows - 1);
        let (ns, ws) = (scroll(t, 2.6 * (0.6 + 0.4 * self.wind as f64)), scroll(t, 1.7));
        let tick = (t * 14.0) as usize % 4096;
        let gain = 0.92 + 0.3 * self.flare.min(2.0);
        for j in ja..=jb {
            let y = (j as f32 + 0.5) * ch;
            let h = (base - y) / hf;
            if h < -0.03 {
                continue;
            }
            let h0 = h.max(0.0);
            let prof = (1.0 - h0).max(0.0).powf(0.75) * (0.62 + 0.38 * sstep(0.0, 0.28, h0));
            if prof <= 0.01 {
                continue;
            }
            let sway = lean * h0 * h0 * hf + wf * 0.9 * h0 * (vnoise(h0 * 2.6 - ws + 64.0, 5.1) - 0.5);
            for i in i0..=i1 {
                let x = (i as f32 + 0.5) * cw;
                let d = (x - cx - sway) / (wf * prof);
                if d.abs() > 1.5 {
                    continue;
                }
                let n = fbm(x / wf * 1.15 + 31.0, y / hf * 2.4 + ns);
                let heat = ((1.0 - d * d) * 1.05 + (n - 0.5) * (0.9 + 1.5 * h0) - h0 * 0.30) * gain;
                if heat < 0.10 {
                    continue;
                }
                let heat = heat.min(1.0);
                let hs = hash2(i + tick * 7, j + tick * 13);
                let gl = if heat < 0.3 {
                    HAZE[(hs * 4.0) as usize % 4]
                } else if heat < 0.68 {
                    LICK[(hs * 6.0) as usize % 6]
                } else {
                    CORE[(((heat - 0.68) / 0.32 * 5.0) as usize).min(4)]
                };
                let c = ramp4(&p, heat);
                let k = 0.55 + 0.45 * heat;
                self.g.set(j * cols + i, 0.5, gl - 32, c[0] * k, c[1] * k, c[2] * k);
            }
        }
        // logs: one behind the flame, two crossed in front
        let lr = 0.018 * size.sqrt();
        let lit = 0.5 + 0.5 * flick;
        let wood = Fill { ramp: WOOD, c0: [96.0, 56.0, 30.0], c1: [156.0, 92.0, 44.0], b0: 0.5, b1: 0.9, edge: true, light: (0.0, -1.0), gain: lit };
        self.g.chain(&[cx - wf * 0.95, cx + wf * 0.9], &[base + 0.006, base - 0.020], &[lr * 0.9, lr * 0.8], 0.8, &wood);
        self.g.chain(&[cx - wf * 1.25, cx + wf * 0.7], &[base - 0.026, base + 0.030], &[lr, lr * 1.05], 0.3, &wood);
        self.g.chain(&[cx + wf * 1.25, cx - wf * 0.7], &[base - 0.022, base + 0.034], &[lr, lr * 1.05], 0.28, &wood);
        for k in 0..7usize {
            // embers glowing in the cracks of the front logs
            let u = (k as f32 + 0.5) / 7.0;
            let (x, y) = if k % 2 == 0 { (lerp(cx - wf * 1.1, cx + wf * 0.6, u), lerp(base - 0.022, base + 0.026, u)) } else { (lerp(cx + wf * 1.1, cx - wf * 0.6, u), lerp(base - 0.018, base + 0.030, u)) };
            let glow = 0.5 + 0.5 * (wrap(t, 2.0 + k as f64 * 0.37) + k as f32).sin();
            if glow > 0.35 {
                self.g.plot(x, y, 0.25, if glow > 0.75 { b'*' } else { b'+' }, [p[2][0] * glow, p[2][1] * glow, p[2][2] * glow]);
            }
        }
        // a ring of stones, the far ones behind the flame
        let (rx, ry) = (wf * 1.75, wf * 1.75 * 0.30);
        for k in 0..9usize {
            let a = k as f32 / 9.0 * TAU + 0.31;
            let (sx, sy) = (cx + rx * a.cos(), base + 0.024 + ry * a.sin());
            let r = 0.0125 * size.sqrt() * (0.8 + 0.5 * hash2(k, 77));
            let lx = clamp((cx - sx) / rx, -1.0, 1.0) * 0.8;
            self.g.disc(sx, sy, r, if a.sin() > 0.0 { 0.2 } else { 0.9 }, ROCK, [124.0, 106.0, 100.0], (lx, -0.6), 0.30 + 0.55 * lit);
        }
        for e in self.embers.iter() {
            let k = 1.0 - e.age / e.life;
            let tw = 0.6 + 0.4 * (wrap(t, 9.0) + e.ph).sin();
            let gl = if k > 0.66 { b'*' } else if k > 0.33 { b'+' } else { b'.' };
            let b = (0.35 + 0.65 * k) * tw;
            let c = [lerp(p[1][0], p[3][0], k) * b, lerp(p[1][1], p[3][1], k) * b, lerp(p[1][2], p[3][2], k) * b];
            self.g.plot(e.x, e.y, 0.1, gl, c);
        }
        for s in self.puffs.iter() {
            let f = (PI * s.age / s.life).sin() * 0.55;
            let gl = SMOKE[((s.ph * 4.0) as usize + (s.age * 1.5) as usize) % 4];
            self.g.plot(s.x, s.y, 0.6, gl, [96.0 * f, 98.0 * f, 112.0 * f]);
        }
        self.glyphs = self.g.count();
    }

    fn cells(&self) -> &[u8] {
        &self.g.cells
    }
    fn lure(&mut self, _x: f32, _y: f32) {
        self.flare = (self.flare + 1.0).min(2.0);
        for _ in 0..(36.0 * self.sparks) as usize {
            self.ember(true);
        }
    }
    fn stat(&self, i: u32) -> f32 {
        match i {
            0 => self.g.w,
            1 => 100.0 * clamp(0.6 + 0.2 * self.flare, 0.0, 1.0),
            3 => self.embers.len() as f32,
            4 => self.puffs.len() as f32,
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
    }
    fn finite(&self) -> bool {
        self.flare.is_finite() && self.embers.iter().all(|e| (e.x + e.y + e.vx + e.vy).is_finite()) && self.puffs.iter().all(|p| (p.x + p.y).is_finite())
    }
}
