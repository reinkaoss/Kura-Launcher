//! Where the cases stand and how they move. Every case is a finished picture
//! (see `sprite.rs`), so a frame is a handful of copies. All motion is time
//! based: a slow frame shows a later pose, never slow motion.

use std::sync::Arc;

use crate::format::CaseSpec;
use crate::math::{V3, clamp01, mix, smoothstep, v3};
use crate::raster::{Behind, Blit, Scene};
use crate::sprite::{Layer, Sprite, room};

/// A printed case at the two sizes it is shown at.
#[derive(Debug, Default, PartialEq)]
pub struct Sprites {
    /// On the shelf.
    pub small: Sprite,
    /// In focus.
    pub large: Sprite,
    /// Dominant colour of the cover, for the controller's light.
    pub accent: V3,
}

/// The light line around the case in focus, in pixels on a screen 1080 high: how
/// far it stands off the case and how thick it is.
const LINE_GAP: f32 = 3.0;
const LINE: f32 = 2.0;
const LINE_ALPHA: f32 = 0.92;

impl Sprites {
    /// Draws the line that marks the case in focus around the large picture, once,
    /// so it costs a frame nothing. `height`: of the screen.
    pub fn marked(mut self, height: usize) -> Sprites {
        let k = height as f32 / 1080.0;
        self.large.case = outlined(&self.large.case, LINE_GAP * k, (LINE * k).max(1.0));
        self
    }

    pub fn bytes(&self) -> usize {
        self.small.bytes() + self.large.bytes()
    }
}

/// `layer` with a white line around what shows of it.
fn outlined(layer: &Layer, gap: f32, line: f32) -> Layer {
    if layer.w == 0 || layer.h == 0 {
        return layer.clone();
    }
    let far = gap + line;
    let edge = far.ceil() as i32 + 1;
    let (w, h) = (layer.w + 2 * edge as usize, layer.h + 2 * edge as usize);
    // Everything near enough to matter, with how much of it lies within the outer
    // and the inner side of the line.
    let near: Vec<(i32, i32, f32, f32)> = (-edge..=edge)
        .flat_map(|y| (-edge..=edge).map(move |x| (x, y)))
        .map(|(x, y)| {
            let d = ((x * x + y * y) as f32).sqrt();
            (x, y, clamp01(far + 0.5 - d), clamp01(gap + 0.5 - d))
        })
        .filter(|n| n.2 > 0.0)
        .collect();
    let at = |x: i32, y: i32| {
        let inside = x >= 0 && y >= 0 && (x as usize) < layer.w && (y as usize) < layer.h;
        inside.then(|| (y as usize * layer.w + x as usize) * 4)
    };
    let mut px = vec![0; w * h * 4];
    for (i, o) in px.as_chunks_mut::<4>().0.iter_mut().enumerate() {
        let (x, y) = ((i % w) as i32 - edge, (i / w) as i32 - edge);
        let own = at(x, y).map_or([0; 4], |p| [layer.px[p], layer.px[p + 1], layer.px[p + 2], layer.px[p + 3]]);
        if own[3] == 255 {
            *o = own;
            continue;
        }
        let (mut outer, mut inner) = (0.0f32, 0.0f32);
        for (dx, dy, a, b) in &near {
            if let Some(p) = at(x + dx, y + dy).filter(|p| layer.px[p + 3] != 0) {
                let there = f32::from(layer.px[p + 3]) / 255.0;
                (outer, inner) = (outer.max(there * a), inner.max(there * b));
            }
        }
        // Under the case, whose own edge is soft.
        let on = (outer - inner).max(0.0) * LINE_ALPHA * (255.0 - f32::from(own[3]));
        *o = own.map(|c| (f32::from(c) + on + 0.5) as u8);
    }
    Layer {
        w,
        h,
        dx: layer.dx - edge,
        dy: layer.dy - edge,
        px,
    }
}

/// Critically damped spring.
#[derive(Clone, Copy, Debug, Default)]
struct Spring {
    x: f32,
    v: f32,
    target: f32,
}

impl Spring {
    fn at(x: f32) -> Spring {
        Spring {
            x,
            v: 0.0,
            target: x,
        }
    }

