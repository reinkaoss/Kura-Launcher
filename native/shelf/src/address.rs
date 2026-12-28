//! `native.custom.shelf.address`: the console's own address in the home network. A program that
//! listens on `127.0.0.1` alone stands in front of one that listens everywhere, for whoever asks
//! there. By this address the other one can be asked too.

use std::net::Ipv4Addr;
use std::sync::Arc;

use pk_js::ModuleRegistry;
use pk_protocol::Value;

/// An address for examples, which is nobody's.
const ELSEWHERE: Ipv4Addr = Ipv4Addr::new(192, 0, 2, 1);

pub fn register(reg: &mut ModuleRegistry) {
    reg.add_async(
        "shelf",
        "address",
        Arc::new(|_| {
            let ip = at_home().map_or(Value::Null, |ip| Value::from(ip.to_string().as_str()));
            Ok(Value::obj([("ip", ip)]))
        }),
    );
}

/// `None` without a network, or in one that is not a home's.
fn at_home() -> Option<Ipv4Addr> {
    seen_by(ELSEWHERE).filter(Ipv4Addr::is_private)
}

/// The address that whoever is there would see. Nothing is sent: a datagram socket only looks up
/// the way there when it is given its destination.
#[cfg(unix)]
fn seen_by(ip: Ipv4Addr) -> Option<Ipv4Addr> {
    use std::os::fd::{FromRawFd, OwnedFd};

    // Without the options that Rust's own library asks for: see `plain` in `launcher.rs`.
    // SAFETY: asks for a new socket.
    let socket = unsafe { libc::socket(libc::AF_INET, libc::SOCK_DGRAM, 0) };
    if socket < 0 {
        return None;
    }
    // SAFETY: it is open and nobody else's. This closes it at the end.
    let _open = unsafe { OwnedFd::from_raw_fd(socket) };
    // SAFETY: all of it may be zero.
    let mut at: libc::sockaddr_in = unsafe { std::mem::zeroed() };
    at.sin_family = libc::AF_INET as libc::sa_family_t;
    at.sin_port = 9u16.to_be();
    at.sin_addr.s_addr = u32::from(ip).to_be();
    let mut len = size_of_val(&at) as libc::socklen_t;
    // SAFETY: the address is as long as is said, both times.
    let done = unsafe {
        libc::connect(socket, (&raw const at).cast(), len) == 0
            && libc::getsockname(socket, (&raw mut at).cast(), &mut len) == 0
    };
    done.then(|| Ipv4Addr::from(u32::from_be(at.sin_addr.s_addr)))
}

#[cfg(not(unix))]
fn seen_by(_: Ipv4Addr) -> Option<Ipv4Addr> {
    None
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn says_where_a_connection_would_come_from() {
        assert_eq!(seen_by(Ipv4Addr::LOCALHOST), Some(Ipv4Addr::LOCALHOST));
    }

    #[test]
    fn is_one_of_a_home_or_none() {
        // The computer that runs this may have no network.
        assert!(at_home().is_none_or(|ip| ip.is_private() && !ip.is_loopback()));
    }
}
