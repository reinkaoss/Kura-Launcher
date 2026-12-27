//! Codes of varying length: the commoner a symbol, the fewer bits it takes.

use super::bits::Bits;
use super::codebooks::{DISTANCES, SPECTRUM, STEPS};

/// One code table, unrolled so that a symbol is found with a single look.
pub struct Book {
    /// By the next `width` bits: the code's length in the high byte, its symbol in the low.
    table: Vec<u16>,
    width: u32,
}

impl Book {
    /// `codes` is laid out as `codebooks` describes: each code takes the part of the
    /// table that comes after the one before it.
    fn new(codes: &[u8]) -> Book {
        let codes = codes.as_chunks::<2>().0;
        let width = codes.iter().map(|&[length, _]| length).max().unwrap_or(0);
        let mut table = Vec::with_capacity(1 << width);
        for &[length, symbol] in codes {
            let entry = u16::from_be_bytes([length, symbol]);
            table.extend(std::iter::repeat_n(entry, 1 << (width - length)));
        }
        Book {
            table,
            width: u32::from(width),
        }
    }

    #[inline]
    pub fn read(&self, bits: &mut Bits) -> u32 {
        let entry = self
            .table
            .get(bits.peek(self.width) as usize)
            .copied()
            .unwrap_or(0);
        let [length, symbol] = entry.to_be_bytes();
        bits.skip(u32::from(length));
        u32::from(symbol)
    }
}

pub struct Books {
    steps: [Book; 6],
    distances: [Book; 4],
    spectrum: [[[Book; 4]; 6]; 2],
}

impl Books {
    pub fn new() -> Books {
        Books {
            steps: STEPS.map(Book::new),
            distances: DISTANCES.map(Book::new),
            spectrum: SPECTRUM.map(|set| set.map(|size| size.map(Book::new))),
        }
    }

    /// For steps of `size` bits, 1 to 6.
    pub fn steps(&self, size: u32) -> &Book {
        &self.steps[(size as usize - 1).min(5)]
    }

    /// For distances of `size` bits, 2 to 5.
    pub fn distances(&self, size: u32) -> &Book {
        &self.distances[(size as usize - 2).min(3)]
    }

    /// For values of `size` bits, 2 to 7, in a unit of `2 << kind` values.
    pub fn spectrum(&self, stands_out: bool, size: u32, kind: usize) -> &Book {
        &self.spectrum[usize::from(stands_out)][(size as usize - 2).min(5)][kind.min(3)]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_table_is_full() {
        let books = Books::new();
        let all = books
            .steps
            .iter()
            .chain(&books.distances)
            .chain(books.spectrum.iter().flatten().flatten());
        let mut used = 0;
        for book in all.filter(|b| b.width > 0) {
            assert_eq!(book.table.len(), 1 << book.width);
            used += 1;
        }
        assert_eq!(used, 6 + 4 + 24 + 18);
    }

    #[test]
    fn reads_codes_of_different_lengths() {
        // The codes of two bits are 0, 110, 111 and 10.
        let books = Books::new();
        let mut bits = Bits::new(&[0b0110_1111, 0b0_0000000]);
        let book = books.steps(2);
        let symbols: Vec<u32> = (0..5).map(|_| book.read(&mut bits)).collect();
        assert_eq!(symbols, [0, 1, 2, 3, 0]);
    }
}
