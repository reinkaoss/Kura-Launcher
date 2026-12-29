//! The disc of a game: a picture printed on a round piece of plastic. It is flat, so one
//! drawing of it, straight on, does for any angle, as with the faces of a case.

use crate::math::smoothstep;
use crate::print::{crop_to, scaled};
use crate::sprite::Face;
use crate::texture::Bitmap;

/// Millimetres from the middle: the hole, the clear plastic around it, and the metal ring
/// that the print begins after. They are the same on a small disc.
const HOLE: f32 = 7.5;
const CLEAR: f32 = 16.5;
const RING: f32 = 21.0;
/// How far the print stays from the edge.
const RIM: f32 = 1.3;
/// Two beams of light across it, as on anything with fine grooves, and how bright they are.
const BEAM: f32 = 0.9;
const SHINE: f32 = 0.16;

/// Draws one `wide` millimetres across for `scale` pixels a millimetre, with `art` on it.
pub fn draw(art: &Bitmap, wide: f32, scale: f32) -> Face {
    let wide = if wide.is_finite() { wide.clamp(2.0 * RING, 400.0) } else { 2.0 * RING };
    let n = ((wide * scale).round() as usize).clamp(1, 4096);
    let print = scaled(art, crop_to(art, 1.0), n as u32, n as u32);
    let (middle, mm) = (n as f32 / 2.0, wide / n as f32);
    let mut rgba = Vec::with_capacity(n * n * 4);
    for y in 0..n {
        for x in 0..n {
            let (dx, dy) = (x as f32 + 0.5 - middle, y as f32 + 0.5 - middle);
            let r = dx.hypot(dy) * mm;
            // One pixel wide, wherever one part of it meets the next.
            let past = |edge: f32| smoothstep(-0.5, 0.5, (r - edge) / mm);
            let whole = past(HOLE) * (1.0 - past(wide / 2.0 - 0.5 * mm));
            let p = print.px[y * n + x];
            let turn = dy.atan2(dx) - BEAM;
            let shine = (2.0 * turn).cos().max(0.0).powi(5) * SHINE;
            let printed = past(RING) * (1.0 - past(wide / 2.0 - RIM));
            // The metal is bright where the light falls on it; the clear part shows the dark behind.
            let metal = 118.0 + 420.0 * shine + 26.0 * past(wide / 2.0 - RIM);
            let bare = metal + (54.0 + 160.0 * shine - metal) * (1.0 - past(CLEAR));
            for c in &p[..3] {
                let ink = f32::from(*c) + (255.0 - f32::from(*c)) * shine;
                rgba.push(((bare + (ink - bare) * printed) * whole).clamp(0.0, 255.0) as u8);
            }
            rgba.push((255.0 * whole).ceil() as u8);
        }
    }
    Face::new(&rgba, n)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(f: &Face, x: f32, y: f32) -> [u8; 4] {
        let l = &f.levels[0];
        l.px[(y * f.h as f32) as usize * l.w + (x * l.w as f32) as usize].to_le_bytes()
    }

    #[test]
    fn it_is_round_with_a_hole_and_carries_the_picture() {
        let f = draw(&Bitmap::new(16, 9, [200, 30, 30, 255]), 120.0, 3.58);
        assert_eq!((f.h, f.levels[0].w), (430, 430));
        for (x, y) in [(0.02, 0.02), (0.98, 0.98), (0.5, 0.5)] {
            assert_eq!(at(&f, x, y)[3], 0, "nothing at {x}, {y}");
        }
        for (x, y) in [(0.5, 0.08), (0.92, 0.5), (0.25, 0.3)] {
            let [r, g, b, a] = at(&f, x, y);
            assert!(a == 255 && r > 190 && g < 80 && b < 80, "the print at {x}, {y}: {:?}", at(&f, x, y));
        }
        let [r, g, b, a] = at(&f, 0.5 + 19.0 / 120.0, 0.5);
        assert!(a == 255 && r == g && g == b && r > 90, "the ring");
        assert!(f.levels.iter().flat_map(|l| &l.px).map(|p| p.to_le_bytes()).all(|p| p[..3].iter().all(|c| *c <= p[3])));
    }

    #[test]
    fn any_size_can_be_asked_for() {
        for (wide, scale) in [(80.0, 3.58), (0.0, 1.0), (f32::NAN, 1.0), (120.0, 0.0), (1e9, 0.01)] {
            let f = draw(&Bitmap::new(1, 1, [9, 9, 9, 255]), wide, scale);
            assert!(f.h >= 1 && f.levels[0].px.len() == f.h * f.levels[0].w);
        }
    }
}
