//! sRGB textures with a full mip chain, sampled in linear light.

use std::sync::OnceLock;

use crate::math::{V3, v3};

/// More than twice what fills the screen. `src/server/pictures.ts` has the same limit.
pub const MOST_ACROSS: u32 = 4096;

/// Less loose black than this, as a part of what is drawn, is a speck, such as the ™ of a logo.
const SPECK: f32 = 0.015;
/// Into how many squares the longer side of a logo is cut to see what is where.
const SQUARES: usize = 250;
/// The most places that black lettering is looked for in.
const PLACES: usize = 6;

/// Where a logo has black lettering.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Black {
    /// The places with nothing else in them, as `Bitmap::drawn` has them.
    pub places: Vec<[f32; 4]>,
    /// Too much of it is in between the rest of the logo, so there are no places for it.
    pub mixed: bool,
}

/// Straight RGBA8, row major.
#[derive(Clone, Debug, PartialEq)]
pub struct Bitmap {
    pub w: u32,
    pub h: u32,
    pub px: Vec<[u8; 4]>,
}

impl Bitmap {
    pub fn new(w: u32, h: u32, fill: [u8; 4]) -> Bitmap {
        Bitmap {
            w,
            h,
            px: vec![fill; w as usize * h as usize],
        }
    }

    /// Decodes a PNG or JPEG. A small file may unpack to gigabytes, and running out of
    /// memory ends the app, so the size it claims to have is looked at first.
    pub fn decode(bytes: &[u8]) -> Result<Bitmap, String> {
        let mut limits = image::Limits::default();
        limits.max_image_width = Some(MOST_ACROSS);
        limits.max_image_height = Some(MOST_ACROSS);
        limits.max_alloc = Some(128 << 20);
        let mut reader = image::ImageReader::new(std::io::Cursor::new(bytes))
            .with_guessed_format()
            .map_err(|e| e.to_string())?;
        reader.limits(limits);
        let img = reader.decode().map_err(|e| e.to_string())?.into_rgba8();
        let (w, h) = img.dimensions();
        if w == 0 || h == 0 {
            return Err("image is empty".into());
        }
        Ok(Bitmap {
            w,
            h,
            px: img.as_raw().as_chunks::<4>().0.to_vec(),
        })
    }

    #[inline]
    pub fn get(&self, x: u32, y: u32) -> [u8; 4] {
        self.px[y as usize * self.w as usize + x as usize]
    }

    /// The part of it that is not clear, as left, top, width and height in parts of its
    /// size. All of it when nothing is drawn.
    pub fn drawn(&self) -> [f32; 4] {
        let (mut left, mut top, mut right, mut bottom) = (self.w, self.h, 0, 0);
        for (y, row) in (0..).zip(self.px.chunks_exact(self.w as usize)) {
            let Some(first) = row.iter().position(seen) else { continue };
            let last = row.iter().rposition(seen).unwrap_or(first);
            left = left.min(first as u32);
            right = right.max(last as u32 + 1);
            top = top.min(y);
            bottom = y + 1;
        }
        if right <= left {
            return [0.0, 0.0, 1.0, 1.0];
        }
        let (w, h) = (self.w as f32, self.h as f32);
        [left as f32 / w, top as f32 / h, (right - left) as f32 / w, (bottom - top) as f32 / h]
    }

