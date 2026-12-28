//! Composes the printed parts of a case: fits a scan or digital art to the
//! front, and draws the header strip and the spine that art sources lack.

use std::sync::{Mutex, OnceLock};

use swash::scale::{Render, ScaleContext, Source};
use swash::zeno::Format;
use swash::{FontRef, GlyphId};

use crate::format::{Band, CaseSpec, Kind};
use crate::math::{V3, mix, smoothstep, v3};
use crate::texture::{Bitmap, encode, to_linear};

static BOLD: &[u8] = include_bytes!("../assets/Inter-Bold.ttf");
static SEMI: &[u8] = include_bytes!("../assets/Inter-SemiBold.ttf");

/// Print resolution of the front and of the narrower spine: a little finer than
/// the largest size a case is shown at.
const DPMM: f32 = 4.0;
const SPINE_DPMM: f32 = 7.0;
/// How far a scan's shape may be off the printed sheet's: scans of real boxes are
/// within 0.03, and a digital 2:3 cover is 0.062 off a DVD case at the closest.
const SCAN: f32 = 0.05;
/// Art is cropped to fill the cover when at least this much of it is kept. Square
/// art keeps 0.61 on the narrowest case.
const KEPT: f32 = 0.5;
/// Spines narrower than this, in millimetres, carry no text.
const SPINE_TEXT: f32 = 5.0;
/// From this width on there is room for two lines of it.
const SPINE_TWO: f32 = 20.0;
/// A game's logo stands on a spine when it is at least this many times as wide as high:
/// the lettering of others would be too small to read.
const WORDMARK: f32 = 3.6;
/// How light the ground of a spine may be, so that white letters stand out on it.
const GROUND: (f32, f32) = (0.014, 0.062);

pub struct Inputs<'a> {
    pub title: &'a str,
    /// Box scan, digital cover or console icon.
    pub cover: Option<&'a Bitmap>,
    /// It is known to be no scan, whatever its shape.
    pub art: bool,
    /// The console's logo on a clear background, for the header strip and the top of the
    /// spine. Its name in plain letters stands there without one.
    pub logo: Option<&'a Bitmap>,
    /// The game's own logo, for the spine.
    pub wordmark: Option<&'a Bitmap>,
}

pub struct Printed {
    pub front: Bitmap,
    pub spine: Bitmap,
    /// What the cover is known by, for the light behind and the controller's.
    pub colours: [V3; 2],
}

pub fn compose(spec: &CaseSpec, i: &Inputs) -> Printed {
    let colours = colours(spec, i.cover);
    Printed {
        front: front(spec, i, colours[0]),
        spine: spine(spec, i, colours[0]),
        colours,
    }
}

/// The two colours a case is known by: from its cover, or else its system's. The second
/// one is another when the cover has another, and close to the first when it has not.
pub fn colours(spec: &CaseSpec, cover: Option<&Bitmap>) -> [V3; 2] {
    cover.map_or_else(|| [house_colour(spec); 2], vivid)
}

/// What a cover without a picture is printed on: the more colourful of the band
/// and the plastic, dark enough for a white title and light enough to be told from black.
fn house_colour(spec: &CaseSpec) -> V3 {
    let chroma = |c: V3| c.x.max(c.y).max(c.z) - c.x.min(c.y).min(c.z);
    let c = if chroma(spec.band_color) >= chroma(spec.plastic) {
        spec.band_color
    } else {
        spec.plastic
    };
    let light = luma(c);
    if light < 0.001 {
        return v3(0.06, 0.06, 0.06);
    }
    c * (light.clamp(0.06, 0.16) / light)
}

/// A cover without a picture always has a strip that names the system: the one of its
/// boxes, or a plain one when they have none, or only a corner that the title would touch.
fn with_strip(spec: &CaseSpec) -> CaseSpec {
    let none = spec.band <= 0.0;
    if spec.label.is_empty() || !(none || matches!(spec.band_at, Band::Corner)) {
        return spec.clone();
    }
    let mut s = CaseSpec { band: 18.0, band_at: Band::Top, ..spec.clone() };
    if none {
        s.band_color = v3(0.88, 0.90, 0.93);
        s.band_end = s.band_color;
        s.rule = s.band_color;
        s.ink = v3(0.008, 0.009, 0.012);
    } else {
        s.rule = s.band_color;
    }
    s
}

fn size((w, h): (f32, f32), dpmm: f32) -> (u32, u32) {
    (
        ((w * dpmm) as u32).clamp(8, 1400),
        ((h * dpmm) as u32).clamp(8, 1400),
    )
}

/// True when the art already has the shape of this system's printed sheet, i.e. it
/// is a scan with its own header strip.
fn is_scan(b: &Bitmap, ratio: f32) -> bool {
    let r = b.w as f32 / b.h as f32;
    (r / ratio - 1.0).abs() < SCAN
}

fn front(spec: &CaseSpec, i: &Inputs, accent: V3) -> Bitmap {
    let stand_in;
    let spec = if i.cover.is_none() {
        stand_in = with_strip(spec);
        &stand_in
    } else {
        spec
    };
    let (w, h) = size(spec.front_size(), DPMM);
    if let Some(c) = i.cover
        && !i.art
        && is_scan(c, spec.front_ratio())
    {
        return scaled(c, crop_to(c, w as f32 / h as f32), w, h);
    }
    let mut out = Bitmap::new(w, h, [0, 0, 0, 255]);
    let most = if matches!(spec.band_at, Band::Left) { w } else { h };
    let band = ((spec.band * h as f32 / spec.front_size().1) as u32).min(most.saturating_sub(1));
    let body = match spec.band_at {
        Band::Top => (0, band as i32, w, h - band),
        Band::Left => (band as i32, 0, w - band, h),
        Band::Corner => (0, 0, w, h),
    };
    match i.cover {
        Some(c) => place(&mut out, c, body),
        None => plain(&mut out, body, i.title, accent),
    }
    if band > 0 {
        branding(&mut out, spec, band, i.logo);
    }
    out
}

