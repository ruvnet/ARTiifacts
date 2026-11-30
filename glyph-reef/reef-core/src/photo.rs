//! Studio: a picture from the host, redrawn as glyphs every frame. Tone picks the glyph, the
//! picture's own colour tints it, and strong edges become strokes that follow the contour.

use crate::{clamp, hash2, lerp, stroke, Rng, Stage};

const RAMP: &[u8] = b".,:;-~=+*coxa%#8&@";
const CODE: &[u8] = b"01<>[]{}=+*/\\|#$%&?";
const CUT: f32 = 0.055; // tone below this leaves the cell empty

struct Ripple {
    x: f32,
    y: f32,
    age: f32,
}

pub struct Photo {
    cols: usize,
    rows: usize,
    w: f32,
    cells: Vec<u8>,
    iw: usize,
    ih: usize,
    pre: Vec<[u8; 4]>, // each texel holds the mean of the block of the picture that starts there: r, g, b, tone
    cover: Vec<u8>,    // and how much of that block the picture actually covers, 0 to 255
    lum: Vec<f32>,     // the levelled tone of every pixel, for matching glyph shapes inside a cell
    src: Vec<[f32; 2]>,
    shape: Option<Box<[u8; 4096]>>,
    exact: Option<Box<[f32; 570]>>, // the six-part ink of all 95 glyphs, when cells are to be matched against every one of them
    probe: Vec<u8>, // when asked for: six tones and a has-structure flag for every cell, for a matcher outside the core
    ramp: [u8; 256],
    level: [f32; 256],
    tone: Vec<f32>,
    lift: Vec<f32>,
    hue: Vec<[f32; 3]>,
    mode: u32,
    edges: u32,
    accent: u32,
    motion: f32,
    gain: f32,
    contrast: f32,
    t: f64,
    clock: f64,
    ripples: Vec<Ripple>,
    drops: Vec<[f32; 2]>,
    glyphs: u32,
}

/// A stand-in picture for when the host has not supplied one: a banded sun over a striped sea.
fn placeholder(iw: usize, ih: usize, w: f32) -> Vec<u8> {
    let mut img = vec![0u8; iw * ih * 4];
    let r = (0.2f32).min(w * 0.36);
    for y in 0..ih {
        for x in 0..iw {
            let (u, v) = ((x as f32 + 0.5) / iw as f32, (y as f32 + 0.5) / ih as f32);
            let (dx, dy) = ((u - 0.5) * w, v - 0.40);
            let d = (dx * dx + dy * dy).sqrt();
            let c = if v > 0.62 {
                let k = if ((v - 0.62) * 150.0 / (1.0 + (v - 0.62) * 6.0)).sin() > 0.2 && (dx.abs() < r * (1.0 + (v - 0.62) * 2.0)) { 0.9 } else { 0.08 };
                [255.0 * k, 150.0 * k, 90.0 * k]
            } else if d < r {
                let g = clamp((dy + r) / (2.0 * r), 0.0, 1.0);
                [255.0, lerp(232.0, 90.0, g), lerp(110.0, 150.0, g)]
            } else if hash2(x / 2, y / 4) > 0.985 {
                [200.0, 210.0, 255.0]
            } else {
                [6.0, 8.0, 22.0]
            };
            let o = (y * iw + x) * 4;
            img[o] = c[0] as u8;
            img[o + 1] = c[1] as u8;
            img[o + 2] = c[2] as u8;
            img[o + 3] = 255;
        }
    }
    img
}

