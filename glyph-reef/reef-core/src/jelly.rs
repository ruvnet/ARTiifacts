//! Jellyfish drift: bells that pulse to climb, trailing tentacles and frilled oral arms.

use crate::gfx::{Fill, Grid};
use crate::{clamp, lerp, stroke, wrap, Rng, Stage};
use std::f32::consts::{PI, TAU};

const NT: usize = 16; // nodes per chain
const BELL: &[u8] = b" .,:;~=+*oO0@";
const FRILL: &[u8] = b" .:;~=*%#";
// dark, mid and bright tone for each colour family
const PAL: [[[f32; 3]; 3]; 4] = [
    [[34.0, 30.0, 112.0], [112.0, 122.0, 255.0], [218.0, 236.0, 255.0]],
    [[92.0, 26.0, 84.0], [255.0, 112.0, 172.0], [255.0, 228.0, 238.0]],
    [[14.0, 70.0, 86.0], [70.0, 222.0, 202.0], [222.0, 255.0, 246.0]],
    [[94.0, 52.0, 14.0], [255.0, 172.0, 62.0], [255.0, 242.0, 204.0]],
];

fn tone(p: &[[f32; 3]; 3], b: f32, dim: f32) -> [f32; 3] {
    let b = clamp(b, 0.0, 1.0);
    let (lo, hi, t) = if b < 0.5 { (p[0], p[1], b * 2.0) } else { (p[1], p[2], b * 2.0 - 1.0) };
    [lerp(lo[0], hi[0], t) * dim, lerp(lo[1], hi[1], t) * dim, lerp(lo[2], hi[2], t) * dim]
}

struct Chain {
    x: [f32; NT],
    y: [f32; NT],
    px: [f32; NT],
    py: [f32; NT],
    seg: f32,
    ang: f32,
    ph: f32,
}

struct Medusa {
    x: f32,
    y: f32,
    vx: f32,
    vy: f32,
    r: f32,
    z: f32,
    tilt: f32,
    phase: f32,
    rate: f32,
    hz: f32,
    c: f32,
    a: f32,
    b: f32,
    tx: f32,
    ty: f32,
    wait: f32,
    spin: f32,
    hue: usize,
    tent: Vec<Chain>,
    arms: Vec<Chain>,
}

struct Spark {
    x: f32,
    y: f32,
    vx: f32,
    vy: f32,
    life: f32,
    hue: usize,
}

pub struct Jelly {
    g: Grid,
    t: f64,
    rng: Rng,
    m: Vec<Medusa>,
    order: Vec<usize>,
    snow: Vec<[f32; 4]>,
    sparks: Vec<Spark>,
    drift: f32,
    glyphs: u32,
    called: f32,
}

fn rim(m: &Medusa, ang: f32) -> (f32, f32) {
    let (st, ct) = m.tilt.sin_cos();
    let (u, v) = (m.a * 0.95 * ang.cos(), -0.02 * m.r - 0.06 * m.r * ang.sin());
    (m.x + ct * u + st * v, m.y + st * u - ct * v)
}
fn mouth(m: &Medusa, ang: f32) -> (f32, f32) {
    let (st, ct) = m.tilt.sin_cos();
    let (u, v) = (m.a * 0.2 * ang.cos(), 0.04 * m.b);
    (m.x + ct * u + st * v, m.y + st * u - ct * v)
}

