//! `native.custom.launcher`: starts an installed game, as the home screen does.
//!
//! A sandboxed app may not start another title, so a small helper does it from
//! outside the sandbox: the console's payload loader runs it, it waits for this
//! app to close, then starts the game (`launcher/launch.c`). Told to be quick, it
//! may have the console change from this app to the game instead. Where no loader
//! answers, websrv's launch page is used.

use std::io::{Error, ErrorKind, Read, Write};
use std::net::{Ipv4Addr, TcpStream};
#[cfg(unix)]
use std::os::fd::FromRawFd;
use std::sync::Arc;
use std::time::{Duration, Instant};

use pk_js::{ModuleRegistry, NativeError};
use pk_protocol::Value;

use crate::home::{HOME, makes_way};

static HELPER: &[u8] = include_bytes!("../launcher/launch.elf");

pub const LOADER: u16 = 9021;
const WEBSRV: u16 = 8080;

pub fn register(reg: &mut ModuleRegistry) {
    reg.add_async(
        "launcher",
        "launch",
        Arc::new(|args| {
            let title = args.get_str("titleId").unwrap_or_default();
            let own = args.get_str("ownTitleId").unwrap_or_default();
            let quick = args.get_bool("quick").unwrap_or_default();
            let exit = launch(title, own, quick, LOADER, WEBSRV, HOME)?;
            Ok(Value::obj([("exit", Value::Bool(exit))]))
        }),
    );
}

/// Four capitals and five digits, like every title this may start.
pub fn is_title_id(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 9
        && b[..4].iter().all(u8::is_ascii_uppercase)
        && b[4..].iter().all(u8::is_ascii_digit)
}

/// `true` when this app now has to close for the game to start.
fn launch(
    title: &str,
    own: &str,
    quick: bool,
    loader: u16,
    websrv: u16,
    home: u16,
) -> Result<bool, NativeError> {
    if !is_title_id(title) || !is_title_id(own) {
        return Err(NativeError::invalid(format!("not a title ID: {title:?}")));
    }
    let no_loader = match connect(loader) {
        Ok(s) => {
            return ask_helper(s, title, own, quick, home)
                // Open until this app ends: that is how the helper knows that it has.
                .map(std::mem::forget)
                .map(|()| true)
                .map_err(|e| {
                    NativeError::new("EHELPER", format!("the launch helper failed: {e}"))
                });
        }
        Err(e) => e,
    };
    let no_websrv = match connect(websrv) {
        Ok(s) => {
            // The console closes this app before websrv has answered.
            makes_way(home);
            return ask_websrv(s, title)
                .map(|()| false)
                .map_err(|e| NativeError::new("EWEBSRV", format!("websrv refused: {e}")));
        }
        Err(e) => e,
    };
    Err(no_connection(&no_loader, &no_websrv))
}

/// Only a refused connection says that nothing listens there.
fn no_connection(no_loader: &Error, no_websrv: &Error) -> NativeError {
    let absent = [no_loader, no_websrv]
        .iter()
        .all(|e| e.kind() == ErrorKind::ConnectionRefused);
    NativeError::new(
        if absent { "ENOLAUNCHER" } else { "ENOCONNECT" },
        format!("payload loader (port {LOADER}): {no_loader}; websrv (port {WEBSRV}): {no_websrv}"),
    )
}

fn connect(port: u16) -> std::io::Result<TcpStream> {
    reach(Ipv4Addr::LOCALHOST, port, Duration::from_secs(6))
}

/// A connection on which nothing takes longer than `limit`.
pub fn reach(ip: Ipv4Addr, port: u16, limit: Duration) -> std::io::Result<TcpStream> {
    let first = TcpStream::connect_timeout(&(ip, port).into(), Duration::from_millis(700));
    let s = or_plain(first, ip, port)?;
    s.set_read_timeout(Some(limit))?;
    s.set_write_timeout(Some(limit))?;
    Ok(s)
}

