//! The render thread. It works one frame ahead of the UI and sleeps when nothing on the
//! shelf moves. While only the light behind the cases flows, the UI takes its pictures at
//! half the pace. A frame puts finished pictures together: the cases are drawn once, by the
//! threads in `covers.rs`.

use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::thread::{Builder, available_parallelism};
use std::time::{Duration, Instant};

use pk_platform::{LogLevel, Services};
use shelf_render::backdrop::{Backdrop, Text};
use shelf_render::math::smoothstep;
use shelf_render::raster::{Behind, Renderer};
use shelf_render::sprite::Face;
use shelf_render::stage::{Stage, View};
use shelf_render::waves::{Scratch, Waves};

use crate::covers::{Covers, Done, Game, Orders, RETRY};

pub const URI: &str = "shelf://view";
/// How far past the cases that are wanted others may keep their pictures.
const SPARE: usize = 12;
/// How long one game's picture takes to turn into the next one's.
const FADE_SECONDS: f32 = 0.45;
/// The same where the picture is most of what there is to see, and has to keep up.
const QUICK_FADE_SECONDS: f32 = 0.28;
/// A picture takes milliseconds. One that is owed this long is not coming.
const STALL: Duration = Duration::from_secs(3);
/// The time between two pictures while only the light flows: every other frame of the screen.
const FLOW: Duration = Duration::from_millis(30);
/// Of so many of them, the time each may take. A console that is slower than that has
/// better things to do.
const PACE: (u32, Duration) = (90, Duration::from_millis(45));
/// After so many pictures of a kind the log says how long they took.
const MEASURED: usize = 120;

pub enum Command {
    Show(Vec<Game>, usize),
    Focus(usize),
    View(View),
    /// Moves all of it over for a panel at the right, or back.
    Aside(bool),
    /// What is behind the cases: the picture of each game, or light, which may flow.
    Behind { pictures: bool, flow: bool },
    ReducedMotion(bool),
    Done(Done),
}

pub struct Picture {
    pub width: usize,
    pub height: usize,
    pub rgba: Vec<u8>,
    /// Colour for the controller's light bar.
    pub light: [u8; 3],
}

#[derive(Clone, Copy, Default)]
pub struct Stats {
    /// What the last moving frame took to put together.
    pub ms: f32,
    pub threads: usize,
}

struct State {
    commands: Vec<Command>,
    ready: Option<Picture>,
    resting: bool,
    /// Nothing moves but the light behind the cases.
    flowing: bool,
    pace: Pace,
    stats: Stats,
    /// Since when the render thread has owed a picture: there is work for it,
    /// and no finished picture is waiting to be taken.
    owed: Option<Instant>,
    /// When a picture was last asked for.
    asked: Option<Instant>,
}

/// Whether the flowing light keeps up.
#[derive(Default)]
struct Pace {
    /// When a picture was last handed over, and since when and how many were in a row.
    last: Option<Instant>,
    since: Option<Instant>,
    count: u32,
    tired: bool,
}

impl Pace {
    fn count(&mut self, now: Instant, flowing: bool) {
        let gap = self.last.replace(now).map(|t| now - t);
        // Something else was going on, or the whole app was paused.
        if !flowing || gap.is_none_or(|g| g > PACE.1 * 10) {
            (self.since, self.count) = (Some(now), 0);
            return;
        }
        self.count += 1;
        if self.count >= PACE.0 {
            self.tired |= self.since.is_some_and(|t| now - t > PACE.1 * PACE.0);
            (self.since, self.count) = (Some(now), 0);
        }
    }
}

/// How long the first pictures of a kind took, for the log.
#[derive(Default)]
struct Times(Vec<f32>);

impl Times {
    /// The usual time and the longest, once there are enough of them.
    fn add(&mut self, ms: f32) -> Option<(f32, f32)> {
        if self.0.len() >= MEASURED {
            return None;
        }
        self.0.push(ms);
        (self.0.len() == MEASURED).then(|| {
            self.0.sort_by(f32::total_cmp);
            (self.0[MEASURED / 2], self.0[MEASURED - 1])
        })
    }
}

/// What `Theatre::take` hands over.
pub struct Taken {
    pub picture: Option<Picture>,
    /// More pictures are coming.
    pub moving: bool,
    /// They go on coming, but only the light behind the cases changes.
    pub flowing: bool,
    /// The render thread has stopped answering; the app should draw its own shelf.
    pub stalled: bool,
}

