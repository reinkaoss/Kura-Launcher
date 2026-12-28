//! The server hands over compressed bytes. Only the UI may start a decoder.
//! A zero-capacity channel blocks the worker until the next frame is due.
use crate::{
    engine,
    theatre::{Command, Theatre},
};
use parking_lot::Mutex;
use pk_engine::images::DecodedImage;
use pk_js::ModuleRegistry;
use pk_protocol::Value;
use shelf_render::{backdrop::Backdrop, video::play};
use std::{
    sync::{
        Arc, OnceLock,
        mpsc::{Receiver, TryRecvError, sync_channel},
    },
    time::{Duration, Instant},
};

const URI: &str = "shelf://movie";
static WAITING: Mutex<Option<(String, Vec<u8>)>> = Mutex::new(None);
struct Player {
    id: String,
    frames: Receiver<(Backdrop, f64)>,
    due: Instant,
    shown: usize,
    late: u8,
    window: Instant,
    three: bool,
}

impl Player {
    fn open(id: &str, three: bool) -> Option<Self> {
        let mut pending = WAITING.lock();
        if pending.as_ref()?.0 != id {
            return None;
        }
        let (_, bytes) = pending.take()?;
        let (tx, frames) = sync_channel(0);
        std::thread::Builder::new()
            .stack_size(4 << 20)
            .spawn(
                move || {
                    while play(&bytes, |frame, fps| tx.send((frame, fps)).is_ok()).is_some() {}
                },
            )
            .ok()?;
        Some(Self {
            id: id.into(),
            frames,
            due: Instant::now(),
            shown: 0,
            late: 0,
            window: Instant::now(),
            three,
        })
    }

    fn tick(&mut self) -> Result<Option<(Backdrop, f32)>, ()> {
        let now = Instant::now();
        if now < self.due {
            return Ok(None);
        }
        let delay = now - self.due;
        if delay > Duration::from_millis(500) {
            return Err(());
        }
        let (frame, fps) = match self.frames.try_recv() {
            Ok(v) => v,
            Err(TryRecvError::Empty) => return Ok(None),
            Err(TryRecvError::Disconnected) => return Err(()),
        };
        let period = Duration::from_secs_f64(1. / fps);
        // Repeated misses separated by a good frame also count. Twelve frame
        // intervals must not take more than half a second plus one UI tick.
        if self.shown % 12 == 0 {
            if self.shown != 0 && now - self.window > Duration::from_millis(525) {
                return Err(());
            }
            self.window = now;
        }
        if self.shown == 0 {
            self.due = now;
        } else if delay > period * 3 / 4 {
            self.late += 1;
            if self.late >= 4 {
                return Err(());
            }
            self.due = now;
        } else {
            self.late = self.late.saturating_sub(1);
        }
        self.due += period;
        self.shown += 1;
        Ok(Some((frame, (self.shown as f32 / 6.).min(1.))))
    }
}
pub fn register(reg: &mut ModuleRegistry, theatre: Arc<OnceLock<Theatre>>) {
    reg.add_sync(
        "video",
        "feed",
        Arc::new(|args| {
            let id = args.get_str("id").unwrap_or_default().to_string();
            let Value::Obj(fields) = args else {
                return Ok(Value::Bool(false));
            };
            for (key, data) in fields {
                if key == "bytes"
                    && let Value::Bytes(bytes) = data
                    && !bytes.is_empty()
                    && bytes.len() <= 5 * 1024 * 1024
                {
                    *WAITING.lock() = Some((id, bytes));
                    return Ok(Value::Bool(true));
                }
            }
            Ok(Value::Bool(false))
        }),
    );
    let current = Mutex::new(None::<Player>);
    reg.add_main(
        "video",
        "step",
        Arc::new(move |host, args| {
            let id = args.get_str("id").unwrap_or_default();
            let mut active = current.lock();
            if args.get_bool("stop") == Some(true) {
                let mut pending = WAITING.lock();
                if pending.as_ref().is_some_and(|v| v.0 == id) {
                    *pending = None;
                }
                if active.as_ref().is_some_and(|p| p.id == id) {
                    if active.take().is_some_and(|p| p.three)
                        && let Some(t) = theatre.get()
                    {
                        t.send(Command::Video(None));
                    }
                }
                return Ok(Value::Num(0.));
            }
            if active.is_none() {
                *active = Player::open(id, args.get_bool("three") == Some(true));
            }
            let Some(p) = active.as_mut().filter(|p| p.id == id) else {
                return Ok(Value::Num(-1.));
            };
            match p.tick() {
                Ok(None) => Ok(Value::Num(0.)),
                Err(()) => Ok(Value::Num(-1.)),
                Ok(Some((frame, alpha))) => {
                    if p.three {
                        let Some(t) = theatre.get() else {
                            return Ok(Value::Num(-1.));
                        };
                        t.send(Command::Video(Some((frame, alpha))));
                    } else {
                        engine(host.engine_any())?.image_loaded(
                            URI,
                            Ok(DecodedImage {
                                width: frame.w as u32,
                                height: frame.h as u32,
                                rgba: frame.px,
                            }),
                        );
                    }
                    Ok(Value::Num(alpha.into()))
                }
            }
        }),
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stops_after_a_run_of_slow_frames() {
        let (tx, frames) = sync_channel(1);
        let mut player = Player {
            id: String::new(),
            frames,
            due: Instant::now(),
            shown: 12,
            late: 0,
            window: Instant::now() - Duration::from_millis(600),
            three: true,
        };
        tx.send((Backdrop::plain(2, 2), 30.)).unwrap();
        assert!(player.tick().is_err());
    }
}