/// The console may refuse an app what a time limit needs. On the console itself a connection is
/// there or refused at once, so it can do without.
fn or_plain(
    first: std::io::Result<TcpStream>,
    ip: Ipv4Addr,
    port: u16,
) -> std::io::Result<TcpStream> {
    match first {
        Err(e) if !matches!(e.kind(), ErrorKind::ConnectionRefused | ErrorKind::TimedOut) => {
            plain(ip, port).map_err(|then| Error::new(then.kind(), format!("{e}, then {then}")))
        }
        done => done,
    }
}

/// A connection with no options at all. Rust's own library has every socket closed for child
/// processes, which an app on the console was seen not to be allowed to ask for.
#[cfg(unix)]
fn plain(ip: Ipv4Addr, port: u16) -> std::io::Result<TcpStream> {
    // SAFETY: asks for a new socket.
    let socket = unsafe { libc::socket(libc::AF_INET, libc::SOCK_STREAM, 0) };
    if socket < 0 {
        return Err(Error::last_os_error());
    }
    // SAFETY: it is open and nobody else's. The stream closes it.
    let stream = unsafe { TcpStream::from_raw_fd(socket) };
    // SAFETY: all of it may be zero.
    let mut to: libc::sockaddr_in = unsafe { std::mem::zeroed() };
    to.sin_family = libc::AF_INET as libc::sa_family_t;
    to.sin_port = port.to_be();
    to.sin_addr.s_addr = u32::from(ip).to_be();
    let len = size_of_val(&to) as libc::socklen_t;
    // SAFETY: the address is as long as is said.
    match unsafe { libc::connect(socket, (&raw const to).cast(), len) } {
        0 => Ok(stream),
        _ => Err(Error::last_os_error()),
    }
}

#[cfg(not(unix))]
fn plain(ip: Ipv4Addr, port: u16) -> std::io::Result<TcpStream> {
    TcpStream::connect((ip, port))
}

fn ask_helper(
    mut s: TcpStream,
    title: &str,
    own: &str,
    quick: bool,
    home: u16,
) -> std::io::Result<TcpStream> {
    s.write_all(HELPER)?;
    let how = if quick { "quick" } else { "after" };
    s.write_all(format!("SHELF3 {own} {title} {how}\n").as_bytes())?;
    // Only close this app once the helper has the request.
    if answer(&mut s, &["ready", "blind"], LONGEST)? != "ready" {
        return Err(Error::other("it cannot tell when this app has closed"));
    }
    // The console may close this app as soon as the helper goes on.
    makes_way(home);
    // A helper that was slow to start may answer when nobody waits for it any more.
    // Without this it leaves the game alone.
    s.write_all(b"go\n")?;
    // One that has ended starts nothing, and then this app had better stay. Otherwise it is
    // time to close, whether that was heard or not.
    match answer(&mut s, &["leave"], LONGEST) {
        Err(e) if e.kind() == ErrorKind::UnexpectedEof => Err(e),
        _ => Ok(s),
    }
}

/// The most that is read, and waited, for the helper's word.
const MOST_SAID: usize = 4096;
const LONGEST: Duration = Duration::from_secs(8);