    /// The black lettering in a logo with nothing around it, which is lost on a dark page.
    /// The black outline of coloured letters does not count.
    pub fn black(&self) -> Black {
        let loose = self.loose();
        let drawn = self.px.iter().filter(|p| seen(p)).count();
        let few = |n: usize| n as f32 <= drawn as f32 * SPECK;
        if few(loose.iter().filter(|l| **l).count()) {
            return Black::default();
        }
        // In small squares, so that a large logo takes no longer: how much of it is in each,
        // and whether something else is.
        let (w, h) = (self.w as usize, self.h as usize);
        let side = w.max(h).div_ceil(SQUARES);
        let (across, down) = (w.div_ceil(side), h.div_ceil(side));
        let mut squares = vec![(0, false); across * down];
        for (i, (p, loose)) in self.px.iter().zip(&loose).enumerate() {
            let square = &mut squares[i / w / side * across + i % w / side];
            if *loose {
                square.0 += 1;
            } else {
                square.1 |= seen(p);
            }
        }
        let alone = |[left, top, right, bottom]: [usize; 4]| {
            (top..bottom).all(|y| squares[y * across + left..y * across + right].iter().all(|s| !s.1))
        };
        let mut places: Vec<[usize; 4]> = Vec::new();
        let mut left_out = 0;
        for (i, (count, _)) in squares.iter().enumerate().filter(|(_, s)| s.0 > 0) {
            let (x, y) = (i % across, i / across);
            let with = |p: [usize; 4]| [p[0].min(x), p[1].min(y), p[2].max(x + 1), p[3].max(y + 1)];
            if let Some(place) = places.iter_mut().find(|p| with(**p) == **p || alone(with(**p))) {
                *place = with(*place);
            } else if places.len() < PLACES && alone([x, y, x + 1, y + 1]) {
                places.push([x, y, x + 1, y + 1]);
            } else {
                left_out += count;
            }
        }
        if !few(left_out) {
            return Black { places: Vec::new(), mixed: true };
        }
        let part = |n: usize, of: usize| (n * side).min(of) as f32 / of as f32;
        let places = places.iter().map(|[left, top, right, bottom]| {
            let (x, y) = (part(*left, w), part(*top, h));
            [x, y, part(*right, w) - x, part(*bottom, h) - y]
        });
        Black { places: places.collect(), mixed: false }
    }

    /// Which pixels are black from one clear end to the other, along their row and their column.
    fn loose(&self) -> Vec<bool> {
        let (w, h) = (self.w as usize, self.h as usize);
        let mut loose = vec![false; self.px.len()];
        for (row, out) in self.px.chunks_exact(w).zip(loose.chunks_exact_mut(w)) {
            let mut from = 0;
            for run in row.chunk_by(|a, b| seen(a) == seen(b)) {
                out[from..from + run.len()].fill(seen(&run[0]) && run.iter().all(black));
                from += run.len();
            }
        }
        for x in 0..w {
            let (mut from, mut all) = (0, true);
            for y in 0..=h {
                if y < h && seen(&self.px[y * w + x]) {
                    all &= loose[y * w + x];
                    continue;
                }
                if !all {
                    (from..y).for_each(|y| loose[y * w + x] = false);
                }
                (from, all) = (y + 1, true);
            }
        }
        loose
    }

    /// Average colour (linear light).
    pub fn mean(&self) -> V3 {
        let lut = to_linear();
        let step = (self.px.len() / 4096).max(1);
        let (mut sum, mut n) = (V3::ZERO, 0.0f32);
        for p in self.px.iter().step_by(step) {
            sum = sum
                + v3(
                    lut[p[0] as usize],
                    lut[p[1] as usize],
                    lut[p[2] as usize],
                );
            n += 1.0;
        }
        sum * (1.0 / n.max(1.0))
    }
}

/// Whether a pixel is there to be seen at all.
fn seen(p: &[u8; 4]) -> bool {
    p[3] > 24
}

/// Close to black. The rim of a letter is half clear, and says nothing.
fn black(p: &[u8; 4]) -> bool {
    p[..3].iter().all(|c| *c < 72)
}

pub fn to_linear() -> &'static [f32; 256] {
    static LUT: OnceLock<[f32; 256]> = OnceLock::new();
    LUT.get_or_init(|| {
        std::array::from_fn(|i| {
            let c = i as f32 / 255.0;
            if c <= 0.04045 {
                c / 12.92
            } else {
                ((c + 0.055) / 1.055).powf(2.4)
            }
        })
    })
}

const SRGB_STEPS: usize = 4096;

fn to_srgb_table() -> &'static [u8; SRGB_STEPS + 1] {
    static LUT: OnceLock<[u8; SRGB_STEPS + 1]> = OnceLock::new();
    LUT.get_or_init(|| {
        std::array::from_fn(|i| {
            let c = i as f32 / SRGB_STEPS as f32;
            let s = if c <= 0.003_130_8 {
                c * 12.92
            } else {
                1.055 * c.powf(1.0 / 2.4) - 0.055
            };
            (s * 255.0 + 0.5) as u8
        })
    })
}

