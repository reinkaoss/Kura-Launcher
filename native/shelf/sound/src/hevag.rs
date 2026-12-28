//! Decodes the console's interface sounds: Sony's HE-VAG, four bits a sample.
//!
//! A clip is a header of 0x30 bytes, big endian ("VAGp", the version, the size of
//! the data at 0x0C, the rate at 0x10, the number of channels at 0x1E, a name cut
//! to 16 bytes at 0x20), then frames of 16 bytes. One header serves both channels
//! of a stereo clip, and their frames take turns, left first.
//!
//! A frame is a shift (low half of byte 0), a predictor (high halves of byte 1 and
//! byte 0), a flag (low half of byte 1) and 28 codes of 4 bits, low half first.
//! A sample is its code, shifted, plus what the predictor makes of the four
//! samples before it. The console's clips open with a silent frame a channel
//! (0.6 ms, decoded like any other), flag the last frame of sound with 1 and close
//! with a frame flagged 7, which holds no sound.
//!
//! What comes out is what vgmstream makes of it, to the last bit. The console itself is
//! said not to round the samples that it predicts from, which would put it some 50 steps
//! of 32768 away at most: too little to hear.
//!
//! The table of predictors and the arithmetic are ported from vgmstream
//! (src/coding/psv_decoder.c, <https://github.com/vgmstream/vgmstream>), whose
//! licence asks for this notice to stay with them:
//!
//! ```text
//! Copyright (c) 2008-2025 Adam Gashlin, Fastelbja, Ronny Elfert, bnnm,
//!                         Christopher Snowhill, NicknineTheEagle, bxaimc,
//!                         Thealexbarney, CyberBotX, EdnessP, et al
//!
//! Portions Copyright (c) 2004-2008, Marko Kreen
//! Portions Copyright 2001-2007  jagarl / Kazunori Ueno <jagarl@creator.club.ne.jp>
//! Portions Copyright (c) 1998, Justin Frankel/Nullsoft Inc.
//! Portions Copyright (C) 2006 Nullsoft, Inc.
//! Portions Copyright (c) 2005-2007 Paul Hsieh
//! Portions Copyright (C) 2000-2004 Leshade Entis, Entis-soft.
//! Portions Public Domain originating with Sun Microsystems
//!
//! Permission to use, copy, modify, and distribute this software for any
//! purpose with or without fee is hereby granted, provided that the above
//! copyright notice and this permission notice appear in all copies.
//!
//! THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
//! WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
//! MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
//! ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
//! WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
//! ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
//! OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
//! ```

use crate::Error;

/// The largest clip [`decode`] takes, in bytes: 19 seconds of stereo at 48 kHz.
pub const MAX_CLIP: usize = 1 << 20;

const HEADER: usize = 0x30;
pub(crate) const FRAME: usize = 16;
pub(crate) const SAMPLES: usize = 28;
/// The two versions of the header that announce HE-VAG. The console uses the first.
const VERSIONS: [u32; 2] = [0x0002_0001, 0x0003_0000];
/// The first flag that means "no sound in here". Those above it are not valid.
const SILENT: u8 = 7;

/// A decoded clip. Mono clips are played on both sides.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Sound {
    /// Frames a second: 48000 in all but one of the console's clips.
    pub rate: u32,
    /// Left and right. There may be none.
    pub frames: Vec<[i16; 2]>,
}

/// Decodes a clip up to its end mark. Bytes after the clip are ignored. A clip
/// that is packed inside its container does not start with a header and is
/// refused as [`Error::Unknown`].
pub fn decode(clip: &[u8]) -> Result<Sound, Error> {
    if !clip.starts_with(b"VAGp") {
        return Err(Error::Unknown);
    }
    let (header, data) = clip.split_at_checked(HEADER).ok_or(Error::Truncated)?;
    let word = |at: usize| {
        let bytes = header.get(at..).and_then(|from| from.first_chunk());
        bytes.map_or(0, |bytes| u32::from_be_bytes(*bytes))
    };
    let (size, rate) = (word(0x0C) as usize, word(0x10));
    let channels = match header.get(0x1E) {
        // Early tools left the number out of mono clips.
        Some(0 | 1) => 1,
        Some(2) => 2,
        _ => return Err(Error::Unknown),
    };
    if !VERSIONS.contains(&word(4)) || !(8_000..=192_000).contains(&rate) {
        return Err(Error::Unknown);
    }
    if size > MAX_CLIP - HEADER {
        return Err(Error::TooLarge);
    }
    let data = data.get(..size).ok_or(Error::Truncated)?;
    Ok(Sound {
        rate,
        frames: samples(data, channels),
    })
}

