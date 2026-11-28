//! Exact derivatives of R, T and A with respect to the layer thicknesses: the
//! Jacobian, the Hessian, and the needle scan, the derivative of inserting a thin
//! layer at any depth. See the conventions at the top of `lib.rs`.
//!
//! # Method
//!
//! The stack is split at every layer, the pre and post form of Sullivan and
//! Dobrowolski, Appl. Opt. 35, 5484 (1996), Eqs. (3)-(6):
//!
//! - `Pre[j] = M_0 ... M_(j-1)`, a 2x2 matrix;
//! - `Post[j] = M_j ... M_(N-1) [1, eta_s]`, a 2-vector, so `[B, C] = Post[0]`
//!   (`[0, 1]` in place of `[1, eta_s]` at the substrate's critical angle in p).
//!
//! With `den = eta0 B + C`, `r = (eta0 B - C) / den` and `t = 2 eta0 / den`
//! (Macleod 5th ed., Eqs. 2.123-2.125), every derivative of `[B, C]` is a prefix
//! times a derivative matrix times a suffix, and the chain rule gives
//!
//! ```text
//! dr = 2 eta0 (c u - b w),   dt = -t (eta0 u + w)
//! dR = 2 Re(conj(r) dr),     dT = Tfac 2 Re(conj(t) dt)
//! dA = -(dR + dT) + (2 Im eta0 / Re eta0) Im dr
//! ```
//!
//! where `(u, w) = d[B, C] / den`, `b = B / den`, `c = C / den` and
//! `Tfac = Re(eta_s) / Re(eta0)`. A layer's matrix is
//! `M = [[cos d, -i sin d / eta], [-i eta sin d, cos d]]` with `d = (2 pi / lambda)
//! n h cos(theta)`, so with `Q = dd/dh` its thickness derivative is
//! `Q [[-sin d, -i cos d / eta], [-i eta cos d, -sin d]]`, and at `d = 0` that is
//! the generator `[[0, -iQ/eta], [-iQ eta, 0]]` of a needle (Tikhonravov,
//! Trubetskov and DeBell, Appl. Opt. 35, 5493 (1996)). The second derivative of a
//! layer matrix is `Q^2 [[-cos d, i sin d / eta], [i eta sin d, -cos d]]`
//! (Tikhonov, Tikhonravov and Trubetskov, Comp. Maths. Math. Phys. 33, 1339
//! (1993), for the use of second derivatives).
//!
//! # Scale
//!
//! Through opaque or evanescent layers `Pre` and `Post` grow without bound, and
//! past 1e77 a division by `den^2` forms `|den|^4` and overflows. Each is held as
//! a mantissa times `2^e` with the integer `e` kept alongside. A power of two
//! scales a double exactly, and every derivative is one prefix times one suffix
//! divided by `den`, so the exponents cancel and leave no trace in the result.
//!
//! A layer of thickness 0 has a derivative (a layer grows from it); a thickness
//! that is negative or NaN is absent and has a zero one. This differs from
//! [`crate::coefficients`], where zero thickness is absent as well.

use crate::Polarization;
use crate::arith::{self, Mat2, ONE, Vec2, ZERO};
use crate::error::{Location, TmmError};
use crate::layer::{
    Generator, Incidence, admittance, at_critical_angle, critical_generator, critical_matrix,
    incident_cos_theta, layer_absorptance, layer_phase, phase_matrix, snell_cos_theta,
    substrate_vector, transmitted_flux,
};
use crate::spectrum::{GridStack, PolarizedSpectrum, validate_grid};
use crate::stack::{Rta, Stack, check_angle, check_index, check_thickness, check_wavelength};
use num_complex::Complex64;
use std::f64::consts::PI;

/// A product is scaled by a power of two once its largest component passes 2^64.
const BINARY_RESCALE_LIMIT: f64 = 18_446_744_073_709_551_616.0;

/// `2^exponent`, exact, down to the smallest subnormal.
pub(crate) fn pow2(exponent: i32) -> f64 {
    if exponent > 1023 {
        f64::INFINITY
    } else if exponent >= -1022 {
        f64::from_bits(((exponent + 1023) as u64) << 52)
    } else if exponent >= -1074 {
        f64::from_bits(1_u64 << (exponent + 1074))
    } else {
        0.0
    }
}

/// Divides the values in place by a power of two when the largest part passes
/// 2^64, and returns that power's exponent (0 when nothing was done).
fn rescale_binary(values: &mut [&mut Complex64]) -> i32 {
    let mut largest = 0.0_f64;
    for v in values.iter() {
        largest = largest.max(v.re.abs()).max(v.im.abs());
    }
    if largest <= BINARY_RESCALE_LIMIT || largest.is_nan() || largest == f64::INFINITY {
        return 0;
    }
    // The unbiased exponent of a normal double, which is floor(log2(largest)).
    let exponent = ((largest.to_bits() >> 52) & 0x7ff) as i32 - 1023;
    let factor = pow2(-exponent);
    for v in values.iter_mut() {
        v.re *= factor;
        v.im *= factor;
    }
    exponent
}

fn rescale_matrix(m: &mut Mat2) -> i32 {
    rescale_binary(&mut [&mut m.a, &mut m.b, &mut m.c, &mut m.d])
}

fn rescale_vector(v: &mut Vec2) -> i32 {
    rescale_binary(&mut [&mut v.x, &mut v.y])
}

/// `-i z`.
fn times_minus_i(z: Complex64) -> Complex64 {
    Complex64::new(z.im, -z.re)
}

