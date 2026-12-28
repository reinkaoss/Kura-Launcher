//! The RIFF/WAVE file around the sound.

use super::Error;

/// The mark of ATRAC9 in the header, as it stands in the file.
const ATRAC9: [u8; 16] = [
    0xd2, 0x42, 0xe1, 0x47, 0xba, 0x36, 0x8d, 0x4d, 0x88, 0xfc, 0x61, 0x65, 0x4f, 0x8c, 0x83, 0x6c,
];
/// `WAVE_FORMAT_EXTENSIBLE`: the codec is told by a mark further on.
const EXTENSIBLE: u16 = 0xfffe;

#[derive(Debug)]
pub struct Wave<'a> {
    pub channels: u16,
    pub rate: u32,
    pub config: [u8; 4],
    /// How long the sound is, if the file says so.
    pub length: Option<u32>,
    /// What the encoder put before the sound: decoded, but not to be heard.
    pub delay: u32,
    /// First and last sample of the loop, counted with the delay.
    pub looping: Option<(u32, u32)>,
    pub data: &'a [u8],
}

impl<'a> Wave<'a> {
    pub fn parse(file: &'a [u8]) -> Result<Wave<'a>, Error> {
        if file.get(..4) != Some(b"RIFF") || file.get(8..12) != Some(b"WAVE") {
            return Err(Error::NotAtrac9);
        }
        let format = chunk(file, b"fmt ").ok_or(Error::NotAtrac9)?;
        let data = chunk(file, b"data").ok_or(Error::NotAtrac9)?;
        let config = format.get(44..48).and_then(|c| c.try_into().ok());
        let (Some(EXTENSIBLE), Some(channels), Some(rate), Some(ATRAC9), Some(config)) = (
            u16_at(format, 0),
            u16_at(format, 2),
            u32_at(format, 4),
            format.get(24..40).and_then(|g| g.try_into().ok()),
            config,
        ) else {
            return Err(Error::NotAtrac9);
        };
        // The delay stands there twice. The later field is the one other players use.
        let fact = chunk(file, b"fact").unwrap_or(&[]);
        Ok(Wave {
            channels,
            rate,
            config,
            length: u32_at(fact, 0).filter(|&n| n > 0),
            delay: u32_at(fact, 8).or(u32_at(fact, 4)).unwrap_or(0),
            looping: chunk(file, b"smpl").and_then(first_loop),
            data,
        })
    }
}

/// The first loop of a `smpl` chunk, if it is one that runs forwards.
fn first_loop(smpl: &[u8]) -> Option<(u32, u32)> {
    let forwards = u32_at(smpl, 28)? > 0 && u32_at(smpl, 40)? == 0;
    forwards.then_some((u32_at(smpl, 44)?, u32_at(smpl, 48)?))
}

/// The contents of the first chunk of that name; what is left of it if the file was cut off.
fn chunk<'a>(file: &'a [u8], name: &[u8; 4]) -> Option<&'a [u8]> {
    let mut rest = file.get(12..)?;
    loop {
        let size = u32_at(rest, 4)? as usize;
        let body = rest.get(8..)?;
        if rest.starts_with(name) {
            return Some(body.get(..size).unwrap_or(body));
        }
        // Chunks begin at even places.
        rest = body.get(size.checked_next_multiple_of(2)?..)?;
    }
}

fn u16_at(bytes: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_le_bytes(*bytes.get(at..)?.first_chunk()?))
}

fn u32_at(bytes: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_le_bytes(*bytes.get(at..)?.first_chunk()?))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(chunks: &[(&[u8; 4], Vec<u8>)]) -> Vec<u8> {
        let mut out = b"RIFF\0\0\0\0WAVE".to_vec();
        for (name, body) in chunks {
            out.extend(*name);
            out.extend((body.len() as u32).to_le_bytes());
            out.extend(body);
            out.resize(out.len().next_multiple_of(2), 0);
        }
        out
    }

    fn format() -> Vec<u8> {
        let mut f = vec![0; 52];
        f[..2].copy_from_slice(&EXTENSIBLE.to_le_bytes());
        f[2] = 2;
        f[4..8].copy_from_slice(&48_000u32.to_le_bytes());
        f[24..40].copy_from_slice(&ATRAC9);
        f[44..48].copy_from_slice(&[0xfe, 1, 2, 3]);
        f
    }

    fn words(w: &[u32]) -> Vec<u8> {
        w.iter().flat_map(|v| v.to_le_bytes()).collect()
    }

    fn sampler(loops: u32, kind: u32) -> Vec<u8> {
        words(&[0, 0, 0, 0, 0, 0, 0, loops, 0, 0, kind, 256, 999, 0, 0])
    }

    #[test]
    fn finds_everything_in_any_order() {
        let odd = vec![7; 3];
        let wav = file(&[
            (b"junk", odd),
            (b"data", vec![1, 2, 3]),
            (b"smpl", sampler(1, 0)),
            (b"fact", words(&[5000, 128, 256])),
            (b"fmt ", format()),
        ]);
        let w = Wave::parse(&wav).unwrap();
        assert_eq!((w.channels, w.rate, w.config), (2, 48_000, [0xfe, 1, 2, 3]));
        assert_eq!((w.length, w.delay), (Some(5000), 256));
        assert_eq!((w.looping, w.data), (Some((256, 999)), &[1, 2, 3][..]));
    }

    #[test]
    fn does_without_what_is_optional() {
        let wav = file(&[(b"fmt ", format()), (b"data", vec![1])]);
        let w = Wave::parse(&wav).unwrap();
        assert_eq!((w.length, w.delay, w.looping), (None, 0, None));
        for smpl in [sampler(0, 0), sampler(1, 2), vec![0; 30]] {
            let wav = file(&[(b"fmt ", format()), (b"smpl", smpl), (b"data", vec![1])]);
            assert_eq!(Wave::parse(&wav).unwrap().looping, None);
        }
    }

    #[test]
    fn takes_what_is_there_of_a_file_cut_short() {
        let wav = file(&[(b"fmt ", format()), (b"data", vec![9; 100])]);
        assert_eq!(Wave::parse(&wav[..wav.len() - 40]).unwrap().data.len(), 60);
    }

    #[test]
    fn turns_down_other_files() {
        let mut pcm = format();
        pcm[0] = 1;
        let mut other = format();
        other[24] = 0;
        for f in [pcm, other, format()[..44].to_vec(), vec![]] {
            let wav = file(&[(b"fmt ", f), (b"data", vec![1])]);
            assert_eq!(Wave::parse(&wav).unwrap_err(), Error::NotAtrac9);
        }
        assert!(Wave::parse(&file(&[(b"fmt ", format())])).is_err());
        assert!(Wave::parse(b"RIFF").is_err());
        let mut huge = file(&[(b"junk", vec![])]);
        huge[16..20].copy_from_slice(&u32::MAX.to_le_bytes());
        assert!(Wave::parse(&huge).is_err());
    }
}
