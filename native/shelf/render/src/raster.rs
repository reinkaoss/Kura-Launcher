//! Tile renderer: perspective triangles, 4 coverage samples and one shaded
//! colour per pixel, soft contact shadows, all as premultiplied sRGB. Also puts
//! finished pictures of cases together over what is behind them.

use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};

use crate::backdrop::Backdrop;
use crate::math::{V3, clamp01, mix, v3};
use crate::mesh::{Face, Mesh};
use crate::pool::Pool;
use crate::shade::{Flat, Footprint, Light, Surface};
use crate::sprite::Layer;
use crate::texture::encode;

const TILE: usize = 64;
const SUB: f32 = 256.0;
/// Rotated-grid sample positions inside a pixel, in 1/256 px.
const SAMPLES: [(i64, i64); 4] = [(96, 32), (224, 96), (32, 160), (160, 224)];
/// Triangles reaching further than this from the origin are dropped (never happens here).
const GUARD: f32 = 16_000.0;

#[derive(Clone, Copy, Debug)]
pub struct Camera {
    pub eye: V3,
    /// Downward tilt in radians.
    pub tilt: f32,
    /// Focal length in pixels.
    pub focal: f32,
    /// Where the optical axis hits the viewport.
    pub centre: (f32, f32),
}

impl Camera {
    /// Screen x, y and 1/depth.
    pub fn project(&self, p: V3) -> (f32, f32, f32) {
        self.view().project(p)
    }

    fn view(&self) -> View {
        let (s, c) = self.tilt.sin_cos();
        View { cam: *self, s, c }
    }

    /// The point at depth `z` that shows up at a pixel.
    pub fn point(&self, x: f32, y: f32, z: f32) -> V3 {
        let d = self.ray(x, y);
        self.eye + d * ((z - self.eye.z) / d.z)
    }

    /// World-space direction through a pixel.
    fn ray(&self, x: f32, y: f32) -> V3 {
        let (dx, dy) = (
            (x - self.centre.0) / self.focal,
            (self.centre.1 - y) / self.focal,
        );
        let (s, c) = self.tilt.sin_cos();
        v3(dx, dy * c - s, -dy * s - c)
    }
}

/// A camera with its tilt already resolved.
struct View {
    cam: Camera,
    s: f32,
    c: f32,
}

impl View {
    #[inline]
    fn project(&self, p: V3) -> (f32, f32, f32) {
        let d = p - self.cam.eye;
        let (s, c) = (self.s, self.c);
        // Tilting down: rotate the world up around X.
        let y = d.y * c - d.z * s;
        let z = d.y * s + d.z * c;
        let iw = 1.0 / -z;
        (
            self.cam.centre.0 + self.cam.focal * d.x * iw,
            self.cam.centre.1 - self.cam.focal * y * iw,
            iw,
        )
    }
}

/// The dark patch under a case.
#[derive(Clone, Copy, Debug)]
pub struct Shadow {
    pub at: V3,
    /// Sine and cosine of the case's yaw.
    pub turn: (f32, f32),
    pub half: (f32, f32),
    pub strength: f32,
}

pub struct Part<'a> {
    pub mesh: &'a Mesh,
    pub surface: Surface<'a>,
    pub opacity: f32,
}

/// What a finished picture has behind the cases.
#[derive(Clone, Copy)]
pub struct Behind<'a> {
    pub old: &'a Backdrop,
    pub new: &'a Backdrop,
    /// 0 = `old`, 1 = `new`.
    pub fade: f32,
    /// 1 = black.
    pub dim: f32,
}

/// One layer of a sprite, somewhere on the screen.
#[derive(Clone, Copy)]
pub struct Blit<'a> {
    pub layer: &'a Layer,
    /// Where the point the layer is measured from goes.
    pub at: (f32, f32),
    /// Screen pixels to one pixel of the layer; 1 is copied as it is.
    pub scale: f32,
    pub opacity: f32,
    /// Brightness, for cases.
    pub level: f32,
}

/// Everything in one picture, back to front.
pub struct Scene<'a> {
    pub behind: Behind<'a>,
    pub shadows: Vec<Blit<'a>>,
    pub cases: Vec<Blit<'a>>,
}

pub struct Frame<'a> {
    pub width: usize,
    pub height: usize,
    pub camera: Camera,
    pub light: Light,
    pub parts: Vec<Part<'a>>,
    pub shadows: Vec<Shadow>,
}

/// `a + b*x + c*y` over screen pixels.
#[derive(Clone, Copy, Default)]
struct Plane {
    a: f32,
    b: f32,
    c: f32,
}

