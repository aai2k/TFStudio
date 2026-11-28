//! Phase, group delay, group delay dispersion and third-order dispersion of r and
//! t, and their thickness derivatives. See the conventions at the top of `lib.rs`.
//!
//! # Method
//!
//! The characteristic matrix is evaluated in third-order Taylor arithmetic
//! ([`Jet`]) with angular frequency as the variable, so r and t come out with
//! their first three frequency derivatives attached. The reported quantities are
//! imaginary parts of logarithmic derivatives of the coefficient `c`:
//!
//! ```text
//! GD  = Im(c'/c)
//! GDD = Im(c''/c - (c'/c)^2)
//! TOD = Im(c'''/c - 3 c' c''/c^2 + 2 (c'/c)^3)
//! ```
//!
//! No phase is unwrapped and no wavelength is differenced, so a value at one
//! wavelength does not depend on any neighbour. Birge and Kaertner, "Analysis of
//! the effects of dispersion on the phase of ultrashort pulses", Appl. Opt. 45,
//! 1478 (2006).
//!
//! The time factor is `exp(-i w t)`, so `c` here is the complex conjugate of
//! Macleod's coefficient and each reported order equals the derivative of the
//! phase of Macleod's, GD = -d(phase)/dw (5th ed., Eq. 11.17).
//!
//! # Units
//!
//! The caller picks the unit of angular frequency by choosing `omega`. GD comes
//! back in its reciprocal, GDD in its square and TOD in its cube. The default
//! `omega = 2 pi c / lambda` in rad/fs, with `c` = [`C_NM_PER_FS`], gives fs, fs^2
//! and fs^3. The index of every medium is a jet `[n, dn/dw, (d2n/dw2)/2,
//! (d3n/dw3)/6]` in that same unit; this crate owns no material model.
//!
//! # Opaque stacks
//!
//! A layer whose `|Im delta|` passes 50 is held at the bound, and the log of the
//! real factor it falls short by is kept for `|t|` ([`CoefficientJets::
//! transmission_log_scale`]); it cancels from r and from every phase. The matrix
//! product is divided by its largest order-0 component past 1e100, and the
//! thickness Jacobian holds its prefix and suffix products as a mantissa and a
//! power of two, as the derivative kernels do.

use crate::Polarization;
use crate::derivatives::pow2;
use crate::error::{Location, TmmError};
use crate::jet::Jet;
use crate::stack::{check_angle, check_thickness, check_wavelength};
use num_complex::Complex64;
use std::f64::consts::PI;

/// Speed of light in vacuum in nm/fs. With wavelengths in nm it makes the time
/// unit fs.
pub const C_NM_PER_FS: f64 = 299.792458;

/// A matrix product is divided by its largest order-0 component past this.
const MATRIX_RESCALE_THRESHOLD: f64 = 1e100;
/// A prefix or suffix product is divided by a power of two past this.
const BINARY_RESCALE_LIMIT: f64 = 18_446_744_073_709_551_616.0;
/// `|Im delta|` of a layer is held at this value; see the module notes.
const MAX_IMAGINARY_PHASE: f64 = 50.0;

/// Angular frequency in rad/fs of a vacuum wavelength in nm.
pub fn omega_from_wavelength_nm(wavelength_nm: f64) -> f64 {
    2.0 * PI * C_NM_PER_FS / wavelength_nm
}

/// One layer: its index as a jet in angular frequency and its thickness. A
/// thickness that is not positive, NaN included, leaves the layer out; the
/// Jacobian keeps a slot for it ([`phase_thickness_jacobian`]).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct JetLayer {
    pub index: Jet,
    pub thickness_nm: f64,
}

/// A stack at one wavelength with every index a jet in angular frequency.
#[derive(Clone, Debug, PartialEq)]
pub struct JetStack {
    pub incident: Jet,
    pub substrate: Jet,
    /// From the incident side toward the substrate.
    pub layers: Vec<JetLayer>,
    /// The sine of the angle of incidence as a jet. Give it when the stack is
    /// embedded in a dispersive medium and the angle held fixed is the external
    /// one, so the angle inside disperses; `None` takes the constant
    /// `sin(angle)` of the call.
    pub incident_sine: Option<Jet>,
}

