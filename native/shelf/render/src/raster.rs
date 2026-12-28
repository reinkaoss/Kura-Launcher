//! Tile renderer: perspective triangles, 4 coverage samples and one shaded
//! colour per pixel, as premultiplied sRGB. Also puts the finished faces of cases
//! together, at any angle, over what is behind them.

use std::ops::Range;
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};

use crate::backdrop::Backdrop;
use crate::math::{V3, v3};
use crate::mesh::{Face, Mesh};
use crate::pool::Pool;
use crate::shade::{Flat, Footprint, Light, Surface};
use crate::sprite::Face as Side;
use crate::texture::encode;
use crate::waves::{Scratch, Waves};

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
    fn view(&self) -> View {
        let (s, c) = self.tilt.sin_cos();
        View { cam: *self, s, c }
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

pub struct Part<'a> {
    pub mesh: &'a Mesh,
    pub surface: Surface<'a>,
    pub opacity: f32,
}

/// What a finished picture has behind the cases.
#[derive(Clone, Copy)]
pub enum Behind<'a> {
    /// The picture of a game, on its way to the next one: `fade` 0 = `old`, 1 = `new`.
    Pictures { old: &'a Backdrop, new: &'a Backdrop, fade: f32 },
    Waves(&'a Waves),
}

/// An upright edge of a case on the screen: how far across it is, and how many pixels a
/// millimetre has there.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Edge {
    pub x: f32,
    pub scale: f32,
}

/// One face of a case, between two upright edges. The camera looks straight ahead, so they
/// stay upright at any angle, and each column of the screen shows one column of the face.
#[derive(Clone, Copy)]
pub struct Quad<'a> {
    pub face: &'a Side,
    pub left: Edge,
    pub right: Edge,
    /// Millimetres from the height of the eye up to the top of it.
    pub up: f32,
    /// The same down to its bottom: as far as the floor for all that stands on it.
    pub down: f32,
    pub opacity: f32,
    /// Brightness.
    pub level: f32,
}

/// Everything in one picture, back to front.
pub struct Scene<'a> {
    pub width: usize,
    pub height: usize,
    pub behind: Behind<'a>,
    /// How dark that is: 1 = black.
    pub dim: f32,
    /// The height of the eye on the screen, in pixels from the top, and in millimetres above
    /// the floor that all cases stand on.
    pub horizon: f32,
    pub eye: f32,
    pub quads: Vec<Quad<'a>>,
}

pub struct Frame<'a> {
    pub width: usize,
    pub height: usize,
    pub camera: Camera,
    pub light: Light,
    pub parts: Vec<Part<'a>>,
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

/// How far down the floor mirrors a case, in pixels of a screen 1080 high, and how much.
const MIRROR: f32 = 74.0;
const MIRRORED: f32 = 0.34;

/// A column of the screen that shows part of a face.
#[derive(Clone, Copy)]
struct Column {
    top: f32,
    bottom: f32,
    /// Where the mirror image of its bottom is: the same place for all that stands on the floor.
    image: f32,
    floor: f32,
    /// Pixels of the face to one of the screen, downwards.
    step: f32,
    /// The two columns of the face to read, and how much of the second (of 128).
    from: u32,
    next: u32,
    part: u32,
    /// How much of this column it covers (of 256): less at its left and right edge.
    cover: f32,
}

/// A quad worked out for the screen.
struct Placed<'a> {
    px: &'a [u32],
    w: usize,
    h: usize,
    first: usize,
    columns: Vec<Column>,
    /// The columns of the face that hide all that is behind them.
    solid: &'a Range<usize>,
    /// Screen rows it touches, its mirror image among them.
    rows: (usize, usize),
    level: f32,
    mirror: f32,
}