impl Plane {
    #[inline]
    fn at(&self, x: f32, y: f32) -> f32 {
        self.a + self.b * x + self.c * y
    }
}

struct Tri {
    /// Edge functions `e = a*x + b*y + c` in 1/256 px, inside when all are >= 0.
    edges: [(i64, i64, i64); 3],
    /// The planes are relative to this pixel, to keep precision.
    origin: (f32, f32),
    iw: Plane,
    pos: [Plane; 3],
    nrm: [Plane; 3],
    flat: V3,
    part: u32,
    face: Face,
    bounds: (i32, i32, i32, i32),
}

pub struct Renderer {
    pool: Pool,
}

struct TileOut {
    index: usize,
    px: Vec<u8>,
}

impl Renderer {
    pub fn new(threads: usize) -> Renderer {
        Renderer {
            pool: Pool::new(threads),
        }
    }

    /// Renders into `out` (`width * height * 4` bytes, premultiplied RGBA).
    pub fn render(&self, f: &Frame, out: &mut Vec<u8>) {
        out.clear();
        out.resize(f.width * f.height * 4, 0);
        if f.width == 0 || f.height == 0 {
            return;
        }
        let tris = setup(f);
        let flats: Vec<Flat> = f.parts.iter().map(|p| p.surface.flat(&f.light)).collect();
        let (tx, ty) = (f.width.div_ceil(TILE), f.height.div_ceil(TILE));
        let mut bins: Vec<Vec<u32>> = vec![Vec::new(); tx * ty];
        for (i, t) in tris.iter().enumerate() {
            for y in t.bounds.1 as usize / TILE..=t.bounds.3 as usize / TILE {
                for x in t.bounds.0 as usize / TILE..=t.bounds.2 as usize / TILE {
                    bins[y * tx + x].push(i as u32);
                }
            }
        }
        let next = AtomicUsize::new(0);
        let done: Mutex<Vec<TileOut>> = Mutex::new(Vec::with_capacity(tx * ty));
        self.pool.run(&|| {
            let mut tile = Tile::new();
            let mut mine = Vec::new();
            loop {
                let i = next.fetch_add(1, Ordering::Relaxed);
                if i >= bins.len() {
                    break;
                }
                let px = tile.render(f, &tris, &flats, &bins[i], i % tx * TILE, i / tx * TILE);
                if let Some(px) = px {
                    mine.push(TileOut { index: i, px });
                }
            }
            done.lock().unwrap_or_else(|e| e.into_inner()).extend(mine);
        });
        for t in done.into_inner().unwrap_or_else(|e| e.into_inner()) {
            let (x0, y0) = (t.index % tx * TILE, t.index / tx * TILE);
            let w = TILE.min(f.width - x0) * 4;
            for row in 0..TILE.min(f.height - y0) {
                let at = ((y0 + row) * f.width + x0) * 4;
                out[at..at + w].copy_from_slice(&t.px[row * TILE * 4..][..w]);
            }
        }
    }
}

/// A blit worked out for the screen: where it lands, and how to read it.
struct Placed<'a> {
    layer: &'a Layer,
    /// Left and top on the screen, and one screen pixel in layer pixels.
    x: f32,
    y: f32,
    step: f32,
    /// Screen rows and columns it touches.
    rows: (usize, usize),
    cols: (usize, usize),
    /// Of 256: colour and coverage.
    colour: u32,
    cover: u32,
    exact: bool,
}