impl Jelly {
    pub fn new(cols: usize, rows: usize, aspect: f32, seed: u32, count: f32, tent_scale: f32) -> Jelly {
        let g = Grid::new(cols, rows, aspect);
        let w = g.w;
        let mut rng = Rng(if seed == 0 { 7 } else { seed });
        let n = (count.round() as usize).clamp(1, 5);
        let r0 = clamp(0.28 * w, 0.10, 0.18);
        let nt = ((14.0 * clamp(tent_scale, 0.3, 2.5)).round() as usize).clamp(4, 36);
        let mut m = Vec::with_capacity(n);
        for i in 0..n {
            let hero = i == 0;
            let r = if hero { r0 } else { r0 * (0.26 + 0.24 * rng.next()) };
            let z = if hero { 0.0 } else { 0.35 + 0.55 * rng.next() };
            let (x, y) = if hero { (w * 0.5, 0.38) } else { (w * (0.12 + 0.76 * rng.next()), 0.12 + 0.7 * rng.next()) };
            let mut me = Medusa {
                x,
                y,
                vx: 0.0,
                vy: 0.0,
                r,
                z,
                tilt: 0.0,
                phase: rng.next(),
                rate: if hero { 0.62 } else { 0.7 + 0.3 * rng.next() },
                hz: 0.0,
                c: 0.0,
                a: r,
                b: r * 0.8,
                tx: x,
                ty: y,
                wait: 2.0 + 4.0 * rng.next(),
                spin: rng.next() * TAU,
                hue: if hero { 0 } else { 1 + (i - 1) % 3 },
                tent: Vec::new(),
                arms: Vec::new(),
            };
            let count_t = if hero { nt } else { (nt / 2).max(4) };
            for k in 0..count_t {
                let ang = (k as f32 + 0.5) / count_t as f32 * TAU;
                let seg = r * (0.13 + 0.09 * rng.next());
                let (rx, ry) = rim(&me, ang);
                let mut c = Chain { x: [rx; NT], y: [ry; NT], px: [rx; NT], py: [ry; NT], seg, ang, ph: rng.next() * TAU };
                for q in 0..NT {
                    c.y[q] = ry + q as f32 * seg;
                    c.py[q] = c.y[q];
                }
                me.tent.push(c);
            }
            for k in 0..4 {
                let ang = k as f32 / 4.0 * TAU + 0.4;
                let seg = r * (0.085 + 0.02 * rng.next());
                let (rx, ry) = mouth(&me, ang);
                let mut c = Chain { x: [rx; NT], y: [ry; NT], px: [rx; NT], py: [ry; NT], seg, ang, ph: rng.next() * TAU };
                for q in 0..NT {
                    c.y[q] = ry + q as f32 * seg;
                    c.py[q] = c.y[q];
                }
                me.arms.push(c);
            }
            m.push(me);
        }
        let mut order: Vec<usize> = (0..n).collect();
        order.sort_by(|&p, &q| m[q].z.partial_cmp(&m[p].z).unwrap_or(std::cmp::Ordering::Equal));
        let ns = (80.0 * (w / 0.56).max(1.0)) as usize;
        let snow = (0..ns).map(|_| [rng.next() * w, rng.next(), rng.next(), rng.next() * TAU]).collect();
        let mut s = Jelly { g, t: 0.0, rng, m, order, snow, sparks: Vec::with_capacity(96), drift: 1.0, glyphs: 0, called: 0.0 };
        for _ in 0..240 {
            s.step_inner(1.0 / 60.0);
        }
        s
    }

