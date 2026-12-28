//! What a case looks like, per pixel: printed insert under a glossy sleeve,
//! tinted plastic, and card.

use std::sync::Arc;

use crate::format::{CaseSpec, Kind};
use crate::math::{V3, Xf, clamp01, mix, smoothstep, v3};
use crate::mesh::Face;
use crate::texture::Texture;

/// The printed parts of one case.
#[derive(Clone, Debug)]
pub struct Art {
    pub front: Arc<Texture>,
    pub spine: Arc<Texture>,
    pub back: Arc<Texture>,
}

const ROOM: usize = 96;

/// Room light: a tint taken from the focused game, so the whole shelf sits in its
/// colours, and a small map of what glossy surfaces reflect.
#[derive(Clone, Debug)]
pub struct Light {
    pub tint: V3,
    map: Vec<V3>,
}

impl Light {
    pub fn new(tint: V3) -> Light {
        let mut map = Vec::with_capacity(ROOM * ROOM);
        for j in 0..ROOM {
            for i in 0..ROOM {
                let at = |k: usize| k as f32 / (ROOM - 1) as f32 * 2.0 - 1.0;
                map.push(room(unfold(at(i), at(j)), tint));
            }
        }
        Light { tint, map }
    }

    #[inline]
    fn reflected(&self, r: V3) -> V3 {
        let (u, v) = fold(r);
        let to = |c: f32| ((c * 0.5 + 0.5) * (ROOM - 1) as f32).clamp(0.0, (ROOM - 1) as f32 - 0.001);
        let (x, y) = (to(u), to(v));
        let (i, j) = (x as usize, y as usize);
        let (fx, fy) = (x - i as f32, y - j as f32);
        let m = |i: usize, j: usize| self.map[j * ROOM + i];
        m(i, j)
            .lerp(m(i + 1, j), fx)
            .lerp(m(i, j + 1).lerp(m(i + 1, j + 1), fx), fy)
    }
}

/// Octahedral mapping between directions and the unit square; +Z in the middle.
#[inline]
fn fold(r: V3) -> (f32, f32) {
    let k = 1.0 / (r.x.abs() + r.y.abs() + r.z.abs()).max(1e-6);
    let (x, y) = (r.x * k, r.y * k);
    if r.z >= 0.0 {
        (x, y)
    } else {
        (
            (1.0 - y.abs()).copysign(x),
            (1.0 - x.abs()).copysign(y),
        )
    }
}

fn unfold(u: f32, v: f32) -> V3 {
    let z = 1.0 - u.abs() - v.abs();
    if z >= 0.0 {
        v3(u, v, z).norm()
    } else {
        v3((1.0 - v.abs()).copysign(u), (1.0 - u.abs()).copysign(v), z).norm()
    }
}

pub struct Surface<'a> {
    pub spec: &'a CaseSpec,
    pub art: &'a Art,
    pub xf: Xf,
    /// Brightness; games away from the focus are dimmed.
    pub level: f32,
    /// Extra rim light on the case in focus.
    pub glow: f32,
}

const KEY: V3 = v3(-0.342, 0.588, 0.733);

/// The studio the glossy surfaces reflect: a dark room, one tall softbox on the
/// left, one wide one above and a faint strip on the right.
fn room(r: V3, tint: V3) -> V3 {
    let up = r.y * 0.5 + 0.5;
    let base = mix(0.015, 0.22, up * up);
    let ambient = v3(base, base, base).lerp(tint * (0.35 + up), 0.45);
    if r.z < 0.05 {
        return ambient;
    }
    let (a, b) = (r.x / r.z, r.y / r.z);
    let band = |x: f32, lo: f32, hi: f32, soft: f32| {
        smoothstep(lo - soft, lo + soft, x) * (1.0 - smoothstep(hi - soft, hi + soft, x))
    };
    let tall = band(a, -2.3, -1.12, 0.16) * band(b, -0.9, 2.2, 0.5) * 1.2;
    let wide = band(b, 1.0, 1.9, 0.3) * band(a, -1.6, 1.8, 0.5) * 2.6;
    let strip = band(a, 0.98, 1.18, 0.07) * band(b, -1.2, 1.6, 0.5) * 2.0;
    let s = tall + wide + strip;
    ambient + v3(s, s, s * 1.03)
}

#[inline]
fn fresnel(f0: f32, nv: f32) -> f32 {
    let m = 1.0 - clamp01(nv);
    let m2 = m * m;
    f0 + (1.0 - f0) * m2 * m2 * m
}

#[inline]
fn reflect(v: V3, n: V3) -> V3 {
    n * (2.0 * n.dot(v)) - v
}

/// Normal and diffuse light of a part's two flat faces, worked out once per frame.
#[derive(Clone, Copy, Debug)]
pub struct Flat {
    front: (V3, V3),
    back: (V3, V3),
}

