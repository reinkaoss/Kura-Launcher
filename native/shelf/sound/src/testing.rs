//! Makes the files the tests read. The container is laid out from the
//! descriptions of the format and shares nothing with the code that reads it.

use crate::hevag::{FRAME, PREDICTORS, SAMPLES};

/// A small random number generator (SplitMix64): the same numbers in every run.
pub struct Dice(pub u64);

impl Dice {
    pub fn roll(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    pub fn below(&mut self, limit: usize) -> usize {
        (self.roll() % limit as u64) as usize
    }
}

/// One attribute of an element, by its type in the container.
pub enum Value<'a> {
    Int(i32),
    Float(f32),
    Text(&'a str),
    Ints(&'a [i32]),
    File(&'a [u8]),
    Id(&'a str),
}

pub struct Element<'a> {
    pub name: &'a str,
    pub attributes: Vec<(&'a str, Value<'a>)>,
    pub children: Vec<Element<'a>>,
}

pub fn el<'a>(
    name: &'a str,
    attributes: Vec<(&'a str, Value<'a>)>,
    children: Vec<Element<'a>>,
) -> Element<'a> {
    Element {
        name,
        attributes,
        children,
    }
}

#[derive(Default)]
struct Builder {
    tree: Vec<u8>,
    ids: Vec<u8>,
    strings: Vec<u8>,
    ints: Vec<u8>,
    files: Vec<u8>,
}

const NONE: u32 = u32::MAX;

fn put(to: &mut Vec<u8>, word: u32) {
    to.extend(word.to_le_bytes());
}

fn align(to: &mut Vec<u8>, step: usize) {
    to.resize(to.len().next_multiple_of(step), 0);
}

impl Builder {
    /// Every text is stored once.
    fn text(&mut self, text: &str) -> u32 {
        let record = [text.as_bytes(), b"\0"].concat();
        // Only a match at the start of a text counts.
        let mut at = 0;
        for known in self.strings.split_inclusive(|b| *b == 0) {
            if known == record {
                return at;
            }
            at += known.len() as u32;
        }
        self.strings.extend(record);
        at
    }

    /// The element, then its children, each linked to its neighbours by offset.
    fn element(&mut self, element: &Element, parent: u32, previous: u32) -> u32 {
        let at = self.tree.len();
        let name = self.text(element.name);
        put(&mut self.tree, name);
        put(&mut self.tree, element.attributes.len() as u32);
        put(&mut self.tree, parent);
        put(&mut self.tree, previous);
        for _ in 0..3 {
            put(&mut self.tree, NONE);
        }
        for (name, value) in &element.attributes {
            let name = self.text(name);
            let (kind, first, second) = self.value(at as u32, value);
            for word in [name, kind, first, second] {
                put(&mut self.tree, word);
            }
        }
        let mut last = NONE;
        for child in &element.children {
            let next = self.element(child, at as u32, last);
            let link = if last == NONE {
                at + 20
            } else {
                last as usize + 16
            };
            self.tree[link..link + 4].copy_from_slice(&next.to_le_bytes());
            last = next;
        }
        self.tree[at + 24..at + 28].copy_from_slice(&last.to_le_bytes());
        at as u32
    }

