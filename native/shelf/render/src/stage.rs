//! Where the cases stand and how they move, in one of three views. All of them stand on one
//! floor before one camera; its place and theirs give the edges of every face on the screen.
//! All motion is time based: a slow frame shows a later pose, never slow motion.

use std::f32::consts::FRAC_PI_2;
use std::ops::Range;
use std::sync::Arc;

use crate::format::CaseSpec;
use crate::math::{V3, mix, smoothstep, v3};
use crate::raster::{Behind, Edge, Quad, Scene};
use crate::sprite::{Face, Faces, size};

/// A printed case, and what else is known from its cover.
#[derive(Debug, Default, PartialEq)]
pub struct Case {
    pub faces: Faces,
    /// The two colours that say most about the cover, for the light around it.
    pub colours: [V3; 2],
}

impl Case {
    pub fn bytes(&self) -> usize {
        self.faces.bytes()
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum View {
    /// One big case in the middle, with the next ones beside it.
    #[default]
    Showcase,
    /// All of them side by side with their spines to the front, but for the one in focus.
    Bookshelf,
    /// One case at the left, with its disc half way out.
    Disc,
}

const VIEWS: [View; 3] = [View::Showcase, View::Bookshelf, View::Disc];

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
    now: Option<Arc<Case>>,
    /// What `now` is taking over from.
    old: Option<Arc<Case>>,
    /// 0 = `now` has just arrived, 1 = it is all there is.
    appear: f32,
}

/// How a case stands: all of it for a screen 1080 high.
#[derive(Clone, Copy, Debug)]
struct Pose {
    /// The middle of it, across the screen.
    x: f32,
    /// Pixels a millimetre at the part of it that is nearest.
    scale: f32,
    /// 0 shows the front, a quarter of a circle the spine.
    turn: f32,
    level: f32,
    opacity: f32,
}

/// The disc of one game.
struct Disc {
    index: usize,
    face: Arc<Face>,
}

pub struct Stage {
    width: usize,
    height: usize,
    slots: Vec<Slot>,
    focus: Spring,
    /// How much there is of each of `VIEWS`. They always make 1 together: all of them move
    /// at the same pace, and what one gives another takes.
    views: [Spring; 3],
    /// The disc behind the case in focus, and one that is to take its place.
    disc: Option<Disc>,
    next: Option<Disc>,
    /// 0 = inside the case, 1 = as far out of it as it comes.
    out: Spring,
    /// Seconds since the focus or the view changed, up to `DISC_AFTER`.
    still: f32,
    /// 1 = all of it has moved over for a panel at the right.
    aside: Spring,
    tint: V3,
    pub reduced_motion: bool,
}

/// The screen that all lengths here are for.
const SCREEN: (f32, f32) = (1920.0, 1080.0);
/// Pixels a millimetre of the case in focus and of the ones beside it.
const FOCUS: f32 = 2.75;
const BESIDE: f32 = 2.08;
/// The same on the bookshelf.
const OPENED: f32 = 2.90;
const SPINE: f32 = 2.68;
/// The camera: millimetres to a case in focus and above the floor, and where on the screen
/// that height is. It is the middle of the most common box, whose top and bottom are level then.
const DISTANCE: f32 = 700.0;
const EYE: f32 = 85.0;
const HORIZON: f32 = 487.0;
/// How far a case that shows its front is turned: the one in focus and those to its left one
/// way, those to its right the other, all a little towards the middle.
const TURNED: f32 = 0.19;
/// Between two cases, and beside the one in focus.
const GAP: (f32, f32) = (53.0, 68.0);
const SPINE_GAP: (f32, f32) = (8.0, 42.0);
/// What a panel at the right leaves of the screen.
const LEFT_OVER: f32 = 1200.0;
/// Kept free at both ends of a bookshelf.
const MARGIN: f32 = 96.0;
/// Showcase: cases on each side of the focus that are kept drawn, for whoever holds the button.
const REACH: usize = 12;
/// The view with the disc: pixels a millimetre, where the camera stands, and how far from its
/// place a case comes and goes.
const ALONE: f32 = 2.67;
const ALONE_AT: f32 = 281.0;
const ALONE_STEP: f32 = 90.0;
/// A little more than half of a disc never leaves its case: its middle stays this much of its
/// width inside.
const DISC_INSIDE: f32 = 0.035;
/// Millimetres behind the case.
const DISC_BEHIND: f32 = 4.0;
/// Seconds until a disc comes out, and how fast it moves, out and back in.
const DISC_AFTER: f32 = 0.22;
const DISC_OUT: f32 = 16.0;
const DISC_IN: f32 = 55.0;
const APPEAR_SECONDS: f32 = 0.18;

impl Stage {
    pub fn new(width: usize, height: usize) -> Stage {
        Stage {
            width,
            height,
            slots: Vec::new(),
            focus: Spring::default(),
            views: [Spring::at(1.0), Spring::default(), Spring::default()],
            disc: None,
            next: None,
            out: Spring::default(),
            still: 0.0,
            aside: Spring::default(),
            tint: v3(0.05, 0.07, 0.11),
            reduced_motion: false,
        }
    }

    /// Pixels a millimetre to draw a case with, for a screen `height` high.
    pub fn scale(height: usize) -> f32 {
        // The largest that one is shown, which is on the bookshelf.
        OPENED * height as f32 / SCREEN.1
    }

    /// The same for its disc, which is smaller where the case is shown smaller than it is.
    pub fn disc_scale(spec: &CaseSpec, height: usize) -> f32 {
        Stage::scale(height) * size(spec).1 / spec.h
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
        (self.disc, self.next, self.out, self.still) = (None, None, Spring::default(), 0.0);
    }

    /// Gives one game another shape. It keeps its picture until the new one is `put`.
    pub fn reshape(&mut self, index: usize, spec: Arc<CaseSpec>) {
        if let Some(slot) = self.slots.get_mut(index) {
            slot.spec = spec;
        }
    }

