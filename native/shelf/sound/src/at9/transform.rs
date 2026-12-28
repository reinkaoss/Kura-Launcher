//! From a spectrum back to samples: an inverse MDCT, whose frames overlap by half.
//!
//! The sines are worked out by the compiler from nothing but sums and products, so
//! that every platform hears the same samples, whatever its maths library does.

use std::f64::consts::PI;

/// A spectrum or a frame of samples. Short frames use the first 64 places only.
pub type Frame = [f64; 256];

/// Turns the spectrum of one frame into its samples. `overlap` is what the frame
/// before left to be mixed in, and receives what this one leaves for the next.
pub fn inverse(short: bool, spectrum: &Frame, overlap: &mut Frame, out: &mut Frame) {
    if short {
        run(&SHORT, spectrum, overlap, out);
    } else {
        run(&LONG, spectrum, overlap, out);
    }
}

fn run<const N: usize>(tables: &Tables<N>, spectrum: &Frame, overlap: &mut Frame, out: &mut Frame) {
    let half = N / 2;
    let wave = dct4(tables, spectrum);
    let window = &tables.window;
    for i in 0..half {
        out[i] = window[i] * wave[i + half] + overlap[i];
        out[i + half] = window[i + half] * -wave[N - 1 - i] - overlap[i + half];
        overlap[i] = window[N - 1 - i] * -wave[half - 1 - i];
        overlap[i + half] = window[half - 1 - i] * wave[i];
    }
}

/// A cosine transform of the fourth kind, done as an FFT of half the size.
fn dct4<const N: usize>(tables: &Tables<N>, input: &Frame) -> [f64; N] {
    let mut all = [[0.0; 2]; 128];
    let pairs = &mut all[..N / 2];
    for (i, (pair, [sin, cos])) in pairs.iter_mut().zip(&tables.opening).enumerate() {
        let (a, b) = (input[2 * i], input[N - 1 - 2 * i]);
        *pair = [a * cos + b * sin, a * sin - b * cos];
    }
    let mut size = N / 2;
    while size > 1 {
        let half = size / 2;
        let turns = &TURNS[half..size];
        for block in pairs.chunks_exact_mut(size) {
            let (front, back) = block.split_at_mut(half);
            for ((f, b), [sin, cos]) in front.iter_mut().zip(back).zip(turns) {
                let (re, im) = (f[0] - b[0], f[1] - b[1]);
                f[0] += b[0];
                f[1] += b[1];
                *b = [re * cos + im * sin, re * sin - im * cos];
            }
        }
        size = half;
    }
    let flat = all.as_flattened();
    tables.order.map(|from| flat[usize::from(from)])
}

struct Tables<const N: usize> {
    /// Fades each frame in; read backwards, out.
    window: [f64; N],
    /// Sine and cosine for the first step, which uses the first half of them.
    opening: [[f64; 2]; N],
    /// Where the FFT leaves each result.
    order: [u8; N],
}

static SHORT: Tables<64> = Tables::new();
static LONG: Tables<256> = Tables::new();
/// Sine and cosine for each size of FFT block. Those for `n` pairs start at place `n`.
static TURNS: [[f64; 2]; 128] = {
    let mut turns = [[0.0; 2]; 128];
    let mut size = 1;
    while size < 128 {
        let mut i = 0;
        while i < size {
            turns[size + i] = turn(i, size);
            i += 1;
        }
        size *= 2;
    }
    turns
};

impl<const N: usize> Tables<N> {
    const fn new() -> Tables<N> {
        let mut t = Tables {
            window: [0.0; N],
            opening: [[0.0; 2]; N],
            order: [0; N],
        };
        let mut i = 0;
        while i < N {
            let (rise, fall) = (fade(i, N), fade(N - 1 - i, N));
            t.window[i] = rise / (fall * fall + rise * rise);
            t.opening[i] = turn(i, N);
            let gray = (i ^ (i / 2)) as u32;
            t.order[i] = (gray.reverse_bits() >> (32 - N.ilog2())) as u8;
            i += 1;
        }
        t
    }
}

const fn turn(i: usize, size: usize) -> [f64; 2] {
    let (n, d) = (4 * i + 1, 4 * size);
    let cos = if 2 * n <= d {
        sin_part(d - 2 * n, 2 * d)
    } else {
        -sin_part(2 * n - d, 2 * d)
    };
    [sin_part(n, d), cos]
}

/// The encoder's window: a raised cosine from 0 to 1.
const fn fade(i: usize, size: usize) -> f64 {
    let s = sin_part(2 * i + 1, 4 * size);
    s * s
}

/// The sine of `n / d` of half a turn, for `n` from 0 to `d`.
const fn sin_part(n: usize, d: usize) -> f64 {
    let n = if 2 * n > d { d - n } else { n };
    // Up to an eighth of a turn the series needs only a few terms to be exact.
    let sine = 4 * n <= d;
    let x = if sine {
        PI * n as f64 / d as f64
    } else {
        PI * (d - 2 * n) as f64 / (2 * d) as f64
    };
    let mut sum = 1.0;
    let mut k = if sine { 21.0 } else { 20.0 };
    while k > 1.0 {
        sum = 1.0 - x * x / (k * (k - 1.0)) * sum;
        k -= 2.0;
    }
    if sine { x * sum } else { sum }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sines_agree_with_the_library() {
        for size in [1, 2, 4, 8, 16, 32, 64, 256] {
            for i in 0..size {
                // The angle itself is rounded, which is most of the difference.
                let angle = PI * (4 * i + 1) as f64 / (4 * size) as f64;
                let [sin, cos] = turn(i, size);
                assert!((sin - angle.sin()).abs() < 1e-15, "{i} of {size}");
                assert!((cos - angle.cos()).abs() < 1e-15, "{i} of {size}");
            }
        }
    }

    /// The transform as the textbook writes it.
    fn slow<const N: usize>(input: &Frame) -> [f64; N] {
        std::array::from_fn(|k| {
            (0..N)
                .map(|n| {
                    input[n] * (PI * ((2 * n + 1) * (2 * k + 1)) as f64 / (4 * N) as f64).cos()
                })
                .sum()
        })
    }

    fn check<const N: usize>(tables: &Tables<N>) {
        let mut input = [0.0; 256];
        for (i, v) in input.iter_mut().enumerate() {
            *v = ((i * 7919 + 13) % 101) as f64 - 50.0;
        }
        let (fast, slow) = (dct4(tables, &input), slow::<N>(&input));
        for (a, b) in fast.iter().zip(&slow) {
            assert!((a - b).abs() < 1e-9, "{a} is not {b}");
        }
    }

    #[test]
    fn the_quick_way_is_the_right_way() {
        check(&SHORT);
        check(&LONG);
    }

    #[test]
    fn frames_add_up_to_an_even_tone() {
        // The same spectrum over and over: from the second frame on, no seams.
        for (short, n) in [(true, 64), (false, 256)] {
            let mut spectrum = [0.0; 256];
            spectrum[0] = 1.0;
            let (mut overlap, mut out) = ([0.0; 256], [0.0; 256]);
            inverse(short, &spectrum, &mut overlap, &mut out);
            let mut last = [0.0; 256];
            for _ in 0..2 {
                last = out;
                inverse(short, &spectrum, &mut overlap, &mut out);
            }
            assert!((last[n - 1] - out[0]).abs() < 0.1);
            assert!(out.iter().all(|v| v.abs() < 2.0));
        }
    }
}