fn samples(data: &[u8], channels: usize) -> Vec<[i16; 2]> {
    let mut past = [[0; 4]; 2];
    let mut sound = Vec::with_capacity(data.len() / (FRAME * channels) * SAMPLES);
    for group in data.as_chunks::<FRAME>().0.chunks_exact(channels) {
        let flag = |wanted: fn(u8) -> bool| group.iter().any(|frame| wanted(frame[1] & 15));
        if flag(|flag| flag >= SILENT) {
            break;
        }
        let mut out = [[0; SAMPLES]; 2];
        for ((frame, past), out) in group.iter().zip(&mut past).zip(&mut out) {
            *out = unpack(frame, past);
        }
        let [left, right] = out;
        let right = if channels == 1 { left } else { right };
        sound.extend(left.into_iter().zip(right).map(|(l, r)| [l, r]));
        // Odd flags end the sound, or jump back in one that loops. Played once, both are the end.
        if flag(|flag| flag & 1 != 0) {
            break;
        }
    }
    sound
}

/// Decodes one frame. `past` is the four samples before it, the newest first, as
/// they were before being cut to 16 bits.
fn unpack(frame: &[u8; FRAME], past: &mut [i32; 4]) -> [i16; SAMPLES] {
    let [head, tail, codes @ ..] = frame;
    let index = usize::from(tail & 0xF0 | head >> 4);
    let predictor = PREDICTORS.get(index).unwrap_or(&[0.0; 4]);
    let shift = head & 15;
    let mut out = [0; SAMPLES];
    for (i, out) in out.iter_mut().enumerate() {
        let pair = codes.get(i / 2).copied().unwrap_or(0);
        // The code in the top four bits of a byte, so that its sign carries over.
        let code = if i % 2 == 0 { pair << 4 } else { pair & 0xF0 } as i8;
        let guess: f32 = past.iter().zip(predictor).map(|(p, c)| *p as f32 * c).sum();
        let sample = ((i32::from(code) << 8) >> shift).saturating_add(guess as i32);
        *out = sample.clamp(-0x8000, 0x7FFF) as i16;
        *past = [sample, past[0], past[1], past[2]];
    }
    out
}