/// Waits for one of these words, on a line of its own, from a program that was sent to the
/// loader. That hands over whatever the system writes while the program starts as well, which
/// may come first. All of it goes into the error: nothing else tells why one did not start.
pub fn answer<'a>(
    s: &mut impl Read,
    words: &[&'a str],
    longest: Duration,
) -> std::io::Result<&'a str> {
    let since = Instant::now();
    let mut said = Vec::new();
    let mut byte = [0u8; 1];
    let (kind, why) = loop {
        if said.len() >= MOST_SAID || since.elapsed() > longest {
            break (ErrorKind::InvalidData, "no answer from it".to_owned());
        }
        match s.read(&mut byte) {
            Ok(0) => {
                break (
                    ErrorKind::UnexpectedEof,
                    "it ended without an answer".to_owned(),
                );
            }
            Ok(_) => said.push(byte[0]),
            Err(e) if e.kind() == ErrorKind::Interrupted => continue,
            Err(e)
                if matches!(
                    e.kind(),
                    ErrorKind::ConnectionReset
                        | ErrorKind::ConnectionAborted
                        | ErrorKind::BrokenPipe
                ) =>
            {
                break (ErrorKind::UnexpectedEof, e.to_string());
            }
            Err(e) => break (ErrorKind::InvalidData, e.to_string()),
        }
        let line = said
            .strip_suffix(b"\n")
            .and_then(|l| l.rsplit(|b| *b == b'\n').next());
        if let Some(word) = words.iter().find(|w| line == Some(w.as_bytes())) {
            return Ok(word);
        }
    };
    let text = String::from_utf8_lossy(&said);
    let text: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let text: String = text.chars().filter(|c| !c.is_control()).take(300).collect();
    Err(Error::new(kind, format!("{why}; it said {text:?}")))
}