struct Shared {
    state: Mutex<State>,
    wake: Condvar,
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn send(&self, c: Command) {
        let mut s = self.lock();
        s.commands.push(c);
        if s.ready.is_none() && s.owed.is_none() {
            s.owed = Some(Instant::now());
        }
        drop(s);
        self.wake.notify_all();
    }
}

pub struct Theatre {
    shared: Arc<Shared>,
    orders: Arc<Orders>,
}

impl Theatre {
    pub fn open(services: Services, width: usize, height: usize) -> Theatre {
        let shared = Arc::new(Shared {
            state: Mutex::new(State {
                commands: Vec::new(),
                ready: None,
                resting: true,
                flowing: false,
                pace: Pace::default(),
                stats: Stats::default(),
                owed: None,
                asked: None,
            }),
            wake: Condvar::new(),
        });
        let orders = Arc::new(Orders::default());
        let (inner, queue) = (shared.clone(), orders.clone());
        // Unnamed: naming a thread hangs on the console.
        let _ = Builder::new().stack_size(4 << 20).spawn(move || {
            let post = inner.clone();
            let deliver = Arc::new(move |done| post.send(Command::Done(done)));
            let covers = Covers::new(queue, services.clone(), deliver, width, height);
            Show::new(width, height, covers).run(&inner, &|line| services.log.log(LogLevel::Info, line));
        });
        Theatre { shared, orders }
    }

    pub fn send(&self, c: Command) {
        self.shared.send(c);
    }

    /// The next picture, if it is ready.
    pub fn take(&self) -> Taken {
        // Asked first: artwork is delivered as a command before it stops counting.
        let printing = self.orders.pending();
        let mut s = self.shared.lock();
        // Nobody asked for a while: the whole app was paused, in rest mode for example,
        // and the render thread with it.
        let paused = s.asked.replace(Instant::now()).is_some_and(|t| t.elapsed() > STALL / 2);
        if paused && s.owed.is_some() {
            s.owed = Some(Instant::now());
        }
        let flowing = s.flowing && s.commands.is_empty();
        if flowing && s.pace.last.is_some_and(|t| t.elapsed() < FLOW) {
            return Taken { picture: None, moving: printing, flowing, stalled: false };
        }
        let picture = s.ready.take();
        let busy = !s.resting || !s.commands.is_empty();
        if picture.is_some() {
            // The render thread was waiting for this; now the next one is owed.
            s.owed = busy.then(Instant::now);
            s.pace.count(Instant::now(), flowing);
        }
        let stalled = s.owed.is_some_and(|since| since.elapsed() > STALL);
        drop(s);
        if picture.is_some() {
            self.shared.wake.notify_all();
        }
        Taken {
            picture,
            moving: printing || (busy && !flowing),
            flowing,
            stalled,
        }
    }

    pub fn stats(&self) -> Stats {
        self.shared.lock().stats
    }
}

/// The picture behind the cases, and the one it is replacing.
struct Scenery {
    old: Arc<Backdrop>,
    new: Arc<Backdrop>,
    /// 0 = old, 1 = new.
    fade: f32,
    /// What `new` shows, or will show once it is painted.
    key: Option<u64>,
    /// When `new` was painted without the picture it should have.
    poor: Option<Instant>,
    /// The disc that came with `new`.
    disc: Option<Arc<Face>>,
}

impl Scenery {
    fn of(picture: Backdrop) -> Scenery {
        let new = Arc::new(picture);
        Scenery { old: new.clone(), new, fade: 1.0, key: None, poor: None, disc: None }
    }

    fn change(&mut self, to: Backdrop) {
        // Interrupted half way: carries on from what is on screen.
        self.old = match self.blend() {
            1.0 => self.new.clone(),
            t => Arc::new(Backdrop::between(&self.old, &self.new, t)),
        };
        self.new = Arc::new(to);
        self.fade = 0.0;
    }

    fn blend(&self) -> f32 {
        smoothstep(0.0, 1.0, self.fade)
    }

    /// False once the new picture is all there is.
    fn step(&mut self, dt: f32, seconds: f32, reduced_motion: bool) -> bool {
        if self.fade >= 1.0 {
            return false;
        }
        self.fade = if reduced_motion { 1.0 } else { (self.fade + dt / seconds).min(1.0) };
        if self.fade >= 1.0 {
            self.old = self.new.clone();
        }
        true
    }
}

