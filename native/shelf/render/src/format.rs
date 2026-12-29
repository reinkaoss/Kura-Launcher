//! The physical size and look of a game's packaging. The table of systems lives
//! in the app (`src/lib/systems.ts`); this crate only knows how to build one.

use crate::math::V3;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    /// Hinged plastic case with a printed sheet under a clear sleeve.
    Keep,
    /// Printed cardboard box.
    Carton,
}

/// Where a system prints its branding on the front.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Band {
    Top,
    /// Down the left side (Game Boy family).
    Left,
    /// A tab in the top left corner (Switch).
    Corner,
}

/// Millimetres and linear-light colours.
#[derive(Clone, Debug, PartialEq)]
pub struct CaseSpec {
    pub kind: Kind,
    pub w: f32,
    pub h: f32,
    pub d: f32,
    /// Bare plastic between the sheet and the case edge: opening side, top and bottom.
    pub lip: f32,
    /// The same on the spine side of the front and back.
    pub hinge: f32,
    pub bevel: f32,
    /// Corner radius on the opening side, and on the spine side.
    pub radius: f32,
    pub spine_radius: f32,
    pub plastic: V3,
    /// Depth of the branding printed on covers that are not box scans (0 = none).
    pub band: f32,
    pub band_at: Band,
    pub band_color: V3,
    /// The band's colour at its far end.
    pub band_end: V3,
    /// Thin line under the band.
    pub rule: V3,
    pub centred: bool,
    pub ink: V3,
    /// Text in the header strip and at the top of the spine.
    pub label: String,
    /// How wide the loose disc in it is. 0: a game on a card, a cartridge or in a shell like a
    /// UMD, or no game at all.
    pub disc: f32,
}

impl CaseSpec {
    /// Width / height of the printed front.
    pub fn front_ratio(&self) -> f32 {
        let (w, h) = self.front_size();
        w / h
    }

    pub fn front_size(&self) -> (f32, f32) {
        match self.kind {
            Kind::Keep => (self.w - self.hinge - self.lip, self.h - 2.0 * self.lip),
            Kind::Carton => (self.w, self.h),
        }
    }

    pub fn spine_size(&self) -> (f32, f32) {
        match self.kind {
            Kind::Keep => (self.d - 2.0 * self.bevel, self.h - 2.0 * self.lip),
            Kind::Carton => (self.d, self.h),
        }
    }

    /// Clamps to sizes the renderer can draw, whatever the caller sent.
    pub fn sanitised(mut self) -> CaseSpec {
        let fix = |v: f32, lo: f32, hi: f32| if v.is_finite() { v.clamp(lo, hi) } else { lo };
        self.w = fix(self.w, 30.0, 400.0);
        self.h = fix(self.h, 30.0, 400.0);
        self.d = fix(self.d, 3.0, 80.0);
        self.bevel = fix(self.bevel, 0.1, self.d * 0.3);
        self.radius = fix(self.radius, 0.0, self.w.min(self.h) * 0.2);
        self.spine_radius = fix(self.spine_radius, 0.0, self.radius);
        self.lip = fix(self.lip, 0.0, 12.0);
        self.hinge = fix(self.hinge, 0.0, 16.0);
        self.band = fix(self.band, 0.0, self.w.min(self.h) * 0.4);
        // It has to fit inside, or it would never be out of sight.
        self.disc = fix(self.disc, 0.0, self.w.min(self.h));
        self
    }
}