    /// Shows a case's picture, fading over from the one before. `None` lets go of it.
    pub fn put(&mut self, index: usize, case: Option<Arc<Case>>) {
        let Some(slot) = self.slots.get_mut(index) else {
            return;
        };
        match (&slot.now, &case) {
            (Some(a), Some(b)) if Arc::ptr_eq(a, b) => {}
            (_, None) => (slot.now, slot.old, slot.appear) = (None, None, 1.0),
            _ => {
                // Its disc waits until the case is there.
                if slot.now.is_none() && index == self.focus.target as usize {
                    self.still = 0.0;
                }
                slot.old = slot.now.take();
                slot.now = case;
                slot.appear = 0.0;
            }
        }
    }

    pub fn has(&self, index: usize) -> bool {
        self.slots.get(index).is_some_and(|s| s.now.is_some())
    }

    pub fn focus(&mut self, index: usize) {
        let target = self.clamp(index);
        if target != self.focus.target {
            self.still = 0.0;
        }
        self.focus.target = target;
    }

    /// Hands over the disc of a game. The one before it goes back into its case first, unless
    /// it is the same one, printed again.
    pub fn disc(&mut self, index: usize, face: Arc<Face>) {
        let same = |d: &Disc| d.index == index && (Arc::ptr_eq(&d.face, &face) || d.face == face);
        if !self.next.as_ref().or(self.disc.as_ref()).is_some_and(same) {
            self.next = Some(Disc { index, face });
        }
    }

    fn clamp(&self, index: usize) -> f32 {
        index.min(self.slots.len().saturating_sub(1)) as f32
    }

    /// Turns one view into the other. `at_once`: nobody has seen this shelf yet.
    pub fn view(&mut self, view: View, at_once: bool) {
        if view != self.shows() {
            self.still = 0.0;
        }
        for (spring, of) in self.views.iter_mut().zip(VIEWS) {
            spring.target = if of == view { 1.0 } else { 0.0 };
            if at_once {
                *spring = Spring::at(spring.target);
            }
        }
    }

    /// The view that is shown, or will be in a moment.
    pub fn shows(&self) -> View {
        let shown = self.views.iter().zip(VIEWS).find(|(spring, _)| spring.target > 0.5);
        shown.map_or(View::default(), |(_, view)| view)
    }

    /// How much there is of `view` right now, from 0 to 1.
    fn much(&self, view: View) -> f32 {
        let all: f32 = self.views.iter().map(|s| s.x.max(0.0)).sum();
        let own = self.views.iter().zip(VIEWS).find(|(_, v)| *v == view).map_or(0.0, |(s, _)| s.x);
        own.max(0.0) / all.max(1e-3)
    }

    /// Moves all of it over for a panel at the right, or back.
    pub fn aside(&mut self, on: bool) {
        self.aside.target = if on { 1.0 } else { 0.0 };
    }

    /// Advances to `dt` seconds later. False once everything is at rest.
    pub fn step(&mut self, dt: f32) -> bool {
        let dt = if dt.is_finite() { dt.clamp(0.0, 0.1) } else { 0.0 };
        let fast = if self.reduced_motion { 90.0 } else { 1.0 };
        self.focus.step(dt, 14.0 * fast);
        self.views.iter_mut().for_each(|v| v.step(dt, 8.5 * fast));
        self.aside.step(dt, 11.0 * fast);
        let sliding = self.slide(dt, fast);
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
        let want = self.colours().map_or(self.tint, |[a, _]| {
            let peak = a.x.max(a.y).max(a.z).max(1e-3);
            a * (0.20 / peak) + v3(0.02, 0.025, 0.035)
        });
        let tinting = (want - self.tint).len() > 2e-3;
        self.tint = if tinting {
            self.tint.lerp(want, 1.0 - (-dt * 5.0).exp())
        } else {
            want
        };
        let changing = self.views.iter().any(Spring::moving);
        tinting || appearing || sliding || changing || self.focus.moving() || self.aside.moving()
    }

    /// Moves the disc out of its case or back into it. False once it stays where it is.
    fn slide(&mut self, dt: f32, fast: f32) -> bool {
        self.still = (self.still + dt).min(DISC_AFTER);
        let ready = |s: &Stage| {
            let focus = s.focus.target as usize;
            s.shows() == View::Disc && s.has(focus) && s.disc.as_ref().is_some_and(|d| d.index == focus)
        };
        let waited = self.still >= DISC_AFTER || self.reduced_motion;
        self.out.target = if ready(self) && waited && self.next.is_none() { 1.0 } else { 0.0 };
        self.out.step(dt, if self.out.target > 0.0 { DISC_OUT } else { DISC_IN } * fast);
        if self.next.is_some() && self.out.x < 0.01 {
            (self.disc, self.out) = (self.next.take(), Spring::default());
        }
        if self.shows() != View::Disc && self.out.x < 0.01 {
            // It is painted again when it is wanted.
            (self.disc, self.next, self.out) = (None, None, Spring::default());
        }
        self.out.moving() || self.next.is_some() || (ready(self) && self.out.target == 0.0)
    }

    /// The colours of the game that is in focus, or will be in a moment.
    pub fn colours(&self) -> Option<[V3; 2]> {
        let slot = self.slots.get(self.focus.target as usize)?;
        Some(slot.now.as_ref().map_or([slot.spec.band_color; 2], |now| now.colours))
    }