/// Linear 0..1 to sRGB bytes.
#[inline]
pub fn encode(c: V3) -> [u8; 3] {
    let t = to_srgb_table();
    let f = |x: f32| t[(x.clamp(0.0, 1.0) * SRGB_STEPS as f32 + 0.5) as usize];
    [f(c.x), f(c.y), f(c.z)]
}

/// `#rrggbb` to linear light; `None` when malformed.
pub fn parse_hex(s: &str) -> Option<V3> {
    let s = s.strip_prefix('#')?;
    if s.len() != 6 || !s.is_ascii() {
        return None;
    }
    let lut = to_linear();
    let ch = |i: usize| {
        u8::from_str_radix(&s[i..i + 2], 16)
            .ok()
            .map(|b| lut[b as usize])
    };
    Some(v3(ch(0)?, ch(2)?, ch(4)?))
}

#[derive(Debug)]
struct Level {
    w: i32,
    h: i32,
    /// Packed bytes; filtering works on two channels per multiply.
    px: Vec<u32>,
}

#[derive(Debug)]
pub struct Texture {
    levels: Vec<Level>,
}

/// `a + (b - a) * t / 256` on all four bytes at once.
#[inline]
fn lerp4(a: u32, b: u32, t: u32) -> u32 {
    const M: u32 = 0x00ff_00ff;
    let s = 256 - t;
    let lo = ((a & M) * s + (b & M) * t) >> 8;
    let hi = ((a >> 8) & M) * s + ((b >> 8) & M) * t;
    (lo & M) | (hi & !M)
}

#[inline]
fn linear(c: u32) -> V3 {
    let lut = to_linear();
    let [r, g, b, _] = c.to_le_bytes();
    v3(lut[r as usize], lut[g as usize], lut[b as usize])
}

impl Texture {
    /// Mip levels are averaged in linear light, so shrinking keeps brightness right.
    pub fn new(base: Bitmap) -> Texture {
        let mut levels = vec![Level {
            w: base.w as i32,
            h: base.h as i32,
            px: base.px.into_iter().map(u32::from_le_bytes).collect(),
        }];
        while levels.last().is_some_and(|l| l.w > 1 || l.h > 1) {
            let src = &levels[levels.len() - 1];
            let (w, h) = ((src.w / 2).max(1), (src.h / 2).max(1));
            let mut px = Vec::with_capacity((w * h) as usize);
            for y in 0..h {
                for x in 0..w {
                    let (x0, y0) = (x * src.w / w, y * src.h / h);
                    let (x1, y1) = ((x0 + 1).min(src.w - 1), (y0 + 1).min(src.h - 1));
                    let at = |x: i32, y: i32| linear(src.px[(y * src.w + x) as usize]);
                    let c = encode((at(x0, y0) + at(x1, y0) + at(x0, y1) + at(x1, y1)) * 0.25);
                    px.push(u32::from_le_bytes([c[0], c[1], c[2], 255]));
                }
            }
            levels.push(Level { w, h, px });
        }
        Texture { levels }
    }

    pub fn size(&self) -> (f32, f32) {
        (self.levels[0].w as f32, self.levels[0].h as f32)
    }

    pub fn bytes(&self) -> usize {
        self.levels.iter().map(|l| l.px.len() * 4).sum()
    }

