//! How the spectrum is cut into units, how finely each was stored, and its values.

use std::ops::Range;

use super::Error;
use super::bits::{Bits, signed};
use super::huffman::Books;
use super::scale::Scales;
use super::transform::Frame;

pub const MOST_UNITS: usize = 30;

/// Where each unit starts in the spectrum, and where the last one ends.
const STARTS: [usize; MOST_UNITS + 1] = [
    0, 2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 28, 32, 40, 48, 56, 64, 72, 80, 88, 96, 112, 128, 144,
    160, 176, 192, 208, 224, 240, 256,
];

/// The size of one step of a value stored with that many bits after its sign.
const COARSE: [f64; 16] = {
    let mut steps = [0.0; 16];
    let mut bits = 0;
    while bits < 16 {
        steps[bits] = 1.0 / ((1 << bits) as f64 - 0.5);
        bits += 1;
    }
    steps
};
/// How much smaller the steps are in which the rest of a very fine value is stored.
const FINE: f64 = 65_535.0;

/// The places of the spectrum that units `from` to `to` cover (`to` not included).
pub fn span(from: usize, to: usize) -> Range<usize> {
    let start = |unit: usize| STARTS.get(unit).copied().unwrap_or(256);
    start(from.min(to))..start(to)
}

/// How many bits the encoder spent where: the louder a unit is above this line, the
/// finer its values were stored.
pub struct Gradient {
    mode: u32,
    /// Units before this one got an extra bit.
    favoured: usize,
    levels: [i32; MOST_UNITS + 1],
}

/// The shape of the line between its two ends.
const CURVE: [i32; 48] = [
    1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 4, 4, 5, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 16, 18, 19, 20,
    21, 22, 23, 24, 25, 26, 26, 27, 27, 28, 28, 28, 29, 29, 29, 29, 30, 30, 30, 30,
];

impl Gradient {
    pub fn read(bits: &mut Bits, units: usize) -> Result<Gradient, Error> {
        let mode = bits.read(2);
        let (start, end, low, high);
        if mode == 0 {
            start = bits.read(6) as usize;
            end = bits.read(6) as usize + 1;
            low = bits.read(5) as i32;
            high = bits.read(5) as i32;
        } else {
            start = bits.read(5) as usize;
            end = 31;
            low = bits.read(5) as i32;
            high = 31;
        }
        let favoured = bits.read(4) as usize;
        // It may be longer than there are units, and then goes on beyond the last of them.
        if favoured > units || start > end || end > CURVE.len() {
            return Err(Error::Damaged);
        }
        let mut levels = [high; MOST_UNITS + 1];
        let rise = high - low;
        for (unit, level) in levels.iter_mut().enumerate().take(end) {
            *level = low;
            if unit >= start && rise != 0 {
                let along = CURVE[(unit - start) * CURVE.len() / (end - start)];
                *level += rise.signum() * (1 + along * (rise.abs() - 1) / 31);
            }
        }
        Ok(Gradient {
            mode,
            favoured,
            levels,
        })
    }

    /// The bits spent on each value of a unit, its sign not counted.
    fn bits_of(&self, unit: usize, scales: &Scales, units: usize) -> usize {
        let mut bits = scales[unit] - self.levels[unit];
        if self.mode > 0 {
            bits += prominence(unit, scales, units);
            if bits > 0 {
                bits = match self.mode {
                    1 => bits / 2,
                    2 => bits * 3 / 8,
                    _ => bits / 4,
                };
            }
        }
        bits.max(1) as usize + usize::from(unit < self.favoured)
    }
}

/// How far a unit rises above its neighbours.
fn prominence(unit: usize, scales: &Scales, units: usize) -> i32 {
    let above = |other: usize| (scales[unit] - scales[other] - 1).clamp(0, 5);
    let left = if unit > 0 { above(unit - 1) } else { 0 };
    let right = if unit + 1 < units { above(unit + 1) } else { 0 };
    left + right
}

/// Units that stand out from their neighbours have code tables of their own.
fn stands_out(unit: usize, scales: &Scales, coded: usize, average: i32) -> bool {
    if unit < 8 {
        return false;
    }
    let here = scales[unit];
    let left = scales[unit - 1];
    let right = if unit + 1 < coded {
        scales[unit + 1]
    } else {
        here
    };
    let over = here - left.min(right);
    let wide = i32::from(span(unit, unit + 1).len() == 16);
    over >= 3 || 2 * here - left - right >= 3 || (unit >= 12 && over >= 2 && here >= average - wide)
}

