//! Draws the shelf to PNG files and prints how long each step takes.
//! `cargo run --release --example shots -- <covers dir> <out dir> [threads] [console logos dir]`
//!
//! The first word of a file's name says which box it goes in (`ps5`, `ps4`,
//! `switch2`, `switch`, `n64`, anything else is an app). `<name>-hero.jpg` is the
//! wide picture of that game, and an empty file is a game without a cover.
//!
//! For each view, `<view>-NN.png` is the shelf at rest on a game, `<view>-move-N.png` are
//! frames of one step to the right and `<view>-panel.png` has it moved over for a panel. The
//! games that have a picture stand before it in the view with the disc.
//! `change-N.png` are frames from one view to the next, and `picture-N.png` a game's own
//! picture behind instead of the waves.

use std::path::Path;
use std::sync::Arc;
use std::time::Instant;

use shelf_render::backdrop::{Backdrop, Text};
use shelf_render::disc;
use shelf_render::format::{Band, CaseSpec, Kind};
use shelf_render::print::{Inputs, compose};
use shelf_render::raster::{Behind, Renderer};
use shelf_render::shade::Art;
use shelf_render::sprite::draw;
use shelf_render::stage::{Case, Stage, View};
use shelf_render::texture::{Bitmap, Texture, encode, parse_hex};
use shelf_render::waves::Waves;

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
        disc: 0.0,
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
            disc: 120.0,
            ..keep("PS5", 135.0, 14.0, "#2a6fd6", 18.5, "#f4f6f8", "#111111")
        },
        "ps4" => CaseSpec {
            band_end: c("#0190d6"),
            rule: c("#e8f0f8"),
            disc: 120.0,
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
        .filter(|p| !["-hero", "-logo"].iter().any(|s| p.to_string_lossy().contains(s)))
        .collect();
    files.sort();
    let one = Renderer::new(1);
    let (mut specs, mut made) = (Vec::new(), Vec::new());
    let (mut printing, mut drawing) = (0.0, 0.0);
    let mut pictures = Vec::new();
    let mut beside = Vec::new();
    let mut discs = Vec::new();
    let read = |file: &Path| {
        let bytes = std::fs::read(file).ok().filter(|b| !b.is_empty())?;
        Some(Bitmap::decode(&bytes).unwrap())
    };
    for file in &files {
        let name = file.file_stem().unwrap().to_string_lossy();
        let spec = spec(&name);
        let cover = read(file);
        let title = name.split_once(['-', '_']).map_or(name.to_string(), |(_, t)| t.replace(['-', '_'], " "));
        let logo = args.get(4).and_then(|d| {
            read(&Path::new(d).join(format!("{}.png", name.split(['-', '_']).next().unwrap())))
        });
        let wordmark = read(&file.with_file_name(format!("{name}-logo.png")));
        let t = Instant::now();
        let p = compose(
            &spec,
            &Inputs {
                title: &title,
                cover: cover.as_ref(),
                art: false,
                logo: logo.as_ref(),
                wordmark: wordmark.as_ref(),
            },
        );
        let [r, g, b] = encode(p.colours[0] * 0.3);
        let art = Art {
            front: Arc::new(Texture::new(p.front)),
            spine: Arc::new(Texture::new(p.spine)),
            back: Arc::new(Texture::new(Bitmap::new(4, 4, [r, g, b, 255]))),
        };
        printing += t.elapsed().as_secs_f32();
        let t = Instant::now();
        let faces = draw(&one, &spec, &art, Stage::scale(SIZE.1));
        drawing += t.elapsed().as_secs_f32();
        if let Some(wide) = read(&file.with_file_name(format!("{name}-hero.jpg"))) {
            pictures.push((specs.len(), Backdrop::picture(SIZE.0, SIZE.1, &wide, false, Text::Below)));
            beside.push((specs.len(), Backdrop::picture(SIZE.0, SIZE.1, &wide, false, Text::Beside)));
            if spec.disc > 0.0 {
                let scale = Stage::disc_scale(&spec, SIZE.1);
                discs.push((specs.len(), Arc::new(disc::draw(&wide, spec.disc, scale))));
            }
        }
        specs.push(Arc::new(spec));
        made.push(Arc::new(Case { faces, colours: p.colours }));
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

    let renderer = Renderer::new(threads);
    let mut stage = Stage::new(SIZE.0, SIZE.1);
    stage.set(specs, 0);
    for (i, m) in made.iter().enumerate() {
        stage.put(i, Some(m.clone()));
    }
    // The one of the game in focus only, as in the app.
    let turn = |stage: &mut Stage, i: usize| {
        stage.focus(i);
        if let Some((_, face)) = discs.iter().find(|(game, _)| *game == i) {
            stage.disc(i, face.clone());
        }
    };
    let mut waves = Waves::new(SIZE.0, SIZE.1);
    let settle = |stage: &mut Stage, waves: &mut Waves| {
        while stage.step(1.0 / 60.0) {}
        waves.tint(stage.colours().unwrap());
        waves.settle();
        waves.step(7.0, true);
    };
    let shot = |stage: &Stage, behind: Behind, name: &str| -> f32 {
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
    let t = Instant::now();
    for _ in 0..100 {
        waves.step(1.0 / 60.0, true);
    }
    println!("waves: {:.2} ms to move them", t.elapsed().as_secs_f32() * 10.0);
    for (view, name) in
        [(View::Showcase, "showcase"), (View::Bookshelf, "bookshelf"), (View::Disc, "disc")]
    {
        stage.view(view, true);
        for i in 0..files.len() {
            turn(&mut stage, i);
            settle(&mut stage, &mut waves);
            let behind = match beside.iter().find(|(game, _)| *game == i) {
                Some((_, p)) if view == View::Disc => Behind::Pictures { old: p, new: p, fade: 1.0 },
                _ => Behind::Waves(&waves),
            };
            let ms = shot(&stage, behind, &format!("{name}-{i:02}.png"));
            println!("{name}-{i:02}.png: {ms:.2} ms a frame on {threads} threads");
        }
        let from = files.len() / 3;
        turn(&mut stage, from);
        settle(&mut stage, &mut waves);
        turn(&mut stage, from + 1);
        let mut slowest = 0.0f32;
        for i in 0..if view == View::Disc { 12 } else { 6 } {
            for _ in 0..3 {
                stage.step(1.0 / 60.0);
            }
            slowest = slowest.max(shot(&stage, Behind::Waves(&waves), &format!("{name}-move-{i}.png")));
        }
        println!("{name}-move-N.png: up to {slowest:.2} ms a frame while moving");
        settle(&mut stage, &mut waves);
        stage.aside(true);
        settle(&mut stage, &mut waves);
        shot(&stage, Behind::Waves(&waves), &format!("{name}-panel.png"));
        stage.aside(false);
        settle(&mut stage, &mut waves);
    }
    stage.view(View::Showcase, false);
    for i in 0..6 {
        for _ in 0..5 {
            stage.step(1.0 / 60.0);
        }
        shot(&stage, Behind::Waves(&waves), &format!("change-{i}.png"));
    }
    for (n, (game, picture)) in pictures.iter().enumerate() {
        stage.focus(*game);
        settle(&mut stage, &mut waves);
        let behind = Behind::Pictures { old: picture, new: picture, fade: 1.0 };
        shot(&stage, behind, &format!("picture-{n}.png"));
    }
}
