//! Reads what the app sends.

use std::sync::Arc;

use pk_js::NativeError;
use pk_protocol::Value;
use shelf_render::format::{Band, CaseSpec, Kind};
use shelf_render::math::{V3, v3};
use shelf_render::stage::View;
use shelf_render::texture::parse_hex;

use crate::covers::Game;

pub fn screen(a: &Value) -> Result<(u32, u32), NativeError> {
    let n = |k: &str| {
        a.get_f64(k)
            .filter(|v| (16.0..=3840.0).contains(v))
            .map(|v| v as u32)
            .ok_or_else(|| NativeError::invalid(format!("shelf.start: bad `{k}`")))
    };
    Ok((n("width")?, n("height")?))
}

/// A view that this version does not know is the first one.
pub fn view(a: &Value) -> View {
    match a.get_str("name") {
        Some("Bookshelf") => View::Bookshelf,
        Some("Disc") => View::Disc,
        _ => View::Showcase,
    }
}

pub fn index(a: &Value, key: &str) -> usize {
    a.get_f64(key).filter(|v| *v > 0.0).unwrap_or(0.0) as usize
}

pub fn games(a: &Value) -> Result<Vec<Game>, NativeError> {
    a.get("games")
        .and_then(Value::as_arr)
        .ok_or_else(|| NativeError::invalid("shelf.show: `games` must be a list"))?
        .iter()
        .map(game)
        .collect()
}

fn game(v: &Value) -> Result<Game, NativeError> {
    let text = |k: &str| v.get_str(k).unwrap_or_default().to_string();
    let uri = |k: &str| v.get_str(k).filter(|s| !s.is_empty()).map(String::from);
    let id = text("id");
    let case = v
        .get("case")
        .ok_or_else(|| NativeError::invalid(format!("shelf.show: {id} has no `case`")))?;
    Ok(Game {
        spec: Arc::new(spec(case)),
        title: text("title"),
        cover: uri("cover"),
        logo: uri("logo"),
        wordmark: uri("wordmark"),
        hero: uri("hero"),
        titled: v.get_bool("titled").unwrap_or(false),
        art: v.get_bool("art").unwrap_or(false),
        id,
    })
}

fn spec(v: &Value) -> CaseSpec {
    let mm = |k: &str, or: f64| v.get_f64(k).unwrap_or(or) as f32;
    let none = Value::Null;
    let band = v.get("band").unwrap_or(&none);
    let hex = |v: &Value, k: &str| v.get_str(k).and_then(parse_hex);
    let black: V3 = v3(0.0, 0.0, 0.0);
    let color = hex(band, "color").unwrap_or(black);
    CaseSpec {
        kind: if v.get_str("shape") == Some("carton") {
            Kind::Carton
        } else {
            Kind::Keep
        },
        w: mm("w", 135.0),
        h: mm("h", 170.0),
        d: mm("d", 14.0),
        lip: mm("lip", 3.0),
        hinge: mm("hinge", 1.2),
        bevel: mm("bevel", 0.9),
        radius: mm("radius", 3.5),
        spine_radius: mm("spineRadius", 1.6),
        plastic: hex(v, "plastic").unwrap_or(v3(0.02, 0.02, 0.02)),
        band: band.get_f64("size").unwrap_or(0.0) as f32,
        band_at: match band.get_str("at") {
            Some("left") => Band::Left,
            Some("corner") => Band::Corner,
            _ => Band::Top,
        },
        band_color: color,
        band_end: hex(band, "end").unwrap_or(color),
        rule: hex(band, "rule").unwrap_or(color),
        centred: band.get_bool("centred").unwrap_or(false),
        ink: hex(band, "ink").unwrap_or(v3(1.0, 1.0, 1.0)),
        label: v.get_str("label").unwrap_or_default().to_string(),
        disc: mm("disc", 0.0),
    }
    .sanitised()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_game_needs_a_case_but_nothing_else() {
        let bare = Value::obj([("id", Value::from("a"))]);
        assert!(game(&bare).is_err());
        let g = game(&Value::obj([
            ("id", Value::from("a")),
            ("cover", Value::from("")),
            ("case", Value::obj([("w", Value::from(f64::NAN))])),
        ]))
        .unwrap();
        assert_eq!(g.cover, None);
        assert!(g.spec.w.is_finite());
        assert_eq!(g.spec.disc, 0.0);
    }

    #[test]
    fn an_unknown_view_is_the_first_one() {
        let named = |name: &str| view(&Value::obj([("name", Value::from(name))]));
        assert_eq!(["Showcase", "Bookshelf", "Disc"].map(named), [View::Showcase, View::Bookshelf, View::Disc]);
        assert_eq!((named("Globe"), view(&Value::Null)), (View::Showcase, View::Showcase));
    }
}
