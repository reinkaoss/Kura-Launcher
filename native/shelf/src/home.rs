//! `native.custom.home`: the switch of the program that opens this app after the jailbreak and
//! after a game (`launcher/home.c`). It is on when that program runs. The program itself keeps
//! what was chosen, as it is started before this app is.

use std::io::{Error, ErrorKind, Read, Write};
use std::net::{Ipv4Addr, TcpStream};
use std::sync::Arc;
use std::time::Duration;

use pk_js::{ModuleRegistry, NativeError};
use pk_protocol::Value;

use crate::launcher::{LOADER, answer, is_title_id, reach};

static PROGRAM: &[u8] = include_bytes!("../launcher/home.elf");

/// Where the program listens, on this console only.
const HOME: u16 = 9167;

pub fn register(reg: &mut ModuleRegistry) {
    let state = |on| Ok(Value::obj([("on", Value::Bool(on))]));
    reg.add_async("home", "state", Arc::new(move |_| state(is_on(HOME)?)));
    reg.add_async(
        "home",
        "set",
        Arc::new(move |args| {
            let own = args.get_str("ownTitleId").unwrap_or_default();
            state(set(
                args.get_bool("on").unwrap_or(false),
                own,
                LOADER,
                HOME,
            )?)
        }),
    );
}

fn failed(e: Error) -> NativeError {
    NativeError::new("EHOME", format!("the program failed: {e}"))
}

fn unexpected(said: &str) -> NativeError {
    failed(Error::new(ErrorKind::InvalidData, format!("{said:?}")))
}

/// Only where nobody listens it is off. One that does not answer may still open this app.
fn is_on(home: u16) -> Result<bool, NativeError> {
    let Ok(s) = reach(Ipv4Addr::LOCALHOST, home, Duration::from_secs(3)) else {
        return Ok(false);
    };
    match ask(s, "ask").map_err(failed)?.as_str() {
        "on\n" => Ok(true),
        said => Err(unexpected(said)),
    }
}

fn set(on: bool, own: &str, loader: u16, home: u16) -> Result<bool, NativeError> {
    if !is_title_id(own) {
        return Err(NativeError::invalid(format!("not a title ID: {own:?}")));
    }
    if is_on(home)? == on {
        return Ok(on);
    }
    if !on {
        let s = reach(Ipv4Addr::LOCALHOST, home, Duration::from_secs(3)).map_err(failed)?;
        return match ask(s, "off").map_err(failed)?.as_str() {
            "off\n" => Ok(false),
            "bye\n" => Err(NativeError::new(
                "EKEEP",
                "it has ended, but could not save that",
            )),
            said => Err(unexpected(said)),
        };
    }
    // It may have to wait for an older one to end.
    let longest = Duration::from_secs(12);
    let mut s = reach(Ipv4Addr::LOCALHOST, loader, longest)
        .map_err(|_| NativeError::new("ENOLOADER", "no payload loader is running (port 9021)"))?;
    s.write_all(PROGRAM)
        .and_then(|()| s.write_all(format!("HOME1 on {own}\n").as_bytes()))
        .and_then(|()| answer(&mut s, &["on"], longest))
        .map_err(failed)?;
    Ok(true)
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
        assert!(is_on(serve(vec![(10, "on\n")]).0).unwrap());
        assert!(!is_on(closed()).unwrap());
        for said in ["", "HTTP/1.1"] {
            assert_eq!(is_on(serve(vec![(10, said)]).0).unwrap_err().code, "EHOME");
        }
    }

    #[test]
    fn switching_it_on_sends_the_program_and_this_title() {
        let line = b"HOME1 on PPSA91671\n";
        let (loader, t) = serve(vec![(PROGRAM.len() + line.len(), "\non\n")]);
        assert!(set(true, OWN, loader, closed()).unwrap());
        let got = t.join().unwrap().remove(0);
        assert!(got.starts_with(PROGRAM) && got.ends_with(line));
        assert!(PROGRAM.starts_with(b"\x7fELF"));
    }

    #[test]
    fn what_the_system_writes_before_the_program_is_passed_over() {
        // Also when that does not end its line.
        for said in ["[elfldr] pid 95\n\non\n", "[elfldr] pid 95\non\n"] {
            let (loader, _t) = serve(vec![(PROGRAM.len() + 19, said)]);
            assert!(set(true, OWN, loader, closed()).unwrap());
        }
        let (loader, _t) = serve(vec![(PROGRAM.len() + 19, "no memory\n")]);
        let why = set(true, OWN, loader, closed()).unwrap_err();
        assert!(why.message.contains("no memory"), "{}", why.message);
    }

    #[test]
    fn nothing_is_sent_when_it_is_on_already() {
        let (home, _t) = serve(vec![(10, "on\n")]);
        assert!(set(true, OWN, closed(), home).unwrap());
    }

    #[test]
    fn switching_it_off_asks_the_program_to_end() {
        let (home, t) = serve(vec![(10, "on\n"), (10, "off\n")]);
        assert!(!set(false, OWN, closed(), home).unwrap());
        assert_eq!(t.join().unwrap()[1], b"HOME1 off\n");
        // It is not there, so it is off.
        assert!(!set(false, OWN, closed(), closed()).unwrap());
    }

    #[test]
    fn it_says_why_it_did_not_work() {
        let code = |on, loader, home| set(on, OWN, loader, home).unwrap_err().code;
        assert_eq!(code(true, closed(), closed()), "ENOLOADER");
        let (loader, _t) = serve(vec![(PROGRAM.len() + 19, "")]);
        assert_eq!(code(true, loader, closed()), "EHOME");
        let (loader, _t) = serve(vec![(PROGRAM.len() + 19, "no\n")]);
        assert_eq!(code(true, loader, closed()), "EHOME");
        for (said, why) in [("", "EHOME"), ("bye\n", "EKEEP")] {
            let (home, _t) = serve(vec![(10, "on\n"), (10, said)]);
            assert_eq!(code(false, closed(), home), why);
        }
        // Whoever that is, a second program would only be in its way.
        let (home, _t) = serve(vec![(10, "")]);
        assert_eq!(code(true, closed(), home), "EHOME");
        assert_eq!(
            set(true, "../../x", closed(), closed()).unwrap_err().code,
            "EINVAL"
        );
    }
}