/// `i z`.
fn times_i(z: Complex64) -> Complex64 {
    Complex64::new(-z.im, z.re)
}

/// The derivative of R, T and A with respect to one parameter.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RtaDerivative {
    pub d_reflectance: f64,
    pub d_transmittance: f64,
    pub d_absorptance: f64,
}

/// One layer as the derivative kernels use it.
struct DerivativeLayer {
    /// Thickness in nm, 0 for an absent layer.
    thickness_nm: f64,
    cos_theta: Complex64,
    /// Phase thickness with `|Im|` held at the bound; see `layer_phase`.
    delta: Complex64,
    excess: f64,
    eta: Complex64,
    critical: bool,
    /// `Q = d(delta)/dh`, the generator pair `P = Q / eta`, `S = Q eta`, and the
    /// layer's matrix.
    q: Complex64,
    p: Complex64,
    s: Complex64,
    matrix: Mat2,
    index: Complex64,
}

impl DerivativeLayer {
    /// The matrix of `thickness_nm` of this layer, whose phase over it is `delta`.
    fn part_matrix(&self, delta: Complex64, thickness_nm: f64) -> Mat2 {
        if self.critical {
            critical_matrix(
                Generator {
                    p: self.p,
                    s: self.s,
                },
                thickness_nm,
            )
        } else {
            phase_matrix(delta, self.eta)
        }
    }

    /// `dM/dh`, taken of the matrix in the product (`delta` and `Q` as held).
    fn matrix_derivative(&self) -> Mat2 {
        let cos_d = arith::cos(self.delta);
        let sin_d = arith::sin(self.delta);
        let diagonal = -(self.q * sin_d);
        Mat2 {
            a: diagonal,
            b: times_minus_i(self.p * cos_d),
            c: times_minus_i(self.s * cos_d),
            d: diagonal,
        }
    }

    /// `d^2 M / dh^2`.
    fn matrix_second_derivative(&self) -> Mat2 {
        let cos_d = arith::cos(self.delta);
        let sin_d = arith::sin(self.delta);
        let q2 = self.q * self.q;
        let diagonal = -(q2 * cos_d);
        Mat2 {
            a: diagonal,
            b: times_i((self.q * self.p) * sin_d),
            c: times_i((self.q * self.s) * sin_d),
            d: diagonal,
        }
    }
}

/// The generator pair `(P, S) = (Q / eta, Q eta)` of a medium at `cos_theta`,
/// finite at the critical angle where it takes its limit.
fn generator(
    index: Complex64,
    cos_theta: Complex64,
    q: Complex64,
    k0: f64,
    pol: Polarization,
) -> Generator {
    if at_critical_angle(cos_theta) {
        return critical_generator(index, k0, pol);
    }
    let eta = admittance(index, cos_theta, pol);
    Generator {
        p: arith::div(q, eta),
        s: q * eta,
    }
}

/// What every kernel shares at one wavelength, angle and polarization.
struct DerivativeStack {
    wavelength_nm: f64,
    pol: Polarization,
    n0: Complex64,
    incidence: Incidence,
    k0: f64,
    eta0: Complex64,
    substrate: Vec2,
    layers: Vec<DerivativeLayer>,
    pre: Vec<Mat2>,
    pre_exp: Vec<i32>,
    post: Vec<Vec2>,
    post_exp: Vec<i32>,
    /// What the layers held at the phase bound leave out of the product, for t.
    log_scale: f64,
}

impl DerivativeStack {
    fn new(
        wavelength_nm: f64,
        angle_deg: f64,
        pol: Polarization,
        n0: Complex64,
        ns: Complex64,
        layers: impl Iterator<Item = (Complex64, f64)>,
    ) -> DerivativeStack {
        let incidence = Incidence::new(angle_deg);
        let eta0 = admittance(n0, incident_cos_theta(n0, incidence), pol);
        let substrate = substrate_vector(ns, snell_cos_theta(n0, incidence, ns), pol);
        let k0 = (2.0 * PI) / wavelength_nm;

        let layers: Vec<DerivativeLayer> = layers
            .map(|(index, thickness)| {
                derivative_layer(index, thickness, n0, incidence, k0, wavelength_nm, pol)
            })
            .collect();
        let n = layers.len();
        let log_scale = layers.iter().map(|l| l.excess).sum();

        let mut pre = Vec::with_capacity(n + 1);
        let mut pre_exp = Vec::with_capacity(n + 1);
        pre.push(Mat2::IDENTITY);
        pre_exp.push(0);
        for j in 0..n {
            let mut next = pre[j].mul(layers[j].matrix);
            let exponent = pre_exp[j] + rescale_matrix(&mut next);
            pre.push(next);
            pre_exp.push(exponent);
        }

        let mut post = vec![substrate; n + 1];
        let mut post_exp = vec![0; n + 1];
        for j in (0..n).rev() {
            let mut value = layers[j].matrix.apply(post[j + 1]);
            post_exp[j] = post_exp[j + 1] + rescale_vector(&mut value);
            post[j] = value;
        }

        DerivativeStack {
            wavelength_nm,
            pol,
            n0,
            incidence,
            k0,
            eta0,
            substrate,
            layers,
            pre,
            pre_exp,
            post,
            post_exp,
            log_scale,
        }
    }

    fn len(&self) -> usize {
        self.layers.len()
    }
}

