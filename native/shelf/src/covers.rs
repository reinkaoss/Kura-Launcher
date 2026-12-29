//! Makes the pictures on two background threads: every case, nearest to the
//! focus first, and what fills the screen behind them. Only so many stay in memory.

use std::collections::{HashMap, HashSet};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::thread::Builder;
use std::time::{Duration, Instant};

use pk_platform::{HttpRequest, LogLevel, Services};
use shelf_render::backdrop::{Backdrop, Text};
use shelf_render::disc;
use shelf_render::format::{CaseSpec, Kind};
use shelf_render::print::{Inputs, best_part, colours, compose};
use shelf_render::raster::Renderer;
use shelf_render::shade::Art;
use shelf_render::sprite::{Face, draw};
use shelf_render::stage::{Case, Stage};
use shelf_render::texture::{Bitmap, Black, Texture, encode};

/// Where the UI bundle lives; matches how the engine resolves `<Image source>`.
const BUNDLE: &str = "app0://www/";
/// Finished cases kept ready, about 1.6 MB each.
const CACHE_BYTES: usize = 96 << 20;
/// Pictures come from the app's own files or from services on the console itself.
const TIMEOUT_MS: u32 = 2500;
/// A service that did not answer in time is left alone for this long.
const HUSH: Duration = Duration::from_secs(10);
/// When a picture that could not be fetched is worth another try.
pub const RETRY: Duration = Duration::from_secs(20);
/// A picture takes seconds at most. One that takes longer hangs, and is not waited for.
const HANGS: Duration = Duration::from_secs(15);

#[derive(Clone)]
pub struct Game {
    pub id: String,
    pub spec: Arc<CaseSpec>,
    pub title: String,
    pub cover: Option<String>,
    /// That is a picture and no scan of a box, even where it has the shape of one.
    pub art: bool,
    /// The console's logo, for the top of the spine and of a cover that is no scan of a box.
    pub logo: Option<String>,
    /// The game's own logo, for the spine.
    pub wordmark: Option<String>,
    /// The wide picture behind the cases while this game is in focus.
    pub hero: Option<String>,
    /// The game's logo is part of that picture.
    pub titled: bool,
}

impl Game {
    /// Equal keys print the same case.
    pub fn key(&self) -> u64 {
        let mut h = DefaultHasher::new();
        format!("{:?}", self.spec).hash(&mut h);
        (&self.title, &self.cover, self.art, &self.logo, &self.wordmark).hash(&mut h);
        h.finish()
    }

    /// Equal keys have the same picture behind them, and the same disc.
    pub fn backdrop_key(&self, text: Text) -> u64 {
        let mut h = DefaultHasher::new();
        let disc = if text == Text::Beside { self.spec.disc } else { 0.0 };
        (text, disc.to_bits()).hash(&mut h);
        match (&self.hero, &self.cover) {
            (Some(hero), _) => ("hero", hero, self.titled).hash(&mut h),
            (None, Some(cover)) => ("cover", cover, boxed(&self.spec)).hash(&mut h),
            // Only the colours of the system are left.
            (None, None) => format!("{:?}{:?}", self.spec.band_color, self.spec.plastic).hash(&mut h),
        }
        h.finish()
    }
}

/// Not an app, whose square tile is a carton with neither a label nor a band.
fn boxed(spec: &CaseSpec) -> bool {
    spec.kind == Kind::Keep || !spec.label.is_empty() || spec.band > 0.0
}

/// Finished work, by the key of what was asked for.
pub enum Done {
    /// `whole`: false when a service on the console did not hand over the cover. Then
    /// there is no picture either when it was only another try.
    Case { key: u64, made: Option<Case>, whole: bool },
    /// `whole`: false when the picture it should have could not be read.
    Backdrop { key: u64, made: Scene, whole: bool },
}

/// What surrounds the case in focus.
pub struct Scene {
    pub behind: Backdrop,
    /// Its disc with the same picture on it, for the view that shows one.
    pub disc: Option<Arc<Face>>,
}

type Deliver = Arc<dyn Fn(Done) + Send + Sync>;

#[derive(Default)]
struct Queue {
    /// Most wanted last. With `true` there is a case already, which only lacks its cover.
    jobs: Vec<(Game, bool)>,
    busy: HashSet<u64>,
    /// The one picture to put behind the cases; it goes first.
    backdrop: Option<(Game, Text)>,
    painting: usize,
    /// When something was last asked for, begun or finished.
    active: Option<Instant>,
}

