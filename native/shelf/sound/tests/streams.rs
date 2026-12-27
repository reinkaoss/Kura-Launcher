//! Made-up streams of every sort, compared with what LibAtrac9 makes of them, and what
//! the file around a stream says about it.

mod support;

use shelf_sound::at9::{Error, Sound, decode};
use support::{Around, Encoder, Kind, Rng, checksum, wave};

/// Seed, rate, layout and size of the superframe (see `Kind`), and the checksum of the
/// samples that LibAtrac9's C version (commit efca2e3a) decoded from that stream.
const REFERENCE: [(u64, u32, u32, u32, u64); 24] = [
    (1, 7, 0, 0, 0xbeb3012bd2564fc1),
    (2, 7, 0, 2, 0xfefddd3c2ac97131),
    (3, 7, 1, 0, 0xb6d0f08635000471),
    (4, 7, 1, 2, 0xc4a6de743e9c247b),
    (5, 7, 2, 0, 0x8cf8110cd3950be8),
    (6, 7, 2, 2, 0x3869011ac7118be3),
    (7, 6, 0, 0, 0xbf3c194c00307f31),
    (8, 6, 0, 2, 0x6fff7afbbd352385),
    (9, 6, 1, 0, 0x2e40a827dd310066),
    (10, 6, 1, 2, 0x6e617d0b89212eb6),
    (11, 6, 2, 0, 0x0721fb2c86c5079d),
    (12, 6, 2, 2, 0x8149e486d6186a03),
    (13, 9, 0, 0, 0xf65526e4d7c651b1),
    (14, 9, 0, 2, 0x9e31c0b837cd9f3d),
    (15, 9, 1, 0, 0x516b71f47002dc58),
    (16, 9, 1, 2, 0xb87b8c7d47385759),
    (17, 9, 2, 0, 0x822a4467803c71b1),
    (18, 9, 2, 2, 0xd07adf657253afb1),
    (19, 8, 0, 0, 0x1f84f9f19ab58745),
    (20, 8, 0, 2, 0x69e5635babb13019),
    (21, 8, 1, 0, 0x937624c0fe8705d5),
    (22, 8, 1, 2, 0x80210aae35cb63a1),
    (23, 8, 2, 0, 0xf22ac1a13a75a8d0),
    (24, 8, 2, 2, 0x59a4ecbd01cc11f5),
];

const STEREO: Kind = Kind {
    rate: 7,
    layout: 2,
    frames: 2,
};

/// The data of a stream of about `frames` frames, with the word for its header.
fn stream(seed: u64, kind: Kind, frames: usize) -> ([u8; 4], Vec<Vec<u8>>) {
    let superframe = kind.frame_samples() << kind.frames;
    Encoder::new(kind).stream(&mut Rng(seed), frames.div_ceil(superframe), 22)
}

fn all_of(file: &[u8]) -> Result<Sound, Error> {
    decode(file, usize::MAX, &|| true)
}

#[test]
fn sounds_like_the_reference() {
    for (seed, rate, layout, frames, want) in REFERENCE {
        let kind = Kind {
            rate,
            layout,
            frames,
        };
        let (config, data) = Encoder::new(kind).stream(&mut Rng(seed), 160 >> frames, 22);
        let sound = all_of(&wave(kind, config, &data.concat(), Around::default())).unwrap();
        assert_eq!(sound.rate, kind.hertz());
        assert_eq!(sound.frames.len(), 160 * kind.frame_samples());
        assert_eq!(checksum(&sound.frames), want, "seed {seed}, {kind:?}");
        if layout == 0 {
            assert!(sound.frames.iter().all(|[l, r]| l == r));
        }
    }
}

