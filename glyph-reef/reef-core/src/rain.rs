//! Night rain: a walker under an umbrella, street lamps sliding past, a far skyline in parallax.

use crate::gfx::{Fill, Grid};
use crate::{clamp, hash2, wrap, Rng, Stage};
use std::f32::consts::{PI, TAU};

const COAT: &[u8] = b" .:;=+x%#@";
const SKIN: &[u8] = b":;oO0@";
const WET: &[u8] = b"-_~.-=_";
const CANOPY: [[f32; 3]; 4] = [[214.0, 44.0, 54.0], [238.0, 192.0, 44.0], [44.0, 196.0, 184.0], [156.0, 92.0, 238.0]];
const YG: f32 = 0.82; // kerb line
const LAMP_GAP: f32 = 0.62;
const CAN_RX: f32 = 0.086; // umbrella half-width and height
const CAN_RY: f32 = 0.056;
const LAMP_H: f32 = 0.50;

struct Drop {
    x: f32,
    y: f32,
    v: f32,
    len: f32,
    floor: f32,
    layer: u8,
}
struct Splash {
    x: f32,
    y: f32,
    age: f32,
}
struct Tower {
    x: f32,
    w: f32,
    top: f32,
    seed: usize,
}
struct Pose {
    hip: (f32, f32),
    neck: (f32, f32),
    head: (f32, f32),
    knee: [(f32, f32); 2],
    ankle: [(f32, f32); 2],
    sh: (f32, f32),
    elbow: [(f32, f32); 2],
    hand: [(f32, f32); 2],
    hem: (f32, f32),
    can: (f32, f32),
    tilt: f32,
}

pub struct Rain {
    g: Grid,
    t: f64,
    rng: Rng,
    drops: Vec<Drop>,
    splashes: Vec<Splash>,
    towers: Vec<Tower>,
    span: f32,
    scroll: f64,
    phase: f32,
    pace: f32,
    wind: f32,
    flash: f32,
    bolt: Vec<(f32, f32)>,
    drip: [f32; 3],
    xw: f32,
    fs: f32,
    accent: usize,
    glyphs: u32,
}

fn ik(h: (f32, f32), f: (f32, f32), l1: f32, l2: f32) -> (f32, f32) {
    let (dx, dy) = (f.0 - h.0, f.1 - h.1);
    let d = clamp((dx * dx + dy * dy).sqrt(), 1e-4, l1 + l2 - 1e-4);
    let a = clamp((l1 * l1 + d * d - l2 * l2) / (2.0 * l1 * d), -1.0, 1.0).acos();
    let base = dy.atan2(dx);
    let p = (h.0 + l1 * (base + a).cos(), h.1 + l1 * (base + a).sin());
    let q = (h.0 + l1 * (base - a).cos(), h.1 + l1 * (base - a).sin());
    if p.0 > q.0 { p } else { q } // the knee always bends forward
}

impl Rain {
    pub fn new(cols: usize, rows: usize, aspect: f32, seed: u32, amount: f32, wind: f32) -> Rain {
        let g = Grid::new(cols, rows, aspect);
        let w = g.w;
        let mut rng = Rng(if seed == 0 { 7 } else { seed });
        let mut towers = Vec::new();
        let mut x = 0.0;
        while x < 2.6 * w + 1.2 {
            let tw = 0.07 + 0.10 * rng.next();
            towers.push(Tower { x, w: tw, top: 0.46 + 0.26 * rng.next(), seed: (rng.next() * 9000.0) as usize });
            x += tw + 0.022 * rng.next();
        }
        let nd = (300.0 * clamp(amount, 0.1, 4.0) * (w / 0.6).max(1.0)) as usize;
        let mut s = Rain { g, t: 0.0, rng, drops: Vec::with_capacity(nd), splashes: Vec::with_capacity(160), towers, span: x, scroll: 0.0, phase: 0.0, pace: 1.0, wind: clamp(wind, 0.0, 3.0), flash: 0.0, bolt: Vec::new(), drip: [0.3, 0.9, 1.4], xw: clamp(0.42 * w, 0.2, w - 0.2), fs: if w > 1.0 { 1.3 } else { 1.0 }, accent: 0, glyphs: 0 };
        for i in 0..nd {
            let layer = if i % 10 < 4 { 0 } else if i % 10 < 8 { 1 } else { 2 };
            let mut d = Drop { x: 0.0, y: 0.0, v: 0.0, len: 0.0, floor: 0.0, layer };
            s.respawn(&mut d);
            d.y = s.rng.next() * d.floor;
            s.drops.push(d);
        }
        for _ in 0..90 {
            s.step(1.0 / 60.0);
        }
        s
    }

