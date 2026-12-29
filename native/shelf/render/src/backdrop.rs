//! What fills the screen behind the cases: the game's own picture, its cover far
//! out of focus, or a dark gradient in the game's colour. Painted once per game,
//! at the size of the screen.

use crate::math::{V3, mix, smoothstep};
use crate::print::{crop_to, luma, scaled};
use crate::texture::{Bitmap, encode, to_linear};

/// Opaque RGBA, row major.
#[derive(Clone, Debug, PartialEq)]
pub struct Backdrop {
    pub w: usize,
    pub h: usize,
    pub px: Vec<u8>,
}

/// Where the page has its text and its cases, which a picture makes room for.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum Text {
    /// All of it below the cases, across the screen.
    #[default]
    Below,
    /// At the right of a case that stands at the left, with a row of covers below both.
    Beside,
}

/// How much a picture shows where no text stands; the rest is the dark gradient.
const PICTURE: f32 = 0.92;
/// How much of that is left at the bottom of the screen, under the cases.
const FLOOR: f32 = 0.24;
/// With the text beside the case: what is left at the left edge, and under the row of covers.
const LEFT: f32 = 0.10;
const ROW: f32 = 0.12;
/// The same for the rest of the screen: only near white is held back, so that a
/// white picture does not look like a lamp between the dark places for text.
const GLARE: f32 = 0.7;
/// The grid a cover is shrunk to before it fills the screen out of focus.
const TINY: (usize, usize) = (32, 18);
/// What is left behind text of a picture with the game's logo in it, and of the light it may
/// have there: the same name twice is hard to read, even where each is bright enough.
const TITLED: f32 = 0.5;
/// Colours turn grey where the blur mixes them; this brings them back.
const RICHER: f32 = 1.4;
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
        gradient(w, h, TOP)
    }

    /// Wide key art, cropped to fill the screen. `titled`: the game's logo is part of it.
    /// It is darker then where the page has text of its own.
    pub fn picture(w: usize, h: usize, art: &Bitmap, titled: bool, text: Text) -> Backdrop {
        let ratio = w as f32 / h.max(1) as f32;
        let fitted = scaled(art, crop_to(art, ratio), w as u32, h as u32);
        shaded(w, h, text, &fitted, if titled { TITLED } else { 1.0 }, |y, row| {
            for (c, p) in row.iter_mut().zip(&fitted.px[y * w..]) {
                *c = [f32::from(p[0]), f32::from(p[1]), f32::from(p[2])];
            }
        })
    }

    /// For a game with a cover but no wide picture: the cover fills the screen, so
    /// far out of focus that only its colours are left.
    pub fn blurred(w: usize, h: usize, cover: &Bitmap, text: Text) -> Backdrop {
        let ratio = w as f32 / h.max(1) as f32;
        let whole = crop_to(cover, ratio);
        let tiny = scaled(cover, whole, TINY.0 as u32, TINY.1 as u32);
        let mut soft = Soft::of(&tiny, TINY, RICHER, w, h);
        shaded(w, h, text, &tiny, 1.0, |y, row| {
            soft.row(y);
            for (x, o) in row.iter_mut().enumerate() {
                *o = soft.at(x);
            }
        })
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
        gradient(w, h, top)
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

impl Text {
    fn zones(self) -> &'static [Zone; TEXTS] {
        match self {
            Text::Below => &BELOW,
            Text::Beside => &BESIDE,
        }
    }

    /// How much of a picture there is at one place, both from 0 to 1.
    fn shows(self, x: f32, y: f32) -> f32 {
        PICTURE
            * match self {
                Text::Below => mix(1.0, FLOOR, smoothstep(0.36, 1.0, y)),
                Text::Beside => {
                    mix(LEFT, 1.0, smoothstep(0.02, 0.42, x)) * mix(1.0, ROW, smoothstep(0.60, 0.88, y))
                }
            }
    }
}

/// A picture far out of focus, handed out a row at a time.
struct Soft {
    px: Vec<[f32; 3]>,
    wide: usize,
    down: Vec<([usize; 4], [f32; 4])>,
    across: Vec<([usize; 4], [f32; 4])>,
    mixed: Vec<[f32; 3]>,
}

