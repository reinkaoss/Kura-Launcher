//! Just enough linear algebra for a shelf of boxes. World units are millimetres,
//! Y is up and the camera looks down -Z.

use std::ops::{Add, Mul, Neg, Sub};

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct V3 {
    pub x: f32,
    pub y: f32,
    pub z: f32,
}

pub const fn v3(x: f32, y: f32, z: f32) -> V3 {
    V3 { x, y, z }
}

impl V3 {
    pub const ZERO: V3 = v3(0.0, 0.0, 0.0);

    #[inline]
    pub fn dot(self, o: V3) -> f32 {
        self.x * o.x + self.y * o.y + self.z * o.z
    }
    #[inline]
    pub fn len(self) -> f32 {
        self.dot(self).sqrt()
    }
    #[inline]
    pub fn norm(self) -> V3 {
        self * (1.0 / self.len().max(1e-9))
    }
    #[inline]
    pub fn mul_el(self, o: V3) -> V3 {
        v3(self.x * o.x, self.y * o.y, self.z * o.z)
    }
    #[inline]
    pub fn lerp(self, o: V3, t: f32) -> V3 {
        self + (o - self) * t
    }
}

impl Add for V3 {
    type Output = V3;
    #[inline]
    fn add(self, o: V3) -> V3 {
        v3(self.x + o.x, self.y + o.y, self.z + o.z)
    }
}
impl Sub for V3 {
    type Output = V3;
    #[inline]
    fn sub(self, o: V3) -> V3 {
        v3(self.x - o.x, self.y - o.y, self.z - o.z)
    }
}
impl Mul<f32> for V3 {
    type Output = V3;
    #[inline]
    fn mul(self, k: f32) -> V3 {
        v3(self.x * k, self.y * k, self.z * k)
    }
}
impl Neg for V3 {
    type Output = V3;
    #[inline]
    fn neg(self) -> V3 {
        v3(-self.x, -self.y, -self.z)
    }
}

/// Affine transform: three basis columns plus a translation.
#[derive(Clone, Copy, Debug)]
pub struct Xf {
    pub x: V3,
    pub y: V3,
    pub z: V3,
    pub t: V3,
}

impl Xf {
    pub const IDENTITY: Xf = Xf {
        x: v3(1.0, 0.0, 0.0),
        y: v3(0.0, 1.0, 0.0),
        z: v3(0.0, 0.0, 1.0),
        t: V3::ZERO,
    };

    pub fn translate(t: V3) -> Xf {
        Xf { t, ..Xf::IDENTITY }
    }
    pub fn scale(k: f32) -> Xf {
        Xf {
            x: v3(k, 0.0, 0.0),
            y: v3(0.0, k, 0.0),
            z: v3(0.0, 0.0, k),
            t: V3::ZERO,
        }
    }
    /// Rotation about Y (yaw): positive turns the front towards +X.
    pub fn rot_y(a: f32) -> Xf {
        let (s, c) = a.sin_cos();
        Xf {
            x: v3(c, 0.0, -s),
            y: v3(0.0, 1.0, 0.0),
            z: v3(s, 0.0, c),
            t: V3::ZERO,
        }
    }
    /// Rotation about X (pitch): positive tips the top towards the viewer.
    pub fn rot_x(a: f32) -> Xf {
        let (s, c) = a.sin_cos();
        Xf {
            x: v3(1.0, 0.0, 0.0),
            y: v3(0.0, c, s),
            z: v3(0.0, -s, c),
            t: V3::ZERO,
        }
    }
    pub fn rot_z(a: f32) -> Xf {
        let (s, c) = a.sin_cos();
        Xf {
            x: v3(c, s, 0.0),
            y: v3(-s, c, 0.0),
            z: v3(0.0, 0.0, 1.0),
            t: V3::ZERO,
        }
    }
    /// `self` applied after `inner`.
    pub fn then(self, inner: Xf) -> Xf {
        Xf {
            x: self.dir(inner.x),
            y: self.dir(inner.y),
            z: self.dir(inner.z),
            t: self.point(inner.t),
        }
    }
    #[inline]
    pub fn point(&self, p: V3) -> V3 {
        self.dir(p) + self.t
    }
    #[inline]
    pub fn dir(&self, d: V3) -> V3 {
        self.x * d.x + self.y * d.y + self.z * d.z
    }
    /// The same transform reflected in the floor (y = 0).
    pub fn mirrored(self) -> Xf {
        let m = |v: V3| v3(v.x, -v.y, v.z);
        Xf {
            x: m(self.x),
            y: m(self.y),
            z: m(self.z),
            t: m(self.t),
        }
    }
}

#[inline]
pub fn clamp01(x: f32) -> f32 {
    x.clamp(0.0, 1.0)
}

#[inline]
pub fn smoothstep(a: f32, b: f32, x: f32) -> f32 {
    let t = clamp01((x - a) / (b - a));
    t * t * (3.0 - 2.0 * t)
}

#[inline]
pub fn mix(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(a: V3, b: V3) {
        assert!((a - b).len() < 1e-4, "{a:?} != {b:?}");
    }

    #[test]
    fn yaw_turns_the_front_towards_positive_x() {
        close(
            Xf::rot_y(std::f32::consts::FRAC_PI_2).dir(v3(0.0, 0.0, 1.0)),
            v3(1.0, 0.0, 0.0),
        );
    }

    #[test]
    fn composition_applies_the_inner_transform_first() {
        let m = Xf::translate(v3(10.0, 0.0, 0.0)).then(Xf::scale(2.0));
        close(m.point(v3(1.0, 1.0, 0.0)), v3(12.0, 2.0, 0.0));
    }

    #[test]
    fn mirroring_flips_height_only() {
        close(
            Xf::translate(v3(1.0, 2.0, 3.0)).mirrored().point(V3::ZERO),
            v3(1.0, -2.0, 3.0),
        );
    }
}