fn derivative_layer(
    index: Complex64,
    thickness_nm: f64,
    n0: Complex64,
    incidence: Incidence,
    k0: f64,
    wavelength_nm: f64,
    pol: Polarization,
) -> DerivativeLayer {
    // Not a number >= 0: the layer is left out, identity matrix, zero derivative.
    let present = thickness_nm >= 0.0;
    let thickness = if present { thickness_nm } else { 0.0 };
    let cos_theta = snell_cos_theta(n0, incidence, index);
    let (delta, excess) = layer_phase(index, thickness, wavelength_nm, cos_theta);
    let eta = admittance(index, cos_theta, pol);
    // Q = d(delta)/dh = (2 pi / lambda) n cos(theta). Past the phase bound the
    // layer is the held matrix times e^excess, and together they move with h as
    // the true matrix does: Q in full, with the held delta in the sines and
    // cosines, is their derivative to within e^-100 relative.
    let q = if present {
        index * Complex64::new(k0, 0.0) * cos_theta
    } else {
        ZERO
    };
    let critical = at_critical_angle(cos_theta);
    let Generator { p, s } = if present {
        generator(index, cos_theta, q, k0, pol)
    } else {
        Generator { p: ZERO, s: ZERO }
    };
    let mut layer = DerivativeLayer {
        thickness_nm: thickness,
        cos_theta,
        delta,
        excess,
        eta,
        critical,
        q,
        p,
        s,
        matrix: Mat2::IDENTITY,
        index,
    };
    layer.matrix = layer.part_matrix(delta, thickness);
    layer
}

/// R, T and A of the whole stack from `[B, C] = Post[0]`, with the pieces the
/// chain rule needs.
struct Response {
    rta: Rta,
    r: Complex64,
    /// The true t: the exponent of `[B, C]` and the log scale of the held layers
    /// are applied.
    t: Complex64,
    tfac: f64,
    eta0: Complex64,
    inverse_den: Complex64,
    /// `2 Im eta0 / Re eta0`, the weight of `Im r` in the absorptance.
    g: f64,
    b: Complex64,
    c: Complex64,
    exponent: i32,
}

fn response(stack: &DerivativeStack) -> Response {
    let bc = stack.post[0];
    let eta0 = stack.eta0;
    let den = eta0 * bc.x + bc.y;
    let inverse_den = arith::div(ONE, den);
    let r = arith::div(eta0 * bc.x - bc.y, den);
    let exponent = stack.post_exp[0];
    let mut t = arith::div(Complex64::new(2.0, 0.0) * eta0, den) * stack.substrate.x;
    t *= pow2(-exponent);
    if stack.log_scale > 0.0 {
        t *= (-stack.log_scale).exp();
    }
    let tfac = transmitted_flux(stack.substrate) / eta0.re;
    let reflectance = r.norm_sqr();
    let mut transmittance = tfac * t.norm_sqr();
    if transmittance < 0.0 {
        transmittance = 0.0;
    }
    let mut absorptance = layer_absorptance(reflectance, transmittance, eta0, r);
    if absorptance < 0.0 {
        absorptance = 0.0;
    }
    Response {
        rta: Rta {
            reflectance,
            transmittance,
            absorptance,
        },
        r,
        t,
        tfac,
        eta0,
        inverse_den,
        g: 2.0 * (eta0.im / eta0.re),
        b: bc.x * inverse_den,
        c: bc.y * inverse_den,
        exponent,
    }
}

impl Response {
    /// A derivative of `[B, C]`, a mantissa vector with its exponent, divided by
    /// `den`: `(u, w) = (dB / den, dC / den)`, free of every scale.
    fn per_den(&self, v: Vec2, exponent: i32) -> (Complex64, Complex64) {
        let scale = pow2(exponent - self.exponent);
        (
            (v.x * self.inverse_den) * scale,
            (v.y * self.inverse_den) * scale,
        )
    }

    /// dR, dT and dA from `(u, w) = d[B, C] / den`.
    fn derivative(&self, (u, w): (Complex64, Complex64)) -> RtaDerivative {
        let dr = Complex64::new(2.0, 0.0) * self.eta0 * (self.c * u - self.b * w);
        let d_r = 2.0 * (self.r.conj() * dr).re;
        let dt = -(self.t * (self.eta0 * u + w));
        let d_t = self.tfac * 2.0 * (self.t.conj() * dt).re;
        RtaDerivative {
            d_reflectance: d_r,
            d_transmittance: d_t,
            d_absorptance: -(d_r + d_t) + self.g * dr.im,
        }
    }

    /// d2R, d2T and d2A from the first derivatives `(ui, wi)`, `(uj, wj)` and the
    /// mixed partial `(U, W)`, each a derivative of `[B, C]` divided by `den`.
    /// With `g_k = eta0 u_k + w_k` and `G = eta0 U + W`:
    /// `d2r = 2 eta0 (wi uj + c U - ui wj - b W) - 2 dr_j g_i`,
    /// `d2t = -t G + 2 t g_i g_j`.
    fn second_derivative(
        &self,
        (ui, wi): (Complex64, Complex64),
        (uj, wj): (Complex64, Complex64),
        (u2, w2): (Complex64, Complex64),
    ) -> (f64, f64, f64) {
        let two_eta0 = Complex64::new(2.0, 0.0) * self.eta0;
        let dr_i = two_eta0 * (self.c * ui - self.b * wi);
        let dr_j = two_eta0 * (self.c * uj - self.b * wj);
        let g_i = self.eta0 * ui + wi;
        let g_j = self.eta0 * uj + wj;
        let inner = (wi * uj + self.c * u2) - (ui * wj + self.b * w2);
        let d2r = two_eta0 * inner - (Complex64::new(2.0, 0.0) * dr_j) * g_i;
        let d2_r = 2.0 * ((dr_i.conj() * dr_j).re + (self.r.conj() * d2r).re);
        let dt_i = -(self.t * g_i);
        let dt_j = -(self.t * g_j);
        let big_g = self.eta0 * u2 + w2;
        let d2t = -(self.t * big_g) + (Complex64::new(2.0, 0.0) * self.t) * (g_i * g_j);
        let d2_t = self.tfac * 2.0 * ((dt_i.conj() * dt_j).re + (self.t.conj() * d2t).re);
        (d2_r, d2_t, -(d2_r + d2_t) + self.g * d2r.im)
    }
}