    fn step(&mut self, dt: f32, speed: f32) {
        let d = self.x - self.target;
        let t = (self.v + speed * d) * dt;
        let k = (-speed * dt).exp();
        self.x = self.target + (d + t) * k;
        self.v = (self.v - speed * t) * k;
        // Far along a long shelf an f32 cannot come closer than its own steps.
        let close = 4e-4_f32.max(self.target.abs() * 8.0 * f32::EPSILON);
        if (self.x - self.target).abs() < close && self.v.abs() < close * 10.0 {
            *self = Spring::at(self.target);
        }
    }

    fn moving(&self) -> bool {
        self.x != self.target || self.v != 0.0
    }
}

struct Slot {
    spec: Arc<CaseSpec>,
    now: Option<Arc<Sprites>>,
    /// What `now` is taking over from.
    old: Option<Arc<Sprites>>,
    /// 0 = `now` has just arrived, 1 = it is all there is.
    appear: f32,
}

pub struct Stage {
    width: usize,
    height: usize,
    slots: Vec<Slot>,
    focus: Spring,
    /// 1 = the case in focus is held beside a panel and the others are away.
    lift: Spring,
    /// The case that is held. It stays that one while it is put back.
    held: usize,
    tint: V3,
    pub reduced_motion: bool,
}

/// Pixels a millimetre on a screen 1080 high: on the shelf and in focus.
const SMALL: f32 = 2.35;
const LARGE: f32 = 3.07;
/// The left edge of the case in focus and the floor, as fractions of the screen.
const LEFT: f32 = 0.05;
const FLOOR: f32 = 0.875;
/// Between two cases, as a fraction of the screen height.
const GAP: f32 = 0.041;
/// The middle of a lifted case: across and down.
const HOLD: (f32, f32) = (0.3125, 0.56);
const APPEAR_SECONDS: f32 = 0.18;

impl Stage {
    pub fn new(width: usize, height: usize) -> Stage {
        Stage {
            width,
            height,
            slots: Vec::new(),
            focus: Spring::default(),
            lift: Spring::default(),
            held: 0,
            tint: v3(0.05, 0.07, 0.11),
            reduced_motion: false,
        }
    }

    /// Pixels a millimetre for a screen `height` high: on the shelf and in focus.
    pub fn scales(height: usize) -> (f32, f32) {
        let k = height as f32 / 1080.0;
        (SMALL * k, LARGE * k)
    }

    pub fn len(&self) -> usize {
        self.slots.len()
    }

    pub fn is_empty(&self) -> bool {
        self.slots.is_empty()
    }

    /// Puts a different set of games on the shelf; their pictures follow with `put`.
    pub fn set(&mut self, specs: Vec<Arc<CaseSpec>>, focus: usize) {
        self.slots = specs
            .into_iter()
            .map(|spec| Slot {
                spec,
                now: None,
                old: None,
                appear: 1.0,
            })
            .collect();
        self.focus = Spring::at(self.clamp(focus));
        // Another game never inherits a half finished lift.
        self.held = self.focus.target as usize;
        self.lift = Spring::at(if self.slots.is_empty() { 0.0 } else { self.lift.target });
    }

    /// Gives one game another shape. It keeps its picture until the new one is `put`.
    pub fn reshape(&mut self, index: usize, spec: Arc<CaseSpec>) {
        if let Some(slot) = self.slots.get_mut(index) {
            slot.spec = spec;
        }
    }

    /// Shows a case's picture, fading over from the one before. `None` lets go of it.
    pub fn put(&mut self, index: usize, sprites: Option<Arc<Sprites>>) {
        let Some(slot) = self.slots.get_mut(index) else {
            return;
        };
        match (&slot.now, &sprites) {
            (Some(a), Some(b)) if Arc::ptr_eq(a, b) => {}
            (_, None) => (slot.now, slot.old, slot.appear) = (None, None, 1.0),
            _ => {
                slot.old = slot.now.take();
                slot.now = sprites;
                slot.appear = 0.0;
            }
        }
    }

    pub fn has(&self, index: usize) -> bool {
        self.slots.get(index).is_some_and(|s| s.now.is_some())
    }

    pub fn focus(&mut self, index: usize) {
        self.focus.target = self.clamp(index);
        if self.lift.target > 0.0 {
            self.held = self.focus.target as usize;
        }
    }

    fn clamp(&self, index: usize) -> f32 {
        index.min(self.slots.len().saturating_sub(1)) as f32
    }

