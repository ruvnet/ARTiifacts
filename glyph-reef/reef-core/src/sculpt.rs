//! Sculpt: a turning solid, sphere-traced once per cell and shaded into glyphs, with its
//! silhouette and inner creases picked out as strokes.

use crate::gfx::Grid;
use crate::{clamp, hash2, lerp, stroke, wrap, Rng, Stage};
use std::f32::consts::{FRAC_PI_2, TAU};

const RAMP: &[u8] = b".,:;-~=+*cox%#8&@";
const RB: f32 = 1.10; // every form fits inside this radius
const MAXS: usize = 30;
// materials: shadow, body, highlight
const MAT: [[[f32; 3]; 3]; 4] = [
    [[40.0, 52.0, 96.0], [150.0, 176.0, 226.0], [244.0, 250.0, 255.0]],
    [[96.0, 50.0, 8.0], [232.0, 162.0, 40.0], [255.0, 240.0, 170.0]],
    [[6.0, 64.0, 52.0], [40.0, 190.0, 130.0], [206.0, 255.0, 220.0]],
    [[90.0, 20.0, 50.0], [236.0, 96.0, 140.0], [255.0, 226.0, 232.0]],
];

struct Mote {
    x: f32,
    y: f32,
    vy: f32,
    ph: f32,
    near: bool,
}

pub struct Sculpt {
    g: Grid,
    t: f64,
    form: u32,
    finish: u32,
    accent: usize,
    spin: f32,
    kick: f32,
    yaw: f32,
    cx: f32,
    cy: f32,
    s: f32,
    blobs: [[f32; 4]; 4],
    depth: Vec<f32>,
    motes: Vec<Mote>,
    glyphs: u32,
}

/// sin(x), good to about 0.1%: enough for a surface, and far cheaper than the library call.
#[inline(always)]
fn fsin(x: f32) -> f32 {
    let mut y = x * (1.0 / TAU);
    y -= (y + 0.5).floor();
    let z = 16.0 * y * (0.5 - y.abs());
    0.225 * (z * z.abs() - z) + z
}
#[inline(always)]
fn fcos(x: f32) -> f32 {
    fsin(x + FRAC_PI_2)
}
#[inline(always)]
fn smin(a: f32, b: f32, k: f32) -> f32 {
    let h = (k - (a - b).abs()).max(0.0) / k;
    a.min(b) - h * h * k * 0.25
}

impl Sculpt {
    pub fn new(cols: usize, rows: usize, aspect: f32, seed: u32, form: f32, finish: f32) -> Sculpt {
        let g = Grid::new(cols, rows, aspect);
        let mut rng = Rng(seed ^ 0x5C01_97ED);
        let w = g.w;
        let mut motes = Vec::new();
        for _ in 0..36 {
            motes.push(Mote { x: rng.next() * w, y: rng.next(), vy: 0.008 + 0.022 * rng.next(), ph: rng.next() * TAU, near: rng.next() < 0.3 });
        }
        let depth = vec![f32::INFINITY; g.cols * g.rows];
        let mut s = Sculpt { g, t: 0.0, form: clamp(form, 0.0, 4.0) as u32, finish: clamp(finish, 0.0, 2.0) as u32, accent: 0, spin: 1.0, kick: 0.0, yaw: 0.6, cx: w * 0.5, cy: 0.46, s: (w * 0.42).min(0.30), blobs: [[0.0; 4]; 4], depth, motes, glyphs: 0 };
        s.place_blobs();
        s
    }

    fn place_blobs(&mut self) {
        let t = self.t;
        for (k, b) in self.blobs.iter_mut().enumerate() {
            let f = k as f64;
            *b = [0.50 * wrap(t, 0.61 + 0.13 * f).sin(), 0.46 * (wrap(t, 0.47 + 0.11 * f) + k as f32 * 1.7).sin(), 0.50 * (wrap(t, 0.53 - 0.07 * f) + k as f32 * 2.3).cos(), [0.40, 0.34, 0.30, 0.36][k]];
        }
    }

    #[inline(always)]
    fn sdf(&self, x: f32, y: f32, z: f32) -> f32 {
        match self.form {
            1 => {
                // two linked rings
                let ax = x + 0.32;
                let qa = (ax * ax + z * z).sqrt() - 0.52;
                let bx = x - 0.32;
                let qb = (bx * bx + y * y).sqrt() - 0.52;
                ((qa * qa + y * y).sqrt() - 0.17).min((qb * qb + z * z).sqrt() - 0.17)
            }
            2 => {
                // a gyroid sheet trimmed to a ball
                let k = 4.4;
                let g = fsin(k * x) * fcos(k * y) + fsin(k * y) * fcos(k * z) + fsin(k * z) * fcos(k * x);
                (g.abs() / k * 0.62 - 0.045).max((x * x + y * y + z * z).sqrt() - 0.98)
            }
            3 => {
                let mut d = 9.0f32;
                for b in self.blobs.iter() {
                    let (dx, dy, dz) = (x - b[0], y - b[1], z - b[2]);
                    d = smin(d, (dx * dx + dy * dy + dz * dz).sqrt() - b[3], 0.30);
                }
                d
            }
            4 => {
                // a rounded cube with a ball carved out of its middle
                let (qx, qy, qz) = (x.abs() - 0.56, y.abs() - 0.56, z.abs() - 0.56);
                let out = (qx.max(0.0).powi(2) + qy.max(0.0).powi(2) + qz.max(0.0).powi(2)).sqrt();
                let cube = out + qx.max(qy).max(qz).min(0.0) - 0.07;
                cube.max(0.74 - (x * x + y * y + z * z).sqrt())
            }
            _ => {
                let q = (x * x + z * z).sqrt() - 0.66;
                (q * q + y * y).sqrt() - 0.30
            }
        }
    }