impl<'a> Placed<'a> {
    fn new(q: &Quad<'a>, s: &Scene) -> Option<Placed<'a>> {
        let (a, b) = (q.left, q.right);
        let sound = [a.x, b.x, a.scale, b.scale, q.up, q.down].iter().all(|v| v.is_finite() && v.abs() < GUARD);
        // Seen from behind, or on its side.
        if !sound || b.x - a.x < 0.05 || a.scale <= 0.0 || b.scale <= 0.0 || q.opacity <= 0.0 {
            return None;
        }
        let (x0, x1) = (a.x.max(0.0), b.x.min(s.width as f32));
        if x1 <= x0 {
            return None;
        }
        let level = q.face.level(b.x - a.x);
        let (w, h) = (level.w, q.face.h);
        let first = x0 as usize;
        let columns: Vec<Column> = (first..(x1.ceil() as usize).min(s.width))
            .map(|x| {
                let (l, r) = ((x as f32).max(a.x), (x as f32 + 1.0).min(b.x));
                let t = ((l + r) * 0.5 - a.x) / (b.x - a.x);
                let scale = a.scale + (b.scale - a.scale) * t;
                // What is further away takes less room: not every column shows as much.
                let u = (t * b.scale / scale * w as f32 - 0.5).clamp(0.0, (w - 1) as f32);
                let (top, bottom) = (s.horizon - q.up * scale, s.horizon + q.down * scale);
                let floor = s.horizon + s.eye * scale;
                Column {
                    top,
                    bottom,
                    image: 2.0 * floor - bottom,
                    floor,
                    step: h as f32 / (bottom - top).max(0.01),
                    from: u as u32,
                    next: (u as u32 + 1).min(w as u32 - 1),
                    part: (u.fract() * 128.0) as u32,
                    cover: (r - l).max(0.0) * q.opacity.min(1.0) * 256.0,
                }
            })
            .collect();
        let mirror = MIRROR * s.height as f32 / 1080.0;
        let top = columns.iter().fold(f32::MAX, |m, c| m.min(c.top));
        let bottom = columns.iter().fold(f32::MIN, |m, c| m.max(c.floor));
        let rows = (top.max(0.0) as usize, ((bottom + mirror).ceil().max(0.0) as usize).min(s.height));
        (rows.0 < rows.1).then_some(Placed {
            px: &level.px,
            w,
            h,
            first,
            columns,
            solid: &level.solid,
            rows,
            level: q.level.clamp(0.0, 1.0),
            mirror,
        })
    }

    /// The colour of the face in a column, `v` pixels of the face from its top.
    #[inline]
    fn read(&self, c: &Column, v: f32) -> u32 {
        let v = (v - 0.5).clamp(0.0, (self.h - 1) as f32);
        let (y, part) = (v as usize, (v.fract() * 128.0) as u32);
        let row = |y: usize| {
            let row = &self.px[y * self.w..][..self.w];
            blend(row[c.from as usize], row[c.next as usize], c.part)
        };
        if part == 0 || y + 1 >= self.h { row(y) } else { blend(row(y), row(y + 1), part) }
    }

    /// Puts it on a row of the screen. `ON`: that row is opaque, and stays so.
    fn row<const ON: bool>(&self, y: usize, row: &mut [u8]) {
        let y = y as f32;
        let mut put_on = |i: usize, p: u32, cover: f32, level: f32| {
            if p != 0 {
                let o = &mut row[(self.first + i) * 4..][..4];
                let cover = cover + 0.5;
                let mixed = over(weighed(p, (cover * level) as u32, cover as u32), get(o));
                put(o, if ON { mixed | 0xff00_0000 } else { mixed });
            }
        };
        for (i, c) in self.columns.iter().enumerate().filter(|(_, c)| c.cover > 0.0) {
            if y + 1.0 > c.top && y < c.bottom {
                let part = (y + 1.0).min(c.bottom) - y.max(c.top);
                put_on(i, self.read(c, (y + 0.5 - c.top) * c.step), c.cover * part.min(1.0), self.level);
            }
            if y + 1.0 > c.image && y < c.floor + self.mirror {
                let down = (y + 0.5 - c.image).max(0.0);
                let left = (1.0 - (y + 0.5 - c.floor).max(0.0) / self.mirror).max(0.0);
                let part = (y + 1.0 - c.image).min(1.0) * MIRRORED * left * left;
                put_on(i, self.read(c, self.h as f32 - down * c.step), c.cover * part, self.level);
            }
        }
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

/// The faces as they are on the screen, without what another one hides: on a bookshelf the
/// front or the back of nearly every case is behind the next spine.
fn placed<'a>(scene: &Scene<'a>) -> Vec<Placed<'a>> {
    let mut quads: Vec<Placed> = scene.quads.iter().filter_map(|q| Placed::new(q, scene)).collect();
    // From where to where each column of the screen is hidden, by the highest one in front.
    let mut hidden = vec![(f32::MAX, f32::MIN); scene.width];
    for q in quads.iter_mut().rev() {
        for (c, by) in q.columns.iter_mut().zip(&mut hidden[q.first..]) {
            // Cases beside each other are not quite as high on the screen as each other.
            if by.0 <= c.top + 1.0 && c.bottom <= by.1 + 1.0 {
                c.cover = 0.0;
            } else if c.cover >= 255.5
                && q.solid.contains(&(c.from as usize))
                && q.solid.contains(&(c.next as usize))
                && c.bottom - c.top > by.1 - by.0
            {
                *by = (c.top, c.bottom);
            }
        }
        let seen = |c: &Column| c.cover > 0.0;
        q.columns.truncate(q.columns.iter().rposition(seen).map_or(0, |last| last + 1));
        let first = q.columns.iter().position(seen).unwrap_or(0);
        q.columns.drain(..first);
        q.first += first;
    }
    quads.retain(|q| !q.columns.is_empty());
    quads
}

fn stand<const ON: bool>(quads: &[Placed], first: usize, w: usize, rows: &mut [u8]) {
    for (j, row) in rows.chunks_exact_mut(w * 4).enumerate() {
        let y = first + j;
        for q in quads.iter().filter(|q| (q.rows.0..q.rows.1).contains(&y)) {
            q.row::<ON>(y, row);
        }
    }
}

impl Renderer {
    /// Puts a picture together: what is behind, then every face, in the order they come.
    pub fn compose(&self, scene: &Scene, out: &mut Vec<u8>) {
        let quads = placed(scene);
        self.bands(scene, out, |first, rows, scratch| {
            behind(scene, first, rows, scratch);
            stand::<true>(&quads, first, scene.width, rows);
        });
    }