/// r and t as jets, with what the evaluation held back.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CoefficientJets {
    pub reflection: Jet,
    /// Too large by `exp(transmission_log_scale)` where a layer passed the opaque
    /// bound, so t keeps its phase and every derivative of it however far `|t|`
    /// falls: the true `|t|` is `|transmission| exp(-transmission_log_scale)`.
    pub transmission: Jet,
    pub transmission_log_scale: f64,
    pub incident_eta: Jet,
    pub substrate_eta: Jet,
}

/// The phase quantities of one coefficient at one wavelength.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Phase {
    /// `-atan2(Im c, Re c)`, Macleod's phase of the coefficient, in radians.
    pub phase_rad: f64,
    pub phase_deg: f64,
    /// Group delay, in the reciprocal of the unit of `omega`.
    pub gd: f64,
    /// Group delay dispersion, in the square of that reciprocal.
    pub gdd: f64,
    /// Third-order dispersion, in its cube.
    pub tod: f64,
    /// `|c|^2`, with the log scale of t taken out.
    pub magnitude_squared: f64,
}

/// r and t of a stack; each is `None` where the coefficient is exactly zero and
/// its phase undefined.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PhaseDispersion {
    pub r: Option<Phase>,
    pub t: Option<Phase>,
}

/// The derivatives of the phase quantities with respect to every layer
/// thickness, one entry per layer in the order given. A layer that is negative
/// or NaN has zeros.
#[derive(Clone, Debug, PartialEq)]
pub struct PhaseDerivatives {
    /// Degrees per nm.
    pub phase_deg: Vec<f64>,
    pub gd: Vec<f64>,
    pub gdd: Vec<f64>,
    pub tod: Vec<f64>,
    /// `d(ln |c|^2)/d(thickness)`, the relative derivative of the intensity.
    pub log_magnitude_squared: Vec<f64>,
}

/// One side with its thickness derivatives.
#[derive(Clone, Debug, PartialEq)]
pub struct PhaseWithDerivatives {
    pub phase: Phase,
    pub derivatives: PhaseDerivatives,
}

#[derive(Clone, Debug, PartialEq)]
pub struct PhaseJacobian {
    pub r: Option<PhaseWithDerivatives>,
    pub t: Option<PhaseWithDerivatives>,
}

// ── Jet-valued 2x2 matrices ──────────────────────────────────────────────────

#[derive(Clone, Copy)]
struct JetMat2 {
    a: Jet,
    b: Jet,
    c: Jet,
    d: Jet,
}

fn jet_real(re: f64) -> Jet {
    Jet::constant(Complex64::new(re, 0.0))
}

impl JetMat2 {
    fn identity() -> JetMat2 {
        JetMat2 {
            a: jet_real(1.0),
            b: jet_real(0.0),
            c: jet_real(0.0),
            d: jet_real(1.0),
        }
    }

    fn zero() -> JetMat2 {
        JetMat2 {
            a: jet_real(0.0),
            b: jet_real(0.0),
            c: jet_real(0.0),
            d: jet_real(0.0),
        }
    }

    fn mul(self, o: JetMat2) -> JetMat2 {
        JetMat2 {
            a: self.a * o.a + self.b * o.c,
            b: self.a * o.b + self.b * o.d,
            c: self.c * o.a + self.d * o.c,
            d: self.c * o.b + self.d * o.d,
        }
    }

    fn scale(self, factor: f64) -> JetMat2 {
        JetMat2 {
            a: self.a.scale(factor),
            b: self.b.scale(factor),
            c: self.c.scale(factor),
            d: self.d.scale(factor),
        }
    }

    fn entries(&self) -> [&Jet; 4] {
        [&self.a, &self.b, &self.c, &self.d]
    }