/// A cover for a game nobody has a picture of: its title, set like a book jacket.
fn plain(out: &mut Bitmap, body: (i32, i32, u32, u32), title: &str, accent: V3) {
    let (x, y, w, h) = body;
    let (wf, hf) = (w as f32, h as f32);
    // Light falls from the top left; the far corner goes dark.
    for j in 0..h {
        for i in 0..w {
            let (u, v) = (i as f32 / wf, j as f32 / hf);
            let fall = mix(0.78, 0.10, smoothstep(0.0, 1.0, v));
            let lit = smoothstep(0.75, 0.0, u * 0.55 + v) * 0.20;
            let c = encode(accent * (fall + lit) + v3(lit, lit, lit) * 0.12);
            put(out, x + i as i32, y + j as i32, [c[0], c[1], c[2], 255]);
        }
    }
    let white = v3(1.0, 1.0, 1.0);
    let m = wf * 0.09;
    let (px, lines) = fit(title, wf - 2.0 * m, hf * 0.34, wf * 0.135, 4);
    let mut ty = y as f32 + hf * 0.12;
    for l in &lines {
        ty += px * 1.16;
        text(out, BOLD, l, x as f32 + m, ty - px * 0.2, px, white, Turn::None);
    }
    let rule = (hf * 0.006).max(2.0) as u32;
    let tint = accent * (0.9 / luma(accent).max(0.02)).min(6.0);
    fill(out, ((x as f32 + m) as i32, (ty + px * 0.42) as i32, (wf * 0.16) as u32, rule), tint.lerp(white, 0.35));
}

/// Fits a logo into the middle of `(x, y, w, h)`, or to its left when not `centred`.
/// All of it takes the colour `ink`, or keeps its own without one.
fn emblem(
    out: &mut Bitmap,
    logo: &Bitmap,
    area: (f32, f32, f32, f32),
    centred: bool,
    ink: Option<V3>,
) {
    let (x, y, w, h) = area;
    let k = (w / logo.w as f32).min(h / logo.h as f32);
    let (lw, lh) = (((logo.w as f32 * k) as u32).max(1), ((logo.h as f32 * k) as u32).max(1));
    let left = x + if centred { (w - lw as f32) * 0.5 } else { 0.0 };
    let (left, top) = (left.round() as i32, (y + (h - lh as f32) * 0.5).round() as i32);
    let lut = to_linear();
    // Averages what falls on each pixel, so that thin lines stay smooth.
    let n = (1.0 / k).ceil().clamp(2.0, 8.0) as u32;
    for oy in 0..lh {
        for ox in 0..lw {
            let (mut c, mut a) = (V3::ZERO, 0.0);
            for j in 0..n {
                for i in 0..n {
                    let at = |o: u32, s: u32, most: u32| {
                        (((o as f32 + (s as f32 + 0.5) / n as f32) / k) as u32).min(most - 1)
                    };
                    let p = logo.get(at(ox, i, logo.w), at(oy, j, logo.h));
                    let here = f32::from(p[3]) / 255.0;
                    a += here;
                    c = c + v3(lut[p[0] as usize], lut[p[1] as usize], lut[p[2] as usize]) * here;
                }
            }
            if a == 0.0 {
                continue;
            }
            let (px, py) = (left + ox as i32, top + oy as i32);
            if px < 0 || py < 0 || px as u32 >= out.w || py as u32 >= out.h {
                continue;
            }
            let own = ink.unwrap_or(c * (1.0 / a));
            let p = out.get(px as u32, py as u32);
            let under = v3(lut[p[0] as usize], lut[p[1] as usize], lut[p[2] as usize]);
            let e = encode(under.lerp(own, a / (n * n) as f32));
            put(out, px, py, [e[0], e[1], e[2], 255]);
        }
    }
}

/// The colour for a logo that is only a shape. One on a field of its own keeps its colours.
fn shape_ink(logo: &Bitmap, ink: V3) -> Option<V3> {
    (!is_solid(logo)).then_some(ink)
}

/// Whether a logo brings its own background: then its corners are not clear.
fn is_solid(logo: &Bitmap) -> bool {
    let (r, b) = (logo.w - 1, logo.h - 1);
    [(0, 0), (r, 0), (0, b), (r, b)].iter().all(|&(x, y)| logo.get(x, y)[3] > 200)
}

fn branding(out: &mut Bitmap, spec: &CaseSpec, band: u32, logo: Option<&Bitmap>) {
    let (w, h) = (out.w, out.h);
    let rule = (0.7 * DPMM) as u32;
    let label = |room: f32, px: f32| px.min(room / width(BOLD, &spec.label, 1.0).max(0.1));
    match spec.band_at {
        Band::Top => {
            across(out, (0, 0, w, band), spec.band_color, spec.band_end);
            fill(out, (0, (band - rule.min(band)) as i32, w, rule), spec.rule);
            if let Some(logo) = logo {
                let (b, side) = ((band - rule.min(band)) as f32, band as f32 * 0.42);
                let tall = b * if is_solid(logo) { 1.0 } else { 0.54 };
                let room = (side, (b - tall) * 0.5, w as f32 - 2.0 * side, tall);
                return emblem(out, logo, room, spec.centred, shape_ink(logo, spec.ink));
            }
            let px = label(w as f32 * 0.8, band as f32 * 0.52);
            let x = if spec.centred {
                (w as f32 - width(BOLD, &spec.label, px)) * 0.5
            } else {
                band as f32 * 0.42
            };
            let y = (band - rule.min(band)) as f32 * 0.5 + px * 0.36;
            text(out, BOLD, &spec.label, x, y, px, spec.ink, Turn::None);
        }
        Band::Left => {
            gradient(out, (0, 0, band, h), spec.band_color, spec.band_end);
            fill(out, ((band - rule.min(band)) as i32, 0, rule, h), spec.rule);
            // Sideways it would have to be turned: plain letters do there.
            let px = label(h as f32 * 0.9, band as f32 * 0.58);
            let x = band as f32 * 0.5 + px * 0.36;
            let y = (h as f32 + width(BOLD, &spec.label, px)) * 0.5;
            text(out, BOLD, &spec.label, x, y, px, spec.ink, Turn::Up);
        }
        Band::Corner => {
            fill(out, (0, 0, band, band), spec.band_color);
            if let Some(logo) = logo {
                let edge = band as f32 * if is_solid(logo) { 0.0 } else { 0.14 };
                let side = band as f32 - 2.0 * edge;
                return emblem(out, logo, (edge, edge, side, side), true, shape_ink(logo, spec.ink));
            }
            let px = label(band as f32 * 0.8, band as f32 * 0.3);
            let x = (band as f32 - width(BOLD, &spec.label, px)) * 0.5;
            text(out, BOLD, &spec.label, x, band as f32 * 0.5 + px * 0.36, px, spec.ink, Turn::None);
        }
    }
}

/// A left-to-right blend.
fn across(out: &mut Bitmap, (x, y, w, h): (i32, i32, u32, u32), from: V3, to: V3) {
    for i in 0..w {
        let c = from.lerp(to, i as f32 / w.max(1) as f32);
        fill(out, (x + i as i32, y, 1, h), c);
    }
}