// ── Thickness Jacobian ───────────────────────────────────────────────────────

/// R, T and A and their derivatives with respect to every layer's thickness at
/// one wavelength, angle and polarization. A derivative is per nm of thickness.
#[derive(Clone, Debug, PartialEq)]
pub struct Jacobian {
    pub rta: Rta,
    /// One entry per layer, from the incident side.
    pub d_reflectance: Vec<f64>,
    pub d_transmittance: Vec<f64>,
    pub d_absorptance: Vec<f64>,
}

fn check_point(wavelength_nm: f64, angle_deg: f64, stack: &Stack<'_>) -> Result<(), TmmError> {
    check_wavelength(wavelength_nm)?;
    check_angle(angle_deg)?;
    check_index(stack.incident, Location::Incident)?;
    check_index(stack.substrate, Location::Substrate)?;
    for (i, layer) in stack.layers.iter().enumerate() {
        check_index(layer.index, Location::Layer(i))?;
        check_thickness(layer.thickness_nm, i)?;
    }
    Ok(())
}

fn point_stack(
    wavelength_nm: f64,
    angle_deg: f64,
    pol: Polarization,
    stack: &Stack<'_>,
) -> DerivativeStack {
    DerivativeStack::new(
        wavelength_nm,
        angle_deg,
        pol,
        stack.incident,
        stack.substrate,
        stack.layers.iter().map(|l| (l.index, l.thickness_nm)),
    )
}

fn jacobian_of(stack: &DerivativeStack) -> Jacobian {
    let n = stack.len();
    let response = response(stack);
    let mut out = Jacobian {
        rta: response.rta,
        d_reflectance: Vec::with_capacity(n),
        d_transmittance: Vec::with_capacity(n),
        d_absorptance: Vec::with_capacity(n),
    };
    for k in 0..n {
        let v = stack.pre[k].apply(stack.layers[k].matrix_derivative().apply(stack.post[k + 1]));
        let d = response.derivative(response.per_den(v, stack.pre_exp[k] + stack.post_exp[k + 1]));
        out.d_reflectance.push(d.d_reflectance);
        out.d_transmittance.push(d.d_transmittance);
        out.d_absorptance.push(d.d_absorptance);
    }
    out
}

/// R, T, A and their exact first derivatives with respect to every layer's
/// thickness, from one set of prefix and suffix products (Sullivan and
/// Dobrowolski 1996) in place of the `2 N` evaluations of central differences.
///
/// Every layer takes part as given, so the derivative indices match the layer
/// list. A layer of zero thickness has a derivative; a negative or NaN one is
/// absent and has zero.
pub fn thickness_jacobian(
    wavelength_nm: f64,
    angle_deg: f64,
    polarization: Polarization,
    stack: &Stack<'_>,
) -> Result<Jacobian, TmmError> {
    check_point(wavelength_nm, angle_deg, stack)?;
    Ok(jacobian_of(&point_stack(
        wavelength_nm,
        angle_deg,
        polarization,
        stack,
    )))
}

// ── Thickness Hessian ────────────────────────────────────────────────────────

/// The Jacobian and the second derivatives of R, T and A with respect to every
/// pair of thicknesses.
#[derive(Clone, Debug, PartialEq)]
pub struct Hessian {
    pub jacobian: Jacobian,
    /// `N x N` symmetric matrices, row-major: the value for layers `i` and `j` is
    /// at `i * N + j`.
    pub d2_reflectance: Vec<f64>,
    pub d2_transmittance: Vec<f64>,
    pub d2_absorptance: Vec<f64>,
}