    /// Holds the case in focus beside a panel on the right, or puts it back.
    pub fn lift(&mut self, on: bool) {
        let on = on && !self.slots.is_empty();
        self.lift.target = if on { 1.0 } else { 0.0 };
        if on {
            self.held = self.focus.target as usize;
        }
    }

    /// Advances to `dt` seconds later. False once everything is at rest.
    pub fn step(&mut self, dt: f32) -> bool {
        let dt = if dt.is_finite() { dt.clamp(0.0, 0.1) } else { 0.0 };
        let fast = if self.reduced_motion { 90.0 } else { 1.0 };
        self.focus.step(dt, 14.0 * fast);
        self.lift.step(dt, 11.0 * fast);
        let mut appearing = false;
        for slot in &mut self.slots {
            if slot.appear < 1.0 {
                slot.appear = if self.reduced_motion { 1.0 } else { (slot.appear + dt / APPEAR_SECONDS).min(1.0) };
                if slot.appear >= 1.0 {
                    slot.old = None;
                }
                appearing = true;
            }
        }
        let want = self.slots.get(self.focus.target as usize).map_or(self.tint, |s| {
            let a = s.now.as_ref().map_or(s.spec.band_color, |n| n.accent);
            let peak = a.x.max(a.y).max(a.z).max(1e-3);
            a * (0.20 / peak) + v3(0.02, 0.025, 0.035)
        });
        let tinting = (want - self.tint).len() > 2e-3;
        self.tint = if tinting {
            self.tint.lerp(want, 1.0 - (-dt * 5.0).exp())
        } else {
            want
        };
        tinting || appearing || self.focus.moving() || self.lift.moving()
    }

    /// The room a case takes, in pixels: `near` is 1 in focus and 0 on the shelf.
    fn room(&self, spec: &CaseSpec, near: f32) -> (f32, f32) {
        let (small, large) = Stage::scales(self.height);
        let (w, h) = room(spec);
        let px = |scale: f32| ((w * scale).round(), (h * scale).round());
        let (a, b) = (px(small), px(large));
        (mix(a.0, b.0, near), mix(a.1, b.1, near))
    }