/// Turn an RGBA picture into what a frame needs: block means, block coverage and per-pixel tone.
/// `stretch` spreads the tones the picture uses over the whole range; a moving source leaves it off so frames do not pump.
fn ingest(src: &[u8], iw: usize, ih: usize, cols: usize, rows: usize, stretch: bool) -> (Vec<[u8; 4]>, Vec<u8>, Vec<f32>) {
    let n = iw * ih;
    let mut rgb = vec![0u8; n * 3];
    let mut lum = vec![0.0f32; n];
    let mut hist = [0u32; 256];
    let mut inside = 0u32;
    for q in 0..n {
        // transparent pixels sit on black
        let a = src[q * 4 + 3] as f32 / 255.0;
        let (r, g, b) = (src[q * 4] as f32 * a, src[q * 4 + 1] as f32 * a, src[q * 4 + 2] as f32 * a);
        rgb[q * 3] = r as u8;
        rgb[q * 3 + 1] = g as u8;
        rgb[q * 3 + 2] = b as u8;
        let l = (0.299 * r + 0.587 * g + 0.114 * b) / 255.0;
        lum[q] = l;
        if a >= 0.5 {
            hist[((l * 255.0) as usize).min(255)] += 1;
            inside += 1;
        }
    }
    // stretch the tones the picture actually uses over the whole glyph ramp
    let (mut lo, mut hi, mut seen) = (0usize, 255usize, 0u32);
    let (cut_lo, cut_hi) = ((inside as f32 * 0.01) as u32, (inside as f32 * 0.995) as u32);
    let mut found = false;
    for (k, h) in hist.iter().enumerate() {
        seen += h;
        if !found && seen > cut_lo {
            lo = k;
            found = true;
        }
        if seen >= cut_hi {
            hi = k;
            break;
        }
    }
    let (lo, span) = if stretch { (lo as f32 / 255.0, (hi as f32 / 255.0 - lo as f32 / 255.0).max(0.12)) } else { (0.0, 1.0) };
    for l in lum.iter_mut() {
        *l = clamp((*l - lo) / span, 0.0, 1.0);
    }
    // one cell covers a block of the picture; average every block once, here, so a frame is one fetch per cell
    let (nx, ny) = (((iw as f32 / cols as f32).round() as usize).clamp(1, 4), ((ih as f32 / rows as f32).round() as usize).clamp(1, 6));
    let mut rowsum = vec![[0.0f32; 5]; n];
    for y in 0..ih {
        for x in 0..iw {
            let mut a = [0.0f32; 5];
            for q in 0..nx {
                let o = y * iw + (x + q).min(iw - 1);
                a[0] += rgb[o * 3] as f32;
                a[1] += rgb[o * 3 + 1] as f32;
                a[2] += rgb[o * 3 + 2] as f32;
                a[3] += lum[o] * 255.0;
                a[4] += src[o * 4 + 3] as f32;
            }
            rowsum[y * iw + x] = a;
        }
    }
    let inv = 1.0 / (nx * ny) as f32;
    let mut pre = vec![[0u8; 4]; n];
    let mut cover = vec![0u8; n];
    for y in 0..ih {
        for x in 0..iw {
            let mut a = [0.0f32; 5];
            for q in 0..ny {
                let s = rowsum[(y + q).min(ih - 1) * iw + x];
                for c in 0..5 {
                    a[c] += s[c];
                }
            }
            pre[y * iw + x] = [(a[0] * inv) as u8, (a[1] * inv) as u8, (a[2] * inv) as u8, (a[3] * inv + 0.5) as u8];
            cover[y * iw + x] = (a[4] * inv) as u8;
        }
    }
    (pre, cover, lum)
}

impl Photo {
    #[allow(clippy::too_many_arguments)]
    pub fn new(cols: usize, rows: usize, aspect: f32, seed: u32, mode: f32, edges: f32, image: &[u8], iw: usize, ih: usize) -> Photo {
        let (cols, rows) = (cols.max(8), rows.max(8));
        let w = if aspect.is_finite() && aspect > 0.05 { aspect } else { 1.0 };
        let mut rng = Rng(seed ^ 0x9A07_0B1D);
        let own;
        let (src, iw, ih) = if iw >= 2 && ih >= 2 && image.len() >= iw * ih * 4 {
            (image, iw, ih)
        } else {
            let (pw, ph) = ((cols * 2).min(2048), (rows * 4).min(2048));
            own = placeholder(pw, ph, w);
            (&own[..], pw, ph)
        };
        let (pre, cover, lum) = ingest(src, iw, ih, cols, rows, true);
        let (mut ramp, mut level) = ([0u8; 256], [0.0f32; 256]);
        for k in 0..256 {
            let v = k as f32 / 255.0;
            ramp[k] = RAMP[((v.powf(0.9) * RAMP.len() as f32) as usize).min(RAMP.len() - 1)] - 32;
            level[k] = 255.0 * (0.26 + 0.74 * v.powf(0.8));
        }
        let drops = (0..cols).map(|_| [rng.next(), 0.22 + 0.4 * rng.next()]).collect();
        let cn = cols * rows;
        Photo { cols, rows, w, cells: vec![0; cn * 4], iw, ih, pre, cover, lum, src: vec![[0.0; 2]; cn], shape: None, exact: None, probe: Vec::new(), ramp, level, tone: vec![0.0; cn], lift: vec![1.0; cn], hue: vec![[0.0; 3]; cn], mode: clamp(mode, 0.0, 4.0) as u32, edges: clamp(edges, 0.0, 2.0) as u32, accent: 0, motion: 1.0, gain: 1.0, contrast: 1.0, t: 0.0, clock: 0.0, ripples: Vec::new(), drops, glyphs: 0 }
    }
}