/// What each of the four samples before a sample adds to it, the newest first.
/// The first five are those of the older VAG.
///
/// They are whole numbers of 1/8192, but for the last digit of a few of vgmstream's
/// literals. Those are kept as they are: tidied up, a sample in ten thousand differs.
#[rustfmt::skip]
pub(crate) const PREDICTORS: [[f32; 4]; 128] = [
    [0.0, 0.0, 0.0, 0.0],
    [0.9375, 0.0, 0.0, 0.0],
    [1.796875, -0.8125, 0.0, 0.0],
    [1.53125, -0.859375, 0.0, 0.0],
    [1.90625, -0.9375, 0.0, 0.0],
    [1.7982178, -0.86169434, 0.0, 0.0],
    [1.770874, -0.8991699, 0.0, 0.0],
    [1.6992188, -0.9182129, 0.0, 0.0],
    [1.6031494, -0.9375, 0.0, 0.0],
    [1.4682617, -0.9375, 0.0, 0.0],
    [1.3139648, -0.9375, 0.0, 0.0],
    [1.142456, -0.9375, 0.0, 0.0],
    [0.9560547, -0.9375, 0.0, 0.0],
    [0.756958, -0.9375, 0.0, 0.0],
    [0.54785156, -0.9375, 0.0, 0.0],
    [0.33166504, -0.9375, 0.0, 0.0],
    [0.11108398, -0.9375, 0.0, 0.0],
    [-0.11108398, -0.9375, 0.0, 0.0],
    [-0.33166504, -0.9375, 0.0, 0.0],
    [-0.54785156, -0.9375, 0.0, 0.0],
    [-0.756958, -0.9375, 0.0, 0.0],
    [-0.9560547, -0.9375, 0.0, 0.0],
    [-1.142456, -0.9375, 0.0, 0.0],
    [-1.3139648, -0.9375, 0.0, 0.0],
    [-1.4682617, -0.9375, 0.0, 0.0],
    [-1.6031494, -0.9375, 0.0, 0.0],
    [-1.6992188, -0.9182129, 0.0, 0.0],
    [-1.770874, -0.8991699, 0.0, 0.0],
    [-1.7982178, -0.86169434, 0.0, 0.0],
    [0.65625, -1.125, 0.40625, -0.375],
    [-0.78125, -0.875, -0.40625, -0.28125],
    [-1.28125, -0.90625, -0.4375, -0.125],
    [-0.020385742, -0.3322754, -0.060302734, -0.06604004],
    [-0.9069824, -0.27111816, -0.28051758, 0.051757812],
    [-0.9766846, -0.3864746, -0.34350586, 0.03527832],
    [0.73461914, -0.579834, 0.32336426, -0.15844727],
    [0.46362305, -0.8479004, 0.47302246, -0.1484375],
    [-1.0054932, -0.31689453, -0.25280762, 0.027709961],
    [1.1229248, 0.24194336, -0.16870117, -0.28271484],
    [1.5894775, -0.37158203, -0.46289062, 0.15466309],
    [1.6005859, -0.5477295, -0.2746582, 0.20324707],
    [-0.20361328, -0.45703125, -0.78808594, 0.10253906],
    [0.9544678, -0.5283203, 0.25769043, -0.061767578],
    [1.168335, -0.16308594, -0.09240723, 0.059448242],
    [1.2246094, -0.31274414, 0.036621094, 0.024291992],
    [-0.57922363, -0.5031738, -0.66967773, -0.18225098],
    [-0.71972656, 0.2902832, -0.5843506, -0.84802246],
    [-0.14562988, -1.112915, -0.15100098, -0.38012695],
    [0.33972168, -0.8676758, -0.19226074, -0.17663574],
    [-0.8952637, -0.25170898, -0.27001953, 0.05444336],
    [0.7479248, -0.3145752, -0.03845215, -0.0021972656],
    [1.154419, -0.22680664, 0.012451172, 0.03149414],
    [0.9614258, -0.5472412, 0.25952148, -0.06567383],
    [-0.8754883, -0.21911621, -0.25256348, 0.05883789],
    [-0.89819336, -0.2565918, -0.272583, 0.053710938],
    [-1.1193848, -0.42834473, -0.32641602, -0.047729492],
    [-0.32202148, -0.32312012, -0.23547363, -0.1998291],
    [0.2286377, 1.1209717, 0.22705078, -0.701416],
    [1.1247559, 0.22692871, -0.13720703, -0.29626465],
    [1.6118164, -0.36767578, -0.505249, 0.16723633],
    [1.5181885, -0.58496094, -0.03125, 0.075927734],
    [-0.32385254, -0.13964844, -0.38842773, -0.8395996],
    [1.1390381, -0.12792969, -0.10107422, 0.06188965],
    [0.20043945, -0.075683594, -0.11547852, -0.51623535],
    [0.51831055, -0.9259033, -0.06506348, -0.27575684],
    [-1.097168, -0.4749756, -0.34265137, 0.0053710938],
    [-0.31274414, -0.3338623, -0.21118164, -0.23181152],
    [0.38842773, -0.05895996, -0.0871582, -0.17346191],
    [0.9688721, -0.46923828, 0.34436035, -0.12438965],
    [1.229126, -0.31848145, 0.038330078, 0.023803711],
    [1.0253906, -0.40246582, 0.18933105, -0.018920898],
    [-1.0411377, -0.33874512, -0.296875, -0.041015625],
    [1.1568604, -0.22973633, 0.013183594, 0.03125],
    [0.009155273, -0.27355957, -0.036376953, -0.84680176],
    [-1.1160889, -0.5078125, -0.36169434, 0.00061035156],
    [-0.8874512, -0.23901367, -0.2631836, 0.056152344],
    [-0.33447266, 0.45715332, 0.7246094, -0.13293457],
    [1.0977783, 0.23779297, -0.08337402, -0.33007812],
    [1.5992432, -0.34606934, -0.47045898, 0.12878418],
    [1.164917, -0.23937988, 0.01586914, 0.030517578],
    [0.6435547, -0.52124023, 0.38134766, -0.38537598],
    [-0.9394531, -0.41296387, -0.3548584, -0.055664062],
    [0.8922119, 0.3079834, 0.052978516, -0.30041504],
    [1.2542725, -0.3499756, 0.047729492, 0.020996094],
    [1.3354492, -0.45422363, 0.08117676, 0.01184082],
    [0.0029296875, -0.037841797, -0.15405273, 0.0390625],
    [-0.9914551, -0.29431152, -0.2821045, -0.033081055],
    [-1.0389404, -0.37438965, -0.28527832, 0.019897461],
    [0.039794922, -0.46948242, 0.05114746, -0.1138916],
    [1.0858154, 0.26782227, -0.06604004, -0.3515625],
    [1.4737549, -0.2290039, -0.24621582, -0.07336426],
    [1.0655518, -0.41784668, 0.2043457, -0.020629883],
    [1.5808105, -0.4696045, -0.36706543, 0.23754883],
    [1.2253418, -0.3137207, 0.036865234, 0.024169922],
    [1.1456299, -0.33654785, 0.12304688, 0.005004883],
    [-0.5761719, -0.611084, -0.34814453, -0.14172363],
    [0.9605713, -0.5280762, 0.26062012, -0.061157227],
    [0.29907227, -1.0494385, 0.15856934, -0.33935547],
    [1.2441406, -0.33728027, 0.043945312, 0.022094727],
    [1.3809814, -0.5142822, 0.10168457, 0.0064697266],
    [1.239502, -0.33154297, 0.042114258, 0.022583008],
    [1.1765137, -0.17297363, -0.08996582, 0.05883789],
    [0.47045898, -0.5559082, 0.3470459, -0.41467285],
    [0.817749, -0.6907959, 0.27453613, -0.13110352],
    [1.3527832, -0.47705078, 0.08886719, 0.009765625],
    [-0.12524414, -1.1975098, -0.0982666, -0.42260742],
    [1.269043, -0.4572754, 0.16687012, -0.01171875],
    [1.2557373, 0.12060547, -0.23376465, -0.17541504],
    [0.9708252, 0.47338867, -0.09326172, -0.39831543],
    [1.5489502, -0.4119873, -0.40942383, 0.25378418],
    [0.81066895, 0.3864746, 0.028198242, -0.25500488],
    [-0.2866211, -0.8977051, -0.23730469, -0.5031738],
    [1.1340332, -0.493042, 0.23010254, -0.030029297],
    [0.56555176, -0.7816162, 0.2133789, -0.19763184],
    [1.3729248, -0.50354004, 0.09790039, 0.007446289],
    [1.1971436, -0.2788086, 0.026733398, 0.02709961],
    [1.1884766, -0.1875, -0.08618164, 0.057739258],
    [1.0302734, -0.4194336, 0.19067383, -0.021484375],
    [1.1361084, -0.12463379, -0.10192871, 0.06213379],
    [0.20727539, -1.1016846, 0.083984375, -0.37072754],
    [1.2468262, -0.34069824, 0.044921875, 0.021850586],
    [1.0241699, 0.39648438, -0.0925293, -0.36486816],
    [0.8790283, 0.40478516, 0.0056152344, -0.3190918],
    [-0.010742188, -0.9532471, -0.06567383, -0.5579834],
    [0.75598145, -0.63342285, 0.33691406, -0.15197754],
    [1.5045166, -0.1574707, -0.4008789, 0.030883789],
    [1.5947266, -0.49743652, -0.34472656, 0.22912598],
    [0.651001, 0.36608887, 0.09460449, -0.1381836],
];

