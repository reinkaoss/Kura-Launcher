//! Files that mean harm, or were merely cut or garbled: whatever they hold, the answer
//! is a sound or an error. `cargo test` checks sums and shifts as well, so an overflow
//! fails here too.

mod support;

use shelf_sound::at9::decode;
use support::{Around, Encoder, Kind, Rng, wave};

/// Where the sound begins in the files made here, after all the headers.
const SOUND: usize = 168;
/// Enough to get well past the first second, where damage begins to be put up with.
const MOST: usize = 60_000;

fn try_it(file: &[u8]) -> bool {
    let sound = decode(file, MOST, &|| true);
    if let Ok(s) = &sound {
        assert!(!s.frames.is_empty() && s.frames.len() <= MOST);
        assert!(s.looping.is_none_or(|(a, b)| a < b && b <= s.frames.len()));
    }
    sound.is_ok()
}

/// A file of each kind, some shorter than a second and some longer.
fn files(rng: &mut Rng) -> Vec<Vec<u8>> {
    let kinds = (0..48).map(|n| Kind {
        rate: 6 + n % 4,
        layout: n / 4 % 3,
        frames: n / 12,
    });
    let make = |kind: Kind| {
        let mut encoder = Encoder::new(kind);
        let samples = if rng.chance(25) { 50_000 } else { 3000 };
        let count = samples / (kind.frame_samples() << kind.frames) + 1;
        let (config, data) = encoder.stream(rng, count, 24);
        let around = Around {
            fact: Some((samples as u32, 256)),
            looping: Some((256, samples as u32 + 255)),
        };
        wave(kind, config, &data.concat(), around)
    };
    kinds.map(make).collect()
}

#[test]
fn garbled_files_never_panic() {
    let mut rng = Rng(1);
    let files = files(&mut rng);
    assert!(files.iter().all(|f| try_it(f)));
    assert!(files.iter().all(|f| &f[SOUND - 8..SOUND - 4] == b"data"));
    let mut fine = 0;
    for round in 0..12_000 {
        let mut file = files[round % files.len()].clone();
        let n = file.len();
        match rng.below(6) {
            // The headers.
            0 => (0..1 + rng.below(4)).for_each(|_| file[rng.below(160)] = rng.next() as u8),
            // The four bytes with the layout, which change the meaning of all the rest.
            1 => file[64 + rng.below(4)] ^= 1 << rng.below(8),
            // The sound.
            2 | 3 => {
                for _ in 0..1 + rng.below(40) {
                    file[SOUND + rng.below(n - SOUND)] ^= 1 << rng.below(8);
                }
            }
            4 => {
                file[SOUND..].fill_with(|| rng.next() as u8);
                // Hardly any frame begins with these two set.
                file[SOUND] &= 0x3f;
            }
            _ => file.truncate(rng.below(n)),
        }
        fine += usize::from(try_it(&file));
    }
    // Neither all nor none of them may still be fit to hear.
    assert!((100..11_000).contains(&fine), "{fine}");
}

/// Every layout there is, with bytes from nowhere behind it.
#[test]
fn random_sound_never_panics() {
    let mut rng = Rng(2);
    for round in 0..20_000 {
        let kind = Kind::any(&mut rng);
        let config = (0xfe00_0000 | (rng.next() as u32 >> 8)).to_be_bytes();
        let (config, _) = match round % 2 {
            0 => (config, 0),
            _ => Encoder::new(kind).config(1 + rng.below(400)),
        };
        let mut data = vec![0; rng.below(3000)];
        data.fill_with(|| rng.next() as u8);
        // Random bits hardly ever open a frame well, so help them.
        if let Some(first) = data.first_mut() {
            *first &= 0x3f;
        }
        try_it(&wave(kind, config, &data, Around::default()));
    }
}

#[test]
fn sizes_that_lie_are_found_out() {
    // A superframe of 8 frames in 8 bytes: two megabytes promise three hours of sound.
    let kind = Kind {
        rate: 7,
        layout: 0,
        frames: 3,
    };
    let (config, size) = Encoder::new(kind).config(1);
    assert_eq!(size, 8);
    let around = Around {
        fact: Some((u32::MAX, 0)),
        looping: Some((0, u32::MAX)),
    };
    let file = wave(kind, config, &vec![0; 2 << 20], around);
    assert!(!try_it(&file));
}