    fn respawn(&mut self, d: &mut Drop) {
        let (a, b, c) = (self.rng.next(), self.rng.next(), self.rng.next());
        let near = d.layer as f32 * 0.5;
        d.x = a * (self.g.w + 0.5) - 0.1;
        d.len = 0.022 + 0.03 * near + 0.016 * b;
        d.v = 0.85 + 0.7 * near + 0.3 * c;
        d.floor = match d.layer {
            0 => YG - 0.004,
            1 => YG + 0.012 + 0.09 * b,
            _ => YG + 0.09 + 0.09 * c,
        };
        d.y = -d.len - 0.25 * b;
    }

    fn slant(&self) -> f32 {
        -(0.26 * self.wind + 0.05 * self.wind * wrap(self.t, 0.7).sin())
    }

    fn pose(&self) -> Pose {
        let k = self.fs;
        let walk = (self.pace * 1.2).min(1.0);
        let hip = (self.xw, YG - 0.150 * k + 0.006 * k * (2.0 * self.phase).cos() * walk);
        let mut knee = [(0.0, 0.0); 2];
        let mut ankle = [(0.0, 0.0); 2];
        for l in 0..2 {
            let u = (self.phase / TAU + 0.5 * l as f32).fract();
            let st = 0.062 * k * walk;
            let (fx, fy) = if u < 0.6 {
                (self.xw + st * (1.0 - 2.0 * u / 0.6), YG)
            } else {
                let sw = (u - 0.6) / 0.4;
                let e = sw * sw * (3.0 - 2.0 * sw);
                (self.xw + st * (2.0 * e - 1.0), YG - 0.034 * k * (PI * sw).sin() * walk)
            };
            ankle[l] = (fx, fy - 0.012 * k);
            knee[l] = ik(hip, ankle[l], 0.078 * k, 0.078 * k);
        }
        let lean = (0.018 + 0.026 * self.wind) * k;
        let neck = (hip.0 + lean, hip.1 - 0.105 * k);
        let head = (neck.0 + 0.008 * k + lean * 0.3, neck.1 - 0.036 * k);
        let sh = (neck.0 - 0.002 * k, neck.1 + 0.014 * k);
        let a = 0.55 * (self.phase + PI).sin() * walk;
        let e0 = (sh.0 + a.sin() * 0.056 * k, sh.1 + a.cos() * 0.056 * k);
        let h0 = (e0.0 + (a + 0.35).sin() * 0.05 * k, e0.1 + (a + 0.35).cos() * 0.05 * k);
        let e1 = (sh.0 + 0.030 * k, sh.1 + 0.046 * k);
        let h1 = (e1.0 + 0.022 * k, e1.1 - 0.030 * k);
        let tilt = 0.10 * self.wind + 0.02 * wrap(self.t, 1.3).sin() * self.wind;
        let flutter = ((0.004 + 0.008 * self.wind) * (self.phase * 2.0 + 1.0).sin() + 0.008 * self.wind) * k;
        Pose { hip, neck, head, knee, ankle, sh, elbow: [e0, e1], hand: [h0, h1], hem: (hip.0 - 0.012 * k - flutter, hip.1 + 0.058 * k), can: (h1.0 + 0.2 * tilt * 0.105 * k, h1.1 - 0.105 * k), tilt }
    }