#[cfg(test)]
mod tests {

    use super::*;
    use crate::testing::{Dice, clip, encode, header};

    const END: [u8; FRAME] = *b"\0\x07wwwwwwwwwwwwww";

    fn tone(hertz: f64, loudness: f64, count: usize) -> Vec<i16> {
        let wave = |i| (i as f64 * hertz * std::f64::consts::TAU / 48_000.0).sin();
        (0..count).map(|i| (loudness * wave(i)) as i16).collect()
    }

    /// How far the signal stands above the difference, in decibels.
    fn clarity(wanted: &[i16], heard: &[i16]) -> f64 {
        let power = |v: f64| v * v;
        let signal: f64 = wanted.iter().map(|v| power(f64::from(*v))).sum();
        let pairs = wanted.iter().zip(heard);
        let noise: f64 = pairs
            .map(|(a, b)| power(f64::from(*a) - f64::from(*b)))
            .sum();
        10.0 * (signal / noise.max(1.0)).log10()
    }

    /// A frame with everything in it random, but valid.
    fn frame(dice: &mut Dice, flag: u8) -> [u8; FRAME] {
        let mut frame = [0; FRAME].map(|_: u8| dice.roll() as u8);
        frame[0] = frame[0] & 0xF0 | dice.below(13) as u8;
        frame[1] = frame[1] & 0x70 | flag;
        frame
    }