    /// The picture right now.
    pub fn scene<'a>(&'a self, behind: Behind<'a>) -> Scene<'a> {
        let mut scene = Scene {
            behind,
            shadows: Vec::new(),
            cases: Vec::new(),
        };
        if self.slots.is_empty() {
            return scene;
        }
        let (width, height) = (self.width as f32, self.height as f32);
        let (small, large) = Stage::scales(self.height);
        let gap = (height * GAP).round();
        let f = self.focus.x.clamp(0.0, (self.slots.len() - 1) as f32);
        let near = |i: usize| 1.0 - smoothstep(0.0, 1.0, (i as f32 - f).abs());
        // Left edges, as if the first case stood at 0.
        let mut lefts = Vec::with_capacity(self.slots.len());
        let mut x = 0.0;
        for (i, slot) in self.slots.iter().enumerate() {
            lefts.push(x);
            x += self.room(&slot.spec, near(i)).0 + gap;
        }
        let (lo, t) = (f as usize, f.fract());
        let hi = (lo + 1).min(self.slots.len() - 1);
        let start = (width * LEFT).round() - mix(lefts[lo], lefts[hi], t);
        let floor = (height * FLOOR).round();
        let out = self.lift.x.clamp(0.0, 1.0);
        // Drawn after the others: it passes in front of the next case on its way.
        let mut last = Vec::new();
        // Shadows reach past the room a case takes.
        let reach = crate::raster::SHADOW_REACH * large + gap;
        for (i, slot) in self.slots.iter().enumerate() {
            let n = near(i);
            let w = self.room(&slot.spec, n).0;
            let left = start + lefts[i];
            if left + w + reach < 0.0 || left - reach > width {
                continue;
            }
            let o = (i as f32 - f).abs();
            let level = mix(1.0, mix(0.84, 0.64, clamp01((o - 0.6) / 5.0)), 1.0 - n);
            let held = i == self.held && out > 0.0;
            let shown = if held { 1.0 } else { 1.0 - out };
            let scale = mix(small, large, n);
            let cases = if held { &mut last } else { &mut scene.cases };
            let shadows = &mut scene.shadows;
            let same = |a: &Sprite, b: &Sprite| (a.case.w, a.case.h) == (b.case.w, b.case.h);
            let mut add = |s: &'a Sprites, opacity: f32, shadow: bool| {
                if opacity <= 0.0 {
                    return;
                }
                let mut at = (left + w / 2.0, floor);
                if held {
                    // By the picture's own height: it may still be of another shape.
                    let tall = -(s.large.case.dy as f32) * scale / large;
                    let hold = (width * HOLD.0, height * HOLD.1 + tall / 2.0);
                    at = (mix(at.0, hold.0, out), mix(at.1, hold.1, out));
                }
                let blit = |layer: &'a Layer, scale: f32, opacity: f32, level: f32| Blit {
                    layer,
                    at,
                    scale,
                    opacity,
                    level,
                };
                // Each size as it was drawn. Between the two the large one, made smaller,
                // comes in over the small one, so its brighter edges do not pop.
                let (down, up) = (scale / large, scale / small);
                let over = clamp01(n * 4.0);
                if shadow {
                    let (layer, k) = if n <= 0.0 { (&s.small.shadow, 1.0) } else { (&s.large.shadow, down) };
                    shadows.push(blit(layer, k, opacity * (1.0 - out), 1.0));
                }
                if over < 1.0 {
                    let k = if n <= 0.0 { 1.0 } else { up };
                    cases.push(blit(&s.small.case, k, opacity, level));
                }
                if over > 0.0 {
                    cases.push(blit(&s.large.case, down, opacity * over, level));
                }
            };
            // The same shape has the same shadow, which is drawn once.
            let mut shadow = true;
            if let (Some(old), Some(now)) = (&slot.old, &slot.now) {
                // The same shape is covered by the new one; another shape has to leave.
                let stays = same(&old.large, &now.large);
                add(old, shown * if stays { 1.0 } else { 1.0 - slot.appear }, true);
                shadow = !stays;
            }
            if let Some(now) = &slot.now {
                add(now, shown * slot.appear, shadow);
            }
        }
        scene.cases.append(&mut last);
        scene
    }

    /// How much the picture behind steps back while a case is lifted.
    pub fn dim(&self) -> f32 {
        0.45 * self.lift.x.clamp(0.0, 1.0)
    }

    /// The colour of the game in focus at full brightness, sRGB.
    pub fn light(&self) -> [u8; 3] {
        let t = self.tint;
        let peak = t.x.max(t.y).max(t.z).max(1e-3);
        crate::texture::encode(t * (1.0 / peak))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::backdrop::Backdrop;
    use crate::raster::Renderer;
    use crate::testing::{item, sprites};

    fn settle(s: &mut Stage) -> f32 {
        let mut t = 0.0;
        while s.step(1.0 / 60.0) {
            t += 1.0 / 60.0;
            assert!(t < 30.0, "never settles");
        }
        t
    }

    fn stage(n: usize) -> Stage {
        let mut s = Stage::new(1920, 1080);
        s.set((0..n).map(|_| Arc::new(item().0)).collect(), 0);
        let made = Arc::new(sprites(1080));
        for i in 0..n {
            s.put(i, Some(made.clone()));
        }
        s
    }

    fn behind(b: &Backdrop) -> Behind<'_> {
        Behind { old: b, new: b, fade: 1.0, dim: 0.0 }
    }

    #[test]
    fn comes_to_rest_quickly_so_idle_frames_cost_nothing() {
        let mut s = stage(5);
        assert!(settle(&mut s) < 1.0);
        assert!(!s.step(1.0 / 60.0));
        s.focus(3);
        assert!(s.step(1.0 / 60.0));
        assert!(settle(&mut s) < 1.5);
    }

    #[test]
    fn motion_does_not_depend_on_the_frame_rate() {
        let (mut a, mut b) = (stage(5), stage(5));
        a.focus(4);
        b.focus(4);
        for _ in 0..12 {
            a.step(1.0 / 60.0);
        }
        for _ in 0..6 {
            b.step(1.0 / 30.0);
        }
        assert!((a.focus.x - b.focus.x).abs() < 0.02);
    }

    #[test]
    fn an_empty_shelf_is_fine() {
        let b = Backdrop::plain(64, 36);
        let mut s = Stage::new(64, 36);
        s.set(Vec::new(), 0);
        s.focus(9);
        s.lift(true);
        s.put(3, None);
        assert!(!s.step(0.1));
        assert!(s.scene(behind(&b)).cases.is_empty());
    }

    #[test]
    fn focus_is_clamped_to_the_shelf() {
        let mut s = stage(3);
        s.focus(99);
        assert_eq!(s.focus.target, 2.0);
    }

    #[test]
    fn only_cases_on_screen_are_drawn() {
        let b = Backdrop::plain(1920, 1080);
        let mut s = stage(400);
        s.focus(200);
        settle(&mut s);
        let n = s.scene(behind(&b)).cases.len();
        assert!((4..12).contains(&n), "{n}");
    }

    #[test]
    fn at_rest_every_case_is_copied_as_it_was_drawn() {
        let b = Backdrop::plain(1920, 1080);
        for focus in [0, 2, 4] {
            let mut s = stage(5);
            s.focus(focus);
            settle(&mut s);
            let scene = s.scene(behind(&b));
            assert!(scene.cases.iter().all(|c| c.scale == 1.0 && c.opacity == 1.0));
            // The case in focus: full brightness, at the left, above the hints.
            let lit: Vec<_> = scene.cases.iter().filter(|c| c.level == 1.0).collect();
            assert_eq!(lit.len(), 1);
            let left = lit[0].at.0 + lit[0].layer.dx as f32;
            assert!((90.0..104.0).contains(&left), "left edge at {left}");
            assert_eq!(lit[0].at.1, 945.0);
            assert!(std::ptr::eq(lit[0].layer, &s.slots[focus].now.as_ref().unwrap().large.case));
        }
    }

    #[test]
    fn the_line_around_a_case_stands_off_it_and_leaves_it_alone() {
        let plain = sprites(1080);
        let marked = sprites(1080).marked(1080);
        assert_eq!(marked.small, plain.small, "only the case in focus has one");
        let (a, b) = (&plain.large.case, &marked.large.case);
        let (dx, dy) = ((a.dx - b.dx) as usize, (a.dy - b.dy) as usize);
        let of = |l: &Layer, x: usize, y: usize| get4(&l.px, y * l.w + x);
        for y in 0..a.h {
            for x in 0..a.w {
                let p = of(a, x, y);
                assert!(p[3] != 255 || p == of(b, x + dx, y + dy));
            }
        }
        assert!(b.px.chunks(4).all(|p| p[0] <= p[3] && p[1] <= p[3] && p[2] <= p[3]));
        // From the left edge inwards, half way up: line, gap, case.
        let row: Vec<u8> = (0..14).map(|x| of(b, x, b.h / 2)[3]).collect();
        let gap = row.iter().rposition(|v| *v < 60).expect("a gap");
        // As thick as it should be, however it falls between the pixels.
        let line: f32 = row[..gap].iter().map(|v| f32::from(*v) / 255.0).sum();
        assert!((1.4..2.4).contains(&line), "{line}: {row:?}");
        assert_eq!(row[13], 255);
        assert_eq!(Sprites::default().marked(1080), Sprites::default());
    }

    fn get4(px: &[u8], i: usize) -> [u8; 4] {
        px.as_chunks::<4>().0[i]
    }

    #[test]
    fn cases_never_overlap() {
        let b = Backdrop::plain(1920, 1080);
        let mut s = stage(6);
        s.focus(3);
        for _ in 0..40 {
            s.step(1.0 / 60.0);
            let scene = s.scene(behind(&b));
            // The two sizes of one case lie on top of each other on purpose.
            let mut whole: Vec<&Blit> = scene.cases.iter().collect();
            whole.dedup_by_key(|c| c.at);
            let mut edges: Vec<(f32, f32)> = whole
                .iter()
                .map(|c| {
                    let left = c.at.0 + c.layer.dx as f32 * c.scale;
                    (left, left + c.layer.w as f32 * c.scale)
                })
                .collect();
            edges.sort_by(|a, b| a.0.total_cmp(&b.0));
            assert!(edges.windows(2).all(|p| p[0].1 + 20.0 < p[1].0), "{edges:?}");
        }
    }

    #[test]
    fn new_artwork_fades_over_the_old_without_a_gap() {
        let b = Backdrop::plain(1920, 1080);
        let mut s = stage(2);
        settle(&mut s);
        s.put(0, Some(Arc::new(sprites(1080))));
        s.step(0.03);
        let scene = s.scene(behind(&b));
        let first: Vec<_> = scene.cases.iter().filter(|c| c.at.0 < 400.0).collect();
        assert_eq!(first.len(), 2, "old and new together");
        assert_eq!(first[0].opacity, 1.0, "the old one stays whole underneath");
        assert!(first[1].opacity > 0.0 && first[1].opacity < 1.0);
        settle(&mut s);
        assert_eq!(s.scene(behind(&b)).cases.len(), 2);
    }

    #[test]
    fn a_lifted_case_is_held_beside_the_panel_and_the_others_leave() {
        let b = Backdrop::plain(1920, 1080);
        let mut s = stage(4);
        settle(&mut s);
        s.lift(true);
        settle(&mut s);
        let scene = s.scene(behind(&b));
        assert_eq!(scene.cases.len(), 1);
        let c = &scene.cases[0];
        let (cx, cy) = (c.at.0, c.at.1 + c.layer.dy as f32 + c.layer.h as f32 / 2.0);
        assert!((cx - 600.0).abs() < 2.0 && (cy - 605.0).abs() < 20.0, "{cx},{cy}");
        assert!(scene.shadows.is_empty() || scene.shadows.iter().all(|s| s.opacity == 0.0));
        assert!(s.dim() > 0.4);
        s.lift(false);
        settle(&mut s);
        assert_eq!(s.scene(behind(&b)).cases.len(), 4);
    }

    #[test]
    fn the_held_case_stays_itself_while_it_is_put_back() {
        let b = Backdrop::plain(1920, 1080);
        let mut s = stage(5);
        s.focus(2);
        settle(&mut s);
        s.lift(true);
        s.step(0.1);
        let last = |s: &Stage| s.scene(behind(&b)).cases.last().map(|c| c.at).unwrap();
        let first = s.scene(behind(&b)).cases[0].at;
        assert!(last(&s).0 > first.0, "in front of the others");
        settle(&mut s);
        s.lift(false);
        s.step(0.1);
        let before = last(&s);
        s.focus(3);
        assert_eq!(last(&s), before, "moving on does not hand the hold to the next case");
        // Another list starts at rest, on the shelf or held.
        s.set((0..3).map(|_| Arc::new(item().0)).collect(), 1);
        assert_eq!(s.lift.x, 0.0);
        s.lift(true);
        s.step(0.1);
        s.set((0..3).map(|_| Arc::new(item().0)).collect(), 1);
        assert_eq!((s.lift.x, s.held), (1.0, 1));
    }

    #[test]
    fn a_held_case_of_another_shape_waits_in_place_for_its_picture() {
        let b = Backdrop::plain(1920, 1080);
        let mut s = stage(3);
        s.lift(true);
        settle(&mut s);
        let before = s.scene(behind(&b)).cases[0].at;
        let low = CaseSpec { h: 60.0, ..item().0 };
        s.reshape(0, Arc::new(low));
        assert_eq!(s.scene(behind(&b)).cases[0].at.1, before.1);
    }

    #[test]
    fn a_case_has_one_shadow_while_its_artwork_changes() {
        let b = Backdrop::plain(1920, 1080);
        let mut s = stage(1);
        settle(&mut s);
        s.put(0, Some(Arc::new(sprites(1080))));
        s.step(0.05);
        let scene = s.scene(behind(&b));
        assert_eq!((scene.cases.len(), scene.shadows.len()), (2, 1));
    }

    #[test]
    fn rests_at_the_end_of_a_very_long_shelf() {
        for target in [2049.0, 4000.0, 9000.0] {
            let mut x = Spring::at(target - 1.0);
            x.target = target;
            let mut steps = 0;
            while x.moving() {
                x.step(1.0 / 60.0, 14.0);
                steps += 1;
                assert!(steps < 600, "{target} never rests");
            }
        }
    }

    #[test]
    fn a_whole_picture_can_be_put_together() {
        let b = Backdrop::plain(1920, 1080);
        let mut s = stage(5);
        s.focus(1);
        s.step(0.05);
        let mut out = Vec::new();
        Renderer::new(2).compose(&s.scene(behind(&b)), &mut out);
        assert_eq!(out.len(), 1920 * 1080 * 4);
        assert!(out != b.px);
        assert!(out.chunks(4).all(|p| p[3] == 255));
    }
}
