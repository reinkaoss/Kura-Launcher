//! Reads numbers of any width from a run of bytes, highest bit first.

pub struct Bits<'a> {
    bytes: &'a [u8],
    at: usize,
}

impl<'a> Bits<'a> {
    pub fn new(bytes: &'a [u8]) -> Bits<'a> {
        Bits { bytes, at: 0 }
    }

    /// The next `n` bits (at most 24) without moving on. Past the end there are only
    /// zeros: a frame reads a bounded number of bits, so it is enough to ask
    /// `overrun` once at its end.
    #[inline]
    pub fn peek(&self, n: u32) -> u32 {
        let rest = self.bytes.get(self.at / 8..).unwrap_or(&[]);
        let word = match rest.first_chunk::<4>() {
            Some(four) => u32::from_be_bytes(*four),
            None => (0..4).fold(0, |word, i| {
                word << 8 | u32::from(rest.get(i).copied().unwrap_or(0))
            }),
        };
        // In two steps, because `n` may be 0 and a shift by 32 is not allowed.
        (word << (self.at % 8)) >> 1 >> (31 - n)
    }

    #[inline]
    pub fn skip(&mut self, n: u32) {
        self.at += n as usize;
    }

    #[inline]
    pub fn read(&mut self, n: u32) -> u32 {
        let v = self.peek(n);
        self.skip(n);
        v
    }

    /// A number whose top bit is its sign.
    #[inline]
    pub fn signed(&mut self, n: u32) -> i32 {
        signed(self.read(n), n)
    }

    pub fn flag(&mut self) -> bool {
        self.read(1) == 1
    }

    /// On to the next whole byte.
    pub fn align(&mut self) {
        self.at = self.at.next_multiple_of(8);
    }

    /// True when more was read than there is.
    pub fn overrun(&self) -> bool {
        self.at > self.bytes.len() * 8
    }
}

/// Takes the lowest `n` bits (1 to 32) as a number with a sign.
#[inline]
pub fn signed(v: u32, n: u32) -> i32 {
    let up = 32 - n;
    (v << up) as i32 >> up
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_across_bytes() {
        let mut b = Bits::new(&[0b1010_0101, 0b1100_0011, 0xff, 0x00, 0x81]);
        assert_eq!(b.read(3), 0b101);
        assert_eq!(b.read(0), 0);
        assert_eq!(b.read(9), 0b0_0101_1100);
        assert_eq!(b.signed(4), 3);
        assert_eq!(b.signed(4), -1);
        b.align();
        assert_eq!(b.read(16), 0x0081);
        assert!(!b.overrun());
    }

    #[test]
    fn finds_zeros_past_the_end_and_says_so() {
        let mut b = Bits::new(&[0xff]);
        assert_eq!(b.read(12), 0xff0);
        assert!(b.overrun());
        assert_eq!(b.read(24), 0);
        assert_eq!(Bits::new(&[]).peek(24), 0);
    }
}
