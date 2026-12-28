//! `native.custom.launcher`: starts an installed game, as the home screen does.
//!
//! A sandboxed app may not start another title, so a small helper does it from
//! outside the sandbox: the console's payload loader runs it, it waits for this
//! app to close, then starts the game (`launcher/launch.c`). Where no loader
//! answers, websrv's launch page is used instead.

use std::io::{Error, ErrorKind, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::sync::Arc;
use std::time::Duration;

use pk_js::{ModuleRegistry, NativeError};
use pk_protocol::Value;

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
            let exit = launch(title, own, LOADER, WEBSRV)?;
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
fn launch(title: &str, own: &str, loader: u16, websrv: u16) -> Result<bool, NativeError> {
    if !is_title_id(title) || !is_title_id(own) {
        return Err(NativeError::invalid(format!("not a title ID: {title:?}")));
    }
    if let Some(s) = connect(loader) {
        return ask_helper(s, title, own)
            // Open until this app ends: that is how the helper knows that it has.
            .map(std::mem::forget)
            .map(|()| true)
            .map_err(|e| NativeError::new("EHELPER", format!("the launch helper failed: {e}")));
    }
    if let Some(s) = connect(websrv) {
        return ask_websrv(s, title)
            .map(|()| false)
            .map_err(|e| NativeError::new("EWEBSRV", format!("websrv refused: {e}")));
    }
    Err(NativeError::new(
        "ENOLAUNCHER",
        "neither a payload loader (port 9021) nor websrv (port 8080) is running",
    ))
}

fn connect(port: u16) -> Option<TcpStream> {
    reach(Ipv4Addr::LOCALHOST, port, Duration::from_secs(6)).ok()
}

/// A connection on which nothing takes longer than `limit`.
pub fn reach(ip: Ipv4Addr, port: u16, limit: Duration) -> std::io::Result<TcpStream> {
    let to = SocketAddr::from((ip, port));
    let s = match TcpStream::connect_timeout(&to, Duration::from_millis(700)) {
        Err(e) if !matches!(e.kind(), ErrorKind::ConnectionRefused | ErrorKind::TimedOut) => {
            // The console may refuse an app what a time limit needs. On the console itself a
            // connection is there or refused at once, so it can do without.
            TcpStream::connect(to)
        }
        done => done,
    }?;
    s.set_read_timeout(Some(limit))?;
    s.set_write_timeout(Some(limit))?;
    Ok(s)
}

fn ask_helper(mut s: TcpStream, title: &str, own: &str) -> std::io::Result<TcpStream> {
    s.write_all(HELPER)?;
    s.write_all(format!("SHELF2 {own} {title}\n").as_bytes())?;
    // Only close this app once the helper has the request.
    let mut reply = [0u8; 6];
    s.read_exact(&mut reply)?;
    match &reply {
        b"ready\n" => {}
        b"blind\n" => return Err(Error::other("it cannot tell when this app has closed")),
        _ => return Err(Error::new(ErrorKind::InvalidData, "unexpected reply")),
    }
    // A helper that was slow to start may answer when nobody waits for it any more.
    // Without this it leaves the game alone.
    s.write_all(b"go\n")?;
    Ok(s)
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
        TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port()
    }

    #[test]
    fn the_helper_gets_its_program_then_the_request() {
        let line = b"SHELF2 PPSA91671 CUSA12345\n";
        let (port, t) = serve(Some(HELPER.len() + line.len()), b"ready\n");
        assert!(launch("CUSA12345", OWN, port, closed()).unwrap());
        let got = t.join().unwrap();
        assert!(got.starts_with(HELPER));
        assert_eq!(got[HELPER.len()..], [&line[..], b"go\n"].concat());
    }

    #[test]
    fn a_helper_that_says_nothing_keeps_the_app_open() {
        let (port, t) = serve(Some(HELPER.len()), b"");
        assert_eq!(launch("CUSA12345", OWN, port, closed()).unwrap_err().code, "EHELPER");
        t.join().unwrap();
    }

    #[test]
    fn a_helper_that_cannot_watch_this_app_starts_nothing() {
        let (port, t) = serve(Some(HELPER.len()), b"blind\n");
        let e = launch("CUSA12345", OWN, port, closed()).unwrap_err();
        assert!(e.code == "EHELPER" && e.message.contains("cannot tell"), "{e:?}");
        t.join().unwrap();
    }

    #[test]
    fn websrv_is_the_fallback_and_its_503_is_not_a_failure() {
        let (port, t) = serve(None, b"HTTP/1.1 503 Service Unavailable\r\n\r\n");
        assert!(!launch("CUSA12345", OWN, closed(), port).unwrap());
        assert!(t.join().unwrap().starts_with(b"GET /launch?titleId=CUSA12345 "));
        for failed in [&b"HTTP/1.1 404 Not Found\r\n\r\n"[..], b"HTTP/1.1 500 Oops\r\n\r\n", b""] {
            let (port, _t) = serve(None, failed);
            assert_eq!(launch("CUSA12345", OWN, closed(), port).unwrap_err().code, "EWEBSRV");
        }
    }

    #[test]
    fn refuses_anything_that_is_not_a_title_id() {
        for bad in ["", "cusa12345", "CUSA1234", "CUSA12345\n", "CUSA1234 ", "../../etc"] {
            assert_eq!(launch(bad, OWN, 1, 1).unwrap_err().code, "EINVAL", "{bad:?}");
        }
    }

    #[test]
    fn says_so_when_nothing_can_launch() {
        let e = launch("CUSA12345", OWN, closed(), closed()).unwrap_err();
        assert_eq!(e.code, "ENOLAUNCHER");
    }
}