impl Queue {
    fn touch(&mut self) {
        self.active = Some(Instant::now());
    }
}

/// What the background threads still have to make.
#[derive(Default)]
pub struct Orders {
    queue: Mutex<Queue>,
    wake: Condvar,
    hush: Hush,
}

/// Until when the services on the console are not asked for anything.
#[derive(Default)]
pub struct Hush(Mutex<Option<Instant>>);

impl Hush {
    fn on(&self) -> bool {
        let until = *self.0.lock().unwrap_or_else(|e| e.into_inner());
        until.is_some_and(|t| Instant::now() < t)
    }

    fn start(&self) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now() + HUSH);
    }
}

impl Orders {
    fn lock(&self) -> MutexGuard<'_, Queue> {
        self.queue.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn pending(&self) -> bool {
        let q = self.lock();
        let waiting = !q.jobs.is_empty() || !q.busy.is_empty() || q.backdrop.is_some() || q.painting > 0;
        waiting && q.active.is_none_or(|t| t.elapsed() < HANGS)
    }
}

pub struct Covers {
    orders: Arc<Orders>,
    made: HashMap<u64, (Arc<Case>, u64)>,
    /// Cases without the cover they should have, and when that was last tried.
    poor: HashMap<u64, Instant>,
    /// On the shelf right now: letting go of these would free nothing.
    held: HashSet<u64>,
    clock: u64,
}

impl Covers {
    /// `width`, `height`: the screen the pictures are made for.
    pub fn new(orders: Arc<Orders>, services: Services, deliver: Deliver, width: usize, height: usize) -> Covers {
        for _ in 0..2 {
            let (orders, services, deliver) = (orders.clone(), services.clone(), deliver.clone());
            // Unnamed: naming a thread hangs on the console.
            let _ = Builder::new()
                .stack_size(2 << 20)
                .spawn(move || work(&orders, &services, &deliver, width, height));
        }
        Covers {
            orders,
            made: HashMap::new(),
            poor: HashMap::new(),
            held: HashSet::new(),
            clock: 0,
        }
    }

    pub fn get(&mut self, key: u64) -> Option<Arc<Case>> {
        self.clock += 1;
        let (made, used) = self.made.get_mut(&key)?;
        *used = self.clock;
        Some(made.clone())
    }

    /// Replaces the list of cases that `store` may not let go of.
    pub fn hold(&mut self, keys: HashSet<u64>) {
        self.held = keys;
    }

    /// Replaces the wish list; `games` come most wanted first.
    pub fn want<'a>(&self, games: impl Iterator<Item = &'a Game>) {
        let done = |key: &u64| {
            let retry = self.poor.get(key).is_some_and(|tried| tried.elapsed() > RETRY);
            self.made.contains_key(key) && !retry
        };
        let mut q = self.orders.lock();
        q.jobs = games
            .filter(|g| !done(&g.key()) && !q.busy.contains(&g.key()))
            .map(|g| (g.clone(), self.made.contains_key(&g.key())))
            .collect();
        q.jobs.reverse();
        q.touch();
        drop(q);
        self.orders.wake.notify_all();
    }

    /// Asks for the picture behind a game, instead of any asked for before.
    pub fn paint(&self, game: Option<(Game, Text)>) {
        let mut q = self.orders.lock();
        q.backdrop = game;
        q.touch();
        drop(q);
        self.orders.wake.notify_all();
    }

    /// Keeps a finished case, letting go of the ones used longest ago. False when it
    /// is no better than the one that is there.
    pub fn store(&mut self, key: u64, made: Option<Case>, whole: bool) -> bool {
        if whole {
            self.poor.remove(&key);
        } else if self.poor.insert(key, Instant::now()).is_some() && self.made.contains_key(&key) {
            return false;
        }
        let Some(made) = made else { return false };
        self.clock += 1;
        self.made.insert(key, (Arc::new(made), self.clock));
        let mut total: usize = self.made.values().map(|(m, _)| m.bytes()).sum();
        while total > CACHE_BYTES {
            let spare = self.made.iter().filter(|(k, _)| **k != key && !self.held.contains(k));
            let Some((&old, _)) = spare.min_by_key(|(_, (_, used))| *used) else {
                break;
            };
            total -= self.made.remove(&old).map_or(0, |(m, _)| m.bytes());
            self.poor.remove(&old);
        }
        true
    }
}