    /// The largest real or imaginary part of any entry at any order.
    fn magnitude(&self) -> f64 {
        let mut magnitude = 0.0_f64;
        for jet in self.entries() {
            for c in jet.0 {
                magnitude = magnitude.max(c.re.abs()).max(c.im.abs());
            }
        }
        magnitude
    }

    /// Divides by a power of two, exactly, when the largest part at any order
    /// passes 2^64, and returns that power's exponent (0 when nothing was done).
    fn rescale_binary(&mut self) -> i32 {
        let magnitude = self.magnitude();
        if magnitude <= BINARY_RESCALE_LIMIT || magnitude.is_nan() || magnitude == f64::INFINITY {
            return 0;
        }
        // The unbiased exponent of a normal double, which is floor(log2(magnitude)).
        let exponent = ((magnitude.to_bits() >> 52) & 0x7ff) as i32 - 1023;
        *self = self.scale(pow2(-exponent));
        exponent
    }

    /// Divides every order by the largest order-0 component when that passes
    /// `threshold`, and returns the natural log of the divisor. One plain scalar
    /// rescales every jet order, and cancels from r.
    fn rescale(&mut self, threshold: f64) -> f64 {
        let mut scale = 0.0_f64;
        for jet in self.entries() {
            scale = scale.max(jet.0[0].re.abs()).max(jet.0[0].im.abs());
        }
        if scale <= threshold {
            return 0.0;
        }
        *self = self.scale(1.0 / scale);
        scale.ln()
    }
}

// ── Angles and admittances ───────────────────────────────────────────────────

/// The incident sine as a jet and, at a fixed angle of incidence, the constant
/// cosine; `cosine` is `None` where the caller gave the sine as a jet.
struct JetIncidence {
    sine: Jet,
    cosine: Option<Jet>,
}

impl JetIncidence {
    fn new(angle_deg: f64, sine_jet: Option<Jet>) -> JetIncidence {
        match sine_jet {
            Some(sine) => JetIncidence { sine, cosine: None },
            None => {
                let rad = angle_deg * PI / 180.0;
                JetIncidence {
                    sine: jet_real(rad.sin()),
                    cosine: Some(jet_real(rad.cos())),
                }
            }
        }
    }
}

/// cos(theta) in a layer of index `layer`, for light from `incident` at the real
/// invariant `Re(n0) sin(theta0)`. The two forms and the rule that picks one are
/// those of `snell_cos_theta` in `layer.rs`; the second needs the constant cosine
/// of the incident angle, so a sine given as a jet takes the first.
fn snell_cosine(incident: &Jet, sine: &Jet, layer: &Jet, cosine: Option<&Jet>) -> Jet {
    let real_index = incident.real_part();
    if let Some(cosine) = cosine {
        let nr = incident.0[0].re;
        let nc = nr * cosine.0[0].re;
        let q = nc * nc;
        let room = nr * nr - 2.0 * q;
        let lead = layer.0[0];
        let near = room > 0.0 && (lead.re * lead.re + lead.im * lead.im - nr * nr).abs() < room;
        if near {
            let m = (*layer - real_index) * (*layer + real_index);
            if m.0[0].re * m.0[0].re + m.0[0].im * m.0[0].im < room * room {
                let normal = real_index * *cosine;
                return ((m + normal * normal) / (*layer * *layer)).sqrt();
            }
        }
    }
    let layer_sine = (real_index * *sine) / *layer;
    (jet_real(1.0) - layer_sine * layer_sine).sqrt()
}

/// cos(theta0) of the incident medium: from the same real invariant as the layers
/// while it absorbs at any order, otherwise its own cosine.
fn incident_cosine(incident: &Jet, angle: &JetIncidence) -> Jet {
    if incident.0.iter().any(|c| c.im != 0.0) {
        return snell_cosine(incident, &angle.sine, incident, angle.cosine.as_ref());
    }
    match angle.cosine {
        Some(cosine) => cosine,
        None => (jet_real(1.0) - angle.sine * angle.sine).sqrt(),
    }
}