/// Reads top to bottom, like every spine sold in the UK and US.
fn spine(spec: &CaseSpec, i: &Inputs, accent: V3) -> Bitmap {
    let (w, h) = size(spec.spine_size(), SPINE_DPMM);
    let base = match spec.kind {
        Kind::Keep => {
            let light = luma(accent).max(1e-3);
            accent * (light.clamp(GROUND.0, GROUND.1) / light)
        }
        Kind::Carton => i.cover.map_or(accent, edge_colour),
    };
    let mut out = Bitmap::new(w, h, [0, 0, 0, 255]);
    gradient(&mut out, (0, 0, w, h), base * 1.12, base * 0.82);
    if spec.spine_size().0 < SPINE_TEXT {
        return out;
    }
    let ink = if luma(base) < 0.18 { v3(0.92, 0.92, 0.92) } else { v3(0.01, 0.01, 0.012) };
    let head = spine_head(&mut out, spec, i.logo, ink);
    let (wide, start) = (w as f32, head + h as f32 * 0.03);
    let room = h as f32 * 0.97 - start;
    if let Some((logo, ink)) = i.wordmark.and_then(|logo| lettering(logo, base)) {
        let (tall, long) = (wide * 0.74, room * 0.72);
        return {
            emblem(&mut out, &logo, ((wide - tall) * 0.5, start, tall, long.max(room)), true, ink);
            out
        };
    }
    let baseline = |px: f32| wide * 0.5 - px * 0.36;
    let middle = |s: &str, px: f32| start + (room - width(SEMI, s, px)).max(0.0) * 0.5;
    let px = (wide * 0.54).min(room / width(SEMI, i.title, 1.0).max(0.1));
    if px >= wide * 0.40 || spec.spine_size().0 < SPINE_TWO {
        let px = px.max(wide * 0.36);
        let title = ellipsis(SEMI, i.title, px, room);
        let y = middle(&title, px);
        text(&mut out, SEMI, &title, baseline(px), y, px, ink, Turn::Down);
        return out;
    }
    // On a thick side a long title has two lines, the first one to the right.
    let mut px = wide * 0.32;
    while px > wide * 0.24 && wrap(SEMI, i.title, px, room).len() > 2 {
        px -= wide * 0.01;
    }
    let mut lines = wrap(SEMI, i.title, px, room);
    if lines.len() > 2 {
        let rest = lines.split_off(1).join(" ");
        lines.push(ellipsis(SEMI, &rest, px, room));
    }
    let half = (lines.len() - 1) as f32 * 0.5;
    for (n, line) in lines.iter().enumerate() {
        let x = baseline(px) + (half - n as f32) * px * 1.2;
        text(&mut out, SEMI, line, x, middle(line, px), px, ink, Turn::Down);
    }
    out
}

/// What names the system at the top of a spine: its symbol or short name in a square, or
/// else all of its logo or its name, turned like the title. Tells how far down that goes.
fn spine_head(out: &mut Bitmap, spec: &CaseSpec, logo: Option<&Bitmap>, ink: V3) -> f32 {
    let (w, square, long) = (out.w as f32, out.w as f32 * 1.02, out.h as f32 * 0.20);
    let printed = spec.band > 0.0;
    let ink = if printed { spec.ink } else { ink };
    let field = |out: &mut Bitmap, tall: f32| {
        if printed {
            fill(out, (0, 0, out.w, tall as u32), spec.band_color);
        }
        tall
    };
    let own = logo.is_some_and(is_solid);
    let logo_ink = (!own).then_some(ink);
    let fits = |s: &Bitmap| (0.55..=1.7).contains(&(s.w as f32 / s.h as f32));
    match logo.map(|l| symbol(l).unwrap_or_else(|| trimmed(l))) {
        Some(logo) if fits(&logo) => {
            let tall = field(out, square);
            let edge = w * if own { 0.0 } else { 0.15 };
            emblem(out, &logo, (edge, edge, w - 2.0 * edge, tall - 2.0 * edge), true, logo_ink);
            tall
        }
        Some(logo) => {
            let (tall, side) = (field(out, long), w * 0.56);
            let area = ((w - side) * 0.5, tall * 0.08, side, tall * 0.84);
            emblem(out, &turned(&logo), area, true, logo_ink);
            tall
        }
        None if spec.label.is_empty() => 0.0,
        None => {
            let wide = width(BOLD, &spec.label, 1.0).max(0.1);
            let px = w * 0.84 / wide;
            if px >= w * 0.26 {
                let (tall, px) = (field(out, square), px.min(w * 0.40));
                let x = (w - wide * px) * 0.5;
                text(out, BOLD, &spec.label, x, tall * 0.5 + px * 0.36, px, ink, Turn::None);
                return tall;
            }
            let (tall, px) = (field(out, long), (w * 0.50).min(long * 0.84 / wide));
            let y = (tall - wide * px) * 0.5;
            text(out, BOLD, &spec.label, w * 0.5 - px * 0.36, y, px, ink, Turn::Down);
            tall
        }
    }
}

fn cut(b: &Bitmap, (x, y, w, h): (u32, u32, u32, u32)) -> Bitmap {
    let mut out = Bitmap::new(w.max(1), h.max(1), [0; 4]);
    for j in 0..out.h {
        for i in 0..out.w {
            put(&mut out, i as i32, j as i32, b.get((x + i).min(b.w - 1), (y + j).min(b.h - 1)));
        }
    }
    out
}

/// Without the clear space around it.
fn trimmed(b: &Bitmap) -> Bitmap {
    let [x, y, w, h] = b.drawn();
    let of = |part: f32, all: u32| (part * all as f32).round() as u32;
    cut(b, (of(x, b.w), of(y, b.h), of(w, b.w), of(h, b.h)))
}

/// A quarter clockwise: what read from left to right then reads from top to bottom.
fn turned(b: &Bitmap) -> Bitmap {
    let mut out = Bitmap::new(b.h, b.w, [0; 4]);
    for y in 0..b.h {
        for x in 0..b.w {
            put(&mut out, (b.h - 1 - y) as i32, x as i32, b.get(x, y));
        }
    }
    out
}

/// The symbol that stands at the left of a wide logo, higher than the name beside it and
/// further from it than letters are from each other.
fn symbol(logo: &Bitmap) -> Option<Bitmap> {
    let logo = trimmed(logo);
    if (logo.w as f32) < logo.h as f32 * 1.7 {
        return None;
    }
    let clear = |x: &u32| (0..logo.h).all(|y| logo.get(*x, y)[3] < 40);
    let (mut end, mut next) = (0, 0);
    while next - end < logo.h.div_ceil(5) {
        end = (next..logo.w).find(clear)?;
        next = (end..logo.w).find(|x| !clear(x))?;
    }
    let (first, rest) = (trimmed(&cut(&logo, (0, 0, end, logo.h))), trimmed(&cut(&logo, (next, 0, logo.w - next, logo.h))));
    let shape = first.w as f32 / first.h as f32;
    ((0.6..1.6).contains(&shape) && first.h as f32 >= rest.h as f32 * 1.12).then_some(first)
}

