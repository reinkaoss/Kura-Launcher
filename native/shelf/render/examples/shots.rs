//! Draws the shelf to PNG files and prints how long each step takes.
//! `cargo run --release --example shots -- <covers dir> <out dir> [threads] [background]`
//!
//! `row.png` is the shelf at rest, `move-N.png` are frames of one step to the
//! right, `panel.png` has the case in focus held beside the Options panel.

use std::path::Path;
use std::sync::Arc;
use std::time::Instant;

use shelf_render::backdrop::Backdrop;
use shelf_render::format::{Band, CaseSpec, Kind};
use shelf_render::print::{Inputs, compose};
use shelf_render::raster::{Behind, Renderer};
use shelf_render::shade::Art;
use shelf_render::sprite::draw;
use shelf_render::stage::{Sprites, Stage};
use shelf_render::texture::{Bitmap, Texture, encode, parse_hex};

const SIZE: (usize, usize) = (1920, 1080);

fn spec(i: usize) -> CaseSpec {
    let c = |s| parse_hex(s).unwrap();
    let keep = |label: &str, w, h, d, plastic, band, ink| CaseSpec {
        kind: Kind::Keep,
        w,
        h,
        d,
        lip: 3.0,
        hinge: 1.2,
        bevel: 0.9,
        radius: 4.0,
        spine_radius: 1.6,
        plastic: c(plastic),
        band: 17.8,
        band_at: Band::Top,
        band_color: c(band),
        band_end: c(band),
        rule: c("#124290"),
        centred: false,
        ink: c(ink),
        label: label.into(),
    };
    match i % 5 {
        0 => keep("PS5", 135.0, 170.0, 14.0, "#2a6fd6", "#f4f6f8", "#111111"),
        1 => keep("PS4", 135.0, 170.0, 14.0, "#0a4ea3", "#0a4ea3", "#ffffff"),
        2 => CaseSpec {
            centred: true,
            ..keep("Switch 2", 105.0, 170.0, 10.0, "#d7101c", "#d7101c", "#ffffff")
        },
        3 => CaseSpec {
            kind: Kind::Carton,
            w: 179.0,
            h: 127.0,
            d: 30.0,
            radius: 0.6,
            spine_radius: 0.6,
            bevel: 0.35,
            band: 0.0,
            ..keep("N64", 0.0, 0.0, 0.0, "#3a3a3a", "#3a3a3a", "#ffffff")
        },
        // A built-in app: a thin square tile with round corners.
        _ => CaseSpec {
            kind: Kind::Carton,
            w: 118.0,
            h: 118.0,
            d: 7.0,
            radius: 15.0,
            spine_radius: 15.0,
            bevel: 0.8,
            band: 0.0,
            label: String::new(),
            ..keep("", 0.0, 0.0, 0.0, "#1b2230", "#1b2230", "#ffffff")
        },
    }
    .sanitised()
}

fn save(path: &Path, px: &[u8]) {
    let rgb: Vec<u8> = px.as_chunks::<4>().0.iter().flat_map(|p| [p[0], p[1], p[2]]).collect();
    image::save_buffer(path, &rgb, SIZE.0 as u32, SIZE.1 as u32, image::ColorType::Rgb8).unwrap();
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let (covers, out) = (Path::new(&args[1]), Path::new(&args[2]));
    let threads = args.get(3).map_or(4, |t| t.parse().unwrap());
    let mut files: Vec<_> = std::fs::read_dir(covers)
        .unwrap()
        .map(|e| e.unwrap().path())
        .filter(|p| p.extension().is_some_and(|e| e == "png" || e == "jpg"))
        .filter(|p| !p.to_string_lossy().contains("-hero"))
        .collect();
    files.sort();
    let (small, large) = Stage::scales(SIZE.1);
    let one = Renderer::new(1);
    let mut specs = Vec::new();
    let mut made = Vec::new();
    let (mut printing, mut drawing) = (0.0, 0.0);
    // Every third game has no picture, to show the printed title.
    for (i, file) in files.iter().enumerate() {
        let spec = spec(i);
        let cover = (i % 3 != 2).then(|| Bitmap::decode(&std::fs::read(file).unwrap()).unwrap());
        let title = file.file_stem().unwrap().to_string_lossy().replace('-', " ");
        let t = Instant::now();
        let p = compose(&spec, &Inputs { title: &title, cover: cover.as_ref() });
        let [r, g, b] = encode(p.accent * 0.3);
        let art = Art {
            front: Arc::new(Texture::new(p.front)),
            spine: Arc::new(Texture::new(p.spine)),
            back: Arc::new(Texture::new(Bitmap::new(4, 4, [r, g, b, 255]))),
        };
        printing += t.elapsed().as_secs_f32();
        let t = Instant::now();
        let sprites = Sprites {
            small: draw(&one, &spec, &art, small, 0.0),
            large: draw(&one, &spec, &art, large, 1.0),
            accent: p.accent,
        };
        drawing += t.elapsed().as_secs_f32();
        specs.push(Arc::new(spec));
        made.push(Arc::new(sprites));
    }
    let n = files.len().max(1) as f32;
    let bytes: usize = made.iter().map(|m| m.bytes()).sum();
    println!(
        "{} cases: {:.1} ms to print, {:.1} ms to draw on one thread, {:.2} MB each",
        files.len(),
        printing * 1000.0 / n,
        drawing * 1000.0 / n,
        bytes as f32 / n / (1 << 20) as f32,
    );

    let backdrop = match args.get(4) {
        Some(file) => Backdrop::picture(SIZE.0, SIZE.1, &Bitmap::decode(&std::fs::read(file).unwrap()).unwrap()),
        None => Backdrop::tinted(SIZE.0, SIZE.1, made.first().map_or_else(Default::default, |m| m.accent)),
    };
    let renderer = Renderer::new(threads);
    let mut stage = Stage::new(SIZE.0, SIZE.1);
    stage.set(specs, 0);
    for (i, m) in made.iter().enumerate() {
        stage.put(i, Some(m.clone()));
    }
    let settle = |stage: &mut Stage| while stage.step(1.0 / 60.0) {};
    let shot = |stage: &Stage, name: &str| -> f32 {
        let behind = Behind { old: &backdrop, new: &backdrop, fade: 1.0, dim: stage.dim() };
        let mut px = Vec::new();
        let mut times: Vec<f32> = (0..9)
            .map(|_| {
                let t = Instant::now();
                renderer.compose(&stage.scene(behind), &mut px);
                t.elapsed().as_secs_f32() * 1000.0
            })
            .collect();
        times.sort_by(f32::total_cmp);
        save(&out.join(name), &px);
        times[4]
    };
    settle(&mut stage);
    println!("row.png: {:.2} ms a frame on {threads} threads", shot(&stage, "row.png"));
    stage.focus(1);
    let mut slowest = 0.0f32;
    for i in 0..6 {
        for _ in 0..3 {
            stage.step(1.0 / 60.0);
        }
        slowest = slowest.max(shot(&stage, &format!("move-{i}.png")));
    }
    println!("move-N.png: up to {slowest:.2} ms a frame while moving");
    settle(&mut stage);
    stage.focus(3);
    settle(&mut stage);
    shot(&stage, "third.png");
    stage.lift(true);
    settle(&mut stage);
    shot(&stage, "panel.png");
}