struct Show {
    width: usize,
    height: usize,
    stage: Stage,
    waves: Waves,
    /// The light flows.
    flow: bool,
    /// Whether it keeps up has to be measured again: it was asked for, or something else is
    /// before it now.
    anew: bool,
    /// The picture of each game is behind the cases, instead of the light.
    pictures: bool,
    /// The last of them still fades over to the light.
    leaving: bool,
    scenery: Scenery,
    covers: Covers,
    games: Vec<Game>,
    keys: Vec<u64>,
    /// The key of the picture each case shows, if it has one.
    shown: Vec<Option<u64>>,
    focus: usize,
}

impl Show {
    fn new(width: usize, height: usize, covers: Covers) -> Show {
        Show {
            width,
            height,
            stage: Stage::new(width, height),
            waves: Waves::new(width, height),
            flow: false,
            anew: false,
            pictures: false,
            leaving: false,
            scenery: Scenery::of(Backdrop::plain(width, height)),
            covers,
            games: Vec::new(),
            keys: Vec::new(),
            shown: Vec::new(),
            focus: 0,
        }
    }

    fn run(mut self, shared: &Shared, log: &dyn Fn(&str)) {
        let (width, height) = (self.width, self.height);
        // Copying is cheap; the UI engine and JavaScript keep the other cores.
        let cores = available_parallelism().map_or(8, |n| n.get());
        let threads = cores.saturating_sub(2).clamp(2, 4);
        let renderer = Renderer::new(threads);
        let mut last = Instant::now();
        let mut resting = true;
        let (mut frames, mut light) = (Times::default(), Times::default());
        let mut tired = false;
        // The cases alone, while nothing but the light behind them moves.
        let (mut cases, mut kept) = (Vec::new(), false);
        loop {
            let commands = {
                let mut s = shared.lock();
                while s.ready.is_some() || (resting && s.commands.is_empty()) {
                    s = shared.wake.wait(s).unwrap_or_else(|e| e.into_inner());
                }
                s.resting = false;
                if s.pace.tired && !tired {
                    tired = true;
                    log("shelf: too slow for flowing light, which stands still until it is chosen again");
                }
                if !s.commands.is_empty() {
                    // Whether anything but the light moves is not known before that is drawn.
                    s.flowing = false;
                }
                std::mem::take(&mut s.commands)
            };
            let now = Instant::now();
            let dt = if resting {
                Duration::from_millis(16)
            } else {
                now - last
            };
            last = now;
            kept &= commands.is_empty();
            for c in commands {
                self.apply(c);
            }
            if std::mem::take(&mut self.anew) {
                shared.lock().pace = Pace::default();
                tired = false;
            }
            let dt = dt.as_secs_f32();
            let flowing = self.flow && !self.pictures && !self.leaving && !self.stage.reduced_motion && !tired;
            let moving = self.step(dt, flowing);
            let scene = self.stage.scene(self.behind());
            let mut rgba = Vec::new();
            if flowing && !moving {
                if !kept {
                    renderer.cases(&scene, &mut cases);
                }
                renderer.compose_with(&scene, &cases, &mut rgba);
            } else {
                renderer.compose(&scene, &mut rgba);
            }
            kept = flowing && !moving;
            if !flowing {
                // As large as the screen, for nothing.
                cases = Vec::new();
            }
            let ms = now.elapsed().as_secs_f32() * 1000.0;
            resting = !moving && !flowing;
            if moving && let Some((usual, most)) = frames.add(ms) {
                log(&format!("shelf: {usual:.1} ms a frame on {threads} threads, {most:.1} at most"));
            }
            if kept && let Some((usual, most)) = light.add(ms) {
                log(&format!("shelf: {usual:.1} ms while only the light moves, {most:.1} at most"));
            }
            let mut s = shared.lock();
            s.ready = Some(Picture {
                width,
                height,
                rgba,
                light: self.stage.light(),
            });
            s.owed = None;
            s.resting = resting;
            s.flowing = flowing && !moving;
            if moving {
                s.stats = Stats { ms, threads };
            }
        }
    }

    /// Goes on by `dt` seconds. False once nothing but the light may still move.
    fn step(&mut self, dt: f32, flowing: bool) -> bool {
        let moving = self.stage.step(dt);
        if self.pictures || self.leaving {
            let seconds = if self.text() == Text::Beside { QUICK_FADE_SECONDS } else { FADE_SECONDS };
            let fading = self.scenery.step(dt, seconds, self.stage.reduced_motion);
            if self.leaving && !(fading && self.scenery.fade < 1.0) {
                self.leaving = false;
                // Two pictures as large as the screen, for nothing.
                self.scenery = Scenery::of(Backdrop::plain(self.width, self.height));
            }
            return fading | moving;
        }
        if let Some(colours) = self.stage.colours() {
            self.waves.tint(colours);
        }
        if self.stage.reduced_motion {
            self.waves.settle();
        }
        self.waves.step(dt, flowing);
        self.waves.turning() | moving
    }

