//! The pieces of one transfer-matrix evaluation: Snell's law, the characteristic
//! matrix of a layer, and the boundaries.
//!
//! Where the incident medium absorbs, every medium's cos(theta) follows from one
//! real invariant, Re(n0) sin(theta0). Macleod writes Snell's law and the tilted
//! admittances for a transparent incident medium, so n0 sin(theta0) is real there
//! (5th ed., Eq. 2.85 and Eqs. 10.5-10.7), and Essential Macleod takes the
//! angles of an absorbing incident medium from its real index as well. The
//! incident wave then falls off along the normal only. Carrying the complex
//! index into the invariant would make the amplitude vary along the interface and
//! let energy flow sideways inside lossless layers.

use crate::Polarization;
use crate::arith::{self, Mat2, ONE, Vec2, ZERO};
use num_complex::Complex64;
use std::f64::consts::PI;

/// `|Im delta|` of a layer is held at this value so that cosh and sinh stay
/// finite. Past it the held matrix is the true one divided by
/// `e^(|Im delta| - 50)` to within `e^-100` relative; that factor cancels from r
/// and every admittance, and the caller carries it for t and T. The bound tests
/// `Im delta` whatever k is: a lossless layer past the critical angle carries an
/// evanescent wave with imaginary delta, and a thick one reaches it too.
const MAX_IM_DELTA: f64 = 50.0;

/// sin and cos of the angle of incidence. The cosine is taken directly:
/// `sqrt(1 - sin^2)` keeps none of it near grazing incidence.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Incidence {
    pub sin0: f64,
    pub cos0: f64,
}

impl Incidence {
    pub fn new(angle_deg: f64) -> Incidence {
        let rad = angle_deg * PI / 180.0;
        Incidence {
            sin0: rad.sin(),
            cos0: rad.cos(),
        }
    }
}

/// cos(theta) in medium `nj` for light arriving from `n0` at the real angle `a`.
///
/// With `a0 = Re(n0) sin(theta0)` the real invariant, `cos^2 = 1 - (a0/nj)^2`.
/// Since `n0^2 = a0^2 + (n0 cos(theta0))^2` for a real angle, the same number is
/// `((nj - n0)(nj + n0) + (n0 cos(theta0))^2) / nj^2`. The first form cancels
/// where `(a0/nj)^2` is near 1, and at grazing incidence into a medium of the
/// incident index nothing of `cos^2` survives it. The second cancels where
/// `nj^2 - n0^2` and `(n0 cos(theta0))^2` nearly offset. The second is taken
/// where `|nj^2 - n0^2| + 2 (n0 cos(theta0))^2 < n0^2`, which never holds at
/// normal incidence, so cos(theta) = 1 stays exact there.
pub(crate) fn snell_cos_theta(n0: Complex64, a: Incidence, nj: Complex64) -> Complex64 {
    let nr = n0.re;
    let nc = nr * a.cos0;
    let q = nc * nc;
    // n0^2 - 2 (n0 cos(theta0))^2, positive only past 45 degrees. Since
    // |nj^2 - n0^2| >= ||nj|^2 - n0^2|, a medium far from the incident index
    // fails the test before (nj - n0)(nj + n0) is formed.
    let room = nr * nr - 2.0 * q;
    if room > 0.0 && (nj.norm_sqr() - nr * nr).abs() < room {
        let m = (nj - Complex64::new(nr, 0.0)) * (nj + Complex64::new(nr, 0.0));
        if m.norm_sqr() < room * room {
            return arith::sqrt(arith::div(m + Complex64::new(q, 0.0), nj * nj));
        }
    }
    let sin_j = arith::div(Complex64::new(n0.re, 0.0) * Complex64::new(a.sin0, 0.0), nj);
    arith::sqrt(ONE - sin_j * sin_j)
}

/// cos(theta0) of the incident medium: its own cosine for a transparent medium,
/// otherwise taken from the same real invariant as the layers, so that its tilted
/// admittance is `sqrt(N0^2 - Re(n0)^2 sin^2(theta0))`.
pub(crate) fn incident_cos_theta(n0: Complex64, a: Incidence) -> Complex64 {
    if n0.im != 0.0 {
        return snell_cos_theta(n0, a, n0);
    }
    Complex64::new(a.cos0, 0.0)
}

/// Tilted admittance in units of the free-space admittance: `n cos(theta)` for s,
/// `n / cos(theta)` for p (Macleod 5th ed., Section 9.2).
pub(crate) fn admittance(nj: Complex64, cos_theta: Complex64, pol: Polarization) -> Complex64 {
    match pol {
        Polarization::S => nj * cos_theta,
        Polarization::P => arith::div(nj, cos_theta),
    }
}

/// Phase thickness `delta = (2 pi / lambda) n d cos(theta)` (Macleod 5th ed.,
/// Eq. 9.2) with `Im delta` held to `+-MAX_IM_DELTA`. The second value is
/// `|Im delta| - MAX_IM_DELTA` where the bound held it and 0 elsewhere: the log of
/// the factor the held matrix falls short of the true one by.
pub(crate) fn layer_phase(
    nj: Complex64,
    thickness_nm: f64,
    wavelength_nm: f64,
    cos_theta: Complex64,
) -> (Complex64, f64) {
    let k0 = (2.0 * PI) / wavelength_nm;
    let mut delta = nj * Complex64::new(k0 * thickness_nm, 0.0) * cos_theta;
    let excess = if delta.im.abs() > MAX_IM_DELTA {
        delta.im.abs() - MAX_IM_DELTA
    } else {
        0.0
    };
    delta.im = delta.im.clamp(-MAX_IM_DELTA, MAX_IM_DELTA);
    (delta, excess)
}