impl<'a> Placed<'a> {
    fn new(b: &Blit<'a>, w: usize, h: usize) -> Option<Placed<'a>> {
        let l = b.layer;
        let cover = (b.opacity.clamp(0.0, 1.0) * 256.0 + 0.5) as u32;
        let placed = b.scale.is_finite() && b.scale > 0.01 && b.at.0.is_finite() && b.at.1.is_finite();
        if l.w == 0 || l.h == 0 || cover == 0 || !placed {
            return None;
        }
        let exact = (b.scale - 1.0).abs() < 1e-4;
        let scale = if exact { 1.0 } else { b.scale };
        let (mut x, mut y) = (b.at.0 + l.dx as f32 * scale, b.at.1 + l.dy as f32 * scale);
        if exact {
            (x, y) = (x.round(), y.round());
        }
        let (x1, y1) = (x + l.w as f32 * scale, y + l.h as f32 * scale);
        if x1 <= 0.0 || y1 <= 0.0 || x >= w as f32 || y >= h as f32 {
            return None;
        }
        let span = |a: f32, b: f32, n: usize| (a.floor().max(0.0) as usize, (b.ceil().max(0.0) as usize).min(n));
        Some(Placed {
            layer: l,
            x,
            y,
            step: 1.0 / scale,
            rows: span(y, y1, h),
            cols: span(x, x1, w),
            colour: (b.level.clamp(0.0, 1.0) * cover as f32 + 0.5) as u32,
            cover,
            exact,
        })
    }

    /// Where a screen row or column reads the layer: two pixels and a weight of 128.
    /// `None` for a pixel means past the edge, which is see-through.
    fn tap(&self, screen: usize, from: f32, n: usize) -> (Option<usize>, Option<usize>, u32) {
        let p = (screen as f32 + 0.5 - from) * self.step - 0.5;
        let a = p.floor();
        let inside = |v: f32| (v >= 0.0 && v < n as f32).then_some(v as usize);
        (inside(a), inside(a + 1.0), ((p - a) * 128.0) as u32)
    }
}

/// A premultiplied colour with its colour and coverage scaled (each of 256).
#[inline]
fn weighed(c: u32, colour: u32, cover: u32) -> u32 {
    if colour == 256 && cover == 256 {
        return c;
    }
    const M: u32 = 0x00ff_00ff;
    let rb = (((c & M) * colour) >> 8) & M;
    let g = (((c >> 8) & 0xff) * colour) & 0xff00;
    let a = (((c >> 24) * cover) >> 8) << 24;
    rb | g | a
}

/// Opaque `b` darkened by a shadow of `a` (of 255) at `cover` (of 256).
#[inline]
fn shaded(b: u32, a: u32, cover: u32) -> u32 {
    const M: u32 = 0x00ff_00ff;
    let k = 256 - ((a * cover + 128) >> 8);
    let rb = (((b & M) * k) >> 8) & M;
    let g = (((b >> 8) & 0xff) * k) & 0xff00;
    rb | g | 0xff00_0000
}

impl Renderer {
    /// Puts a picture together: what is behind, then every shadow, then every case.
    pub fn compose(&self, scene: &Scene, out: &mut Vec<u8>) {
        let behind = &scene.behind;
        let (w, h) = (behind.new.w, behind.new.h);
        out.clear();
        out.resize(w * h * 4, 255);
        if w == 0 || h == 0 {
            return;
        }
        let part = |v: f32| (v.clamp(0.0, 1.0) * 128.0 + 0.5) as u32;
        let (fade, dim) = (part(behind.fade), part(behind.dim));
        fn place<'a>(list: &[Blit<'a>], w: usize, h: usize) -> Vec<Placed<'a>> {
            list.iter().filter_map(|b| Placed::new(b, w, h)).collect()
        }
        let (shadows, cases) = (place(&scene.shadows, w, h), place(&scene.cases, w, h));
        const BAND: usize = 16;
        let bands: Vec<Mutex<(usize, &mut [u8])>> = out
            .chunks_mut(w * 4 * BAND)
            .enumerate()
            .map(|(i, r)| Mutex::new((i * BAND, r)))
            .collect();
        let next = AtomicUsize::new(0);
        self.pool.run(&|| {
            while let Some(m) = bands.get(next.fetch_add(1, Ordering::Relaxed)) {
                let mut m = m.lock().unwrap_or_else(|e| e.into_inner());
                let first = m.0;
                for (j, row) in m.1.chunks_exact_mut(w * 4).enumerate() {
                    let y = first + j;
                    let line = y * w * 4..(y + 1) * w * 4;
                    row.copy_from_slice(&behind.new.px[line.clone()]);
                    if fade < 128 {
                        let old = behind.old.px[line].as_chunks::<4>().0;
                        for (o, a) in row.as_chunks_mut::<4>().0.iter_mut().zip(old) {
                            let mixed = blend(get(a), get(o), fade);
                            put(o, mixed);
                        }
                    }
                    if dim > 0 {
                        for o in row.as_chunks_mut::<4>().0 {
                            let dimmed = blend(get(o), 0xff00_0000, dim);
                            put(o, dimmed);
                        }
                    }
                    for s in shadows.iter().filter(|s| (s.rows.0..s.rows.1).contains(&y)) {
                        shadow_row(s, y, row);
                    }
                    for c in cases.iter().filter(|c| (c.rows.0..c.rows.1).contains(&y)) {
                        case_row(c, y, row);
                    }
                }
            }
        });
    }
}