fn admittance(index: &Jet, cosine: &Jet, pol: Polarization) -> Jet {
    match pol {
        Polarization::S => *index * *cosine,
        Polarization::P => *index / *cosine,
    }
}

/// `|Im delta| - 50` where the bound held the phase, else 0: the log of the real
/// factor the held matrix falls short of the true one by, at the wavelength itself.
fn held_excess(raw: &Jet, held: &Jet) -> f64 {
    if raw.0[0].im == held.0[0].im {
        0.0
    } else {
        raw.0[0].im.abs() - MAX_IMAGINARY_PHASE
    }
}

fn minus_i() -> Jet {
    Jet::constant(Complex64::new(0.0, -1.0))
}

/// `[[cos d, -i sin d / eta], [-i eta sin d, cos d]]` and the log of the factor
/// the held phase leaves out.
fn layer_matrix(
    index: &Jet,
    thickness_nm: f64,
    wavelength: &Jet,
    cosine: &Jet,
    pol: Polarization,
) -> (JetMat2, f64) {
    let raw = ((*index * *cosine) / *wavelength).scale(2.0 * PI * thickness_nm);
    let phase = raw.clamp_imaginary(MAX_IMAGINARY_PHASE);
    let (sine, cosine_phase) = phase.sin_cos();
    let eta = admittance(index, cosine, pol);
    let matrix = JetMat2 {
        a: cosine_phase,
        b: minus_i() * (sine / eta),
        c: minus_i() * (eta * sine),
        d: cosine_phase,
    };
    (matrix, held_excess(&raw, &phase))
}

/// The layer matrix with its derivative with respect to the thickness. Past the
/// bound the full phase derivative, taken with the held sine and cosine, is the
/// derivative of the held matrix to within e^-100 relative. Its imaginary part is what `|t|` falls
/// by, which cancels from r and from every phase.
fn layer_matrix_with_derivative(
    index: &Jet,
    thickness_nm: f64,
    wavelength: &Jet,
    cosine: &Jet,
    pol: Polarization,
) -> (JetMat2, JetMat2, f64) {
    let phase_per_unit = ((*index * *cosine) / *wavelength).scale(2.0 * PI);
    let raw = phase_per_unit.scale(thickness_nm);
    let phase = raw.clamp_imaginary(MAX_IMAGINARY_PHASE);
    let (sine, cosine_phase) = phase.sin_cos();
    let sine_derivative = cosine_phase * phase_per_unit;
    let cosine_derivative = (sine * phase_per_unit).scale(-1.0);
    let eta = admittance(index, cosine, pol);
    let matrix = JetMat2 {
        a: cosine_phase,
        b: minus_i() * (sine / eta),
        c: minus_i() * (eta * sine),
        d: cosine_phase,
    };
    let derivative = JetMat2 {
        a: cosine_derivative,
        b: minus_i() * (sine_derivative / eta),
        c: minus_i() * (eta * sine_derivative),
        d: cosine_derivative,
    };
    (matrix, derivative, held_excess(&raw, &phase))
}

// ── Coefficients from the matrix ─────────────────────────────────────────────

struct BoundaryCoefficients {
    reflection: Jet,
    transmission: Jet,
    denominator: Jet,
}

/// `transmission_scale` restores the factor a rescaled matrix gave up: it cancels
/// from r but not from t.
fn coefficients_from_matrix(
    m: &JetMat2,
    incident_eta: &Jet,
    substrate_eta: &Jet,
    transmission_scale: f64,
) -> BoundaryCoefficients {
    let boundary_b = m.a + m.b * *substrate_eta;
    let boundary_c = m.c + m.d * *substrate_eta;
    let incident_b = *incident_eta * boundary_b;
    let denominator = incident_b + boundary_c;
    let numerator = incident_b - boundary_c;
    let reflection = numerator / denominator;
    let mut transmission = incident_eta.scale(2.0) / denominator;
    if transmission_scale != 1.0 {
        transmission = transmission.scale(transmission_scale);
    }
    BoundaryCoefficients {
        reflection,
        transmission,
        denominator,
    }
}