    fn value(&mut self, element: u32, value: &Value) -> (u32, u32, u32) {
        match value {
            Value::Int(v) => (1, *v as u32, 0),
            Value::Float(v) => (2, v.to_bits(), 0),
            Value::Text(v) => (3, self.text(v), v.len() as u32),
            Value::Ints(v) => {
                let at = self.ints.len() / 4;
                v.iter().for_each(|v| put(&mut self.ints, *v as u32));
                (6, at as u32, v.len() as u32)
            }
            Value::File(v) => {
                let at = self.files.len();
                self.files.extend(*v);
                align(&mut self.files, 16);
                (8, at as u32, v.len() as u32)
            }
            Value::Id(v) => {
                let at = self.ids.len();
                put(&mut self.ids, element);
                self.ids.extend(v.as_bytes());
                self.ids.push(0);
                align(&mut self.ids, 4);
                (9, at as u32, 0)
            }
        }
    }
}

pub fn container(root: &Element) -> Vec<u8> {
    let mut parts = Builder::default();
    parts.element(root, NONE, NONE);
    let tables = [
        &parts.tree,
        &parts.ids,
        &vec![],
        &parts.strings,
        &vec![0; 2],
        &vec![],
        &parts.ints,
        &vec![],
        &parts.files,
    ];
    let mut out = [b"RCOF".to_vec(), 0x110u32.to_le_bytes().to_vec()].concat();
    let mut at = 0x50;
    for table in tables {
        put(&mut out, at);
        put(&mut out, table.len() as u32);
        at += table.len().next_multiple_of(16) as u32;
    }
    for table in tables {
        out.extend(table);
        align(&mut out, 16);
    }
    out
}

/// Encodes one channel, each frame with the predictor and shift that come closest.
/// Also gives the samples a decoder must make of it.
pub fn encode(pcm: &[i16]) -> (Vec<[u8; FRAME]>, Vec<i16>) {
    let mut past = [0; 4];
    let (mut frames, mut heard) = (vec![], vec![]);
    for wanted in pcm.chunks(SAMPLES) {
        let mut best: Option<Attempt> = None;
        for index in 0..PREDICTORS.len() {
            for shift in 0..=12 {
                let limit = best.as_ref().map_or(u64::MAX, |best| best.error);
                best = quantise(wanted, past, index, shift, limit).or(best);
            }
        }
        let best = best.expect("some predictor is the closest");
        frames.push(best.frame);
        heard.extend(best.heard);
        past = best.past;
    }
    (frames, heard)
}

/// A frame, how far it is from what was wanted, and what it leaves behind.
struct Attempt {
    error: u64,
    frame: [u8; FRAME],
    heard: [i16; SAMPLES],
    past: [i32; 4],
}

/// The frame with this predictor and shift, if its error is below `limit`.
fn quantise(
    wanted: &[i16],
    mut past: [i32; 4],
    index: usize,
    shift: u32,
    limit: u64,
) -> Option<Attempt> {
    let mut frame = [0; FRAME];
    frame[0] = (index as u8) << 4 | shift as u8;
    frame[1] = index as u8 & 0xF0;
    let [a, b, c, d] = PREDICTORS[index];
    let mut heard = [0; SAMPLES];
    let mut error = 0;
    for i in 0..SAMPLES {
        let target = i32::from(wanted.get(i).copied().unwrap_or(0));
        let [p, q, r, s] = past.map(|v| v as f32);
        let guess = (p * a + q * b + r * c + s * d) as i32;
        let step = 4096.0 / f64::from(1 << shift);
        let code = (f64::from(target - guess) / step).round().clamp(-8.0, 7.0) as i32;
        let sample = guess + ((code * 4096) >> shift);
        error += i64::from(sample - target).pow(2) as u64;
        if error >= limit {
            return None;
        }
        frame[2 + i / 2] |= (code as u8 & 15) << (4 * (i % 2));
        heard[i] = sample.clamp(-32768, 32767) as i16;
        past = [sample, past[0], past[1], past[2]];
    }
    Some(Attempt {
        error,
        frame,
        heard,
        past,
    })
}

/// A clip laid out as the console's are: a silent frame a channel, the sound, its
/// last frames flagged 1, then the closing frames.
pub fn clip(name: &str, rate: u32, channels: &[Vec<[u8; FRAME]>]) -> Vec<u8> {
    let count = channels[0].len();
    let mut data = vec![0; FRAME * channels.len()];
    for i in 0..count {
        for channel in channels {
            let mut frame = channel[i];
            frame[1] |= u8::from(i + 1 == count);
            data.extend(frame);
        }
    }
    for _ in channels {
        data.extend([0, 7]);
        data.extend([0x77; 14]);
    }
    header(name, rate, channels.len() as u8, data)
}

pub fn header(name: &str, rate: u32, channels: u8, data: Vec<u8>) -> Vec<u8> {
    let mut out = b"VAGp".to_vec();
    for word in [0x0002_0001, 0, data.len() as u32, rate] {
        out.extend(word.to_be_bytes());
    }
    out.extend([0; 10]);
    out.extend([channels, 0]);
    out.extend(name.bytes().chain([0; 16]).take(16));
    out.extend(data);
    out
}

/// A container shaped like the console's: pictures, texts that are packed, then
/// the sounds, each with its attributes in one of the orders they can come in.
pub fn console(sounds: &[(&str, Vec<u8>)]) -> Vec<u8> {
    let sounds = sounds.iter().enumerate().map(|(i, (id, clip))| {
        let mut attributes = vec![
            ("id", Value::Id(id)),
            ("src", Value::File(clip)),
            ("type", Value::Text("sound/vag")),
        ];
        attributes.rotate_left(i % 3);
        el("sounddata", attributes, vec![])
    });
    let picture = |id| {
        let attributes = vec![
            ("type", Value::Text("texture/png")),
            ("id", Value::Id(id)),
            ("src", Value::File(b"a picture")),
            ("margin", Value::Ints(&[1, 2, 3, 4])),
            ("src_4k", Value::File(b"a large picture")),
        ];
        el("texture", attributes, vec![])
    };
    let texts = vec![
        ("id", Value::Id("en-GB")),
        ("src", Value::File(b"\x28\xB5\x2F\xFDpacked")),
        ("compress", Value::Text("zstd")),
        ("origsize", Value::Int(4000)),
    ];
    container(&el(
        "resource",
        vec![
            ("version", Value::Float(0.11)),
            ("id", Value::Id("rco")),
            ("type", Value::Text("normal")),
        ],
        vec![
            el(
                "texturetable",
                vec![],
                vec![picture("snd"), picture("snd_enter_icon")],
            ),
            el("msgidtable", vec![], vec![el("locale", texts, vec![])]),
            el("sounddatatable", vec![], sounds.collect()),
            el("filetable", vec![], vec![]),
        ],
    ))
}
