//! `native.custom.shelf.smaller`: a picture in, a smaller one out. It reads and writes no files.

use std::sync::Arc;

use pk_js::{ModuleRegistry, NativeError};
use pk_protocol::Value;
use shelf_render::shrink::shrink;

pub fn register(reg: &mut ModuleRegistry) {
    reg.add_async(
        "shelf",
        "smaller",
        Arc::new(|args| {
            let png = args.get("png").and_then(Value::as_bytes).unwrap_or_default();
            let size = |name| args.get(name).and_then(Value::as_u32).unwrap_or(0);
            let jpeg = shrink(png, size("width"), size("height")).map_err(NativeError::invalid)?;
            Ok(Value::from(jpeg))
        }),
    );
}
