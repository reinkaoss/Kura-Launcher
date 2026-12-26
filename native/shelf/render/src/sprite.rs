//! A case drawn once in 3D and kept as a flat picture. Moving a case about the
//! screen is then a copy, which is what keeps the shelf quick on the console.

use crate::format::CaseSpec;
use crate::math::{V3, Xf, v3};
use crate::mesh::{Mesh, Slab, slab};
use crate::raster::{Camera, Frame, Part, Renderer, SHADOW_REACH, Shadow};
use crate::shade::{Art, Light, Surface};

/// How far every case is turned away from the viewer, so its spine shows.
pub const YAW: f32 = 0.30;
/// The camera, in millimetres from the case: far enough for calm perspective.
const DISTANCE: f32 = 980.0;
const EYE_HEIGHT: f32 = 90.0;
/// The light of the room the cases stand in.
const ROOM: V3 = v3(0.05, 0.07, 0.11);
const SHADOW: f32 = 0.78;

/// A rectangle of pixels and where it goes: `dx`, `dy` is its top-left corner,
/// measured from the point on the floor under the middle of the case.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Layer {
    pub w: usize,
    pub h: usize,
    pub dx: i32,
    pub dy: i32,
    pub px: Vec<u8>,
}

impl Layer {
    /// Cuts a premultiplied RGBA canvas down to the pixels that show. `alpha_only`
    /// keeps one byte a pixel.
    fn cropped(canvas: &[u8], (w, h): (usize, usize), anchor: (i32, i32), alpha_only: bool) -> Layer {
        let shows = |x: usize, y: usize| canvas[(y * w + x) * 4 + 3] != 0;
        let rows: Vec<usize> = (0..h).filter(|y| (0..w).any(|x| shows(x, *y))).collect();
        let (Some(&y0), Some(&y1)) = (rows.first(), rows.last()) else {
            return Layer::default();
        };
        let cols = |x: &usize| (y0..=y1).any(|y| shows(*x, y));
        let x0 = (0..w).find(cols).unwrap_or(0);
        let x1 = (0..w).rfind(cols).unwrap_or(0);
        let (lw, lh) = (x1 - x0 + 1, y1 - y0 + 1);
        let mut px = Vec::with_capacity(lw * lh * if alpha_only { 1 } else { 4 });
        for y in y0..=y1 {
            let row = &canvas[(y * w + x0) * 4..(y * w + x1 + 1) * 4];
            if alpha_only {
                px.extend(row.as_chunks::<4>().0.iter().map(|p| p[3]));
            } else {
                px.extend_from_slice(row);
            }
        }
        Layer {
            w: lw,
            h: lh,
            dx: x0 as i32 - anchor.0,
            dy: y0 as i32 - anchor.1,
            px,
        }
    }

    pub fn bytes(&self) -> usize {
        self.px.len()
    }
}

/// One case at one size.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Sprite {
    /// Premultiplied RGBA.
    pub case: Layer,
    /// One byte a pixel: how dark the floor is around the case.
    pub shadow: Layer,
}

impl Sprite {
    pub fn bytes(&self) -> usize {
        self.case.bytes() + self.shadow.bytes()
    }
}

pub fn mesh(spec: &CaseSpec) -> Mesh {
    slab(Slab {
        w: spec.w,
        h: spec.h,
        z0: -spec.d / 2.0,
        z1: spec.d / 2.0,
        r_spine: spec.spine_radius,
        r_open: spec.radius,
        bevel: spec.bevel,
    })
}

/// The room a turned case takes on the shelf, in millimetres: width and height.
pub fn room(spec: &CaseSpec) -> (f32, f32) {
    (spec.w * YAW.cos() + spec.d * YAW.sin(), spec.h)
}