fn work(orders: &Orders, services: &Services, deliver: &Deliver, width: usize, height: usize) {
    enum Job {
        Case(Game, bool),
        Backdrop(Game, Text),
    }
    // Draws on this thread only: the screen keeps the other cores.
    let renderer = Renderer::new(1);
    loop {
        let job = {
            let mut q = orders.lock();
            loop {
                if let Some((g, text)) = q.backdrop.take() {
                    q.painting += 1;
                    q.touch();
                    break Job::Backdrop(g, text);
                }
                if let Some((g, again)) = q.jobs.pop() {
                    q.busy.insert(g.key());
                    q.touch();
                    break Job::Case(g, again);
                }
                q = orders.wake.wait(q).unwrap_or_else(|e| e.into_inner());
            }
        };
        match job {
            Job::Case(g, again) => {
                let key = g.key();
                let (made, whole) = make(&g, again, services, &orders.hush, &renderer, height);
                deliver(Done::Case { key, made, whole });
                let mut q = orders.lock();
                q.busy.remove(&key);
                q.touch();
            }
            Job::Backdrop(g, text) => {
                let (made, whole) = paint(&g, text, (width, height), services, &orders.hush);
                deliver(Done::Backdrop { key: g.backdrop_key(text), made, whole });
                let mut q = orders.lock();
                q.painting -= 1;
                q.touch();
            }
        }
    }
}

/// Wide key art as it is; without it, the cover out of focus. An app's icon says
/// little when it is blurred: it only gives the gradient its colour. Also tells
/// whether that is final: what could not be read may be there another time. A disc is only
/// drawn where the text stands beside the case.
pub fn paint(g: &Game, text: Text, (w, h): (usize, usize), services: &Services, hush: &Hush) -> (Scene, bool) {
    let scene = |behind: Backdrop, art: Option<&Bitmap>| {
        let print = |art: &Bitmap| Arc::new(disc::draw(art, g.spec.disc, Stage::disc_scale(&g.spec, h)));
        let disc = (text == Text::Beside && g.spec.disc > 0.0).then(|| match art {
            Some(art) => print(art),
            None => {
                let [r, gr, b] = encode(colours(&g.spec, None)[0]);
                print(&Bitmap::new(1, 1, [r, gr, b, 255]))
            }
        });
        Scene { behind, disc }
    };
    if let Some(hero) = load(g, &g.hero, services, hush) {
        return (scene(Backdrop::picture(w, h, &hero, g.titled, text), Some(&hero)), true);
    }
    let cover = load(g, &g.cover, services, hush);
    let whole = g.hero.is_none() && (cover.is_some() || !g.cover.as_deref().is_some_and(is_service));
    let behind = match &cover {
        Some(cover) if boxed(&g.spec) => Backdrop::blurred(w, h, cover, text),
        cover => Backdrop::tinted(w, h, colours(&g.spec, cover.as_ref())[0]),
    };
    (scene(behind, cover.as_ref()), whole)
}

/// Prints one case and draws its faces for a screen `height` high. Also
/// tells whether that is final: a service may hand over the cover another time.
/// With `again`, nothing is drawn unless it does so now.
pub fn make(
    g: &Game,
    again: bool,
    services: &Services,
    hush: &Hush,
    renderer: &Renderer,
    height: usize,
) -> (Option<Case>, bool) {
    let cover = load(g, &g.cover, services, hush);
    let whole = cover.is_some() || !g.cover.as_deref().is_some_and(is_service);
    if again && !whole {
        return (None, false);
    }
    let logo = load(g, &g.logo, services, hush);
    let wordmark = load(g, &g.wordmark, services, hush);
    let p = compose(
        &g.spec,
        &Inputs {
            title: &g.title,
            cover: cover.as_ref(),
            art: g.art,
            logo: logo.as_ref(),
            wordmark: wordmark.as_ref(),
        },
    );
    // The back is never turned to the viewer; its colour only shows at the folds of a box.
    let [r, gr, b] = encode(p.colours[0] * 0.25);
    let art = Art {
        front: Arc::new(Texture::new(p.front)),
        spine: Arc::new(Texture::new(p.spine)),
        back: Arc::new(Texture::new(Bitmap::new(4, 4, [r, gr, b, 255]))),
    };
    let faces = draw(renderer, &g.spec, &art, Stage::scale(height));
    (Some(Case { faces, colours: p.colours }), whole)
}