#[test]
fn keeps_to_the_length_and_leaves_out_the_delay() {
    let (config, data) = stream(5, STEREO, 8192);
    let data = data.concat();
    let whole = all_of(&wave(STEREO, config, &data, Around::default())).unwrap();
    assert_eq!((whole.frames.len(), whole.looping), (8192, None));

    let around = Around {
        fact: Some((5000, 300)),
        looping: Some((300, 5299)),
    };
    let file = wave(STEREO, config, &data, around);
    let sound = all_of(&file).unwrap();
    assert_eq!(sound.frames, whole.frames[300..5300]);
    assert_eq!(sound.looping, Some((0, 5000)));

    // Cut short by the caller: what is there is the same, but the loop has no end.
    let start = decode(&file, 1234, &|| true).unwrap();
    assert_eq!(start.frames, whole.frames[300..1534]);
    assert_eq!(start.looping, None);

    // A length that is not to be had.
    let around = Around {
        fact: Some((u32::MAX, 192)),
        looping: Some((1192, 3191)),
    };
    let sound = all_of(&wave(STEREO, config, &data, around)).unwrap();
    assert_eq!(sound.frames, whole.frames[192..]);
    assert_eq!(sound.looping, Some((1000, 3000)));

    // Nothing but delay.
    let around = Around {
        fact: Some((5000, u32::MAX)),
        looping: None,
    };
    assert_eq!(
        all_of(&wave(STEREO, config, &data, around)),
        Err(Error::Empty)
    );
    assert_eq!(decode(&file, 0, &|| true), Err(Error::Empty));
}

#[test]
fn damage_after_a_second_only_shortens_the_sound() {
    let (config, mut data) = stream(6, STEREO, 60_000);
    let whole = all_of(&wave(STEREO, config, &data.concat(), Around::default())).unwrap();
    // A superframe that starts as if it were not one.
    let broken = |data: &mut [Vec<u8>], at: usize| data[at][..2].copy_from_slice(&[0x7f, 0xff]);
    broken(&mut data, 50);
    let sound = all_of(&wave(STEREO, config, &data.concat(), Around::default())).unwrap();
    assert_eq!(sound.frames, whole.frames[..50 * 1024]);
    broken(&mut data, 40);
    let early = wave(STEREO, config, &data.concat(), Around::default());
    assert_eq!(all_of(&early), Err(Error::Damaged));
    // Damage that comes after the part that is asked for does no harm.
    assert_eq!(
        decode(&early, 40 * 1024, &|| true).unwrap().frames,
        whole.frames[..40 * 1024]
    );
}

#[test]
fn asks_before_each_superframe() {
    let (config, data) = stream(7, STEREO, 10 * 1024);
    let file = wave(STEREO, config, &data.concat(), Around::default());
    let asked = std::cell::Cell::new(0);
    let up_to = |n: u32| {
        asked.set(0);
        decode(&file, usize::MAX, &|| asked.replace(asked.get() + 1) < n)
    };
    assert!(up_to(10).is_ok());
    assert_eq!(asked.get(), 10);
    assert_eq!(up_to(9), Err(Error::GivenUp));
}

#[test]
fn the_header_has_to_fit_the_sound() {
    let (config, data) = stream(8, STEREO, 4096);
    let file = wave(STEREO, config, &data.concat(), Around::default());
    let with = |at: usize, bytes: &[u8]| {
        let mut file = file.clone();
        file[at..at + bytes.len()].copy_from_slice(bytes);
        all_of(&file)
    };
    // Channels, rate, and the codec's own word, all in the `fmt ` chunk at byte 20.
    assert_eq!(with(22, &[1]), Err(Error::NotAtrac9));
    assert_eq!(with(22, &[6]), Err(Error::Unsupported));
    assert_eq!(with(24, &44_100u32.to_le_bytes()), Err(Error::NotAtrac9));
    assert_eq!(with(24, &96_000u32.to_le_bytes()), Err(Error::Unsupported));
    assert_eq!(with(64, &[0]), Err(Error::NotAtrac9));
    assert!(with(24, &48_000u32.to_le_bytes()).is_ok());
}

/// `cargo test --release -- --ignored --nocapture` says how long it takes. The random
/// sound has some five times the bytes of a game's music, so it is no easier.
#[test]
#[ignore = "a measurement"]
fn ninety_seconds_of_stereo() {
    let (config, data) = stream(9, STEREO, 90 * 48_000);
    let file = wave(STEREO, config, &data.concat(), Around::default());
    let start = std::time::Instant::now();
    let sound = all_of(&file).unwrap();
    println!(
        "{:.1} s of sound, {} bytes: {:.0} ms",
        sound.frames.len() as f64 / 48_000.0,
        file.len(),
        start.elapsed().as_secs_f64() * 1000.0
    );
}