/// d r and d t for one layer, from the derivative of the stack matrix.
fn thickness_coefficients(
    matrix_derivative: &JetMat2,
    base: &BoundaryCoefficients,
    incident_eta: &Jet,
    substrate_eta: &Jet,
) -> (Jet, Jet) {
    let boundary_b = matrix_derivative.a + matrix_derivative.b * *substrate_eta;
    let boundary_c = matrix_derivative.c + matrix_derivative.d * *substrate_eta;
    let incident_b = *incident_eta * boundary_b;
    let denominator = incident_b + boundary_c;
    let numerator = incident_b - boundary_c;
    let reflection = (numerator - base.reflection * denominator) / base.denominator;
    let transmission = ((base.transmission * denominator) / base.denominator).scale(-1.0);
    (reflection, transmission)
}

/// What the evaluations share: the validated inputs, the media's admittances.
struct Prepared {
    wavelength: Jet,
    angle: JetIncidence,
    incident_eta: Jet,
    substrate_eta: Jet,
}

fn check_jet(jet: &Jet, at: Location) -> Result<(), TmmError> {
    if jet.is_finite() {
        Ok(())
    } else {
        Err(TmmError::InvalidIndex(at))
    }
}

fn prepare(
    wavelength_nm: f64,
    angle_deg: f64,
    pol: Polarization,
    omega: Option<f64>,
    stack: &JetStack,
) -> Result<Prepared, TmmError> {
    check_wavelength(wavelength_nm)?;
    check_angle(angle_deg)?;
    let omega = omega.unwrap_or_else(|| omega_from_wavelength_nm(wavelength_nm));
    if !(omega.is_finite() && omega > 0.0) {
        return Err(TmmError::InvalidFrequency(omega));
    }
    check_jet(&stack.incident, Location::Incident)?;
    check_jet(&stack.substrate, Location::Substrate)?;
    if let Some(sine) = &stack.incident_sine {
        check_jet(sine, Location::Incident)?;
    }
    for (i, layer) in stack.layers.iter().enumerate() {
        check_jet(&layer.index, Location::Layer(i))?;
        check_thickness(layer.thickness_nm, i)?;
    }

    let angle = JetIncidence::new(angle_deg, stack.incident_sine);
    let incident_eta = admittance(
        &stack.incident,
        &incident_cosine(&stack.incident, &angle),
        pol,
    );
    let substrate_cosine = snell_cosine(
        &stack.incident,
        &angle.sine,
        &stack.substrate,
        angle.cosine.as_ref(),
    );
    let substrate_eta = admittance(&stack.substrate, &substrate_cosine, pol);
    Ok(Prepared {
        wavelength: Jet::wavelength_of_omega(wavelength_nm, omega),
        angle,
        incident_eta,
        substrate_eta,
    })
}

// ── Coefficient jets ─────────────────────────────────────────────────────────

/// Complex Taylor jets of r and t at one wavelength.
///
/// `omega` is the angular frequency at the wavelength and sets the unit of the
/// derivatives; `None` takes `2 pi c / lambda` in rad/fs. The indices of `stack`
/// are jets in that same unit.
pub fn coefficient_jets(
    wavelength_nm: f64,
    angle_deg: f64,
    pol: Polarization,
    omega: Option<f64>,
    stack: &JetStack,
) -> Result<CoefficientJets, TmmError> {
    let p = prepare(wavelength_nm, angle_deg, pol, omega, stack)?;
    let mut matrix = JetMat2::identity();
    let mut log_scale = 0.0;
    let mut transmission_log_scale = 0.0;
    for layer in &stack.layers {
        if layer.thickness_nm.is_nan() || layer.thickness_nm <= 0.0 {
            continue;
        }
        let cosine = snell_cosine(
            &stack.incident,
            &p.angle.sine,
            &layer.index,
            p.angle.cosine.as_ref(),
        );
        let (held, excess) = layer_matrix(
            &layer.index,
            layer.thickness_nm,
            &p.wavelength,
            &cosine,
            pol,
        );
        matrix = matrix.mul(held);
        log_scale += matrix.rescale(MATRIX_RESCALE_THRESHOLD);
        transmission_log_scale += excess;
    }
    let c = coefficients_from_matrix(
        &matrix,
        &p.incident_eta,
        &p.substrate_eta,
        (-log_scale).exp(),
    );
    Ok(CoefficientJets {
        reflection: c.reflection,
        transmission: c.transmission,
        transmission_log_scale,
        incident_eta: p.incident_eta,
        substrate_eta: p.substrate_eta,
    })
}