fn shadow_row(s: &Placed, y: usize, row: &mut [u8]) {
    let l = s.layer;
    let dark = |x: Option<usize>, y: Option<usize>| match (x, y) {
        (Some(x), Some(y)) => u32::from(l.px[y * l.w + x]),
        _ => 0,
    };
    let (y0, y1, fy) = s.tap(y, s.y, l.h);
    for x in s.cols.0..s.cols.1 {
        let a = if s.exact {
            let lx = x as i64 - s.x as i64;
            dark((0..l.w as i64).contains(&lx).then_some(lx as usize), y0)
        } else {
            let (x0, x1, fx) = s.tap(x, s.x, l.w);
            let top = dark(x0, y0) * (128 - fx) + dark(x1, y0) * fx;
            let low = dark(x0, y1) * (128 - fx) + dark(x1, y1) * fx;
            (top * (128 - fy) + low * fy) >> 14
        };
        if a > 0 {
            let o = &mut row[x * 4..x * 4 + 4];
            put(o, shaded(get(o), a, s.cover));
        }
    }
}

fn case_row(c: &Placed, y: usize, row: &mut [u8]) {
    let l = c.layer;
    let at = |x: Option<usize>, y: Option<usize>| match (x, y) {
        (Some(x), Some(y)) => get(&l.px[(y * l.w + x) * 4..][..4]),
        _ => 0,
    };
    if c.exact {
        // Whole pixels: a straight copy of one row of the layer.
        let ly = (y as i64 - c.y as i64) as usize;
        let lx = (c.cols.0 as i64 - c.x as i64) as usize;
        let n = (c.cols.1 - c.cols.0).min(l.w - lx);
        let from = &l.px[(ly * l.w + lx) * 4..][..n * 4];
        let to = row[c.cols.0 * 4..][..n * 4].as_chunks_mut::<4>().0;
        for (o, p) in to.iter_mut().zip(from.as_chunks::<4>().0) {
            let p = get(p);
            if p != 0 {
                let on = over(weighed(p, c.colour, c.cover), get(o));
                put(o, on);
            }
        }
        return;
    }
    let (y0, y1, fy) = c.tap(y, c.y, l.h);
    for x in c.cols.0..c.cols.1 {
        let (x0, x1, fx) = c.tap(x, c.x, l.w);
        let top = blend(at(x0, y0), at(x1, y0), fx);
        let low = blend(at(x0, y1), at(x1, y1), fx);
        let p = blend(top, low, fy);
        if p != 0 {
            let o = &mut row[x * 4..x * 4 + 4];
            put(o, over(weighed(p, c.colour, c.cover), get(o)));
        }
    }
}

#[inline]
fn get(p: &[u8]) -> u32 {
    u32::from_le_bytes([p[0], p[1], p[2], p[3]])
}

#[inline]
fn put(p: &mut [u8], c: u32) {
    p.copy_from_slice(&c.to_le_bytes());
}

/// Premultiplied `c` over opaque `b`.
#[inline]
fn over(c: u32, b: u32) -> u32 {
    const M: u32 = 0x00ff_00ff;
    let k = 255 - (c >> 24);
    let k = k + (k >> 7);
    let lo = (((b & M) * k) >> 8) & M;
    let hi = (((b >> 8) & M) * k) & !M;
    (c + (lo | hi)) | 0xff00_0000
}

/// Two packed colours mixed by `t` / 128.
#[inline]
fn blend(a: u32, b: u32, t: u32) -> u32 {
    const M: u32 = 0x00ff_00ff;
    let lo = ((a & M) * (128 - t) + (b & M) * t) >> 7;
    let hi = ((a >> 8) & M) * (128 - t) + ((b >> 8) & M) * t;
    (lo & M) | ((hi << 1) & !M)
}

