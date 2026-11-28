//! Cone-angle averaging: convergent or divergent illumination.
//!
//! Real illumination is never perfectly collimated: a condensing lens delivers a cone of
//! incidence angles onto the sample, so the measured R, T and A are the power-weighted average
//! over that cone, not a single-angle value.
//!
//! [`cone_nodes`] turns a cone specification ([`ConeSpec`]: half angle, f-number or numerical
//! aperture, and an intensity distribution) and the incidence angle of its axis into rays
//! `(angle, weight)` whose weighted sum approximates
//!
//! ```text
//!        integral Q(theta) I(alpha) d(Omega)
//!   Q = ------------------------------------      (weights normalized to a sum of 1)
//!          integral I(alpha) d(Omega)
//! ```
//!
//! over the rays of the cone that reach the surface (theta < 90 degrees), alpha being a ray's
//! angle to the cone axis and theta its angle of incidence. Q depends on theta alone, so the
//! double integral reduces to one over theta ([`nodes`]). [`resolve_cone`] settles how many rays
//! an average needs, and [`spectrum_in_cone`] averages the spectra of a design.
//!
//! Reference: Macleod, Thin-Film Optical Filters 5e, section 16 and section 8.2.5.4
//! (eq. 8.39 to 8.46).
//!
//! Polarization (Macleod, section 16, "Cone Response of Thin-Film Polarizers"): averaging over
//! a cone is physically meaningful only for natural light, because each ray has its own plane of
//! incidence. The s and p results are formal: each ray is evaluated at its angle with the
//! polarization asked for, and the average carries no rigorous polarization meaning.

mod arc_weight;
mod average;
mod nodes;
mod quadrature;
mod spec;
mod spectrum;

pub use average::{
    CONE_AVERAGE_TOLERANCE, MAX_CONE_NODES, ResolvedCone, resolve_cone, resolve_cone_nodes,
};
pub use nodes::{ConeNode, cone_nodes};
pub use spec::{
    ConeSpec, Distribution, IntensityRow, half_angle_from_f_number, half_angle_from_na,
};
pub use spectrum::{ConeSpectrum, MeritConeGrid, merit_channel_in_cone, spectrum_in_cone};