    #[test]
    fn plays_back_what_was_encoded() {
        let mut dice = Dice(1);
        let hiss: Vec<i16> = (0..SAMPLES * 40).map(|_| dice.roll() as i16 / 8).collect();
        let quiet = tone(440.0, 300.0, SAMPLES * 40);
        for (left, right, least) in [
            (tone(440.0, 9000.0, 2800), tone(3000.0, 20000.0, 2800), 40.0),
            (quiet, hiss, 15.0),
        ] {
            let ((a, l), (b, r)) = (encode(&left), encode(&right));
            let sound = decode(&clip("psfx_enter", 48_000, &[a, b])).unwrap();
            assert_eq!(sound.rate, 48_000);
            // One silent frame opens the clip; the closing one is not played.
            assert_eq!(sound.frames.len(), SAMPLES + l.len());
            assert!(sound.frames[..SAMPLES].iter().all(|f| *f == [0, 0]));
            let heard: Vec<[i16; 2]> = l.iter().zip(&r).map(|(l, r)| [*l, *r]).collect();
            assert_eq!(sound.frames[SAMPLES..], heard);
            assert!(clarity(&left, &l) > least, "{}", clarity(&left, &l));
            assert!(clarity(&right, &r) > least, "{}", clarity(&right, &r));
        }
    }

    #[test]
    fn plays_mono_on_both_sides() {
        let (frames, heard) = encode(&tone(1000.0, 5000.0, SAMPLES * 5));
        let mut mono = clip("x", 44_100, &[frames]);
        for channels in [1, 0] {
            mono[0x1E] = channels;
            let sound = decode(&mono).unwrap();
            assert_eq!(sound.rate, 44_100);
            let both: Vec<[i16; 2]> = heard.iter().map(|v| [*v, *v]).collect();
            assert_eq!(sound.frames[SAMPLES..], both);
        }
    }

    #[test]
    fn stops_at_the_end_mark() {
        let mut dice = Dice(2);
        let mut length = |flags: [u8; 4]| {
            let data = flags.map(|flag| frame(&mut dice, flag)).concat();
            let sound = decode(&header("x", 48_000, 1, data)).unwrap();
            sound.frames.len() / SAMPLES
        };
        assert_eq!(length([0, 2, 4, 6]), 4);
        assert_eq!(length([0, 1, 0, 0]), 2);
        assert_eq!(length([6, 0, 3, 0]), 3);
        assert_eq!(length([0, 7, 0, 0]), 1);
        assert_eq!(length([12, 0, 0, 0]), 0);
        // One channel saying so is enough.
        let data = [frame(&mut dice, 0), frame(&mut dice, 1), END, END].concat();
        let sound = decode(&header("x", 48_000, 2, data)).unwrap();
        assert_eq!(sound.frames.len(), SAMPLES);
    }

    #[test]
    fn refuses_what_it_cannot_play() {
        let good = header("psfx_enter", 48_000, 2, vec![0; 64]);
        assert_eq!(decode(&good).unwrap().frames, [[0, 0]; 2 * SAMPLES]);
        let with = |at: usize, bytes: &[u8]| {
            let mut bad = good.clone();
            bad[at..at + bytes.len()].copy_from_slice(bytes);
            decode(&bad)
        };
        assert_eq!(with(0, b"\x28\xB5\x2F\xFD"), Err(Error::Unknown));
        assert_eq!(with(4, &[0, 0, 0, 0x20]), Err(Error::Unknown));
        assert_eq!(with(0x10, &[0; 4]), Err(Error::Unknown));
        assert_eq!(with(0x1E, &[3]), Err(Error::Unknown));
        assert_eq!(with(0x0C, &[0, 0, 0, 65]), Err(Error::Truncated));
        assert_eq!(with(0x0C, &[0xFF; 4]), Err(Error::TooLarge));
        assert_eq!(decode(&good[..20]), Err(Error::Truncated));
        assert_eq!(decode(&[]), Err(Error::Unknown));
        let longer = [good.clone(), vec![9; 5]].concat();
        assert_eq!(decode(&longer), decode(&good));
    }