/// A game's logo turned for a spine of the colour `base`, if it can be read there: in its
/// own colours, or in white when it is nothing but dark letters.
fn lettering(logo: &Bitmap, base: V3) -> Option<(Bitmap, Option<V3>)> {
    if is_solid(logo) {
        return None;
    }
    let logo = trimmed(logo);
    if (logo.w as f32) < logo.h as f32 * WORDMARK {
        return None;
    }
    let lut = to_linear();
    let (mut sum, mut colour, mut weight) = (0.0, 0.0, 0.0f32);
    for p in logo.px.iter().filter(|p| p[3] > 127) {
        sum += luma(v3(lut[p[0] as usize], lut[p[1] as usize], lut[p[2] as usize]));
        colour += f32::from(p[0].max(p[1]).max(p[2]) - p[0].min(p[1]).min(p[2])) / 255.0;
        weight += 1.0;
    }
    let (light, colour) = (sum / weight.max(1.0), colour / weight.max(1.0));
    let contrast = |a: f32, b: f32| (a.max(b) + 0.05) / (a.min(b) + 0.05);
    if contrast(light, luma(base)) >= 3.0 {
        return Some((turned(&logo), None));
    }
    let plain = light < 0.05 && colour < 0.08 && luma(base) < 0.18;
    plain.then(|| (turned(&logo), Some(v3(0.92, 0.92, 0.92))))
}

/// Draws `art` into `area`, edge to edge. Only a shape far from it, such as a wide
/// banner, is shown whole over a blurred copy of itself.
fn place(out: &mut Bitmap, art: &Bitmap, area: (i32, i32, u32, u32)) {
    let (x, y, w, h) = area;
    let ratio = w as f32 / h as f32;
    let own = art.w as f32 / art.h as f32;
    let kept = (own / ratio).min(ratio / own);
    if kept >= KEPT {
        blit(out, &scaled(art, best_part(art, ratio), w, h), x, y);
        return;
    }
    // A tiny copy scaled back up is a cheap wide blur.
    let tiny = scaled(art, crop_to(art, ratio), 12, 12);
    let mut backdrop = scaled(&tiny, (0.0, 0.0, 12.0, 12.0), w, h);
    for p in &mut backdrop.px {
        for c in &mut p[..3] {
            *c = (u16::from(*c) * 3 / 5) as u8;
        }
    }
    blit(out, &backdrop, x, y);
    let k = (w as f32 / art.w as f32).min(h as f32 / art.h as f32);
    let (aw, ah) = (
        ((art.w as f32 * k) as u32).clamp(1, w),
        ((art.h as f32 * k) as u32).clamp(1, h),
    );
    let whole = scaled(art, (0.0, 0.0, art.w as f32, art.h as f32), aw, ah);
    blit(
        out,
        &whole,
        x + (w - aw) as i32 / 2,
        y + (h - ah) as i32 / 2,
    );
}

/// How much a cover may be squeezed to lose less of it. Nobody sees this little.
const SQUEEZE: f32 = 1.07;

/// The part of `art` to show in a frame of this shape. Of a picture that is too tall it
/// is the part with the most drawn in it: that is where the title is, at the top of
/// some covers and at the bottom of others.
pub fn best_part(art: &Bitmap, ratio: f32) -> (f32, f32, f32, f32) {
    let (w, h) = (art.w as f32, art.h as f32);
    let own = w / h;
    if own >= ratio {
        return crop_to(art, ratio * (own / ratio).min(SQUEEZE));
    }
    let tall = w / (ratio / (ratio / own).min(SQUEEZE));
    // What changes from one pixel to the next, for a sample of each row.
    let step = (art.w / 160).max(1);
    let light = |x: u32, y: u32| {
        let p = art.get(x, y);
        i64::from(p[0]) * 3 + i64::from(p[1]) * 6 + i64::from(p[2])
    };
    let mut sums = vec![0i64];
    for y in 0..art.h {
        let row: i64 = (step..art.w)
            .step_by(step as usize)
            .map(|x| (light(x, y) - light(x - step, y)).abs())
            // Letters stand out; grass and gravel do not.
            .filter(|d| *d > 500)
            .sum();
        sums.push(sums[y as usize] + row);
    }
    let size = (tall as usize).clamp(1, art.h as usize);
    let most = art.h as usize - size;
    // What stands right at an edge looks cut off, unless the picture itself ends there.
    let rim = size / 40;
    let held = |top: usize| {
        let from = if top == 0 { 0 } else { top + rim };
        let to = if top == most { top + size } else { top + size - rim };
        sums[to] - sums[from]
    };
    // Among equals the one nearest to the usual crop, a little above the middle.
    let usual = (most as f32 * 0.35) as usize;
    let enough = (0..=most).map(held).max().unwrap_or(0) * 97 / 100;
    let top = (0..=most).filter(|t| held(*t) >= enough).min_by_key(|t| t.abs_diff(usual));
    (0.0, top.unwrap_or(usual) as f32, w, tall.min(h))
}

/// The largest centred source rectangle with the given aspect ratio.
pub(crate) fn crop_to(b: &Bitmap, ratio: f32) -> (f32, f32, f32, f32) {
    let (w, h) = (b.w as f32, b.h as f32);
    if w / h > ratio {
        let cw = h * ratio;
        ((w - cw) / 2.0, 0.0, cw, h)
    } else {
        let ch = w / ratio;
        (0.0, (h - ch) * 0.35, w, ch)
    }
}