    /// Where every case stands in `view` with the focus at `f`, on a screen 1080 high.
    fn poses(&self, view: View, f: f32, aside: f32) -> Vec<Pose> {
        let near = |i: usize| 1.0 - smoothstep(0.0, 1.0, (i as f32 - f).abs());
        let wide = SCREEN.1 * self.width as f32 / self.height.max(1) as f32;
        let middle = mix(wide, LEFT_OVER, aside) / 2.0;
        let (gap, mut poses) = match view {
            View::Showcase => (GAP, self.showcase(f, near)),
            View::Bookshelf => (SPINE_GAP, self.bookshelf(near)),
            View::Disc => return self.alone(f),
        };
        // From the left end on, each with the room it takes; `x` is where the next one begins.
        let mut x = 0.0;
        for i in 0..poses.len() {
            let (w, _, d) = size(&self.slots[i].spec);
            let (sin, cos) = poses[i].turn.sin_cos();
            let room = if view == View::Bookshelf { w * cos + d * sin } else { w } * poses[i].scale;
            poses[i].x = x + room / 2.0;
            let next = if i + 1 < poses.len() { near(i + 1) } else { 0.0 };
            x += room + if i + 1 < poses.len() { mix(gap.0, gap.1, near(i).max(next)) } else { 0.0 };
        }
        let (lo, t) = (f as usize, f.fract());
        let hi = (lo + 1).min(poses.len() - 1);
        let focus = mix(poses[lo].x, poses[hi].x, t);
        let start = if view == View::Bookshelf {
            // All of it in the middle. When it is longer than the screen, the focus is, as far
            // as both ends allow.
            let edge = mix(MARGIN, MARGIN / 2.0, aside);
            let room = 2.0 * (middle - edge);
            if x <= room { middle - x / 2.0 } else { (middle - focus).clamp(edge + room - x, edge) }
        } else {
            middle - focus
        };
        poses.iter_mut().for_each(|p| p.x += start);
        poses
    }

    fn showcase(&self, f: f32, near: impl Fn(usize) -> f32) -> Vec<Pose> {
        let pose = |i: usize| {
            let (o, n) = (i as f32 - f, near(i));
            let far = (o.abs() - 1.0).clamp(0.0, 2.0);
            Pose {
                x: 0.0,
                scale: mix(BESIDE, FOCUS, n),
                turn: if o > 0.0 { mix(-TURNED, TURNED, n) } else { TURNED },
                level: 1.0 - 0.22 * (1.0 - n) - 0.13 * far,
                opacity: 1.0,
            }
        };
        (0..self.slots.len()).map(pose).collect()
    }

    fn bookshelf(&self, near: impl Fn(usize) -> f32) -> Vec<Pose> {
        let pose = |i: usize| {
            let n = near(i);
            let (w, _, d) = size(&self.slots[i].spec);
            // The room it takes changes evenly, and the turn follows from that. The other way
            // round two cases that change places would need more room than before and after,
            // and push all the others aside.
            let room = mix(d, w * TURNED.cos() + d * TURNED.sin(), n);
            let turn = (d.atan2(w) + (room / w.hypot(d)).min(1.0).acos()).clamp(TURNED, FRAC_PI_2);
            Pose { x: 0.0, scale: mix(SPINE, OPENED, n), turn, level: mix(0.86, 1.0, n), opacity: 1.0 }
        };
        (0..self.slots.len()).map(pose).collect()
    }

    /// Each in the same place, with its left edge at the margin: one goes while the next comes.
    fn alone(&self, f: f32) -> Vec<Pose> {
        let pose = |(i, slot): (usize, &Slot)| {
            let o = i as f32 - f;
            Pose {
                x: MARGIN + size(&slot.spec).0 * ALONE / 2.0 + ALONE_STEP * o.clamp(-1.0, 1.0),
                scale: ALONE,
                turn: TURNED,
                level: 1.0,
                opacity: 1.0 - smoothstep(0.15, 0.85, o.abs()),
            }
        };
        self.slots.iter().enumerate().map(pose).collect()
    }

    /// Where every case stands right now, somewhere between the views that there is still some of.
    fn stands(&self, f: f32, aside: f32) -> Vec<Pose> {
        let mut all: Vec<Pose> = Vec::new();
        let mut sum = 0.0;
        for view in VIEWS {
            let much = self.much(view);
            if much <= 0.0 {
                continue;
            }
            sum += much;
            let poses = self.poses(view, f, aside);
            if all.is_empty() {
                all = poses;
            } else {
                all = all.iter().zip(&poses).map(|(a, b)| between(a, b, much / sum)).collect();
            }
        }
        all
    }

    /// The cases to keep drawn: the ones on the screen, and some more on either side.
    pub fn wanted(&self) -> Range<usize> {
        let n = self.slots.len();
        if n == 0 {
            return 0..0;
        }
        let focus = self.focus.target as usize;
        if self.shows() != View::Bookshelf {
            return focus.saturating_sub(REACH)..(focus + REACH + 1).min(n);
        }
        let wide = SCREEN.1 * self.width as f32 / self.height.max(1) as f32;
        let poses = self.poses(View::Bookshelf, self.focus.target, 0.0);
        let on = |i: &usize| (0.0..wide).contains(&poses[*i].x);
        let (first, last) = ((0..n).find(on).unwrap_or(focus), (0..n).rfind(on).unwrap_or(focus));
        first.min(focus).saturating_sub(3)..(last.max(focus) + 4).min(n)
    }