/// Reads the first `coded` units of a channel that has `units` in all, still
/// without their scale factors.
pub fn read(
    bits: &mut Bits,
    books: &Books,
    high: bool,
    gradient: &Gradient,
    scales: &Scales,
    (coded, units): (usize, usize),
) -> Result<Frame, Error> {
    let mut spectrum = [0.0; 256];
    let average = (scales[..12].iter().sum::<i32>() + 6) / 12;
    let mut fine = [0; MOST_UNITS];
    for unit in 0..coded {
        // Fifteen bits, and fifteen more for what they leave over. More is asked for at times,
        // but not given.
        let spent = gradient.bits_of(unit, scales, units).min(30);
        let coarse = spent.min(15);
        fine[unit] = spent - coarse;
        let (values, step, size) = (
            &mut spectrum[span(unit, unit + 1)],
            COARSE[coarse],
            coarse as u32 + 1,
        );
        if high || size > 7 {
            for v in values {
                *v = f64::from(bits.signed(size)) * step;
            }
        } else {
            let out = stands_out(unit, scales, coded, average);
            coded_values(bits, books, out, size, step, values);
        }
    }
    for unit in (0..coded).filter(|&unit| fine[unit] > 0) {
        let step = COARSE[fine[unit]] / FINE;
        for v in &mut spectrum[span(unit, unit + 1)] {
            *v += f64::from(bits.signed(fine[unit] as u32 + 1)) * step;
        }
    }
    Ok(spectrum)
}

/// Small values come in codes, several to a code if they are very small.
fn coded_values(
    bits: &mut Bits,
    books: &Books,
    out: bool,
    size: u32,
    step: f64,
    values: &mut [f64],
) {
    let kind = values.len().ilog2() as usize - 1;
    let book = books.spectrum(out, size, kind);
    let together = match size {
        2 if kind > 0 => 4,
        2..=4 => 2,
        _ => 1,
    };
    for group in values.chunks_exact_mut(together) {
        let mut symbol = book.read(bits);
        for v in group {
            *v = f64::from(signed(symbol, size)) * step;
            symbol >>= size;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn units_cover_the_spectrum() {
        assert_eq!(span(0, 30), 0..256);
        assert_eq!(span(29, 30), 240..256);
        assert_eq!(span(5, 5), 10..10);
        assert_eq!(span(40, 99), 256..256);
        assert!((0..30).all(|u| span(u, u + 1).len().is_power_of_two()));
    }

    #[test]
    fn a_gradient_runs_from_end_to_end() {
        // Mode 0, units 0 to 30, from level 2 to level 20, no unit favoured.
        let word: u32 = 30 << 18 | 2 << 13 | 20 << 8;
        let g = Gradient::read(&mut Bits::new(&word.to_be_bytes()), 30).unwrap();
        assert_eq!((g.levels[0], g.levels[30]), (3, 19));
        assert!(g.levels.is_sorted());
        // One that ends past the last unit: only a part of it counts.
        let word: u32 = 47 << 18 | 2 << 13 | 20 << 8;
        let g = Gradient::read(&mut Bits::new(&word.to_be_bytes()), 30).unwrap();
        assert_eq!((g.levels[0], g.levels[30]), (3, 15));
        // One that ends where there is no curve any more.
        let word: u32 = 48 << 18;
        assert!(Gradient::read(&mut Bits::new(&word.to_be_bytes()), 30).is_err());
        // One that starts after its end.
        let word: u32 = 9 << 24 | 7 << 18;
        assert!(Gradient::read(&mut Bits::new(&word.to_be_bytes()), 30).is_err());
        // More units favoured than there are.
        let word: u32 = 15 << 4;
        assert!(Gradient::read(&mut Bits::new(&word.to_be_bytes()), 14).is_err());
    }

    #[test]
    fn a_peak_gets_more_bits() {
        let mut scales = [10; 31];
        scales[9] = 14;
        assert_eq!(prominence(9, &scales, 20), 6);
        assert_eq!(prominence(9, &scales, 10), 3);
        assert_eq!(prominence(8, &scales, 20), 0);
        assert!(stands_out(9, &scales, 20, 10));
        assert!(!stands_out(8, &scales, 20, 10));
    }
}