/// Box-filtered when shrinking, bilinear when growing. Transparent pixels go black.
pub(crate) fn scaled(b: &Bitmap, src: (f32, f32, f32, f32), w: u32, h: u32) -> Bitmap {
    let lut = to_linear();
    let (sx, sy) = (src.2 / w as f32, src.3 / h as f32);
    let (nx, ny) = (
        sx.ceil().clamp(1.0, 8.0) as u32,
        sy.ceil().clamp(1.0, 8.0) as u32,
    );
    let fetch = |x: f32, y: f32| {
        let (x, y) = (x - 0.5, y - 0.5);
        let (x0, y0) = (x.floor(), y.floor());
        let at = |xi: f32, yi: f32| {
            let p = b.get(
                (xi.max(0.0) as u32).min(b.w - 1),
                (yi.max(0.0) as u32).min(b.h - 1),
            );
            let a = f32::from(p[3]) / 255.0;
            v3(
                lut[p[0] as usize],
                lut[p[1] as usize],
                lut[p[2] as usize],
            ) * a
        };
        let (fx, fy) = (x - x0, y - y0);
        at(x0, y0)
            .lerp(at(x0 + 1.0, y0), fx)
            .lerp(at(x0, y0 + 1.0).lerp(at(x0 + 1.0, y0 + 1.0), fx), fy)
    };
    let mut out = Bitmap::new(w, h, [0, 0, 0, 255]);
    for y in 0..h {
        for x in 0..w {
            let mut c = V3::ZERO;
            for j in 0..ny {
                for i in 0..nx {
                    let u = src.0 + (x as f32 + (i as f32 + 0.5) / nx as f32) * sx;
                    let v = src.1 + (y as f32 + (j as f32 + 0.5) / ny as f32) * sy;
                    c = c + fetch(u, v);
                }
            }
            let e = encode(c * (1.0 / (nx * ny) as f32));
            out.px[(y * w + x) as usize] = [e[0], e[1], e[2], 255];
        }
    }
    out
}

fn blit(out: &mut Bitmap, src: &Bitmap, x: i32, y: i32) {
    for sy in 0..src.h {
        for sx in 0..src.w {
            put(out, x + sx as i32, y + sy as i32, src.get(sx, sy));
        }
    }
}

fn put(out: &mut Bitmap, x: i32, y: i32, c: [u8; 4]) {
    if x >= 0 && y >= 0 && (x as u32) < out.w && (y as u32) < out.h {
        out.px[y as usize * out.w as usize + x as usize] = c;
    }
}

fn fill(out: &mut Bitmap, area: (i32, i32, u32, u32), c: V3) {
    gradient(out, area, c, c);
}

fn gradient(out: &mut Bitmap, (x, y, w, h): (i32, i32, u32, u32), top: V3, bottom: V3) {
    for j in 0..h {
        let c = encode(top.lerp(bottom, j as f32 / h.max(2) as f32));
        for i in 0..w {
            put(out, x + i as i32, y + j as i32, [c[0], c[1], c[2], 255]);
        }
    }
}

pub fn luma(c: V3) -> f32 {
    c.dot(v3(0.2126, 0.7152, 0.0722))
}

/// The two hues that say most, each the average of its most colourful pixels: a stronger
/// tint than the plain mean, and one that opposite colours do not turn to mud.
fn vivid(b: &Bitmap) -> [V3; 2] {
    const HUES: usize = 12;
    let lut = to_linear();
    let step = (b.px.len() / 6000).max(1);
    let mut hues = [(V3::ZERO, 0.0f32); HUES];
    for p in b.px.iter().step_by(step) {
        let [r, g, bl] = [p[0], p[1], p[2]].map(|c| f32::from(c) / 255.0);
        let (hi, lo) = (r.max(g).max(bl), r.min(g).min(bl));
        let d = hi - lo;
        if d <= 0.0 {
            continue;
        }
        let hue = if hi == r {
            (g - bl) / d
        } else if hi == g {
            2.0 + (bl - r) / d
        } else {
            4.0 + (r - g) / d
        };
        let k = d * d * hi;
        let at = &mut hues[((hue / 6.0).rem_euclid(1.0) * HUES as f32) as usize % HUES];
        at.0 = at.0 + v3(lut[p[0] as usize], lut[p[1] as usize], lut[p[2] as usize]) * k;
        at.1 += k;
    }
    // Neighbours belong together: a colour is rarely all in one of them.
    let around = |i: usize| {
        [HUES - 1, 0, 1].iter().fold((V3::ZERO, 0.0), |sum, by| {
            let one = hues[(i + by) % HUES];
            (sum.0 + one.0, sum.1 + one.1)
        })
    };
    let most = |far: &dyn Fn(usize) -> bool| {
        (0..HUES).filter(|i| far(*i)).max_by(|a, b| around(*a).1.total_cmp(&around(*b).1)).unwrap_or(0)
    };
    let samples = b.px.len().div_ceil(step) as f32;
    let (mean, faint) = (b.mean(), samples * 6e-4);
    let colour = |i: usize| {
        let (sum, weight) = around(i);
        (sum + mean * faint) * (1.0 / (weight + faint))
    };
    let first = most(&|_| true);
    let apart = |i: usize| (i + HUES - first) % HUES;
    let second = most(&|i| (3..=HUES - 3).contains(&apart(i)));
    let one = colour(first);
    let enough = around(second).1 > (around(first).1 * 0.10).max(faint * 2.0);
    [one, if enough { colour(second) } else { one.lerp(mean, 0.35) }]
}

/// The colour along the left edge, which a carton's side panel continues.
fn edge_colour(b: &Bitmap) -> V3 {
    let lut = to_linear();
    let x = b.w / 60;
    let mut sum = V3::ZERO;
    for y in 0..b.h {
        let p = b.get(x, y);
        sum = sum
            + v3(
                lut[p[0] as usize],
                lut[p[1] as usize],
                lut[p[2] as usize],
            );
    }
    sum * (1.0 / b.h as f32)
}

// ── Text ──

fn font(data: &'static [u8]) -> FontRef<'static> {
    FontRef::from_index(data, 0).expect("bundled font")
}

/// Glyphs and advances at 1 px. Characters the font lacks are left out.
fn glyphs(data: &'static [u8], s: &str) -> Vec<(GlyphId, f32)> {
    let f = font(data);
    let (map, metrics) = (f.charmap(), f.glyph_metrics(&[]));
    let em = f32::from(f.metrics(&[]).units_per_em);
    s.chars()
        .filter_map(|c| match map.map(c) {
            0 => None,
            g => Some((g, metrics.advance_width(g) / em)),
        })
        .collect()
}

fn width(data: &'static [u8], s: &str, px: f32) -> f32 {
    glyphs(data, s).iter().map(|g| g.1).sum::<f32>() * px
}

fn wrap(data: &'static [u8], s: &str, px: f32, max: f32) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    for word in s.split_whitespace() {
        if let Some(last) = lines.last_mut() {
            let joined = format!("{last} {word}");
            if width(data, &joined, px) <= max {
                *last = joined;
                continue;
            }
        }
        lines.push(word.to_string());
    }
    lines
}

/// The largest size up to `px` at which `s` wraps into the box without cutting a word.
fn fit(s: &str, max_w: f32, max_h: f32, px: f32, max_lines: usize) -> (f32, Vec<String>) {
    let mut px = px;
    loop {
        let lines = wrap(BOLD, s, px, max_w);
        let ok = lines.len() <= max_lines
            && lines.len() as f32 * px * 1.16 <= max_h
            && lines.iter().all(|l| width(BOLD, l, px) <= max_w);
        if ok || px < 8.0 {
            return (px, lines);
        }
        px *= 0.93;
    }
}