    fn step_inner(&mut self, dt: f32) {
        let dt = clamp(dt, 0.0, 0.05);
        self.t += dt as f64;
        let w = self.g.w;
        self.called = (self.called - dt).max(0.0);
        let sway = wrap(self.t, 0.31);
        let tw = wrap(self.t, 1.9);
        for i in 0..self.m.len() {
            let hero = i == 0;
            let called = self.called > 0.0;
            let m = &mut self.m[i];
            // choose where to go
            m.wait -= dt;
            let (dx, dy) = (m.tx - m.x, m.ty - m.y);
            let dist = (dx * dx + dy * dy).sqrt();
            if !(hero && called) && (m.wait <= 0.0 || dist < 0.03) {
                let (a, b, c) = (self.rng.next(), self.rng.next(), self.rng.next());
                if hero {
                    m.tx = w * (0.36 + 0.28 * a);
                    m.ty = 0.28 + 0.2 * b;
                } else {
                    m.tx = w * (0.08 + 0.84 * a);
                    m.ty = 0.1 + 0.62 * b;
                }
                m.wait = 6.0 + 8.0 * c;
            }
            // lean toward the target, pulse harder when it is above
            let above = dy < -0.015;
            let want = if above { clamp(dx.atan2(-dy), -0.5, 0.5) } else { clamp(dx * 4.0, -0.4, 0.4) };
            m.tilt += (want - m.tilt) * (1.0 - (-dt / 1.3).exp());
            let urge = if above { clamp(0.55 + dist * 3.0, 0.55, 1.3) } else { 0.5 };
            m.hz = m.rate * urge;
            let before = m.phase;
            m.phase += dt * m.hz;
            let mut beat = false;
            if m.phase >= 1.0 {
                m.phase -= 1.0;
                beat = true;
            }
            let _ = before;
            let p = m.phase;
            m.c = if p < 0.38 {
                let s = (PI * p / 0.38).sin();
                s * s
            } else {
                0.0
            };
            let thrust = if p < 0.19 { (PI * p / 0.19).sin() } else { 0.0 } * if above { 1.0 } else { 0.22 };
            let (st, ct) = m.tilt.sin_cos();
            let acc = 0.30 * (m.r / 0.14).sqrt();
            m.vx += st * thrust * acc * dt;
            m.vy += -ct * thrust * acc * dt;
            m.vy += 0.012 * dt;
            let drag = (-dt / 1.1).exp();
            m.vx *= drag;
            m.vy *= drag;
            m.x += (m.vx + 0.012 * self.drift * (sway + i as f32 * 1.7).sin()) * dt;
            m.y += m.vy * dt;
            m.x = clamp(m.x, 0.06 * w, 0.94 * w);
            m.y = clamp(m.y, 0.1, 0.78);
            m.a = m.r * (1.0 - 0.22 * m.c);
            m.b = m.r * (0.8 + 0.16 * m.c);
            m.spin = (m.spin + dt * 0.25) % TAU;
            if beat && self.sparks.len() < 90 {
                let k = if hero { 5 } else { 2 };
                for _ in 0..k {
                    let ang = self.rng.next() * TAU;
                    let (sx, sy) = rim(m, ang);
                    self.sparks.push(Spark { x: sx, y: sy, vx: ang.cos() * 0.03, vy: 0.02 + 0.03 * self.rng.next(), life: 0.0, hue: m.hue });
                }
            }
            // trailing chains: pinned at the bell, dragged by the water behind it
            let damp = 0.012f32.powf(dt);
            let (lx, ly) = (ct, st);
            for (set, wide) in [(0usize, false), (1usize, true)] {
                let count = if set == 0 { m.tent.len() } else { m.arms.len() };
                for ci in 0..count {
                    let ang = if set == 0 { m.tent[ci].ang } else { m.arms[ci].ang };
                    let (rx, ry) = if wide { mouth(m, ang) } else { rim(m, ang) };
                    let c = if set == 0 { &mut m.tent[ci] } else { &mut m.arms[ci] };
                    c.x[0] = rx;
                    c.y[0] = ry;
                    for q in 1..NT {
                        let tq = q as f32 / (NT - 1) as f32;
                        let (x, y) = (c.x[q], c.y[q]);
                        let (mut vx, mut vy) = ((x - c.px[q]) * damp, (y - c.py[q]) * damp);
                        let wave = (tw - q as f32 * 0.55 + c.ph).sin() * tq * if wide { 0.05 } else { 0.035 } * (0.4 + 0.6 * self.drift);
                        vx += (lx * wave + 0.004 * self.drift * (sway + c.ph).sin()) * dt;
                        vy += (ly * wave + 0.02) * dt;
                        c.px[q] = x;
                        c.py[q] = y;
                        c.x[q] = x + vx;
                        c.y[q] = y + vy;
                    }
                    for q in 1..NT - 1 {
                        c.x[q] += 0.22 * ((c.x[q - 1] + c.x[q + 1]) * 0.5 - c.x[q]);
                        c.y[q] += 0.22 * ((c.y[q - 1] + c.y[q + 1]) * 0.5 - c.y[q]);
                    }
                    for _ in 0..2 {
                        for q in 1..NT {
                            let (ex, ey) = (c.x[q] - c.x[q - 1], c.y[q] - c.y[q - 1]);
                            let d = (ex * ex + ey * ey).sqrt().max(1e-6);
                            let k = (d - c.seg) / d;
                            c.x[q] -= ex * k;
                            c.y[q] -= ey * k;
                        }
                    }
                }
            }
        }
        for p in self.snow.iter_mut() {
            p[1] += (0.006 + 0.01 * p[2]) * dt;
            p[0] += 0.006 * self.drift * (sway + p[3]).sin() * dt;
            if p[1] > 1.0 {
                p[1] = 0.0;
                p[0] = self.rng.next() * w;
            }
        }
        for s in self.sparks.iter_mut() {
            s.life += dt;
            s.x += s.vx * dt;
            s.y += s.vy * dt;
        }
        self.sparks.retain(|s| s.life < 1.6);
    }