/// Phase, GD, GDD and TOD read off a coefficient jet.
///
/// `log_scale` is the log of a real factor the jet is too large by, as
/// [`CoefficientJets::transmission_log_scale`]: it leaves every phase quantity
/// alone and divides `magnitude_squared` by `exp(2 log_scale)`. `None` where the
/// coefficient is exactly zero or not finite, where the phase and every
/// derivative of it are undefined.
pub fn coefficient_phase(coefficient: &Jet, log_scale: f64) -> Option<Phase> {
    let [value, first, second, third] = coefficient.derivatives();
    let magnitude_squared = value.re * value.re + value.im * value.im;
    if magnitude_squared == 0.0 || !magnitude_squared.is_finite() {
        return None;
    }
    let value_jet = Jet::constant(value);
    let ratio = |derivative: Complex64| (Jet::constant(derivative) / value_jet).0[0];
    let first_ratio = ratio(first);
    let second_ratio = ratio(second);
    let third_ratio = ratio(third);
    let square_first = first_ratio * first_ratio;
    let first_times_second = first_ratio * second_ratio;
    let cube_first = square_first * first_ratio;

    let phase_rad = -value.im.atan2(value.re);
    Some(Phase {
        phase_rad,
        phase_deg: phase_rad * 180.0 / PI,
        gd: first_ratio.im,
        gdd: second_ratio.im - square_first.im,
        tod: third_ratio.im - 3.0 * first_times_second.im + 2.0 * cube_first.im,
        magnitude_squared: if log_scale > 0.0 {
            magnitude_squared * (-2.0 * log_scale).exp()
        } else {
            magnitude_squared
        },
    })
}

/// Phase, GD, GDD and TOD of a multilayer at one wavelength, for both the
/// reflection and the transmission coefficient.
///
/// `omega` and the units are as for [`coefficient_jets`].
pub fn phase_dispersion(
    wavelength_nm: f64,
    angle_deg: f64,
    pol: Polarization,
    omega: Option<f64>,
    stack: &JetStack,
) -> Result<PhaseDispersion, TmmError> {
    let c = coefficient_jets(wavelength_nm, angle_deg, pol, omega, stack)?;
    Ok(PhaseDispersion {
        r: coefficient_phase(&c.reflection, 0.0),
        t: coefficient_phase(&c.transmission, c.transmission_log_scale),
    })
}

// ── Thickness derivatives ────────────────────────────────────────────────────

/// The derivatives of the phase quantities of a coefficient with respect to the
/// thickness behind each of `thickness_jets`, which are the thickness derivatives
/// of the coefficient jet, each a frequency jet itself.
fn phase_thickness_derivatives(coefficient: &Jet, thickness_jets: &[Jet]) -> PhaseDerivatives {
    let n = thickness_jets.len();
    let mut out = PhaseDerivatives {
        phase_deg: Vec::with_capacity(n),
        gd: Vec::with_capacity(n),
        gdd: Vec::with_capacity(n),
        tod: Vec::with_capacity(n),
        log_magnitude_squared: Vec::with_capacity(n),
    };
    for jet in thickness_jets {
        let d = (*jet / *coefficient).derivatives();
        // The imaginary part of d(ln c)/dd is the phase derivative, the real part
        // is d(ln |c|)/dd, so twice it is the relative derivative of |c|^2.
        out.phase_deg.push(-d[0].im * 180.0 / PI);
        out.gd.push(d[1].im);
        out.gdd.push(d[2].im);
        out.tod.push(d[3].im);
        out.log_magnitude_squared.push(2.0 * d[0].re);
    }
    out
}