    /// `ddx`/`ddy` are the texture-space steps (0..1 units) per screen pixel in x and y.
    /// The footprint's long axis is covered by up to four taps, so labels stay
    /// readable on spines seen almost edge-on.
    #[inline]
    pub fn sample(&self, u: f32, v: f32, ddx: (f32, f32), ddy: (f32, f32)) -> V3 {
        let (w, h) = self.size();
        let sq = |d: (f32, f32)| (d.0 * w) * (d.0 * w) + (d.1 * h) * (d.1 * h);
        let (lx, ly) = (sq(ddx), sq(ddy));
        let (long, short, axis) = if lx > ly { (lx, ly, ddx) } else { (ly, lx, ddy) };
        // Under 1.6:1 a single tap is indistinguishable.
        if long <= short.max(1.0) * 2.56 {
            return linear(self.trilinear(u, v, lod(long)));
        }
        let ratio = (long / short.max(1.0)).sqrt();
        let n = if ratio > 3.0 { 4 } else { 2 };
        let taps = n as f32;
        let l = lod(long / (taps * taps));
        let mut sum = V3::ZERO;
        for i in 0..n {
            let t = (i as f32 + 0.5) / taps - 0.5;
            sum = sum + linear(self.trilinear(u + axis.0 * t, v + axis.1 * t, l));
        }
        sum * (1.0 / taps)
    }

    #[inline]
    fn trilinear(&self, u: f32, v: f32, lod: f32) -> u32 {
        // Blend two levels only around the switch-over; elsewhere one is enough.
        let l0 = (lod as usize).min(self.levels.len() - 1);
        let f = (((lod - l0 as f32) - 0.35) * (256.0 / 0.4)) as i32;
        if f <= 0 || l0 + 1 >= self.levels.len() {
            return self.levels[l0].bilinear(u, v);
        }
        let b = self.levels[l0 + 1].bilinear(u, v);
        if f >= 256 {
            return b;
        }
        lerp4(self.levels[l0].bilinear(u, v), b, f as u32)
    }
}

/// Mip level for a squared footprint in texels: half of log2, from the float's bits.
#[inline]
fn lod(sq: f32) -> f32 {
    let x = sq.max(1.0);
    let bits = x.to_bits();
    let e = (bits >> 23) as f32 - 127.0;
    let m = f32::from_bits((bits & 0x007f_ffff) | 0x3f80_0000) - 1.0;
    (e + m * (1.3465 - 0.3465 * m)) * 0.5
}