    /// The picture right now.
    pub fn scene<'a>(&'a self, behind: Behind<'a>) -> Scene<'a> {
        let k = self.height as f32 / SCREEN.1;
        let aside = self.aside.x.clamp(0.0, 1.0);
        let mut scene = Scene {
            width: self.width,
            height: self.height,
            behind,
            dim: 0.35 * aside,
            horizon: HORIZON * k,
            eye: EYE,
            quads: Vec::new(),
        };
        if self.slots.is_empty() {
            return scene;
        }
        let f = self.focus.x.clamp(0.0, (self.slots.len() - 1) as f32);
        let poses = self.stands(f, aside);
        let wide = self.width as f32 / k;
        let middle = mix(mix(wide, LEFT_OVER, aside) / 2.0, ALONE_AT, self.much(View::Disc));
        let reach = |i: usize| {
            let (w, _, d) = size(&self.slots[i].spec);
            let (sin, cos) = poses[i].turn.sin_cos();
            (w * cos.abs() + d * sin.abs()) * poses[i].scale * 0.6 + 60.0
        };
        let on = |i: &usize| {
            let (pose, reach) = (&poses[*i], reach(*i));
            pose.opacity > 0.004 && pose.x + reach > 0.0 && pose.x - reach < wide
        };
        let mut order: Vec<usize> = (0..poses.len()).filter(on).collect();
        // What stands further from the middle is behind what stands nearer to it. Cases that
        // come and go in one place do so by how far they are from the focus.
        let shelved = self.much(View::Bookshelf);
        let far = |i: &usize| if shelved > 0.0 { (poses[*i].x - middle).abs() } else { (*i as f32 - f).abs() };
        order.sort_by(|a, b| far(b).total_cmp(&far(a)));
        if shelved > 0.0 && shelved < 1.0 {
            // Half way to a bookshelf, those at the right that still show their front turn a
            // corner to the viewer: it is before the far edge of the case on their left.
            let turned = |i: &usize| {
                let (pose, spec) = (&poses[*i], &self.slots[*i].spec);
                let edge = corner(size(spec), pose, (middle, k));
                pose.x > middle && pose.turn > TURNED && edge(1.0, 1.0).x > edge(-1.0, 1.0).x
            };
            let (mut last, first): (Vec<usize>, Vec<usize>) = order.into_iter().partition(turned);
            last.sort_unstable();
            order = first;
            order.append(&mut last);
        }
        for i in order {
            let (slot, pose) = (&self.slots[i], &poses[i]);
            let level = pose.level * (1.0 - 0.18 * aside);
            if let Some(disc) = self.disc.as_ref().filter(|d| d.index == i && self.out.x > 0.004) {
                scene.quads.extend(half_out(disc, &slot.spec, pose, (middle, k), level, self.out.x));
            }
            if let Some(old) = &slot.old {
                // The same shape is covered by the new one; another shape has to leave.
                let same = |a: &Face, b: &Face| (a.h, a.levels[0].w) == (b.h, b.levels[0].w);
                let stays = slot.now.as_ref().is_some_and(|now| same(&old.faces.front, &now.faces.front));
                let opacity = if stays { 1.0 } else { 1.0 - slot.appear } * pose.opacity;
                stand(&mut scene.quads, &old.faces, &slot.spec, pose, (middle, k), level, opacity);
            }
            if let Some(now) = &slot.now {
                let opacity = slot.appear * pose.opacity;
                stand(&mut scene.quads, &now.faces, &slot.spec, pose, (middle, k), level, opacity);
            }
        }
        scene
    }

    /// The colour of the game in focus at full brightness, sRGB.
    pub fn light(&self) -> [u8; 3] {
        let t = self.tint;
        let peak = t.x.max(t.y).max(t.z).max(1e-3);
        crate::texture::encode(t * (1.0 / peak))
    }
}

fn between(a: &Pose, b: &Pose, t: f32) -> Pose {
    Pose {
        x: mix(a.x, b.x, t),
        scale: mix(a.scale, b.scale, t),
        turn: mix(a.turn, b.turn, t),
        level: mix(a.level, b.level, t),
        opacity: mix(a.opacity, b.opacity, t),
    }
}

/// Where a corner of a case is on the screen, seen from above: the first number is how far it
/// is to the right of the middle of the case, the second how far before it, from -1 to 1.
/// `middle` is where the camera stands, on a screen 1080 high; `k` is how much larger this one is.
fn corner((w, _, d): (f32, f32, f32), pose: &Pose, (middle, k): (f32, f32)) -> impl Fn(f32, f32) -> Edge + use<> {
    let (sin, cos) = pose.turn.sin_cos();
    // Millimetres before the place where a case in focus has its front.
    let nearest = DISTANCE * (1.0 - FOCUS / pose.scale);
    let z = nearest - (w * sin.abs() + d * cos.abs()) / 2.0;
    let x = (pose.x - middle) / pose.scale;
    move |a, b| {
        let (a, b) = (a * w / 2.0, b * d / 2.0);
        let scale = FOCUS * DISTANCE / (DISTANCE - (z - a * sin + b * cos));
        Edge { x: (middle + (x + a * cos + b * sin) * scale) * k, scale: scale * k }
    }
}

/// The disc of a case, `out` of the way it comes out of it to the right, right behind it.
fn half_out<'a>(
    disc: &'a Disc,
    spec: &CaseSpec,
    pose: &Pose,
    camera: (f32, f32),
    level: f32,
    out: f32,
) -> Option<Quad<'a>> {
    let (w, h, d) = size(spec);
    // A case that is shown smaller than it is has a smaller disc.
    let half = spec.disc * h / spec.h / 2.0;
    if half <= 0.0 {
        return None;
    }
    let at = (w / 2.0 - 2.0 * half * DISC_INSIDE) * out;
    let edge = corner((w, h, d), pose, camera);
    let behind = -1.0 - 2.0 * DISC_BEHIND / d;
    let place = |x: f32| edge(x / (w / 2.0), behind);
    Some(Quad {
        face: &disc.face,
        left: place(at - half),
        right: place(at + half),
        up: h / 2.0 + half - EYE,
        down: EYE - h / 2.0 + half,
        // Gone before its case is: it would be seen in there.
        opacity: smoothstep(0.75, 1.0, pose.opacity),
        level,
    })
}

/// Corners rounder than this, in millimetres, are seen as such: those of the tile of an app.
const ROUND: f32 = 5.0;