    #[test]
    fn survives_damaged_clips() {
        let mut dice = Dice(3);
        let data: Vec<u8> = (0..60).flat_map(|_| frame(&mut dice, 0)).collect();
        let good = header("psfx_enter", 48_000, 2, data);
        for _ in 0..200_000 {
            let mut bad = good.clone();
            for _ in 0..1 + dice.below(8) {
                // Half of the damage goes to the header.
                let limit = if dice.below(2) == 0 {
                    HEADER
                } else {
                    bad.len()
                };
                let at = dice.below(limit);
                bad[at] = dice.roll() as u8;
            }
            bad.truncate(bad.len() - dice.below(3) * dice.below(good.len() / 2));
            if let Ok(sound) = decode(&bad) {
                assert!(sound.frames.len() <= bad.len() / FRAME * SAMPLES);
            }
        }
    }

    /// The loudest codes with the predictors that ring the most: numbers outgrow
    /// 32 bits if a clip is made to do that.
    #[test]
    fn survives_numbers_out_of_range() {
        let mut past = [i32::MAX, i32::MIN, i32::MAX, i32::MIN];
        for index in 0..=255u8 {
            for codes in [0x77, 0x88] {
                let mut frame = [codes; FRAME];
                (frame[0], frame[1]) = (index << 4, index & 0xF0);
                unpack(&frame, &mut past);
                past = [i32::MIN, past[0], i32::MAX, past[1]];
            }
        }
    }

    /// Frames that follow each other in one of the streams made to compare.
    const RUN: usize = 100;

    /// `count` streams of [`RUN`] frames made by `make`. A frame that would send the
    /// numbers out of 32 bits, for which C has no answer, is made again.
    fn streams(count: usize, mut make: impl FnMut() -> [u8; FRAME]) -> Vec<[u8; FRAME]> {
        let mut frames = Vec::with_capacity(count * RUN);
        let mut past = [0; 4];
        while frames.len() < count * RUN {
            if frames.len() % RUN == 0 {
                past = [0; 4];
            }
            let (frame, mut next) = (make(), past);
            unpack(&frame, &mut next);
            if next.iter().all(|v| v.unsigned_abs() < 1 << 28) {
                past = next;
                frames.push(frame);
            }
        }
        frames
    }

    /// Our samples of the same streams, by [`decode`], two streams to a stereo clip.
    fn ours(frames: &[[u8; FRAME]]) -> Vec<i16> {
        let mut heard = vec![];
        for pair in frames.chunks(2 * RUN) {
            let (left, right) = pair.split_at(RUN);
            let turns = left.iter().zip(right).flat_map(|(l, r)| [*l, *r]);
            let data: Vec<u8> = turns.flatten().collect();
            let sound = decode(&header("x", 48_000, 2, data)).unwrap();
            heard.extend(sound.frames.iter().map(|f| f[0]));
            heard.extend(sound.frames.iter().map(|f| f[1]));
        }
        heard
    }

    /// Any header at all, as long as its flag does not end the sound.
    fn any_frame(dice: &mut Dice) -> [u8; FRAME] {
        let mut frame = [0; FRAME].map(|_: u8| dice.roll() as u8);
        frame[1] = frame[1] & 0xF0 | [0, 2, 4, 6][dice.below(4)];
        frame
    }

    fn digest(samples: &[i16]) -> u64 {
        samples.iter().fold(0xCBF2_9CE4_8422_2325, |hash, v| {
            (hash ^ u64::from(*v as u16)).wrapping_mul(0x100_0000_01B3)
        })
    }

    /// What vgmstream makes of `streams(40, any_frame)`, so that a change to the
    /// arithmetic shows without having vgmstream at hand.
    const KNOWN: u64 = 0x01A6_9D83_3317_D9AA;

    #[test]
    fn gives_the_known_samples() {
        let mut dice = Dice(4);
        let frames = streams(40, || any_frame(&mut dice));
        assert_eq!(digest(&ours(&frames)), KNOWN);
    }
}
