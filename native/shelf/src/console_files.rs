//! Reads two kinds of file of the console: its interface sounds and the music of a game.
//! An app may open neither itself, so websrv is asked for them. No other file can be named
//! here, and nothing is ever written.

// The console's own vendor is unknown to the compiler that builds the preview.
#![allow(unexpected_cfgs)]

use std::io::{BufRead, BufReader, Error, ErrorKind, Result, Write};
use std::net::{Ipv4Addr, TcpStream};
use std::ops::Range;
use std::time::Duration;

use crate::launcher::{is_title_id, reach};

pub const WEBSRV: u16 = 8080;
/// All of it happens on the same console.
const TIMEOUT: Duration = Duration::from_millis(2500);
/// No line at the head of an answer is longer, nor are there more of them.
const LINE: usize = 4096;
const LINES: usize = 64;
/// It is quicker to read on over so many bytes than to ask again.
const NEAR: u64 = 1 << 20;

/// Where websrv is: on this console.
#[cfg(target_vendor = "sie")]
fn console() -> Option<Ipv4Addr> {
    Some(Ipv4Addr::LOCALHOST)
}

/// The desktop preview has none, unless it is given one in the same network, to hear that.
#[cfg(not(target_vendor = "sie"))]
fn console() -> Option<Ipv4Addr> {
    if cfg!(test) {
        return Some(Ipv4Addr::LOCALHOST);
    }
    let ip: Ipv4Addr = std::env::var("SHELF_CONSOLE").ok()?.trim().parse().ok()?;
    (ip.is_loopback() || ip.is_private()).then_some(ip)
}

/// The console's interface sounds, all in one file.
pub const SOUNDS: &str = "/system_ex/vsh_asset/Sce.PlayStation.PUI_UI3.rco";

/// Where the music of a title may be: of one on the console's own drive, on another, or of one
/// that was put there as a folder.
pub fn music_of(title: &str) -> Vec<String> {
    if !is_title_id(title) {
        return Vec::new();
    }
    vec![
        format!("/user/appmeta/{title}/snd0.at9"),
        format!("/user/appmeta/external/{title}/snd0.at9"),
        format!("/user/app/{title}/sce_sys/snd0.at9"),
    ]
}

/// A file that websrv is sending.
pub struct File<'a> {
    port: u16,
    path: &'a str,
    body: BufReader<TcpStream>,
    /// How far into the file `body` is.
    at: u64,
    /// How long the file is, if websrv said so.
    pub len: Option<u64>,
    /// It can begin anywhere in the file. Versions before 0.35 always send it from the start.
    ranged: bool,
}

