//! What fills the screen behind the cases: the game's own picture over a dark
//! gradient, or the gradient in the game's colour. Painted once per game, at
//! the size of the screen.

use crate::math::{V3, mix, smoothstep};
use crate::print::{crop_to, scaled};
use crate::texture::{Bitmap, encode};

/// Opaque RGBA, row major.
#[derive(Clone, Debug, PartialEq)]
pub struct Backdrop {
    pub w: usize,
    pub h: usize,
    pub px: Vec<u8>,
}

/// The most a picture shows over the gradient.
const PICTURE: f32 = 0.46;
/// How much of a game's colour goes into the top of the gradient.
const TINT: f32 = 0.17;
/// The gradient of ProsperoKit's own pages, sRGB.
const TOP: [f32; 3] = [16.0, 24.0, 38.0];
const BOTTOM: [f32; 3] = [5.0, 7.0, 12.0];

/// Ordered dither, so dark gradients do not show steps on a television.
const DITHER: [[f32; 4]; 4] = {
    const fn t(n: u8) -> f32 {
        (n as f32 + 0.5) / 16.0
    }
    [
        [t(0), t(8), t(2), t(10)],
        [t(12), t(4), t(14), t(6)],
        [t(3), t(11), t(1), t(9)],
        [t(15), t(7), t(13), t(5)],
    ]
};

impl Backdrop {
    /// Before anything is known about a game.
    pub fn plain(w: usize, h: usize) -> Backdrop {
        paint(w, h, None, TOP)
    }

    /// Wide key art, cropped to fill the screen.
    pub fn picture(w: usize, h: usize, art: &Bitmap) -> Backdrop {
        let ratio = w as f32 / h.max(1) as f32;
        let fitted = scaled(art, crop_to(art, ratio), w as u32, h as u32);
        paint(w, h, Some(&fitted), TOP)
    }

    /// For a game without a wide picture: the gradient, leaning towards `colour`
    /// (linear light, any brightness).
    pub fn tinted(w: usize, h: usize, colour: V3) -> Backdrop {
        let peak = colour.x.max(colour.y).max(colour.z);
        if peak <= 1e-4 {
            return Backdrop::plain(w, h);
        }
        let c = encode(colour * (1.0 / peak));
        let top = std::array::from_fn(|i| TOP[i] * (1.0 - TINT) + f32::from(c[i]) * TINT);
        paint(w, h, None, top)
    }

    /// Part of the way from one picture to the next.
    pub fn between(a: &Backdrop, b: &Backdrop, t: f32) -> Backdrop {
        let k = (t.clamp(0.0, 1.0) * 256.0) as u32;
        let px = a
            .px
            .iter()
            .zip(&b.px)
            .map(|(a, b)| ((u32::from(*a) * (256 - k) + u32::from(*b) * k) >> 8) as u8)
            .collect();
        Backdrop { w: a.w, h: a.h, px }
    }
}

/// How much of the picture shows at a place on the screen (0..1 each way): most
/// on the left above the cases, less behind the game's name and buttons at the
/// upper right (the app keeps them right of 0.6 and above 0.5), the tabs and
/// the cases.
fn shown(x: f32, y: f32) -> f32 {
    let bar = mix(0.62, 1.0, smoothstep(0.06, 0.17, y));
    let row = mix(1.0, 0.55, smoothstep(0.40, 0.95, y));
    let beside = mix(1.0, 0.60, smoothstep(0.46, 0.60, x));
    let text = mix(beside, 1.0, smoothstep(0.50, 0.64, y));
    PICTURE * bar * row * text
}

fn paint(w: usize, h: usize, art: Option<&Bitmap>, top: [f32; 3]) -> Backdrop {
    let mut px = Vec::with_capacity(w * h * 4);
    let across: Vec<f32> = (0..w).map(|x| x as f32 / w.max(2) as f32).collect();
    for y in 0..h {
        let t = y as f32 / h.max(2) as f32;
        let base: [f32; 3] = std::array::from_fn(|i| top[i] + (BOTTOM[i] - top[i]) * t);
        for x in 0..w {
            let d = DITHER[y & 3][x & 3];
            match art {
                Some(a) => {
                    let (c, k) = (a.get(x as u32, y as u32), shown(across[x], t));
                    for i in 0..3 {
                        px.push((f32::from(c[i]) * k + base[i] * (1.0 - k) + d) as u8);
                    }
                }
                None => px.extend(base.map(|v| (v + d) as u8)),
            }
            px.push(255);
        }
    }
    Backdrop { w, h, px }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::math::v3;

    #[test]
    fn every_backdrop_is_opaque_and_dark_enough_for_white_text() {
        let art = Bitmap::new(40, 30, [255, 255, 255, 255]);
        for b in [
            Backdrop::plain(64, 36),
            Backdrop::picture(64, 36, &art),
            Backdrop::tinted(64, 36, v3(1.0, 1.0, 1.0)),
            Backdrop::tinted(64, 36, v3(0.0, 0.0, 0.0)),
        ] {
            assert_eq!(b.px.len(), 64 * 36 * 4);
            for (i, p) in b.px.chunks(4).enumerate() {
                let (x, y) = (i % 64, i / 64);
                // Contrast with white as WCAG counts it: body text where the game's
                // name and the tabs are, large text everywhere else.
                let light = |c: u8| (f32::from(c) / 255.0).powf(2.2);
                let luma = 0.2126 * light(p[0]) + 0.7152 * light(p[1]) + 0.0722 * light(p[2]);
                let least = if (x >= 39 && y < 18) || y < 4 { 4.5 } else { 3.0 };
                assert!(p[3] == 255 && 1.05 / (luma + 0.05) >= least, "{x},{y}: {p:?}");
            }
        }
    }

    #[test]
    fn a_tint_keeps_the_hue_of_the_game() {
        let b = Backdrop::tinted(8, 8, v3(0.4, 0.0, 0.0));
        assert!(b.px[0] > b.px[1] + 20 && b.px[0] > b.px[2]);
        // The bottom is the same for every game: the hints stand there.
        let last = &b.px[b.px.len() - 4..];
        assert!(last[0] < 12 && last[1] < 14);
    }

    #[test]
    fn halfway_is_the_average() {
        let of = |v: u8| Backdrop { w: 1, h: 1, px: vec![v, v, v, 255] };
        assert_eq!(Backdrop::between(&of(0), &of(200), 0.5).px[0], 100);
        assert_eq!(Backdrop::between(&of(7), &of(200), 0.0), of(7));
    }
}
