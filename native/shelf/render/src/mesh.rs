//! The mesh of a game case: a rounded, bevelled slab. What each surface looks
//! like is decided per pixel in `shade.rs` from the position on it, so meshes
//! stay tiny.

use std::f32::consts::FRAC_PI_2;

use crate::math::{V3, v3};

/// Which surface a triangle belongs to.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Face {
    Front,
    Back,
    /// Everything between the two flat faces: spine, edges and bevels.
    Side,
}

#[derive(Clone, Copy, Debug)]
pub struct Vertex {
    pub p: V3,
    pub n: V3,
}

#[derive(Clone, Debug, Default)]
pub struct Mesh {
    pub verts: Vec<Vertex>,
    pub tris: Vec<([u16; 3], Face)>,
}

/// A slab centred on the origin in x/y, spanning `z0..z1`.
#[derive(Clone, Copy, Debug)]
pub struct Slab {
    pub w: f32,
    pub h: f32,
    pub z0: f32,
    pub z1: f32,
    /// Corner radius on the spine side (x < 0) and on the opening side.
    pub r_spine: f32,
    pub r_open: f32,
    pub bevel: f32,
}

const BEVEL_STEPS: usize = 3;

pub fn slab(s: Slab) -> Mesh {
    // Outline, counter-clockwise from the +x side: point (at zero inset) and outward normal.
    let (hw, hh) = (s.w / 2.0, s.h / 2.0);
    let corners = [
        (hw, hh, s.r_open, 0.0),
        (-hw, hh, s.r_spine, FRAC_PI_2),
        (-hw, -hh, s.r_spine, 2.0 * FRAC_PI_2),
        (hw, -hh, s.r_open, 3.0 * FRAC_PI_2),
    ];
    let mut outline: Vec<(f32, f32, f32, f32)> = Vec::new();
    for (cx, cy, r, a0) in corners {
        let r = r.max(s.bevel + 0.01);
        let (ox, oy) = (cx - r * cx.signum(), cy - r * cy.signum());
        // A wide corner takes more straight pieces before it looks round.
        let steps = (r.ceil() as usize).clamp(5, 14);
        for i in 0..=steps {
            let a = a0 + FRAC_PI_2 * i as f32 / steps as f32;
            let (sin, cos) = a.sin_cos();
            outline.push((ox + r * cos, oy + r * sin, cos, sin));
        }
    }
    let n = outline.len();

    // Profile from the front face round to the back: inset, z, and normal split.
    let mut rings: Vec<(f32, f32, f32, f32)> = Vec::new();
    for i in 0..=BEVEL_STEPS {
        let (sin, cos) = (FRAC_PI_2 * i as f32 / BEVEL_STEPS as f32).sin_cos();
        rings.push((s.bevel * (1.0 - sin), s.z1 - s.bevel * (1.0 - cos), sin, cos));
    }
    for i in (0..=BEVEL_STEPS).rev() {
        let (sin, cos) = (FRAC_PI_2 * i as f32 / BEVEL_STEPS as f32).sin_cos();
        rings.push((s.bevel * (1.0 - sin), s.z0 + s.bevel * (1.0 - cos), sin, -cos));
    }

    let mut m = Mesh::default();
    for (inset, z, out, along) in &rings {
        for (x, y, nx, ny) in &outline {
            m.verts.push(Vertex {
                p: v3(x - nx * inset, y - ny * inset, *z),
                n: v3(nx * out, ny * out, *along),
            });
        }
    }
    for r in 0..rings.len() - 1 {
        for i in 0..n {
            let j = (i + 1) % n;
            let (a, b) = ((r * n + i) as u16, (r * n + j) as u16);
            let (c, d) = (((r + 1) * n + i) as u16, ((r + 1) * n + j) as u16);
            m.tris.push(([a, c, b], Face::Side));
            m.tris.push(([b, c, d], Face::Side));
        }
    }
    cap(&mut m, 0, n, v3(0.0, 0.0, 1.0), Face::Front);
    cap(&mut m, (rings.len() - 1) * n, n, v3(0.0, 0.0, -1.0), Face::Back);
    m
}

/// Closes ring `start..start+n` with a flat polygon.
fn cap(m: &mut Mesh, start: usize, n: usize, normal: V3, face: Face) {
    let base = m.verts.len();
    for i in 0..n {
        let p = m.verts[start + i].p;
        m.verts.push(Vertex { p, n: normal });
    }
    for i in 1..n - 1 {
        let (a, b, c) = (base as u16, (base + i) as u16, (base + i + 1) as u16);
        m.tris
            .push((if normal.z > 0.0 { [a, b, c] } else { [a, c, b] }, face));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn case() -> Mesh {
        slab(Slab {
            w: 135.0,
            h: 171.0,
            z0: -7.0,
            z1: 7.0,
            r_spine: 1.5,
            r_open: 4.0,
            bevel: 0.8,
        })
    }

    #[test]
    fn stays_inside_its_box_and_reaches_every_side() {
        let m = case();
        let max = |f: fn(&Vertex) -> f32| m.verts.iter().map(f).fold(f32::MIN, f32::max);
        assert!((max(|v| v.p.x) - 67.5).abs() < 1e-3);
        assert!((max(|v| -v.p.x) - 67.5).abs() < 1e-3);
        assert!((max(|v| v.p.y) - 85.5).abs() < 1e-3);
        assert!((max(|v| v.p.z) - 7.0).abs() < 1e-3);
        assert!((max(|v| -v.p.z) - 7.0).abs() < 1e-3);
    }

    #[test]
    fn a_wide_corner_has_more_pieces() {
        let pieces = |r: f32| {
            let m = slab(Slab { w: 118.0, h: 118.0, z0: -3.5, z1: 3.5, r_spine: r, r_open: r, bevel: 0.8 });
            m.tris.iter().filter(|(_, face)| *face == Face::Front).count()
        };
        assert!(pieces(15.0) > pieces(4.0) * 2);
    }

    #[test]
    fn every_triangle_winds_outwards() {
        let m = case();
        for (t, face) in &m.tris {
            let [a, b, c] = t.map(|i| m.verts[i as usize]);
            let (e1, e2) = (b.p - a.p, c.p - a.p);
            let g = v3(
                e1.y * e2.z - e1.z * e2.y,
                e1.z * e2.x - e1.x * e2.z,
                e1.x * e2.y - e1.y * e2.x,
            );
            if g.len() > 1e-6 {
                assert!(g.dot(a.n + b.n + c.n) > 0.0, "{face:?} {t:?}");
            }
        }
    }

    #[test]
    fn is_watertight() {
        use std::collections::HashMap;
        let m = case();
        let key = |i: u16| {
            let p = m.verts[i as usize].p;
            [p.x, p.y, p.z].map(|c| (c * 1000.0).round() as i32)
        };
        let mut edges: HashMap<_, i32> = HashMap::new();
        for (t, _) in &m.tris {
            for (a, b) in [(t[0], t[1]), (t[1], t[2]), (t[2], t[0])] {
                let (a, b) = (key(a), key(b));
                if a != b {
                    *edges.entry((a, b)).or_default() += 1;
                    *edges.entry((b, a)).or_default() -= 1;
                }
            }
        }
        assert!(edges.values().all(|n| *n == 0));
    }
}