impl<'a> File<'a> {
    /// Gives up when `go_on` says no, and so does all else here. `NotFound` is what websrv itself
    /// has said.
    pub fn open(port: u16, path: &'a str, go_on: &dyn Fn() -> bool) -> Result<File<'a>> {
        File::from(port, path, 0, go_on)
    }

    fn from(port: u16, path: &'a str, start: u64, go_on: &dyn Fn() -> bool) -> Result<File<'a>> {
        if !go_on() {
            return Err(ErrorKind::Interrupted.into());
        }
        let console = console().ok_or(ErrorKind::NotFound)?;
        let mut s = reach(console, port, TIMEOUT)?;
        // As HTTP/1.0 the file comes as it is, and not in pieces with their lengths between them.
        s.write_all(
            format!("GET /fs{path} HTTP/1.0\r\nHost: console\r\nRange: bytes={start}-\r\n\r\n")
                .as_bytes(),
        )?;
        let mut body = BufReader::with_capacity(64 << 10, s);
        let status = line(&mut body, go_on)?;
        let ranged = match status.split(' ').nth(1) {
            Some("200") => false,
            Some("206") => true,
            Some("404") => return Err(ErrorKind::NotFound.into()),
            _ => return Err(Error::other(status)),
        };
        let at = if ranged { start } else { 0 };
        let mut len = None;
        for _ in 0..LINES {
            let line = line(&mut body, go_on)?;
            if line.is_empty() {
                return Ok(File {
                    port,
                    path,
                    body,
                    at,
                    len,
                    ranged,
                });
            }
            if let Some((name, value)) = line.split_once(':')
                && name.eq_ignore_ascii_case("content-length")
            {
                len = value
                    .trim()
                    .parse::<u64>()
                    .ok()
                    .and_then(|n| at.checked_add(n));
            }
        }
        Err(invalid("the head of the answer does not end"))
    }

    /// These bytes of the file. Quickest when each part comes after the one before it.
    pub fn read(&mut self, part: Range<u64>, go_on: &dyn Fn() -> bool) -> Result<Vec<u8>> {
        let far = self.ranged && part.start.saturating_sub(self.at) > NEAR;
        if part.start < self.at || far {
            *self = File::from(self.port, self.path, part.start, go_on)?;
        }
        while self.at < part.start {
            self.pass(part.start - self.at, &mut None, go_on)?;
        }
        let mut got = Vec::new();
        while self.at < part.end {
            self.pass(part.end - self.at, &mut Some(&mut got), go_on)?;
        }
        Ok(got)
    }

    /// The whole file, unless that is more than `most` bytes.
    pub fn read_all(&mut self, most: u64, go_on: &dyn Fn() -> bool) -> Result<Vec<u8>> {
        match self.len {
            Some(len) if len <= most => self.read(0..len, go_on),
            Some(_) => Err(invalid("larger than such a file ever is")),
            None => Err(invalid("no length was given")),
        }
    }

    /// Takes in what has come, at most `most` bytes of it, and keeps it in `into`.
    fn pass(
        &mut self,
        most: u64,
        into: &mut Option<&mut Vec<u8>>,
        go_on: &dyn Fn() -> bool,
    ) -> Result<()> {
        if !go_on() {
            return Err(ErrorKind::Interrupted.into());
        }
        let here = self.body.fill_buf()?;
        if here.is_empty() {
            return Err(ErrorKind::UnexpectedEof.into());
        }
        let n = here.len().min(usize::try_from(most).unwrap_or(usize::MAX));
        if let Some(into) = into {
            into.extend_from_slice(&here[..n]);
        }
        self.body.consume(n);
        self.at += n as u64;
        Ok(())
    }
}

fn invalid(why: &str) -> Error {
    Error::new(ErrorKind::InvalidData, why)
}

/// One line of the head of an answer, without its end.
fn line(from: &mut impl BufRead, go_on: &dyn Fn() -> bool) -> Result<String> {
    let mut line = Vec::new();
    while line.len() < LINE {
        // Each time, as it may come one byte after the other.
        if !go_on() {
            return Err(ErrorKind::Interrupted.into());
        }
        let here = from.fill_buf()?;
        if here.is_empty() {
            return Err(ErrorKind::UnexpectedEof.into());
        }
        let end = here.iter().position(|b| *b == b'\n');
        let n = end.map_or(here.len(), |at| at + 1);
        line.extend_from_slice(&here[..n]);
        from.consume(n);
        if end.is_some() {
            return Ok(String::from_utf8_lossy(&line).trim_end().to_string());
        }
    }
    Err(invalid("a line of the answer does not end"))
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::io::Read;
    use std::net::TcpListener;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::thread::{sleep, spawn};
    use std::time::Instant;

    /// How a pretend websrv treats what is asked of it.
    #[derive(Clone, Copy, PartialEq)]
    pub enum Kind {
        /// From version 0.35 on: a part of a file, if asked for.
        New,
        /// Always the whole file.
        Old,
        /// Accepts, and never says anything.
        Silent,
        /// As `New`, but takes this long to answer, in milliseconds.
        Slow(u64),
        /// As `New`, but hangs up on so many before it answers anyone.
        Late(usize),
    }

    pub struct Pretend {
        pub port: u16,
        pub asked: Arc<AtomicUsize>,
    }

    /// Serves these files, by path, for as long as the tests run.
    pub fn websrv(kind: Kind, files: Vec<(String, Vec<u8>)>) -> Pretend {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        let asked = Arc::new(AtomicUsize::new(0));
        let (count, files) = (asked.clone(), Arc::new(files));
        spawn(move || {
            for s in l.incoming() {
                let (mut s, files) = (s.unwrap(), files.clone());
                let nth = count.fetch_add(1, Ordering::SeqCst);
                if matches!(kind, Kind::Late(first) if nth < first) {
                    continue;
                }
                spawn(move || {
                    let mut head = Vec::new();
                    let mut byte = [0];
                    while !head.ends_with(b"\r\n\r\n") && s.read(&mut byte).unwrap_or(0) == 1 {
                        head.push(byte[0]);
                    }
                    match kind {
                        Kind::Silent => sleep(Duration::from_secs(60)),
                        Kind::Slow(ms) => sleep(Duration::from_millis(ms)),
                        _ => {}
                    }
                    let head = String::from_utf8(head).unwrap();
                    let path = head.split(' ').nth(1).unwrap().strip_prefix("/fs").unwrap();
                    let Some((_, bytes)) = files.iter().find(|(p, _)| p == path) else {
                        let _ = s.write_all(b"HTTP/1.0 404 Not Found\r\nContent-Length: 0\r\n\r\n");
                        return;
                    };
                    let from = head
                        .split("bytes=")
                        .nth(1)
                        .unwrap()
                        .split('-')
                        .next()
                        .unwrap();
                    let from: usize = from.parse().unwrap();
                    let (status, rest) = match kind {
                        Kind::Old => ("200 OK", &bytes[..]),
                        _ => ("206 Partial Content", &bytes[from..]),
                    };
                    let head = format!(
                        "HTTP/1.1 {status}\r\ncontent-length: {}\r\n\r\n",
                        rest.len()
                    );
                    // Whoever has what they came for hangs up in the middle of it.
                    let _ = s
                        .write_all(head.as_bytes())
                        .and_then(|()| s.write_all(rest));
                });
            }
        });
        Pretend { port, asked }
    }

    fn numbers(len: usize) -> Vec<u8> {
        (0..len).map(|i| (i % 251) as u8).collect()
    }

    #[test]
    fn reads_parts_from_any_websrv() {
        let bytes = numbers(9 << 20);
        for (kind, times) in [(Kind::New, 3), (Kind::Old, 2)] {
            let web = websrv(kind, vec![("/x".into(), bytes.clone())]);
            let mut file = File::open(web.port, "/x", &|| true).unwrap();
            assert_eq!(file.len, Some(bytes.len() as u64));
            // From the start, a little further on, far on, and back again.
            for part in [0..100, 50_000..50_100, 8_000_000..8_000_300, 7..9] {
                let want = &bytes[part.start as usize..part.end as usize];
                assert_eq!(file.read(part, &|| true).unwrap(), want);
            }
            assert_eq!(web.asked.load(Ordering::SeqCst), times);
        }
    }

    #[test]
    fn a_file_that_is_too_large_is_not_read() {
        let web = websrv(Kind::New, vec![("/x".into(), numbers(1000))]);
        let read = |most| {
            let mut file = File::open(web.port, "/x", &|| true).unwrap();
            file.read_all(most, &|| true)
        };
        assert_eq!(read(1000).unwrap().len(), 1000);
        assert!(read(999).is_err());
    }

    #[test]
    fn it_can_be_given_up() {
        let web = websrv(Kind::New, vec![("/x".into(), numbers(1000))]);
        let mut file = File::open(web.port, "/x", &|| true).unwrap();
        let e = file.read(0..1000, &|| false).unwrap_err();
        assert_eq!(e.kind(), ErrorKind::Interrupted);
        assert!(
            file.read(900..1001, &|| true).is_err(),
            "it ends before that"
        );
        assert!(File::open(web.port, "/x", &|| false).is_err());
        assert_eq!(web.asked.load(Ordering::SeqCst), 1, "not even asked");
    }

    #[test]
    fn it_can_be_given_up_while_the_answer_trickles_in() {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        spawn(move || {
            let (mut s, _) = l.accept().unwrap();
            while s.write_all(b"H").is_ok() {
                sleep(Duration::from_millis(20));
            }
        });
        let began = Instant::now();
        let go_on = || began.elapsed() < Duration::from_millis(200);
        let e = File::open(port, "/x", &go_on).err().unwrap();
        assert_eq!(e.kind(), ErrorKind::Interrupted);
        assert!(began.elapsed() < Duration::from_secs(1));
    }

    #[test]
    fn only_websrv_can_say_that_there_is_none() {
        let web = websrv(Kind::New, Vec::new());
        let kind = |port| File::open(port, "/x", &|| true).err().unwrap().kind();
        assert_eq!(kind(web.port), ErrorKind::NotFound);
        assert_ne!(
            kind(websrv(Kind::Late(1), Vec::new()).port),
            ErrorKind::NotFound
        );
        assert_ne!(kind(1), ErrorKind::NotFound);
    }

    #[test]
    fn answers_that_are_none_are_errors() {
        for answer in [
            &b""[..],
            b"HTTP/1.1 200",
            b"HTTP/1.1 500 No\r\n\r\n",
            b"\r\n\r\n",
            b"HTTP/1.1 200 OK\r\nContent-Length: 5\r\n",
            &[b'x'; 9000],
            "HTTP/1.1 200 OK\r\n".to_string().repeat(100).as_bytes(),
        ] {
            let l = TcpListener::bind("127.0.0.1:0").unwrap();
            let port = l.local_addr().unwrap().port();
            let answer = answer.to_vec();
            let t = spawn(move || {
                let (mut s, _) = l.accept().unwrap();
                let _ = s.read(&mut [0; 4096]);
                let _ = s.write_all(&answer);
            });
            assert!(File::open(port, "/x", &|| true).is_err());
            t.join().unwrap();
        }
    }

    #[test]
    fn only_the_music_of_a_title_can_be_named() {
        assert_eq!(
            music_of("PPSA01234"),
            [
                "/user/appmeta/PPSA01234/snd0.at9",
                "/user/appmeta/external/PPSA01234/snd0.at9",
                "/user/app/PPSA01234/sce_sys/snd0.at9",
            ]
        );
        for title in ["", "../../data", "PPSA0123/", "ppsa01234", "PPSA01234 "] {
            assert!(music_of(title).is_empty(), "{title}");
        }
    }
}