fn setup(f: &Frame) -> Vec<Tri> {
    let mut tris = Vec::new();
    let mut screen: Vec<(f32, f32, f32)> = Vec::new();
    let (vw, vh) = (f.width as f32, f.height as f32);
    for (pi, part) in f.parts.iter().enumerate() {
        if part.opacity < 0.004 {
            continue;
        }
        screen.clear();
        let view = f.camera.view();
        screen.extend(
            part.mesh
                .verts
                .iter()
                .map(|v| view.project(part.surface.xf.point(v.p))),
        );
        for (idx, face) in &part.mesh.tris {
            let [i0, i1, i2] = idx.map(usize::from);
            // Screen y points down, so swap to make visible triangles positive.
            let (s0, s1, s2) = (screen[i0], screen[i2], screen[i1]);
            let (v0, v1, v2) = (
                part.mesh.verts[i0],
                part.mesh.verts[i2],
                part.mesh.verts[i1],
            );
            if [s0, s1, s2]
                .iter()
                .any(|s| s.2 <= 0.0 || !s.2.is_finite() || s.0.abs() > GUARD || s.1.abs() > GUARD)
            {
                continue;
            }
            let fx = |v: f32| (v * SUB).round() as i64;
            let p = [
                (fx(s0.0), fx(s0.1)),
                (fx(s1.0), fx(s1.1)),
                (fx(s2.0), fx(s2.1)),
            ];
            let area = (p[1].0 - p[0].0) * (p[2].1 - p[0].1) - (p[2].0 - p[0].0) * (p[1].1 - p[0].1);
            if area <= 0 {
                continue;
            }
            let min = |a: f32, b: f32, c: f32| a.min(b).min(c);
            let max = |a: f32, b: f32, c: f32| a.max(b).max(c);
            let (x0, x1) = (min(s0.0, s1.0, s2.0), max(s0.0, s1.0, s2.0));
            let (y0, y1) = (min(s0.1, s1.1, s2.1), max(s0.1, s1.1, s2.1));
            if x1 < 0.0 || y1 < 0.0 || x0 >= vw || y0 >= vh {
                continue;
            }
            let edge = |a: (i64, i64), b: (i64, i64)| {
                let (ex, ey) = (-(b.1 - a.1), b.0 - a.0);
                // Top-left rule: pixels on a shared edge belong to one triangle.
                let top_left = ey > 0 && ex == 0 || ex > 0;
                (ex, ey, -(ex * a.0 + ey * a.1) - i64::from(!top_left))
            };
            // Attribute planes, solved relative to the first vertex.
            let (dx1, dy1) = (s1.0 - s0.0, s1.1 - s0.1);
            let (dx2, dy2) = (s2.0 - s0.0, s2.1 - s0.1);
            let inv = 1.0 / (dx1 * dy2 - dx2 * dy1);
            if !inv.is_finite() {
                continue;
            }
            let plane = |a0: f32, a1: f32, a2: f32| {
                let (d1, d2) = (a1 - a0, a2 - a0);
                Plane {
                    a: a0,
                    b: (d1 * dy2 - d2 * dy1) * inv,
                    c: (d2 * dx1 - d1 * dx2) * inv,
                }
            };
            let over_w = |g: fn(V3) -> f32, n: bool| {
                let pick = |v: &crate::mesh::Vertex| g(if n { v.n } else { v.p });
                plane(pick(&v0) * s0.2, pick(&v1) * s1.2, pick(&v2) * s2.2)
            };
            tris.push(Tri {
                edges: [edge(p[0], p[1]), edge(p[1], p[2]), edge(p[2], p[0])],
                origin: (s0.0, s0.1),
                iw: plane(s0.2, s1.2, s2.2),
                pos: [
                    over_w(|v| v.x, false),
                    over_w(|v| v.y, false),
                    over_w(|v| v.z, false),
                ],
                nrm: [
                    over_w(|v| v.x, true),
                    over_w(|v| v.y, true),
                    over_w(|v| v.z, true),
                ],
                flat: v0.n,
                part: pi as u32,
                face: *face,
                bounds: (
                    x0.max(0.0) as i32,
                    y0.max(0.0) as i32,
                    x1.min(vw - 1.0) as i32,
                    y1.min(vh - 1.0) as i32,
                ),
            });
        }
    }
    // Nearest parts first: hidden pixels fail the depth test before they are shaded.
    tris.sort_by(|a, b| b.iw.a.total_cmp(&a.iw.a));
    tris
}

struct Tile {
    depth: Vec<[f32; 4]>,
    color: Vec<[[u8; 4]; 4]>,
}

impl Tile {
    fn new() -> Tile {
        Tile {
            depth: vec![[0.0; 4]; TILE * TILE],
            color: vec![[[0; 4]; 4]; TILE * TILE],
        }
    }

    /// `None` when nothing shows up in this tile.
    fn render(
        &mut self,
        f: &Frame,
        tris: &[Tri],
        flats: &[Flat],
        bin: &[u32],
        ox: usize,
        oy: usize,
    ) -> Option<Vec<u8>> {
        let shadows = self.shadows(f, ox, oy);
        if bin.is_empty() && shadows.is_empty() {
            return None;
        }
        let mut out = vec![0u8; TILE * TILE * 4];
        self.depth.fill([0.0; 4]);
        self.color.fill([[0; 4]; 4]);
        for &i in bin {
            let t = &tris[i as usize];
            self.triangle(f, t, &flats[t.part as usize], ox as i32, oy as i32);
        }
        self.resolve(f, &shadows, ox, oy, &mut out);
        Some(out)
    }

