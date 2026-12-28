//! Finds named files in a resource container ("RCOF", version 0x110), the format
//! the console keeps its interface pictures, texts and sounds in.
//!
//! Everything is little endian. The header is 0x50 bytes: the magic, the version,
//! then an offset and a size for each of nine tables, in this order: tree, ids,
//! hashed ids, strings, wide strings, hashes, integers, floats, files. The files
//! are the last table and nearly all of the container, so the few hundred
//! kilobytes before them are enough to know where every file is.
//!
//! The tree is a run of elements. Each has 28 bytes (where its name is in the
//! strings, how many attributes it has, and five links to its neighbours, which
//! a walk from start to end does not need), then 16 bytes for each attribute:
//! where its name is in the strings, its type, and two values. A sound is
//! `<sounddata id="snd_enter" type="sound/vag" src=.../>`: `id` points at a record
//! of the ids, which is 4 bytes for the element it belongs to and then the text,
//! and `src` is an offset and a size in the files.

use std::ops::Range;

use crate::Error;

/// How much of the file [`head_len`] wants to see.
pub const HEADER: usize = 0x50;
/// The most [`head_len`] asks for. On firmware 13.42 it is about 200 KB.
pub const MAX_HEAD: usize = 4 << 20;

const VERSION: u32 = 0x110;
const ELEMENT: usize = 28;
const ATTRIBUTE: usize = 16;

/// The types of attribute that matter here. An `id` is either the element's own
/// or a reference to another's; both point at the same kind of record.
const FILE: u32 = 8;
const ID: u32 = 9;
const ID_REF: u32 = 10;

/// Where the tables that [`find`] reads are in the container.
struct Tables {
    tree: Range<u64>,
    ids: Range<u64>,
    strings: Range<u64>,
    files: Range<u64>,
}

impl Tables {
    fn read(first: &[u8]) -> Result<Tables, Error> {
        let header = first.get(..HEADER).ok_or(Error::Truncated)?;
        if !header.starts_with(b"RCOF") || word(header, 4) != Some(VERSION) {
            return Err(Error::Unknown);
        }
        let table = |index: usize| {
            let at = u64::from(word(header, 8 + 8 * index).ok_or(Error::Truncated)?);
            let size = u64::from(word(header, 12 + 8 * index).ok_or(Error::Truncated)?);
            Ok(at..at + size)
        };
        Ok(Tables {
            tree: table(0)?,
            ids: table(1)?,
            strings: table(3)?,
            files: table(8)?,
        })
    }

    /// Where the last table that [`find`] reads ends. The files start behind it, so
    /// that whoever reads the container as a stream never has to go back.
    fn end(&self) -> Result<usize, Error> {
        let tables = [&self.tree, &self.ids, &self.strings];
        let end = tables
            .iter()
            .fold(HEADER as u64, |end, table| end.max(table.end));
        if end > MAX_HEAD as u64 {
            return Err(Error::TooLarge);
        }
        if end > self.files.start {
            return Err(Error::Damaged);
        }
        Ok(end as usize)
    }

    /// The place in the container of a file, given its place in the files.
    fn file(&self, at: u32, size: u32) -> Result<Range<u64>, Error> {
        let start = self.files.start + u64::from(at);
        let end = start + u64::from(size);
        if end > self.files.end {
            return Err(Error::Damaged);
        }
        Ok(start..end)
    }
}

/// How many bytes from the start of the container [`find`] needs, going by its
/// first [`HEADER`] bytes.
pub fn head_len(first: &[u8]) -> Result<usize, Error> {
    Tables::read(first)?.end()
}

/// Where the files called `names` are in the container, in the order of `names`.
/// `head` is the start of the container, at least [`head_len`] bytes of it. Every
/// place is behind those bytes. Two names can share one place, and places need not
/// be in the order of the names, so sort them before reading them from a stream.
pub fn find(head: &[u8], names: &[&str]) -> Result<Vec<Option<Range<u64>>>, Error> {
    let tables = Tables::read(head)?;
    let head = head.get(..tables.end()?).ok_or(Error::Truncated)?;
    let (ids, strings) = (part(head, &tables.ids)?, part(head, &tables.strings)?);
    let mut found = vec![None; names.len()];
    let mut tree = part(head, &tables.tree)?;
    while tree.len() >= ELEMENT {
        let (attributes, rest) = element(tree).ok_or(Error::Damaged)?;
        tree = rest;
        let Some((id, at, size)) = named_file(attributes, strings) else {
            continue;
        };
        for (name, place) in names.iter().zip(&mut found) {
            if place.is_none() && is(ids, id.saturating_add(4), name) {
                *place = Some(tables.file(at, size)?);
            }
        }
    }
    Ok(found)
}

