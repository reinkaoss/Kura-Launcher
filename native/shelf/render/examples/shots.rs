//! Draws the shelf to PNG files and prints how long each step takes.
//! `cargo run --release --example shots -- <covers dir> <out dir> [threads] [background]`
//!
//! The first word of a file's name says which box it goes in (`ps5`, `ps4`,
//! `switch2`, `switch`, `n64`, anything else is an app). `<name>-hero.jpg` is the
//! wide picture of that game, and an empty file is a game without a cover.
//!
//! `still-NN.png` is the shelf at rest on each game with its own backdrop (or
//! `background` for all of them), `move-N.png` are frames of one step to the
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

/// The boxes of `src/lib/systems.ts` that the samples need.
fn spec(name: &str) -> CaseSpec {
    let c = |s| parse_hex(s).unwrap();
    let keep = |label: &str, w, d, plastic, band, color, ink| CaseSpec {
        kind: Kind::Keep,
        w,
        h: 170.0,
        d,
        lip: 3.0,
        hinge: 1.2,
        bevel: 0.9,
        radius: 3.5,
        spine_radius: 1.6,
        plastic: c(plastic),
        band,
        band_at: Band::Top,
        band_color: c(color),
        band_end: c(color),
        rule: c(color),
        centred: false,
        ink: c(ink),
        label: label.into(),
    };
    let carton = |label: &str, w, h, d, plastic| CaseSpec {
        kind: Kind::Carton,
        h,
        radius: 0.6,
        spine_radius: 0.6,
        bevel: 0.35,
        ..keep(label, w, d, plastic, 0.0, "#000000", "#ffffff")
    };
    match name.split(['-', '_']).next().unwrap_or_default() {
        "ps5" => CaseSpec {
            rule: c("#124290"),
            ..keep("PS5", 135.0, 14.0, "#2a6fd6", 18.5, "#f4f6f8", "#111111")
        },
        "ps4" => CaseSpec {
            band_end: c("#0190d6"),
            rule: c("#e8f0f8"),
            ..keep("PS4", 135.0, 14.0, "#0f57b8", 18.3, "#0055a6", "#ffffff")
        },
        "switch2" | "sw2" => CaseSpec {
            centred: true,
            ..keep("Switch 2", 105.0, 10.0, "#d7101c", 20.5, "#e70013", "#ffffff")
        },
        "switch" => CaseSpec {
            band_at: Band::Corner,
            ..keep("Switch", 105.0, 10.0, "#c7ccd1", 22.0, "#e70013", "#ffffff")
        },
        "n64" => carton("N64", 179.0, 127.0, 30.0, "#3a3a3a"),
        // A built-in app: a thin square tile with round corners.
        _ => CaseSpec {
            radius: 15.0,
            spine_radius: 15.0,
            bevel: 0.8,
            ..carton("", 118.0, 118.0, 7.0, "#1b2230")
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
    let mut backdrops = Vec::new();
    let mut painting: Vec<f32> = Vec::new();
    let read = |file: &Path| {
        let bytes = std::fs::read(file).ok().filter(|b| !b.is_empty())?;
        Some(Bitmap::decode(&bytes).unwrap())
    };
    let given = args.get(4).map(|file| read(Path::new(file)).unwrap());
    for file in &files {
        let name = file.file_stem().unwrap().to_string_lossy();
        let spec = spec(&name);
        let cover = read(file);
        let title = name.replace(['-', '_'], " ");
        let t = Instant::now();
        let p = compose(&spec, &Inputs { title: &title, cover: cover.as_ref(), art: false, logo: None });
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
        let hero = read(&file.with_file_name(format!("{name}-hero.jpg")));
        let t = Instant::now();
        let backdrop = match (given.as_ref().or(hero.as_ref()), &cover) {
            (Some(wide), _) => Backdrop::picture(SIZE.0, SIZE.1, wide, false),
            (None, Some(cover)) if !spec.label.is_empty() => Backdrop::blurred(SIZE.0, SIZE.1, cover),
            _ => Backdrop::tinted(SIZE.0, SIZE.1, p.accent),
        };
        painting.push(t.elapsed().as_secs_f32() * 1000.0);
        backdrops.push(backdrop);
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

    painting.sort_by(f32::total_cmp);
    println!("backdrops: {:.1} ms in the middle, {:.1} ms at most", painting[painting.len() / 2], painting[painting.len() - 1]);
    let renderer = Renderer::new(threads);
    let mut stage = Stage::new(SIZE.0, SIZE.1);
    stage.set(specs, 0);
    for (i, m) in made.iter().enumerate() {
        stage.put(i, Some(m.clone()));
    }
    let settle = |stage: &mut Stage| while stage.step(1.0 / 60.0) {};
    let shot = |stage: &Stage, name: &str, game: usize| -> f32 {
        let backdrop = &backdrops[game.min(backdrops.len() - 1)];
        let behind = Behind { old: backdrop, new: backdrop, fade: 1.0, dim: stage.dim() };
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
    for i in 0..files.len() {
        stage.focus(i);
        settle(&mut stage);
        let ms = shot(&stage, &format!("still-{i:02}.png"), i);
        println!("still-{i:02}.png: {ms:.2} ms a frame on {threads} threads");
    }
    stage.focus(0);
    settle(&mut stage);
    stage.focus(1);
    let mut slowest = 0.0f32;
    for i in 0..6 {
        for _ in 0..3 {
            stage.step(1.0 / 60.0);
        }
        slowest = slowest.max(shot(&stage, &format!("move-{i}.png"), 1));
    }
    println!("move-N.png: up to {slowest:.2} ms a frame while moving");
    settle(&mut stage);
    stage.focus(3);
    settle(&mut stage);
    stage.lift(true);
    settle(&mut stage);
    shot(&stage, "panel.png", 3);
}