fn ellipsis(data: &'static [u8], s: &str, px: f32, max: f32) -> String {
    if width(data, s, px) <= max {
        return s.to_string();
    }
    let mut t = s.to_string();
    while t.pop().is_some() {
        let candidate = format!("{}…", t.trim_end());
        if width(data, &candidate, px) <= max {
            return candidate;
        }
    }
    String::new()
}

/// Draws `s` with its baseline starting at `(x, y)`. When `down` is set the text
/// is turned a quarter clockwise: `x` runs down the bitmap and `y` is measured
/// from its left edge.
#[derive(Clone, Copy)]
enum Turn {
    None,
    /// Reads top to bottom.
    Down,
    /// Reads bottom to top.
    Up,
}

/// Draws one line whose baseline starts at `x`, `y`.
#[allow(clippy::too_many_arguments)]
fn text(out: &mut Bitmap, data: &'static [u8], s: &str, x: f32, y: f32, px: f32, ink: V3, turn: Turn) {
    static CTX: OnceLock<Mutex<ScaleContext>> = OnceLock::new();
    let mut ctx = CTX
        .get_or_init(|| Mutex::new(ScaleContext::new()))
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    let mut scaler = ctx.builder(font(data)).size(px).hint(false).build();
    let lut = to_linear();
    let mut pen = 0.0f32;
    for (g, adv) in glyphs(data, s) {
        let image = Render::new(&[Source::Outline])
            .format(Format::Alpha)
            .render(&mut scaler, g);
        if let Some(im) = image {
            for gy in 0..im.placement.height as i32 {
                for gx in 0..im.placement.width as i32 {
                    let a = im.data[(gy * im.placement.width as i32 + gx) as usize];
                    if a == 0 {
                        continue;
                    }
                    let along = pen.round() as i32 + im.placement.left + gx;
                    let up = im.placement.top - gy;
                    let (x, y) = (x.round() as i32, y.round() as i32);
                    let (ox, oy) = match turn {
                        Turn::None => (x + along, y - up),
                        Turn::Down => (x + up, y + along),
                        Turn::Up => (x - up, y - along),
                    };
                    if ox < 0 || oy < 0 || ox as u32 >= out.w || oy as u32 >= out.h {
                        continue;
                    }
                    let p = out.get(ox as u32, oy as u32);
                    let k = f32::from(a) / 255.0;
                    let m = |i: usize, c: f32| mix(lut[p[i] as usize], c, k);
                    let e = encode(v3(m(0, ink.x), m(1, ink.y), m(2, ink.z)));
                    put(out, ox, oy, [e[0], e[1], e[2], 255]);
                }
            }
        }
        pen += adv * px;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::keep;

    fn inputs<'a>(title: &'a str, cover: Option<&'a Bitmap>) -> Inputs<'a> {
        Inputs { title, cover, art: false, logo: None, wordmark: None }
    }

    #[test]
    fn a_title_is_readable_on_every_plain_cover() {
        for (band, plastic) in [
            (v3(0.90, 0.92, 0.94), v3(0.02, 0.16, 0.67)), // pale band, blue case
            (v3(0.90, 0.92, 0.94), v3(0.80, 0.82, 0.83)), // pale band, pale case
            (v3(0.80, 0.0, 0.006), v3(0.57, 0.6, 0.63)),
            (v3(0.0, 0.0, 0.0), v3(0.0, 0.0, 0.0)),
        ] {
            let mut spec = keep();
            (spec.band_color, spec.plastic) = (band, plastic);
            // White on it has a contrast ratio of at least 4.5.
            let light = luma(house_colour(&spec));
            assert!(1.05 / (light + 0.05) >= 4.5 && light > 0.055, "{light}");
        }
    }

    #[test]
    fn a_cover_without_a_picture_always_names_its_system() {
        let strip = |spec: &CaseSpec| {
            let f = compose(spec, &inputs("Game", None)).front;
            let y = (9.0 * DPMM) as u32;
            (0..f.w).map(|x| f.get(x, y)).collect::<Vec<_>>()
        };
        let bare = CaseSpec { band: 0.0, label: "N64".into(), ..keep() };
        let row = strip(&bare);
        assert!(row[2][0] > 200, "a pale strip");
        assert!(row.iter().any(|p| p[0] < 60), "with its name in dark letters");
        let corner = CaseSpec { band_at: Band::Corner, ..keep() };
        assert_eq!(strip(&corner).last(), strip(&corner).first(), "from side to side");
        // An app has no name to print.
        let app = CaseSpec { band: 0.0, label: String::new(), ..keep() };
        assert!(strip(&app)[2][0] < 200);
    }

    #[test]
    fn a_scan_fills_the_front_without_a_second_header() {
        let spec = keep();
        let h = 1000;
        let scan = Bitmap::new((h as f32 * spec.front_ratio()) as u32, h, [200, 10, 10, 255]);
        let p = compose(&spec, &inputs("Game", Some(&scan)));
        assert!(p.front.get(5, 5)[0].abs_diff(200) < 4);
    }

    #[test]
    fn art_in_the_shape_of_a_box_gets_the_header_strip_too() {
        let spec = keep();
        let art = Bitmap::new((1000.0 * spec.front_ratio()) as u32, 1000, [200, 10, 10, 255]);
        let p = compose(&spec, &Inputs { art: true, ..inputs("Game", Some(&art)) });
        assert_eq!(p.front.get(p.front.w - 3, 3)[..3], encode(spec.band_color));
        assert!(p.front.get(10, p.front.h - 10)[0].abs_diff(200) < 4);
    }

    #[test]
    fn digital_art_gets_the_header_strip() {
        let spec = keep();
        let art = Bitmap::new(600, 900, [200, 10, 10, 255]);
        let p = compose(&spec, &inputs("Game", Some(&art)));
        let band = encode(spec.band_color);
        assert_eq!(p.front.get(p.front.w - 3, 3)[..3], band);
        assert!(p.front.get(10, p.front.h - 10)[0].abs_diff(200) < 4);
    }

    #[test]
    fn a_cover_that_is_too_tall_keeps_its_title() {
        for title_at in [60, 780] {
            let mut art = Bitmap::new(600, 900, [40, 40, 60, 255]);
            for y in title_at..title_at + 60 {
                for x in (100..500).filter(|x| x / 12 % 2 == 0) {
                    art.px[y * 600 + x] = [255, 255, 255, 255];
                }
            }
            let (_, top, _, tall) = best_part(&art, 0.89);
            let (from, to) = (title_at as f32, title_at as f32 + 60.0);
            assert!(top <= from && top + tall >= to, "{title_at}: {top} to {}", top + tall);
            assert!(top >= 0.0 && top + tall <= 900.0);
        }
        // With nothing to go by it is the usual crop.
        let (_, top, _, tall) = best_part(&Bitmap::new(600, 900, [9, 9, 9, 255]), 0.89);
        assert!((top - (900.0 - tall) * 0.35).abs() < 2.0);
    }

    #[test]
    fn a_logo_stands_on_the_strip_in_the_colour_of_the_letters() {
        let spec = keep();
        let art = Bitmap::new(600, 900, [200, 10, 10, 255]);
        let band = encode(spec.band_color);
        let shape = |corner: u8| {
            let mut logo = Bitmap::new(100, 40, [0, 200, 0, corner]);
            for y in 10..30 {
                for x in 20..80 {
                    logo.px[y * 100 + x] = [0, 200, 0, 255];
                }
            }
            logo
        };
        let strip = |logo: &Bitmap| {
            let f = compose(&spec, &Inputs { logo: Some(logo), ..inputs("Game", Some(&art)) }).front;
            let deep = (spec.band * DPMM) as u32 - 4;
            (0..deep).flat_map(|y| (0..f.w / 2).map(move |x| (x, y))).map(|(x, y)| f.get(x, y)).collect::<Vec<_>>()
        };
        let ink = encode(spec.ink);
        let clear = strip(&shape(0));
        assert!(clear.iter().any(|p| p[..3] == ink));
        assert!(clear.iter().any(|p| p[..3] == band));
        assert!(!clear.iter().any(|p| p[..3] == [0, 200, 0]));
        // One on a field of its own keeps its colours.
        assert!(strip(&shape(255)).iter().any(|p| p[1].abs_diff(200) < 3 && p[0] < 3));
    }

    /// The boxes of `src/lib/systems.ts`: Blu-ray, Switch and DVD.
    fn boxes() -> [CaseSpec; 3] {
        let of = |w, h| CaseSpec { w, h, lip: 3.0, hinge: 1.2, band: 18.0, ..keep() };
        [of(135.0, 170.0), of(105.0, 170.0), of(135.0, 190.0)]
    }

    #[test]
    fn scans_of_real_boxes_are_told_from_store_art() {
        let [blu_ray, switch, dvd] = boxes();
        let sized = |(w, h)| Bitmap::new(w, h, [200, 10, 10, 255]);
        let playstation = [(779, 1000), (788, 1000), (799, 1000), (801, 1000), (803, 1000), (645, 800), (659, 826)];
        for (spec, scans) in [(&blu_ray, &playstation[..]), (&switch, &[(610, 1000), (612, 1000), (614, 1000)])] {
            for size in scans {
                let scan = sized(*size);
                assert!(is_scan(&scan, spec.front_ratio()), "{size:?}");
                // Nothing that matters is cut off.
                let (_, _, w, h) = crop_to(&scan, spec.front_ratio());
                assert!(w * h > 0.97 * (size.0 * size.1) as f32, "{size:?}");
            }
        }
        for spec in [&blu_ray, &switch, &dvd] {
            for art in [(600, 900), (500, 500), (764, 764), (1024, 1024)] {
                assert!(!is_scan(&sized(art), spec.front_ratio()), "{art:?} on {} mm", spec.h);
            }
        }
    }

    #[test]
    fn square_art_fills_a_switch_case_edge_to_edge() {
        let [_, switch, _] = boxes();
        let art = Bitmap::new(500, 500, [200, 10, 10, 255]);
        for at in [Band::Top, Band::Corner] {
            let spec = CaseSpec { band_at: at, ..switch.clone() };
            let f = compose(&spec, &inputs("Game", Some(&art))).front;
            let band = (spec.band * DPMM) as u32;
            // A bar would be a darker copy of the art.
            for (x, y) in [(band + 9, band + 2), (f.w - 2, band + 2), (2, f.h - 2), (f.w - 2, f.h - 2)] {
                assert!(f.get(x, y)[0].abs_diff(200) < 4, "{x},{y}: {:?}", f.get(x, y));
            }
        }
    }

    #[test]
    fn a_wide_banner_is_shown_whole() {
        let [blu_ray, ..] = boxes();
        let art = Bitmap::new(920, 430, [200, 10, 10, 255]);
        let f = compose(&blu_ray, &inputs("Game", Some(&art))).front;
        assert!(f.get(f.w / 2, f.h - 5)[0] < 150, "a bar below it");
        assert!(f.get(3, (f.h + (blu_ray.band * DPMM) as u32) / 2)[0] > 195);
    }

    #[test]
    fn side_branding_leaves_the_rest_of_the_cover_alone() {
        let art = Bitmap::new(600, 900, [200, 10, 10, 255]);
        for at in [Band::Left, Band::Corner] {
            let spec = CaseSpec { band_at: at, band: 20.0, ..keep() };
            let p = compose(&spec, &inputs("Game", Some(&art)));
            assert_eq!(p.front.get(3, 3)[..3], encode(spec.band_color));
            assert!(p.front.get(p.front.w - 10, p.front.h - 10)[0].abs_diff(200) < 4);
        }
    }

    #[test]
    fn long_words_shrink_instead_of_breaking() {
        let (px, lines) = fit("Bloodborne", 100.0, 200.0, 60.0, 4);
        assert_eq!(lines, ["Bloodborne"]);
        assert!(width(BOLD, "Bloodborne", px) <= 100.0);
    }

    #[test]
    fn odd_titles_do_not_panic() {
        let long = "Supercalifragilistic ".repeat(30);
        for t in ["", " ", "日本語", "🎮", "Ragnarök", long.as_str()] {
            let p = compose(&keep(), &inputs(t, None));
            assert!(p.spine.w > 0 && p.front.h > 0);
        }
    }

    #[test]
    fn a_plain_cover_shows_its_title_in_white_on_the_dark() {
        let p = compose(&keep(), &inputs("Astro Bot", None));
        let bright = p.front.px.iter().filter(|c| c[0] > 235 && c[1] > 235 && c[2] > 235).count();
        assert!(bright > 200, "{bright} white pixels");
        // No white where the picture would be: the lower half stays dark.
        let low = &p.front.px[p.front.px.len() * 3 / 4..];
        assert!(low.iter().all(|c| c[0] < 150));
    }

    /// White bars on a clear ground, each from `x` to `x + w` and `tall` high.
    fn bars(size: (u32, u32), bars: &[(u32, u32, u32)], ink: [u8; 4]) -> Bitmap {
        let mut b = Bitmap::new(size.0, size.1, [0; 4]);
        for &(x, w, tall) in bars {
            for (j, i) in (0..tall).flat_map(|j| (x..x + w).map(move |i| (j, i))) {
                put(&mut b, i as i32, ((size.1 - tall) / 2 + j) as i32, ink);
            }
        }
        b
    }

    #[test]
    fn the_symbol_of_a_console_is_told_from_the_name_beside_it() {
        // Like that of a PlayStation: a symbol in two parts, and the name in smaller letters.
        let found = symbol(&bars((300, 60), &[(10, 28, 50), (40, 30, 50), (90, 40, 30), (134, 40, 30)], [255; 4])).unwrap();
        assert_eq!((found.w, found.h), (60, 50));
        // A name alone, and a logo that is a square already.
        assert!(symbol(&bars((300, 60), &[(10, 40, 50), (55, 40, 50), (100, 40, 50)], [255; 4])).is_none());
        assert!(symbol(&bars((60, 60), &[(5, 50, 50)], [255; 4])).is_none());
    }

    #[test]
    fn a_spine_has_the_symbol_in_a_square_at_the_top() {
        let spec = keep();
        let logo = bars((300, 60), &[(10, 60, 50), (90, 40, 30)], [9, 9, 9, 255]);
        let s = compose(&spec, &Inputs { logo: Some(&logo), ..inputs("Game", None) }).spine;
        let (band, ink) = (encode(spec.band_color), encode(spec.ink));
        assert_eq!(s.get(2, 2)[..3], band);
        assert!(s.get(s.w / 2, s.w / 2)[0].abs_diff(ink[0]) < 12, "{:?}", s.get(s.w / 2, s.w / 2));
        assert_ne!(s.get(2, s.w + 4)[..3], band, "a square and no more");
    }

    #[test]
    fn a_title_stands_in_the_middle_of_the_rest_of_the_spine() {
        let s = compose(&keep(), &inputs("Stray", None)).spine;
        let lit: Vec<u32> = (s.w + 9..s.h).filter(|&y| (0..s.w).any(|x| s.get(x, y)[0] > 220)).collect();
        let (first, last) = (lit[0], lit[lit.len() - 1]);
        let middle = (first + last) as f32 / 2.0;
        assert!((middle - (s.w + s.h) as f32 / 2.0).abs() < s.h as f32 * 0.03, "{first} to {last} of {}", s.h);
    }

    #[test]
    fn a_wide_logo_of_the_game_replaces_the_title_when_it_can_be_read() {
        let dark = v3(0.03, 0.01, 0.01);
        let wide = |ink| bars((400, 60), &[(5, 390, 50)], ink);
        let (gold, ink) = lettering(&wide([230, 190, 90, 255]), dark).unwrap();
        assert!(ink.is_none() && gold.h > gold.w, "turned, and in its own colours");
        assert!(lettering(&wide([4, 4, 4, 255]), dark).unwrap().1.is_some(), "black letters turn white");
        assert!(lettering(&wide([120, 10, 10, 255]), v3(0.10, 0.01, 0.01)).is_none(), "red on red");
        assert!(lettering(&bars((100, 60), &[(5, 90, 50)], [255; 4]), dark).is_none(), "too high for a spine");
        assert!(lettering(&Bitmap::new(400, 60, [255; 4]), dark).is_none(), "a picture and no lettering");
    }

    #[test]
    fn white_letters_can_be_read_on_a_spine_of_any_colour() {
        for c in [[255, 230, 0, 255], [0, 255, 60, 255], [200, 10, 10, 255], [250, 250, 250, 255], [0, 0, 0, 255]] {
            let s = compose(&keep(), &inputs("", Some(&Bitmap::new(600, 900, c)))).spine;
            let lut = to_linear();
            let p = s.get(s.w / 2, s.h / 2);
            let light = luma(v3(lut[p[0] as usize], lut[p[1] as usize], lut[p[2] as usize]));
            assert!((0.92 + 0.05) / (light + 0.05) >= 4.5, "{c:?} gives {p:?}");
        }
    }

    #[test]
    fn a_cover_of_two_colours_is_known_by_both() {
        let mut b = Bitmap::new(100, 100, [20, 60, 200, 255]);
        b.px[..3000].fill([210, 40, 20, 255]);
        let [one, two] = colours(&keep(), Some(&b));
        assert!(one.z > one.x * 4.0, "mostly blue: {one:?}");
        assert!(two.x > two.z * 4.0, "and red: {two:?}");
        // One colour, or none.
        let [one, two] = colours(&keep(), Some(&Bitmap::new(100, 100, [20, 60, 200, 255])));
        assert!(one.z > one.x * 4.0 && two.z > two.x * 3.0);
        let grey = colours(&keep(), Some(&Bitmap::new(100, 100, [90, 90, 90, 255])));
        assert!(grey.iter().all(|c| (c.x - c.z).abs() < 1e-3 && c.x > 0.0));
    }

    #[test]
    fn a_thin_edge_carries_no_text() {
        let tile = CaseSpec { d: 6.0, band: 0.0, ..keep() };
        let p = compose(&tile.sanitised(), &inputs("Settings", None));
        let first = p.spine.get(p.spine.w / 2, 0);
        // A plain gradient: every pixel of a row is the same.
        for y in 0..p.spine.h {
            let row = p.spine.get(0, y);
            assert!((0..p.spine.w).all(|x| p.spine.get(x, y) == row));
        }
        assert_eq!(first[3], 255);
    }

    #[test]
    fn the_thinnest_boxes_still_name_their_game() {
        // A Switch case and the tile of an app, at the smallest size there is of them.
        for (d, bevel) in [(10.0 * 0.79, 0.9 * 0.79), (7.0 * 0.79, 0.0)] {
            let thin = CaseSpec { d, bevel, ..keep() }.sanitised();
            let [with, without] = ["Stray", ""].map(|title| compose(&thin, &inputs(title, None)).spine);
            assert_ne!(with.px, without.px, "{d} mm");
        }
    }

    #[test]
    fn a_thick_box_has_the_whole_title_on_two_lines() {
        let box_ = CaseSpec { w: 190.0, h: 135.0, d: 32.0, band: 0.0, ..keep() }.sanitised();
        let whole = compose(&box_, &inputs("The Legend of Zelda: Ocarina of Time", None)).spine;
        let longer = compose(&box_, &inputs("The Legend of Zelda: Ocarina of Time Tim", None)).spine;
        assert_ne!(whole.px, longer.px, "the last word is there");
    }

    #[test]
    fn extreme_art_shapes_are_accepted() {
        for (w, h) in [(1, 1), (3000, 10), (10, 3000)] {
            let art = Bitmap::new(w, h, [1, 2, 3, 255]);
            compose(&keep(), &inputs("x", Some(&art)));
        }
    }
}