fn is_service(uri: &str) -> bool {
    uri.starts_with("http://") || uri.starts_with("https://")
}

/// What `part` finds out about a picture. Places are left, top, width and height, in parts
/// of its size.
pub struct Part {
    /// Width over height of all of it.
    pub ratio: f32,
    /// What to show of it.
    pub place: [f32; 4],
    pub black: Black,
}

/// The part of a saved picture to show: of a logo where something is drawn, and where it has
/// black lettering; of a cover what is printed on a case with a sheet of this `shape` (width
/// over height).
pub fn part(uri: &str, shape: Option<f32>, services: &Services) -> Result<Part, String> {
    // It is waited for, so nothing is fetched.
    if is_service(uri) {
        return Err("only pictures that were saved".into());
    }
    let art = Bitmap::decode(&read(uri, services, &Hush::default())?)?;
    let (w, h) = (art.w as f32, art.h as f32);
    let (place, black) = match shape.filter(|s| *s > 0.0) {
        Some(shape) => {
            let (left, top, wide, tall) = best_part(&art, shape);
            ([left / w, top / h, wide / w, tall / h], Black::default())
        }
        None => (art.drawn(), art.black()),
    };
    Ok(Part { ratio: w / h, place, black })
}

/// A picture that cannot be read is only logged: the case still gets a printed title.
fn load(g: &Game, uri: &Option<String>, services: &Services, hush: &Hush) -> Option<Bitmap> {
    let uri = uri.as_deref()?;
    match read(uri, services, hush).and_then(|b| Bitmap::decode(&b)) {
        Ok(b) => Some(b),
        Err(e) => {
            let line = format!("shelf: {}: {uri}: {e}", g.id);
            services.log.log(LogLevel::Warn, &line);
            None
        }
    }
}