/// Splits the first element off the tree: its attributes, and what follows it.
fn element(tree: &[u8]) -> Option<(&[u8], &[u8])> {
    let count = word(tree, 4)? as usize;
    tree.get(ELEMENT..)?
        .split_at_checked(count.checked_mul(ATTRIBUTE)?)
}

/// The place of an element's id, and the offset and size of its file.
fn named_file(attributes: &[u8], strings: &[u8]) -> Option<(u32, u32, u32)> {
    let (mut id, mut file) = (None, None);
    for attribute in attributes.as_chunks::<ATTRIBUTE>().0 {
        let name = word(attribute, 0)?;
        let (first, second) = (word(attribute, 8)?, word(attribute, 12)?);
        match word(attribute, 4)? {
            ID | ID_REF if is(strings, name, "id") => id = Some(first),
            FILE if is(strings, name, "src") => file = Some((first, second)),
            _ => {}
        }
    }
    let (at, size) = file?;
    Some((id?, at, size))
}

/// Whether the text at `at` is `text`. It never looks for the end of the text in
/// the table: in a damaged file that could be megabytes away, for every element.
fn is(table: &[u8], at: u32, text: &str) -> bool {
    table
        .get(at as usize..)
        .and_then(|from| from.strip_prefix(text.as_bytes()))
        .is_some_and(|after| after.first() == Some(&0))
}

fn part<'a>(head: &'a [u8], table: &Range<u64>) -> Result<&'a [u8], Error> {
    head.get(table.start as usize..table.end as usize)
        .ok_or(Error::Truncated)
}

