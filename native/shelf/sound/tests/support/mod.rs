//! Makes up ATRAC9 files: every field is valid, but the sound is random. There is no
//! free encoder, so this is what the decoder is tested with.
//!
//! It shares nothing with the decoder but the code tables. It uses whole numbers only,
//! so a seed gives the same file everywhere.

#![allow(dead_code)]

#[path = "../../src/at9/codebooks.rs"]
mod codebooks;

use std::array::from_fn;

/// Splitmix64.
#[derive(Clone)]
pub struct Rng(pub u64);

impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }
    /// From 0 up to `n`, not included.
    pub fn below(&mut self, n: usize) -> usize {
        (self.next() % n.max(1) as u64) as usize
    }
    /// Both ends included.
    pub fn between(&mut self, low: i32, high: i32) -> i32 {
        low + self.below((high - low + 1).max(1) as usize) as i32
    }
    pub fn chance(&mut self, percent: usize) -> bool {
        self.below(100) < percent
    }
}

#[derive(Clone, Default)]
struct Writer {
    bytes: Vec<u8>,
    at: usize,
}

impl Writer {
    fn put(&mut self, value: u32, bits: u32) {
        assert!(
            bits == 32 || value < 1 << bits,
            "{value} does not fit {bits} bits"
        );
        for i in (0..bits).rev() {
            if self.at % 8 == 0 {
                self.bytes.push(0);
            }
            *self.bytes.last_mut().unwrap() |= ((value >> i & 1) as u8) << (7 - self.at % 8);
            self.at += 1;
        }
    }
    fn align(&mut self) {
        self.at = self.bytes.len() * 8;
    }
}

/// The codes of one table: the code, its length and its symbol.
struct Codes {
    all: Vec<(u32, u32, u32)>,
    width: u32,
}

impl Codes {
    fn new(pairs: &[u8]) -> Codes {
        let width = pairs.iter().step_by(2).copied().max().unwrap_or(0).into();
        let mut place = 0u32;
        let all = pairs.chunks(2).map(|p| {
            let (length, symbol) = (u32::from(p[0]), u32::from(p[1]));
            let code = place >> (width - length);
            place += 1u32 << (width - length);
            (code, length, symbol)
        });
        Codes {
            all: all.collect(),
            width,
        }
    }
    fn put(&self, w: &mut Writer, symbol: u32) {
        let &(code, length, _) = self.all.iter().find(|c| c.2 == symbol).unwrap();
        w.put(code, length);
    }
    /// Any symbol: all alike, or the short codes more often, as in real sound.
    fn put_any(&self, w: &mut Writer, rng: &mut Rng, alike: bool) {
        let mut pick = rng.below(self.all.len());
        if !alike {
            let place = rng.below(1 << self.width) as u32;
            pick = self
                .all
                .partition_point(|c| c.0 << (self.width - c.1) <= place)
                - 1;
        }
        w.put(self.all[pick].0, self.all[pick].1);
    }
    fn symbols(&self) -> Vec<u32> {
        self.all.iter().map(|c| c.2).collect()
    }
}

struct Books {
    steps: Vec<Codes>,
    distances: Vec<Codes>,
    spectrum: Vec<Vec<Vec<Codes>>>,
}

impl Books {
    fn new() -> Books {
        let list = |books: &[&[u8]]| books.iter().map(|b| Codes::new(b)).collect();
        let sizes = |set: &[[&[u8]; 4]; 6]| set.iter().map(|s| list(s)).collect();
        Books {
            steps: list(&codebooks::STEPS),
            distances: list(&codebooks::DISTANCES),
            spectrum: codebooks::SPECTRUM.iter().map(sizes).collect(),
        }
    }
}

const BAND_UNITS: [usize; 19] = [
    0, 4, 8, 10, 12, 13, 14, 15, 16, 18, 20, 21, 22, 23, 24, 25, 26, 28, 30,
];
const CURVE: [i32; 48] = [
    1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 4, 4, 5, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 16, 18, 19, 20,
    21, 22, 23, 24, 25, 26, 26, 27, 27, 28, 28, 28, 29, 29, 29, 29, 30, 30, 30, 30,
];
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

fn width_of(unit: usize) -> usize {
    match unit {
        0..8 => 2,
        8..12 => 4,
        12..20 => 8,
        _ => 16,
    }
}