    fn lamps(&self) -> [(f32, f32); 6] {
        let off = (self.scroll % LAMP_GAP as f64) as f32;
        let mut out = [(-9.0f32, 0.0f32); 6];
        for (k, o) in out.iter_mut().enumerate() {
            *o = ((k as f32 - 1.0) * LAMP_GAP - off + 0.3, YG - LAMP_H);
        }
        out
    }
}

fn glow(lamps: &[(f32, f32); 6], x: f32, y: f32) -> f32 {
    let mut s = 0.0;
    for &(lx, ly) in lamps.iter() {
        let d = ((x - lx - 0.045) * (x - lx - 0.045) + (y - ly) * (y - ly)).sqrt();
        if d < 0.52 {
            let k = 1.0 - d / 0.52;
            s += k * k;
        }
    }
    s.min(1.4)
}

impl Stage for Rain {
    fn step(&mut self, dt: f32) {
        let dt = clamp(dt, 0.0, 0.05);
        self.t += dt as f64;
        let walk = 0.16 * self.pace;
        self.scroll += (walk * dt) as f64;
        self.phase = (self.phase + TAU * dt * self.pace / 0.95) % TAU;
        self.flash *= (-dt / 0.16).exp();
        let slant = self.slant();
        let p = self.pose();
        let w = self.g.w;
        let (can_rx, can_ry) = (CAN_RX * self.fs, CAN_RY * self.fs);
        let mut drops = std::mem::take(&mut self.drops);
        for d in drops.iter_mut() {
            let par = [0.25, 0.75, 1.4][d.layer as usize];
            d.y += d.v * dt;
            d.x += (slant * d.v - walk * par) * dt;
            if d.x < -0.12 {
                d.x += w + 0.4;
            } else if d.x > w + 0.3 {
                d.x -= w + 0.4;
            }
            let mut dead = d.y >= d.floor;
            if dead && d.layer > 0 && self.splashes.len() < 150 {
                self.splashes.push(Splash { x: d.x, y: d.floor, age: 0.0 });
            }
            if d.layer == 1 && !dead {
                // the canopy stops rain at the walker's depth
                let ux = (d.x - p.can.0 - p.tilt * (d.y - p.can.1)) / can_rx;
                if ux.abs() < 1.0 {
                    let top = p.can.1 - can_ry * (1.0 - ux * ux).sqrt();
                    if d.y > top && d.y < YG {
                        dead = true;
                        if self.splashes.len() < 150 && self.rng.next() < 0.5 {
                            self.splashes.push(Splash { x: d.x, y: top, age: 0.0 });
                        }
                    }
                }
            }
            if dead {
                self.respawn(d);
            }
        }
        for k in 0..3 {
            self.drip[k] -= dt;
            if self.drip[k] <= 0.0 {
                self.drip[k] = 0.5 + 1.2 * self.rng.next();
                let ux = [-0.98f32, 0.2, 0.98][k];
                if let Some(d) = drops.iter_mut().find(|d| d.layer == 1 && d.y < 0.0) {
                    d.x = p.can.0 + ux * can_rx;
                    d.y = p.can.1 + 0.006;
                    d.v = 0.55;
                    d.len = 0.016;
                    d.floor = YG + 0.02;
                }
            }
        }
        self.drops = drops;
        for s in self.splashes.iter_mut() {
            s.age += dt;
        }
        self.splashes.retain(|s| s.age < 0.3);
    }

