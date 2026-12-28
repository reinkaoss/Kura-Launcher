//! What moves behind the cases: slow ribbons of light over a glow, in the colours of the game
//! in focus, and a little dust. Worked out at half the size of the screen, row by row, so that
//! the threads which put a picture together need nothing from each other.

use std::f32::consts::TAU;

use crate::math::{V3, clamp01, mix, smoothstep, v3};
use crate::texture::encode;

/// How long one game's colours take to turn into the next one's, about: 1/e of the way.
const TINT_RATE: f32 = 5.0;
/// Ribbons in each of the two sheets, and between how many columns a ribbon is a straight line.
/// Seconds after which the light begins again.
const AGAIN: f32 = 4000.0;
const RIBBONS: usize = 7;
const STRIDE: usize = 8;
/// How far the light of a ribbon reaches below it, in pixels of a screen 1080 high.
const TRAIL: f32 = 96.0;
/// Steps in a pixel, for ribbons that move by less than one.
const FINE: f32 = 8.0;
const SPECKS: usize = 84;
/// The colour with no light on it, at the top and at the bottom, sRGB.
const TOP: [f32; 3] = [9.0, 10.0, 13.0];
const BOTTOM: [f32; 3] = [4.0, 4.0, 6.0];

/// Ordered dither, 0..255: a dark glow shows steps on a television without it.
const DITHER: [[u16; 4]; 4] = [[8, 136, 40, 168], [200, 72, 232, 104], [56, 184, 24, 152], [248, 120, 216, 88]];

/// One sheet of ribbons: where it lies and how it swings, as parts of the screen.
struct Sheet {
    /// Which of the two colours it has.
    colour: usize,
    middle: f32,
    slope: f32,
    /// Height, waves across the screen, speed and start of the two swings.
    swings: [[f32; 4]; 2],
    /// How far the ribbons are apart at most, and the same three for how that changes.
    spread: f32,
    twist: [f32; 3],
    /// Where across the screen it is brightest, and how far that reaches.
    bright: (f32, f32),
    light: f32,
}

const SHEETS: [Sheet; 2] = [
    // From low at the left, where the ribbons meet, up to the right, where they part.
    Sheet {
        colour: 0,
        middle: 0.40,
        slope: -0.44,
        swings: [[0.050, 0.55, 0.021, 0.4], [0.018, 1.30, 0.043, 2.1]],
        spread: 0.300,
        twist: [0.24, 0.012, 0.0],
        bright: (0.20, 0.70),
        light: 0.50,
    },
    // And the other way round, flatter and in the second colour.
    Sheet {
        colour: 1,
        middle: 0.50,
        slope: 0.20,
        swings: [[0.045, 0.60, 0.018, 3.3], [0.016, 1.50, 0.037, 5.0]],
        spread: 0.260,
        twist: [-0.27, 0.010, 1.9],
        bright: (0.86, 0.60),
        light: 0.42,
    },
];

/// A ribbon as it lies now: for each column its height and how bright it is.
struct Ribbon {
    colour: usize,
    line: Vec<(f32, f32)>,
}

/// A bit of dust, somewhere on the screen.
struct Speck {
    x: f32,
    y: f32,
    r: f32,
    light: f32,
}

pub struct Waves {
    pub w: usize,
    pub h: usize,
    /// Seconds since it began to flow.
    time: f32,
    /// Now, and what they are turning into: sRGB, 0..1.
    colours: [V3; 2],
    want: [V3; 2],
    ribbons: Vec<Ribbon>,
    specks: Vec<Speck>,
    /// How bright a ribbon is so far above or below it, in steps of `FINE`.
    profile: Vec<f32>,
    /// Pixels above a ribbon where the profile begins.
    above: f32,
    /// The glow: how much of each colour there is in a column and in a row.
    across: [Vec<f32>; 2],
    down: [Vec<f32>; 2],
    /// How much of the light may be seen in a row: little of it where text stands.
    seen: Vec<f32>,
}