    fn draw_bell(g: &mut Grid, m: &Medusa, dim: f32) {
        let (st, ct) = m.tilt.sin_cos();
        let (ax, ay) = (st, -ct);
        let (lx, ly) = (ct, st);
        let (a, b) = (m.a, m.b);
        let pal = &PAL[m.hue];
        let reach = m.r * 1.2;
        let i0 = (((m.x - reach) / g.cw).floor() as i32).max(0);
        let i1 = (((m.x + reach) / g.cw).floor() as i32).min(g.cols as i32 - 1);
        let j0 = (((m.y - reach) / g.ch).floor() as i32).max(0);
        let j1 = (((m.y + reach) / g.ch).floor() as i32).min(g.rows as i32 - 1);
        for j in j0..=j1 {
            let wy = (j as f32 + 0.5) * g.ch;
            for i in i0..=i1 {
                let wx = (i as f32 + 0.5) * g.cw;
                let (dx, dy) = (wx - m.x, wy - m.y);
                let (u, v) = (dx * lx + dy * ly, dx * ax + dy * ay);
                let idx = j as usize * g.cols + i as usize;
                if v >= 0.0 {
                    let (xu, yv) = (u / a, v / b);
                    let q = xu * xu + yv * yv;
                    if q > 1.0 {
                        continue;
                    }
                    let nz = (1.0 - q).sqrt();
                    let (gu, gv) = (xu / a, yv / b);
                    let gl = (gu * gu + gv * gv).sqrt().max(1e-6);
                    let (nx, ny) = ((lx * gu + ax * gv) / gl, (ly * gu + ay * gv) / gl);
                    let ext = nx.abs() * g.cw + ny.abs() * g.ch;
                    let az = nz.atan2(xu);
                    let cn = (az * 8.0 + m.spin).cos().max(0.0);
                    let canal = cn * cn * cn * cn;
                    let gonad = (yv - 0.78).abs() < 0.08 && (az * 4.0 + m.spin * 0.5).cos() > 0.1 && nz > 0.25;
                    let margin = if yv < 0.14 { 1.0 - yv / 0.14 } else { 0.0 };
                    let fres = (1.0 - nz) * (1.0 - nz).sqrt();
                    let rim3 = (1.0 - nz * nz).max(0.0).sqrt();
                    let lit = (-0.42 * nx * rim3 - 0.66 * ny * rim3 + 0.6 * nz).max(0.0);
                    let mut bb = 0.16 + 0.5 * fres + 0.3 * lit + 0.22 * canal + 0.24 * margin + 0.2 * m.c + if gonad { 0.3 } else { 0.0 };
                    let glyph = if (1.0 - q.sqrt()) * a.min(b) < ext * 0.9 {
                        bb = bb.max(0.72 + 0.2 * m.c);
                        stroke(-ny, nx)
                    } else {
                        BELL[((clamp(bb, 0.0, 0.999)) * BELL.len() as f32) as usize] - 32
                    };
                    let mut c = tone(pal, bb, dim);
                    if gonad {
                        c = [c[0] * 0.6 + 100.0 * dim, c[1] * 0.75 + 30.0 * dim, c[2] * 0.8 + 50.0 * dim];
                    }
                    g.set(idx, 0.0, glyph, c[0], c[1], c[2]);
                } else {
                    // scalloped margin under the rim
                    let xu = u / a;
                    if xu.abs() > 1.0 {
                        continue;
                    }
                    let lap = 0.5 + 0.5 * (xu * PI * 7.0 + m.spin).cos();
                    let deep = b * (0.05 + 0.08 * lap) * (1.0 + 0.6 * m.c) * (1.0 - xu * xu).max(0.0).sqrt().max(0.35);
                    if -v > deep {
                        continue;
                    }
                    let c = tone(pal, 0.5 + 0.3 * lap, dim);
                    g.set(idx, 0.0, if lap > 0.55 { b'v' } else { b'"' } - 32, c[0], c[1], c[2]);
                }
            }
        }
    }

