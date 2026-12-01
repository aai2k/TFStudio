//! An ultrashort pulse sent off or through a coating, by Fourier transform.
//! The coating's full complex coefficient is
//! applied at every frequency, so the ripple a GDD curve hides reaches the output pulse.
//!
//! - [`propagate_pulse`] sends a [`Pulse`] through the channels of an element, grows the
//!   time window until it holds the pulse, and measures the result ([`Metrics`]).
//! - [`coating_responses`] gives the channels of a design's front, back or whole part.
//!
//! Units: time fs, angular frequency rad/fs, wavelength nm, GDD fs^2, TOD fs^3. The
//! convention is `exp(-iwt)`, as in the transfer matrix, so the group delay of a coefficient
//! is the derivative of its argument and a positive GDD is an up-chirp.

mod band;
mod fft;
mod metrics;
mod propagate;
mod response;
mod spectrum;
mod spline;

pub use band::{Band, Channel, ResponsePoint};
pub use metrics::{Bandwidth, Metrics, Temporal};
pub use propagate::{
    BandView, DEFAULT_MAX_POINTS, Failure, Propagation, SpectrumPoint, propagate_pulse,
    propagate_pulse_until, spectrum_at,
};
pub use response::{CoatingResponse, ResponseOptions, ResponsePolarization, coating_responses};
pub use spectrum::{
    PhaseDerivatives, Pulse, Shape, SpectrumModel, Table, carrier_omega, pulse_problem,
    wavelength_from_omega,
};