/// Steady and different for every `i` and `n`, from 0 to 1.
fn chance(i: usize, n: u32) -> f32 {
    let mut x = (i as u32).wrapping_mul(0x9e37_79b9) ^ n.wrapping_mul(0x85eb_ca6b);
    x = (x ^ (x >> 15)).wrapping_mul(0x2c1b_3c6d);
    x = (x ^ (x >> 12)).wrapping_mul(0x297a_2d39);
    ((x ^ (x >> 15)) >> 8) as f32 / (1 << 24) as f32
}

fn bell(x: f32, at: f32, reach: f32) -> f32 {
    let d = (x - at) / reach;
    (-d * d).exp()
}

/// The colour the light of a game has: its own, as bright as it gets, and never so strong
/// that the screen looks like a lamp.
fn shine(colour: V3) -> V3 {
    let peak = colour.x.max(colour.y).max(colour.z);
    if peak < 1e-3 {
        return v3(0.55, 0.62, 0.78);
    }
    let c = encode(colour * (1.0 / peak)).map(|c| f32::from(c) / 255.0);
    let c = v3(c[0], c[1], c[2]);
    let grey = 0.30 * c.x + 0.59 * c.y + 0.11 * c.z;
    let soft = v3(grey, grey, grey).lerp(c, 0.82);
    // Yellow and white light the screen far more than blue does.
    soft * mix(1.0, 0.72, smoothstep(0.45, 0.95, grey))
}

impl Waves {
    /// `w`, `h`: the screen.
    pub fn new(w: usize, h: usize) -> Waves {
        let (lw, lh) = (w.div_ceil(2) + 1, h.div_ceil(2) + 1);
        let k = lh as f32 / 541.0;
        let above = (3.0 * k).max(1.5);
        let trail = TRAIL * 0.5 * k;
        let steps = ((above + trail * 4.0) * FINE) as usize + 1;
        let profile = (0..steps)
            .map(|i| {
                let d = i as f32 / FINE - above;
                let line = (-(d / (1.15 * k).max(0.6)).powi(2)).exp();
                let end = 1.0 - smoothstep(trail * 2.6, trail * 4.0, d);
                line + if d > 0.0 { 0.17 * (-d / trail).exp() * end } else { 0.0 }
            })
            .collect();
        let part = |i: usize, n: usize| i as f32 / n.max(2) as f32;
        let row = |at: f32, reach: f32| (0..lh).map(|y| bell(part(y, lh), at, reach)).collect::<Vec<_>>();
        let column = |at: f32, reach: f32| (0..lw).map(|x| 0.35 + 0.65 * bell(part(x, lw), at, reach)).collect::<Vec<_>>();
        let mut waves = Waves {
            w,
            h,
            time: 0.0,
            colours: [shine(V3::ZERO); 2],
            want: [shine(V3::ZERO); 2],
            ribbons: Vec::new(),
            specks: Vec::new(),
            profile,
            above,
            across: [column(0.24, 0.50), column(0.86, 0.46)],
            down: [row(0.66, 0.24), row(0.58, 0.26)],
            seen: (0..lh)
                .map(|y| {
                    let t = part(y, lh);
                    mix(0.42, 1.0, smoothstep(0.08, 0.24, t)) * (1.0 - 0.80 * smoothstep(0.62, 0.96, t))
                })
                .collect(),
        };
        waves.lay();
        waves
    }

    /// The colours of another game (linear light, any brightness).
    pub fn tint(&mut self, colours: [V3; 2]) {
        self.want = colours.map(shine);
    }

    /// Whether the colours are still those of another game.
    pub fn turning(&self) -> bool {
        self.colours != self.want
    }

    /// Goes on by `dt` seconds. `flow`: the ribbons and the dust move too.
    pub fn step(&mut self, dt: f32, flow: bool) {
        for (c, want) in self.colours.iter_mut().zip(self.want) {
            let near = c.lerp(want, 1.0 - (-dt * TINT_RATE).exp());
            *c = if (near - want).len() < 4e-3 { want } else { near };
        }
        if flow {
            // After an hour it begins again, before an f32 runs out of room. Every ribbon has
            // swung a whole number of times in these seconds: only the dust starts anew.
            self.time = (self.time + dt) % AGAIN;
            self.lay();
        }
    }

    /// Straight to where it was going.
    pub fn settle(&mut self) {
        self.colours = self.want;
    }

