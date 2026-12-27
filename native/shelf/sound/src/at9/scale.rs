//! Scale factors: how loud each unit of the spectrum is.

use super::Error;
use super::bits::{Bits, signed};
use super::huffman::Books;

/// One for each unit, from 0 to 31. The last place is spare, so that a unit's upper
/// neighbour can always be looked at.
pub type Scales = [i32; 31];

/// What a scale factor stands for: each step doubles the loudness.
pub fn loudness(scale: i32) -> f64 {
    f64::from(1u32 << scale.clamp(0, 31)) / 32_768.0
}

/// Scale factors that new ones may be told from.
pub struct Known<'a> {
    /// Those of the same channel in the last frame. A superframe starts afresh.
    pub before: Option<&'a [i32]>,
    /// Those of the first side, if this is the second.
    pub beside: Option<&'a [i32]>,
}

/// Reads the scale factors of `count` units.
pub fn read(bits: &mut Bits, books: &Books, count: usize, known: Known) -> Result<Scales, Error> {
    let mut scales = [0; 31];
    let new = &mut scales[..count.min(30)];
    let before = known.before.ok_or(Error::Damaged);
    match (bits.read(2), known.beside) {
        (0, _) => shaped(bits, books, new),
        (1, None) => plain(bits, new),
        (2, None) => near(bits, books, new, before?),
        (3, None) => shifted(bits, books, new, before?),
        (1, Some(beside)) => near(bits, books, new, beside),
        (2, Some(beside)) => shifted(bits, books, new, beside),
        (_, Some(_)) => near(bits, books, new, before?),
        (_, None) => return Err(Error::Damaged),
    }
    if new.iter().all(|s| (0..=31).contains(s)) {
        Ok(scales)
    } else {
        Err(Error::Damaged)
    }
}

/// All with the same number of bits, above a common floor.
fn plain(bits: &mut Bits, new: &mut [i32]) {
    let size = bits.read(2) + 2;
    let floor = if size < 5 { bits.read(5) } else { 0 };
    for s in new {
        *s = (bits.read(size) + floor) as i32;
    }
}

/// Each told from the one before it, by a step that wraps round.
fn stepped(bits: &mut Bits, books: &Books, size: u32, new: &mut [i32]) {
    let book = books.steps(size);
    let mut value = bits.read(size);
    for (i, s) in new.iter_mut().enumerate() {
        if i > 0 {
            value = (value + book.read(bits)) & ((1 << size) - 1);
        }
        *s = value as i32;
    }
}

/// Steps, relative to one of eight usual shapes of a spectrum.
fn shaped(bits: &mut Bits, books: &Books, new: &mut [i32]) {
    let shape = SHAPES[bits.read(3) as usize];
    let base = bits.read(5) as i32;
    let size = bits.read(2) + 3;
    stepped(bits, books, size, new);
    for (s, less) in new.iter_mut().zip(shape) {
        *s += base - less;
    }
}

/// Each at a small distance from a known one. Those without one come plain.
fn near(bits: &mut Bits, books: &Books, new: &mut [i32], known: &[i32]) {
    let size = bits.read(2) + 2;
    let book = books.distances(size);
    let (told, rest) = new.split_at_mut(known.len().min(new.len()));
    for (s, known) in told.iter_mut().zip(known) {
        // The sum wraps round at 32.
        *s = (known + signed(book.read(bits), size)) & 31;
    }
    for s in rest {
        *s = bits.read(5) as i32;
    }
}

/// Steps, relative to known ones that are all moved up or down.
fn shifted(bits: &mut Bits, books: &Books, new: &mut [i32], known: &[i32]) {
    let base = bits.read(5) as i32 - 16;
    let size = bits.read(2) + 1;
    let (told, rest) = new.split_at_mut(known.len().min(new.len()));
    stepped(bits, books, size, told);
    for (s, known) in told.iter_mut().zip(known) {
        *s += base + known;
    }
    for s in rest {
        *s = bits.read(5) as i32;
    }
}

const SHAPES: [[i32; 30]; 8] = [
    [
        0, 0, 0, 1, 1, 2, 2, 2, 2, 2, 2, 3, 2, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 6, 6, 7, 7, 8, 10, 12,
    ],
    [
        3, 2, 2, 1, 1, 1, 1, 1, 0, 1, 1, 1, 0, 0, 0, 1, 0, 1, 1, 1, 1, 1, 1, 2, 3, 3, 4, 5, 7, 10,
    ],
    [
        0, 2, 4, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 7, 7, 7, 7, 8, 9, 12,
    ],
    [
        0, 1, 1, 2, 2, 2, 3, 3, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 6, 7, 8, 8, 10, 11, 11, 12, 13,
        13,
    ],
    [
        0, 2, 2, 3, 3, 4, 4, 5, 4, 5, 5, 5, 5, 6, 7, 8, 8, 8, 8, 9, 9, 9, 10, 10, 11, 12, 12, 13,
        13, 14,
    ],
    [
        1, 1, 0, 0, 0, 0, 1, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 4, 4, 5, 6, 7, 7, 9, 11,
    ],
    [
        0, 5, 8, 10, 11, 11, 12, 12, 12, 13, 13, 13, 13, 13, 13, 13, 13, 13, 13, 13, 13, 13, 13,
        13, 12, 12, 12, 12, 13, 15,
    ],
    [
        0, 2, 3, 4, 5, 6, 6, 7, 7, 8, 8, 8, 9, 9, 10, 10, 10, 11, 11, 11, 11, 11, 11, 12, 12, 12,
        12, 13, 13, 15,
    ],
];

#[cfg(test)]
mod tests {
    use super::*;

    const ALONE: Known = Known {
        before: None,
        beside: None,
    };

    #[test]
    fn plain_ones_stand_on_a_floor() {
        // Way 1, two bits each, floor 20, then 0, 1, 2, 3.
        let word: u32 = 1 << 30 | 20 << 23 | 0b0001_1011 << 15;
        let bytes = word.to_be_bytes();
        let s = read(&mut Bits::new(&bytes), &Books::new(), 4, ALONE).unwrap();
        assert_eq!(s[..5], [20, 21, 22, 23, 0]);
    }

    #[test]
    fn a_first_frame_has_nothing_to_refer_to() {
        for way in [0b1000_0000, 0b1100_0000] {
            assert!(read(&mut Bits::new(&[way; 40]), &Books::new(), 4, ALONE).is_err());
        }
    }

    #[test]
    fn out_of_range_is_damage() {
        // Way 1, four bits each, floor 31, then 15.
        let word: u32 = 1 << 30 | 2 << 28 | 31 << 23 | 15 << 19;
        assert!(read(&mut Bits::new(&word.to_be_bytes()), &Books::new(), 1, ALONE).is_err());
    }

    #[test]
    fn loudness_doubles() {
        assert_eq!(
            (loudness(0), loudness(15), loudness(31)),
            (1.0 / 32_768.0, 1.0, 65_536.0)
        );
    }
}