fn hessian_of(stack: &DerivativeStack) -> Hessian {
    let n = stack.len();
    let response = response(stack);
    let layer_derivative: Vec<Mat2> = stack.layers.iter().map(|l| l.matrix_derivative()).collect();
    // v[k] = dM_k Post[k+1], with the exponent of Post[k+1]; first[k] = d[B, C] / den.
    let mut v = Vec::with_capacity(n);
    let mut first = Vec::with_capacity(n);
    let mut jacobian = Jacobian {
        rta: response.rta,
        d_reflectance: Vec::with_capacity(n),
        d_transmittance: Vec::with_capacity(n),
        d_absorptance: Vec::with_capacity(n),
    };
    for k in 0..n {
        let vk = layer_derivative[k].apply(stack.post[k + 1]);
        let fk = response.per_den(
            stack.pre[k].apply(vk),
            stack.pre_exp[k] + stack.post_exp[k + 1],
        );
        let d = response.derivative(fk);
        jacobian.d_reflectance.push(d.d_reflectance);
        jacobian.d_transmittance.push(d.d_transmittance);
        jacobian.d_absorptance.push(d.d_absorptance);
        v.push(vk);
        first.push(fk);
    }

    let mut d2_r = vec![0.0; n * n];
    let mut d2_t = vec![0.0; n * n];
    let mut d2_a = vec![0.0; n * n];
    for i in 0..n {
        // Pre[i] dM_i, used for every j > i.
        let left = stack.pre[i].mul(layer_derivative[i]);
        // M_(i+1) ... M_(j-1) with its own exponent, empty at j = i + 1.
        let mut middle = Mat2::IDENTITY;
        let mut middle_exp = 0;
        for j in i..n {
            let second = if j == i {
                response.per_den(
                    stack.pre[i].apply(
                        stack.layers[i]
                            .matrix_second_derivative()
                            .apply(stack.post[i + 1]),
                    ),
                    stack.pre_exp[i] + stack.post_exp[i + 1],
                )
            } else {
                // d2[B, C] / dh_i dh_j = (Pre[i] dM_i) (M_(i+1) ... M_(j-1)) (dM_j Post[j+1])
                response.per_den(
                    left.apply(middle.apply(v[j])),
                    stack.pre_exp[i] + middle_exp + stack.post_exp[j + 1],
                )
            };
            let (a, b, c) = response.second_derivative(first[i], first[j], second);
            for at in [i * n + j, j * n + i] {
                d2_r[at] = a;
                d2_t[at] = b;
                d2_a[at] = c;
            }
            if j > i {
                middle = middle.mul(stack.layers[j].matrix);
                middle_exp += rescale_matrix(&mut middle);
            }
        }
    }
    Hessian {
        jacobian,
        d2_reflectance: d2_r,
        d2_transmittance: d2_t,
        d2_absorptance: d2_a,
    }
}

/// R, T, A and their exact first and second derivatives with respect to every
/// layer's thickness, the second-order extension of [`thickness_jacobian`]
/// (cost `O(N^2)` small-matrix products).
pub fn thickness_hessian(
    wavelength_nm: f64,
    angle_deg: f64,
    polarization: Polarization,
    stack: &Stack<'_>,
) -> Result<Hessian, TmmError> {
    check_point(wavelength_nm, angle_deg, stack)?;
    Ok(hessian_of(&point_stack(
        wavelength_nm,
        angle_deg,
        polarization,
        stack,
    )))
}

// ── Needle scan ──────────────────────────────────────────────────────────────

/// The derivative of R, T and A with respect to the thickness of a thin layer
/// inserted in a stack: the `d -> 0` limit of Sullivan's numerical needle, which
/// is Tikhonravov's analytic P-function.
#[derive(Clone, Debug, PartialEq)]
pub struct NeedleScan {
    pub rta: Rta,
    /// `gaps[pos][candidate]`: a needle at the gap before layer `pos`, `pos` from
    /// 0 (in front of the first layer) to `N` (after the last).
    pub gaps: Vec<Vec<RtaDerivative>>,
    /// `intra[layer][fraction][candidate]`: a needle inside `layer`, at the
    /// fraction of its thickness from the incident side, as asked.
    pub intra: Vec<Vec<Vec<RtaDerivative>>>,
}

fn needle_scan_of(
    stack: &DerivativeStack,
    candidates: &[Complex64],
    fractions: &[f64],
) -> NeedleScan {
    let n = stack.len();
    let response = response(stack);

    // The needle's derivative matrix is the generator of its material.
    let generators: Vec<Mat2> = candidates
        .iter()
        .map(|&index| {
            let cos_theta = snell_cos_theta(stack.n0, stack.incidence, index);
            let q = index * Complex64::new(stack.k0, 0.0) * cos_theta;
            let g = generator(index, cos_theta, q, stack.k0, stack.pol);
            Mat2 {
                a: ZERO,
                b: times_minus_i(g.p),
                c: times_minus_i(g.s),
                d: ZERO,
            }
        })
        .collect();

    // A needle between a prefix and a suffix. `factor` corrects the pair where it
    // straddles a layer held at the phase bound.
    let insert =
        |pre: Mat2, post: Vec2, exponent: i32, factor: Option<f64>| -> Vec<RtaDerivative> {
            generators
                .iter()
                .map(|generator| {
                    let mut v = pre.apply(generator.apply(post));
                    if let Some(factor) = factor {
                        v = Vec2 {
                            x: v.x * factor,
                            y: v.y * factor,
                        };
                    }
                    response.derivative(response.per_den(v, exponent))
                })
                .collect()
        };

    let gaps = (0..=n)
        .map(|pos| {
            insert(
                stack.pre[pos],
                stack.post[pos],
                stack.pre_exp[pos] + stack.post_exp[pos],
                None,
            )
        })
        .collect();

    let mut intra = Vec::with_capacity(if fractions.is_empty() { 0 } else { n });
    if !fractions.is_empty() {
        for k in 0..n {
            let host = &stack.layers[k];
            let exponent = stack.pre_exp[k] + stack.post_exp[k + 1];
            let row = fractions
                .iter()
                .map(|&fraction| {
                    let front_thickness = fraction * host.thickness_nm;
                    let (front, front_excess) = layer_phase(
                        host.index,
                        front_thickness,
                        stack.wavelength_nm,
                        host.cos_theta,
                    );
                    let pre_in = stack.pre[k].mul(host.part_matrix(front, front_thickness));
                    let back_thickness = (1.0 - fraction) * host.thickness_nm;
                    if host.excess == 0.0 {
                        // The halves multiply to the host's own matrix, so the
                        // needle sits in the stack R and T came from.
                        let post_in = host
                            .part_matrix(host.delta - front, back_thickness)
                            .apply(stack.post[k + 1]);
                        return insert(pre_in, post_in, exponent, None);
                    }
                    // Past the bound each half is held on its own. The halves times
                    // e^(front.excess + back.excess) are the true host, and the
                    // product carries the host as its held matrix, the true one
                    // over e^host.excess, so the pair takes the ratio: between
                    // e^-50 and 1. The field at the needle's depth is then the
                    // true one.
                    let (back, back_excess) = layer_phase(
                        host.index,
                        back_thickness,
                        stack.wavelength_nm,
                        host.cos_theta,
                    );
                    let post_in = host
                        .part_matrix(back, back_thickness)
                        .apply(stack.post[k + 1]);
                    let factor = (front_excess + back_excess - host.excess).exp();
                    insert(pre_in, post_in, exponent, Some(factor))
                })
                .collect();
            intra.push(row);
        }
    }

    NeedleScan {
        rta: response.rta,
        gaps,
        intra,
    }
}