fn ask_websrv(mut s: TcpStream, title: &str) -> std::io::Result<()> {
    let line = format!(
        "GET /launch?titleId={title} HTTP/1.1\r\nHost: 127.0.0.1:{WEBSRV}\r\nConnection: close\r\n\r\n"
    );
    s.write_all(line.as_bytes())?;
    let mut head = [0u8; 12];
    // websrv closes this app before it answers, and answers 503 for a launch that
    // worked too. Whoever is still here to read anything else was not started from.
    s.read_exact(&mut head)?;
    if head.ends_with(b" 200") || head.ends_with(b" 503") {
        Ok(())
    } else {
        Err(Error::other(String::from_utf8_lossy(&head).into_owned()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;
    use std::thread::{JoinHandle, spawn};

    const OWN: &str = "PPSA91671";

    /// Answers one connection with `reply` after reading `len` bytes or a blank line.
    fn serve(len: Option<usize>, reply: &'static [u8]) -> (u16, JoinHandle<Vec<u8>>) {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        let t = spawn(move || {
            let (mut s, _) = l.accept().unwrap();
            let mut got = Vec::new();
            let mut buf = [0u8; 4096];
            loop {
                let n = s.read(&mut buf).unwrap();
                got.extend_from_slice(&buf[..n]);
                let end = len.map_or_else(|| got.ends_with(b"\r\n\r\n"), |l| got.len() >= l);
                if n == 0 || end {
                    break;
                }
            }
            s.write_all(reply).unwrap();
            if reply == b"ready\n" {
                let mut go = [0u8; 3];
                s.read_exact(&mut go).unwrap();
                got.extend_from_slice(&go);
                s.write_all(b"leave\n").unwrap();
                // Still open: the app has not ended.
                s.set_read_timeout(Some(Duration::from_millis(50))).unwrap();
                assert!(s.read(&mut buf).is_err());
            }
            got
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
    fn the_helper_gets_its_program_then_the_request() {
        let line = b"SHELF3 PPSA91671 CUSA12345 after\n";
        let (port, t) = serve(Some(HELPER.len() + line.len()), b"ready\n");
        assert!(launch("CUSA12345", OWN, false, port, closed(), closed()).unwrap());
        let got = t.join().unwrap();
        assert!(got.starts_with(HELPER));
        assert_eq!(got[HELPER.len()..], [&line[..], b"go\n"].concat());
    }

    /// Says that it is ready, and after "go" only this.
    fn then(says: &'static [u8]) -> (u16, JoinHandle<Vec<u8>>) {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        let t = spawn(move || {
            let (mut s, _) = l.accept().unwrap();
            let mut got = vec![0u8; HELPER.len()];
            s.read_exact(&mut got).unwrap();
            let mut said = Vec::new();
            while !said.ends_with(b"\n") {
                let mut one = [0u8; 1];
                s.read_exact(&mut one).unwrap();
                said.push(one[0]);
            }
            s.write_all(b"ready\n").unwrap();
            let mut go = [0u8; 3];
            s.read_exact(&mut go).unwrap();
            s.write_all(says).unwrap();
            said
        });
        (port, t)
    }

    #[test]
    fn it_is_told_when_it_may_be_quick() {
        let (port, t) = then(b"noise\nleave\n");
        assert!(launch("CUSA12345", OWN, true, port, closed(), closed()).unwrap());
        assert_eq!(t.join().unwrap(), b"SHELF3 PPSA91671 CUSA12345 quick\n");
    }

    #[test]
    fn a_helper_that_ends_before_it_says_leave_keeps_the_app_open() {
        let (port, t) = then(b"");
        let e = launch("CUSA12345", OWN, true, port, closed(), closed()).unwrap_err();
        assert_eq!(e.code, "EHELPER");
        t.join().unwrap();
    }

    #[test]
    fn a_helper_that_says_nothing_keeps_the_app_open() {
        let (port, t) = serve(Some(HELPER.len()), b"");
        assert_eq!(
            launch("CUSA12345", OWN, false, port, closed(), closed())
                .unwrap_err()
                .code,
            "EHELPER"
        );
        t.join().unwrap();
    }

    /// What the program that brings this app back is told.
    fn home() -> (u16, JoinHandle<Vec<u8>>) {
        serve(Some(b"HOME1 game\n".len()), b"game\n")
    }

    #[test]
    fn the_program_that_brings_this_app_back_makes_way_for_a_game() {
        let line = b"SHELF3 PPSA91671 CUSA12345 after\n";
        let (loader, _t) = serve(Some(HELPER.len() + line.len()), b"ready\n");
        let (port, told) = home();
        assert!(launch("CUSA12345", OWN, false, loader, closed(), port).unwrap());
        assert_eq!(told.join().unwrap(), b"HOME1 game\n");

        let (websrv, _t) = serve(None, b"HTTP/1.1 200 OK\r\n\r\n");
        let (port, told) = home();
        assert!(!launch("CUSA12345", OWN, false, closed(), websrv, port).unwrap());
        assert_eq!(told.join().unwrap(), b"HOME1 game\n");

        // An older one hangs up without a word, and the game starts all the same.
        let (loader, _t) = serve(Some(HELPER.len() + line.len()), b"ready\n");
        let (port, _told) = serve(Some(11), b"");
        assert!(launch("CUSA12345", OWN, false, loader, closed(), port).unwrap());
    }

    #[test]
    fn it_is_told_nothing_when_no_game_starts() {
        let nobody = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = nobody.local_addr().unwrap().port();
        let (loader, _t) = serve(Some(HELPER.len()), b"blind\n");
        assert!(launch("CUSA12345", OWN, false, loader, closed(), port).is_err());
        nobody.set_nonblocking(true).unwrap();
        assert_eq!(nobody.accept().unwrap_err().kind(), ErrorKind::WouldBlock);
    }

    fn hear(mut said: impl Read) -> std::io::Result<&'static str> {
        answer(&mut said, &["ready", "blind"], LONGEST)
    }

    #[test]
    fn what_the_system_writes_before_the_helper_is_passed_over() {
        for before in ["", "[loader] pid 97\n", "a\n\nnot ready\nready \n"] {
            let said = format!("{before}ready\n");
            assert_eq!(hear(said.as_bytes()).unwrap(), "ready", "{before:?}");
        }
        assert_eq!(hear(&b"warning\nblind\n"[..]).unwrap(), "blind");
    }

    #[test]
    fn a_helper_that_did_not_start_says_what_was_written() {
        for said in ["", "ready", "not ready\n", "already\n"] {
            let e = hear(said.as_bytes()).unwrap_err().to_string();
            assert!(
                e.contains("ended without") && e.contains(said.trim()),
                "{e}"
            );
        }
        let e = hear(&b"no such\n\x1b symbol\n"[..])
            .unwrap_err()
            .to_string();
        assert!(e.ends_with("it said \"no such  symbol\""), "{e}");
        let e = hear(std::io::repeat(b'x')).unwrap_err().to_string();
        assert!(e.contains("no answer") && e.len() < 400, "{e}");
    }

    #[test]
    fn a_helper_that_cannot_watch_this_app_starts_nothing() {
        let (port, t) = serve(Some(HELPER.len()), b"blind\n");
        let e = launch("CUSA12345", OWN, false, port, closed(), closed()).unwrap_err();
        assert!(
            e.code == "EHELPER" && e.message.contains("cannot tell"),
            "{e:?}"
        );
        t.join().unwrap();
    }

    #[test]
    fn websrv_is_the_fallback_and_its_503_is_not_a_failure() {
        let (port, t) = serve(None, b"HTTP/1.1 503 Service Unavailable\r\n\r\n");
        assert!(!launch("CUSA12345", OWN, false, closed(), port, closed()).unwrap());
        assert!(
            t.join()
                .unwrap()
                .starts_with(b"GET /launch?titleId=CUSA12345 ")
        );
        for failed in [
            &b"HTTP/1.1 404 Not Found\r\n\r\n"[..],
            b"HTTP/1.1 500 Oops\r\n\r\n",
            b"",
        ] {
            let (port, _t) = serve(None, failed);
            assert_eq!(
                launch("CUSA12345", OWN, false, closed(), port, closed())
                    .unwrap_err()
                    .code,
                "EWEBSRV"
            );
        }
    }

    #[test]
    fn refuses_anything_that_is_not_a_title_id() {
        for bad in [
            "",
            "cusa12345",
            "CUSA1234",
            "CUSA12345\n",
            "CUSA1234 ",
            "../../etc",
        ] {
            assert_eq!(
                launch(bad, OWN, false, 1, 1, closed()).unwrap_err().code,
                "EINVAL",
                "{bad:?}"
            );
        }
    }

    #[test]
    fn says_so_when_nothing_can_launch() {
        let e = launch("CUSA12345", OWN, false, closed(), closed(), closed()).unwrap_err();
        assert_eq!(e.code, "ENOLAUNCHER");
    }

    #[test]
    fn does_not_call_it_absent_when_the_console_forbids_the_connection() {
        let refused = Error::from(ErrorKind::ConnectionRefused);
        let forbidden = Error::other("not for this app");
        for (loader, websrv) in [(&forbidden, &refused), (&refused, &forbidden)] {
            let e = no_connection(loader, websrv);
            assert!(
                e.code == "ENOCONNECT" && e.message.contains("not for this app"),
                "{e:?}"
            );
        }
    }

    #[test]
    fn a_connection_that_the_console_forbids_is_made_without_options() {
        let line = b"SHELF3 PPSA91671 CUSA12345 after\n";
        let (port, t) = serve(Some(HELPER.len() + line.len()), b"ready\n");
        let forbidden = || Err(ErrorKind::InvalidInput.into());
        let s = or_plain(forbidden(), Ipv4Addr::LOCALHOST, port).unwrap();
        let s = ask_helper(s, "CUSA12345", OWN, false, closed()).unwrap();
        assert!(t.join().unwrap().starts_with(HELPER));
        drop(s);

        let e = or_plain(forbidden(), Ipv4Addr::LOCALHOST, closed()).unwrap_err();
        assert_eq!(e.kind(), ErrorKind::ConnectionRefused);
        assert!(e.to_string().contains("invalid input"), "{e}");
        // What is refused by whoever is asked is not asked again.
        let (port, _t) = serve(Some(1), b"");
        let refused = Err(ErrorKind::ConnectionRefused.into());
        assert!(or_plain(refused, Ipv4Addr::LOCALHOST, port).is_err());
    }
}