impl Stage for Photo {
    fn step(&mut self, dt: f32) {
        let dt = clamp(dt, 0.0, 0.05);
        self.t += dt as f64;
        self.clock += (dt * self.motion) as f64; // the motion setting scales the clock, so zero holds still
        for r in self.ripples.iter_mut() {
            r.age += dt;
        }
        self.ripples.retain(|r| r.age < 2.6);
    }

    fn render(&mut self) {
        let (cols, rows, iw, ih, w) = (self.cols, self.rows, self.iw, self.ih, self.w);
        let (bw, bh) = (iw as f32 / cols as f32, ih as f32 / rows as f32);
        let c = (self.clock % 4096.0) as f32;
        let mode = self.mode;
        let tick = (self.clock * 7.0) as usize % 4096;
        let (zoom, panx, pany) = (1.13 + 0.05 * (c * 0.21).sin(), 0.035 * (c * 0.13).sin(), 0.03 * (c * 0.17).cos());
        let tear = if mode == 3 && hash2(tick, 99) < 0.08 { hash2(tick, 5) } else { 2.0 };
        for j in 0..rows {
            let v = (j as f32 + 0.5) / rows as f32;
            // glitch works a band of rows at a time
            let (mut band, mut fringe) = (0.0f32, 0.0f32);
            if mode == 3 {
                let b = (v * 22.0) as usize;
                if hash2(b + 31 * tick, tick) < 0.10 {
                    band = (hash2(b, tick * 3 + 1) - 0.5) * 0.16;
                    fringe = 0.012;
                }
                if v > tear {
                    band += 0.05;
                }
            }
            for i in 0..cols {
                let u = (i as f32 + 0.5) / cols as f32;
                let (mut du, mut dv, mut lift) = (0.0f32, 0.0f32, 1.0f32);
                let (mut bu, mut bv) = (u, v);
                match mode {
                    1 => {
                        bu = 0.5 + (u - 0.5) / zoom + panx;
                        bv = 0.5 + (v - 0.5) / zoom + pany;
                    }
                    2 => {
                        du = 0.010 * (v * 11.0 + c * 1.4).sin() + 0.005 * (v * 27.0 - c * 2.3).sin();
                        dv = 0.008 * (u * 9.0 + c * 1.1).cos();
                    }
                    3 => du = band,
                    4 => {
                        let d = self.drops[i];
                        let head = (d[0] + c * d[1]).fract() * 1.4 - 0.2;
                        let gap = head - v;
                        lift = 0.32 + if gap >= 0.0 { 0.95 * (-gap * 5.0).exp() } else { 0.0 };
                    }
                    _ => {}
                }
                for r in self.ripples.iter() {
                    let (dx, dy) = ((u - r.x / w) * w, v - r.y);
                    let d = (dx * dx + dy * dy).sqrt();
                    let ph = d - r.age * 0.42;
                    if ph.abs() > 0.13 || d < 1e-4 {
                        continue;
                    }
                    let env = (-(ph * ph) / 0.002).exp() * (1.0 - r.age / 2.6);
                    let wave = (ph * 70.0).sin();
                    du += dx / d * 0.014 * env * wave / w;
                    dv += dy / d * 0.014 * env * wave;
                    lift += 0.5 * env * wave.max(0.0);
                }
                let (px, py) = ((bu + du) * iw as f32 - bw * 0.5, (bv + dv) * ih as f32 - bh * 0.5);
                let at = ((py + 0.5) as i32).clamp(0, ih as i32 - 1) as usize * iw + ((px + 0.5) as i32).clamp(0, iw as i32 - 1) as usize;
                let s = self.pre[at];
                let (mut l, mut r, g, mut b) = (s[3] as f32 / 255.0, s[0] as f32, s[1] as f32, s[2] as f32);
                if fringe > 0.0 {
                    // split red and blue apart, the way a bad signal does
                    let yi = ((py + bh * 0.5) as i32).clamp(0, ih as i32 - 1) as usize;
                    let xr = ((px + bw * 0.5 + fringe * iw as f32) as i32).clamp(0, iw as i32 - 1) as usize;
                    let xb = ((px + bw * 0.5 - fringe * iw as f32) as i32).clamp(0, iw as i32 - 1) as usize;
                    r = self.pre[yi * iw + xr][0] as f32;
                    b = self.pre[yi * iw + xb][2] as f32;
                }
                l = clamp((l * self.gain - 0.5) * self.contrast + 0.5, 0.0, 1.0);
                if self.accent == 4 {
                    l = 1.0 - l;
                } else if self.accent == 3 {
                    l = (l * 4.999).floor() / 4.0;
                }
                if self.cover[at] < 240 {
                    l = 0.0; // outside the picture, see-through, or straddling its edge: never inked, whatever the colour mode
                }
                let idx = j * cols + i;
                self.tone[idx] = l;
                self.src[idx] = [px, py];
                self.lift[idx] = lift;
                self.hue[idx] = [r, g, b];
            }
        }

        let (cw, ch) = (w / cols as f32, 1.0 / rows as f32);
        let thr = match self.edges {
            1 => 0.26,
            2 => 0.13,
            _ => 9.0,
        };
        let mut count = 0u32;
        for j in 0..rows {
            let v = (j as f32 + 0.5) / rows as f32;
            for i in 0..cols {
                let idx = j * cols + i;
                let o = idx << 2;
                let l = self.tone[idx];
                let mut lb = (l * self.lift[idx]).min(1.0);
                let mut code = false;
                let mut head = false;
                if mode == 4 {
                    let d = self.drops[i];
                    let gap = (d[0] + c * d[1]).fract() * 1.4 - 0.2 - v;
                    head = gap >= 0.0 && gap < 1.5 / rows as f32;
                    code = head || (gap >= 0.0 && gap < 0.10 && hash2(i + tick, j) < 0.5);
                    if head {
                        lb = lb.max(0.7);
                    }
                }
                let probing = self.probe.len() == cols * rows * 8;
                if probing {
                    self.probe[idx * 8 + 6] = 0;
                }
                if lb < CUT {
                    // clear the colour too: the renderers' glow reads it, and a moving picture would leave ghosts
                    self.cells[o..o + 4].fill(0);
                    continue;
                }
                // nudge the tone a little per cell, so flat areas do not set as rows of one glyph
                let mut gl = self.ramp[(clamp(lb + (hash2(i, j) - 0.5) * 0.085, 0.0, 1.0) * 255.0) as usize];
                let mut k = lb;
                let mut shaped = false;
                if !code && (probing || self.shape.is_some() || self.exact.is_some()) {
                    // six tones from inside the cell, two across and three down, pick the glyph whose ink sits the same way
                    let [px, py] = self.src[idx];
                    let (mut key, mut lo, mut hi) = (0usize, 3usize, 0usize);
                    let mut six = [0.0f32; 6];
                    for q in 0..6usize {
                        let sx = ((px + bw * (0.25 + 0.5 * (q % 2) as f32)) as i32).clamp(0, iw as i32 - 1) as usize;
                        let sy = ((py + bh * (1.0 + 2.0 * (q / 2) as f32) / 6.0) as i32).clamp(0, ih as i32 - 1) as usize;
                        let mut t = clamp((self.lum[sy * iw + sx] * self.gain - 0.5) * self.contrast + 0.5, 0.0, 1.0);
                        if self.accent == 4 {
                            t = 1.0 - t;
                        }
                        let t = (t * self.lift[idx]).min(1.0);
                        six[q] = t;
                        if probing {
                            self.probe[idx * 8 + q] = (t * 255.0 + 0.5) as u8;
                        }
                        let level = ((t * 3.0 + 0.5) as usize).min(3);
                        lo = lo.min(level);
                        hi = hi.max(level);
                        key |= level << (2 * q);
                    }
                    // only where the cell has structure; flat cells keep the finer tone ramp
                    if probing && hi >= lo + 2 {
                        self.probe[idx * 8 + 6] = 1;
                    }
                    if let (true, Some(vecs)) = (hi >= lo + 2, self.exact.as_ref()) {
                        // the true nearest shape: all 94 glyphs tried, no rounding of the tones
                        let (mut best, mut bd) = (1usize, f32::MAX);
                        for g in 1..95usize {
                            let v = &vecs[g * 6..g * 6 + 6];
                            let mut d = 0.0f32;
                            for n in 0..6 {
                                let e = v[n] - six[n];
                                d += e * e;
                            }
                            if d < bd {
                                bd = d;
                                best = g;
                            }
                        }
                        gl = best as u8;
                        shaped = true;
                    } else if let Some(table) = self.shape.as_ref() {
                        if hi >= lo + 2 && table[key] != 0 {
                            gl = table[key];
                            shaped = true;
                        }
                    }
                }
                if shaped {
                } else if code {
                    gl = CODE[(hash2(i * 7 + tick, j * 3 + tick * 5) * CODE.len() as f32) as usize % CODE.len()] - 32;
                } else if thr < 1.0 && i > 0 && j > 0 && i + 1 < cols && j + 1 < rows {
                    let t = &self.tone;
                    let gx = (t[idx + 1] - t[idx - 1]) * 0.5 + (t[idx + 1 - cols] - t[idx - 1 - cols] + t[idx + 1 + cols] - t[idx - 1 + cols]) * 0.25;
                    let gy = (t[idx + cols] - t[idx - cols]) * 0.5 + (t[idx + cols - 1] - t[idx - cols - 1] + t[idx + cols + 1] - t[idx - cols + 1]) * 0.25;
                    if gx * gx + gy * gy > thr * thr {
                        gl = stroke(-gy / ch, gx / cw);
                        k = (lb + 0.22).min(1.0);
                    }
                }
                let h = self.hue[idx];
                let m = h[0].max(h[1]).max(h[2]);
                let mut hue = if m < 10.0 { [1.0, 1.0, 1.0] } else { [h[0] / m, h[1] / m, h[2] / m] };
                match self.accent {
                    1 => {
                        let g = (hue[0] + hue[1] + hue[2]) / 3.0;
                        for q in hue.iter_mut() {
                            *q = clamp(g + (*q - g) * 1.7, 0.0, 1.0);
                        }
                        let m2 = hue[0].max(hue[1]).max(hue[2]).max(1e-3);
                        for q in hue.iter_mut() {
                            *q /= m2;
                        }
                    }
                    2 => hue = [0.886, 0.925, 1.0],
                    3 => {
                        for q in hue.iter_mut() {
                            *q = (*q * 2.0).round() / 2.0;
                        }
                    }
                    _ => {}
                }
                if head {
                    for q in hue.iter_mut() {
                        *q = lerp(*q, 1.0, 0.7);
                    }
                }
                let lv = self.level[(k * 255.0) as usize];
                self.cells[o] = (hue[0] * lv) as u8;
                self.cells[o + 1] = (hue[1] * lv) as u8;
                self.cells[o + 2] = (hue[2] * lv) as u8;
                self.cells[o + 3] = gl;
                count += 1;
            }
        }
        self.glyphs = count;
    }

