//! A glyph canvas shared by the newer scenes: cells with a depth buffer, plus the few
//! primitives they are built from (points, stroked lines, shaded chains and discs).

use crate::{clamp, lerp, stroke};

#[derive(Clone, Copy, Default)]
struct Hit {
    stamp: u32,
    e: f32,
    t: f32,
    rad: f32,
    vx: f32,
    vy: f32,
}

/// How a chain is shaded: glyph ramp, colour and brightness from its start to its end.
pub struct Fill<'a> {
    pub ramp: &'a [u8],
    pub c0: [f32; 3],
    pub c1: [f32; 3],
    pub b0: f32,
    pub b1: f32,
    pub edge: bool,
    pub light: (f32, f32),
    pub gain: f32,
}

pub struct Grid {
    pub cols: usize,
    pub rows: usize,
    pub w: f32,
    pub cw: f32,
    pub ch: f32,
    pub cells: Vec<u8>,
    pub depth: Vec<f32>,
    hits: Vec<Hit>,
    touched: Vec<u32>,
    stamp: u32,
}

impl Grid {
    pub fn new(cols: usize, rows: usize, aspect: f32) -> Grid {
        let (cols, rows) = (cols.max(8), rows.max(8));
        let w = if aspect.is_finite() && aspect > 0.05 { aspect } else { 1.0 };
        let n = cols * rows;
        Grid {
            cols,
            rows,
            w,
            cw: w / cols as f32,
            ch: 1.0 / rows as f32,
            cells: vec![0; n * 4],
            depth: vec![f32::MAX; n],
            hits: vec![Hit::default(); n],
            touched: vec![0; n],
            stamp: 0,
        }
    }

    pub fn clear(&mut self) {
        self.cells.fill(0);
        self.depth.fill(f32::MAX);
    }
    pub fn load(&mut self, still: &[u8]) {
        self.cells.copy_from_slice(still);
        self.depth.fill(f32::MAX);
    }

    #[inline(always)]
    pub fn index(&self, x: f32, y: f32) -> Option<usize> {
        if !(x >= 0.0 && y >= 0.0) {
            return None;
        }
        let (i, j) = ((x / self.cw) as usize, (y / self.ch) as usize);
        if i >= self.cols || j >= self.rows {
            None
        } else {
            Some(j * self.cols + i)
        }
    }

    /// Write a cell if nothing nearer is already there. Smaller z is nearer.
    #[inline(always)]
    pub fn set(&mut self, idx: usize, z: f32, glyph: u8, r: f32, g: f32, b: f32) -> bool {
        if z > self.depth[idx] {
            return false;
        }
        self.depth[idx] = z;
        let o = idx << 2;
        self.cells[o] = r as u8;
        self.cells[o + 1] = g as u8;
        self.cells[o + 2] = b as u8;
        self.cells[o + 3] = glyph;
        true
    }
    #[inline(always)]
    pub fn plot(&mut self, x: f32, y: f32, z: f32, ch: u8, c: [f32; 3]) -> bool {
        match self.index(x, y) {
            Some(idx) => self.set(idx, z, ch - 32, c[0], c[1], c[2]),
            None => false,
        }
    }
    #[inline(always)]
    pub fn empty(&self, idx: usize) -> bool {
        self.cells[(idx << 2) + 3] == 0
    }

    /// A one-cell-wide stroke whose glyph follows its direction, fading from c0 to c1.
    pub fn line(&mut self, x0: f32, y0: f32, x1: f32, y1: f32, z: f32, c0: [f32; 3], c1: [f32; 3]) {
        let (dx, dy) = (x1 - x0, y1 - y0);
        let n = (dx.abs() / self.cw).max(dy.abs() / self.ch).ceil().clamp(1.0, 4096.0) as usize;
        let g = stroke(dx, dy);
        for s in 0..=n {
            let t = s as f32 / n as f32;
            if let Some(idx) = self.index(x0 + dx * t, y0 + dy * t) {
                self.set(idx, z, g, lerp(c0[0], c1[0], t), lerp(c0[1], c1[1], t), lerp(c0[2], c1[2], t));
            }
        }
    }

