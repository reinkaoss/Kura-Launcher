//! `native.custom.home`: the switch of the program that opens this app after the jailbreak and
//! after a game, and brings it back after the PS button when told to (`launcher/home.c`). It is
//! off when that program does not run. The program itself keeps what was chosen, as it is started
//! before this app is.

use std::io::{Error, ErrorKind, Read, Write};
use std::net::{Ipv4Addr, TcpStream};
use std::sync::Arc;
use std::time::Duration;

use pk_js::{ModuleRegistry, NativeError};
use pk_protocol::Value;

use crate::launcher::{LOADER, answer, is_title_id, reach};

static PROGRAM: &[u8] = include_bytes!("../launcher/home.elf");

/// The `VERSION` of `home.c`.
const VERSION: u32 = 4;

/// Where the program listens, on this console only.
pub const HOME: u16 = 9167;

pub fn register(reg: &mut ModuleRegistry) {
    let state = |mode: Mode| Ok(Value::obj([("mode", Value::Str(mode.name().into()))]));
    reg.add_async("home", "state", Arc::new(move |_| state(now(HOME)?)));
    reg.add_async(
        "home",
        "set",
        Arc::new(move |args| {
            let own = args.get_str("ownTitleId").unwrap_or_default();
            let mode = args.get_str("mode").unwrap_or_default();
            let mode = Mode::named(mode)
                .ok_or_else(|| NativeError::invalid(format!("not a mode: {mode:?}")))?;
            state(set(mode, own, LOADER, HOME)?)
        }),
    );
    reg.add_async(
        "home",
        "renew",
        Arc::new(|args| {
            let own = args.get_str("ownTitleId").unwrap_or_default();
            let renewed = renew(own, LOADER, HOME)?;
            Ok(Value::obj([("renewed", Value::Bool(renewed))]))
        }),
    );
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Mode {
    Off,
    /// Opens this app after the jailbreak and after a game.
    On,
    /// Also brings it back after the PS button.
    Stay,
}

impl Mode {
    /// As the program calls it, and the app.
    fn name(self) -> &'static str {
        match self {
            Mode::Off => "off",
            Mode::On => "on",
            Mode::Stay => "stay",
        }
    }

    fn named(name: &str) -> Option<Mode> {
        [Mode::Off, Mode::On, Mode::Stay]
            .into_iter()
            .find(|mode| mode.name() == name)
    }
}

fn failed(e: Error) -> NativeError {
    NativeError::new("EHOME", format!("the program failed: {e}"))
}

fn unexpected(said: &str) -> NativeError {
    failed(Error::new(ErrorKind::InvalidData, format!("{said:?}")))
}

/// Only where nobody listens it is off. One that does not answer may still open this app.
fn now(home: u16) -> Result<Mode, NativeError> {
    let Ok(s) = reach(Ipv4Addr::LOCALHOST, home, Duration::from_secs(3)) else {
        return Ok(Mode::Off);
    };
    match ask(s, "ask").map_err(failed)?.as_str() {
        "on\n" => Ok(Mode::On),
        "stay\n" => Ok(Mode::Stay),
        said => Err(unexpected(said)),
    }
}

fn set(mode: Mode, own: &str, loader: u16, home: u16) -> Result<Mode, NativeError> {
    if !is_title_id(own) {
        return Err(NativeError::invalid(format!("not a title ID: {own:?}")));
    }
    let before = now(home)?;
    if before == mode {
        return Ok(mode);
    }
    if before != Mode::Off {
        let s = reach(Ipv4Addr::LOCALHOST, home, Duration::from_secs(3)).map_err(failed)?;
        match ask(s, mode.name()).map_err(failed)?.as_str().trim_end() {
            said if said == mode.name() => return Ok(mode),
            "bye" if mode == Mode::Off => {
                return Err(NativeError::new(
                    "EKEEP",
                    "it has ended, but could not save that",
                ));
            }
            "no" if mode != Mode::Off => {
                return Err(NativeError::new("ESAVE", "it could not save that"));
            }
            // An older one does not know that. It makes way for the one that is sent now.
            "" if mode == Mode::Stay => {}
            said => return Err(unexpected(said)),
        }
    }
    send(mode, own, loader)
}

/// An older program may still run after an update of this app, or come from an autoload list. It
/// makes way for the one of this app, which goes on in the same way. Where none runs, none is sent.
fn renew(own: &str, loader: u16, home: u16) -> Result<bool, NativeError> {
    if !is_title_id(own) {
        return Err(NativeError::invalid(format!("not a title ID: {own:?}")));
    }
    let mode = now(home)?;
    if mode == Mode::Off {
        return Ok(false);
    }
    let s = reach(Ipv4Addr::LOCALHOST, home, Duration::from_secs(3)).map_err(failed)?;
    let runs = match ask(s, "version").map_err(failed)?.trim_end() {
        // From before there were any.
        "" => 0,
        said => said.parse().map_err(|_| unexpected(said))?,
    };
    if runs >= VERSION {
        return Ok(false);
    }
    send(mode, own, loader).map(|_| true)
}

