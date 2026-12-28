//! Intentionally narrow MP4 reader. Only a single silent, contiguous AVC track,
//! regular timestamps and small progressive 8-bit 4:2:0 pictures are accepted.
use crate::{
    backdrop::{Backdrop, movie_frame},
    texture::Bitmap,
};
use rust_h264::{
    decoder::{Frame, OrderedDecoder},
    nal::{NalUnitType, parse_avcc, parse_avcc_config},
    sps::parse_sps,
};

fn number(data: &[u8], at: usize) -> Option<usize> {
    Some(u32::from_be_bytes(data.get(at..at + 4)?.try_into().ok()?) as usize)
}

fn unique<'a>(mut data: &'a [u8], tag: &[u8; 4]) -> Option<&'a [u8]> {
    let mut found = None;
    while !data.is_empty() {
        let size = number(data, 0)?;
        let body = data.get(8..size)?;
        if data.get(4..8)? == tag && found.replace(body).is_some() {
            return None;
        }
        data = data.get(size..)?;
    }
    found
}

fn paint(f: Frame) -> Option<Backdrop> {
    let (w, h) = (f.width as usize, f.height as usize);
    if w == 0
        || h == 0
        || w > 1280
        || h > 720
        || w % 2 != 0
        || h % 2 != 0
        || f.bit_depth != 8
        || f.y.len() != w * h
        || f.u.len() != w * h / 4
        || f.v.len() != w * h / 4
    {
        return None;
    }
    let mut bitmap = Bitmap::new(f.width, f.height, [255; 4]);
    for (y, row) in bitmap.px.chunks_exact_mut(w).enumerate() {
        let k = y / 2 * (w / 2);
        for (x, p) in row.iter_mut().enumerate() {
            let a = (f.y[y * w + x] as i32 - 16) * 298 + 128;
            let b = f.u[k + x / 2] as i32 - 128;
            let c = f.v[k + x / 2] as i32 - 128;
            let v = |i: i32| ((a + i) >> 8).clamp(0, 255) as u8;
            *p = [v(409 * c), v(-100 * b - 208 * c), v(516 * b), 255];
        }
    }
    Some(movie_frame(&bitmap))
}

/// One pass. The caller blocks at the handoff, never buffering the decoded movie.
pub fn play(data: &[u8], mut emit: impl FnMut(Backdrop, f64) -> bool) -> Option<()> {
    if data.len() > 5 * 1024 * 1024 {
        return None;
    }
    let track = unique(unique(data, b"moov")?, b"trak")?;
    let media = unique(track, b"mdia")?;
    if unique(media, b"hdlr")?.get(8..12)? != b"vide" {
        return None;
    }
    let mdhd = unique(media, b"mdhd")?;
    if *mdhd.first()? != 0 {
        return None;
    }
    let table = unique(unique(media, b"minf")?, b"stbl")?;
    let desc = unique(table, b"stsd")?;
    let avc = unique(desc.get(8..)?, b"avc1")?;
    let config = parse_avcc_config(unique(avc.get(78..)?, b"avcC")?).ok()?;
    let times = unique(table, b"stts")?;
    let count = number(times, 8)?;
    let fps = number(mdhd, 12)? as f64 / number(times, 12)? as f64;
    if number(times, 4)? != 1
        || !(2..=300).contains(&count)
        || !(23.0..=30.1).contains(&fps)
        || config.length_size != 4
    {
        return None;
    }
    let mut decoder = OrderedDecoder::with_max_depth(2);
    if config.sps_nals.len() != 1
        || config.pps_nals.len() != 1
        || !matches!(config.sps_nals[0].nal_unit_type, NalUnitType::Sps)
        || !matches!(config.pps_nals[0].nal_unit_type, NalUnitType::Pps)
    {
        return None;
    }
    let s = parse_sps(&config.sps_nals[0].rbsp).ok()?;
    if s.pic_width_in_mbs_minus1 >= 80
        || s.pic_height_in_map_units_minus1 >= 45
        || !s.frame_mbs_only_flag
        || s.chroma_format_idc != 1
        || s.bit_depth_luma_minus8 != 0
        || s.bit_depth_chroma_minus8 != 0
        || s.max_num_ref_frames > 5
        || s.max_num_reorder_frames.unwrap_or(2) > 2
    {
        return None;
    }
    for n in config.sps_nals.iter().chain(&config.pps_nals) {
        decoder.decode_nal(n).ok()?;
    }
    let mut bytes = unique(data, b"mdat")?;
    let mut frames = 0;
    let mut units = 0;
    let mut show = |f| {
        frames += 1;
        (frames <= count && emit(paint(f)?, fps)).then_some(())
    };
    while !bytes.is_empty() {
        units += 1;
        if units > count * 12 {
            return None;
        }
        let end = 4 + number(bytes, 0)?;
        let units = parse_avcc(bytes.get(..end)?, 4);
        let [n] = units.as_slice() else { return None };
        match n.nal_unit_type {
            NalUnitType::Slice | NalUnitType::SliceIdr => {
                for f in decoder.decode_nal(n).ok()? {
                    show(f)?;
                }
            }
            NalUnitType::Sei | NalUnitType::AccessUnitDelimiter | NalUnitType::FillerData => (),
            _ => return None,
        }
        bytes = bytes.get(end..)?;
    }
    for f in decoder.flush() {
        show(f)?;
    }
    (frames == count).then_some(())
}

#[test]
fn rejects_corrupt_or_missing_movies() {
    for data in [
        b"".as_slice(),
        b"not video",
        b"\0\0\0\0moov",
        b"\xff\xff\xff\xffmdat",
        b"\0\0\0\x08moov",
    ] {
        assert!(play(data, |_, _| panic!("bad frame")).is_none());
    }
}