    /// A tube through the given nodes with a radius per node: ramp-shaded inside, stroked at its rim.
    pub fn chain(&mut self, xs: &[f32], ys: &[f32], rs: &[f32], z: f32, f: &Fill) {
        let nn = xs.len().min(ys.len()).min(rs.len());
        if nn < 2 {
            return;
        }
        self.stamp = self.stamp.wrapping_add(1);
        if self.stamp == 0 {
            self.hits.iter_mut().for_each(|h| h.stamp = 0);
            self.stamp = 1;
        }
        let id = self.stamp;
        let (cols, rows, cw, ch) = (self.cols, self.rows, self.cw, self.ch);
        let mut n = 0usize;
        let dtt = 1.0 / (nn - 1) as f32;
        for k in 0..nn - 1 {
            let (ax, ay, bx, by) = (xs[k], ys[k], xs[k + 1], ys[k + 1]);
            let (ra, rb) = (rs[k], rs[k + 1] - rs[k]);
            let rm = rs[k].max(rs[k + 1]);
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
                    if d2 > r2 || r2 <= 0.0 {
                        continue;
                    }
                    let e2 = d2 / r2;
                    let idx = j as usize * cols + i as usize;
                    let h = &mut self.hits[idx];
                    if h.stamp != id {
                        h.stamp = id;
                        self.touched[n] = idx as u32;
                        n += 1;
                    } else if e2 >= h.e {
                        continue;
                    }
                    h.e = e2;
                    h.t = (k as f32 + tau) * dtt;
                    h.rad = rad;
                    h.vx = vx;
                    h.vy = vy;
                }
            }
        }
        for q in 0..n {
            let idx = self.touched[q] as usize;
            if z > self.depth[idx] {
                continue;
            }
            let h = self.hits[idx];
            let d = h.e.sqrt() * h.rad;
            let id1 = if d > 1e-6 { 1.0 / d } else { 0.0 };
            let (ux, uy) = (h.vx * id1, h.vy * id1);
            let light = ux * f.light.0 + uy * f.light.1;
            let shade = (0.6 + 0.4 * (1.0 - h.e).max(0.0).sqrt()) * (0.8 + 0.2 * light);
            let mut bb = lerp(f.b0, f.b1, h.t) * shade;
            let ext = ux.abs() * cw + uy.abs() * ch;
            let glyph = if f.edge && h.rad - d < ext * 0.85 && h.rad > ext * 1.1 {
                bb *= 0.95 + 0.4 * light;
                stroke(-uy, ux)
            } else {
                let li = (bb * f.ramp.len() as f32).max(0.0) as usize;
                f.ramp[li.min(f.ramp.len() - 1)] - 32
            };
            let m = (0.45 + 0.55 * shade) * f.gain * if bb > 0.0 { 1.0 } else { 0.0 };
            self.set(idx, z, glyph, lerp(f.c0[0], f.c1[0], h.t) * m, lerp(f.c0[1], f.c1[1], h.t) * m, lerp(f.c0[2], f.c1[2], h.t) * m);
        }
    }

    /// A small lit sphere.
    pub fn disc(&mut self, x: f32, y: f32, r: f32, z: f32, ramp: &[u8], c: [f32; 3], light: (f32, f32), gain: f32) {
        let (cw, ch) = (self.cw, self.ch);
        let i0 = (((x - r) / cw).floor() as i32).max(0);
        let i1 = (((x + r) / cw).floor() as i32).min(self.cols as i32 - 1);
        let j0 = (((y - r) / ch).floor() as i32).max(0);
        let j1 = (((y + r) / ch).floor() as i32).min(self.rows as i32 - 1);
        for j in j0..=j1 {
            let wy = (j as f32 + 0.5) * ch;
            for i in i0..=i1 {
                let wx = (i as f32 + 0.5) * cw;
                let (ux, uy) = ((wx - x) / r, (wy - y) / r);
                let e2 = ux * ux + uy * uy;
                if e2 > 1.0 {
                    continue;
                }
                let nz = (1.0 - e2).sqrt();
                let l = clamp(ux * light.0 * 0.75 + uy * light.1 * 0.75 + nz * 0.62, 0.0, 1.0);
                let bb = 0.22 + 0.78 * l;
                let li = (bb * ramp.len() as f32) as usize;
                let m = (0.3 + 0.7 * l) * gain;
                let hot = l > 0.93;
                let k = if hot { 1.35 } else { 1.0 };
                self.set(j as usize * self.cols + i as usize, z, ramp[li.min(ramp.len() - 1)] - 32, c[0] * m * k + if hot { 60.0 } else { 0.0 }, c[1] * m * k + if hot { 60.0 } else { 0.0 }, c[2] * m * k + if hot { 60.0 } else { 0.0 });
            }
        }
    }

    pub fn count(&self) -> u32 {
        self.cells.chunks_exact(4).filter(|c| c[3] != 0).count() as u32
    }
}