impl Soft {
    /// `grid`: what `art` is shrunk to first; the smaller, the softer.
    fn of(art: &Bitmap, grid: (usize, usize), richer: f32, w: usize, h: usize) -> Soft {
        let (tw, th) = grid;
        let all = (0.0, 0.0, art.w as f32, art.h as f32);
        let mut px: Vec<[f32; 3]> = scaled(art, all, tw as u32, th as u32)
            .px
            .iter()
            .map(|p| {
                let c = [f32::from(p[0]), f32::from(p[1]), f32::from(p[2])];
                let grey = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
                c.map(|v| (grey + (v - grey) * richer).clamp(0.0, 255.0))
            })
            .collect();
        for _ in 0..2 {
            px = softer(&px, 1, tw);
            px = softer(&px, tw, tw * th);
        }
        Soft { px, wide: tw, down: taps(h, th), across: taps(w, tw), mixed: vec![[0.0; 3]; tw] }
    }

    /// Down first, once a row; then `at` goes across.
    fn row(&mut self, y: usize) {
        let (rows, k) = &self.down[y];
        for (x, m) in self.mixed.iter_mut().enumerate() {
            let p = rows.map(|r| self.px[r * self.wide + x]);
            *m = std::array::from_fn(|c| (0..4).map(|i| p[i][c] * k[i]).sum());
        }
    }

    fn at(&self, x: usize) -> [f32; 3] {
        let (at, k) = &self.across[x];
        let p = at.map(|x| self.mixed[x]);
        std::array::from_fn(|c| p[0][c] * k[0] + p[1][c] * k[1] + p[2][c] * k[2] + p[3][c] * k[3])
    }
}

/// Where text stands, as fractions of the screen: all of it lies between the two
/// middle numbers, and the dimming fades out towards the outer ones.
struct Zone {
    x: [f32; 4],
    y: [f32; 4],
    /// No pixel behind text comes near this luminance: white on 0.17 has a WCAG
    /// contrast of 4.7, and 4.5 is the least for body text. Three in four pixels are
    /// dimmed to it as a whole, so that only the highlights are left to press down and
    /// the picture keeps its depth.
    limit: f32,
    /// The most it is dimmed as a whole.
    dimmest: f32,
}

const EDGE: f32 = 9.0;
const TEXTS: usize = 2;
/// The bar at the top.
const BAR: Zone = Zone { x: [-EDGE, 0.0, 1.0, EDGE], y: [-EDGE, 0.0, 0.095, 0.22], limit: 0.17, dimmest: 0.45 };
const BELOW: [Zone; TEXTS] = [
    BAR,
    // The game's title, its figures and the buttons, below the cases. They are small, and
    // there may be a logo in the picture too.
    Zone { x: [-EDGE, 0.0, 1.0, EDGE], y: [0.53, 0.715, 1.0, EDGE], limit: 0.09, dimmest: 0.32 },
];
const BESIDE: [Zone; TEXTS] = [
    Zone { y: [-EDGE, 0.0, 0.095, 0.34], limit: 0.13, dimmest: 0.36, ..BAR },
    // The same at the right of the case. From top to bottom, and clear at the right: a patch
    // behind the text alone would be seen as one on a bright picture.
    Zone { x: [-EDGE, 0.0, 0.74, 1.02], y: [-EDGE, 0.0, 1.0, EDGE], limit: 0.13, dimmest: 0.36 },
];

/// 1 between the middle numbers, 0 past the outer ones.
fn within([a, b, c, d]: [f32; 4], v: f32) -> f32 {
    smoothstep(a, b, v) * (1.0 - smoothstep(c, d, v))
}

impl Zone {
    /// How far to dim this part of `art` as a whole; 1 when it is dark already.
    fn level(&self, art: &Bitmap) -> f32 {
        let lut = to_linear();
        let span = |[_, a, b, _]: [f32; 4], n: u32| {
            let at = |v: f32| (v * n as f32) as u32;
            (at(a)..at(b).max(at(a) + 1).min(n)).step_by((n as usize / 160).max(1))
        };
        let mut lights = Vec::new();
        for y in span(self.y, art.h) {
            for x in span(self.x, art.w) {
                let p = art.get(x, y);
                lights.push(luma(V3 {
                    x: lut[p[0] as usize],
                    y: lut[p[1] as usize],
                    z: lut[p[2] as usize],
                }));
            }
        }
        if lights.is_empty() {
            return 1.0;
        }
        let bright = lights.len() * 3 / 4;
        let bright = *lights.select_nth_unstable_by(bright, f32::total_cmp).1;
        // Luminance goes at least with the square of an sRGB value.
        (self.limit / bright.max(1e-4)).sqrt().clamp(self.dimmest, 1.0)
    }
}