    fn triangle(&mut self, f: &Frame, t: &Tri, flat: &Flat, ox: i32, oy: i32) {
        const BLOCK: i32 = 8;
        let part = &f.parts[t.part as usize];
        let (x0, x1) = (t.bounds.0.max(ox), t.bounds.2.min(ox + TILE as i32 - 1));
        let (y0, y1) = (t.bounds.1.max(oy), t.bounds.3.min(oy + TILE as i32 - 1));
        let mut by = y0 & !(BLOCK - 1);
        while by <= y1 {
            let mut bx = x0 & !(BLOCK - 1);
            while bx <= x1 {
                // Whole-block accept / reject from the four corners.
                let (l, r) = (i64::from(bx) * 256, i64::from(bx + BLOCK) * 256);
                let (u, d) = (i64::from(by) * 256, i64::from(by + BLOCK) * 256);
                let (mut all, mut none) = (true, false);
                for (a, b, c) in &t.edges {
                    let hi = c + (a * l).max(a * r) + (b * u).max(b * d);
                    let lo = c + (a * l).min(a * r) + (b * u).min(b * d);
                    none |= hi < 0;
                    all &= lo >= 0;
                }
                if !none {
                    for y in by.max(y0)..(by + BLOCK).min(y1 + 1) {
                        for x in bx.max(x0)..(bx + BLOCK).min(x1 + 1) {
                            let mask = if all { 15 } else { coverage(t, x, y) };
                            if mask != 0 {
                                self.pixel(f, part, t, flat, x, y, mask, ox, oy);
                            }
                        }
                    }
                }
                bx += BLOCK;
            }
            by += BLOCK;
        }
    }

    #[allow(clippy::too_many_arguments)]
    #[inline]
    fn pixel(&mut self, f: &Frame, part: &Part, t: &Tri, flat: &Flat, x: i32, y: i32, mask: u8, ox: i32, oy: i32) {
        let at = (y - oy) as usize * TILE + (x - ox) as usize;
        let (px, py) = (x as f32 - t.origin.0, y as f32 - t.origin.1);
        let depth = &mut self.depth[at];
        let mut pass = 0u8;
        for (s, (sx, sy)) in SAMPLES.iter().enumerate() {
            if mask & (1 << s) != 0 {
                let z = t.iw.at(px + *sx as f32 / 256.0, py + *sy as f32 / 256.0);
                if z > depth[s] {
                    depth[s] = z;
                    pass |= 1 << s;
                }
            }
        }
        if pass == 0 {
            return;
        }
        let (cx, cy) = (px + 0.5, py + 0.5);
        let w = 1.0 / t.iw.at(cx, cy);
        let [ax, ay, az] = &t.pos;
        let p = v3(ax.at(cx, cy), ay.at(cx, cy), az.at(cx, cy)) * w;
        let fp = Footprint {
            dx: (v3(ax.b, ay.b, az.b) - p * t.iw.b) * w,
            dy: (v3(ax.c, ay.c, az.c) - p * t.iw.c) * w,
        };
        let n = if t.face == Face::Side {
            let [nx, ny, nz] = &t.nrm;
            (v3(nx.at(cx, cy), ny.at(cx, cy), nz.at(cx, cy)) * w).norm()
        } else {
            t.flat
        };
        let c = part.surface.shade(t.face, p, n, fp, f.camera.eye, &f.light, flat);
        let rgb = encode(tone(c));
        let px = if part.opacity >= 1.0 {
            [rgb[0], rgb[1], rgb[2], 255]
        } else {
            [rgb[0], rgb[1], rgb[2], 255].map(|c| (f32::from(c) * part.opacity + 0.5) as u8)
        };
        let color = &mut self.color[at];
        for (s, slot) in color.iter_mut().enumerate() {
            if pass & (1 << s) != 0 {
                *slot = px;
            }
        }
    }