    fn draw_medusa(g: &mut Grid, m: &Medusa) {
        let dim = 1.0 - 0.62 * m.z;
        let pal = &PAL[m.hue];
        let hi = tone(pal, 0.62, dim);
        let lo = tone(pal, 0.12, dim * 0.8);
        let strands = |g: &mut Grid, front: bool| {
            for c in m.tent.iter().filter(|c| (c.ang.sin() >= 0.0) == front) {
                let k = if front { 1.0 } else { 0.55 };
                for q in 0..NT - 1 {
                    let (t0, t1) = (q as f32 / (NT - 1) as f32, (q + 1) as f32 / (NT - 1) as f32);
                    let c0 = [lerp(hi[0], lo[0], t0) * k, lerp(hi[1], lo[1], t0) * k, lerp(hi[2], lo[2], t0) * k];
                    let c1 = [lerp(hi[0], lo[0], t1) * k, lerp(hi[1], lo[1], t1) * k, lerp(hi[2], lo[2], t1) * k];
                    g.line(c.x[q], c.y[q], c.x[q + 1], c.y[q + 1], 0.0, c0, c1);
                }
            }
        };
        strands(g, false);
        Jelly::draw_bell(g, m, dim);
        let mut rs = [0.0f32; NT];
        for q in 0..NT {
            let tq = q as f32 / (NT - 1) as f32;
            rs[q] = m.r * (0.085 - 0.06 * tq) * (1.0 + 0.25 * (tq * 14.0).sin());
        }
        let fill = Fill { ramp: FRILL, c0: tone(pal, 0.85, 1.0), c1: tone(pal, 0.3, 1.0), b0: 0.95, b1: 0.25, edge: m.r > 0.05, light: (-0.55, -0.83), gain: dim };
        for c in m.arms.iter() {
            g.chain(&c.x, &c.y, &rs, 0.0, &fill);
        }
        strands(g, true);
    }
}

impl Stage for Jelly {
    fn step(&mut self, dt: f32) {
        self.step_inner(dt);
    }
    fn render(&mut self) {
        self.g.clear();
        for p in self.snow.iter() {
            let tw = 0.5 + 0.5 * (wrap(self.t, (0.5 + p[2]) as f64) + p[3]).sin();
            let ch = if tw > 0.95 { b'+' } else if p[2] > 0.7 { b'\'' } else { b'.' };
            let b = 0.3 + 0.7 * tw;
            self.g.plot(p[0], p[1], 1.0, ch, [40.0 * b, 70.0 * b, 130.0 * b]);
        }
        for q in 0..self.order.len() {
            Jelly::draw_medusa(&mut self.g, &self.m[self.order[q]]);
        }
        for s in self.sparks.iter() {
            let k = 1.0 - s.life / 1.6;
            let c = tone(&PAL[s.hue], 0.55 + 0.45 * k, k);
            self.g.plot(s.x, s.y, 0.0, if k > 0.7 { b'*' } else if k > 0.35 { b'+' } else { b'.' }, c);
        }
        self.glyphs = self.g.count();
    }
    fn cells(&self) -> &[u8] {
        &self.g.cells
    }
    fn lure(&mut self, x: f32, y: f32) {
        let w = self.g.w;
        self.m[0].tx = clamp(x, 0.1 * w, 0.9 * w);
        self.m[0].ty = clamp(y, 0.14, 0.7);
        self.called = 9.0;
    }
    fn stat(&self, i: u32) -> f32 {
        match i {
            0 => self.g.w,
            1 => self.m[0].hz,
            3 => self.m.iter().map(|m| m.tent.len()).sum::<usize>() as f32,
            4 => self.m.len() as f32,
            5 => self.glyphs as f32,
            6 => self.t as f32,
            7 => self.m[0].x,
            8 => self.m[0].y,
            _ => 0.0,
        }
    }
    fn set(&mut self, param: u32, v: f32) {
        if param == 0 && v.is_finite() {
            self.drift = clamp(v, 0.0, 3.0);
        }
        if param == 1 && v.is_finite() {
            let base = clamp(v, 0.0, 3.0) as usize;
            for (i, m) in self.m.iter_mut().enumerate() {
                m.hue = (base + i) % 4;
            }
        }
    }
    fn finite(&self) -> bool {
        self.m.iter().all(|m| (m.x + m.y + m.vx + m.vy + m.tilt).is_finite() && m.tent.iter().chain(m.arms.iter()).all(|c| c.x.iter().chain(c.y.iter()).all(|v| v.is_finite())))
    }
}
