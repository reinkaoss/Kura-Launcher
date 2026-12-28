//! The faces of a case, each drawn once in 3D, straight on, and kept as a flat picture. A
//! case at any angle is then two or three of them put side by side (see `raster.rs`), which
//! costs no more than copying them. That is what keeps the shelf quick on the console.

use std::f32::consts::FRAC_PI_2;
use std::ops::Range;

use crate::format::CaseSpec;
use crate::math::{V3, Xf, v3};
use crate::mesh::{Mesh, Slab, slab};
use crate::raster::{Camera, Frame, Part, Renderer};
use crate::shade::{Art, Light, Surface};
use crate::texture::encode;

/// The camera, in millimetres from the face: far enough for a calm play of light on it.
const DISTANCE: f32 = 980.0;
/// The light of the room the cases stand in.
const ROOM: V3 = v3(0.05, 0.07, 0.11);
/// The tallest and the widest a case is shown, in millimetres. A higher one, such as that of
/// a DVD, is made smaller as a whole, or it would stand in front of the bar at the top.
const TALLEST: f32 = 176.0;
const WIDEST: f32 = 190.0;
/// A face turned away is only a few pixels wide. Reading it as it is would flicker, so there
/// are copies this many times narrower, as high as the face itself.
const NARROWER: [usize; 2] = [4, 16];

/// Premultiplied RGBA, one `u32` a pixel (red lowest), from the top left.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Level {
    pub w: usize,
    pub px: Vec<u32>,
    /// The columns that nothing behind it can be seen through, but for its rounded ends.
    pub solid: Range<usize>,
}

impl Level {
    pub fn new(w: usize, px: Vec<u32>) -> Level {
        let h = px.len() / w.max(1);
        // The first and the last rows are never quite full.
        let rows = if h > 8 { 2..h - 2 } else { 0..h };
        let full = |x: &usize| rows.clone().all(|y| px[y * w + x] >> 24 == 255);
        let first = (0..w).find(full).unwrap_or(w);
        let solid = first..(first..w).find(|x| !full(x)).unwrap_or(w);
        Level { w, px, solid }
    }
}

/// One side of a case.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Face {
    pub h: usize,
    /// The widest first. Never empty.
    pub levels: Vec<Level>,
}

impl Face {
    /// Premultiplied RGBA, `w` pixels wide.
    pub(crate) fn new(rgba: &[u8], w: usize) -> Face {
        let px: Vec<u32> = rgba.as_chunks::<4>().0.iter().map(|p| u32::from_le_bytes(*p)).collect();
        let mut face = Face { h: px.len() / w.max(1), levels: vec![Level::new(w, px)] };
        for by in NARROWER {
            if w / by >= 2 {
                let narrow = narrower(&face.levels[0], by);
                face.levels.push(narrow);
            }
        }
        face
    }

    /// The same colour all over.
    pub fn plain([r, g, b]: [u8; 3]) -> Face {
        Face { h: 1, levels: vec![Level::new(1, vec![u32::from_le_bytes([r, g, b, 255])])] }
    }

    /// The copy to read when the face is `wide` pixels wide on the screen.
    pub fn level(&self, wide: f32) -> &Level {
        let fits = |l: &&Level| l.w as f32 <= wide.max(1.0) * 2.2;
        self.levels.iter().find(fits).unwrap_or(&self.levels[self.levels.len() - 1])
    }

    pub fn bytes(&self) -> usize {
        self.levels.iter().map(|l| l.px.len() * 4).sum()
    }
}

fn narrower(from: &Level, by: usize) -> Level {
    let w = from.w.div_ceil(by);
    let mut px = Vec::with_capacity(w * from.px.len() / from.w.max(1));
    for row in from.px.chunks_exact(from.w) {
        for part in row.chunks(by) {
            let mut sum = [0u32; 4];
            for p in part {
                for (s, c) in sum.iter_mut().zip(p.to_le_bytes()) {
                    *s += u32::from(c);
                }
            }
            let n = part.len() as u32;
            px.push(u32::from_le_bytes(sum.map(|s| ((s + n / 2) / n) as u8)));
        }
    }
    Level::new(w, px)
}

/// Everything there is to see of one case.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Faces {
    pub front: Face,
    pub spine: Face,
    /// The side it opens at, and the back. Nobody gets to see more of them than their colour.
    pub edge: Face,
    pub back: Face,
}

impl Faces {
    pub fn bytes(&self) -> usize {
        [&self.front, &self.spine, &self.edge, &self.back].map(Face::bytes).iter().sum()
    }
}

pub fn mesh(spec: &CaseSpec) -> Mesh {
    slab(Slab {
        w: spec.w,
        h: spec.h,
        z0: -spec.d / 2.0,
        z1: spec.d / 2.0,
        r_spine: spec.spine_radius,
        r_open: spec.radius,
        bevel: spec.bevel,
    })
}

/// Width, height and depth as it is shown, in millimetres.
pub fn size(spec: &CaseSpec) -> (f32, f32, f32) {
    let k = (TALLEST / spec.h).min(WIDEST / spec.w).min(1.0);
    (spec.w * k, spec.h * k, spec.d * k)
}