    /// A picture of the light as it is now.
    fn still(&self) -> Backdrop {
        let mut px = vec![0; self.width * self.height * 4];
        self.waves.rows(0, &mut px, 0.0, &mut Scratch::default());
        Backdrop { w: self.width, h: self.height, px }
    }

    fn behind(&self) -> Behind<'_> {
        if !self.pictures && !self.leaving {
            return Behind::Waves(&self.waves);
        }
        Behind::Pictures { old: &self.scenery.old, new: &self.scenery.new, fade: self.scenery.blend() }
    }

    /// Where this view leaves room for text.
    fn text(&self) -> Text {
        if self.stage.shows() == View::Disc { Text::Beside } else { Text::Below }
    }

    fn apply(&mut self, c: Command) {
        match c {
            Command::Show(games, focus) => self.show(games, focus),
            Command::Focus(i) => {
                self.stage.focus(i);
                self.focus = i.min(self.games.len().saturating_sub(1));
                self.fetch();
            }
            Command::View(view) => {
                self.anew |= view != self.stage.shows();
                self.stage.view(view, self.games.is_empty());
                self.fetch();
            }
            Command::Aside(on) => self.stage.aside(on),
            Command::Behind { pictures, flow } => {
                self.anew |= flow && !self.flow;
                self.flow = flow;
                // One fades over to the other: a view can have its own.
                if self.pictures && !pictures {
                    if let Some(colours) = self.stage.colours() {
                        self.waves.tint(colours);
                        self.waves.settle();
                    }
                    self.scenery.change(self.still());
                    (self.scenery.key, self.scenery.poor, self.scenery.disc) = (None, None, None);
                    self.covers.paint(None);
                    self.leaving = true;
                } else if pictures && !self.pictures {
                    // Nobody has seen the light yet when there are no games.
                    if !self.leaving && !self.games.is_empty() {
                        self.scenery = Scenery::of(self.still());
                    }
                    self.leaving = false;
                }
                self.pictures = pictures;
                self.scene();
            }
            Command::ReducedMotion(on) => self.stage.reduced_motion = on,
            Command::Done(Done::Backdrop { key, made, whole }) => {
                // Too late when the focus has moved on.
                if self.scenery.key == Some(key) {
                    let again = self.scenery.poor.is_some();
                    self.scenery.poor = (!whole).then(Instant::now);
                    // Another try without the picture gives what is there already.
                    if whole || !again {
                        self.scenery.change(made.behind);
                        self.scenery.disc = made.disc;
                        self.show_disc();
                    }
                }
            }
            Command::Done(Done::Case { key, made, whole }) => {
                if self.covers.store(key, made, whole) {
                    // A second try at a cover takes over from the case that is there.
                    for (shown, _) in self.shown.iter_mut().zip(&self.keys).filter(|(_, k)| **k == key) {
                        *shown = None;
                    }
                }
                self.fetch();
            }
        }
    }

    fn show(&mut self, games: Vec<Game>, focus: usize) {
        let same = games.len() == self.games.len()
            && games.iter().zip(&self.games).all(|(a, b)| a.id == b.id);
        self.keys = games.iter().map(Game::key).collect();
        self.games = games;
        self.focus = focus.min(self.games.len().saturating_sub(1));
        if same {
            // An edit or new artwork: a changed case keeps its old picture
            // until the new one is drawn, so nothing blinks.
            self.stage.focus(focus);
            for (i, g) in self.games.iter().enumerate() {
                self.stage.reshape(i, g.spec.clone());
            }
        } else {
            self.shown = vec![None; self.games.len()];
            let specs = self.games.iter().map(|g| g.spec.clone()).collect();
            self.stage.set(specs, focus);
        }
        self.fetch();
    }

    /// Puts the disc that came with the picture behind the case in focus, unless it is there.
    fn show_disc(&mut self) {
        if let Some(disc) = &self.scenery.disc {
            self.stage.disc(self.focus, disc.clone());
        }
    }

    /// Asks for the picture of the game in focus.
    fn scene(&mut self) {
        if !self.pictures {
            return;
        }
        let text = self.text();
        let game = self.games.get(self.focus);
        let key = game.map(|g| g.backdrop_key(text));
        let order = game.map(|g| (g.clone(), text));
        if key == self.scenery.key {
            if self.scenery.poor.is_some_and(|tried| tried.elapsed() > RETRY) {
                self.scenery.poor = Some(Instant::now());
                self.covers.paint(order);
            }
            // The game before it may have had the same one.
            self.show_disc();
            return;
        }
        self.scenery.key = key;
        self.scenery.poor = None;
        self.scenery.disc = None;
        if order.is_none() {
            self.scenery.change(Backdrop::plain(self.width, self.height));
        }
        self.covers.paint(order);
    }

    /// Asks for the cases around the focus, shows the ones that are ready and
    /// lets go of what is far away.
    fn fetch(&mut self) {
        let focus = self.focus;
        self.scene();
        let wanted = self.stage.wanted();
        let near = |i: usize| wanted.contains(&i);
        let far = |i: usize| i + SPARE < wanted.start || i >= wanted.end + SPARE;
        let mut order: Vec<usize> = wanted.clone().collect();
        order.sort_by_key(|i| i.abs_diff(focus));
        let held = (0..self.games.len()).filter(|i| near(*i) || self.stage.has(*i));
        self.covers.hold(held.map(|i| self.keys[i]).collect());
        self.covers.want(order.iter().map(|i| &self.games[*i]));
        for i in 0..self.games.len() {
            let key = self.keys[i];
            if near(i) && self.shown[i] != Some(key) {
                if let Some(made) = self.covers.get(key) {
                    self.stage.put(i, Some(made));
                    self.shown[i] = Some(key);
                }
            } else if self.stage.has(i) && far(i) {
                self.stage.put(i, None);
                self.shown[i] = None;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use pk_js::testing::test_services;
    use shelf_render::format::CaseSpec;
    use pk_protocol::Value;

    use crate::covers::Scene;

    fn games(n: usize) -> Vec<Game> {
        let list = (0..n)
            .map(|i| {
                Value::obj([
                    ("id", Value::from(format!("g{i}"))),
                    ("title", Value::from(format!("Game {i}"))),
                    ("case", Value::obj([("w", Value::from(135.0))])),
                ])
            })
            .collect::<Vec<_>>();
        crate::parse::games(&Value::obj([("games", Value::arr(list))])).unwrap()
    }

    fn show(width: usize, height: usize) -> Show {
        let services = test_services().services;
        let covers = Covers::new(Arc::default(), services, Arc::new(|_| {}), width, height);
        Show::new(width, height, covers)
    }

    /// What the background threads would hand back for one game.
    fn made(show: &Show, i: usize) -> Command {
        let services = test_services().services;
        let (made, whole) = crate::covers::make(
            &show.games[i],
            false,
            &services,
            &crate::covers::Hush::default(),
            &Renderer::new(1),
            show.height,
        );
        Command::Done(Done::Case { key: show.keys[i], made, whole })
    }

    /// Presents until the shelf is at rest; returns the last picture.
    fn settle(t: &Theatre) -> Picture {
        let start = Instant::now();
        let mut last = None;
        loop {
            assert!(start.elapsed() < Duration::from_secs(40), "never settles");
            let taken = t.take();
            assert!(!taken.stalled);
            if taken.picture.is_some() {
                last = taken.picture;
            } else if !taken.moving && last.is_some() {
                return last.unwrap();
            }
            std::thread::sleep(Duration::from_millis(1));
        }
    }

    #[test]
    fn draws_until_at_rest_and_wakes_for_commands() {
        let t = Theatre::open(test_services().services, 480, 270);
        assert!(!t.take().moving, "an empty shelf is idle");
        t.send(Command::ReducedMotion(true));
        t.send(Command::Show(games(5), 0));
        let a = settle(&t);
        assert_eq!(a.rgba.len(), 480 * 270 * 4);
        assert!(a.rgba.chunks(4).all(|p| p[3] == 255));
        assert!(a.rgba != Backdrop::plain(480, 270).px, "the cases are there");
        t.send(Command::Focus(4));
        let b = settle(&t);
        assert!(a.rgba != b.rgba);
        t.send(Command::Aside(true));
        let c = settle(&t);
        assert!(b.rgba != c.rgba);
        t.send(Command::View(View::Bookshelf));
        assert!(settle(&t).rgba != c.rgba);
        assert!(t.take().picture.is_none());
        assert!(t.shared.lock().owed.is_none(), "nothing is owed at rest");
    }

    #[test]
    fn the_light_flows_on_at_half_the_pace_and_the_cases_count_as_still() {
        let t = Theatre::open(test_services().services, 480, 270);
        t.send(Command::Show(games(3), 0));
        settle(&t);
        t.send(Command::Behind { pictures: false, flow: true });
        // Until nothing but the light moves.
        while !{ t.take().flowing } {
            std::thread::sleep(Duration::from_millis(1));
        }
        let (start, mut pictures) = (Instant::now(), 0);
        while pictures < 10 {
            let taken = t.take();
            assert!(taken.flowing && !taken.moving && !taken.stalled);
            pictures += usize::from(taken.picture.is_some());
            std::thread::sleep(Duration::from_millis(1));
        }
        assert!(start.elapsed() >= FLOW * 8, "10 pictures in {:?}", start.elapsed());
        // Whoever presses a button does not wait for it, and is never told that nothing moves
        // before it has: a step takes much longer than this.
        t.send(Command::Focus(1));
        let start = Instant::now();
        while start.elapsed() < Duration::from_millis(60) {
            let taken = t.take();
            assert!(taken.moving && !taken.flowing, "after {:?}", start.elapsed());
        }
        // It stands still for whoever wants less movement.
        t.send(Command::ReducedMotion(true));
        settle(&t);
        assert!(!t.take().flowing);
        t.send(Command::ReducedMotion(false));
        while !{ t.take().flowing } {
            std::thread::sleep(Duration::from_millis(1));
        }
        t.send(Command::Behind { pictures: false, flow: false });
        settle(&t);
        assert!(!t.take().flowing);
    }

    #[test]
    fn light_that_does_not_keep_up_is_noticed_and_a_pause_is_not() {
        let begin = Instant::now();
        let run = |each: Duration, flowing: bool, pause: Duration| {
            let mut p = Pace::default();
            for i in 0..PACE.0 * 2 {
                p.count(begin + each * i + if i > 40 { pause } else { Duration::ZERO }, flowing);
            }
            p.tired
        };
        let (fine, slow, none) = (Duration::from_millis(33), Duration::from_millis(60), Duration::ZERO);
        assert!(run(slow, true, none));
        assert!(!run(fine, true, none) && !run(slow, false, none));
        assert!(!run(fine, true, Duration::from_secs(3600)), "back from rest mode");
    }

    #[test]
    fn light_that_was_too_slow_gets_another_chance_when_it_is_asked_for_again() {
        let t = Theatre::open(test_services().services, 480, 270);
        t.send(Command::Show(games(3), 0));
        let flow = |flow: bool| t.send(Command::Behind { pictures: false, flow });
        let becomes = |flowing: bool| {
            let start = Instant::now();
            while start.elapsed() < Duration::from_secs(20) {
                let taken = t.take();
                if taken.flowing == flowing && !taken.moving {
                    return true;
                }
                std::thread::sleep(Duration::from_millis(1));
            }
            false
        };
        flow(true);
        assert!(becomes(true));
        // It is noticed with the next picture.
        t.shared.lock().pace.tired = true;
        assert!(becomes(false), "too slow");
        flow(false);
        flow(true);
        assert!(becomes(true), "chosen again");
        t.shared.lock().pace.tired = true;
        assert!(becomes(false), "too slow once more");
        t.send(Command::View(View::Bookshelf));
        assert!(becomes(true), "another view");
    }

    #[test]
    fn a_render_thread_that_stops_answering_is_noticed() {
        // No thread behind this one: every picture it owes stays owed.
        let shared = Arc::new(Shared {
            state: Mutex::new(State {
                commands: Vec::new(),
                ready: None,
                resting: true,
                flowing: false,
                pace: Pace::default(),
                stats: Stats::default(),
                owed: None,
                asked: None,
            }),
            wake: Condvar::new(),
        });
        let t = Theatre { shared, orders: Arc::default() };
        assert!(!t.take().stalled);
        t.send(Command::Focus(1));
        let taken = t.take();
        assert!(taken.moving && !taken.stalled, "not yet");
        let since = t.shared.lock().owed.expect("a picture is owed");
        t.shared.lock().owed = since.checked_sub(STALL + Duration::from_secs(1));
        assert!(t.take().stalled);
        // Back from rest mode: the render thread gets its time again.
        t.shared.lock().asked = Instant::now().checked_sub(STALL);
        assert!(!t.take().stalled);
        // A finished picture that nobody has taken is not the render thread's doing.
        let mut s = t.shared.lock();
        s.owed = None;
        s.ready = Some(Picture { width: 1, height: 1, rgba: vec![0; 4], light: [0; 3] });
        drop(s);
        t.send(Command::Focus(2));
        assert!(t.shared.lock().owed.is_none());
        let taken = t.take();
        assert!(taken.picture.is_some() && !taken.stalled);
        assert!(t.shared.lock().owed.is_some(), "owed from the moment the last one was taken");
    }

    #[test]
    fn far_games_give_their_pictures_back() {
        let mut show = show(320, 180);
        show.show(games(80), 0);
        assert!(!show.stage.has(1), "nothing to show until it is drawn");
        let done = made(&show, 1);
        show.apply(done);
        assert!(show.stage.has(1));
        show.apply(Command::Focus(70));
        assert!(!show.stage.has(1));
        show.apply(Command::Focus(2));
        assert!(show.stage.has(1), "comes back from the cache");
    }

    #[test]
    fn an_edited_game_keeps_its_old_case_until_the_new_one_is_drawn() {
        let mut show = show(320, 180);
        show.show(games(3), 0);
        let done = made(&show, 0);
        show.apply(done);
        let mut edited = games(3);
        edited[0].title = "Another name".into();
        show.show(edited, 0);
        assert!(show.stage.has(0), "no gap while it is redrawn");
        assert_ne!(show.shown[0], Some(show.keys[0]));
        let done = made(&show, 0);
        show.apply(done);
        assert_eq!(show.shown[0], Some(show.keys[0]));
    }

    #[test]
    fn a_wide_picture_arriving_does_not_redraw_the_case() {
        let mut list = games(1);
        let before = list[0].key();
        list[0].hero = Some("data://wide.jpg".into());
        assert_eq!(list[0].key(), before);
    }

    #[test]
    fn only_the_picture_of_the_game_in_focus_is_shown() {
        let mut show = show(32, 18);
        let mut list = games(2);
        list[0].hero = Some("data://a.jpg".into());
        list[1].cover = Some("data://b.jpg".into());
        show.apply(Command::Behind { pictures: true, flow: false });
        let keys: Vec<_> = list.iter().map(|g| g.backdrop_key(Text::Below)).collect();
        show.show(list, 0);
        show.apply(Command::Focus(1));
        let red = || Backdrop { w: 32, h: 18, px: [90, 0, 0, 255].repeat(32 * 18) };
        let done = |key| Command::Done(Done::Backdrop { key, made: Scene { behind: red(), disc: None }, whole: true });
        show.apply(done(keys[0]));
        assert_eq!(show.scenery.fade, 1.0, "the focus has moved on");
        show.apply(done(keys[1]));
        assert!(show.scenery.step(0.1, 0.4, false));
        assert!(show.scenery.step(9.0, 0.4, false));
        assert!(!show.scenery.step(0.1, 0.4, false));
        assert!(*show.scenery.old == red());
    }

    #[test]
    fn the_disc_of_a_game_comes_with_its_picture_and_only_in_the_view_for_it() {
        let mut show = show(320, 180);
        let list: Vec<Game> = games(2)
            .into_iter()
            .map(|g| Game { spec: Arc::new(CaseSpec { disc: 120.0, ..(*g.spec).clone() }), ..g })
            .collect();
        // Neither has a picture, so both have the same one behind them, and the same disc.
        assert_eq!(list[0].backdrop_key(Text::Beside), list[1].backdrop_key(Text::Beside));
        show.apply(Command::Behind { pictures: true, flow: false });
        show.show(list, 0);
        for i in 0..2 {
            let case = made(&show, i);
            show.apply(case);
        }
        let paint = |show: &mut Show| {
            let (text, services) = (show.text(), test_services().services);
            let game = &show.games[show.focus];
            let (made, whole) = crate::covers::paint(game, text, (320, 180), &services, &Default::default());
            show.apply(Command::Done(Done::Backdrop { key: game.backdrop_key(text), made, whole }));
        };
        let settled = |show: &mut Show| {
            while show.step(1.0 / 60.0, false) {}
            show.stage.scene(show.behind()).quads.len()
        };
        paint(&mut show);
        settled(&mut show);
        assert!(show.scenery.disc.is_none());
        show.apply(Command::View(View::Disc));
        let bare = settled(&mut show);
        paint(&mut show);
        assert_eq!(settled(&mut show), bare + 1, "the disc is there");
        show.apply(Command::Focus(1));
        assert_eq!(settled(&mut show), bare + 1, "and that of a game with the same picture");
        show.apply(Command::View(View::Showcase));
        assert!(show.scenery.disc.is_none(), "painted anew for the text below the case");
    }

    #[test]
    fn the_light_and_the_pictures_fade_over_to_each_other() {
        let mut show = show(64, 36);
        show.apply(Command::Behind { pictures: false, flow: true });
        show.show(games(2), 0);
        for _ in 0..200 {
            show.step(1.0 / 60.0, true);
        }
        let on_screen = |show: &Show| {
            let mut out = Vec::new();
            let scene = shelf_render::raster::Scene { quads: Vec::new(), ..show.stage.scene(show.behind()) };
            Renderer::new(1).compose(&scene, &mut out);
            out
        };
        let apart = |a: &[u8], b: &[u8]| a.iter().zip(b).map(|(a, b)| a.abs_diff(*b)).max().unwrap_or(0);
        let light = on_screen(&show);
        show.apply(Command::Behind { pictures: true, flow: false });
        assert!(apart(&light, &on_screen(&show)) <= 1, "the light stands still until the picture is painted");
        let key = show.games[0].backdrop_key(Text::Below);
        let red = Backdrop { w: 64, h: 36, px: [90, 0, 0, 255].repeat(64 * 36) };
        show.apply(Command::Done(Done::Backdrop { key, made: Scene { behind: red.clone(), disc: None }, whole: true }));
        while show.step(1.0 / 60.0, false) {}
        assert!(apart(&red.px, &on_screen(&show)) <= 1);

        show.apply(Command::Behind { pictures: false, flow: true });
        let mut before = on_screen(&show);
        assert!(apart(&red.px, &before) <= 1, "the picture is still there");
        let mut frames = 0;
        while show.leaving {
            assert!(show.step(1.0 / 60.0, false), "it does not come to rest on the way");
            let now = on_screen(&show);
            assert!(apart(&before, &now) < 24, "no jump");
            (before, frames) = (now, frames + 1);
        }
        assert!(frames > 5);
        assert!(matches!(show.behind(), Behind::Waves(_)));
        // Back again half way.
        show.apply(Command::Behind { pictures: true, flow: false });
        show.apply(Command::Behind { pictures: false, flow: true });
        show.step(0.1, false);
        let half = on_screen(&show);
        show.apply(Command::Behind { pictures: true, flow: false });
        assert!(!show.leaving && apart(&half, &on_screen(&show)) <= 1);
    }

    #[test]
    fn a_picture_that_could_not_be_read_is_asked_for_again() {
        let mut show = show(32, 18);
        show.apply(Command::Behind { pictures: true, flow: false });
        let list = games(1);
        let key = list[0].backdrop_key(Text::Below);
        let red = |c: u8| Backdrop { w: 32, h: 18, px: [c, 0, 0, 255].repeat(32 * 18) };
        let made = |c: u8| Scene { behind: red(c), disc: None };
        show.show(list.clone(), 0);
        show.apply(Command::Done(Done::Backdrop { key, made: made(9), whole: false }));
        show.scenery.step(9.0, 0.4, false);

        show.show(list.clone(), 0);
        let tried = show.scenery.poor;
        assert!(tried.is_some_and(|t| t.elapsed() < RETRY), "not at once");
        let Some(long_ago) = Instant::now().checked_sub(RETRY * 2) else {
            return;
        };
        show.scenery.poor = Some(long_ago);
        show.show(list, 0);
        assert!(show.scenery.poor > tried, "asked again");

        show.apply(Command::Done(Done::Backdrop { key, made: made(9), whole: false }));
        assert_eq!(show.scenery.fade, 1.0, "nothing new to fade to");
        show.apply(Command::Done(Done::Backdrop { key, made: made(90), whole: true }));
        assert!(show.scenery.step(9.0, 0.4, false));
        assert!(*show.scenery.new == red(90));
        assert!(show.scenery.poor.is_none());
    }

    #[test]
    fn missing_artwork_still_draws_a_case() {
        let mut show = show(320, 180);
        let mut list = games(1);
        list[0].cover = Some("data://nope.png".into());
        list[0].hero = Some("data://nope-wide.jpg".into());
        show.show(list, 0);
        let done = made(&show, 0);
        show.apply(done);
        assert!(show.stage.has(0));
        let services = test_services().services;
        let (behind, whole) = crate::covers::paint(&show.games[0], Text::Below, (32, 18), &services, &Default::default());
        assert_eq!(behind.behind.px.len(), 32 * 18 * 4);
        assert!(!whole, "worth another try");
    }
}