/// The needle scan at one wavelength, angle and polarization: the derivative of
/// R, T and A with respect to the thickness of a layer of each candidate index
/// inserted at every gap of the stack and, for each of `fractions`, inside every
/// layer. `fractions` are from the incident side of the layer, 0 to 1.
///
/// A needle of a layer's own material at either face of it, or inside it, is that
/// layer made thicker, so the scan and [`thickness_jacobian`] agree there. A
/// needle of the host's material inside it cancels exactly.
pub fn needle_scan(
    wavelength_nm: f64,
    angle_deg: f64,
    polarization: Polarization,
    stack: &Stack<'_>,
    candidates: &[Complex64],
    fractions: &[f64],
) -> Result<NeedleScan, TmmError> {
    check_point(wavelength_nm, angle_deg, stack)?;
    check_candidates(candidates, fractions)?;
    Ok(needle_scan_of(
        &point_stack(wavelength_nm, angle_deg, polarization, stack),
        candidates,
        fractions,
    ))
}

fn check_candidates(candidates: &[Complex64], fractions: &[f64]) -> Result<(), TmmError> {
    for (i, &index) in candidates.iter().enumerate() {
        check_index(index, Location::Candidate(i))?;
    }
    for &fraction in fractions {
        if !fraction.is_finite() {
            return Err(TmmError::InvalidFraction(fraction));
        }
    }
    Ok(())
}

// ── Over a wavelength grid ───────────────────────────────────────────────────

/// R, T and A and the thickness Jacobian at every wavelength of a grid, for one
/// polarization.
#[derive(Clone, Debug, PartialEq)]
pub struct JacobianSpectrum {
    pub rta: PolarizedSpectrum,
    pub n_layers: usize,
    /// Wavelength-major: the value for wavelength `i` and layer `k` is at
    /// `i * n_layers + k`.
    pub d_reflectance: Vec<f64>,
    pub d_transmittance: Vec<f64>,
    pub d_absorptance: Vec<f64>,
}

/// The Hessian at every wavelength of a grid, for one polarization.
#[derive(Clone, Debug, PartialEq)]
pub struct HessianSpectrum {
    pub jacobian: JacobianSpectrum,
    /// The value for wavelength `i` and layers `j`, `k` is at
    /// `(i * n_layers + j) * n_layers + k`.
    pub d2_reflectance: Vec<f64>,
    pub d2_transmittance: Vec<f64>,
    pub d2_absorptance: Vec<f64>,
}

fn grid_point<'a>(
    wavelengths_nm: &'a [f64],
    angles_deg: &'a [f64],
    stack: &'a GridStack,
    pol: Polarization,
    i: usize,
) -> DerivativeStack {
    let angle_deg = if angles_deg.len() > 1 {
        angles_deg[i]
    } else {
        angles_deg[0]
    };
    DerivativeStack::new(
        wavelengths_nm[i],
        angle_deg,
        pol,
        stack.incident[i],
        stack.substrate[i],
        stack.layers.iter().map(|l| (l.index[i], l.thickness_nm)),
    )
}

fn push_jacobian(out: &mut JacobianSpectrum, j: &Jacobian) {
    out.rta.reflectance.push(j.rta.reflectance);
    out.rta.transmittance.push(j.rta.transmittance);
    out.rta.absorptance.push(j.rta.absorptance);
    out.d_reflectance.extend_from_slice(&j.d_reflectance);
    out.d_transmittance.extend_from_slice(&j.d_transmittance);
    out.d_absorptance.extend_from_slice(&j.d_absorptance);
}

fn empty_jacobian_spectrum(n_wavelengths: usize, n_layers: usize) -> JacobianSpectrum {
    JacobianSpectrum {
        rta: PolarizedSpectrum {
            reflectance: Vec::with_capacity(n_wavelengths),
            transmittance: Vec::with_capacity(n_wavelengths),
            absorptance: Vec::with_capacity(n_wavelengths),
        },
        n_layers,
        d_reflectance: Vec::with_capacity(n_wavelengths * n_layers),
        d_transmittance: Vec::with_capacity(n_wavelengths * n_layers),
        d_absorptance: Vec::with_capacity(n_wavelengths * n_layers),
    }
}

/// The thickness Jacobian at every wavelength of `wavelengths_nm`, for one
/// polarization. `angles_deg` holds one angle for the whole grid or one per
/// wavelength, as in [`crate::spectrum`].
pub fn jacobian_spectrum(
    wavelengths_nm: &[f64],
    angles_deg: &[f64],
    stack: &GridStack,
    polarization: Polarization,
) -> Result<JacobianSpectrum, TmmError> {
    validate_grid(wavelengths_nm, angles_deg, stack)?;
    let mut out = empty_jacobian_spectrum(wavelengths_nm.len(), stack.layers.len());
    for i in 0..wavelengths_nm.len() {
        let point = grid_point(wavelengths_nm, angles_deg, stack, polarization, i);
        push_jacobian(&mut out, &jacobian_of(&point));
    }
    Ok(out)
}