/// Draws the faces of `spec` for a case shown at `scale` pixels a millimetre.
pub fn draw(renderer: &Renderer, spec: &CaseSpec, art: &Art, scale: f32) -> Faces {
    let k = size(spec).1 / spec.h;
    let scale = scale.clamp(0.05, 16.0) * k;
    let mesh = mesh(spec);
    let face = |wide: f32, deep: f32, turn: f32| {
        let px = |mm: f32| ((mm * scale).round() as usize).max(1);
        let (w, h) = (px(wide), px(spec.h));
        let frame = Frame {
            width: w,
            height: h,
            // Straight in front of it: a flat face has no perspective then, only its light has.
            camera: Camera {
                eye: v3(0.0, 0.0, DISTANCE + deep / 2.0),
                tilt: 0.0,
                focal: scale * DISTANCE,
                centre: (w as f32 / 2.0, h as f32 / 2.0),
            },
            light: Light::new(ROOM),
            parts: vec![Part {
                mesh: &mesh,
                surface: Surface { spec, art, xf: Xf::rot_y(turn), level: 1.0, glow: 0.0 },
                opacity: 1.0,
            }],
        };
        let mut canvas = Vec::new();
        renderer.render(&frame, &mut canvas);
        Face::new(&canvas, w)
    };
    Faces {
        front: face(spec.w, spec.d, 0.0),
        spine: face(spec.d, spec.w, FRAC_PI_2),
        edge: Face::plain(encode(spec.plastic * 0.45)),
        back: Face::plain(encode(spec.plastic * 0.13)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::item;

    #[test]
    fn a_face_fills_its_picture_to_the_edges() {
        let (spec, art) = item();
        for scale in [1.0, 2.35, 3.58] {
            let f = draw(&Renderer::new(1), &spec, &art, scale);
            for (face, wide) in [(&f.front, spec.w), (&f.spine, spec.d)] {
                let l = &face.levels[0];
                assert!((l.w as f32 - wide * scale).abs() <= 1.0, "{} for {wide}", l.w);
                assert!((face.h as f32 - spec.h * scale).abs() <= 1.0);
                assert_eq!(l.px.len(), l.w * face.h);
                let alpha = |x: usize, y: usize| l.px[y * l.w + x] >> 24;
                // Whole in the middle and at the middle of each side; premultiplied everywhere.
                for (x, y) in [(l.w / 2, face.h / 2), (0, face.h / 2), (l.w - 1, face.h / 2), (l.w / 2, 1)] {
                    assert!(alpha(x, y) > 120, "see-through at {x},{y} of {}x{}", l.w, face.h);
                }
                assert!(l.px.iter().map(|p| p.to_le_bytes()).all(|p| p[..3].iter().all(|c| *c <= p[3])));
            }
        }
    }

    #[test]
    fn the_spine_is_on_the_spine_and_not_mirrored() {
        use crate::texture::{Bitmap, Texture};
        use std::sync::Arc;
        let (spec, mut art) = item();
        // Dark at the left and light at the right.
        let mut print = Bitmap::new(8, 8, [10, 10, 10, 255]);
        for (i, p) in print.px.iter_mut().enumerate() {
            if i % 8 >= 4 {
                *p = [240, 240, 240, 255];
            }
        }
        art.spine = Arc::new(Texture::new(print));
        let f = draw(&Renderer::new(1), &spec, &art, 3.0);
        let l = &f.spine.levels[0];
        let red = |x: usize| l.px[f.spine.h / 2 * l.w + x] & 0xff;
        assert!(red(l.w * 3 / 4) > red(l.w / 4) + 60, "{} {}", red(l.w / 4), red(l.w * 3 / 4));
    }

    #[test]
    fn a_tall_or_a_wide_case_is_made_smaller_as_a_whole() {
        let dvd = CaseSpec { h: 190.0, ..item().0 };
        let (w, h, d) = size(&dvd);
        assert_eq!(h, TALLEST);
        assert!((w / d - dvd.w / dvd.d).abs() < 1e-3 && w < dvd.w);
        assert_eq!(size(&CaseSpec { w: 250.0, ..item().0 }).0, WIDEST);
        assert_eq!(size(&item().0), (135.0, 171.0, 14.0));
    }

    #[test]
    fn a_narrow_copy_is_the_average_and_is_read_when_the_face_is_turned_away() {
        let rgba: Vec<u8> = (0..32 * 2).flat_map(|i| if i % 2 == 0 { [200, 0, 0, 255] } else { [0, 0, 0, 255] }).collect();
        let f = Face::new(&rgba, 32);
        assert_eq!(f.levels.iter().map(|l| l.w).collect::<Vec<_>>(), [32, 8, 2]);
        assert!(f.levels[2].px.iter().all(|p| *p & 0xff == 100 && p >> 24 == 255));
        assert_eq!([40.0, 20.0, 8.0, 1.0, 0.0].map(|w| f.level(w).w), [32, 32, 8, 2, 2]);
        assert_eq!(Face::plain([1, 2, 3]).level(500.0).px, [0xff03_0201]);
    }
}