/// The widths of the values of band extension, and how many entries the reference has
/// memory for behind each: a value kept from another mode must stay below that.
fn values_of(mode: u32, units: usize) -> &'static [(u32, u32)] {
    match (mode, units) {
        (0, 16) => &[(5, 32), (4, 32), (3, 32), (3, 32)],
        (0, 18) => &[(4, 16), (4, 16), (3, 16), (4, 16)],
        (0, _) => &[(4, 32), (5, 32)],
        (2, 20) => &[(6, 64)],
        (2, _) => &[(6, 64), (6, 64)],
        (3, _) => &[(4, 16), (4, 16)],
        (4, _) => &[(3, 8)],
        _ => &[],
    }
}

/// What a stream is like: `rate` is the number of the sample rate (6 to 9), `layout`
/// the one of the channels (0 to 2), and a superframe has `1 << frames` frames.
#[derive(Clone, Copy, Debug)]
pub struct Kind {
    pub rate: u32,
    pub layout: u32,
    pub frames: u32,
}

impl Kind {
    pub fn any(rng: &mut Rng) -> Kind {
        Kind {
            rate: 6 + rng.below(4) as u32,
            layout: rng.below(3) as u32,
            frames: rng.below(4) as u32,
        }
    }
    pub fn hertz(self) -> u32 {
        if self.rate % 2 == 0 { 44_100 } else { 48_000 }
    }
    pub fn channels(self) -> u16 {
        if self.layout == 0 { 1 } else { 2 }
    }
    pub fn frame_samples(self) -> usize {
        if self.rate > 7 { 64 } else { 256 }
    }
}

#[derive(Clone, Default)]
struct Channel {
    scales: [i32; 31],
    mode: u32,
    values: [u32; 4],
}

#[derive(Clone, Default)]
struct Block {
    stereo: bool,
    units: usize,
    apart: usize,
    scaled: usize,
    extended: bool,
    channels: [Channel; 2],
}

/// How often each way of coding was used, by a name.
pub type Tally = std::collections::BTreeMap<String, u64>;

pub struct Encoder {
    pub kind: Kind,
    books: Books,
    blocks: Vec<Block>,
    pub tally: Tally,
}

/// A frame came out in a way the format does not allow. Another roll of the dice.
struct Again;

impl Encoder {
    pub fn new(kind: Kind) -> Encoder {
        let block = Block {
            stereo: kind.layout == 2,
            ..Block::default()
        };
        Encoder {
            kind,
            books: Books::new(),
            blocks: vec![block; if kind.layout == 1 { 2 } else { 1 }],
            tally: Tally::new(),
        }
    }

    /// One superframe, without the bytes that fill it up. `loudest` is the highest scale
    /// factor: from about 24 on, the random sound begins to clip.
    pub fn superframe(&mut self, rng: &mut Rng, loudest: i32) -> Vec<u8> {
        let mut w = Writer::default();
        for number in 0..1 << self.kind.frames {
            loop {
                let (mut blocks, mut out) = (self.blocks.clone(), w.clone());
                let mut tally = Tally::new();
                let done = blocks.iter_mut().try_for_each(|b| {
                    let mut maker = Maker {
                        books: &self.books,
                        high: self.kind.rate > 7,
                        loudest,
                        rng: &mut *rng,
                        w: &mut out,
                        tally: &mut tally,
                    };
                    maker.block(b, number == 0)
                });
                // The size of a superframe has a limit too.
                if done.is_ok() && out.bytes.len() <= 2048 * (number + 1) {
                    (self.blocks, w) = (blocks, out);
                    for (name, n) in tally {
                        *self.tally.entry(name).or_default() += n;
                    }
                    break;
                }
            }
        }
        w.bytes
    }

    /// The word in the file's header, for superframes with room for `bytes` bytes. Also
    /// gives the size they then have.
    pub fn config(&self, bytes: usize) -> ([u8; 4], usize) {
        let frame = bytes.div_ceil(1 << self.kind.frames).max(1);
        let Kind {
            rate,
            layout,
            frames,
        } = self.kind;
        let word = 0xfe << 24 | rate << 20 | layout << 17 | (frame as u32 - 1) << 5 | frames << 3;
        (word.to_be_bytes(), frame << frames)
    }

