//! One block of a frame: a single channel, or two that are stored together.

use super::Error;
use super::bits::Bits;
use super::extension::{self, Extension};
use super::huffman::Books;
use super::scale::{self, Known, Scales, loudness};
use super::spectrum::{self, Gradient, span};
use super::transform::{self, Frame};

/// How many units a sound of so many bands has.
const UNITS: [usize; 19] = [
    0, 4, 8, 10, 12, 13, 14, 15, 16, 18, 20, 21, 22, 23, 24, 25, 26, 28, 30,
];

/// How much of the spectrum is there. A frame may leave it as it was in the last one.
#[derive(Clone, Copy, Default)]
struct Bands {
    /// Units whose values were stored.
    units: usize,
    /// From this unit on, both sides share one spectrum.
    apart: usize,
    /// Units with a scale factor: more than `units` if the treble is made up.
    scaled: usize,
    extended: bool,
}

impl Bands {
    fn read(bits: &mut Bits, high: bool, stereo: bool) -> Result<Bands, Error> {
        let (least, most, most_scaled) = if high { (1, 8, 16) } else { (3, 18, 18) };
        let mut band = |lowest: usize, highest: usize| {
            let band = bits.read(4) as usize + least;
            let fits = (lowest..=highest).contains(&band);
            fits.then_some(band).ok_or(Error::Damaged)
        };
        let stored = band(least, most)?;
        let apart = if stereo { band(least, stored)? } else { stored };
        let extended = bits.flag();
        let scaled = if extended {
            let top = bits.read(4) as usize + least;
            if !(stored..=most_scaled).contains(&top) {
                return Err(Error::Damaged);
            }
            top
        } else {
            stored
        };
        Ok(Bands {
            units: UNITS[stored],
            apart: UNITS[apart],
            scaled: UNITS[scaled],
            extended,
        })
    }
}

/// What the sides share, for each unit from `Bands::apart` on.
#[derive(Default)]
struct Sharing {
    /// The second side has the values, the first one borrows them.
    second_leads: bool,
    /// One bit for each unit: the borrower takes them upside down.
    inverted: u32,
}

impl Sharing {
    fn read(bits: &mut Bits, bands: &Bands) -> Sharing {
        let second_leads = bits.flag();
        let mut inverted = 0;
        if bits.flag() {
            for unit in bands.apart..bands.units {
                inverted |= bits.read(1) << unit;
            }
        }
        Sharing {
            second_leads,
            inverted,
        }
    }

    fn apply(&self, bands: &Bands, first: &mut Frame, second: &mut Frame) {
        let (from, to) = if self.second_leads {
            (second, first)
        } else {
            (first, second)
        };
        for unit in bands.apart..bands.units {
            let sign = if self.inverted >> unit & 1 == 1 {
                -1.0
            } else {
                1.0
            };
            for (to, from) in to[span(unit, unit + 1)]
                .iter_mut()
                .zip(&from[span(unit, unit + 1)])
            {
                *to = from * sign;
            }
        }
    }
}

struct Channel {
    scales: Scales,
    spectrum: Frame,
    extension: Extension,
    overlap: Frame,
    wave: Frame,
}

impl Channel {
    fn new() -> Channel {
        Channel {
            scales: [0; 31],
            spectrum: [0.0; 256],
            extension: Extension::default(),
            overlap: [0.0; 256],
            wave: [0.0; 256],
        }
    }

    /// The last steps, which each side takes by itself.
    fn sound(&mut self, high: bool, bands: &Bands, extend: bool) {
        for (unit, &scale) in self.scales.iter().enumerate().take(bands.units) {
            for v in &mut self.spectrum[span(unit, unit + 1)] {
                *v *= loudness(scale);
            }
        }
        if extend {
            self.extension
                .apply(bands.units, &self.scales, &mut self.spectrum);
        }
        transform::inverse(high, &self.spectrum, &mut self.overlap, &mut self.wave);
    }
}

pub struct Block {
    high: bool,
    first: Channel,
    second: Option<Channel>,
    bands: Bands,
}

impl Block {
    pub fn new(high: bool, stereo: bool) -> Block {
        Block {
            high,
            first: Channel::new(),
            second: stereo.then(Channel::new),
            bands: Bands::default(),
        }
    }

    /// The samples of the last frame. A single channel gives both sides.
    pub fn sides(&self) -> (&Frame, &Frame) {
        let second = self.second.as_ref().unwrap_or(&self.first);
        (&self.first.wave, &second.wave)
    }

    /// Decodes the next frame. `opens` says that it is the first of its superframe.
    pub fn decode(&mut self, bits: &mut Bits, books: &Books, opens: bool) -> Result<(), Error> {
        let afresh = !bits.flag();
        let same_bands = bits.flag();
        if afresh && (same_bands || !opens) {
            return Err(Error::Damaged);
        }
        let scaled_before = self.bands.scaled;
        if !same_bands {
            self.bands = Bands::read(bits, self.high, self.second.is_some())?;
        }
        let bands = self.bands;
        let gradient = Gradient::read(bits, bands.units)?;
        let sharing = match self.second {
            Some(_) => Sharing::read(bits, &bands),
            None => Sharing::default(),
        };
        let second = self.second.as_mut().map(|c| &mut c.extension);
        let extend = extension::read(
            bits,
            bands.extended,
            bands.units,
            &mut self.first.extension,
            second,
        )?;

        let mut unpack = |channel: &mut Channel, beside: Option<&[i32]>, leads: bool| {
            let known = Known {
                before: if afresh {
                    None
                } else {
                    channel.scales.get(..scaled_before)
                },
                beside,
            };
            let coded = if leads { bands.units } else { bands.apart };
            channel.scales = scale::read(bits, books, bands.scaled, known)?;
            channel.spectrum = spectrum::read(
                bits,
                books,
                self.high,
                &gradient,
                &channel.scales,
                (coded, bands.units),
            )?;
            Ok(())
        };
        unpack(&mut self.first, None, !sharing.second_leads)?;
        if let Some(second) = &mut self.second {
            unpack(
                second,
                self.first.scales.get(..bands.scaled),
                sharing.second_leads,
            )?;
            sharing.apply(&bands, &mut self.first.spectrum, &mut second.spectrum);
            second.sound(self.high, &bands, extend);
        }
        self.first.sound(self.high, &bands, extend);
        bits.align();
        if bits.overrun() {
            Err(Error::Damaged)
        } else {
            Ok(())
        }
    }
}