    fn lay(&mut self) {
        let (lw, lh) = (self.w.div_ceil(2) + 1, self.h.div_ceil(2) + 1);
        let t = self.time;
        self.ribbons.clear();
        for s in &SHEETS {
            let swing = |[_, waves, speed, start]: [f32; 4], x: f32| ((x * waves + t * speed) * TAU + start).sin();
            for r in 0..RIBBONS {
                let at = |x: f32| {
                    let n = r as f32 / (RIBBONS - 1) as f32 - 0.5;
                    let late = n * 0.10;
                    let mut y = s.middle + s.slope * (x - 0.5);
                    for one in s.swings {
                        y += one[0] * swing(one, x + late);
                    }
                    let [waves, speed, start] = s.twist;
                    // The ribbons meet and part again, as on a sheet that is turned over.
                    let apart = 0.10 + 0.90 * swing([0.0, waves, speed, start], x);
                    y += s.spread * n * apart;
                    let light = s.light
                        * (0.25 + 0.75 * bell(x, s.bright.0, s.bright.1))
                        * (0.55 + 0.45 * chance(r, s.colour as u32 + 40))
                        * smoothstep(-0.02, 0.10, x)
                        * smoothstep(1.02, 0.90, x);
                    (y * lh as f32, light)
                };
                let knots: Vec<(f32, f32)> =
                    (0..=lw.div_ceil(STRIDE)).map(|i| at((i * STRIDE) as f32 / lw as f32)).collect();
                let line = (0..lw)
                    .map(|x| {
                        let (a, b) = (knots[x / STRIDE], knots[x / STRIDE + 1]);
                        let f = (x % STRIDE) as f32 / STRIDE as f32;
                        (mix(a.0, b.0, f), mix(a.1, b.1, f))
                    })
                    .collect();
                self.ribbons.push(Ribbon { colour: s.colour, line });
            }
        }
        let k = self.h as f32 / 1080.0;
        self.specks = (0..SPECKS)
            .map(|i| {
                let c = |n: u32| chance(i, n);
                let near = c(3) * c(3);
                let x = c(0) + t * mix(-0.0016, 0.0034, c(4)) * (0.4 + near);
                let y = c(1) - t * mix(0.0010, 0.0036, c(5)) * (0.4 + near);
                let blink = 0.55 + 0.45 * ((t * mix(0.05, 0.16, c(6)) + c(7)) * TAU).sin();
                Speck {
                    x: x.rem_euclid(1.0) * self.w as f32,
                    y: y.rem_euclid(1.0) * self.h as f32,
                    r: mix(1.4, 4.2, near) * k,
                    light: mix(0.26, 0.50, near) * blink,
                }
            })
            .collect();
    }

    /// Paints the rows of the screen from `first` on into `out` (opaque RGBA). `dim`: 1 = black.
    pub fn rows(&self, first: usize, out: &mut [u8], dim: f32, scratch: &mut Scratch) {
        let lw = self.w.div_ceil(2) + 1;
        let rows = out.len() / (self.w * 4).max(1);
        let (top, bottom) = (first / 2, (first + rows).div_ceil(2) + 1);
        let n = bottom - top;
        scratch.light.iter_mut().for_each(|l| {
            l.clear();
            l.resize(n * lw, 0.0);
        });
        self.ribbons(top, n, lw, scratch);
        self.colour(top, n, lw, 1.0 - clamp01(dim), scratch);
        // Every other pixel lies between two of the small picture, every other row as well.
        for (j, row) in out.chunks_exact_mut(self.w * 4).enumerate() {
            let y = first + j;
            let (a, b) = (y / 2 - top, y / 2 - top + (y & 1));
            let (a, b) = (&scratch.px[a * lw..][..lw], &scratch.px[b * lw..][..lw]);
            let d = &DITHER[y & 3];
            for (x, two) in row.chunks_mut(8).enumerate() {
                let (l, r) = (x, (x + 1).min(lw - 1));
                let (d0, d1) = (d[(x * 2) & 3], d[(x * 2 + 1) & 3]);
                for c in 0..3 {
                    let here = a[l][c] + b[l][c];
                    two[c] = ((here * 2 + d0) >> 8) as u8;
                    if two.len() > 4 {
                        two[4 + c] = ((here + a[r][c] + b[r][c] + d1) >> 8) as u8;
                    }
                }
                two[3] = 255;
                if two.len() > 4 {
                    two[7] = 255;
                }
            }
        }
        self.dust(first, rows, out, 1.0 - clamp01(dim));
    }