    /// Shadows that can reach the tile.
    fn shadows<'a>(&self, f: &'a Frame, ox: usize, oy: usize) -> Vec<&'a Shadow> {
        // Below the horizon only.
        let bottom = f.camera.ray(0.0, (oy + TILE) as f32);
        if bottom.y >= -1e-4 {
            return Vec::new();
        }
        f.shadows
            .iter()
            .filter(|s| {
                let reach = s.half.0.hypot(s.half.1) + SHADOW_REACH;
                let mid = f.camera.project(s.at);
                let r = reach * f.camera.focal * mid.2 * 1.15;
                let half = TILE as f32 / 2.0;
                let (cx, cy) = (ox as f32 + half, oy as f32 + half);
                // Seen from just above, the ground is strongly foreshortened.
                let near = f.camera.project(s.at + v3(0.0, 0.0, reach)).1;
                let far = f.camera.project(s.at - v3(0.0, 0.0, reach)).1;
                s.strength > 0.0
                    && (cx - mid.0).abs() < r + half
                    && cy + half > far
                    && cy - half < near
            })
            .collect()
    }

    fn resolve(&self, f: &Frame, shadows: &[&Shadow], ox: usize, oy: usize, out: &mut [u8]) {
        let dark = (!shadows.is_empty()).then(|| shadow_grid(f, shadows, ox, oy));
        for y in 0..TILE {
            for x in 0..TILE {
                let s = &self.color[y * TILE + x];
                let mut c: [u32; 4] = if s[0] == s[1] && s[1] == s[2] && s[2] == s[3] {
                    s[0].map(u32::from)
                } else {
                    std::array::from_fn(|i| {
                        (s.iter().map(|p| u32::from(p[i])).sum::<u32>() + 2) / 4
                    })
                };
                if c[3] < 255
                    && let Some(grid) = &dark
                {
                    let (gx, gy) = (x / CELL, y / CELL);
                    let (fx, fy) = (
                        (x % CELL) as f32 / CELL as f32,
                        (y % CELL) as f32 / CELL as f32,
                    );
                    let k = mix(
                        mix(grid[gy][gx], grid[gy][gx + 1], fx),
                        mix(grid[gy + 1][gx], grid[gy + 1][gx + 1], fx),
                        fy,
                    );
                    c[3] += ((255 - c[3]) as f32 * k + 0.5) as u32;
                }
                let o = &mut out[(y * TILE + x) * 4..][..4];
                for i in 0..4 {
                    o[i] = c[i].min(255) as u8;
                }
            }
        }
    }
}

/// How far a shadow spreads past the case, in millimetres.
pub const SHADOW_REACH: f32 = 46.0;
/// Shadows are smooth, so they are evaluated every few pixels and interpolated.
const CELL: usize = 4;
type Grid = [[f32; TILE / CELL + 1]; TILE / CELL + 1];

fn shadow_grid(f: &Frame, shadows: &[&Shadow], ox: usize, oy: usize) -> Grid {
    std::array::from_fn(|j| {
        std::array::from_fn(|i| {
            let ray = f.camera.ray(
                (ox + i * CELL) as f32 + 0.5,
                (oy + j * CELL) as f32 + 0.5,
            );
            if ray.y >= -1e-4 {
                return 0.0;
            }
            darkness(shadows, f.camera.eye + ray * (-f.camera.eye.y / ray.y))
        })
    })
}

fn darkness(shadows: &[&Shadow], p: V3) -> f32 {
    let mut light = 1.0;
    for s in shadows {
        let (sin, cos) = s.turn;
        let (dx, dz) = (p.x - s.at.x, p.z - s.at.z);
        let (lx, lz) = (dx * cos - dz * sin, dx * sin + dz * cos);
        let (ex, ez) = (
            (lx.abs() - s.half.0).max(0.0),
            (lz.abs() - s.half.1).max(0.0),
        );
        let d = (ex * ex + ez * ez).sqrt();
        let k = clamp01(1.0 - d / SHADOW_REACH);
        // A tight contact line plus a wide soft pool.
        light *= 1.0 - s.strength * (0.55 * k * k * k + 0.45 * clamp01(1.0 - d / 7.0));
    }
    1.0 - light
}

#[inline]
fn coverage(t: &Tri, x: i32, y: i32) -> u8 {
    let (x, y) = (i64::from(x) * 256, i64::from(y) * 256);
    let mut mask = 0;
    for (i, (sx, sy)) in SAMPLES.iter().enumerate() {
        let (px, py) = (x + sx, y + sy);
        if t.edges.iter().all(|(a, b, c)| a * px + b * py + c >= 0) {
            mask |= 1 << i;
        }
    }
    mask
}