/// The thickness Hessian at every wavelength of `wavelengths_nm`, for one
/// polarization.
pub fn hessian_spectrum(
    wavelengths_nm: &[f64],
    angles_deg: &[f64],
    stack: &GridStack,
    polarization: Polarization,
) -> Result<HessianSpectrum, TmmError> {
    validate_grid(wavelengths_nm, angles_deg, stack)?;
    let n = stack.layers.len();
    let mut out = HessianSpectrum {
        jacobian: empty_jacobian_spectrum(wavelengths_nm.len(), n),
        d2_reflectance: Vec::with_capacity(wavelengths_nm.len() * n * n),
        d2_transmittance: Vec::with_capacity(wavelengths_nm.len() * n * n),
        d2_absorptance: Vec::with_capacity(wavelengths_nm.len() * n * n),
    };
    for i in 0..wavelengths_nm.len() {
        let point = grid_point(wavelengths_nm, angles_deg, stack, polarization, i);
        let h = hessian_of(&point);
        push_jacobian(&mut out.jacobian, &h.jacobian);
        out.d2_reflectance.extend_from_slice(&h.d2_reflectance);
        out.d2_transmittance.extend_from_slice(&h.d2_transmittance);
        out.d2_absorptance.extend_from_slice(&h.d2_absorptance);
    }
    Ok(out)
}

