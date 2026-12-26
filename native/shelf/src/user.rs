//! `native.custom.shelf.user`: who is signed in, as the number the console knows
//! them by. Their name and picture are kept in folders called after it.
//!
//! The framework starts the user service before any script runs, to open the
//! controller, so it is only asked here.

// `sie` is the vendor of the framework's own PS5 target, which rustc does not know.
#![allow(unexpected_cfgs)]

use std::sync::Arc;

use pk_js::ModuleRegistry;
use pk_protocol::Value;

pub fn register(reg: &mut ModuleRegistry) {
    reg.add_async(
        "shelf",
        "user",
        Arc::new(|_| {
            let id = signed_in().map_or(Value::Null, Value::from);
            Ok(Value::obj([("id", id)]))
        }),
    );
}

/// Whoever this app was opened for, or else whoever the console was started by.
#[cfg(target_vendor = "sie")]
fn signed_in() -> Option<i32> {
    // The same declarations as in the framework's `ps5/sys.rs`, which it keeps to itself.
    unsafe extern "C" {
        fn sceUserServiceGetForegroundUser(user_id: *mut i32) -> i32;
        fn sceUserServiceGetInitialUser(user_id: *mut i32) -> i32;
    }
    [
        sceUserServiceGetForegroundUser,
        sceUserServiceGetInitialUser,
    ]
    .into_iter()
    .find_map(|ask| {
        let mut id = -1;
        // SAFETY: a plain call with a valid out-pointer.
        let answer = unsafe { ask(&mut id) };
        (answer >= 0 && is_person(id)).then_some(id)
    })
}

#[cfg(not(target_vendor = "sie"))]
fn signed_in() -> Option<i32> {
    None
}

/// The lowest numbers stand for the system and for everybody, negative ones for nobody.
#[cfg_attr(not(target_vendor = "sie"), allow(dead_code))]
fn is_person(id: i32) -> bool {
    id > 0xff
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_people_count() {
        assert!(is_person(0x1a2b_3c4d));
        for nobody in [-1, 0, 0xfe, 0xff] {
            assert!(!is_person(nobody), "{nobody:#x}");
        }
    }

    #[test]
    fn nobody_is_signed_in_on_a_desktop() {
        assert_eq!(signed_in(), None);
    }
}