/// Soft shoulder so highlights roll off instead of clipping.
#[inline]
fn tone(c: V3) -> V3 {
    let f = |x: f32| {
        if x < 0.8 {
            x
        } else {
            0.8 + 0.2 * (1.0 - (-(x - 0.8) * 3.2).exp())
        }
    };
    v3(f(c.x), f(c.y), f(c.z))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn see_through_pixels_let_the_picture_through() {
        let half = u32::from_le_bytes([100, 0, 0, 128]);
        let on = over(half, u32::from_le_bytes([200, 200, 200, 255])).to_le_bytes();
        assert!(on[0].abs_diff(199) <= 1 && on[1].abs_diff(99) <= 1);
        assert_eq!(on[3], 255);
        let white = u32::from_le_bytes([255; 4]);
        for a in 0..=255u8 {
            let c = u32::from_le_bytes([a, a, a, a]);
            let v = over(c, white).to_le_bytes();
            assert!(v.iter().all(|c| *c >= 253), "{a}: {v:?}");
        }
    }

    fn grey(w: usize, h: usize, v: u8) -> Backdrop {
        Backdrop { w, h, px: [v, v, v, 255].repeat(w * h) }
    }

    fn square(n: usize, px: [u8; 4]) -> Layer {
        Layer { w: n, h: n, dx: 0, dy: 0, px: px.repeat(n * n) }
    }

    fn picture(b: &Backdrop, shadows: Vec<Blit>, cases: Vec<Blit>) -> Vec<u8> {
        let behind = Behind { old: b, new: b, fade: 1.0, dim: 0.0 };
        let mut out = Vec::new();
        Renderer::new(2).compose(&Scene { behind, shadows, cases }, &mut out);
        out
    }

    fn blit(layer: &Layer, at: (f32, f32)) -> Blit<'_> {
        Blit { layer, at, scale: 1.0, opacity: 1.0, level: 1.0 }
    }

    #[test]
    fn an_empty_scene_is_the_picture_behind() {
        let b = grey(40, 20, 90);
        assert!(picture(&b, Vec::new(), Vec::new()) == b.px);
    }

    #[test]
    fn a_case_lands_where_it_is_put_and_is_cut_at_the_edges() {
        let b = grey(40, 20, 90);
        let red = square(8, [200, 0, 0, 255]);
        let out = picture(&b, Vec::new(), vec![blit(&red, (4.0, 3.0)), blit(&red, (36.0, -5.0)), blit(&red, (-30.0, 50.0))]);
        let at = |x: usize, y: usize| &out[(y * 40 + x) * 4..][..4];
        assert_eq!(at(4, 3), [200, 0, 0, 255]);
        assert_eq!(at(11, 10), [200, 0, 0, 255]);
        assert_eq!(at(12, 10), [90, 90, 90, 255]);
        assert_eq!(at(3, 3), [90, 90, 90, 255]);
        assert_eq!(at(39, 0), [200, 0, 0, 255]);
        assert_eq!(at(35, 0), [90, 90, 90, 255]);
    }

    #[test]
    fn brightness_and_opacity_are_separate() {
        let b = grey(8, 8, 100);
        let white = square(8, [255, 255, 255, 255]);
        let dimmed = picture(&b, Vec::new(), vec![Blit { level: 0.5, ..blit(&white, (0.0, 0.0)) }]);
        assert!(dimmed[0].abs_diff(127) <= 2, "{}", dimmed[0]);
        let faded = picture(&b, Vec::new(), vec![Blit { opacity: 0.5, ..blit(&white, (0.0, 0.0)) }]);
        assert!(faded[0].abs_diff(178) <= 2, "{}", faded[0]);
        let gone = picture(&b, Vec::new(), vec![Blit { opacity: 0.0, ..blit(&white, (0.0, 0.0)) }]);
        assert!(gone == b.px);
    }

    #[test]
    fn a_shadow_darkens_and_never_hides() {
        let b = grey(8, 8, 100);
        let shadow = Layer { w: 8, h: 8, dx: 0, dy: 0, px: vec![128; 64] };
        let out = picture(&b, vec![blit(&shadow, (0.0, 0.0))], Vec::new());
        assert!(out[0].abs_diff(50) <= 2 && out[3] == 255, "{:?}", &out[..4]);
    }

    #[test]
    fn a_scaled_case_covers_its_scaled_room() {
        let b = grey(64, 64, 0);
        let white = square(20, [255, 255, 255, 255]);
        let out = picture(&b, Vec::new(), vec![Blit { scale: 1.5, ..blit(&white, (10.0, 10.0)) }]);
        let at = |x: usize, y: usize| out[(y * 64 + x) * 4];
        assert_eq!(at(25, 25), 255);
        assert_eq!(at(11, 11), 255);
        assert_eq!(at(38, 38), 255);
        assert_eq!(at(8, 25), 0);
        assert_eq!(at(42, 25), 0);
        // Soft at the very edge, never brighter than the case.
        assert!(at(10, 25) > 0 && at(39, 25) > 0);
    }
}