    fn render(&mut self) {
        let lamps = self.lamps();
        let p = self.pose();
        let slant = self.slant();
        let fs = self.fs;
        let canopy = CANOPY[self.accent];
        let (can_rx, can_ry) = (CAN_RX * fs, CAN_RY * fs);
        let (cols, rows, cw, ch, w) = (self.g.cols, self.g.rows, self.g.cw, self.g.ch, self.g.w);
        let jg = (YG / ch).floor() as usize;
        self.g.clear();
        let g = &mut self.g;

        // far skyline, slow parallax
        let off = ((self.scroll * 0.14) % self.span as f64) as f32;
        let fl = wrap(self.t, 0.9);
        for tw in self.towers.iter() {
            let mut x0 = tw.x - off;
            if x0 + tw.w < 0.0 {
                x0 += self.span;
            }
            if x0 > w {
                continue;
            }
            let (il, ir) = ((x0 / cw).floor() as i32, ((x0 + tw.w) / cw).floor() as i32);
            let jt = (tw.top / ch).floor() as usize;
            for j in jt..jg.min(rows) {
                for i in il.max(0)..=ir.min(cols as i32 - 1) {
                    let (li, lj) = ((i - il) as usize, j - jt);
                    let idx = j * cols + i as usize;
                    if lj == 0 {
                        g.set(idx, 0.0, b'_' - 32, 30.0, 40.0, 66.0);
                    } else if i == il || i == ir {
                        g.set(idx, 0.0, b'|' - 32, 22.0, 30.0, 52.0);
                    } else if li % 3 == 1 && lj % 2 == 1 {
                        let h = hash2(li * 7 + tw.seed, lj);
                        if h < 0.2 {
                            let k = 0.75 + 0.25 * (fl + h * 60.0).sin();
                            g.set(idx, 0.0, b'#' - 32, 118.0 * k, 90.0 * k, 50.0 * k);
                        } else {
                            g.set(idx, 0.0, b'.' - 32, 20.0, 26.0, 44.0);
                        }
                    }
                }
            }
        }

        // wet street: rows nearer the viewer slide faster
        if jg < rows {
            for i in 0..cols {
                g.set(jg * cols + i, 0.0, b'_' - 32, 46.0, 60.0, 92.0);
            }
        }
        for j in jg + 1..rows {
            let wy = (j as f32 + 0.5) * ch;
            let f = (wy - YG) / (1.0 - YG);
            let shift = (self.scroll * (0.7 + 1.1 * f as f64) / cw as f64) as i64;
            for i in 0..cols {
                let wx = (i as f32 + 0.5) * cw;
                let h = hash2(((i as i64 + shift) & 0xFFFF) as usize, j);
                let mut warm = 0.0f32;
                for &(lx, _) in lamps.iter() {
                    let (ex, ey) = ((wx - lx - 0.045) / 0.27, (wy - YG - 0.05) / 0.12);
                    let q = ex * ex + ey * ey;
                    if q < 1.0 {
                        warm += (1.0 - q) * (1.0 - q);
                    }
                    if (wx - lx - 0.045).abs() < 0.013 {
                        warm += 0.45 * (1.0 - f);
                    }
                }
                if h > 0.5 + warm * 0.5 {
                    continue;
                }
                let k = 0.7 + 0.6 * f;
                g.set(j * cols + i, 0.0, WET[(h * 14.0) as usize % WET.len()] - 32, 22.0 * k + 230.0 * warm, 30.0 * k + 160.0 * warm, 48.0 * k + 70.0 * warm);
            }
        }

        // lamp posts
        for &(lx, ly) in lamps.iter() {
            if lx < -0.2 || lx > w + 0.2 {
                continue;
            }
            g.line(lx, YG, lx, ly + 0.012, 0.0, [44.0, 54.0, 80.0], [70.0, 78.0, 100.0]);
            g.line(lx, ly + 0.008, lx + 0.045, ly - 0.012, 0.0, [70.0, 78.0, 100.0], [90.0, 96.0, 110.0]);
            for q in 0..22 {
                let a = q as f32 / 22.0 * TAU;
                let rr = if q % 2 == 0 { 1.0 } else { 1.5 };
                if let Some(idx) = g.index(lx + 0.045 + a.cos() * 0.034 * rr, ly + a.sin() * 0.03 * rr) {
                    if g.empty(idx) {
                        g.set(idx, 0.0, if q % 2 == 0 { b':' } else { b'\'' } - 32, 120.0, 86.0, 40.0);
                    }
                }
            }
            g.disc(lx + 0.045, ly, 0.016, 0.0, SKIN, [255.0, 220.0, 140.0], (0.0, 0.6), 1.6);
        }

        // rain behind the walker
        let streak = |g: &mut Grid, d: &Drop| {
            let base: [f32; 3] = match d.layer {
                0 => [44.0, 62.0, 96.0],
                1 => [92.0, 120.0, 168.0],
                _ => [150.0, 180.0, 224.0],
            };
            let lit = glow(&lamps, d.x, d.y) * if d.layer == 2 { 0.5 } else { 1.0 };
            let c = [base[0] + 200.0 * lit, base[1] + 140.0 * lit, base[2] + 40.0 * lit];
            g.line(d.x - slant * d.len, d.y - d.len, d.x, d.y, 0.0, [c[0] * 0.35, c[1] * 0.35, c[2] * 0.35], c);
        };
        for d in self.drops.iter().filter(|d| d.layer < 2) {
            streak(g, d);
        }

        // the walker
        let chest = (p.neck.0, p.neck.1 + 0.04 * fs);
        let lit = glow(&lamps, chest.0, chest.1);
        let near = lamps.iter().fold((9.0f32, 0.0f32), |b, &(lx, _)| if (lx + 0.045 - chest.0).abs() < b.0.abs() { (lx + 0.045 - chest.0, 0.0) } else { b }).0;
        let light = (if near >= 0.0 { 0.6 } else { -0.6 }, -0.8);
        let tone = |k: f32| [(150.0 * k + 105.0 * lit).min(255.0), (160.0 * k + 52.0 * lit).min(255.0), 184.0 * k * (1.0 - 0.22 * lit.min(1.0))];
        let limb = |g: &mut Grid, pts: &[(f32, f32)], rs: &[f32], k: f32| {
            let xs: Vec<f32> = pts.iter().map(|q| q.0).collect();
            let ys: Vec<f32> = pts.iter().map(|q| q.1).collect();
            let rs: Vec<f32> = rs.iter().map(|r| r * fs).collect();
            let c = tone(k);
            g.chain(&xs, &ys, &rs, 0.0, &Fill { ramp: COAT, c0: c, c1: c, b0: 0.95, b1: 0.85, edge: true, light, gain: 1.0 });
        };
        let foot = |a: (f32, f32)| (a.0 + 0.03 * fs, a.1 + 0.008 * fs);
        limb(g, &[p.hip, p.knee[1], p.ankle[1], foot(p.ankle[1])], &[0.012, 0.010, 0.008, 0.007], 0.42);
        limb(g, &[p.sh, p.elbow[1], p.hand[1]], &[0.009, 0.008, 0.007], 0.5);
        g.line(p.hand[1].0, p.hand[1].1, p.can.0, p.can.1 - 0.04 * fs, 0.0, [96.0, 100.0, 112.0], [130.0, 134.0, 146.0]);
        limb(g, &[p.neck, (p.neck.0 - 0.004 * fs, p.neck.1 + 0.05 * fs), p.hip, p.hem], &[0.013, 0.020, 0.021, 0.027], 0.9);
        g.disc(p.head.0, p.head.1, 0.018 * fs, 0.0, SKIN, tone(1.0), light, 1.0);
        limb(g, &[p.hip, p.knee[0], p.ankle[0], foot(p.ankle[0])], &[0.013, 0.011, 0.009, 0.008], 0.6);
        limb(g, &[p.sh, p.elbow[0], p.hand[0]], &[0.010, 0.009, 0.008], 1.0);

        // the umbrella canopy: a ribbed dome with a scalloped edge
        let (i0, i1) = ((((p.can.0 - 0.12 * fs) / cw).floor() as i32).max(0), (((p.can.0 + 0.12 * fs) / cw).floor() as i32).min(cols as i32 - 1));
        let (j0, j1) = ((((p.can.1 - 0.075 * fs) / ch).floor() as i32).max(0), (((p.can.1 + 0.012) / ch).floor() as i32).min(rows as i32 - 1));
        for j in j0..=j1 {
            let wy = (j as f32 + 0.5) * ch;
            for i in i0..=i1 {
                let wx = (i as f32 + 0.5) * cw;
                let dy = wy - p.can.1;
                let (ux, uy) = ((wx - p.can.0 - p.tilt * dy) / can_rx, -dy / can_ry);
                let q = ux * ux + uy * uy;
                if q > 1.0 || uy < -0.12 {
                    continue;
                }
                let idx = j as usize * cols + i as usize;
                let rib = (uy.max(0.0).atan2(ux) * 9.0 / PI).fract();
                let k = (0.5 + 0.5 * uy.max(0.0)) * if rib < 0.14 { 0.6 } else { 1.0 } + 0.9 * lit;
                let c = [canopy[0] * k + 30.0, canopy[1] * k, canopy[2] * k];
                if uy < 0.1 {
                    g.set(idx, 0.0, if rib < 0.5 { b'v' } else { b'-' } - 32, c[0], c[1], c[2]);
                } else if q > 0.80 {
                    g.set(idx, 0.0, crate::stroke(uy * can_rx, ux * can_ry), c[0] * 1.15, c[1] * 1.15, c[2] * 1.15);
                } else {
                    g.set(idx, 0.0, b"=+*%#@"[((k * 4.2) as usize).min(5)] - 32, c[0], c[1], c[2]);
                }
            }
        }

        // rain in front, splashes, lightning
        for d in self.drops.iter().filter(|d| d.layer == 2) {
            streak(g, d);
        }
        for s in self.splashes.iter() {
            let (ch1, dy) = if s.age < 0.1 { (b'\'', -1.0) } else if s.age < 0.2 { (b'*', 0.0) } else { (b'.', 0.0) };
            g.plot(s.x, s.y + dy * ch, 0.0, ch1, [150.0, 176.0, 214.0]);
            if s.age > 0.12 {
                g.plot(s.x - cw, s.y, 0.0, b'_', [90.0, 110.0, 150.0]);
                g.plot(s.x + cw, s.y, 0.0, b'_', [90.0, 110.0, 150.0]);
            }
        }
        if self.flash > 0.02 {
            let f = self.flash;
            for c in g.cells.chunks_exact_mut(4) {
                if c[3] != 0 {
                    c[0] = (c[0] as f32 * (1.0 + 1.5 * f) + 46.0 * f).min(255.0) as u8;
                    c[1] = (c[1] as f32 * (1.0 + 1.5 * f) + 54.0 * f).min(255.0) as u8;
                    c[2] = (c[2] as f32 * (1.0 + 1.5 * f) + 70.0 * f).min(255.0) as u8;
                }
            }
            if f > 0.2 {
                // the bolt itself, three cells wide so it holds against the rain
                let white = [236.0, 244.0, 255.0];
                for k in 1..self.bolt.len() {
                    for o in [-1.0f32, 0.0, 1.0] {
                        g.line(self.bolt[k - 1].0 + o * cw, self.bolt[k - 1].1, self.bolt[k].0 + o * cw, self.bolt[k].1, 0.0, white, white);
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
        self.flash = 1.0;
        self.bolt.clear();
        let (mut bx, mut by) = (clamp(x, 0.05, self.g.w - 0.05), 0.0);
        self.bolt.push((bx, by));
        while by < 0.46 {
            bx += (self.rng.next() - 0.5) * 0.09;
            by += 0.03 + 0.05 * self.rng.next();
            self.bolt.push((bx, by));
        }
    }
    fn stat(&self, i: u32) -> f32 {
        match i {
            0 => self.g.w,
            1 => 2.0 * self.pace / 0.95,
            3 => self.drops.len() as f32,
            4 => self.towers.len() as f32,
            5 => self.glyphs as f32,
            6 => self.t as f32,
            _ => 0.0,
        }
    }
    fn set(&mut self, param: u32, v: f32) {
        if param == 0 && v.is_finite() {
            self.pace = clamp(v, 0.0, 2.5);
        }
        if param == 1 && v.is_finite() {
            self.accent = clamp(v, 0.0, 3.0) as usize;
        }
    }
    fn finite(&self) -> bool {
        (self.phase + self.flash).is_finite() && self.scroll.is_finite() && self.drops.iter().all(|d| (d.x + d.y).is_finite())
    }
}