    /// Many superframes, filled up to the same size.
    pub fn stream(&mut self, rng: &mut Rng, count: usize, loudest: i32) -> ([u8; 4], Vec<Vec<u8>>) {
        let mut all: Vec<_> = (0..count).map(|_| self.superframe(rng, loudest)).collect();
        let (config, size) = self.config(all.iter().map(Vec::len).max().unwrap_or(1));
        // What fills them up means nothing, so it may be anything.
        for s in &mut all {
            s.resize_with(size, || rng.next() as u8);
        }
        (config, all)
    }
}

struct Maker<'a> {
    books: &'a Books,
    high: bool,
    loudest: i32,
    rng: &'a mut Rng,
    w: &'a mut Writer,
    tally: &'a mut Tally,
}

impl Maker<'_> {
    fn count(&mut self, name: String) {
        *self.tally.entry(name).or_default() += 1;
    }

    fn bit(&mut self, percent: usize) -> bool {
        let yes = self.rng.chance(percent);
        self.w.put(yes.into(), 1);
        yes
    }

    fn block(&mut self, b: &mut Block, first: bool) -> Result<(), Again> {
        self.w.put((!first).into(), 1);
        let same = !first && self.rng.chance(40);
        self.w.put(same.into(), 1);
        let scaled_before = b.scaled;
        if !same {
            self.bands(b);
        }

        let centre = self.rng.between(3, self.loudest);
        let (gradient, mode, favoured) = self.gradient(b.units, centre);
        let mut leads = 0;
        if b.stereo {
            leads = usize::from(self.bit(50));
            if self.bit(50) {
                for _ in b.apart..b.units {
                    self.bit(50);
                }
            }
        }
        self.extension(b);

        for side in 0..if b.stereo { 2 } else { 1 } {
            let beside = (side == 1).then(|| b.channels[0].scales);
            let before = (!first).then_some((b.channels[side].scales, scaled_before));
            let scales = self.scales(b.scaled, centre, before, beside)?;
            b.channels[side].scales = scales;
            let coded = if side == leads { b.units } else { b.apart };
            self.spectrum(&scales, b.units, coded, &gradient, mode, favoured)?;
        }
        self.w.align();
        Ok(())
    }

    fn bands(&mut self, b: &mut Block) {
        let (least, most, top) = if self.high { (1, 8, 16) } else { (3, 18, 18) };
        // Band extension goes with 5 to 10 bands only.
        b.extended = self.rng.chance(50);
        let band = if b.extended {
            self.rng.between(5, most.min(10))
        } else {
            self.rng.between(least, most)
        };
        let put = |w: &mut Writer, band: i32| {
            w.put((band - least) as u32, 4);
            BAND_UNITS[band as usize]
        };
        b.units = put(self.w, band);
        b.apart = b.units;
        if b.stereo {
            let apart = self.rng.between(least, band);
            b.apart = put(self.w, if self.rng.chance(25) { band } else { apart });
        }
        self.w.put(b.extended.into(), 1);
        b.scaled = b.units;
        if b.extended {
            b.scaled = put(self.w, self.rng.between(band, top));
        }
    }

    fn gradient(&mut self, units: usize, centre: i32) -> ([i32; 31], u32, usize) {
        let mode = self.rng.below(4) as u32;
        let near = |rng: &mut Rng| {
            let level = if rng.chance(25) {
                rng.between(0, 31)
            } else {
                centre - rng.between(-3, 12)
            };
            level.clamp(0, 31)
        };
        self.w.put(mode, 2);
        let (start, end, low, high);
        if mode == 0 {
            end = self.rng.between(1, 31);
            start = self.rng.between(0, end);
            (low, high) = (near(self.rng), near(self.rng));
            self.w.put(start as u32, 6);
            self.w.put(end as u32 - 1, 6);
            self.w.put(low as u32, 5);
            self.w.put(high as u32, 5);
        } else {
            (end, high) = (31, 31);
            start = self.rng.between(0, 31);
            low = near(self.rng);
            self.w.put(start as u32, 5);
            self.w.put(low as u32, 5);
        }
        let favoured = self.rng.below(units.min(15) + 1);
        self.w.put(favoured as u32, 4);
        let line = from_fn(|unit| {
            let unit = unit as i32;
            if unit >= end {
                high
            } else if unit < start || low == high {
                low
            } else {
                let along = CURVE[((unit - start) * 48 / (end - start)) as usize];
                if low < high {
                    low + 1 + along * (high - low - 1) / 31
                } else {
                    low - 1 - along * (low - high - 1) / 31
                }
            }
        });
        (line, mode, favoured)
    }

    fn extension(&mut self, b: &mut Block) {
        if !b.extended {
            if self.bit(20) {
                self.w.put(self.rng.below(4) as u32, 2);
                let size = self.rng.below(32) as u32;
                self.w.put(size, 5);
                (0..size).for_each(|_| _ = self.bit(50));
            }
            return;
        }
        let sides = if b.stereo { 2 } else { 1 };
        let modes: [u32; 2] = from_fn(|_| self.rng.below(4) as u32);
        // With few units there is just one mode, whatever these bits say.
        let real = modes.map(|mode| if b.units < 16 { 4 } else { mode });
        if b.stereo {
            self.w.put(modes[1], 2);
            b.channels[1].mode = real[1];
        } else {
            self.bit(50);
        }
        if !self.bit(85) {
            return;
        }
        self.w.put(modes[0], 2);
        b.channels[0].mode = real[0];

        let fits = |c: &Channel| {
            // The reference has 0 where a table is shorter than the memory it is in.
            let look = |i: usize| match (c.mode, b.units) {
                (0, 16 | 18) => values_of(c.mode, b.units)
                    .get(i)
                    .is_none_or(|v| c.values[i] < v.1),
                (0, _) => i > 1 || c.values[i] < 32,
                (1, _) => true,
                _ => values_of(c.mode, b.units)
                    .get(i)
                    .is_none_or(|v| c.values[i] < v.1),
            };
            (0..4).all(look)
        };
        if self.rng.chance(25) && b.channels[..sides].iter().all(fits) {
            self.w.put(0, 5);
            self.count("extension: old values".into());
            return;
        }
        let needed: u32 = b.channels[..sides]
            .iter()
            .flat_map(|c| values_of(c.mode, b.units))
            .map(|v| v.0)
            .sum();
        // More may be claimed than is used, but nobody steps over the rest.
        self.w
            .put(self.rng.between(needed.max(1) as i32, 31) as u32, 5);
        for c in &mut b.channels[..sides] {
            for (value, &(bits, _)) in c.values.iter_mut().zip(values_of(c.mode, b.units)) {
                *value = self.rng.below(1 << bits) as u32;
                self.w.put(*value, bits);
            }
        }
    }

    /// A scale factor from `low` to `high`, if it can be, not far from the last one.
    fn pick(&mut self, low: i32, high: i32, last: i32, rough: bool) -> Result<i32, Again> {
        let (low, high) = (low.max(0), high.min(31));
        if low > high {
            return Err(Again);
        }
        let near = match self.rng.below(12) {
            _ if rough => self.rng.between(0, self.loudest),
            0 => last + self.rng.between(3, 7),
            1 => last - self.rng.between(3, 7),
            _ => last + self.rng.between(-1, 1),
        };
        Ok(near.min(self.loudest).clamp(low, high))
    }

    fn scales(
        &mut self,
        count: usize,
        centre: i32,
        before: Option<([i32; 31], usize)>,
        beside: Option<[i32; 31]>,
    ) -> Result<[i32; 31], Again> {
        // The four ways of the first side, and those of the second.
        let way = self.rng.below(4);
        let side = usize::from(beside.is_some());
        self.w.put(way as u32, 2);
        let rough = self.rng.chance(20);
        let beside = beside.map(|b| (b, count));
        let mut new = [0; 31];
        let name = match (way, side) {
            (0, _) => {
                let (shape, base) = (self.rng.below(8), self.rng.between(0, 31));
                let size = 3 + self.rng.below(4) as u32;
                self.w.put(shape as u32, 3);
                self.w.put(base as u32, 5);
                self.w.put(size - 3, 2);
                let floor = SHAPES[shape].map(|less| base - less);
                self.steps(&mut new[..count], &floor, size, centre, rough)?;
                format!("shape {shape}, {size} bits")
            }
            (1, 0) => {
                let size = 2 + self.rng.below(4) as u32;
                let most = 31 - ((1 << size) - 1);
                let floor = if size < 5 {
                    self.rng.between(0, most + 8).min(31)
                } else {
                    0
                };
                self.w.put(size - 2, 2);
                if size < 5 {
                    self.w.put(floor as u32, 5);
                }
                let mut last = centre;
                for s in &mut new[..count] {
                    last = self.pick(floor, floor + (1 << size) - 1, last, rough)?;
                    self.w.put((last - floor) as u32, size);
                    *s = last;
                }
                format!("plain, {size} bits")
            }
            (1, _) => self.near(&mut new[..count], beside.ok_or(Again)?, centre)?,
            (2, 0) | (3, 1) => self.near(&mut new[..count], before.ok_or(Again)?, centre)?,
            _ => {
                let (known, there) = if side == 1 { beside } else { before }.ok_or(Again)?;
                let base = self.rng.between(-16, 15);
                let size = 1 + self.rng.below(4) as u32;
                self.w.put((base + 16) as u32, 5);
                self.w.put(size - 1, 2);
                let floor = from_fn(|i| base + known[i]);
                let told = count.min(there);
                self.steps(&mut new[..told], &floor, size, centre, rough)?;
                self.rest(&mut new[told..count], centre);
                format!("shifted, {size} bits, rest {}", told < count)
            }
        };
        self.count(format!("scale factors: side {side}, way {way}, {name}"));
        Ok(new)
    }

    fn steps(
        &mut self,
        new: &mut [i32],
        floor: &[i32; 30],
        size: u32,
        centre: i32,
        rough: bool,
    ) -> Result<(), Again> {
        let books = self.books;
        let (mut last, mut above) = (centre, 0);
        for (i, s) in new.iter_mut().enumerate() {
            last = self.pick(floor[i], floor[i] + (1 << size) - 1, last, rough)?;
            let value = (last - floor[i]) as u32;
            if i == 0 {
                self.w.put(value, size);
            } else {
                let step = value.wrapping_sub(above) & ((1 << size) - 1);
                books.steps[size as usize - 1].put(self.w, step);
            }
            (*s, above) = (last, value);
        }
        Ok(())
    }

    fn near(
        &mut self,
        new: &mut [i32],
        known: ([i32; 31], usize),
        centre: i32,
    ) -> Result<String, Again> {
        let size = 2 + self.rng.below(4) as u32;
        self.w.put(size - 2, 2);
        let books = self.books;
        let codes = &books.distances[size as usize - 2];
        let symbols = codes.symbols();
        let told = new.len().min(known.1);
        for (s, known) in new[..told].iter_mut().zip(known.0) {
            let symbol = symbols[self.rng.below(symbols.len())];
            let distance = if symbol >> (size - 1) == 1 {
                symbol as i32 - (1 << size)
            } else {
                symbol as i32
            };
            // Down where it would get too loud. Zero always has a code.
            let sum = (known + distance).rem_euclid(32);
            let symbol = if sum > self.loudest { 0 } else { symbol };
            *s = if sum > self.loudest { known } else { sum };
            codes.put(self.w, symbol);
        }
        let rest = told < new.len();
        self.rest(&mut new[told..], centre);
        Ok(format!("near, {size} bits, rest {rest}"))
    }

    /// Units that were not there before come plain.
    fn rest(&mut self, new: &mut [i32], centre: i32) {
        for s in new {
            *s = (centre + self.rng.between(-3, 3)).clamp(0, self.loudest);
            self.w.put(*s as u32, 5);
        }
    }

    fn spectrum(
        &mut self,
        scales: &[i32; 31],
        units: usize,
        coded: usize,
        gradient: &[i32; 31],
        mode: u32,
        favoured: usize,
    ) -> Result<(), Again> {
        let mut mask = [0; 31];
        for i in 1..units {
            match scales[i] - scales[i - 1] {
                rise @ 2.. => mask[i] += (rise - 1).min(5),
                fall @ ..=-2 => mask[i - 1] += (-fall - 1).min(5),
                _ => {}
            }
        }
        let bits: [i32; 30] = from_fn(|i| {
            let plain = scales[i] - gradient[i];
            let masked = plain + mask[i];
            let bits = match mode {
                0 => plain,
                1 => masked / 2,
                2 => masked * 3 / 8,
                _ => masked / 4,
            };
            bits.max(1) + i32::from(i < favoured)
        });
        if bits[..coded].iter().any(|&b| b > 30) {
            return Err(Again);
        }
        let books = self.books;
        let alike = self.rng.chance(50);
        for (unit, &bits) in bits[..coded].iter().enumerate() {
            let size = bits.min(15) as u32 + 1;
            let width = width_of(unit);
            if self.high || size > 7 {
                for _ in 0..width {
                    self.w.put(self.rng.next() as u32 & ((1 << size) - 1), size);
                }
                self.count(format!("values: raw, {size} bits"));
                continue;
            }
            let out = usize::from(stands_out(scales, unit, coded));
            let kind = width.ilog2() as usize - 1;
            let together =
                [[2, 4, 4, 4], [2; 4], [2; 4], [1; 4], [1; 4], [1; 4]][size as usize - 2][kind];
            for _ in 0..width / together {
                books.spectrum[out][size as usize - 2][kind].put_any(self.w, self.rng, alike);
            }
            self.count(format!("values: set {out}, {size} bits, width {width}"));
        }
        for (unit, &bits) in bits[..coded].iter().enumerate() {
            if bits > 15 {
                let size = bits as u32 - 14;
                for _ in 0..width_of(unit) {
                    self.w.put(self.rng.next() as u32 & ((1 << size) - 1), size);
                }
                self.count(format!("values: fine, {size:2} bits"));
            }
        }
        Ok(())
    }
}