    /// Only the cases, with nothing behind them: `compose_with` puts them before anything.
    pub fn cases(&self, scene: &Scene, out: &mut Vec<u8>) {
        let quads = placed(scene);
        self.bands(scene, out, |first, rows, _| {
            rows.fill(0);
            stand::<false>(&quads, first, scene.width, rows);
        });
    }

    /// The same picture as `compose`, for cases that have not moved since `cases` drew them.
    pub fn compose_with(&self, scene: &Scene, cases: &[u8], out: &mut Vec<u8>) {
        self.bands(scene, out, |first, rows, scratch| {
            behind(scene, first, rows, scratch);
            let at = first * scene.width * 4;
            let cases = cases.get(at..at + rows.len()).unwrap_or_default();
            for (o, c) in rows.as_chunks_mut::<4>().0.iter_mut().zip(cases.as_chunks::<4>().0) {
                match c[3] {
                    0 => {}
                    255 => *o = *c,
                    _ => *o = (over(get(c), get(o)) | 0xff00_0000).to_le_bytes(),
                }
            }
        });
    }

    /// Has the threads paint `out`, some rows at a time: which is the first, and its pixels.
    fn bands(&self, scene: &Scene, out: &mut Vec<u8>, paint: impl Fn(usize, &mut [u8], &mut Scratch) + Sync) {
        const BAND: usize = 16;
        let (w, h) = (scene.width, scene.height);
        out.resize(w * h * 4, 255);
        if w == 0 || h == 0 {
            return;
        }
        let bands: Vec<Mutex<(usize, &mut [u8])>> = out
            .chunks_mut(w * 4 * BAND)
            .enumerate()
            .map(|(i, r)| Mutex::new((i * BAND, r)))
            .collect();
        let next = AtomicUsize::new(0);
        self.pool.run(&|| {
            let mut scratch = Scratch::default();
            while let Some(m) = bands.get(next.fetch_add(1, Ordering::Relaxed)) {
                let mut m = m.lock().unwrap_or_else(|e| e.into_inner());
                let first = m.0;
                paint(first, m.1, &mut scratch);
            }
        });
    }
}

fn behind(scene: &Scene, first: usize, rows: &mut [u8], scratch: &mut Scratch) {
    match scene.behind {
        Behind::Waves(waves) => waves.rows(first, rows, scene.dim, scratch),
        Behind::Pictures { old, new, fade } => pictures(old, new, fade, scene.dim, first * scene.width * 4, rows),
    }
}

/// Part of the pictures behind, from the byte `at` on.
fn pictures(old: &Backdrop, new: &Backdrop, fade: f32, dim: f32, at: usize, out: &mut [u8]) {
    let part = |v: f32| (v.clamp(0.0, 1.0) * 128.0 + 0.5) as u32;
    let (fade, dim, line) = (part(fade), part(dim), at..at + out.len());
    out.copy_from_slice(&new.px[line.clone()]);
    if fade < 128 {
        for (o, a) in out.as_chunks_mut::<4>().0.iter_mut().zip(old.px[line].as_chunks::<4>().0) {
            let mixed = blend(get(a), get(o), fade);
            put(o, mixed);
        }
    }
    if dim > 0 {
        for o in out.as_chunks_mut::<4>().0 {
            let dimmed = blend(get(o), 0xff00_0000, dim);
            put(o, dimmed);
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

/// Premultiplied `c` over `b`, which may be see-through as well.
#[inline]
fn over(c: u32, b: u32) -> u32 {
    const M: u32 = 0x00ff_00ff;
    let k = 255 - (c >> 24);
    let k = k + (k >> 7);
    let lo = (((b & M) * k) >> 8) & M;
    let hi = (((b >> 8) & M) * k) & !M;
    c + (lo | hi)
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
        if bin.is_empty() {
            return None;
        }
        let mut out = vec![0u8; TILE * TILE * 4];
        self.depth.fill([0.0; 4]);
        self.color.fill([[0; 4]; 4]);
        for &i in bin {
            let t = &tris[i as usize];
            self.triangle(f, t, &flats[t.part as usize], ox as i32, oy as i32);
        }
        self.resolve(&mut out);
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

    fn resolve(&self, out: &mut [u8]) {
        for (s, o) in self.color.iter().zip(out.as_chunks_mut::<4>().0) {
            *o = if s[0] == s[1] && s[1] == s[2] && s[2] == s[3] {
                s[0]
            } else {
                std::array::from_fn(|i| ((s.iter().map(|p| u32::from(p[i])).sum::<u32>() + 2) / 4) as u8)
            };
        }
    }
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
        assert!(on[0].abs_diff(199) <= 1 && on[1].abs_diff(99) <= 1 && on[3] >= 254);
        assert_eq!(over(half, 0), half, "on nothing it stays as it is");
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

    /// The floor is 40 down and the eye 20 above it, at one pixel a millimetre.
    fn picture(b: &Backdrop, quads: Vec<Quad>) -> impl Fn(usize, usize) -> [u8; 4] + use<> {
        let behind = Behind::Pictures { old: b, new: b, fade: 1.0 };
        let scene = Scene { width: b.w, height: b.h, behind, dim: 0.0, horizon: 20.0, eye: 20.0, quads };
        let (mut out, w) = (Vec::new(), b.w);
        Renderer::new(2).compose(&scene, &mut out);
        assert_eq!(out.len(), b.px.len());
        move |x, y| *out[(y * w + x) * 4..].first_chunk().unwrap()
    }

    fn flat(face: &Side, x0: f32, x1: f32) -> Quad<'_> {
        let edge = |x| Edge { x, scale: 1.0 };
        Quad { face, left: edge(x0), right: edge(x1), up: 10.0, down: 20.0, opacity: 1.0, level: 1.0 }
    }

    #[test]
    fn a_face_stands_on_the_floor_between_its_edges() {
        let b = grey(80, 80, 90);
        let red = Side::plain([200, 0, 0]);
        let at = picture(&b, vec![flat(&red, 4.0, 12.0), flat(&red, 76.0, 99.0), flat(&red, -30.0, -2.0)]);
        // From 10 above the eye to the floor, and nothing beside or above it.
        for (x, y) in [(4, 10), (11, 10), (4, 39), (11, 39), (79, 20)] {
            assert_eq!(at(x, y), [200, 0, 0, 255], "{x},{y}");
        }
        for (x, y) in [(3, 20), (12, 20), (4, 9), (75, 20), (0, 20)] {
            assert_eq!(at(x, y), [90, 90, 90, 255], "{x},{y}");
        }
        // Half a pixel is half covered.
        let at = picture(&b, vec![flat(&red, 4.5, 12.0)]);
        assert!(at(4, 20)[0].abs_diff(145) <= 2, "{:?}", at(4, 20));
    }

    #[test]
    fn what_floats_has_its_mirror_image_as_far_below_the_floor() {
        let b = Backdrop { px: [0, 0, 0, 255].repeat(20 * 1080), w: 20, h: 1080 };
        let red = Side::plain([200, 0, 0]);
        // Its bottom is 5 above the floor, which is at 40.
        let at = picture(&b, vec![Quad { down: 15.0, ..flat(&red, 0.0, 20.0) }]);
        let seen: Vec<bool> = [34, 35, 40, 44, 45, 60].map(|y| at(9, y)[0] > 0).into();
        assert_eq!(seen, [true, false, false, false, true, true]);
        assert!(at(9, 45)[0] < 80, "and is dim");
    }

    #[test]
    fn a_face_seen_from_behind_or_out_of_reach_is_left_out() {
        let b = grey(40, 80, 90);
        let red = Side::plain([200, 0, 0]);
        let mad = Quad { up: f32::NAN, ..flat(&red, 4.0, 12.0) };
        let at = picture(&b, vec![flat(&red, 12.0, 4.0), mad, flat(&red, f32::NEG_INFINITY, 9.0), flat(&red, 50.0, 60.0)]);
        assert!((0..40).all(|x| (0..80).all(|y| at(x, y) == [90, 90, 90, 255])));
    }

    #[test]
    fn a_turned_face_is_smaller_at_its_far_edge_and_shows_less_there() {
        let b = grey(100, 80, 0);
        // Left half dark red, right half bright.
        let mut face = Side::plain([0; 3]);
        let px = (0..100 * 30).map(|i| if i % 100 < 50 { 0xff00_0060 } else { 0xff00_00f0 }).collect();
        (face.h, face.levels) = (30, vec![crate::sprite::Level::new(100, px)]);
        let far = Edge { x: 90.0, scale: 0.5 };
        let at = picture(&b, vec![Quad { right: far, ..flat(&face, 10.0, 90.0) }]);
        assert!(at(12, 11)[0] > 0 && at(88, 11)[0] == 0, "the top slopes down to the far edge");
        assert!(at(12, 38)[0] > 0 && at(88, 31)[0] < at(88, 28)[0], "and the bottom up");
        // The middle of the face is past the middle of the picture: the near half is wider.
        assert!(at(55, 20)[0] < 0x70 && at(70, 20)[0] > 0xe0);
    }

    #[test]
    fn the_floor_mirrors_a_case_and_fades_out() {
        let b = Backdrop { px: [0, 0, 0, 255].repeat(20 * 1080), w: 20, h: 1080 };
        // Its lowest part is brighter than the rest.
        let mut face = Side::plain([0; 3]);
        let px = (0..30).map(|y| if y < 20 { 0xff00_0010 } else { 0xff00_00ff }).collect();
        (face.h, face.levels) = (30, vec![crate::sprite::Level::new(1, px)]);
        let at = picture(&b, vec![flat(&face, 0.0, 20.0)]);
        assert_eq!(at(9, 38)[0], 255);
        let shine = |y: usize| at(9, y)[0];
        assert!((50..110).contains(&shine(41)), "{}", shine(41));
        assert!(shine(41) > shine(47) && shine(47) > shine(58), "upside down: the bright part first");
        assert_eq!(shine(40 + MIRROR as usize + 1), 0);
    }

    /// Red, green and blue, from the back to the front, on and beside each other.
    fn three(sides: &[Side; 3]) -> Vec<Quad<'_>> {
        let half = Quad { opacity: 0.5, ..flat(&sides[2], 20.0, 34.5) };
        vec![flat(&sides[0], 2.0, 22.0), flat(&sides[1], 10.3, 30.0), half]
    }

    #[test]
    fn cases_kept_apart_from_what_is_behind_look_the_same() {
        let b = grey(40, 160, 90);
        let sides = [[200, 0, 0], [0, 200, 0], [0, 0, 200]].map(Side::plain);
        let behind = Behind::Pictures { old: &b, new: &b, fade: 1.0 };
        let scene = Scene { width: 40, height: 160, behind, dim: 0.3, horizon: 20.0, eye: 20.0, quads: three(&sides) };
        let r = Renderer::new(2);
        let (mut whole, mut cases, mut both) = (Vec::new(), vec![7; 9], vec![7; 9]);
        r.compose(&scene, &mut whole);
        r.cases(&scene, &mut cases);
        r.compose_with(&scene, &cases, &mut both);
        assert!(whole.iter().zip(&both).all(|(a, b)| a.abs_diff(*b) <= 2));
        assert_eq!(both.len(), 40 * 160 * 4);
        assert!(both.chunks(4).all(|p| p[3] == 255) && cases[..4] == [0; 4]);
    }

    #[test]
    fn only_what_is_quite_hidden_is_left_out() {
        let sides = [[200, 0, 0], [0, 200, 0], [0, 0, 200]].map(Side::plain);
        let b = grey(40, 80, 90);
        let behind = Behind::Pictures { old: &b, new: &b, fade: 1.0 };
        let spans = |quads: Vec<Quad>| {
            let scene = Scene { width: 40, height: 80, behind, dim: 0.0, horizon: 20.0, eye: 20.0, quads };
            placed(&scene).iter().map(|q| (q.first, q.columns.len())).collect::<Vec<_>>()
        };
        // Column 10 is only covered in part, and what is see-through hides nothing.
        assert_eq!(spans(three(&sides)), [(2, 9), (10, 20), (20, 15)]);
        // One that is higher than what stands before it is still seen above it.
        let high = Quad { up: 15.0, ..flat(&sides[0], 2.0, 22.0) };
        assert_eq!(spans(vec![high, flat(&sides[1], 0.0, 30.0)]), [(2, 20), (0, 30)]);
        // All of it is hidden.
        assert_eq!(spans(vec![flat(&sides[0], 12.0, 22.0), flat(&sides[1], 0.0, 30.0)]), [(0, 30)]);
    }

    #[test]
    fn a_rounded_corner_hides_nothing() {
        // See-through at the top of its first two columns.
        let px = (0..10 * 30).map(|i| if i < 60 && i % 10 < 2 { 0 } else { 0xff00_00f0 }).collect();
        let round = Side { h: 30, levels: vec![crate::sprite::Level::new(10, px)] };
        assert_eq!(round.levels[0].solid, 2..10);
        let green = Side::plain([0, 200, 0]);
        let at = picture(&grey(40, 80, 90), vec![flat(&green, 0.0, 30.0), flat(&round, 10.0, 20.0)]);
        assert_eq!((at(10, 12)[1], at(15, 12)[1]), (200, 0));
    }

    #[test]
    fn brightness_and_opacity_are_separate() {
        let b = grey(8, 40, 100);
        let white = Side::plain([255; 3]);
        let one = |level: f32, opacity: f32| picture(&b, vec![Quad { level, opacity, ..flat(&white, 0.0, 8.0) }])(4, 20)[0];
        assert!(one(0.5, 1.0).abs_diff(127) <= 2, "{}", one(0.5, 1.0));
        assert!(one(1.0, 0.5).abs_diff(178) <= 2, "{}", one(1.0, 0.5));
        assert_eq!(one(1.0, 0.0), 100);
    }

    #[test]
    fn two_pictures_fade_and_are_dimmed_together() {
        let (a, b) = (grey(8, 40, 200), grey(8, 40, 100));
        let shot = |fade: f32, dim: f32| {
            let behind = Behind::Pictures { old: &a, new: &b, fade };
            let mut out = Vec::new();
            let scene = Scene { width: 8, height: 40, behind, dim, horizon: 20.0, eye: 20.0, quads: Vec::new() };
            Renderer::new(1).compose(&scene, &mut out);
            assert!(out.chunks(4).all(|p| p[3] == 255 && p[0] == out[0]));
            out[0]
        };
        assert_eq!((shot(1.0, 0.0), shot(0.0, 0.0)), (100, 200));
        assert!(shot(0.5, 0.0).abs_diff(150) <= 1 && shot(1.0, 0.5).abs_diff(50) <= 1);
    }
}
