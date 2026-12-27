//! Made-up streams of every sort, compared with what LibAtrac9 makes of them, and what
//! the file around a stream says about it.

mod support;

use shelf_sound::at9::{Error, Sound, decode};
use support::{Around, Encoder, Kind, Rng, checksum, wave};

/// Seed, rate, layout and size of the superframe (see `Kind`), and the checksum of the
/// samples that LibAtrac9's C version (commit efca2e3a) decoded from that stream.
const REFERENCE: [(u64, u32, u32, u32, u64); 24] = [
    (1, 7, 0, 0, 0x8fbb4c514af174a5),
    (2, 7, 0, 2, 0xe89928718e821001),
    (3, 7, 1, 0, 0x9ffdc4a5fe210632),
    (4, 7, 1, 2, 0x4e940ba7256881d1),
    (5, 7, 2, 0, 0x8d4e6d81135b4dfc),
    (6, 7, 2, 2, 0x3b36e9a818adf949),
    (7, 6, 0, 0, 0x2af848af9709e171),
    (8, 6, 0, 2, 0x4815d3dc322e1481),
    (9, 6, 1, 0, 0x22fa68840f2f2c2b),
    (10, 6, 1, 2, 0x853f04b32038ad1f),
    (11, 6, 2, 0, 0x8fe605c1e9bf5ab5),
    (12, 6, 2, 2, 0x0b0ccfc2d6067dae),
    (13, 9, 0, 0, 0xa980677be9fd5d71),
    (14, 9, 0, 2, 0x45930aae3539af75),
    (15, 9, 1, 0, 0x0e30bcd65930d518),
    (16, 9, 1, 2, 0xb99a90f648a2c567),
    (17, 9, 2, 0, 0x8ecb38f7fe0ca641),
    (18, 9, 2, 2, 0x9f67e10978fae34c),
    (19, 8, 0, 0, 0xf0a283159dac7219),
    (20, 8, 0, 2, 0xb980eb2e94f7b765),
    (21, 8, 1, 0, 0x6066a8e24740b281),
    (22, 8, 1, 2, 0xf06b4608d9d59489),
    (23, 8, 2, 0, 0xcf4beb80522fe003),
    (24, 8, 2, 2, 0x8208baa931a5294a),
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
    // Damage that comes after the part that is asked for does no harm, even in a short sound
    // whose last superframe has it.
    let (config, mut short) = stream(6, STEREO, 1024);
    let good = all_of(&wave(STEREO, config, &short.concat(), Around::default())).unwrap();
    // Room for each of its four frames, but less than they need.
    let size = short[0].len() / 8 * 4;
    short[0].truncate(size);
    let config = Encoder::new(STEREO).config(size).0;
    let cut = wave(STEREO, config, &short.concat(), Around::default());
    assert_eq!(all_of(&cut), Err(Error::Damaged));
    assert_eq!(
        decode(&cut, 256, &|| true).unwrap().frames,
        good.frames[..256]
    );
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