fn send(mode: Mode, own: &str, loader: u16) -> Result<Mode, NativeError> {
    // It may have to wait for an older one to end.
    let longest = Duration::from_secs(12);
    let mut s = reach(Ipv4Addr::LOCALHOST, loader, longest)
        .map_err(|_| NativeError::new("ENOLOADER", "no payload loader is running (port 9021)"))?;
    let word = mode.name();
    s.write_all(PROGRAM)
        .and_then(|()| s.write_all(format!("HOME1 {word} {own}\n").as_bytes()))
        .and_then(|()| answer(&mut s, &[word], longest))
        .map_err(failed)?;
    Ok(mode)
}

/// This app closes now, as a game starts. The program would take it for left behind, and in the
/// middle of that start bring it back. An older one does not know the word, and nor does it matter
/// when none is running.
pub fn makes_way(home: u16) {
    if let Ok(s) = reach(Ipv4Addr::LOCALHOST, home, Duration::from_secs(2)) {
        let _ = ask(s, "game");
    }
}

fn ask(mut s: TcpStream, what: &str) -> std::io::Result<String> {
    s.write_all(format!("HOME1 {what}\n").as_bytes())?;
    let mut said = String::new();
    s.take(8).read_to_string(&mut said)?;
    Ok(said)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;
    use std::thread::{JoinHandle, spawn};

    const OWN: &str = "PPSA91671";

    /// Gives these answers, each to a request of that length, and tells what was asked.
    fn serve(turns: Vec<(usize, &'static str)>) -> (u16, JoinHandle<Vec<Vec<u8>>>) {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        let t = spawn(move || {
            turns
                .into_iter()
                .map(|(len, reply)| {
                    let (mut s, _) = l.accept().unwrap();
                    let mut got = vec![0; len];
                    s.read_exact(&mut got).unwrap();
                    s.write_all(reply.as_bytes()).unwrap();
                    got
                })
                .collect()
        });
        (port, t)
    }

    /// A port nothing listens on.
    fn closed() -> u16 {
        TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port()
    }

    #[test]
    fn it_is_on_while_the_program_says_so() {
        for (said, mode) in [("on\n", Mode::On), ("stay\n", Mode::Stay)] {
            assert_eq!(now(serve(vec![(10, said)]).0).unwrap(), mode);
        }
        assert_eq!(now(closed()).unwrap(), Mode::Off);
        for said in ["", "HTTP/1.1"] {
            assert_eq!(now(serve(vec![(10, said)]).0).unwrap_err().code, "EHOME");
        }
    }

    #[test]
    fn switching_it_on_sends_the_program_and_this_title() {
        for (mode, line, said) in [
            (Mode::On, "HOME1 on PPSA91671\n", "\non\n"),
            (Mode::Stay, "HOME1 stay PPSA91671\n", "\nstay\n"),
        ] {
            let (loader, t) = serve(vec![(PROGRAM.len() + line.len(), said)]);
            assert_eq!(set(mode, OWN, loader, closed()).unwrap(), mode);
            let got = t.join().unwrap().remove(0);
            assert!(got.starts_with(PROGRAM) && got.ends_with(line.as_bytes()));
        }
        assert!(PROGRAM.starts_with(b"\x7fELF"));
    }

    #[test]
    fn one_that_runs_is_only_told() {
        for (from, to, line) in [
            ("on\n", Mode::Stay, "HOME1 stay\n"),
            ("stay\n", Mode::On, "HOME1 on\n"),
        ] {
            let said = &line["HOME1 ".len()..];
            let (home, t) = serve(vec![(10, from), (line.len(), said)]);
            assert_eq!(set(to, OWN, closed(), home).unwrap(), to);
            assert_eq!(t.join().unwrap()[1], line.as_bytes());
        }
    }

    #[test]
    fn an_older_one_is_replaced() {
        let (home, _t) = serve(vec![(10, "on\n"), (11, "")]);
        let (loader, t) = serve(vec![(PROGRAM.len() + 21, "\nstay\n")]);
        assert_eq!(set(Mode::Stay, OWN, loader, home).unwrap(), Mode::Stay);
        assert!(t.join().unwrap()[0].ends_with(b"HOME1 stay PPSA91671\n"));
    }

    #[test]
    fn an_older_one_is_replaced_without_being_asked_for() {
        for (mode, line) in [("stay\n", "\nstay\n"), ("on\n", "\non\n")] {
            for version in ["", "1\n", "3\n"] {
                let (home, asked) = serve(vec![(10, mode), (14, version)]);
                let request = format!("HOME1 {} {OWN}\n", mode.trim_end());
                let (loader, t) = serve(vec![(PROGRAM.len() + request.len(), line)]);
                assert!(renew(OWN, loader, home).unwrap());
                assert_eq!(asked.join().unwrap()[1], b"HOME1 version\n");
                let got = t.join().unwrap().remove(0);
                assert!(got.starts_with(PROGRAM) && got.ends_with(request.as_bytes()));
            }
        }
    }

    #[test]
    fn nothing_is_sent_where_none_runs_or_where_it_is_as_new() {
        let nobody = TcpListener::bind("127.0.0.1:0").unwrap();
        let loader = nobody.local_addr().unwrap().port();
        assert!(!renew(OWN, loader, closed()).unwrap());
        for version in ["4\n", "5\n"] {
            let (home, _t) = serve(vec![(10, "stay\n"), (14, version)]);
            assert!(!renew(OWN, loader, home).unwrap());
        }
        // Whoever says that, it is not this program.
        let (home, _t) = serve(vec![(10, "stay\n"), (14, "HTTP/1.1")]);
        assert_eq!(renew(OWN, loader, home).unwrap_err().code, "EHOME");
        assert_eq!(renew("x", loader, closed()).unwrap_err().code, "EINVAL");
        nobody.set_nonblocking(true).unwrap();
        assert!(nobody.accept().is_err());
    }

    /// Otherwise the one from before an update would go on running, with its old faults.
    #[test]
    fn every_change_of_the_program_has_a_version_of_its_own() {
        let source = include_str!("../launcher/home.c");
        assert!(source.contains(&format!("#define VERSION \"{VERSION}\"\n")));
        let hash = PROGRAM
            .iter()
            .fold(0xcbf2_9ce4_8422_2325_u64, |h, b| (h ^ u64::from(*b)).wrapping_mul(0x100_0000_01b3));
        assert_eq!(
            (VERSION, hash),
            (4, 0xe9e7_2732_48c1_af99),
            "home.elf has changed: raise VERSION in home.c and here, build it, then enter {hash:#x}"
        );
    }

    #[test]
    fn what_the_system_writes_before_the_program_is_passed_over() {
        // Also when that does not end its line.
        for said in ["[elfldr] pid 95\n\non\n", "[elfldr] pid 95\non\n"] {
            let (loader, _t) = serve(vec![(PROGRAM.len() + 19, said)]);
            assert_eq!(set(Mode::On, OWN, loader, closed()).unwrap(), Mode::On);
        }
        let (loader, _t) = serve(vec![(PROGRAM.len() + 19, "no memory\n")]);
        let why = set(Mode::On, OWN, loader, closed()).unwrap_err();
        assert!(why.message.contains("no memory"), "{}", why.message);
    }

    #[test]
    fn nothing_is_sent_when_it_is_on_already() {
        for mode in [Mode::On, Mode::Stay] {
            let said = if mode == Mode::On { "on\n" } else { "stay\n" };
            let (home, _t) = serve(vec![(10, said)]);
            assert_eq!(set(mode, OWN, closed(), home).unwrap(), mode);
        }
    }

    #[test]
    fn switching_it_off_asks_the_program_to_end() {
        for before in ["on\n", "stay\n"] {
            let (home, t) = serve(vec![(10, before), (10, "off\n")]);
            assert_eq!(set(Mode::Off, OWN, closed(), home).unwrap(), Mode::Off);
            assert_eq!(t.join().unwrap()[1], b"HOME1 off\n");
        }
        // It is not there, so it is off.
        assert_eq!(
            set(Mode::Off, OWN, closed(), closed()).unwrap(),
            Mode::Off
        );
    }

    #[test]
    fn it_says_why_it_did_not_work() {
        let code = |mode, loader, home| set(mode, OWN, loader, home).unwrap_err().code;
        assert_eq!(code(Mode::On, closed(), closed()), "ENOLOADER");
        let (loader, _t) = serve(vec![(PROGRAM.len() + 19, "")]);
        assert_eq!(code(Mode::On, loader, closed()), "EHOME");
        let (loader, _t) = serve(vec![(PROGRAM.len() + 19, "no\n")]);
        assert_eq!(code(Mode::On, loader, closed()), "EHOME");
        for (said, why) in [("", "EHOME"), ("bye\n", "EKEEP")] {
            let (home, _t) = serve(vec![(10, "on\n"), (10, said)]);
            assert_eq!(code(Mode::Off, closed(), home), why);
        }
        for (said, why) in [("no\n", "ESAVE"), ("on\n", "EHOME")] {
            let (home, _t) = serve(vec![(10, "on\n"), (11, said)]);
            assert_eq!(code(Mode::Stay, closed(), home), why);
        }
        // Whoever that is, a second program would only be in its way.
        let (home, _t) = serve(vec![(10, "")]);
        assert_eq!(code(Mode::On, closed(), home), "EHOME");
        assert_eq!(
            set(Mode::On, "../../x", closed(), closed()).unwrap_err().code,
            "EINVAL"
        );
    }
}
