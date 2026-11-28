//! Transfer-matrix kernel: complex amplitude and power coefficients of a coherent
//! stack of absorbing, dispersive layers, in s and p light at any angle.
//!
//! It computes what tmmcore's C and JavaScript kernels compute, and the tests in
//! `tests/` hold its numbers to theirs. Besides R, T and A, the crate gives
//! their exact derivatives with respect to the layer thicknesses (the Jacobian,
//! the Hessian and the needle scan) and the phase, group delay, GDD and TOD of r
//! and t with their thickness derivatives, the electric field through a stack, and the
//! admittance at each of its interfaces.
//!
//! # Conventions
//!
//! - Complex index `n + ik`, with `k > 0` for an absorbing medium.
//! - Time factor `exp(-i w t)`: a wave `exp(i(kz - w t))` decays for `k > 0`.
//! - The characteristic matrix of a layer is
//!   `[[cos d, -i sin d / eta], [-i eta sin d, cos d]]`, with `-i` on the
//!   off-diagonals. It is the complex conjugate of Macleod's matrix (Thin-Film
//!   Optical Filters 5th ed., Eq. 2.111), whose index is `n - ik` with time factor
//!   `exp(+i w t)`. R, T and A are the same in both; the phase of r or t here,
//!   `atan2(Im, Re)`, is the negative of Macleod's.
//! - Tilted admittance `n cos(theta)` for s and `n / cos(theta)` for p
//!   (Macleod 5th ed., Section 9.2), so `r_p = r_s` at normal incidence. This is
//!   the opposite sign to the Fresnel `r_p` of Born and Wolf.
//! - Wavelengths and thicknesses in nm, angles in degrees from the normal.
//! - Every medium's angle follows from the real invariant `Re(n0) sin(theta0)`,
//!   as Essential Macleod takes it. For an absorbing incident medium the
//!   transmittance carries the complex incident admittance (Macleod Eq. 2.83), so
//!   `R + T` over lossless layers departs from 1 by the interference of the
//!   incident and reflected waves in that medium, and the absorptance of the
//!   layers is `1 - R - T + 2 (Im eta0 / Re eta0) Im r`.
//! - A layer whose thickness is not positive, NaN included, is absent.
//! - A layer opaque enough that `|Im delta|` passes 50 enters the product short
//!   by a real factor, whose log is carried for t and T, so T stays right down to
//!   values far below 1e-100.
//!
//! All arithmetic is `f64`.

mod admittance;
mod arith;
mod derivatives;
mod error;
mod field;
mod jet;
mod lanes;
mod layer;
mod phase;
mod spectrum;
mod stack;

pub use admittance::{InterfaceAdmittances, LayerAdmittance, interface_admittances};
pub use derivatives::{
    Hessian, HessianSpectrum, Jacobian, JacobianSpectrum, NeedleScan, RtaDerivative,
    hessian_spectrum, jacobian_spectrum, needle_scan, needle_scan_spectrum, thickness_hessian,
    thickness_jacobian,
};
pub use error::{Location, TmmError};
pub use field::{FieldProfile, field_profile};
pub use jet::{JET_ORDER, Jet};
pub use phase::{
    C_NM_PER_FS, CoefficientJets, JetLayer, JetStack, Phase, PhaseDerivatives, PhaseDispersion,
    PhaseJacobian, PhaseWithDerivatives, coefficient_jets, coefficient_phase,
    omega_from_wavelength_nm, phase_dispersion, phase_thickness_jacobian,
};
pub use spectrum::{GridLayer, GridStack, PolarizedSpectrum, Spectrum, spectrum};
pub use stack::{Coefficients, Layer, Polarization, Rta, Stack, coefficients};
