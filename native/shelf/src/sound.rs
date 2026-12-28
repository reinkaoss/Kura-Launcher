//! `native.custom.sound`: the console's own interface sounds, and the music of a game while
//! its case is in focus. Both are read from the console each time the app is opened, by a
//! thread of its own, and are only ever in memory. Without websrv the app is silent.
//!
//! The framework's mixer keeps every sound it was ever given. So that music does not pile up
//! in it, it is changed for a fresh one, in a moment of silence, for each piece.

use std::collections::HashSet;
use std::hint::black_box;
use std::io::ErrorKind;
use std::ops::Range;
use std::sync::atomic::{AtomicU8, AtomicU64, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::sync::{Arc, OnceLock};
use std::thread::{Builder, sleep};
use std::time::{Duration, Instant};

use parking_lot::Mutex;
use pk_js::{ModuleRegistry, NativeError};
use pk_modules::audio::Mixer;
use pk_protocol::Value;
#[cfg(not(test))]
use shelf_sound::at9::decode as decode_music;
use shelf_sound::{hevag, rco};

use crate::console_files::{File, SOUNDS, WEBSRV, music_of};
use crate::launcher::is_title_id;
#[cfg(test)]
use tests_only::decode_music;

/// What there is a sound for, and what the console calls it.
const EFFECTS: [(&str, &str); 6] = [
    ("move", "snd_focus_move"),
    ("edge", "snd_cannot_move_focus"),
    ("tab", "snd_change_space"),
    ("enter", "snd_enter"),
    ("menu", "snd_open_option_menu"),
    ("back", "snd_cancel"),
];
/// As they are in the console's files, so that they are as loud beside each other as there.
const EFFECT_VOLUME: f32 = 1.0;
const MUSIC_VOLUME: f32 = 1.0;
const FADE_IN: f32 = 0.8;
const FADE_OUT: f32 = 0.4;
/// Between two steps of a fade.
const STEP: Duration = Duration::from_millis(10);
/// How long to wait for a moment without any sound.
const SILENCE: Duration = Duration::from_secs(1);
/// Reading the interface sounds may take this long, whatever is wrong with websrv.
const EFFECTS_TIME: Duration = Duration::from_secs(15);
/// The console takes no music file of more than 2 MB, nor should this app.
const MUSIC_BYTES: u64 = 4 << 20;
/// Longer music ends here: in the mixer it takes 23 MB a minute, and twice that while it is
/// put there.
const MUSIC_FRAMES: usize = 60 * 48_000;
/// And here, when there is no room for that.
const SHORT_FRAMES: usize = MUSIC_FRAMES / 2;
/// What the rest of the app may still need after that. It could not go on without.
const SPARE_BYTES: usize = 48 << 20;
/// How long it takes to end there.
const CUT_FRAMES: usize = 2 * 48_000;

enum Order {
    Set { effects: bool, music: bool },
    Music(Option<String>),
}

/// How far the interface sounds are.
#[derive(Clone, Copy, PartialEq, Debug)]
#[repr(u8)]
enum Effects {
    Off,
    Loading,
    Ready,
    Missing,
}

/// What the thread shares with whoever calls.
struct Shared {
    mixer: Arc<Mutex<Mixer>>,
    effects: AtomicU8,
    /// Why the interface sounds could not be read, the last time.
    why: Mutex<Option<String>>,
    /// Goes up with every order, so that work for an earlier one can be given up.
    orders: AtomicU64,
}

struct Player {
    shared: Arc<Shared>,
    orders: Sender<Order>,
}

pub fn register(reg: &mut ModuleRegistry) {
    let player: Arc<OnceLock<Player>> = Arc::default();

    let p = player.clone();
    reg.add_main(
        "sound",
        "set",
        Arc::new(move |host, args| {
            if p.get().is_none() {
                let mixer = host
                    .audio_any()
                    .downcast_ref::<Arc<Mutex<Mixer>>>()
                    .ok_or_else(|| NativeError::new("ENOTREADY", "there is no mixer"))?
                    .clone();
                p.get_or_init(|| Player::open(mixer, WEBSRV));
            }
            if let Some(p) = p.get() {
                p.send(Order::Set {
                    effects: args.get_bool("effects").unwrap_or(false),
                    music: args.get_bool("music").unwrap_or(false),
                });
            }
            Ok(Value::Null)
        }),
    );

    let p = player.clone();
    reg.add_sync(
        "sound",
        "play",
        Arc::new(move |args| {
            if let Some(p) = p.get() {
                p.play(args.get_str("name").unwrap_or_default());
            }
            Ok(Value::Null)
        }),
    );

    let p = player.clone();
    reg.add_sync(
        "sound",
        "music",
        Arc::new(move |args| {
            let title = args.get_str("titleId").filter(|t| is_title_id(t));
            if let Some(p) = p.get() {
                p.send(Order::Music(title.map(str::to_string)));
            }
            Ok(Value::Null)
        }),
    );

    reg.add_sync(
        "sound",
        "state",
        Arc::new(move |_| {
            let player = player.get();
            let state = player.map_or(Effects::Off, |p| p.shared.state());
            let name = match state {
                Effects::Off => "off",
                Effects::Loading => "loading",
                Effects::Ready => "ready",
                Effects::Missing => "missing",
            };
            let why = player.and_then(|p| p.shared.why.lock().clone());
            Ok(Value::obj([
                ("effects", Value::from(name)),
                ("why", why.map_or(Value::Null, Value::from)),
            ]))
        }),
    );
}

impl Player {
    fn open(mixer: Arc<Mutex<Mixer>>, port: u16) -> Player {
        let shared = Arc::new(Shared {
            mixer,
            effects: AtomicU8::new(Effects::Off as u8),
            why: Mutex::new(None),
            orders: AtomicU64::new(0),
        });
        let (orders, inbox) = channel();
        let band = Band::new(shared.clone(), port);
        // Without the thread it is silent, and nothing else.
        let _ = Builder::new()
            .stack_size(1 << 20)
            .spawn(move || band.run(&inbox));
        Player { shared, orders }
    }

    fn send(&self, order: Order) {
        self.shared.orders.fetch_add(1, Ordering::Relaxed);
        if let Order::Set { effects: true, .. } = order
            && self.shared.state() != Effects::Ready
        {
            self.shared.set(Effects::Loading);
        }
        let _ = self.orders.send(order);
    }

    fn play(&self, name: &str) {
        if self.shared.state() != Effects::Ready {
            return;
        }
        if let Some(i) = EFFECTS.iter().position(|(n, _)| *n == name) {
            // They are the first in every mixer, in this order, and its ids start at 1.
            let _ = self
                .shared
                .mixer
                .lock()
                .play(i as u32 + 1, EFFECT_VOLUME, false);
        }
    }
}

impl Shared {
    fn state(&self) -> Effects {
        match self.effects.load(Ordering::Acquire) {
            1 => Effects::Loading,
            2 => Effects::Ready,
            3 => Effects::Missing,
            _ => Effects::Off,
        }
    }

    fn set(&self, state: Effects) {
        self.effects.store(state as u8, Ordering::Release);
    }
}

/// The music that is playing.
struct Track {
    title: String,
    voice: u32,
    /// From 0 to 1.
    level: f32,
}

/// Why there is no music for a title.
enum Silent {
    /// It has none, or none that can be played.
    Always,
    /// It could not be read this time: websrv is not there, or takes too long, or memory is
    /// short.
    ForNow,
}

/// What the thread knows.
struct Band {
    shared: Arc<Shared>,
    port: u16,
    /// The interface sounds as WAV files, once they were read.
    effects: Option<Vec<Vec<u8>>>,
    music: bool,
    /// The title in focus.
    wanted: Option<String>,
    track: Option<Track>,
    /// The mixer still holds music that has ended, or not yet the sounds of the interface.
    stale: bool,
    /// Titles that are known to have none.
    mute: HashSet<String>,
    last: Instant,
}

impl Band {
    fn new(shared: Arc<Shared>, port: u16) -> Band {
        Band {
            shared,
            port,
            effects: None,
            music: false,
            wanted: None,
            track: None,
            stale: false,
            mute: HashSet::new(),
            last: Instant::now(),
        }
    }

    fn run(mut self, inbox: &Receiver<Order>) {
        loop {
            let order = if self.is_busy() {
                inbox.recv_timeout(STEP)
            } else {
                inbox.recv().map_err(|_| RecvTimeoutError::Disconnected)
            };
            match order {
                Ok(order) => {
                    if !self.is_busy() {
                        self.last = Instant::now();
                    }
                    self.obey(order);
                    // Only the newest of them counts for the music.
                    while let Ok(order) = inbox.try_recv() {
                        self.obey(order);
                    }
                }
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => return,
            }
            self.go_on();
        }
    }

    fn obey(&mut self, order: Order) {
        match order {
            Order::Music(title) => self.wanted = title,
            Order::Set { effects, music } => {
                self.music = music;
                if !effects {
                    self.shared.set(Effects::Off);
                    return;
                }
                if self.effects.is_none() {
                    match self.read_effects() {
                        Ok(effects) => self.effects = Some(effects),
                        Err(e) => *self.shared.why.lock() = Some(e.to_string()),
                    }
                }
                if self.effects.is_none() {
                    self.shared.set(Effects::Missing);
                } else if self.shared.state() != Effects::Ready {
                    // An order to be silent may have come between this one and whoever sent it.
                    self.shared.set(Effects::Loading);
                    self.stale = true;
                }
            }
        }
    }

    /// The title whose music is to be heard now.
    fn due(&self) -> Option<&String> {
        self.wanted
            .as_ref()
            .filter(|t| self.music && !self.mute.contains(*t))
    }

    /// Whether there is anything to do before the next order.
    fn is_busy(&self) -> bool {
        match &self.track {
            Some(track) => self.due() != Some(&track.title) || track.level < 1.0,
            None => self.due().is_some() || self.stale,
        }
    }

    fn go_on(&mut self) {
        let passed = self.last.elapsed().as_secs_f32();
        self.last = Instant::now();
        if self.track.is_some() {
            self.fade(passed);
        } else if self.stale {
            // Before other music is read, so that there is never more than one in memory.
            self.stale = false;
            if self.change_to(None, &|| true).is_none() {
                self.shared.set(Effects::Missing);
            }
        } else if let Some(title) = self.due().cloned() {
            self.start(title);
        }
    }

    fn fade(&mut self, passed: f32) {
        let stays = self.due() == self.track.as_ref().map(|t| &t.title);
        let Some(track) = &mut self.track else { return };
        track.level += if stays {
            passed / FADE_IN
        } else {
            -passed / FADE_OUT
        };
        let mut mixer = self.shared.mixer.lock();
        if track.level > 0.0 {
            track.level = track.level.min(1.0);
            // As the ear has it: half as loud is less than half of the way.
            mixer.set_volume(track.voice, track.level * track.level * MUSIC_VOLUME);
        } else {
            mixer.stop(track.voice);
            drop(mixer);
            self.track = None;
            self.stale = true;
        }
    }

    fn start(&mut self, title: String) {
        let turn = self.shared.orders.load(Ordering::Relaxed);
        let go_on = || self.shared.orders.load(Ordering::Relaxed) == turn;
        let voice = self
            .read_music(&title, &go_on)
            .and_then(|wav| self.change_to(Some(&wav), &go_on).ok_or(Silent::Always));
        match voice {
            Ok(voice) => {
                self.track = Some(Track {
                    title,
                    voice,
                    level: 0.0,
                });
            }
            // It was given up for something else.
            Err(_) if !go_on() => {}
            Err(Silent::Always) => _ = self.mute.insert(title),
            // Not again before the title is asked for again.
            Err(Silent::ForNow) => self.wanted = None,
        }
        self.last = Instant::now();
    }

    /// Changes the mixer for one with only the interface sounds in it, and this music, which
    /// starts at once, unheard. The voice of that, or 0; `None` when it could not be done.
    fn change_to(&self, music: Option<&[u8]>, go_on: &dyn Fn() -> bool) -> Option<u32> {
        let mut fresh = Mixer::new();
        for wav in self.effects.iter().flatten() {
            fresh.load_wav(wav).ok()?;
        }
        let voice = match music {
            None => 0,
            Some(wav) => {
                let (id, _) = fresh.load_wav(wav).ok()?;
                fresh.play(id, 0.0, true).ok()?
            }
        };
        let began = Instant::now();
        loop {
            let mut mixer = self.shared.mixer.lock();
            if mixer.active_voices() == 0 || began.elapsed() > SILENCE {
                std::mem::swap(&mut *mixer, &mut fresh);
                break;
            }
            drop(mixer);
            if !go_on() {
                return None;
            }
            sleep(STEP);
        }
        if self.effects.is_some() && self.shared.state() == Effects::Loading {
            self.shared.set(Effects::Ready);
        }
        Some(voice)
    }

    fn read_effects(&self) -> Result<Vec<Vec<u8>>, Box<dyn std::error::Error>> {
        let until = Instant::now() + EFFECTS_TIME;
        let go_on = || Instant::now() < until;
        let mut file = File::open(self.port, SOUNDS, &go_on)?;
        let mut head = file.read(0..rco::HEADER as u64, &go_on)?;
        let rest = rco::HEADER as u64..rco::head_len(&head)? as u64;
        head.extend(file.read(rest, &go_on)?);
        let places = rco::find(&head, &EFFECTS.map(|(_, name)| name))?;
        // In the order in which they are in the file, which may come in one go.
        let mut places: Vec<(usize, Range<u64>)> = places
            .into_iter()
            .enumerate()
            .filter_map(|(i, place)| Some((i, place?)))
            .filter(|(_, place)| place.end - place.start <= hevag::MAX_CLIP as u64)
            .collect();
        places.sort_by_key(|(_, place)| place.start);
        // One that is not there, or is empty, makes no sound, and the others keep their numbers.
        let mut wavs = vec![wav(RATES[0], &[[0; 2]]); EFFECTS.len()];
        let mut found = false;
        for (i, place) in places {
            let clip = file.read(place, &go_on)?;
            if let Ok(sound) = hevag::decode(&clip)
                && RATES.contains(&sound.rate)
                && !sound.frames.is_empty()
            {
                wavs[i] = wav(sound.rate, &sound.frames);
                found = true;
            }
        }
        if found { Ok(wavs) } else { Err("none of them is in the file".into()) }
    }

    fn read_music(&self, title: &str, go_on: &dyn Fn() -> bool) -> Result<Vec<u8>, Silent> {
        let mut bytes = None;
        for path in &music_of(title) {
            let file = File::open(self.port, path, go_on);
            match file.and_then(|mut f| f.read_all(MUSIC_BYTES, go_on)) {
                Ok(all) => {
                    bytes = Some(all);
                    break;
                }
                Err(e) if matches!(e.kind(), ErrorKind::NotFound | ErrorKind::InvalidData) => {}
                // Nor would it answer for the other places.
                Err(_) => return Err(Silent::ForNow),
            }
        }
        let bytes = bytes.ok_or(Silent::Always)?;
        let mut sound = decode_music(&bytes, MUSIC_FRAMES, go_on).map_err(|_| Silent::Always)?;
        if let Some((_, end)) = sound.looping {
            sound.frames.truncate(end);
        }
        let len = sound.frames.len();
        let most = [len, len.min(SHORT_FRAMES)]
            .into_iter()
            .find(|frames| has_room(*frames))
            .ok_or(Silent::ForNow)?;
        if most < len || len >= MUSIC_FRAMES {
            sound.frames.truncate(most);
            fade_end(&mut sound.frames);
        }
        Ok(wav(sound.rate, &sound.frames))
    }
}

/// Whether there is memory for music of this length: as a file, and twice in the mixer. That
/// does not ask, and the app would end if there was none.
fn has_room(frames: usize) -> bool {
    let mut blocks: [Vec<u8>; 4] = Default::default();
    let mixed = frames.saturating_mul(8);
    let fits = blocks
        .iter_mut()
        .zip([mixed / 2 + 44, mixed, mixed, SPARE_BYTES])
        .all(|(block, bytes)| block.try_reserve_exact(bytes).is_ok());
    // Or the compiler would leave them out, as nothing is ever in them.
    black_box(&blocks);
    fits
}

/// Lets music that goes on after this end softly.
fn fade_end(frames: &mut [[i16; 2]]) {
    for (left, frame) in frames.iter_mut().rev().take(CUT_FRAMES).enumerate() {
        let volume = left as f32 / CUT_FRAMES as f32;
        *frame = frame.map(|side| (f32::from(side) * volume) as i16);
    }
}

/// What the mixer can play.
const RATES: [u32; 2] = [48_000, 44_100];

/// The only kind of file that the mixer takes.
fn wav(rate: u32, frames: &[[i16; 2]]) -> Vec<u8> {
    let len = frames.len() as u32 * 4;
    let mut file = Vec::with_capacity(44 + len as usize);
    file.extend_from_slice(b"RIFF");
    file.extend_from_slice(&(36 + len).to_le_bytes());
    file.extend_from_slice(b"WAVEfmt ");
    file.extend_from_slice(&16u32.to_le_bytes());
    // Plain samples, of two channels.
    file.extend_from_slice(&1u16.to_le_bytes());
    file.extend_from_slice(&2u16.to_le_bytes());
    file.extend_from_slice(&rate.to_le_bytes());
    file.extend_from_slice(&(rate * 4).to_le_bytes());
    file.extend_from_slice(&4u16.to_le_bytes());
    file.extend_from_slice(&16u16.to_le_bytes());
    file.extend_from_slice(b"data");
    file.extend_from_slice(&len.to_le_bytes());
    for side in frames.as_flattened() {
        file.extend_from_slice(&side.to_le_bytes());
    }
    file
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::console_files::tests::{Kind, Pretend, websrv};

    const A: &str = "PPSA00001";
    const B: &str = "PPSA00002";
    /// Its music is a file as the console has them, with made-up sound.
    const REAL: &str = "PPSA00003";
    const BROKEN: &str = "PPSA00004";

    fn files() -> Vec<(String, Vec<u8>)> {
        let music = |title, loud| (music_of(title)[1].clone(), tests_only::music(loud));
        vec![
            (SOUNDS.to_string(), tests_only::effects(None)),
            music(A, 60),
            music(B, 90),
            (
                music_of(REAL)[0].clone(),
                include_bytes!("../sound/tests/files/music.at9").to_vec(),
            ),
            (
                music_of(BROKEN)[0].clone(),
                b"RIFF but nothing else".to_vec(),
            ),
        ]
    }

    struct Room {
        player: Player,
        web: Pretend,
    }

    impl Room {
        fn new(kind: Kind) -> Room {
            Room::with(kind, files())
        }

        fn with(kind: Kind, files: Vec<(String, Vec<u8>)>) -> Room {
            let web = websrv(kind, files);
            let player = Player::open(Arc::new(Mutex::new(Mixer::new())), web.port);
            Room { player, web }
        }

        fn set(&self, effects: bool, music: bool) {
            self.player.send(Order::Set { effects, music });
        }

        fn music(&self, title: Option<&str>) {
            self.player.send(Order::Music(title.map(str::to_string)));
        }

        /// How loud the next few milliseconds are, which are played by that.
        fn loud(&self) -> i32 {
            let mut out = [0i16; 256];
            self.player.shared.mixer.lock().render(&mut out);
            out.iter().map(|s| i32::from(*s).abs()).max().unwrap()
        }

        fn asked(&self) -> usize {
            self.web.asked.load(Ordering::SeqCst)
        }

        fn voices(&self) -> usize {
            self.player.shared.mixer.lock().active_voices()
        }

        /// Plays on until `done`.
        fn until(&self, what: &str, done: impl Fn() -> bool) {
            let began = Instant::now();
            while !done() {
                assert!(began.elapsed() < Duration::from_secs(8), "never {what}");
                self.loud();
                sleep(Duration::from_millis(2));
            }
        }

        fn ready(&self) {
            self.until("ready", || self.player.shared.state() == Effects::Ready);
        }
    }

    #[test]
    fn the_sounds_of_the_interface_come_from_the_console() {
        for kind in [Kind::New, Kind::Old] {
            let room = Room::new(kind);
            room.player.play("move");
            room.set(true, false);
            room.ready();
            assert_eq!(room.voices(), 0, "nothing sounds by itself");
            for (name, _) in EFFECTS {
                room.player.play(name);
                assert!(room.loud() > 1000, "{name}");
                room.until("over", || room.voices() == 0);
            }
            room.player.play("no such sound");
            assert_eq!(room.voices(), 0);
        }
    }

    #[test]
    fn it_can_say_why_there_are_none() {
        let room = Room {
            player: Player::open(Arc::default(), 1),
            ..Room::new(Kind::New)
        };
        room.set(true, false);
        room.until("missing", || room.player.shared.state() == Effects::Missing);
        assert!(room.player.shared.why.lock().as_deref().is_some_and(|why| !why.is_empty()));
    }

    #[test]
    fn it_is_silent_when_switched_off_or_without_websrv() {
        let room = Room::new(Kind::New);
        room.set(true, false);
        room.ready();
        room.set(false, false);
        room.until("off", || room.player.shared.state() == Effects::Off);
        room.player.play("move");
        assert_eq!(room.voices(), 0);

        let room = Room {
            player: Player::open(Arc::new(Mutex::new(Mixer::new())), 1),
            web: websrv(Kind::New, Vec::new()),
        };
        room.set(true, true);
        room.music(Some(A));
        room.until("missing", || room.player.shared.state() == Effects::Missing);
        room.player.play("move");
        assert_eq!(room.voices(), 0);
    }

    #[test]
    fn it_can_be_switched_off_and_on_again() {
        let room = Room::new(Kind::New);
        for _ in 0..3 {
            room.set(true, true);
            room.ready();
            room.player.play("tab");
            assert!(room.loud() > 1000);
            room.until("over", || room.voices() == 0);
            room.set(false, false);
            room.until("off", || room.player.shared.state() == Effects::Off);
        }
        assert_eq!(room.web.asked.load(Ordering::SeqCst), 1, "read once");
    }

    #[test]
    fn it_ends_up_as_it_was_last_set_however_slow_websrv_is() {
        let room = Room::new(Kind::Slow(300));
        room.set(true, true);
        sleep(Duration::from_millis(50));
        // All of these wait until the sounds are read.
        for on in [false, true, false, true] {
            room.set(on, on);
        }
        room.ready();
        room.player.play("move");
        assert!(room.loud() > 1000);
        room.set(true, false);
        room.set(false, false);
        room.until("off", || room.player.shared.state() == Effects::Off);
    }

    #[test]
    fn a_sound_without_anything_in_it_leaves_the_others_as_they_are() {
        let empty = tests_only::effects(Some("snd_cannot_move_focus"));
        let room = Room::with(Kind::New, vec![(SOUNDS.to_string(), empty)]);
        room.set(true, false);
        room.ready();
        room.player.play("edge");
        assert_eq!(room.loud(), 0);
        room.player.play("tab");
        assert!(room.loud() > 1000);
    }

    #[test]
    fn there_is_no_music_with_effects_only() {
        let room = Room::new(Kind::New);
        room.set(true, false);
        room.ready();
        room.music(Some(A));
        sleep(Duration::from_millis(200));
        assert_eq!((room.voices(), room.asked()), (0, 1), "only the effects");
    }

    #[test]
    fn music_that_is_no_longer_wanted_is_not_looked_for_elsewhere() {
        let room = Room::new(Kind::Slow(200));
        room.set(false, true);
        room.music(Some(A));
        room.until("asked for", || room.asked() == 1);
        room.music(None);
        sleep(Duration::from_millis(500));
        assert_eq!(room.asked(), 1);
    }

    #[test]
    fn music_that_could_not_be_read_once_is_asked_for_the_next_time() {
        let room = Room::new(Kind::Late(1));
        room.set(false, true);
        room.music(Some(A));
        room.until("asked for", || room.asked() == 1);
        sleep(Duration::from_millis(100));
        assert_eq!((room.voices(), room.asked()), (0, 1), "and not at once");
        room.music(None);
        room.music(Some(A));
        room.until("to be heard", || room.loud() > 2000);
    }

    #[test]
    fn music_needs_room() {
        assert!(has_room(1000));
        assert!(!has_room(1 << 50));
        assert!(!has_room(usize::MAX));
    }

    #[test]
    fn music_that_is_no_longer_wanted_never_starts() {
        let room = Room::new(Kind::New);
        room.set(true, true);
        room.ready();
        // It has to wait for this to end, which it does not as long as nothing is rendered.
        room.player.play("move");
        room.music(Some(A));
        sleep(Duration::from_millis(200));
        room.music(None);
        sleep(Duration::from_millis(1200));
        assert_eq!(room.voices(), 1, "only that sound");
        room.music(Some(A));
        room.until("wanted again", || room.voices() == 1 && room.loud() > 2000);
    }

    #[test]
    fn music_fades_in_and_out_and_changes_with_the_game() {
        let room = Room::new(Kind::New);
        room.set(true, true);
        room.music(Some(A));
        room.until("quiet at first", || (1..900).contains(&room.loud()));
        let full = |loud: f32| (loud * MUSIC_VOLUME * 0.95) as i32;
        room.until("at full volume", || room.loud() > full(6000.0));
        assert!(room.loud() <= (6000.0 * MUSIC_VOLUME) as i32 + 1);
        room.player.play("move");
        assert_eq!(room.voices(), 2, "both at once");
        room.until("over", || room.voices() == 1);
        room.music(Some(B));
        room.until("the other one", || room.loud() > full(9000.0));
        assert_eq!(room.voices(), 1);
        room.music(None);
        room.until("silent", || room.voices() == 0);
        // What it held is gone: only the interface sounds are left in the mixer.
        let next = EFFECTS.len() as u32 + 1;
        room.until("empty", || {
            room.player
                .shared
                .mixer
                .lock()
                .play(next, 0.0, false)
                .is_err()
        });
        room.player.play("back");
        assert_eq!(room.voices(), 1);
    }

    #[test]
    fn a_real_file_goes_round_and_a_broken_one_is_silent() {
        let room = Room::new(Kind::New);
        room.set(false, true);
        room.music(Some(BROKEN));
        room.until("asked for", || room.web.asked.load(Ordering::SeqCst) == 1);
        sleep(Duration::from_millis(50));
        assert_eq!(room.voices(), 0);
        room.music(Some(REAL));
        room.until("to be heard", || room.loud() > 8000);
        // It lasts a tenth of a second, and this is much more than that.
        for _ in 0..400 {
            room.loud();
        }
        assert_eq!(room.voices(), 1);
        room.music(None);
        room.until("silent", || room.voices() == 0);
    }

    #[test]
    fn music_goes_on_when_one_comes_back_in_time() {
        let room = Room::new(Kind::New);
        room.set(false, true);
        room.music(Some(A));
        room.until("to be heard", || room.loud() > 2000);
        let asked = room.web.asked.load(Ordering::SeqCst);
        room.music(None);
        sleep(Duration::from_millis(50));
        room.music(Some(A));
        room.until("at full volume", || {
            room.loud() > (6000.0 * MUSIC_VOLUME * 0.95) as i32
        });
        assert_eq!(room.web.asked.load(Ordering::SeqCst), asked);
    }

    #[test]
    fn a_title_without_music_is_asked_for_once() {
        let room = Room::new(Kind::New);
        room.set(false, true);
        for _ in 0..3 {
            room.music(Some("PPSA00009"));
            sleep(Duration::from_millis(60));
            room.music(None);
            sleep(Duration::from_millis(20));
        }
        assert_eq!(room.web.asked.load(Ordering::SeqCst), 3, "in each place");
        assert_eq!(room.voices(), 0);
    }

    #[test]
    fn a_websrv_that_hangs_holds_nothing_up() {
        let room = Room::new(Kind::Silent);
        room.set(true, true);
        let began = Instant::now();
        for _ in 0..100 {
            room.player.play("move");
            room.music(Some(A));
            room.music(None);
        }
        assert!(began.elapsed() < Duration::from_millis(100));
        room.until("missing", || room.player.shared.state() == Effects::Missing);
    }

    #[test]
    fn music_that_is_cut_ends_softly() {
        let mut frames = vec![[8000, -8000]; CUT_FRAMES + 10];
        fade_end(&mut frames);
        assert_eq!(frames[9], [8000, -8000]);
        assert_eq!(frames[10 + CUT_FRAMES / 2][0], 3999);
        assert_eq!(frames.last(), Some(&[0, 0]));
        fade_end(&mut frames[..5]);
    }

    #[test]
    fn a_wav_file_is_what_the_mixer_takes() {
        let file = wav(44_100, &[[1, -2]; 441]);
        assert_eq!(file.len(), 44 + 441 * 4);
        assert_eq!(file[44..48], [1, 0, 0xfe, 0xff]);
        let (_, ms) = Mixer::new().load_wav(&file).unwrap();
        assert!((ms - 10.0).abs() < 0.1);
    }
}

/// What is on a pretend console.
#[cfg(test)]
mod tests_only {
    use shelf_sound::at9::{self, Error, Sound};
    use shelf_sound::testing;

    /// Four seconds of one loudness, in a format of its own, so that it can be told by that.
    pub fn music(loud: u8) -> Vec<u8> {
        vec![loud; 2000]
    }

    /// Takes a real file as well.
    pub fn decode_music(
        file: &[u8],
        most: usize,
        go_on: &dyn Fn() -> bool,
    ) -> Result<Sound, Error> {
        if file.starts_with(b"RIFF") {
            return at9::decode(file, most, go_on);
        }
        Ok(Sound {
            rate: 48_000,
            frames: vec![[i16::from(file[0]) * 100; 2]; (file.len() * 96).min(most)],
            looping: None,
        })
    }

    /// Each of them a tone of its own, in a file like the console's. One may have nothing in it.
    pub fn effects(empty: Option<&str>) -> Vec<u8> {
        let sounds: Vec<_> = super::EFFECTS
            .iter()
            .enumerate()
            .map(|(n, (_, id))| {
                let tone = |i: usize| ((i as f64 / (5 + n) as f64).sin() * 5000.0) as i16;
                let (frames, _) = testing::encode(&(0..560).map(tone).collect::<Vec<_>>());
                let mut clip = testing::clip(id, 48_000, &[frames.clone(), frames]);
                if empty == Some(*id) {
                    // The length of its sound.
                    clip[0x0C..0x10].fill(0);
                }
                (*id, clip)
            })
            // Not in the order in which they are asked for.
            .rev()
            .collect();
        testing::console(&sounds)
    }
}