/// Adds the faces of one case that can be seen.
fn stand<'a>(
    quads: &mut Vec<Quad<'a>>,
    faces: &'a Faces,
    spec: &CaseSpec,
    pose: &Pose,
    camera: (f32, f32),
    level: f32,
    opacity: f32,
) {
    let (sin, cos) = pose.turn.sin_cos();
    let edge = corner(size(spec), pose, camera);
    // The sides are as high as the front, so beside a round corner they would stick out.
    let side = if spec.spine_radius > ROUND { smoothstep(0.35, 0.95, sin.abs()) } else { 1.0 };
    // Each face from its left edge to its right one, how squarely it faces the viewer, and how
    // much of it there is.
    let mut sides = [
        (&faces.back, edge(1.0, -1.0), edge(-1.0, -1.0), 1.0, 1.0),
        (&faces.edge, edge(1.0, 1.0), edge(1.0, -1.0), 1.0, side),
        (&faces.spine, edge(-1.0, -1.0), edge(-1.0, 1.0), mix(0.62, 1.0, sin.max(0.0)), side),
        (&faces.front, edge(-1.0, 1.0), edge(1.0, 1.0), mix(0.50, 1.0, smoothstep(0.0, 0.85, cos)), 1.0),
    ];
    // From the left edge to the right one is backwards when it faces away.
    let seen = sides.map(|(_, left, right, ..)| right.x > left.x);
    let [_, right_side, spine, front] = seen;
    // Two faces that share a column of pixels both cover it in part, which would let what is
    // behind through. The one that is put on first reaches under the other.
    if spine {
        sides[0].2.x = sides[0].2.x.ceil();
    }
    if right_side {
        sides[0].1.x = sides[0].1.x.floor();
    }
    if front {
        sides[1].1.x = sides[1].1.x.floor();
        sides[2].2.x = sides[2].2.x.ceil();
    }
    let up = size(spec).1 - EYE;
    for (seen, (face, left, right, lit, much)) in seen.into_iter().zip(sides) {
        if seen {
            quads.push(Quad { face, left, right, up, down: EYE, opacity: opacity * much, level: level * lit });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::raster::Renderer;
    use crate::testing::{case, item};
    use crate::waves::Waves;

    fn settle(s: &mut Stage) -> f32 {
        let mut t = 0.0;
        while s.step(1.0 / 60.0) {
            t += 1.0 / 60.0;
            assert!(t < 30.0, "never settles");
        }
        t
    }

    /// Games in boxes as wide and as high as those of a PS5.
    fn stage(n: usize, view: View) -> Stage {
        let mut s = Stage::new(1920, 1080);
        let spec = Arc::new(CaseSpec { h: 170.0, ..item().0 });
        s.set((0..n).map(|_| spec.clone()).collect(), 0);
        s.view(view, true);
        let made = Arc::new(case(108));
        for i in 0..n {
            s.put(i, Some(made.clone()));
        }
        settle(&mut s);
        s
    }

    /// The views that show more than one case.
    const BOTH: [View; 2] = [View::Showcase, View::Bookshelf];

    /// Every face on the screen with its name: left, right, top and bottom at its left edge.
    fn faces(s: &Stage) -> Vec<(&'static str, [f32; 4])> {
        let w = Waves::new(64, 36);
        let scene = s.scene(Behind::Waves(&w));
        let name = |q: &Quad| {
            let cases = s.slots.iter().filter_map(|s| s.now.as_ref());
            let mut names = cases.flat_map(|c| {
                [(&c.faces.front, "front"), (&c.faces.spine, "spine"), (&c.faces.edge, "edge"), (&c.faces.back, "back")]
            });
            let disc = s.disc.as_ref().is_some_and(|d| std::ptr::eq(&*d.face, q.face));
            names.find(|(f, _)| std::ptr::eq(*f, q.face)).map_or(if disc { "disc" } else { "old" }, |(_, n)| n)
        };
        let place = |q: &Quad| {
            [q.left.x, q.right.x, scene.horizon - q.up * q.left.scale, scene.horizon + q.down * q.left.scale]
        };
        scene.quads.iter().map(|q| (name(q), place(q))).collect()
    }

    fn only(s: &Stage, name: &str) -> Vec<[f32; 4]> {
        let mut all: Vec<_> = faces(s).into_iter().filter(|(n, _)| *n == name).map(|(_, p)| p).collect();
        all.sort_by(|a, b| a[0].total_cmp(&b[0]));
        all
    }

    fn close(a: f32, b: f32, by: f32, what: &str) {
        assert!((a - b).abs() <= by, "{what}: {a}, not {b}");
    }

    #[test]
    fn a_showcase_has_one_big_case_in_the_middle_and_the_next_ones_beside_it() {
        let mut s = stage(9, View::Showcase);
        s.focus(4);
        settle(&mut s);
        let fronts = only(&s, "front");
        assert_eq!(fronts.len(), 7, "three on either side, the last ones cut off: {fronts:?}");
        let [l, r, top, bottom] = fronts[3];
        close((l + r) / 2.0, 960.0, 8.0, "the middle of the case in focus");
        close(r - l, 360.0, 12.0, "its width");
        close(top, 253.0, 3.0, "its top");
        close(bottom, 721.0, 3.0, "its bottom");
        for (n, [l, r, top, bottom]) in [(2, fronts[2]), (4, fronts[4])] {
            close(r - l, 279.0, 12.0, "the width beside it");
            close(top, 310.0, 10.0, "the top beside it");
            close(bottom, 664.0, 10.0, "the bottom beside it");
            let gap = if n == 2 { fronts[3][0] - r } else { l - fronts[3][1] };
            close(gap, 68.0, 12.0, "between them");
        }
        // The first one has nothing to its left, and is in the middle all the same.
        s.focus(0);
        settle(&mut s);
        close((only(&s, "front")[0][0] + only(&s, "front")[0][1]) / 2.0, 960.0, 8.0, "the first case");
    }

    #[test]
    fn a_bookshelf_shows_every_spine_and_the_front_of_the_one_in_focus() {
        let mut s = stage(20, View::Bookshelf);
        s.focus(7);
        settle(&mut s);
        let spines = only(&s, "spine");
        assert_eq!(spines.len(), 20);
        let wide: Vec<_> = only(&s, "front").into_iter().filter(|[l, r, ..]| r - l > 300.0).collect();
        assert_eq!(wide.len(), 1, "one front");
        let [l, r, top, bottom] = wide[0];
        close(r - l, 380.0, 12.0, "the width of the one in focus");
        close(top, 240.0, 4.0, "its top");
        close(bottom, 733.0, 4.0, "its bottom");
        for w in spines[..7].windows(2) {
            close(w[1][0] - w[0][0], 46.0, 1.5, "from spine to spine");
            close(w[0][1] - w[0][0], 38.0, 1.5, "a spine");
            close(w[0][2], 259.0, 3.0, "the top of a spine");
            close(w[0][3], 715.0, 3.0, "the bottom of a spine");
        }
        // The row as a whole stands in the middle.
        close(spines[0][0] + spines[19][1], 1920.0, 6.0, "both ends");
    }

    #[test]
    fn a_long_bookshelf_stays_with_the_focus_and_ends_at_the_margins() {
        let mut s = stage(80, View::Bookshelf);
        let first = only(&s, "front").into_iter().find(|[l, r, ..]| r - l > 300.0).unwrap();
        close(first[0], 96.0, 12.0, "the left end");
        s.focus(40);
        settle(&mut s);
        let front = only(&s, "front").into_iter().find(|[l, r, ..]| r - l > 300.0).unwrap();
        close((front[0] + front[1]) / 2.0, 960.0, 10.0, "the focus");
        s.focus(79);
        settle(&mut s);
        let front = only(&s, "front").into_iter().find(|[l, r, ..]| r - l > 300.0).unwrap();
        // Its far edge is further away, and so a little nearer to the middle.
        close(front[1], 1824.0, 36.0, "the right end");
    }

    #[test]
    fn no_case_ever_stands_before_the_front_of_another() {
        for view in BOTH {
            let mut s = stage(14, view);
            s.focus(6);
            settle(&mut s);
            s.focus(8);
            for _ in 0..50 {
                s.step(1.0 / 60.0);
                // Spines and wide fronts; the slivers of fronts between spines are meant to be covered.
                let own = if view == View::Bookshelf { "spine" } else { "front" };
                let mut own: Vec<[f32; 4]> = only(&s, own);
                own.sort_by(|a, b| a[0].total_cmp(&b[0]));
                assert!(own.windows(2).all(|w| w[0][1] <= w[1][0] + 0.5), "{view:?} {own:?}");
            }
        }
    }

    #[test]
    fn the_spines_far_from_the_focus_hardly_move_in_a_step() {
        let mut s = stage(20, View::Bookshelf);
        s.focus(10);
        settle(&mut s);
        let start = only(&s, "spine");
        s.focus(11);
        let (mut last, mut most) = (start.clone(), 0.0_f32);
        while s.step(1.0 / 60.0) {
            last = only(&s, "spine");
            for i in (0..9).chain(13..20) {
                most = most.max((last[i][0] - start[i][0]).abs());
            }
        }
        assert!(most < 20.0, "they sway by {most}");
        close(last[3][0], start[3][0], 2.0, "and are back where they were");
    }

    #[test]
    fn nothing_shines_through_where_two_faces_meet() {
        for view in BOTH {
            let mut s = stage(7, view);
            s.focus(3);
            for _ in 0..40 {
                s.step(1.0 / 60.0);
                let w = Waves::new(64, 36);
                let scene = s.scene(Behind::Waves(&w));
                // Two faces of one case are as large as each other at the edge they share.
                let one = |a: Edge, b: Edge| a.scale == b.scale && (a.x - b.x).abs() < 1.5;
                let mut count = 0;
                for two in scene.quads.windows(2) {
                    let (first, second) = (&two[0], &two[1]);
                    if one(first.right, second.left) {
                        assert_eq!(first.right.x, second.left.x.ceil(), "{view:?}");
                        count += 1;
                    } else if one(first.left, second.right) {
                        assert_eq!(first.left.x, second.right.x.floor(), "{view:?}");
                        count += 1;
                    }
                }
                assert!(count > 0, "{view:?} shows no two faces of a case");
            }
        }
    }

    #[test]
    fn a_tile_has_no_square_side_beside_its_round_corners() {
        let sides = |radius: f32, view: View| {
            let mut s = stage(1, view);
            s.reshape(0, Arc::new(CaseSpec { spine_radius: radius, ..item().0 }));
            let w = Waves::new(64, 36);
            let scene = s.scene(Behind::Waves(&w));
            let front = std::ptr::from_ref(&s.slots[0].now.as_ref().unwrap().faces.front);
            scene.quads.iter().filter(|q| !std::ptr::eq(q.face, front)).map(|q| q.opacity).sum::<f32>()
        };
        assert_eq!((sides(15.0, View::Showcase), sides(1.6, View::Showcase)), (0.0, 1.0));
    }

    #[test]
    fn on_the_way_to_a_bookshelf_a_corner_is_before_the_edge_it_covers() {
        let mut s = stage(20, View::Showcase);
        s.focus(9);
        settle(&mut s);
        s.view(View::Bookshelf, false);
        while s.much(View::Bookshelf) < 0.5 {
            s.step(1.0 / 60.0);
        }
        // Those at the right of the one in focus come after each other, from left to right.
        let fronts: Vec<[f32; 4]> = faces(&s).into_iter().filter(|(n, _)| *n == "front").map(|(_, p)| p).collect();
        let right: Vec<f32> = fronts.iter().map(|p| p[0]).filter(|x| *x > 1300.0).collect();
        assert!(right.len() > 2 && right.is_sorted(), "{right:?}");
    }

    #[test]
    fn one_step_takes_about_a_third_of_a_second() {
        for view in BOTH {
            let mut s = stage(9, view);
            s.focus(1);
            let mut t = 0.0;
            while (s.focus.x - 1.0).abs() > 0.05 {
                s.step(1.0 / 60.0);
                t += 1.0 / 60.0;
            }
            assert!((0.2..0.4).contains(&t), "{t} s");
            assert!(settle(&mut s) < 1.5, "and then all is at rest");
        }
    }

    #[test]
    fn motion_does_not_depend_on_the_frame_rate() {
        let (mut a, mut b) = (stage(5, View::Showcase), stage(5, View::Showcase));
        for s in [&mut a, &mut b] {
            s.focus(4);
            s.view(View::Bookshelf, false);
        }
        for _ in 0..12 {
            a.step(1.0 / 60.0);
        }
        for _ in 0..6 {
            b.step(1.0 / 30.0);
        }
        assert!((a.focus.x - b.focus.x).abs() < 0.02 && (a.views[1].x - b.views[1].x).abs() < 0.02);
    }

    #[test]
    fn a_change_of_view_has_no_jump_in_it() {
        let mut s = stage(20, View::Showcase);
        s.focus(5);
        settle(&mut s);
        let middle = |s: &Stage| {
            let f = only(s, "front").into_iter().max_by(|a, b| (a[1] - a[0]).total_cmp(&(b[1] - b[0]))).unwrap();
            (f[0] + f[1]) / 2.0
        };
        let mut last = middle(&s);
        s.view(View::Bookshelf, false);
        for _ in 0..90 {
            s.step(1.0 / 60.0);
            let now = middle(&s);
            assert!((now - last).abs() < 60.0, "from {last} to {now}");
            last = now;
        }
        // That of the one in focus is seen only near the middle.
        assert!(only(&s, "spine").len() >= 19);
    }

    #[test]
    fn a_panel_moves_all_of_it_over_and_dims_it() {
        for view in BOTH {
            let mut s = stage(20, view);
            s.focus(9);
            settle(&mut s);
            s.aside(true);
            settle(&mut s);
            let wide = |p: &[f32; 4]| p[1] - p[0];
            let front = only(&s, "front").into_iter().max_by(|a, b| wide(a).total_cmp(&wide(b))).unwrap();
            assert!(front[0] > 40.0 && front[1] < LEFT_OVER, "{view:?}: beside the panel, {front:?}");
            let w = Waves::new(64, 36);
            assert!(s.scene(Behind::Waves(&w)).dim > 0.3);
            s.aside(false);
            settle(&mut s);
            assert_eq!(s.scene(Behind::Waves(&w)).dim, 0.0);
        }
    }

    fn printed(rgb: [u8; 3]) -> Arc<Face> {
        let [r, g, b] = rgb;
        Arc::new(crate::disc::draw(&crate::texture::Bitmap::new(4, 4, [r, g, b, 255]), 120.0, 1.0))
    }

    fn disc() -> Arc<Face> {
        printed([90, 120, 40])
    }

    /// The view with the disc, at rest with the disc of the first game out.
    fn alone(n: usize) -> Stage {
        let mut s = stage(n, View::Disc);
        s.disc(0, disc());
        settle(&mut s);
        s
    }

    #[test]
    fn one_case_stands_at_the_left_with_its_disc_half_way_out() {
        let s = alone(9);
        let (fronts, discs) = (only(&s, "front"), only(&s, "disc"));
        assert_eq!((fronts.len(), discs.len()), (1, 1));
        let ([_, r, top, bottom], [l, end, high, low]) = (fronts[0], discs[0]);
        let left = only(&s, "spine")[0][0];
        close(left, 102.0, 10.0, "the left edge of the case");
        close(r, 451.0, 12.0, "its right edge");
        close(top, 260.0, 6.0, "its top");
        close(bottom, 714.0, 6.0, "its bottom");
        close(end - r, 127.0, 10.0, "what is to be seen of the disc");
        close(end - l, 301.0, 12.0, "as wide");
        close(low - high, 301.0, 12.0, "as it is high");
        close((low + high) / 2.0, 487.0, 4.0, "level with the middle of the case");
        // It is put on first, so the case is before it.
        let order: Vec<_> = faces(&s).into_iter().map(|(name, _)| name).collect();
        assert_eq!(order[0], "disc", "{order:?}");
    }

    #[test]
    fn on_a_step_the_disc_goes_in_first_and_the_next_one_comes_out_after_its_case() {
        let mut s = alone(9);
        let before = only(&s, "disc")[0];
        s.focus(1);
        s.disc(1, disc());
        let mut came = None;
        for frame in 1..=60 {
            s.step(1.0 / 60.0);
            let t = frame as f32 / 60.0;
            let out = s.out.x;
            if (0.12..0.21).contains(&t) {
                assert!(out < 0.05, "{out} after {t} s");
            }
            if came.is_none() && out > 0.9 {
                came = Some(t);
            }
        }
        let came = came.expect("the disc of the next game comes out");
        assert!((0.40..0.62).contains(&came), "after {came} s");
        settle(&mut s);
        close(only(&s, "disc")[0][1], before[1], 1.0, "as far as the one before it");
        assert_eq!(only(&s, "front").len(), 1, "and the last case is gone");
    }

    #[test]
    fn the_disc_is_not_seen_through_a_case_that_goes() {
        let mut s = alone(3);
        s.focus(1);
        for _ in 0..30 {
            s.step(1.0 / 60.0);
            let w = Waves::new(64, 36);
            let scene = s.scene(Behind::Waves(&w));
            // What is drawn right after a disc is the case that it is in.
            let Some(d) = &s.disc else { continue };
            let Some(at) = scene.quads.iter().position(|q| std::ptr::eq(q.face, &*d.face)) else { continue };
            let through = scene.quads[at].opacity * (1.0 - scene.quads[at + 1].opacity);
            assert!(through < 0.08, "{through}");
        }
    }

    #[test]
    fn a_disc_waits_for_a_case_that_is_drawn_late() {
        let mut s = alone(3);
        let case = s.slots[0].now.clone();
        s.set(s.slots.iter().map(|slot| slot.spec.clone()).collect(), 0);
        s.disc(0, disc());
        for _ in 0..30 {
            s.step(1.0 / 60.0);
        }
        s.put(0, case);
        let mut out = 0.0;
        for _ in 0..90 {
            s.step(1.0 / 60.0);
            assert!(s.slots[0].appear >= 1.0 || s.out.x < 0.004, "{} out of half a case", s.out.x);
            out = s.out.x;
        }
        close(out, 1.0, 0.02, "and then it comes");
    }

    #[test]
    fn the_same_disc_printed_again_stays_where_it_is() {
        let mut s = alone(3);
        // To a game without one, and back.
        s.focus(1);
        settle(&mut s);
        s.focus(0);
        settle(&mut s);
        s.disc(0, disc());
        s.step(1.0 / 60.0);
        close(s.out.x, 1.0, 0.02, "it does not go in and come out again");
        assert!(s.next.is_none());
        s.view(View::Showcase, false);
        settle(&mut s);
        assert!(s.disc.is_none(), "and it is not kept for the other views");
    }

    #[test]
    fn no_disc_comes_out_while_the_button_is_held_or_of_a_game_without_one() {
        let mut s = alone(30);
        for i in 1..12 {
            s.focus(i);
            s.disc(i, disc());
            for frame in 0..8 {
                s.step(1.0 / 60.0);
                assert!((i, frame) < (1, 7) || s.out.x < 0.05, "{} at game {i}", s.out.x);
            }
        }
        settle(&mut s);
        assert_eq!(only(&s, "disc").len(), 1);
        // Nobody hands over a disc for this one.
        s.focus(12);
        assert!(settle(&mut s) < 1.5, "it is not waited for");
        assert!(only(&s, "disc").is_empty());
        // One of an unknown size is not drawn either.
        s.reshape(12, Arc::new(CaseSpec { disc: 0.0, ..item().0 }));
        s.disc(12, disc());
        settle(&mut s);
        assert!(only(&s, "disc").is_empty());
    }

    #[test]
    fn a_disc_with_a_better_picture_goes_in_and_comes_out_again() {
        let mut s = alone(3);
        let better = printed([200, 30, 60]);
        s.disc(0, better.clone());
        s.step(1.0 / 60.0);
        assert!(!Arc::ptr_eq(&s.disc.as_ref().unwrap().face, &better), "not in plain sight");
        settle(&mut s);
        assert!(Arc::ptr_eq(&s.disc.as_ref().unwrap().face, &better) && s.out.x == 1.0);
    }

    #[test]
    fn any_view_turns_into_any_other_without_a_jump() {
        for from in VIEWS {
            for to in VIEWS {
                let mut s = stage(9, from);
                s.disc(4, disc());
                s.focus(4);
                settle(&mut s);
                s.view(to, false);
                // Changed again half way: it goes on from where it is.
                for (frame, back) in (0..60).map(|i| (i, i == 12)) {
                    let place = |s: &Stage| s.stands(4.0, 0.0)[4];
                    let last = place(&s);
                    if back {
                        s.view(from, false);
                        // It is painted anew for every change of the view.
                        s.disc(4, disc());
                    }
                    s.step(1.0 / 60.0);
                    let now = place(&s);
                    assert!((now.x - last.x).abs() < 60.0 && (now.scale - last.scale).abs() < 0.2, "{from:?} {to:?} {frame}");
                    close(s.views.iter().map(|v| v.x).sum(), 1.0, 0.01, "all views together");
                }
                settle(&mut s);
                assert_eq!((s.shows(), s.much(from)), (from, 1.0));
                assert_eq!(only(&s, "disc").len(), usize::from(from == View::Disc));
            }
        }
    }

    #[test]
    fn a_panel_dims_the_case_with_the_disc_where_it_stands() {
        let mut s = alone(3);
        let before = only(&s, "front")[0];
        s.aside(true);
        settle(&mut s);
        close(only(&s, "front")[0][0], before[0], 1.0, "its place");
        assert!(s.scene(Behind::Waves(&Waves::new(64, 36))).dim > 0.3);
    }

    #[test]
    fn an_empty_shelf_is_fine() {
        let w = Waves::new(64, 36);
        let mut s = Stage::new(64, 36);
        s.set(Vec::new(), 0);
        s.focus(9);
        s.aside(true);
        s.view(View::Bookshelf, false);
        s.put(3, None);
        settle(&mut s);
        assert!(s.scene(Behind::Waves(&w)).quads.is_empty());
        assert_eq!((s.wanted(), s.colours()), (0..0, None));
    }

    #[test]
    fn only_cases_on_the_screen_are_drawn_and_kept() {
        for view in BOTH {
            let mut s = stage(400, view);
            s.focus(200);
            settle(&mut s);
            let on = |p: &[f32; 4]| p[1] > 0.0 && p[0] < 1920.0;
            let count = |name: &str| only(&s, name).iter().filter(|p| on(p)).count();
            let shown = count("front").max(count("spine"));
            assert!((5..40).contains(&shown), "{view:?} draws {shown}");
            let wanted = s.wanted();
            assert!(wanted.contains(&200) && (shown..48).contains(&wanted.len()), "{view:?} keeps {wanted:?}");
        }
        assert_eq!(stage(3, View::Bookshelf).wanted(), 0..3);
        assert_eq!(stage(3, View::Showcase).wanted(), 0..3);
    }

    #[test]
    fn focus_is_clamped_to_the_shelf() {
        let mut s = stage(3, View::Showcase);
        s.focus(99);
        assert_eq!(s.focus.target, 2.0);
    }

    #[test]
    fn new_artwork_fades_over_the_old_without_a_gap() {
        let mut s = stage(2, View::Showcase);
        s.put(0, Some(Arc::new(case(108))));
        s.step(0.03);
        let w = Waves::new(64, 36);
        let shown = |s: &Stage| s.scene(Behind::Waves(&w)).quads.iter().map(|q| q.opacity).collect::<Vec<_>>();
        let opacity = shown(&s);
        assert!(opacity.contains(&1.0) && opacity.iter().any(|o| *o > 0.0 && *o < 1.0), "{opacity:?}");
        settle(&mut s);
        assert!(shown(&s).iter().all(|o| *o == 1.0));
    }

    #[test]
    fn with_reduced_motion_everything_is_in_its_place_at_once() {
        let mut s = stage(20, View::Showcase);
        s.reduced_motion = true;
        s.focus(6);
        s.view(View::Bookshelf, false);
        s.step(1.0 / 30.0);
        s.step(1.0 / 30.0);
        assert!((s.focus.x - 6.0).abs() < 0.01 && s.much(View::Bookshelf) > 0.99);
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
        for view in VIEWS {
            let mut s = stage(5, view);
            s.disc(1, disc());
            s.focus(1);
            s.step(0.05);
            let w = Waves::new(1920, 1080);
            let (mut out, mut bare) = (Vec::new(), Vec::new());
            let r = Renderer::new(2);
            r.compose(&s.scene(Behind::Waves(&w)), &mut out);
            r.compose(&Scene { quads: Vec::new(), ..s.scene(Behind::Waves(&w)) }, &mut bare);
            assert_eq!(out.len(), 1920 * 1080 * 4);
            assert!(out != bare && out.chunks(4).all(|p| p[3] == 255));
        }
    }
}