    /// Adds up the light of the ribbons in the small rows `top..top + n`.
    fn ribbons(&self, top: usize, n: usize, lw: usize, scratch: &mut Scratch) {
        let reach = (self.profile.len() - 1) as f32 / FINE;
        for ribbon in &self.ribbons {
            let light = &mut scratch.light[ribbon.colour];
            for (x, &(at, much)) in ribbon.line.iter().enumerate() {
                let begin = at - self.above;
                let from = (begin.ceil().max(top as f32)) as usize;
                let to = ((begin + reach).max(0.0) as usize).min(top + n);
                for y in from..to {
                    let i = ((y as f32 - begin) * FINE) as usize;
                    light[(y - top) * lw + x] += self.profile[i] * much;
                }
            }
        }
    }

    /// Turns light into colour: 64 steps to each of the 256 a pixel has in the end.
    fn colour(&self, top: usize, n: usize, lw: usize, much: f32, scratch: &mut Scratch) {
        scratch.px.clear();
        scratch.px.resize(n * lw, [0; 4]);
        let last = self.seen.len() - 1;
        let [c0, c1] = self.colours.map(|c| [c.x, c.y, c.z].map(|v| v * 255.0));
        for j in 0..n {
            let y = (top + j).min(last);
            let t = y as f32 / last.max(1) as f32;
            let base: [f32; 3] = std::array::from_fn(|i| mix(TOP[i], BOTTOM[i], t));
            let (g0, g1, seen) = (self.down[0][y] * 0.36, self.down[1][y] * 0.30, self.seen[y]);
            let (l0, l1) = (&scratch.light[0][j * lw..][..lw], &scratch.light[1][j * lw..][..lw]);
            let columns = self.across[0].iter().zip(&self.across[1]).zip(l0.iter().zip(l1));
            for (p, ((a0, a1), (l0, l1))) in scratch.px[j * lw..][..lw].iter_mut().zip(columns) {
                let i0 = (g0 * a0 + l0) * seen;
                let i1 = (g1 * a1 + l1) * seen;
                // Rolls off, so that ribbons that cross stay a colour and do not turn white.
                let roll = 1.0 / (1.0 + 0.9 * (i0 + i1));
                for c in 0..3 {
                    let v = base[c] + (c0[c] * i0 + c1[c] * i1) * roll;
                    p[c] = (v.min(250.0) * much * 64.0) as u16;
                }
            }
        }
    }

    fn dust(&self, first: usize, rows: usize, out: &mut [u8], much: f32) {
        let mild = self.colours[0].lerp(v3(1.0, 1.0, 1.0), 0.55);
        let ink = [mild.x, mild.y, mild.z].map(|c| c * 255.0 * much);
        for s in &self.specks {
            let (lo, hi) = ((s.y - s.r).ceil().max(first as f32) as usize, (s.y + s.r).max(0.0) as usize + 1);
            for y in lo..hi.min(first + rows) {
                let seen = self.seen[(y / 2).min(self.seen.len() - 1)];
                for x in (s.x - s.r).ceil().max(0.0) as usize..((s.x + s.r) as usize + 1).min(self.w) {
                    let (dx, dy) = ((x as f32 - s.x) / s.r, (y as f32 - s.y) / s.r);
                    let k = (1.0 - dx * dx - dy * dy).max(0.0);
                    let k = k * k * s.light * (0.35 + 0.65 * seen);
                    let p = &mut out[((y - first) * self.w + x) * 4..][..3];
                    for (o, i) in p.iter_mut().zip(ink) {
                        *o = (f32::from(*o) + i * k).min(255.0) as u8;
                    }
                }
            }
        }
    }
}

/// What a thread works with, kept from one part of the picture to the next.
#[derive(Default)]
pub struct Scratch {
    light: [Vec<f32>; 2],
    px: Vec<[u16; 4]>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::print::luma;
    use crate::texture::to_linear;

