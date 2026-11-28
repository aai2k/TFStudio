//! The electric field through a stack: `|E|^2` against depth, as a fraction of the
//! incident beam's, split into the component along the layers and the one normal to
//! them. Conventions are those at the top of `lib.rs`.
//!
//! # Method
//!
//! Right-partial field vectors (Macleod 5th ed., chapter 3, Eq. 3.6): `EH[N] = [1,
//! eta_s]` at the substrate and `EH[k] = M_k EH[k+1]` at the end of layer `k`, with
//! the substrate's tangential field normalised to 1. At a depth `z` into layer `k`
//! the field is `M(d - z) EH[k+1]` for the thickness `d - z` that remains. The
//! characteristic matrix carries the tangential components of E and H (Macleod,
//! Admittance Loci: B and C are the normalised total tangential electric and
//! magnetic fields), so `t = 2 eta_0 / (eta_0 B + C)` is a ratio of tangential
//! amplitudes. Normalising by `|t|^2` alone measures the field against the
//! tangential part of the incident beam; for p-polarization that is `|cos theta_0|`
//! of the whole of it, which one more factor removes.
//!
//! The component normal to the layers follows from the tangential magnetic field. For
//! p-polarization H lies along the layers; with `E_full` the whole field in a medium
//! of index `n`, `H = n E_full` in units of the free-space admittance and the normal
//! component is `E_full sin(theta)`, so
//!
//! `E_normal = (sin theta / n) H = (q / n^2) H`,
//!
//! where `q = Re(n_0) sin(theta_0)` is the invariant Snell's law is applied through.
//! The normal component steps across an interface, since n does; the tangential one
//! does not. For s-polarization, and for p at normal incidence, it is zero.
//!
//! At oblique incidence the p-polarized field vector sweeps an ellipse over the
//! optical cycle, and its semi-major axis is the largest field the material sees,
//! which is what intrinsic damage follows (Macleod, Laser Damage). With `a^2 + b^2 =
//! |E_t|^2 + |E_n|^2` and `a^2 - b^2 = |E_t^2 + E_n^2|`,
//!
//! `a^2 = (|E_t|^2 + |E_n|^2 + |E_t^2 + E_n^2|) / 2`.
//!
//! Essential Macleod reports this as the total field. With no normal component the
//! resultant is `|E_t|^2` as it stands, so linearly polarized curves are the
//! component they are made of, to the bit.
//!
//! # Scale
//!
//! A layer past the opaque bound is held short by a real factor (see `layer.rs`); it
//! does not cancel between a sample and `t`, so each sample carries the log of what
//! the layers behind it and the part of its own layer that remains left out, and the
//! sample is scaled by `exp(2 log)`.

use crate::arith::{self, Mat2, ONE, Vec2, ZERO};
use crate::error::{Location, TmmError};
use crate::layer::{Incidence, admittance, incident_cos_theta, layer_matrix, snell_cos_theta};
use crate::stack::{
    Polarization, Stack, check_angle, check_index, check_thickness, check_wavelength,
};
use num_complex::Complex64;

/// A remaining thickness below this is the back interface of the layer.
const BACK_INTERFACE_NM: f64 = 1e-10;

/// The field through a stack at one wavelength, angle and polarization.
#[derive(Clone, Debug, PartialEq)]
pub struct FieldProfile {
    /// Depth from the front of the first layer, in nm, in increasing order. Where two
    /// layers meet, the last sample of the first and the first of the second are
    /// one point.
    pub z_nm: Vec<f64>,
    /// The resultant `|E|^2` as a fraction of the incident `|E|^2` (the semi-major
    /// axis of the ellipse the field traces).
    pub e2: Vec<f64>,
    /// `|E_t|^2`, along the layers.
    pub e2_tangential: Vec<f64>,
    /// `|E_n|^2`, normal to them.
    pub e2_normal: Vec<f64>,
    /// Where each layer begins in nm, and at the end where the last one stops.
    pub layer_bounds_nm: Vec<f64>,
    /// Layers of positive thickness, the ones sampled.
    pub layer_count: usize,
}

/// One sample of the profile, built up as the layers are walked.
struct Sampler {
    polarization: Polarization,
    /// `Re(n_0) sin(theta_0)`.
    invariant: f64,
    /// `|t|^2`, times `|cos theta_0|^2` for p, which puts the field on "incident = 1".
    scale: f64,
    out: FieldProfile,
}

/// `|z|^2` as `re^2 + im^2`.
fn abs2(z: Complex64) -> f64 {
    z.re * z.re + z.im * z.im
}

/// Squared semi-major axis of the ellipse the field vector traces.
fn resultant_e_squared(tangential: Complex64, normal: Complex64) -> f64 {
    let t = abs2(tangential);
    let n = abs2(normal);
    if n == 0.0 {
        return t;
    }
    let sum = tangential * tangential + normal * normal;
    (t + n + sum.re.hypot(sum.im)) / 2.0
}