/// The gradient on its own.
fn gradient(w: usize, h: usize, top: [f32; 3]) -> Backdrop {
    let mut px = Vec::with_capacity(w * h * 4);
    for y in 0..h {
        let base = ground(top, y as f32 / h.max(2) as f32);
        for x in 0..w {
            let d = DITHER[y & 3][x & 3];
            px.extend(base.map(|v| (v + d) as u8));
            px.push(255);
        }
    }
    Backdrop { w, h, px }
}

fn ground(top: [f32; 3], t: f32) -> [f32; 3] {
    std::array::from_fn(|i| mix(top[i], BOTTOM[i], t))
}

/// A picture with the shading that text and cases need. `row` hands over one row
/// of it, sRGB 0..255; `art` is all of it, for how far each zone is dimmed as a whole.
/// `left`: how much of that is left behind what is said about the game.
fn shaded(
    w: usize,
    h: usize,
    text: Text,
    art: &Bitmap,
    left: f32,
    mut row: impl FnMut(usize, &mut [[f32; 3]]),
) -> Backdrop {
    let lut = to_linear();
    let zones = text.zones();
    // The bar at the top is the first of them. Beside a case the other one goes on behind it,
    // and a line would show below the bar if that were any lighter.
    let left: [f32; TEXTS] = [if text == Text::Beside { left } else { 1.0 }, left];
    let mut levels: [f32; TEXTS] = std::array::from_fn(|i| zones[i].level(art) * left[i]);
    if text == Text::Beside {
        levels = [levels[0].min(levels[1]); TEXTS];
    }
    let mut px = vec![255; w * h * 4];
    let mut line = vec![[0.0; 3]; w];
    let across: Vec<[f32; TEXTS]> = (0..w)
        .map(|x| std::array::from_fn(|i| within(zones[i].x, (x as f32 + 0.5) / w as f32)))
        .collect();
    for (y, out) in px.chunks_exact_mut(w.max(1) * 4).enumerate() {
        row(y, &mut line);
        let t = (y as f32 + 0.5) / h as f32;
        let down: [f32; TEXTS] = std::array::from_fn(|i| within(zones[i].y, t));
        let base = ground(TOP, t);
        let places = line.iter().zip(&across).zip(out.as_chunks_mut::<4>().0);
        for (x, ((c, a), o)) in places.enumerate() {
            let show = text.shows((x as f32 + 0.5) / w as f32, t);
            // How much text there is, and how dark it wants the picture. Zones that
            // meet share their dimming instead of adding it up.
            let (mut free, mut sum, mut dim, mut limit) = (1.0, 1e-6, 0.0, 0.0);
            for i in 0..TEXTS {
                let m = a[i] * down[i];
                free *= 1.0 - m;
                sum += m;
                dim += m * (1.0 - levels[i]);
                limit += m / (zones[i].limit * left[i]);
            }
            let text = 1.0 - free;
            let k = show * (1.0 - text * dim / sum);
            let light = |i: usize| lut[(c[i] * k) as usize & 255];
            let luma = 0.2126 * light(0) + 0.7152 * light(1) + 0.0722 * light(2);
            // Leaves dark pixels alone and never lets a bright one reach the limit.
            let over = luma * mix(1.0 / GLARE, limit / sum, text);
            let k = k / (1.0 + over * over).sqrt().sqrt();
            let d = DITHER[y & 3][x & 3];
            for i in 0..3 {
                o[i] = (c[i] * k + base[i] * (1.0 - show) + d) as u8;
            }
        }
    }
    Backdrop { w, h, px }
}

/// Every point mixed with its two neighbours `step` away in the same run of `run`
/// points: 1 and the width along the rows, the width and everything down the columns.
fn softer(px: &[[f32; 3]], step: usize, run: usize) -> Vec<[f32; 3]> {
    (0..px.len())
        .map(|i| {
            let at = i % run;
            let a = if at >= step { px[i - step] } else { px[i] };
            let b = if at + step < run { px[i + step] } else { px[i] };
            std::array::from_fn(|c| (a[c] + 2.0 * px[i][c] + b[c]) * 0.25)
        })
        .collect()
}

/// The four weights of a cubic B-spline `t` past the second point: smoother than
/// a bilinear blend, which shows its grid as diamonds.
fn spline(t: f32) -> [f32; 4] {
    let (s, t2) = (1.0 - t, t * t);
    let a = s * s * s / 6.0;
    let d = t2 * t / 6.0;
    let b = (3.0 * t2 * t - 6.0 * t2 + 4.0) / 6.0;
    [a, b, 1.0 - a - b - d, d]
}