/// Pixel footprint on the part, in millimetres.
#[derive(Clone, Copy)]
pub struct Footprint {
    pub dx: V3,
    pub dy: V3,
}

struct Rect2 {
    x0: f32,
    y0: f32,
    x1: f32,
    y1: f32,
}

impl Rect2 {
    /// Antialiased coverage of the rectangle at a point, `px` wide edges.
    #[inline]
    fn cover(&self, x: f32, y: f32, px: f32) -> f32 {
        let d = (x - self.x0)
            .min(self.x1 - x)
            .min(y - self.y0)
            .min(self.y1 - y);
        clamp01(d / px + 0.5)
    }
}

/// A line of half-width `w` at `x = at`, antialiased.
#[inline]
fn line(x: f32, at: f32, w: f32, px: f32) -> f32 {
    clamp01((w - (x - at).abs()) / px + 0.5)
}

impl Surface<'_> {
    /// `p`/`n` are on the part in its own space, `eye` is the camera in world space.
    /// Returns linear light.
    #[allow(clippy::too_many_arguments)]
    #[inline]
    pub fn shade(
        &self,
        face: Face,
        p: V3,
        n: V3,
        fp: Footprint,
        eye: V3,
        light: &Light,
        flat: &Flat,
    ) -> V3 {
        let world = self.xf.point(p);
        let (nw, lit) = match face {
            Face::Front => flat.front,
            Face::Back => flat.back,
            Face::Side => {
                let nw = self.xf.dir(n).norm();
                (nw, self.diffuse(nw, light))
            }
        };
        let view = (eye - world).norm();
        let px = fp.dx.len().max(fp.dy.len()).max(1e-3);
        let c = match self.spec.kind {
            Kind::Keep => self.keep(face, p, n, nw, lit, view, fp, px, light),
            Kind::Carton => self.carton(face, p, nw, lit, view, fp, px, light),
        };
        // Darker towards the shelf the case stands on.
        let ground = mix(0.62, 1.0, smoothstep(-2.0, 26.0, world.y.abs()));
        if self.glow <= 0.0 {
            return c * (ground * self.level);
        }
        let rim = (1.0 - clamp01(nw.dot(view))).powi(3) * self.glow * 0.35;
        (c * ground + v3(rim, rim, rim)) * self.level
    }

    pub fn flat(&self, light: &Light) -> Flat {
        let side = |z: f32| {
            let nw = self.xf.dir(v3(0.0, 0.0, z)).norm();
            (nw, self.diffuse(nw, light))
        };
        Flat {
            front: side(1.0),
            back: side(-1.0),
        }
    }

    #[inline]
    fn diffuse(&self, nw: V3, light: &Light) -> V3 {
        let key = clamp01(nw.dot(KEY)) * 0.72;
        let sky = 0.40 + 0.12 * nw.y;
        v3(1.0, 1.0, 1.0) * (sky + key) + light.tint * 0.10
    }

    /// `(u, v)` steps for a panel of `w`×`h` mm where u runs along `ax` and v runs down.
    #[inline]
    fn steps(&self, fp: Footprint, ax: V3, w: f32, h: f32) -> ((f32, f32), (f32, f32)) {
        (
            (fp.dx.dot(ax) / w, -fp.dx.y / h),
            (fp.dy.dot(ax) / w, -fp.dy.y / h),
        )
    }

    #[inline]
    fn print(&self, tex: &Texture, u: f32, v: f32, s: ((f32, f32), (f32, f32))) -> V3 {
        tex.sample(u, v, s.0, s.1)
    }

    #[allow(clippy::too_many_arguments)]
    fn keep(
        &self,
        face: Face,
        p: V3,
        n: V3,
        nw: V3,
        lit: V3,
        view: V3,
        fp: Footprint,
        px: f32,
        light: &Light,
    ) -> V3 {
        let s = self.spec;
        let (hw, hh, hd) = (s.w / 2.0, s.h / 2.0, s.d / 2.0);
        let nv = nw.dot(view);
        let mut inside = 0.0;
        let mut art = V3::ZERO;
        let mut groove = 0.0;
        match face {
            Face::Front | Face::Back => {
                let r = Rect2 {
                    x0: -hw + s.hinge,
                    x1: hw - s.lip,
                    y0: -hh + s.lip,
                    y1: hh - s.lip,
                };
                inside = r.cover(p.x, p.y, px);
                // The moulded frame around the sleeve, and the hinge crease.
                let outer = Rect2 {
                    x0: r.x0 - 0.5,
                    x1: r.x1 + 0.5,
                    y0: r.y0 - 0.5,
                    y1: r.y1 + 0.5,
                };
                groove = outer.cover(p.x, p.y, px) * (1.0 - inside) * 0.6;
                if inside > 0.0 {
                    let (w, h) = (r.x1 - r.x0, r.y1 - r.y0);
                    let v = (r.y1 - p.y) / h;
                    art = if face == Face::Front {
                        let u = (p.x - r.x0) / w;
                        self.print(&self.art.front, u, v, self.steps(fp, v3(1.0, 0.0, 0.0), w, h))
                    } else {
                        let u = (r.x1 - p.x) / w;
                        self.print(&self.art.back, u, v, self.steps(fp, v3(-1.0, 0.0, 0.0), w, h))
                    };
                    art = art * (1.0 - 0.35 * line(p.x, -hw + s.hinge + 3.2, 0.22, px));
                }
            }
            Face::Side => {
                if n.x < -0.8 {
                    let r = Rect2 {
                        x0: -hd + s.bevel,
                        x1: hd - s.bevel,
                        y0: -hh + s.lip,
                        y1: hh - s.lip,
                    };
                    inside = r.cover(p.z, p.y, px);
                    if inside > 0.0 {
                        let (w, h) = (r.x1 - r.x0, r.y1 - r.y0);
                        art = self.print(
                            &self.art.spine,
                            (p.z - r.x0) / w,
                            (r.y1 - p.y) / h,
                            self.steps(fp, v3(0.0, 0.0, 1.0), w, h),
                        );
                    }
                } else {
                    // Where the two halves meet, and the thumb notch on the opening edge.
                    groove = line(p.z, 0.0, 0.32, px) * 0.85;
                    if n.x > 0.8 && p.y.abs() < 11.0 {
                        groove = groove.max(smoothstep(2.6, 1.8, p.z.abs()) * 0.55);
                    }
                }
            }
        }

        let r = reflect(view, nw);
        let gloss = light.reflected(r) * fresnel(0.045, nv);
        // Tinted, slightly see-through plastic: brighter where light passes through the edges.
        let edge = (1.0 - clamp01(nv)).powi(2);
        let through = s.plastic * (0.35 * edge + 0.10);
        let plastic = (s.plastic.mul_el(lit) * 0.85 + through) * (1.0 - groove) + gloss * 1.2;
        if inside <= 0.0 {
            return plastic;
        }
        let printed = art.mul_el(lit) + gloss;
        plastic.lerp(printed, inside)
    }

    #[allow(clippy::too_many_arguments)]
    fn carton(
        &self,
        face: Face,
        p: V3,
        nw: V3,
        lit: V3,
        view: V3,
        fp: Footprint,
        px: f32,
        light: &Light,
    ) -> V3 {
        let s = self.spec;
        let (hw, hh, hd) = (s.w / 2.0, s.h / 2.0, s.d / 2.0);
        let v = (hh - p.y) / s.h;
        let art = match face {
            Face::Front => self.print(
                &self.art.front,
                (p.x + hw) / s.w,
                v,
                self.steps(fp, v3(1.0, 0.0, 0.0), s.w, s.h),
            ),
            Face::Back => self.print(
                &self.art.back,
                (hw - p.x) / s.w,
                v,
                self.steps(fp, v3(-1.0, 0.0, 0.0), s.w, s.h),
            ),
            // The folds along the front and back show the same print.
            Face::Side if p.z.abs() > hd - s.bevel * 1.1 => {
                let (tex, dir) = if p.z > 0.0 {
                    (&self.art.front, 1.0)
                } else {
                    (&self.art.back, -1.0)
                };
                self.print(
                    tex,
                    (p.x * dir + hw) / s.w,
                    v,
                    self.steps(fp, v3(dir, 0.0, 0.0), s.w, s.h),
                )
            }
            // The spine panel runs all the way round, like the printed sides of a box.
            Face::Side if hw - p.x.abs() < hh - p.y.abs() => {
                let dir = -p.x.signum();
                self.print(
                    &self.art.spine,
                    (p.z * dir + hd) / s.d,
                    v,
                    self.steps(fp, v3(0.0, 0.0, dir), s.d, s.h),
                )
            }
            Face::Side => {
                let steps = (
                    (fp.dx.z / s.d, fp.dx.x / s.w),
                    (fp.dy.z / s.d, fp.dy.x / s.w),
                );
                let flap = line(p.z, hd * 0.55, 0.18, px) * 0.5;
                // Below the title, or its letters would show there.
                let c = self.print(&self.art.spine, (p.z + hd) / s.d, 0.985, steps);
                return self.card(c * (1.0 - flap), nw, lit, view, light);
            }
        };
        // Worn, lighter paper along the folds.
        let fold = match face {
            Face::Side => 0.0,
            _ => {
                let d = (hw - p.x.abs()).min(hh - p.y.abs());
                smoothstep(1.1, 0.2, d) * 0.10
            }
        };
        self.card(art + v3(fold, fold, fold), nw, lit, view, light)
    }

    fn card(&self, art: V3, nw: V3, lit: V3, view: V3, light: &Light) -> V3 {
        let nv = nw.dot(view);
        let sheen = light.reflected(reflect(view, nw)) * (fresnel(0.03, nv) * 0.45);
        art.mul_el(lit) + sheen
    }
}