fn word(bytes: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_le_bytes(*bytes.get(at..)?.first_chunk()?))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::{Dice, clip, console, encode};
    use crate::{hevag, testing::header};

    fn sounds() -> Vec<(&'static str, Vec<u8>)> {
        let clip = |name: &str, length: usize| header(name, 48_000, 2, vec![0; 32 * length]);
        vec![
            ("snd_focus_move", clip("psfx_focus_move", 3)),
            ("snd_focus_move_vibration", clip("psfx_focus_move_v", 4)),
            ("snd_enter", clip("psfx_enter", 5)),
            ("snd_cancel", clip("psfx_cancel", 6)),
        ]
    }

    #[test]
    fn finds_sounds_by_name() {
        let sounds = sounds();
        let file = console(&sounds);
        let head = head_len(&file[..0x80]).unwrap();
        assert!(head < file.len());
        let names = ["snd_cancel", "snd_focus", "snd_focus_move", "snd_enter"];
        let found = find(&file[..head], &names).unwrap();
        // The whole file will do as well.
        assert_eq!(found, find(&file, &names).unwrap());
        assert_eq!(found[1], None);
        for (place, sound) in found.iter().flatten().zip([3, 0, 2]) {
            assert_eq!(
                file[place.start as usize..place.end as usize],
                sounds[sound].1
            );
        }
        assert_eq!(find(&file, &[]).unwrap(), []);
    }

    #[test]
    fn a_picture_is_its_plain_size() {
        // `src_4k` comes first in the tree, and is not `src`.
        let file = console(&sounds());
        let place = find(&file, &["snd"]).unwrap().remove(0).unwrap();
        let place = place.start as usize..place.end as usize;
        assert_eq!(file[place], *b"a picture");
    }

    #[test]
    fn from_the_file_to_the_speaker() {
        let wave = |i: usize| ((i as f64 / 9.0).sin() * 8000.0) as i16;
        let (frames, heard) = encode(&(0..560).map(wave).collect::<Vec<_>>());
        let mut sounds = sounds();
        sounds[2].1 = clip("psfx_enter", 48_000, &[frames.clone(), frames]);
        let file = console(&sounds);
        let head = &file[..head_len(&file[..HEADER]).unwrap()];
        let place = find(head, &["snd_enter"]).unwrap().remove(0).unwrap();
        let bytes = &file[place.start as usize..place.end as usize];
        let sound = hevag::decode(bytes).unwrap();
        let left: Vec<i16> = sound.frames.iter().skip(28).map(|f| f[0]).collect();
        assert_eq!(left, heard);
        // A packed file is told from a plain one by how it starts.
        let place = find(head, &["en-GB"]).unwrap().remove(0).unwrap();
        let bytes = &file[place.start as usize..place.end as usize];
        assert_eq!(hevag::decode(bytes), Err(Error::Unknown));
    }

    #[test]
    fn refuses_what_it_cannot_read() {
        let file = console(&sounds());
        let head = head_len(&file).unwrap();
        assert_eq!(head_len(&file[..HEADER - 1]), Err(Error::Truncated));
        assert_eq!(
            find(&file[..head - 1], &["snd_enter"]),
            Err(Error::Truncated)
        );
        let with = |at: usize, word: u32| {
            let mut bad = file.clone();
            bad[at..at + 4].copy_from_slice(&word.to_le_bytes());
            bad
        };
        assert_eq!(head_len(&with(0, 0)), Err(Error::Unknown));
        assert_eq!(head_len(&with(4, 0x100)), Err(Error::Unknown));
        // A table behind the data, or a size that makes no sense.
        for at in [8, 12, 0x10, 0x14, 0x20, 0x24] {
            assert_eq!(head_len(&with(at, 40 << 20)), Err(Error::TooLarge));
            assert_eq!(head_len(&with(at, u32::MAX)), Err(Error::TooLarge));
        }
        // Files that start before the tables end.
        assert_eq!(head_len(&with(8 + 8 * 8, 0x60)), Err(Error::Damaged));
        // An element with more attributes than there is room for.
        let bad = with(HEADER + 4, u32::MAX);
        assert_eq!(find(&bad, &["snd_enter"]), Err(Error::Damaged));
        // A sound that reaches past the end of the files.
        let bad = with(8 + 8 * 8 + 4, 64);
        assert_eq!(find(&bad, &["snd_enter"]), Err(Error::Damaged));
    }

    #[test]
    fn survives_damaged_files() {
        let mut dice = Dice(1);
        let good = console(&sounds());
        let names = ["snd_focus_move", "snd_enter", "snd_cancel", "none", ""];
        let head = head_len(&good).unwrap();
        let (mut read, mut refused) = (0, 0);
        for _ in 0..200_000 {
            let mut bad = good[..head].to_vec();
            for _ in 0..1 + dice.below(4) {
                // A third of the damage goes to the header.
                let limit = [HEADER, head, head][dice.below(3)];
                let at = dice.below(limit / 4) * 4;
                let word = match dice.below(4) {
                    0 => dice.roll() as u32,
                    1 => dice.below(good.len()) as u32,
                    2 => u32::MAX - dice.below(64) as u32,
                    _ => 1 << dice.below(32),
                };
                bad[at..at + 4].copy_from_slice(&word.to_le_bytes());
            }
            bad.truncate(head - dice.below(2) * dice.below(head));
            let _ = head_len(&bad);
            match find(&bad, &names) {
                Ok(found) => {
                    read += 1;
                    assert_eq!(found.len(), names.len());
                    let head = head_len(&bad).unwrap() as u64;
                    let sane = |place: &Range<u64>| head <= place.start && place.start <= place.end;
                    assert!(found.iter().flatten().all(sane));
                }
                Err(_) => refused += 1,
            }
        }
        assert!(read > 1000 && refused > 1000, "{read} {refused}");
    }

    /// The largest head there can be, made to be slow: nothing but elements that
    /// have a file, whose names never end.
    #[test]
    fn is_quick_with_the_worst_file() {
        let mut head = vec![b'i'; MAX_HEAD];
        head[..8].copy_from_slice(b"RCOF\x10\x01\0\0");
        let half = (MAX_HEAD / 2) as u32;
        let tree = (half - HEADER as u32) / 60 * 60;
        let tables = [[HEADER as u32, tree], [half, half], [0, 0], [half, half]];
        for (i, word) in tables.as_flattened().iter().enumerate() {
            head[8 + 4 * i..12 + 4 * i].copy_from_slice(&word.to_le_bytes());
        }
        let texts = MAX_HEAD / 2;
        head[texts..texts + 8].copy_from_slice(b"id\0\0src\0");
        let element = [0u32, 2, 0, 0, 0, 0, 0, 0, 9, 8, 0, 4, 8, 0, 0];
        let bytes: Vec<u8> = element.iter().flat_map(|w| w.to_le_bytes()).collect();
        for at in (HEADER..texts - bytes.len()).step_by(bytes.len()) {
            head[at..at + bytes.len()].copy_from_slice(&bytes);
        }
        let names = ["iiiiiiiiiiiiiiiiiiiiiiiiiiiiiiii"; 40];
        let start = std::time::Instant::now();
        let found = find(&head, &names).unwrap();
        println!("{:?}", start.elapsed());
        assert!(found.iter().all(Option::is_none));
        assert!(start.elapsed().as_millis() < 1000);
    }
}