    fn cells(&self) -> &[u8] {
        &self.cells
    }
    fn probe(&self) -> &[u8] {
        &self.probe
    }
    fn lure(&mut self, x: f32, y: f32) {
        if !(x.is_finite() && y.is_finite()) {
            return;
        }
        if self.ripples.len() >= 6 {
            self.ripples.remove(0);
        }
        self.ripples.push(Ripple { x: clamp(x, 0.0, self.w), y: clamp(y, 0.0, 1.0), age: 0.0 });
    }
    fn stat(&self, i: u32) -> f32 {
        match i {
            0 => self.w,
            1 => 100.0 * self.glyphs as f32 / (self.cols * self.rows) as f32,
            3 => self.iw as f32,
            4 => self.ih as f32,
            5 => self.glyphs as f32,
            6 => self.t as f32,
            _ => 0.0,
        }
    }
    /// Settings beyond the shared two: 2 exposure in stops (-1.5 to 1.5), 3 contrast (0.4 to 2.5),
    /// 4 shape matching on or off (it takes the table written through `shape_alloc` at that moment),
    /// 5 take the picture now in the `image_alloc` buffer as the next frame of a moving source,
    /// 7 match structured cells against every glyph shape (it takes the vectors written through `vecs_alloc` at that moment),
    /// 6 keep (or stop keeping) every cell's six tones where `reef_probe` can read them after a render.
    fn set(&mut self, param: u32, v: f32) {
        if !v.is_finite() {
            return;
        }
        match param {
            0 => self.motion = clamp(v, 0.0, 3.0),
            1 => self.accent = clamp(v, 0.0, 4.0) as u32,
            2 => self.gain = (2.0f32).powf(clamp(v, -1.5, 1.5)),
            3 => self.contrast = clamp(v, 0.4, 2.5),
            4 => self.shape = if v >= 0.5 { Some(Box::new(crate::shape_table())) } else { None },
            5 => {
                // a new frame of a moving picture: same size, read from the shared buffer
                let (img, iw, ih) = crate::image_now();
                if iw == self.iw && ih == self.ih && img.len() >= iw * ih * 4 {
                    let (pre, cover, lum) = ingest(img, iw, ih, self.cols, self.rows, false);
                    self.pre = pre;
                    self.cover = cover;
                    self.lum = lum;
                }
            }
            7 => self.exact = if v >= 0.5 { Some(Box::new(crate::glyph_vecs())) } else { None },
            6 => self.probe = if v >= 0.5 { vec![0; self.cols * self.rows * 8] } else { Vec::new() },
            _ => {}
        }
    }
    fn finite(&self) -> bool {
        self.t.is_finite() && self.clock.is_finite() && self.ripples.iter().all(|r| (r.x + r.y + r.age).is_finite())
    }
}