impl Level {
    #[inline]
    fn bilinear(&self, u: f32, v: f32) -> u32 {
        // 8 fractional bits; `as` saturates, so wild coordinates only clamp.
        let x = ((u * (self.w * 256) as f32) as i32).saturating_sub(128);
        let y = ((v * (self.h * 256) as f32) as i32).saturating_sub(128);
        let (fx, fy) = ((x & 255) as u32, (y & 255) as u32);
        let (xi, yi) = (x >> 8, y >> 8);
        let (xa, xb) = (xi.clamp(0, self.w - 1), (xi + 1).clamp(0, self.w - 1));
        let (ya, yb) = (
            yi.clamp(0, self.h - 1) * self.w,
            (yi + 1).clamp(0, self.h - 1) * self.w,
        );
        let at = |i: i32| self.px[i as usize];
        lerp4(
            lerp4(at(ya + xa), at(ya + xb), fx),
            lerp4(at(yb + xa), at(yb + xb), fx),
            fy,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const NO: (f32, f32) = (0.0, 0.0);

    #[test]
    fn finds_the_drawn_part_of_a_logo() {
        let mut b = Bitmap::new(20, 10, [0, 0, 0, 0]);
        assert_eq!(b.drawn(), [0.0, 0.0, 1.0, 1.0]);
        // Hardly there, so it does not count.
        b.px[0] = [255, 255, 255, 10];
        for (x, y) in [(5, 4), (14, 6)] {
            b.px[y * 20 + x] = [255, 0, 0, 255];
        }
        assert_eq!(b.drawn(), [0.25, 0.4, 0.5, 0.3]);
    }

    #[test]
    fn finds_black_letters_and_leaves_black_outlines_alone() {
        let paint = |boxes: &[(usize, usize, usize, usize, [u8; 4])]| {
            let mut b = Bitmap::new(100, 50, [0, 0, 0, 0]);
            for &(x, y, w, h, c) in boxes {
                (y..y + h).for_each(|y| b.px[y * 100 + x..y * 100 + x + w].fill(c));
            }
            b.black()
        };
        let (dark, red) = ([10, 10, 10, 255], [200, 0, 0, 255]);
        assert_eq!(paint(&[]), Black::default());
        assert_eq!(paint(&[(10, 10, 30, 20, red)]), Black::default());
        // Red with an outline.
        assert_eq!(paint(&[(8, 8, 34, 24, dark), (10, 10, 30, 20, red)]), Black::default());
        // Red, and black letters at its side and under it.
        let letters = [(10, 10, 30, 20, red), (50, 10, 4, 5, dark), (60, 11, 4, 5, dark), (10, 35, 30, 5, dark)];
        let found = paint(&letters);
        assert!(!found.mixed);
        let near = |a: [f32; 4], b: [f32; 4]| a.iter().zip(b).all(|(a, b)| (a - b).abs() < 1e-6);
        assert_eq!(found.places.len(), 2, "{found:?}");
        assert!(near(found.places[0], [0.5, 0.2, 0.14, 0.12]), "{found:?}");
        assert!(near(found.places[1], [0.1, 0.7, 0.3, 0.1]), "{found:?}");
        // A speck, which nobody misses.
        assert_eq!(paint(&[(10, 10, 30, 20, red), (60, 10, 2, 2, dark)]), Black::default());
        // Black along the edge of red, which takes too many places.
        let stairs: Vec<_> = (0..50).flat_map(|i| [(i, i, 2, 1, dark), (i + 3, i, 40, 1, red)]).collect();
        assert_eq!(paint(&stairs), Black { places: vec![], mixed: true });
    }

    #[test]
    fn a_picture_far_larger_than_the_screen_is_refused() {
        let png = |w: u32, h: u32| {
            let mut out = std::io::Cursor::new(Vec::new());
            image::GrayImage::new(w, h).write_to(&mut out, image::ImageFormat::Png).unwrap();
            out.into_inner()
        };
        assert_eq!(Bitmap::decode(&png(4096, 2)).unwrap().w, 4096);
        assert!(Bitmap::decode(&png(4097, 2)).is_err());
        assert!(Bitmap::decode(&png(2, 9000)).is_err());
    }

    #[test]
    fn srgb_round_trips() {
        let lut = to_linear();
        for i in 0..=255u8 {
            let l = lut[i as usize];
            let back = encode(v3(l, l, l))[0];
            assert!(back.abs_diff(i) <= 2, "{i} -> {back}");
        }
    }

    #[test]
    fn samples_texel_centres_exactly() {
        let mut b = Bitmap::new(2, 1, [0, 0, 0, 255]);
        b.px[1] = [255, 255, 255, 255];
        let t = Texture::new(b);
        assert!(t.sample(0.25, 0.5, NO, NO).x < 0.01);
        assert!(t.sample(0.75, 0.5, NO, NO).x > 0.99);
    }

    #[test]
    fn minification_averages_in_linear_light() {
        let mut b = Bitmap::new(64, 64, [0, 0, 0, 255]);
        for (i, p) in b.px.iter_mut().enumerate() {
            if (i % 64 + i / 64) % 2 == 0 {
                *p = [255, 255, 255, 255];
            }
        }
        let c = Texture::new(b).sample(0.5, 0.5, (1.0, 0.0), (0.0, 1.0));
        assert!((c.x - 0.5).abs() < 0.03, "{}", c.x);
    }

    #[test]
    fn odd_sizes_and_edges_do_not_panic() {
        let t = Texture::new(Bitmap::new(7, 3, [9, 9, 9, 255]));
        for (u, v) in [(-1.0, 2.0), (0.0, 0.0), (1.0, 1.0), (5.0, -5.0)] {
            t.sample(u, v, (3.0, 0.1), (0.1, 9.0));
        }
    }

    #[test]
    fn hex_colours() {
        assert_eq!(parse_hex("#ffffff"), Some(v3(1.0, 1.0, 1.0)));
        assert_eq!(parse_hex("ffffff"), None);
        assert_eq!(parse_hex("#ff"), None);
        assert_eq!(parse_hex("#gggggg"), None);
    }

    #[test]
    fn bad_image_data_is_an_error() {
        assert!(Bitmap::decode(b"not an image").is_err());
    }
}