fn read(uri: &str, services: &Services, hush: &Hush) -> Result<Vec<u8>, String> {
    if is_service(uri) {
        if hush.on() {
            return Err("not asked: the service did not answer just now".into());
        }
        let asked = Instant::now();
        let res = services
            .http
            .request(HttpRequest {
                url: uri.to_string(),
                timeout_ms: TIMEOUT_MS,
                ..HttpRequest::default()
            })
            .map_err(|e| {
                // A refused connection costs nothing; one that hangs holds up every case.
                if asked.elapsed() >= Duration::from_millis(u64::from(TIMEOUT_MS) * 9 / 10) {
                    hush.start();
                }
                e.to_string()
            })?;
        return if (200..300).contains(&res.status) {
            Ok(res.body)
        } else {
            Err(format!("HTTP {}", res.status))
        };
    }
    let path = if uri.contains("://") {
        uri.to_string()
    } else {
        format!("{BUNDLE}{}", uri.trim_start_matches('/'))
    };
    services.fs.read(&path).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use pk_js::testing::test_services;
    use shelf_render::sprite::Level;

    fn covers() -> Covers {
        Covers::new(Arc::default(), test_services().services, Arc::new(|_| {}), 192, 108)
    }

    fn big() -> Case {
        let mut made = Case::default();
        made.faces.front.levels = vec![Level::new(1, vec![0; CACHE_BYTES / 4])];
        made
    }

    #[test]
    fn the_picture_behind_is_painted_again_when_something_better_arrives() {
        let spec = CaseSpec {
            kind: Kind::Keep,
            w: 135.0,
            h: 170.0,
            d: 14.0,
            lip: 3.0,
            hinge: 1.2,
            bevel: 0.9,
            radius: 3.5,
            spine_radius: 1.6,
            plastic: Default::default(),
            band: 18.0,
            band_at: shelf_render::format::Band::Top,
            band_color: Default::default(),
            band_end: Default::default(),
            rule: Default::default(),
            centred: false,
            ink: Default::default(),
            label: "PS5".into(),
            disc: 120.0,
        };
        // The plain case of a game for no known system.
        let plain = CaseSpec { band: 0.0, label: String::new(), ..spec.clone() };
        let tile = CaseSpec { kind: Kind::Carton, ..plain.clone() };
        assert!(boxed(&spec) && boxed(&plain) && !boxed(&tile));
        let game = |spec: &CaseSpec, cover: Option<&str>, hero: Option<&str>| Game {
            id: "a".into(),
            spec: Arc::new(spec.clone()),
            title: "A".into(),
            cover: cover.map(String::from),
            logo: None,
            wordmark: None,
            hero: hero.map(String::from),
            titled: false,
            art: false,
        };
        let keys = [
            game(&spec, None, None),
            game(&spec, Some("c.jpg"), None),
            // The same picture on a tile only gives a colour.
            game(&tile, Some("c.jpg"), None),
            game(&spec, Some("c.jpg"), Some("wide.jpg")),
        ]
        .map(|g| g.backdrop_key(Text::Below));
        assert_eq!(HashSet::from(keys).len(), 4);
        // Beside the text it is shaded in another way, and there is a disc, whose size counts.
        let small = CaseSpec { disc: 80.0, ..spec.clone() };
        let games = [game(&spec, Some("c.jpg"), None), game(&small, Some("c.jpg"), None)];
        assert_eq!(games[0].backdrop_key(Text::Below), games[1].backdrop_key(Text::Below));
        assert_ne!(games[0].backdrop_key(Text::Beside), games[1].backdrop_key(Text::Beside));
        assert_ne!(games[0].backdrop_key(Text::Beside), games[0].backdrop_key(Text::Below));

        let services = test_services().services;
        let discs = |spec: &CaseSpec, text: Text| {
            let made = paint(&game(spec, None, None), text, (192, 108), &services, &Hush::default()).0;
            made.disc.map(|d| d.h)
        };
        assert_eq!(discs(&spec, Text::Beside), Some(35), "one without a picture is there as well");
        assert_eq!([discs(&spec, Text::Below), discs(&CaseSpec { disc: 0.0, ..spec.clone() }, Text::Beside)], [None; 2]);
    }

    #[test]
    fn a_part_comes_with_the_shape_of_the_whole_picture() {
        let console = test_services();
        console.fs.put("data://wide.png", include_bytes!("../../../branding/background.png"));
        let ask = |uri: &str, shape| part(uri, shape, &console.services);
        let whole = ask("data://wide.png", None).unwrap();
        assert_eq!(whole.place, [0.0, 0.0, 1.0, 1.0]);
        let cut = ask("data://wide.png", Some(1.0)).unwrap();
        assert_eq!(cut.ratio, whole.ratio);
        // A square of it, or a little more that is squeezed.
        let shape = cut.ratio * cut.place[2] / cut.place[3];
        assert!((1.0..1.1).contains(&shape), "{shape}");
        assert!(ask("data://none.png", None).is_err());
        assert!(ask("http://127.0.0.1/icon", None).is_err());
    }

    #[test]
    fn what_is_on_the_shelf_is_never_let_go_of() {
        let mut c = covers();
        c.hold((0..6).collect());
        for key in 0..6 {
            c.store(key, Some(big()), true);
        }
        assert_eq!(c.made.len(), 6, "more than the limit, but all of it is in use");
        c.hold([4, 5].into());
        c.store(6, Some(big()), true);
        assert!([4, 5, 6].iter().all(|k| c.made.contains_key(k)));
        assert!(c.made.len() <= 4);
    }

    #[test]
    fn a_cover_that_could_not_be_fetched_is_tried_again_later() {
        let mut c = covers();
        assert!(c.store(1, Some(Case::default()), false));
        assert!(!c.store(1, None, false), "nothing better came of it");
        assert!(c.poor.contains_key(&1));
        assert!(c.store(1, Some(big()), true));
        assert!(c.poor.is_empty());
    }

    #[test]
    fn a_picture_that_hangs_is_not_waited_for() {
        let orders = Orders::default();
        assert!(!orders.pending());
        orders.lock().painting = 1;
        orders.lock().touch();
        assert!(orders.pending());
        orders.lock().active = Instant::now().checked_sub(HANGS);
        assert!(!orders.pending());
    }

    #[test]
    fn a_service_that_hangs_is_left_alone_for_a_while() {
        let hush = Hush::default();
        assert!(!hush.on());
        hush.start();
        assert!(hush.on());
        let services = test_services().services;
        let e = read("http://127.0.0.1:1/icon", &services, &hush).unwrap_err();
        assert!(e.contains("not asked"), "{e}");
    }
}