    const RED: V3 = v3(0.5, 0.02, 0.02);

    fn whole(w: &Waves, band: usize) -> Vec<u8> {
        let mut out = vec![0; w.w * w.h * 4];
        let mut scratch = Scratch::default();
        for (i, part) in out.chunks_mut(w.w * 4 * band).enumerate() {
            w.rows(i * band, part, 0.0, &mut scratch);
        }
        out
    }

    #[test]
    fn the_picture_is_the_same_however_it_is_divided_up() {
        let mut w = Waves::new(321, 179);
        w.tint([RED, v3(0.0, 0.2, 0.9)]);
        w.step(0.3, true);
        let all = whole(&w, 179);
        assert!(all.chunks(4).all(|p| p[3] == 255));
        for band in [1, 7, 16] {
            assert!(whole(&w, band) == all, "in bands of {band}");
        }
    }

    #[test]
    fn it_flows_slowly_and_only_when_told_to() {
        let mut w = Waves::new(480, 270);
        let before = whole(&w, 16);
        w.step(0.5, false);
        assert!(whole(&w, 16) == before);
        w.step(1.0 / 30.0, true);
        let after = whole(&w, 16);
        assert!(after != before);
        let most = after.iter().zip(&before).map(|(a, b)| a.abs_diff(*b)).max().unwrap();
        assert!(most < 60, "jumps by {most}");
    }

    #[test]
    fn the_ribbons_go_on_without_a_jump_when_it_begins_again() {
        for speed in SHEETS.iter().flat_map(|s| [s.swings[0][2], s.swings[1][2], s.twist[1]]) {
            let swings = speed * AGAIN;
            assert!((swings - swings.round()).abs() < 1e-3, "{speed} has swung {swings} times");
        }
        let mut w = Waves::new(64, 36);
        w.time = AGAIN - 0.01;
        w.step(0.02, true);
        assert!(w.time < 0.02);
    }

    #[test]
    fn it_takes_the_colour_of_the_game_and_comes_to_an_end() {
        let mut w = Waves::new(480, 270);
        w.tint([RED; 2]);
        let mut t = 0.0;
        while w.turning() {
            w.step(1.0 / 60.0, false);
            t += 1.0 / 60.0;
            assert!(t < 2.0, "never the colour it was given");
        }
        assert!(t > 0.3, "a fade, not a cut");
        let px = whole(&w, 16);
        let sum = |c: usize| px.iter().skip(c).step_by(4).map(|v| u64::from(*v)).sum::<u64>();
        assert!(sum(0) > sum(1) * 2 && sum(0) > sum(2) * 3 / 2, "{} {} {}", sum(0), sum(1), sum(2));
    }

    #[test]
    fn white_text_is_readable_at_any_time_and_in_any_colour() {
        let lut = to_linear();
        for colour in [v3(1.0, 1.0, 1.0), v3(1.0, 0.9, 0.0), v3(0.0, 1.0, 0.2), v3(0.0, 0.0, 0.0), RED] {
            let mut w = Waves::new(480, 270);
            w.tint([colour; 2]);
            w.settle();
            for _ in 0..12 {
                w.step(9.7, true);
                let px = whole(&w, 16);
                for (i, p) in px.chunks(4).enumerate() {
                    let y = i / 480 * 4;
                    if (40..125).contains(&y) || y > 830 {
                        let l = luma(v3(lut[p[0] as usize], lut[p[1] as usize], lut[p[2] as usize]));
                        let contrast = 1.05 / (l + 0.05);
                        assert!(contrast >= 4.5, "{contrast} at {},{y} for {colour:?}", i % 480 * 4);
                    }
                }
            }
        }
    }

    #[test]
    fn a_dimmed_one_is_darker_all_over() {
        let w = Waves::new(320, 180);
        let (mut a, mut b) = (vec![0; 320 * 180 * 4], vec![0; 320 * 180 * 4]);
        w.rows(0, &mut a, 0.0, &mut Scratch::default());
        w.rows(0, &mut b, 0.5, &mut Scratch::default());
        assert!(a.chunks(4).zip(b.chunks(4)).all(|(a, b)| (0..3).all(|c| b[c] <= a[c].max(1))));
    }
}
