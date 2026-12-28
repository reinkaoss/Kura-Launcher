//! Makes a copy of a picture that fills the screen and has little more to it than that. The
//! console's own backgrounds are 4K, of up to 12 MB: too much to read again for each game that
//! comes into focus.

use std::io::Cursor;

use image::ExtendedColorType;
use image::codecs::jpeg::JpegEncoder;
use png::{Decoder, Transformations};

use crate::texture::MOST_ACROSS;

/// Nothing to be seen of it behind a shelf.
const QUALITY: u8 = 88;

/// A PNG as a JPEG, by the whole number that brings it closest to `width` and `height` without
/// falling short of them. It is read line by line: a 4K picture takes 100 MB to unpack at once,
/// and running out of memory ends the app.
pub fn shrink(png: &[u8], width: u32, height: u32) -> Result<Vec<u8>, String> {
    let mut decoder = Decoder::new(Cursor::new(png));
    decoder.set_transformations(Transformations::normalize_to_color8());
    let mut picture = decoder.read_info().map_err(|e| e.to_string())?;
    let info = picture.info();
    let (w, h) = (info.width, info.height);
    if w > MOST_ACROSS || h > MOST_ACROSS {
        return Err(format!("{w} x {h} is too large"));
    }
    if info.interlaced {
        return Err("its lines are not in order".into());
    }
    let by = (w / width.max(1)).min(h / height.max(1)).max(1) as usize;
    let (across, down) = (w as usize / by, h as usize / by);
    if across == 0 || down == 0 {
        return Err("it is empty".into());
    }
    let samples = picture.output_color_type().0.samples();
    // Grey has one for all three colours. What comes after the colours is how clear it is.
    let channels = if samples < 3 { [0, 0, 0] } else { [0, 1, 2] };
    let mut rgb = Vec::with_capacity(across * down * 3);
    let mut sums = vec![[0u32; 3]; across];
    for y in 0..down * by {
        let row = picture.next_row().map_err(|e| e.to_string())?.ok_or("it ends too soon")?;
        for (sum, square) in sums.iter_mut().zip(row.data().chunks_exact(samples * by)) {
            for px in square.chunks_exact(samples) {
                for (s, c) in sum.iter_mut().zip(channels) {
                    *s += u32::from(px[c]);
                }
            }
        }
        if (y + 1) % by == 0 {
            let all = (by * by) as u32;
            for sum in &mut sums {
                rgb.extend(sum.map(|s| ((s + all / 2) / all) as u8));
                *sum = [0; 3];
            }
        }
    }
    let mut jpeg = Vec::new();
    JpegEncoder::new_with_quality(&mut jpeg, QUALITY)
        .encode(&rgb, across as u32, down as u32, ExtendedColorType::Rgb8)
        .map_err(|e| e.to_string())?;
    Ok(jpeg)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::texture::Bitmap;
    use png::{BitDepth, ColorType, Encoder};

    fn png(w: u32, h: u32, colour: ColorType, px: impl Fn(u32, u32) -> Vec<u8>) -> Vec<u8> {
        let mut file = Vec::new();
        let mut encoder = Encoder::new(&mut file, w, h);
        encoder.set_color(colour);
        encoder.set_depth(BitDepth::Eight);
        let all: Vec<u8> = (0..h).flat_map(|y| (0..w).map(move |x| (x, y))).flat_map(|(x, y)| px(x, y)).collect();
        encoder.write_header().unwrap().write_image_data(&all).unwrap();
        file
    }

    fn near(a: [u8; 4], b: [u8; 3]) -> bool {
        a.iter().zip(b).all(|(a, b)| a.abs_diff(b) < 8)
    }

    #[test]
    fn halves_a_picture_twice_as_large_as_the_screen() {
        // Red on the left and blue on the right, each of two shades in turn.
        let whole = png(384, 216, ColorType::Rgb, |x, y| {
            let shade = if (x + y) % 2 == 0 { 100 } else { 200 };
            if x < 192 { vec![shade, 0, 0] } else { vec![0, 0, shade] }
        });
        let small = Bitmap::decode(&shrink(&whole, 192, 108).unwrap()).unwrap();
        assert_eq!((small.w, small.h), (192, 108));
        assert!(near(small.get(20, 50), [150, 0, 0]), "{:?}", small.get(20, 50));
        assert!(near(small.get(170, 50), [0, 0, 150]), "{:?}", small.get(170, 50));
    }

    #[test]
    fn never_falls_short_of_the_screen() {
        let size = |w, h| {
            let file = shrink(&png(w, h, ColorType::Grayscale, |_, _| vec![90]), 192, 108).unwrap();
            let b = Bitmap::decode(&file).unwrap();
            (b.w, b.h)
        };
        assert_eq!(size(192, 108), (192, 108));
        assert_eq!(size(256, 144), (256, 144));
        assert_eq!(size(384, 120), (384, 120), "a strip");
        assert_eq!(size(577, 325), (192, 108), "what is left over is cut off");
        assert_eq!(size(20, 10), (20, 10));
    }

    #[test]
    fn reads_every_kind_of_colour() {
        for (colour, px, want) in [
            (ColorType::Grayscale, vec![90], [90, 90, 90]),
            (ColorType::GrayscaleAlpha, vec![90, 255], [90, 90, 90]),
            (ColorType::Rgba, vec![10, 90, 200, 255], [10, 90, 200]),
        ] {
            let file = png(64, 36, colour, |_, _| px.clone());
            let b = Bitmap::decode(&shrink(&file, 32, 18).unwrap()).unwrap();
            assert!(near(b.get(9, 9), want), "{colour:?}: {:?}", b.get(9, 9));
        }
    }

    #[test]
    fn says_so_when_it_cannot_be_read() {
        let whole = png(64, 36, ColorType::Rgb, |x, y| vec![x as u8, y as u8, (x * y) as u8]);
        assert!(shrink(&whole[..whole.len() / 2], 32, 18).is_err(), "cut short");
        assert!(shrink(b"not a picture", 32, 18).is_err());
        assert!(shrink(&[], 32, 18).is_err());
        let wide = png(MOST_ACROSS + 1, 1, ColorType::Grayscale, |_, _| vec![0]);
        assert!(shrink(&wide, 32, 18).unwrap_err().contains("too large"));
    }
}