impl Sampler {
    /// `eh` is `[E, H]` at depth `z`, `index` the index of the medium the sample sits
    /// in (at an interface, the layer the sample belongs to), and `log_scale` the log
    /// of the factor the sample takes on top of `scale`.
    fn push(&mut self, eh: Vec2, index: Complex64, z: f64, log_scale: f64) {
        let normal = match self.polarization {
            Polarization::P => {
                arith::div(Complex64::new(self.invariant, 0.0), index * index) * eh.y
            }
            Polarization::S => ZERO,
        };
        let scale = self.scale * (2.0 * log_scale).exp();
        self.out.z_nm.push(z);
        self.out.e2.push(resultant_e_squared(eh.x, normal) * scale);
        self.out.e2_tangential.push(abs2(eh.x) * scale);
        self.out.e2_normal.push(abs2(normal) * scale);
    }
}

/// A layer of the stack with its angle.
struct FieldLayer {
    index: Complex64,
    thickness_nm: f64,
    cos_theta: Complex64,
}

/// The electric field through `stack`: `points_per_layer` samples (at least 2)
/// across each layer of positive thickness, both faces included, one point to a
/// boundary shared by two layers. A stack with no such layer has one sample, on the
/// substrate's surface.
///
/// `wavelength_nm` and `angle_deg` are as for [`crate::coefficients`]. Every curve is
/// a fraction of the incident `|E|^2`.
pub fn field_profile(
    wavelength_nm: f64,
    angle_deg: f64,
    pol: Polarization,
    stack: &Stack<'_>,
    points_per_layer: usize,
) -> Result<FieldProfile, TmmError> {
    check_wavelength(wavelength_nm)?;
    check_angle(angle_deg)?;
    check_index(stack.incident, Location::Incident)?;
    check_index(stack.substrate, Location::Substrate)?;
    for (i, layer) in stack.layers.iter().enumerate() {
        check_index(layer.index, Location::Layer(i))?;
        check_thickness(layer.thickness_nm, i)?;
    }

    let a = Incidence::new(angle_deg);
    let n0 = stack.incident;
    let cos_theta0 = incident_cos_theta(n0, a);
    let cos_theta_s = snell_cos_theta(n0, a, stack.substrate);
    let eta_s = admittance(stack.substrate, cos_theta_s, pol);
    let eta0 = admittance(n0, cos_theta0, pol);

    // A thickness that is not positive, NaN included, is absent.
    let layers: Vec<FieldLayer> = stack
        .layers
        .iter()
        .filter(|l| l.thickness_nm > 0.0)
        .map(|l| FieldLayer {
            index: l.index,
            thickness_nm: l.thickness_nm,
            cos_theta: snell_cos_theta(n0, a, l.index),
        })
        .collect();
    let count = layers.len();

    // The full matrix gives t. Each layer's matrix is as held, and its log scale is the
    // factor an opaque layer leaves out.
    let held: Vec<(Mat2, f64)> = layers
        .iter()
        .map(|l| layer_matrix(l.index, l.thickness_nm, wavelength_nm, l.cos_theta, pol))
        .collect();
    let full = held
        .iter()
        .fold(Mat2::IDENTITY, |m, (layer, _)| m.mul(*layer));
    let b = full.a + full.b * eta_s;
    let c = full.c + full.d * eta_s;
    let t = arith::div(Complex64::new(2.0, 0.0) * eta0, eta0 * b + c);
    let scale = abs2(t)
        * match pol {
            Polarization::P => abs2(cos_theta0),
            Polarization::S => 1.0,
        };

    // EH[k] is [E, H] at the end of layer k, substrate-normalised; held_from[k] sums
    // the held factors of layers k.. so EH[k] is short by exp(held_from[k]) and t, from
    // the full product, too large by exp(held_from[0]).
    let mut eh = vec![Vec2 { x: ONE, y: eta_s }; count + 1];
    let mut held_from = vec![0.0; count + 1];
    for k in (0..count).rev() {
        eh[k] = held[k].0.apply(eh[k + 1]);
        held_from[k] = held_from[k + 1] + held[k].1;
    }

    let mut bounds = vec![0.0];
    for l in &layers {
        bounds.push(bounds[bounds.len() - 1] + l.thickness_nm);
    }

    let mut sampler = Sampler {
        polarization: pol,
        invariant: n0.re * a.sin0,
        scale,
        out: FieldProfile {
            z_nm: Vec::new(),
            e2: Vec::new(),
            e2_tangential: Vec::new(),
            e2_normal: Vec::new(),
            layer_bounds_nm: bounds.clone(),
            layer_count: count,
        },
    };
    let points = points_per_layer.max(2);
    for (k, layer) in layers.iter().enumerate() {
        let back = eh[k + 1];
        let back_log_scale = held_from[k + 1] - held_from[0];
        for p in 0..=points {
            // The first sample of a layer after the first is the previous layer's last.
            if p == 0 && k > 0 {
                continue;
            }
            let into = (p as f64 / points as f64) * layer.thickness_nm;
            let remaining = layer.thickness_nm - into;
            let (field, log_scale) = if remaining < BACK_INTERFACE_NM {
                (back, back_log_scale)
            } else {
                let (m, excess) =
                    layer_matrix(layer.index, remaining, wavelength_nm, layer.cos_theta, pol);
                (m.apply(back), back_log_scale + excess)
            };
            sampler.push(field, layer.index, bounds[k] + into, log_scale);
        }
    }
    // No layer of positive thickness: one sample on the bare substrate surface.
    if count == 0 {
        sampler.push(eh[0], stack.substrate, 0.0, 0.0);
    }
    Ok(sampler.out)
}