/// The needle scan at every wavelength of `wavelengths_nm`, for one polarization.
/// `candidate_indices[c][i]` is the index of candidate `c` at wavelength `i`;
/// `fractions` are the same at every wavelength.
pub fn needle_scan_spectrum(
    wavelengths_nm: &[f64],
    angles_deg: &[f64],
    stack: &GridStack,
    polarization: Polarization,
    candidate_indices: &[Vec<Complex64>],
    fractions: &[f64],
) -> Result<Vec<NeedleScan>, TmmError> {
    validate_grid(wavelengths_nm, angles_deg, stack)?;
    for (c, candidate) in candidate_indices.iter().enumerate() {
        if candidate.len() != wavelengths_nm.len() {
            return Err(TmmError::GridLength {
                what: "candidate index",
                expected: wavelengths_nm.len(),
                found: candidate.len(),
            });
        }
        for &index in candidate {
            check_index(index, Location::Candidate(c))?;
        }
    }
    check_candidates(&[], fractions)?;
    Ok((0..wavelengths_nm.len())
        .map(|i| {
            let point = grid_point(wavelengths_nm, angles_deg, stack, polarization, i);
            let candidates: Vec<Complex64> = candidate_indices.iter().map(|c| c[i]).collect();
            needle_scan_of(&point, &candidates, fractions)
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Layer;

    const AIR: Complex64 = Complex64::new(1.0, 0.0);
    const GLASS: Complex64 = Complex64::new(1.52, 0.0);
    const HIGH: Complex64 = Complex64::new(2.35, 0.0005);
    const LOW: Complex64 = Complex64::new(1.46, 0.0);

    fn layer(index: Complex64, thickness_nm: f64) -> Layer {
        Layer {
            index,
            thickness_nm,
        }
    }

    fn stack(layers: &[Layer]) -> Stack<'_> {
        Stack {
            incident: AIR,
            substrate: GLASS,
            layers,
        }
    }

    #[test]
    fn pow2_is_exact_through_the_subnormals() {
        assert_eq!(pow2(0), 1.0);
        assert_eq!(pow2(10), 1024.0);
        assert_eq!(pow2(-3), 0.125);
        assert_eq!(pow2(1023), 2.0_f64.powi(1023));
        assert_eq!(pow2(1024), f64::INFINITY);
        assert_eq!(pow2(-1022), f64::MIN_POSITIVE);
        assert_eq!(pow2(-1074), f64::from_bits(1));
        assert_eq!(pow2(-1075), 0.0);
    }

    #[test]
    fn a_matrix_is_scaled_by_the_power_of_two_below_its_largest_part() {
        let mut m = Mat2::IDENTITY;
        m.b = Complex64::new(0.0, 3.0 * 2.0_f64.powi(70));
        let exponent = rescale_matrix(&mut m);
        assert_eq!(exponent, 71);
        assert_eq!(m.b, Complex64::new(0.0, 3.0 / 2.0));
        assert_eq!(m.a, Complex64::new(pow2(-71), 0.0));
        // Below the limit nothing moves.
        let mut small = Mat2::IDENTITY;
        small.c = Complex64::new(2.0_f64.powi(60), 0.0);
        assert_eq!(rescale_matrix(&mut small), 0);
        assert_eq!(small.c, Complex64::new(2.0_f64.powi(60), 0.0));
    }

    #[test]
    fn a_layer_of_zero_thickness_keeps_its_derivative_and_an_absent_one_has_none() {
        let layers = [layer(HIGH, 110.0), layer(LOW, 0.0), layer(HIGH, 88.0)];
        let jac = thickness_jacobian(550.0, 30.0, Polarization::S, &stack(&layers)).unwrap();
        // Zero thickness is what a layer grows from: its derivative is the needle's.
        let scan = needle_scan(550.0, 30.0, Polarization::S, &stack(&layers), &[LOW], &[]).unwrap();
        for gap in [1, 2] {
            assert_eq!(scan.gaps[gap][0].d_reflectance, jac.d_reflectance[1]);
            assert_eq!(scan.gaps[gap][0].d_transmittance, jac.d_transmittance[1]);
        }
        assert!(jac.d_reflectance[1] != 0.0);

        for absent in [-25.0, f64::NAN] {
            let layers = [layer(HIGH, 110.0), layer(LOW, absent), layer(HIGH, 88.0)];
            let jac = thickness_jacobian(550.0, 30.0, Polarization::S, &stack(&layers)).unwrap();
            assert_eq!(jac.d_reflectance[1], 0.0);
            assert_eq!(jac.d_transmittance[1], 0.0);
            assert_eq!(jac.d_absorptance[1], 0.0);
            // The others are those of the stack without it.
            let without = [layer(HIGH, 110.0), layer(HIGH, 88.0)];
            let bare = thickness_jacobian(550.0, 30.0, Polarization::S, &stack(&without)).unwrap();
            assert_eq!(jac.rta, bare.rta);
            assert_eq!(jac.d_reflectance[0], bare.d_reflectance[0]);
            assert_eq!(jac.d_reflectance[2], bare.d_reflectance[1]);
        }
    }

    #[test]
    fn the_hessian_is_symmetric_and_carries_the_jacobian() {
        let layers = [layer(HIGH, 110.0), layer(LOW, 95.0), layer(HIGH, 60.0)];
        let h = thickness_hessian(550.0, 40.0, Polarization::P, &stack(&layers)).unwrap();
        let jac = thickness_jacobian(550.0, 40.0, Polarization::P, &stack(&layers)).unwrap();
        assert_eq!(h.jacobian, jac);
        let n = layers.len();
        for i in 0..n {
            for j in 0..n {
                assert_eq!(h.d2_reflectance[i * n + j], h.d2_reflectance[j * n + i]);
                assert_eq!(h.d2_transmittance[i * n + j], h.d2_transmittance[j * n + i]);
                assert_eq!(h.d2_absorptance[i * n + j], h.d2_absorptance[j * n + i]);
            }
        }
    }

    #[test]
    fn a_stack_with_no_layers_has_no_derivatives() {
        let j = thickness_jacobian(550.0, 0.0, Polarization::S, &stack(&[])).unwrap();
        assert!(j.d_reflectance.is_empty());
        let scan = needle_scan(550.0, 0.0, Polarization::S, &stack(&[]), &[HIGH], &[0.5]).unwrap();
        // One gap, in front of nothing, and no layer to split.
        assert_eq!(scan.gaps.len(), 1);
        assert!(scan.intra.is_empty());
    }

    #[test]
    fn bad_input_is_refused_with_its_place() {
        let layers = [layer(HIGH, 110.0)];
        let nan = Complex64::new(f64::NAN, 0.0);
        let s = Polarization::S;
        assert_eq!(
            thickness_jacobian(0.0, 0.0, s, &stack(&layers)),
            Err(TmmError::InvalidWavelength(0.0))
        );
        assert_eq!(
            thickness_hessian(550.0, f64::NAN, s, &stack(&layers))
                .unwrap_err()
                .to_string(),
            "angle of incidence must be finite, got NaN degrees"
        );
        let bad = [layer(nan, 110.0)];
        assert_eq!(
            thickness_jacobian(550.0, 0.0, s, &stack(&bad)),
            Err(TmmError::InvalidIndex(Location::Layer(0)))
        );
        let infinite = [layer(HIGH, f64::INFINITY)];
        assert_eq!(
            thickness_jacobian(550.0, 0.0, s, &stack(&infinite)),
            Err(TmmError::InvalidThickness(0))
        );
        assert_eq!(
            needle_scan(550.0, 0.0, s, &stack(&layers), &[LOW, nan], &[]),
            Err(TmmError::InvalidIndex(Location::Candidate(1)))
        );
        assert_eq!(
            needle_scan(550.0, 0.0, s, &stack(&layers), &[LOW], &[f64::INFINITY]),
            Err(TmmError::InvalidFraction(f64::INFINITY))
        );
    }

    #[test]
    fn grid_calls_check_their_lists() {
        let grid = GridStack {
            incident: vec![AIR; 3],
            substrate: vec![GLASS; 3],
            layers: vec![crate::GridLayer {
                index: vec![HIGH; 3],
                thickness_nm: 100.0,
            }],
        };
        let wavelengths = [500.0, 550.0, 600.0];
        assert!(matches!(
            jacobian_spectrum(&wavelengths, &[0.0, 10.0], &grid, Polarization::S),
            Err(TmmError::GridLength { what: "angles", .. })
        ));
        assert!(matches!(
            needle_scan_spectrum(
                &wavelengths,
                &[0.0],
                &grid,
                Polarization::S,
                &[vec![LOW; 2]],
                &[]
            ),
            Err(TmmError::GridLength {
                what: "candidate index",
                expected: 3,
                found: 2
            })
        ));
        let j = jacobian_spectrum(&wavelengths, &[0.0], &grid, Polarization::S).unwrap();
        assert_eq!(j.d_reflectance.len(), 3);
        assert_eq!(j.n_layers, 1);
        // Each wavelength is the one-wavelength call.
        for (i, &lambda) in wavelengths.iter().enumerate() {
            let layers = [layer(HIGH, 100.0)];
            let one = thickness_jacobian(lambda, 0.0, Polarization::S, &stack(&layers)).unwrap();
            assert_eq!(j.d_reflectance[i], one.d_reflectance[0]);
            assert_eq!(j.rta.reflectance[i], one.rta.reflectance);
        }
    }
}
