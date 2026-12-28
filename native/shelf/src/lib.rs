//! `native.custom.shelf`: the shelf of 3D cases. Commands only queue work for the
//! render thread; `present` hands the finished picture to the UI engine once per frame.
//! The types are in `src/native-modules.d.ts`.

#![allow(unexpected_cfgs)]
#![cfg_attr(target_vendor = "sie", feature(alloc_error_hook))]

mod address;
mod console_files;
mod covers;
mod home;
mod launcher;
#[cfg(any(target_vendor = "sie", all(test, unix)))]
mod memory;
mod parse;
mod smaller;
mod sound;
mod theatre;
mod user;

use std::sync::{Arc, OnceLock};

use pk_engine::Engine;
use pk_engine::images::DecodedImage;
use pk_js::{ModuleRegistry, NativeError};
use pk_platform::Services;
use pk_protocol::Value;
use shelf_render::backdrop::Backdrop;

use theatre::{Command, Theatre, URI};

pub fn register(reg: &mut ModuleRegistry) {
    #[cfg(target_vendor = "sie")]
    memory::tell_when_out();
    home::register(reg);
    launcher::register(reg);
    sound::register(reg);
    user::register(reg);
    address::register(reg);
    smaller::register(reg);
    let theatre: Arc<OnceLock<Theatre>> = Arc::default();

    let t = theatre.clone();
    reg.add_main(
        "shelf",
        "start",
        Arc::new(move |host, args| {
            let (width, height) = parse::screen(&args)?;
            let services = host.services().clone();
            t.get_or_init(|| Theatre::open(services, width as usize, height as usize));
            // The picture must exist before an <Image> asks for it: the engine
            // would otherwise look for a file with this name.
            let rgba = Backdrop::plain(width as usize, height as usize).px;
            engine(host.engine_any())?.image_loaded(
                URI,
                Ok(DecodedImage {
                    width,
                    height,
                    rgba,
                }),
            );
            Ok(Value::obj([("uri", Value::from(URI))]))
        }),
    );

    let t = theatre.clone();
    reg.add_main(
        "shelf",
        "present",
        Arc::new(move |host, args| {
            let Some(theatre) = t.get() else {
                return Ok(Value::obj([("moving", Value::Bool(false))]));
            };
            let taken = theatre.take();
            if let Some(p) = taken.picture {
                if args.get_bool("light").unwrap_or(false) {
                    let [r, g, b] = p.light;
                    host.frame_host().pad_control().set_light_bar(r, g, b);
                }
                engine(host.engine_any())?.image_loaded(
                    URI,
                    Ok(DecodedImage {
                        width: p.width as u32,
                        height: p.height as u32,
                        rgba: p.rgba,
                    }),
                );
            }
            Ok(Value::obj([
                ("moving", Value::Bool(taken.moving)),
                ("flowing", Value::Bool(taken.flowing)),
                ("stalled", Value::Bool(taken.stalled)),
            ]))
        }),
    );

    let mut command = |name: &str, make: fn(&Value) -> Result<Command, NativeError>| {
        let t = theatre.clone();
        reg.add_sync(
            "shelf",
            name,
            Arc::new(move |args| {
                let c = make(&args)?;
                t.get()
                    .ok_or_else(|| NativeError::new("ENOTREADY", "shelf.start has not run"))?
                    .send(c);
                Ok(Value::Null)
            }),
        );
    };
    command("show", |a| {
        Ok(Command::Show(parse::games(a)?, parse::index(a, "focus")))
    });
    command("focus", |a| Ok(Command::Focus(parse::index(a, "index"))));
    command("view", |a| Ok(Command::View(parse::view(a))));
    command("aside", |a| Ok(Command::Aside(a.get_bool("on").unwrap_or(false))));
    command("behind", |a| {
        let on = |k: &str| a.get_bool(k).unwrap_or(false);
        Ok(Command::Behind { pictures: on("pictures"), flow: on("flow") })
    });
    command("motion", |a| {
        Ok(Command::ReducedMotion(
            a.get_bool("reduced").unwrap_or(false),
        ))
    });

    // Reading a picture takes too long for the thread that draws the interface, and only
    // there can the services be had. So they are fetched first, by `ready`.
    let services: Arc<OnceLock<Services>> = Arc::default();
    let s = services.clone();
    reg.add_main(
        "shelf",
        "ready",
        Arc::new(move |host, _| {
            s.get_or_init(|| host.services().clone());
            Ok(Value::Null)
        }),
    );
    reg.add_async(
        "shelf",
        "part",
        Arc::new(move |args| {
            let services = services
                .get()
                .ok_or_else(|| NativeError::new("ENOTREADY", "shelf.ready has not run"))?;
            let uri = args.get_str("uri").unwrap_or_default();
            let shape = args.get_f64("shape").map(|s| s as f32);
            let part = covers::part(uri, shape, services).map_err(NativeError::invalid)?;
            let place = |[left, top, width, height]: [f32; 4]| {
                [("left", left), ("top", top), ("width", width), ("height", height)]
                    .map(|(name, part)| (name, Value::from(part)))
            };
            Ok(Value::obj(place(part.place).into_iter().chain([
                ("ratio", Value::from(part.ratio)),
                ("black", Value::arr(part.black.places.into_iter().map(|p| Value::obj(place(p))))),
                ("mixed", Value::Bool(part.black.mixed)),
            ])))
        }),
    );

    let t = theatre;
    reg.add_sync(
        "shelf",
        "stats",
        Arc::new(move |_| {
            let s = t.get().map(Theatre::stats).unwrap_or_default();
            Ok(Value::obj([
                ("ms", Value::from(f64::from(s.ms))),
                ("threads", Value::from(s.threads as f64)),
            ]))
        }),
    );
}

fn engine(any: &mut dyn std::any::Any) -> Result<&mut Engine, NativeError> {
    any.downcast_mut::<Engine>()
        .ok_or_else(|| NativeError::new("ENOTSUP", "this runtime has no drawing engine"))
}
