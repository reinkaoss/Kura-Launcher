//! The four bytes that tell how a stream is laid out.

use super::Error;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Layout {
    Mono,
    /// Two sides that know nothing of each other.
    TwoMonos,
    /// Two sides stored together, which lets them share.
    Stereo,
}

impl Layout {
    pub fn channels(self) -> u16 {
        if self == Layout::Mono { 1 } else { 2 }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Format {
    pub rate: u32,
    /// The variant with short frames and coarser rules, for sound of high rates.
    pub high: bool,
    pub layout: Layout,
    /// A superframe is a run of frames that share one block of bytes.
    pub superframe_bytes: usize,
    pub superframe_frames: usize,
}

impl Format {
    pub fn parse(config: [u8; 4]) -> Result<Format, Error> {
        let word = u32::from_be_bytes(config);
        let field = |from: u32, bits: u32| word >> (32 - from - bits) & ((1 << bits) - 1);
        if field(0, 8) != 0xfe || field(15, 1) != 0 {
            return Err(Error::NotAtrac9);
        }
        let (rate, high) = match field(8, 4) {
            6 => (44_100, false),
            7 => (48_000, false),
            8 => (44_100, true),
            9 => (48_000, true),
            _ => return Err(Error::Unsupported),
        };
        let layout = match field(12, 3) {
            0 => Layout::Mono,
            1 => Layout::TwoMonos,
            2 => Layout::Stereo,
            _ => return Err(Error::Unsupported),
        };
        let frames = 1 << field(27, 2);
        Ok(Format {
            rate,
            high,
            layout,
            superframe_bytes: (field(16, 11) as usize + 1) * frames,
            superframe_frames: frames,
        })
    }

    /// How many samples of one channel a frame holds.
    pub fn frame_samples(&self) -> usize {
        if self.high { 64 } else { 256 }
    }

    pub fn superframe_samples(&self) -> usize {
        self.frame_samples() * self.superframe_frames
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_layout() {
        // 48 kHz, stereo, 4 frames of 192 bytes.
        let word: u32 = 0xfe << 24 | 7 << 20 | 2 << 17 | 191 << 5 | 2 << 3;
        let f = Format::parse(word.to_be_bytes()).unwrap();
        assert_eq!((f.rate, f.high, f.layout), (48_000, false, Layout::Stereo));
        assert_eq!((f.superframe_bytes, f.superframe_frames), (768, 4));
        assert_eq!(f.superframe_samples(), 1024);
    }

    #[test]
    fn turns_down_what_it_cannot_play() {
        let with = |rate: u32, layout: u32, check: u32| {
            Format::parse((0xfe << 24 | rate << 20 | layout << 17 | check << 16).to_be_bytes())
        };
        assert!(with(7, 0, 0).is_ok());
        assert_eq!(with(5, 0, 0), Err(Error::Unsupported));
        assert_eq!(with(12, 0, 0), Err(Error::Unsupported));
        assert_eq!(with(7, 3, 0), Err(Error::Unsupported));
        assert_eq!(with(7, 0, 1), Err(Error::NotAtrac9));
        assert_eq!(Format::parse([0; 4]), Err(Error::NotAtrac9));
    }
}
