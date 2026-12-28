//! Draws physical game cases in software: ProsperoKit's engine has no
//! perspective, and a homebrew title has no GPU access.

pub mod backdrop;
pub mod format;
pub mod math;
pub mod mesh;
pub mod pool;
pub mod print;
pub mod raster;
pub mod shade;
pub mod shrink;
pub mod sprite;
pub mod stage;
pub mod texture;

#[cfg(test)]
mod testing {
    use std::sync::Arc;

    use crate::format::{Band, CaseSpec, Kind};
    use crate::math::v3;
    use crate::raster::Renderer;
    use crate::shade::Art;
    use crate::sprite::draw;
    use crate::stage::{Sprites, Stage};
    use crate::texture::{Bitmap, Texture};

    pub fn keep() -> CaseSpec {
        CaseSpec {
            kind: Kind::Keep,
            w: 135.0,
            h: 171.0,
            d: 14.0,
            lip: 3.0,
            hinge: 1.0,
            bevel: 0.9,
            radius: 4.0,
            spine_radius: 1.6,
            plastic: v3(0.05, 0.2, 0.8),
            band: 16.0,
            band_at: Band::Top,
            band_color: v3(0.9, 0.9, 0.9),
            band_end: v3(0.9, 0.9, 0.9),
            rule: v3(0.0, 0.1, 0.4),
            centred: false,
            ink: v3(0.0, 0.0, 0.0),
            label: "PS5".into(),
        }
    }

    pub fn item() -> (CaseSpec, Art) {
        let t = || Arc::new(Texture::new(Bitmap::new(8, 8, [180, 40, 40, 255])));
        (
            keep(),
            Art {
                front: t(),
                spine: t(),
                back: t(),
            },
        )
    }

    /// One case, drawn for a screen `height` high.
    pub fn sprites(height: usize) -> Sprites {
        let (spec, art) = item();
        let (small, large) = Stage::scales(height);
        let r = Renderer::new(2);
        Sprites {
            small: draw(&r, &spec, &art, small, 0.0),
            large: draw(&r, &spec, &art, large, 1.0),
            accent: v3(0.5, 0.1, 0.1),
        }
    }
}
pub mod video;