/// The phase quantities and their exact derivatives with respect to every layer
/// thickness, for gradient-based dispersion design. Frequency remains the Taylor
/// variable, so each thickness derivative is a third-order frequency jet.
///
/// Arguments are those of [`phase_dispersion`]. A layer of zero thickness keeps
/// its slot and its derivative, which is how a layer grows from nothing; a
/// negative or NaN thickness is left out and has zeros. Each derivative is one
/// prefix times one suffix product over the whole one, held as a mantissa and a
/// power of two, so a stack whose products leave the double range still gives
/// them.
pub fn phase_thickness_jacobian(
    wavelength_nm: f64,
    angle_deg: f64,
    pol: Polarization,
    omega: Option<f64>,
    stack: &JetStack,
) -> Result<PhaseJacobian, TmmError> {
    let p = prepare(wavelength_nm, angle_deg, pol, omega, stack)?;
    let count = stack.layers.len();

    let mut matrices = Vec::with_capacity(count);
    let mut derivatives = Vec::with_capacity(count);
    let mut transmission_log_scale = 0.0;
    for layer in &stack.layers {
        // A thickness that fails `>= 0` is absent and has no derivative; zero is
        // kept, its derivative being what a candidate layer grows by.
        let present = layer.thickness_nm >= 0.0;
        if !present {
            matrices.push(JetMat2::identity());
            derivatives.push(JetMat2::zero());
            continue;
        }
        let cosine = snell_cosine(
            &stack.incident,
            &p.angle.sine,
            &layer.index,
            p.angle.cosine.as_ref(),
        );
        let (matrix, derivative, excess) = layer_matrix_with_derivative(
            &layer.index,
            layer.thickness_nm,
            &p.wavelength,
            &cosine,
            pol,
        );
        matrices.push(matrix);
        derivatives.push(derivative);
        transmission_log_scale += excess;
    }

    let mut prefix = Vec::with_capacity(count + 1);
    let mut prefix_exp = Vec::with_capacity(count + 1);
    prefix.push(JetMat2::identity());
    prefix_exp.push(0);
    for i in 0..count {
        let mut next = prefix[i].mul(matrices[i]);
        let exponent = prefix_exp[i] + next.rescale_binary();
        prefix.push(next);
        prefix_exp.push(exponent);
    }
    let mut suffix = vec![JetMat2::identity(); count + 1];
    let mut suffix_exp = vec![0; count + 1];
    for i in (0..count).rev() {
        let mut next = matrices[i].mul(suffix[i + 1]);
        suffix_exp[i] = suffix_exp[i + 1] + next.rescale_binary();
        suffix[i] = next;
    }

    let total_exp = prefix_exp[count];
    let base = coefficients_from_matrix(
        &prefix[count],
        &p.incident_eta,
        &p.substrate_eta,
        pow2(-total_exp),
    );
    let mut reflection_thickness = Vec::with_capacity(count);
    let mut transmission_thickness = Vec::with_capacity(count);
    for i in 0..count {
        let derivative = prefix[i]
            .mul(derivatives[i])
            .mul(suffix[i + 1])
            .scale(pow2(prefix_exp[i] + suffix_exp[i + 1] - total_exp));
        let (dr, dt) =
            thickness_coefficients(&derivative, &base, &p.incident_eta, &p.substrate_eta);
        reflection_thickness.push(dr);
        transmission_thickness.push(dt);
    }

    let side = |coefficient: &Jet, thickness_jets: &[Jet], log_scale: f64| {
        coefficient_phase(coefficient, log_scale).map(|phase| PhaseWithDerivatives {
            phase,
            derivatives: phase_thickness_derivatives(coefficient, thickness_jets),
        })
    };
    Ok(PhaseJacobian {
        r: side(&base.reflection, &reflection_thickness, 0.0),
        t: side(
            &base.transmission,
            &transmission_thickness,
            transmission_log_scale,
        ),
    })
}