/// `[[cos d, -i sin d / eta], [-i eta sin d, cos d]]`. The off-diagonals carry
/// `-i`, the complex conjugate of Macleod's matrix (Eq. 2.111), which goes with
/// the time factor `exp(-i w t)`. Two adjacent layers of one material act as one
/// layer of their summed thickness: matrices of one admittance compose by adding
/// phases.
pub(crate) fn phase_matrix(delta: Complex64, eta: Complex64) -> Mat2 {
    let (cos_d, sin_d) = arith::cos_sin(delta);
    let neg_i = Complex64::new(0.0, -1.0);
    Mat2 {
        a: cos_d,
        b: neg_i * arith::div(sin_d, eta),
        c: neg_i * (eta * sin_d),
        d: cos_d,
    }
}

/// The matrix of a layer and the log of the real factor it was held short by
/// (0 for every layer short of the opaque bound).
pub(crate) fn layer_matrix(
    nj: Complex64,
    thickness_nm: f64,
    wavelength_nm: f64,
    cos_theta: Complex64,
    pol: Polarization,
) -> (Mat2, f64) {
    if at_critical_angle(cos_theta) {
        let generator = critical_generator(nj, (2.0 * PI) / wavelength_nm, pol);
        return (critical_matrix(generator, thickness_nm), 0.0);
    }
    let (delta, excess) = layer_phase(nj, thickness_nm, wavelength_nm, cos_theta);
    (phase_matrix(delta, admittance(nj, cos_theta, pol)), excess)
}

// The critical angle. Where cos(theta) in a medium is exactly zero, delta and the
// s admittance n cos(theta) vanish together and the p admittance n / cos(theta)
// diverges, so `phase_matrix` is 0/0 there. Its limit is finite and linear in the
// thickness: `M = I + d G` with `G = [[0, -iP], [-iS, 0]]`, `P = Q / eta`,
// `S = Q eta`, `Q = d(delta)/dd = (2 pi / lambda) n cos(theta)`. `Q / eta_s` and
// `Q eta_p = (2 pi / lambda) n^2` hold at every angle, and the other two
// products carry cos^2(theta), so (P, S) is `(2 pi / lambda, 0)` for s and
// `(0, (2 pi / lambda) n^2)` for p.

pub(crate) fn at_critical_angle(cos_theta: Complex64) -> bool {
    cos_theta.re == 0.0 && cos_theta.im == 0.0
}

/// The pair `(P, S)` of a medium: `G = [[0, -iP], [-iS, 0]]` is the thickness
/// derivative of its layer matrix at zero phase.
pub(crate) struct Generator {
    pub p: Complex64,
    pub s: Complex64,
}

pub(crate) fn critical_generator(nj: Complex64, k0: f64, pol: Polarization) -> Generator {
    match pol {
        Polarization::S => Generator {
            p: Complex64::new(k0, 0.0),
            s: ZERO,
        },
        Polarization::P => {
            let n2 = nj * nj;
            Generator {
                p: ZERO,
                s: Complex64::new(n2.re * k0, n2.im * k0),
            }
        }
    }
}

/// `I + d G`.
pub(crate) fn critical_matrix(g: Generator, thickness_nm: f64) -> Mat2 {
    let minus_i_d = Complex64::new(0.0, -thickness_nm);
    Mat2 {
        a: ONE,
        b: minus_i_d * g.p,
        c: minus_i_d * g.s,
        d: ONE,
    }
}

/// The substrate closes the product as `[B, C] = M [1, eta_s]` (Macleod 5th ed.,
/// Eq. 2.113). At the substrate's critical angle in p the admittance diverges and
/// r depends only on the direction of `[B, C]`, so the vector becomes `[0, 1]`;
/// t and the transmitted flux then vanish with its first component, and no
/// energy crosses into the substrate.
pub(crate) fn substrate_vector(ns: Complex64, cos_theta_s: Complex64, pol: Polarization) -> Vec2 {
    if pol == Polarization::P && at_critical_angle(cos_theta_s) {
        Vec2 { x: ZERO, y: ONE }
    } else {
        Vec2 {
            x: ONE,
            y: admittance(ns, cos_theta_s, pol),
        }
    }
}

/// `Re(cs conj(bs))`: `Re(eta_s)` for `[1, eta_s]` and 0 for `[0, 1]`.
pub(crate) fn transmitted_flux(s: Vec2) -> f64 {
    (s.y * s.x.conj()).re
}

/// Absorptance of the layers: the net irradiance entering the front surface,
/// `Re(E H*) / 2` there (Macleod 5th ed., Eq. 2.120), less the transmitted, per
/// unit incident irradiance `Re(eta0) |E+|^2 / 2`. With `E = E+ (1 + r)` and
/// `H = eta0 E+ (1 - r)`,
///
/// `A = 1 - R - T + 2 (Im eta0 / Re eta0) Im r`.
///
/// The last term is zero for a transparent incident medium. In an absorbing one
/// the incident and reflected waves interfere in the irradiance (the mixed
/// Poynting vector, Macleod 5th ed., Section 2.13, Eq. 2.163), `R + T + A` differs
/// from 1 by exactly that term, and `1 - R - T` is not the absorptance.
pub(crate) fn layer_absorptance(
    reflectance: f64,
    transmittance: f64,
    eta0: Complex64,
    r: Complex64,
) -> f64 {
    1.0 - reflectance - transmittance + 2.0 * (eta0.im / eta0.re) * r.im
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cosine_at_normal_incidence_is_exactly_one() {
        let a = Incidence::new(0.0);
        let glass = Complex64::new(1.52, 0.0);
        let c = snell_cos_theta(Complex64::new(1.0, 0.0), a, glass);
        assert_eq!(c, Complex64::new(1.0, 0.0));
    }
}
