//! Decodes ATRAC9, the sound format of a game's `snd0.at9`, for sounds of one or two
//! channels.
//!
//! A port of LibAtrac9, Copyright (c) 2018 Alex Barney, under the MIT licence (see
//! `LICENSE-LibAtrac9.txt`). Files come from anywhere, so whatever is in them, this
//! module answers with a sound or an error and never panics.

mod bits;
mod block;
mod codebooks;
mod extension;
mod format;
mod huffman;
mod riff;
mod scale;
mod spectrum;
mod transform;

use bits::Bits;
use block::Block;
use format::{Format, Layout};
use huffman::Books;
use riff::Wave;

#[derive(Clone, Debug, PartialEq)]
pub struct Sound {
    /// Frames a second: 44100 or 48000.
    pub rate: u32,
    /// Left and right. A sound of one channel has it on both sides.
    pub frames: Vec<[i16; 2]>,
    /// First and one-past-last frame of the loop. There is none if the file has none,
    /// or if its end was not decoded.
    pub looping: Option<(usize, usize)>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    NotAtrac9,
    /// More than two channels, or a rate other than 44100 or 48000.
    Unsupported,
    /// Broken within its first second.
    Damaged,
    /// There is nothing to be heard in it.
    Empty,
    TooLarge,
    /// `go_on` said no.
    GivenUp,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str(match self {
            Error::NotAtrac9 => "not an ATRAC9 file",
            Error::Unsupported => "an ATRAC9 file of a kind that is not supported",
            Error::Damaged => "a damaged ATRAC9 file",
            Error::Empty => "an ATRAC9 file without any sound",
            Error::TooLarge => "too large for the memory",
            Error::GivenUp => "given up",
        })
    }
}

impl std::error::Error for Error {}

/// Decodes a RIFF/WAVE file with ATRAC9 in it, up to `max_frames` frames, which is
/// also what bounds the memory it takes: four bytes for each.
///
/// `go_on` is asked before each superframe (at most 47 milliseconds of sound) and ends
/// the work by saying no. A file that turns out to be damaged after a second or more gives
/// what comes before the damage.
pub fn decode(file: &[u8], max_frames: usize, go_on: &dyn Fn() -> bool) -> Result<Sound, Error> {
    let wave = Wave::parse(file)?;
    if !(1..=2).contains(&wave.channels) || !matches!(wave.rate, 44_100 | 48_000) {
        return Err(Error::Unsupported);
    }
    let format = Format::parse(wave.config)?;
    if (format.rate, format.layout.channels()) != (wave.rate, wave.channels) {
        return Err(Error::NotAtrac9);
    }

    let superframes = wave.data.chunks_exact(format.superframe_bytes);
    let there =
        (superframes.len() * format.superframe_samples()).saturating_sub(wave.delay as usize);
    let length = wave.length.map_or(there, |n| there.min(n as usize));
    let wanted = length.min(max_frames);
    let mut frames = Vec::new();
    frames
        .try_reserve_exact(wanted)
        .map_err(|_| Error::TooLarge)?;

    let mut decoder = Decoder::new(format);
    let mut silent = wave.delay as usize;
    for superframe in superframes {
        if frames.len() >= wanted {
            break;
        }
        if !go_on() {
            return Err(Error::GivenUp);
        }
        let sound = decoder.superframe(superframe, |frame| {
            let skipped = silent.min(frame.len());
            silent -= skipped;
            frames.extend(frame[skipped..].iter().take(wanted - frames.len()));
        });
        if sound.is_err() {
            if frames.len() < wanted.min(format.rate as usize) {
                return Err(Error::Damaged);
            }
            break;
        }
    }
    if frames.is_empty() {
        return Err(Error::Empty);
    }
    let looping = wave
        .looping
        .and_then(|ends| place(ends, wave.delay, length))
        .filter(|&(_, end)| end <= frames.len());
    Ok(Sound {
        rate: format.rate,
        frames,
        looping,
    })
}

/// Loop points count from the very first sample, the encoder's delay included, and name
/// the last sample of the loop, not the one after it. vgmstream reads them the same way,
/// down to the allowance for tools that name the one after it all the same.
fn place((first, last): (u32, u32), delay: u32, length: usize) -> Option<(usize, usize)> {
    let start = first.checked_sub(delay)? as usize;
    let last = last.checked_sub(delay)? as usize;
    let end = if last == length { last } else { last + 1 };
    (start < end && end <= length).then_some((start, end))
}

struct Decoder {
    format: Format,
    books: Books,
    /// One, or two for sides that know nothing of each other.
    blocks: Vec<Block>,
}

impl Decoder {
    fn new(format: Format) -> Decoder {
        let count = if format.layout == Layout::TwoMonos {
            2
        } else {
            1
        };
        let block = |_| Block::new(format.high, format.layout == Layout::Stereo);
        Decoder {
            format,
            books: Books::new(),
            blocks: (0..count).map(block).collect(),
        }
    }

    /// Hands on each frame of the superframe as it is done, up to the first damaged one.
    fn superframe(&mut self, bytes: &[u8], mut done: impl FnMut(&[[i16; 2]])) -> Result<(), Error> {
        let mut bits = Bits::new(bytes);
        for number in 0..self.format.superframe_frames {
            for block in &mut self.blocks {
                block.decode(&mut bits, &self.books, number == 0)?;
            }
            let (Some(first), Some(last)) = (self.blocks.first(), self.blocks.last()) else {
                return Err(Error::Damaged);
            };
            let (left, right) = (first.sides().0, last.sides().1);
            let mut frame = [[0; 2]; 256];
            for (out, (l, r)) in frame.iter_mut().zip(left.iter().zip(right)) {
                *out = [sample(*l), sample(*r)];
            }
            done(&frame[..self.format.frame_samples()]);
        }
        Ok(())
    }
}

/// Rounds to the nearest whole number, and halves up.
fn sample(v: f64) -> i16 {
    // Clamped first, so that rounding down needs no more than a comparison.
    let v = (v + 0.5).clamp(-32_768.0, 32_767.0);
    let whole = v as i32;
    (whole - i32::from(v < f64::from(whole))) as i16
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn samples_are_rounded_and_kept_in_range() {
        let pairs = [
            (0.5, 1),
            (0.49, 0),
            (-0.5, 0),
            (-0.51, -1),
            (-7.0, -7),
            (32_767.6, 32_767),
            (-32_768.6, -32_768),
            (1e300, 32_767),
            (f64::NEG_INFINITY, -32_768),
        ];
        for (v, want) in pairs {
            assert_eq!(sample(v), want, "{v}");
        }
        sample(f64::NAN);
    }

    #[test]
    fn loop_points_count_the_delay() {
        assert_eq!(place((256, 1255), 256, 1000), Some((0, 1000)));
        assert_eq!(place((300, 399), 256, 1000), Some((44, 144)));
        // A tool that named the sample after the last one.
        assert_eq!(place((256, 1256), 256, 1000), Some((0, 1000)));
        for wrong in [
            (0, 500),
            (300, 299),
            (256, 1257),
            (0, u32::MAX),
            (u32::MAX, 0),
        ] {
            assert_eq!(place(wrong, 256, 1000), None, "{wrong:?}");
        }
    }
}