    fn rate(&self) -> f32 {
        0.55 * self.spin + self.kick
    }
}

impl Stage for Sculpt {
    fn step(&mut self, dt: f32) {
        let dt = clamp(dt, 0.0, 0.05);
        self.t += dt as f64;
        self.yaw = (self.yaw + self.rate() * dt).rem_euclid(TAU);
        self.kick *= (-dt / 1.3).exp();
        let w = self.g.w;
        for m in self.motes.iter_mut() {
            m.y -= m.vy * dt;
            if m.y < -0.02 {
                m.y = 1.02;
                m.x = (m.x + 0.37 * w) % w;
            }
        }
    }

    fn render(&mut self) {
        self.g.clear();
        if self.form == 3 {
            self.place_blobs();
        }
        let (cols, rows, cw, ch) = (self.g.cols, self.g.rows, self.g.cw, self.g.ch);
        let (cx, cy, s, t) = (self.cx, self.cy, self.s, self.t);
        let mat = MAT[self.accent];
        for m in self.motes.iter() {
            let tw = 0.5 + 0.5 * (wrap(t, 1.3) + m.ph).sin();
            let b = 0.18 + 0.4 * tw;
            self.g.plot(m.x + 0.01 * (wrap(t, 0.4) + m.ph).sin(), m.y, if m.near { -5.0 } else { 50.0 }, if tw > 0.8 { b'+' } else { b'.' }, [mat[1][0] * b, mat[1][1] * b, mat[1][2] * b]);
        }
        // a pool of shadow on the unseen floor
        let (fy, frx, fry) = (cy + s * 1.30, s * 0.95, s * 0.10);
        let (fi0, fi1) = ((((cx - frx) / cw).max(0.0)) as usize, (((cx + frx) / cw) as usize).min(cols - 1));
        let (fj0, fj1) = ((((fy - fry) / ch).max(0.0)) as usize, (((fy + fry) / ch) as usize).min(rows - 1));
        for j in fj0..=fj1 {
            for i in fi0..=fi1 {
                let (ux, uy) = (((i as f32 + 0.5) * cw - cx) / frx, ((j as f32 + 0.5) * ch - fy) / fry);
                let d = (ux * ux + uy * uy).sqrt();
                if d < 1.0 && hash2(i * 3 + 1, j * 5 + 2) < 0.16 + 0.7 * (1.0 - d) {
                    let k = 0.7 + 0.9 * (1.0 - d);
                    self.g.set(j * cols + i, 40.0, b".:-="[((1.0 - d) * 4.0) as usize % 4] - 32, mat[0][0] * k, mat[0][1] * k, mat[0][2] * k);
                }
            }
        }

        let pitch = 0.50 + 0.28 * wrap(t, 0.23).sin();
        let (sa, ca) = pitch.sin_cos();
        let (sb, cb) = self.yaw.sin_cos();
        // object to view: a yaw about the vertical axis, then a pitch toward the viewer
        let m = [[cb, 0.0, sb], [sa * sb, ca, -sa * cb], [-ca * sb, sa, ca * cb]];
        let d = [m[2][0], m[2][1], m[2][2]];
        let relax = match self.form {
            2 => 0.75,
            3 => 0.9,
            _ => 1.0,
        };
        let reach = RB * s;
        let i0 = (((cx - reach) / cw).floor().max(0.0)) as usize;
        let i1 = (((cx + reach) / cw).floor() as usize).min(cols - 1);
        let j0 = (((cy - reach) / ch).floor().max(0.0)) as usize;
        let j1 = (((cy + reach) / ch).floor() as usize).min(rows - 1);
        for j in j0..=j1 {
            for i in i0..=i1 {
                let idx = j * cols + i;
                self.depth[idx] = f32::INFINITY;
                let (qx, qy) = (((i as f32 + 0.5) * cw - cx) / s, -((j as f32 + 0.5) * ch - cy) / s);
                let q2 = qx * qx + qy * qy;
                if q2 >= RB * RB {
                    continue;
                }
                let half = (RB * RB - q2).sqrt();
                let ox = m[0][0] * qx + m[1][0] * qy - m[2][0] * half;
                let oy = m[0][1] * qx + m[1][1] * qy - m[2][1] * half;
                let oz = m[0][2] * qx + m[1][2] * qy - m[2][2] * half;
                let (mut tt, mut hit, mut steps) = (0.0f32, false, 0usize);
                while steps < MAXS {
                    let dist = self.sdf(ox + d[0] * tt, oy + d[1] * tt, oz + d[2] * tt);
                    if dist < 0.006 {
                        hit = true;
                        break;
                    }
                    tt += dist * relax;
                    if tt > 2.0 * half {
                        break;
                    }
                    steps += 1;
                }
                if !hit {
                    continue;
                }
                let (px, py, pz) = (ox + d[0] * tt, oy + d[1] * tt, oz + d[2] * tt);
                let e = 0.012;
                let (f1, f2, f3, f4) = (self.sdf(px + e, py - e, pz - e), self.sdf(px - e, py - e, pz + e), self.sdf(px - e, py + e, pz - e), self.sdf(px + e, py + e, pz + e));
                let (mut nx, mut ny, mut nz) = (f1 - f2 - f3 + f4, -f1 - f2 + f3 + f4, -f1 + f2 - f3 + f4);
                let inv = 1.0 / (nx * nx + ny * ny + nz * nz).sqrt().max(1e-6);
                nx *= inv;
                ny *= inv;
                nz *= inv;
                let vx = m[0][0] * nx + m[0][1] * ny + m[0][2] * nz;
                let vy = m[1][0] * nx + m[1][1] * ny + m[1][2] * nz;
                let vz = m[2][0] * nx + m[2][1] * ny + m[2][2] * nz;
                let diff = (-0.47 * vx + 0.66 * vy - 0.59 * vz).max(0.0);
                let ao = 1.0 - 0.5 * steps as f32 / MAXS as f32;
                let fres = (1.0 + vz).clamp(0.0, 1.0).powi(3);
                let mut b = 0.10 + 0.78 * diff * ao + 0.10 * fres;
                let mut spec = 0.0;
                if self.finish == 1 {
                    spec = (-0.2634 * vx + 0.3698 * vy - 0.8910 * vz).max(0.0).powi(28);
                    b += 0.55 * spec;
                } else if self.finish == 2 && fsin(py * 22.0) < 0.0 {
                    b *= 0.42; // alternate bands fall back, like turned rings
                }
                let b = clamp(b, 0.03, 0.999);
                let (lo, hi, u) = if b < 0.5 { (mat[0], mat[1], b / 0.5) } else { (mat[1], mat[2], (b - 0.5) / 0.5) };
                let k = 0.5 + 0.5 * b;
                let gl = RAMP[(b * RAMP.len() as f32) as usize];
                self.depth[idx] = tt - half;
                self.g.set(idx, tt - half, gl - 32, (lerp(lo[0], hi[0], u) * k + spec * 90.0).min(255.0), (lerp(lo[1], hi[1], u) * k + spec * 90.0).min(255.0), (lerp(lo[2], hi[2], u) * k + spec * 90.0).min(255.0));
            }
        }
        // wherever a cell sits well in front of a neighbour, stroke along that boundary
        for j in j0..=j1 {
            for i in i0..=i1 {
                let idx = j * cols + i;
                let z = self.depth[idx];
                if !z.is_finite() {
                    continue;
                }
                let (mut ox, mut oy, mut any) = (0.0f32, 0.0f32, false);
                for (di, dj) in [(-1i32, 0i32), (1, 0), (0, -1), (0, 1), (-1, -1), (1, -1), (-1, 1), (1, 1)] {
                    let (ni, nj) = (i as i32 + di, j as i32 + dj);
                    let far = if ni < i0 as i32 || ni > i1 as i32 || nj < j0 as i32 || nj > j1 as i32 { true } else { self.depth[nj as usize * cols + ni as usize] > z + 0.22 };
                    if far {
                        ox += di as f32 * cw;
                        oy += dj as f32 * ch;
                        any = any || di == 0 || dj == 0;
                    }
                }
                if any && (ox != 0.0 || oy != 0.0) {
                    let o = idx << 2;
                    let c = &mut self.g.cells;
                    c[o + 3] = stroke(-oy, ox);
                    for q in 0..3 {
                        c[o + q] = ((c[o + q] as f32 * 0.6 + mat[2][q] * 0.42).min(255.0)) as u8;
                    }
                }
            }
        }
        self.glyphs = self.g.count();
    }

    fn cells(&self) -> &[u8] {
        &self.g.cells
    }
    fn lure(&mut self, x: f32, _y: f32) {
        self.kick = clamp(self.kick + if x < self.cx { -2.2 } else { 2.2 }, -5.0, 5.0);
    }
    fn stat(&self, i: u32) -> f32 {
        match i {
            0 => self.g.w,
            1 => self.rate().to_degrees(),
            3 => self.form as f32,
            4 => self.motes.len() as f32,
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
        (self.yaw + self.kick).is_finite() && self.motes.iter().all(|m| (m.x + m.y).is_finite())
    }
}