/// For each of `n` places, the four of `of` points it is made from.
fn taps(n: usize, of: usize) -> Vec<([usize; 4], [f32; 4])> {
    (0..n)
        .map(|i| {
            let p = (i as f32 + 0.5) / n as f32 * of as f32 - 0.5;
            let first = p.floor();
            let at = |k: i32| (first as i32 + k).clamp(0, of as i32 - 1) as usize;
            ([at(-1), at(0), at(1), at(2)], spline(p - first))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::math::v3;

    const SCREEN: (usize, usize) = (480, 270);

    /// Relative luminance as WCAG counts it, at a place on a screen of 1920 x 1080.
    fn light(b: &Backdrop, x: usize, y: usize) -> f32 {
        let i = (y / 4 * b.w + x / 4) * 4;
        let lut = to_linear();
        luma(v3(lut[b.px[i] as usize], lut[b.px[i + 1] as usize], lut[b.px[i + 2] as usize]))
    }

    fn each_kind(art: &Bitmap, text: Text) -> [Backdrop; 3] {
        let (w, h) = SCREEN;
        let picture = |titled| Backdrop::picture(w, h, art, titled, text);
        [picture(false), picture(true), Backdrop::blurred(w, h, art, text)]
    }

    #[test]
    fn a_logo_in_the_picture_is_darker_behind_the_text_only_and_never_blurred() {
        // Bars as wide as the strokes of a large logo.
        let mut art = Bitmap::new(480, 270, [30, 40, 90, 255]);
        for (i, p) in art.px.iter_mut().enumerate() {
            if i % 480 % 24 < 10 {
                *p = [150, 140, 60, 255];
            }
        }
        let behind = [(Text::Below, [(40, 220), (175, 230), (330, 265)]), (Text::Beside, [(210, 100), (270, 140), (300, 170)])];
        for (text, places) in behind {
            // Beside the case all of it is dimmed, but for what is at the very right.
            let beyond: &[(usize, usize)] = match text {
                Text::Below => &[(40, 70), (330, 10), (200, 20)],
                Text::Beside => &[],
            };
            let [plain, titled] = [false, true].map(|t| Backdrop::picture(SCREEN.0, SCREEN.1, &art, t, text));
            let row = |b: &Backdrop, (x, y): (usize, usize)| -> Vec<i32> {
                (x..x + 72).map(|x| i32::from(b.px[(y * b.w + x) * 4])).collect()
            };
            // The largest step from one point to the next, against the whole range.
            let sharp = |r: &[i32]| {
                let step = r.windows(2).map(|p| (p[0] - p[1]).abs()).max().unwrap();
                (step, r.iter().max().unwrap() - r.iter().min().unwrap())
            };
            for at in places {
                let ((_, a), (step, b)) = (sharp(&row(&plain, at)), sharp(&row(&titled, at)));
                assert!(b * 10 < a * 8, "{text:?} at {at:?}: {b} of {a}");
                assert!(step * 10 >= b * 8, "{text:?} at {at:?}: a step of {step} in {b}");
            }
            for &at in beyond {
                assert_eq!(row(&plain, at), row(&titled, at), "{text:?} at {at:?}");
            }
        }
    }

    #[test]
    fn white_text_is_readable_on_any_picture() {
        let flat = |v: u8| Bitmap::new(64, 36, [v, v, v, 255]);
        // The worst for measuring: dark but for one bright quarter, and fine stripes.
        let mut corner = flat(0);
        let mut stripes = flat(0);
        for i in 0..64 * 36 {
            if i % 64 > 48 && i / 64 < 9 {
                corner.px[i] = [255; 4];
            }
            if i % 7 == 0 {
                stripes.px[i] = [255, 255, 0, 255];
            }
        }
        let mut all = Vec::new();
        for text in [Text::Below, Text::Beside] {
            for plain in [
                Backdrop::plain(SCREEN.0, SCREEN.1),
                Backdrop::tinted(SCREEN.0, SCREEN.1, v3(1.0, 1.0, 1.0)),
                Backdrop::tinted(SCREEN.0, SCREEN.1, v3(0.0, 0.0, 0.0)),
            ] {
                all.push((text, plain));
            }
            for art in [flat(255), flat(128), flat(0), corner.clone(), stripes.clone()] {
                all.extend(each_kind(&art, text).map(|b| (text, b)));
            }
        }
        for (n, (text, b)) in all.iter().enumerate() {
            assert_eq!(b.px.len(), SCREEN.0 * SCREEN.1 * 4);
            assert!(b.px.chunks(4).all(|p| p[3] == 255));
            for y in (0..1080).step_by(4) {
                for x in (0..1920).step_by(4) {
                    let bar = y < 100;
                    // What is said about the game, and how well it has to be read.
                    let game = match text {
                        Text::Below => (y > 780).then_some(6.0),
                        Text::Beside => ((770..1470).contains(&x) && (260..716).contains(&y)).then_some(5.0),
                    };
                    if let Some(least) = game.or(bar.then_some(4.5)) {
                        let contrast = 1.05 / (light(b, x, y) + 0.05);
                        assert!(contrast >= least, "backdrop {n} at {x},{y}: {contrast}");
                    }
                }
            }
        }
    }

    #[test]
    fn a_picture_is_bright_where_no_text_stands() {
        for v in [90, 128, 160] {
            for b in each_kind(&Bitmap::new(64, 36, [v, v, v, 255]), Text::Below) {
                // Upper left, above the cases.
                let shown = f32::from(b.px[(65 * b.w + 60) * 4]);
                assert!(shown >= f32::from(v) * 0.85, "{shown} of {v}");
            }
        }
        // The cases stand on something darker.
        let b = Backdrop::picture(SCREEN.0, SCREEN.1, &Bitmap::new(64, 36, [128, 128, 128, 255]), false, Text::Below);
        assert!(light(&b, 300, 1060) < light(&b, 300, 260) * 0.2);
    }

    #[test]
    fn beside_a_case_the_picture_is_dark_at_the_left_and_at_the_bottom_only() {
        for (kind, b) in each_kind(&Bitmap::new(64, 36, [90, 90, 90, 255]), Text::Beside).iter().enumerate() {
            let shown = |x: usize, y: usize| f32::from(b.px[(y / 4 * b.w + x / 4) * 4]) / 90.0;
            assert!(shown(60, 470) < 0.30, "behind the case: {}", shown(60, 470));
            assert!(shown(900, 1000) < 0.30, "behind the row of covers: {}", shown(900, 1000));
            for (x, y) in [(1880, 300), (1880, 560)] {
                assert!(shown(x, y) > 0.75, "at {x},{y}: {}", shown(x, y));
            }
            // Behind the text, only the one with a logo in it is.
            let text = shown(1300, 560);
            assert!(if kind == 1 { (0.35..0.55).contains(&text) } else { text > 0.75 }, "{kind}: {text}");
        }
    }

    #[test]
    fn a_dark_picture_is_not_dimmed_for_text() {
        let b = Backdrop::picture(SCREEN.0, SCREEN.1, &Bitmap::new(64, 36, [60, 60, 60, 255]), false, Text::Below);
        assert!(b.px[(40 * b.w + 400) * 4] >= 54);
    }

    #[test]
    fn no_edge_shows_where_the_dimming_begins() {
        let white = Bitmap::new(64, 36, [255, 255, 255, 255]);
        for b in [Text::Below, Text::Beside].into_iter().flat_map(|text| each_kind(&white, text)) {
            let at = |x: usize, y: usize| i32::from(b.px[(y * b.w + x) * 4]);
            for y in 1..b.h {
                for x in 1..b.w {
                    let step = (at(x, y) - at(x - 1, y)).abs().max((at(x, y) - at(x, y - 1)).abs());
                    assert!(step <= 7, "a step of {step} at {x},{y}");
                }
            }
        }
    }

    #[test]
    fn a_cover_out_of_focus_has_no_detail_left() {
        // A checkerboard in the finest grid that survives the shrinking.
        let mut art = Bitmap::new(320, 180, [20, 20, 20, 255]);
        for (i, p) in art.px.iter_mut().enumerate() {
            if (i % 320 / 10 + i / 320 / 10) % 2 == 0 {
                *p = [120, 120, 120, 255];
            }
        }
        let b = Backdrop::blurred(SCREEN.0, SCREEN.1, &art, Text::Below);
        let row: Vec<u8> = (30..90).map(|x| b.px[(65 * b.w + x) * 4]).collect();
        let (lo, hi) = (row.iter().min().unwrap(), row.iter().max().unwrap());
        assert!(hi - lo < 14, "{lo} to {hi}");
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