/// Whether the second set of code tables is used for a unit.
fn stands_out(scales: &[i32; 31], unit: usize, coded: usize) -> bool {
    let next = if unit + 1 == coded { unit } else { unit + 1 };
    let (up, down) = match unit {
        0 => return false,
        _ => (scales[unit] - scales[unit - 1], scales[unit] - scales[next]),
    };
    let average = (scales[..12].iter().sum::<i32>() + 6) / 12;
    let bar = if width_of(unit) == 16 {
        average - 1
    } else {
        average
    };
    match unit {
        0..8 => false,
        _ if up.max(down) >= 3 || up + down >= 3 => true,
        8..12 => false,
        _ => up.max(down) >= 2 && scales[unit] >= bar,
    }
}

/// What stands around the sound in the file.
#[derive(Clone, Copy, Default)]
pub struct Around {
    /// The length of the sound and the encoder's delay.
    pub fact: Option<(u32, u32)>,
    /// The loop's first and last sample.
    pub looping: Option<(u32, u32)>,
}

pub fn wave(kind: Kind, config: [u8; 4], data: &[u8], around: Around) -> Vec<u8> {
    let words = |w: &[u32]| -> Vec<u8> { w.iter().flat_map(|v| v.to_le_bytes()).collect() };
    let mut format = vec![0xfe, 0xff];
    format.extend(kind.channels().to_le_bytes());
    format.extend(words(&[
        kind.hertz(),
        24_000,
        0,
        34,
        u32::from(kind.channels()) + 2,
    ]));
    format.extend([
        0xd2, 0x42, 0xe1, 0x47, 0xba, 0x36, 0x8d, 0x4d, 0x88, 0xfc, 0x61, 0x65, 0x4f, 0x8c, 0x83,
        0x6c,
    ]);
    format.extend(words(&[1]));
    format.extend(config);
    format.extend(words(&[0]));

    let mut out = b"RIFF\0\0\0\0WAVE".to_vec();
    let mut chunk = |name: &[u8; 4], body: &[u8]| {
        out.extend(name);
        out.extend((body.len() as u32).to_le_bytes());
        out.extend(body);
        out.resize(out.len().next_multiple_of(2), 0);
    };
    chunk(b"fmt ", &format);
    if let Some((length, delay)) = around.fact {
        chunk(b"fact", &words(&[length, delay, delay]));
    }
    if let Some((first, last)) = around.looping {
        chunk(
            b"smpl",
            &words(&[0, 0, 0, 60, 0, 0, 0, 1, 0, 0, 0, first, last, 0, 0]),
        );
    }
    chunk(b"data", data);
    let size = out.len() as u32 - 8;
    out[4..8].copy_from_slice(&size.to_le_bytes());
    out
}

/// FNV-1a over the samples as they would stand in a file.
pub fn checksum(frames: &[[i16; 2]]) -> u64 {
    let bytes = frames.as_flattened().iter().flat_map(|s| s.to_le_bytes());
    bytes.fold(0xcbf2_9ce4_8422_2325, |sum, b| {
        (sum ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3)
    })
}