/// Draws `spec` at `scale` pixels a millimetre. `glow`: the rim light of the case in focus.
pub fn draw(renderer: &Renderer, spec: &CaseSpec, art: &Art, scale: f32, glow: f32) -> Sprite {
    let scale = scale.clamp(0.05, 16.0);
    let mesh = mesh(spec);
    // A canvas with room for the shadow on every side.
    let half = (room(spec).0 / 2.0 * 1.08 + SHADOW_REACH + 2.0) * scale;
    let (ax, ay) = (half.ceil() as i32, ((spec.h * 1.08 + 4.0) * scale).ceil() as i32);
    let (w, h) = (2 * ax as usize, ay as usize + (16.0 * scale).ceil() as usize);
    let xf = Xf::translate(v3(0.0, spec.h / 2.0, 0.0)).then(Xf::rot_y(YAW));
    let frame = |parts: bool| Frame {
        width: w,
        height: h,
        camera: Camera {
            eye: v3(0.0, EYE_HEIGHT, DISTANCE),
            tilt: 0.0,
            focal: scale * DISTANCE,
            centre: (ax as f32, ay as f32 - scale * EYE_HEIGHT),
        },
        light: Light::new(ROOM),
        parts: if parts {
            vec![Part {
                mesh: &mesh,
                surface: Surface {
                    spec,
                    art,
                    xf,
                    level: 1.0,
                    glow,
                },
                opacity: 1.0,
            }]
        } else {
            Vec::new()
        },
        shadows: if parts {
            Vec::new()
        } else {
            let (sin, cos) = YAW.sin_cos();
            vec![Shadow {
                at: v3(0.0, 0.0, 0.0),
                turn: (sin, cos),
                half: (spec.w / 2.0, spec.d / 2.0),
                strength: SHADOW,
            }]
        },
    };
    let mut canvas = Vec::new();
    renderer.render(&frame(true), &mut canvas);
    let case = Layer::cropped(&canvas, (w, h), (ax, ay), false);
    renderer.render(&frame(false), &mut canvas);
    let shadow = Layer::cropped(&canvas, (w, h), (ax, ay), true);
    Sprite { case, shadow }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::item;

    #[test]
    fn a_case_stands_on_its_point_and_fills_its_room() {
        let (spec, art) = item();
        for scale in [1.0, 2.35, 3.07] {
            let s = draw(&Renderer::new(1), &spec, &art, scale, 0.0);
            let (rw, rh) = room(&spec);
            let (rw, rh) = (rw * scale, rh * scale);
            // As wide and as tall as its room, give or take the perspective.
            assert!((s.case.w as f32 - rw).abs() < rw * 0.05 + 2.0, "{} for {rw}", s.case.w);
            assert!((s.case.h as f32 - rh).abs() < rh * 0.05 + 2.0, "{} for {rh}", s.case.h);
            // Centred on its point, standing on it.
            assert!((s.case.dx as f32 + s.case.w as f32 / 2.0).abs() < rw * 0.03 + 2.0);
            assert!(((s.case.dy + s.case.h as i32) as f32).abs() < rh * 0.03 + 2.0);
            assert_eq!(s.case.px.len(), s.case.w * s.case.h * 4);
            // Opaque in the middle, premultiplied everywhere.
            let mid = &s.case.px[(s.case.h / 2 * s.case.w + s.case.w / 2) * 4..][..4];
            assert_eq!(mid[3], 255);
            assert!(s.case.px.chunks(4).all(|p| p[0] <= p[3] && p[1] <= p[3] && p[2] <= p[3]));
        }
    }

    #[test]
    fn the_shadow_lies_around_the_foot_of_the_case() {
        let (spec, art) = item();
        let s = draw(&Renderer::new(1), &spec, &art, 2.0, 0.0);
        assert_eq!(s.shadow.px.len(), s.shadow.w * s.shadow.h);
        assert!(s.shadow.w > s.case.w, "wider than the case");
        assert!(s.shadow.h < s.case.h / 3, "a strip, not a box");
        assert!(s.shadow.dy < 0 && s.shadow.dy + s.shadow.h as i32 > 0, "across the floor line");
        assert!(s.shadow.px.iter().any(|a| *a > 60));
    }
}
