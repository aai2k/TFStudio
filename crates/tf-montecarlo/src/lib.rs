//! Monte Carlo error analysis of a design (Macleod, Thin-Film Optical Filters, 5th ed., section
//! 13.7): random errors in each layer's thickness and refractive index, the spread of the spectrum
//! they leave and the yield of the design's specification.
//!
//! Each trial draws a thickness error for every layer from the run's seeded stream (Gaussian,
//! uniform within a hard bound, or a Gaussian clipped at three sigma) and, when asked, an error
//! of Re(n) and Im(n) for every layer or for every material. The curve of every trial is added to
//! a running mean and sample variance, and the corridor is the mean plus and minus a chosen
//! number of standard deviations. The yield is the share of trials that pass every enabled check
//! of the specification, with its 95 % Wilson interval.
//!
//! Wavelengths and thicknesses in nm, angles from the normal in degrees, curves as fractions of 1.
//! All arithmetic is `f64`.

mod error;
mod request;
mod run;
mod sampling;
mod spec;
mod statistics;
mod trial;
mod view;

pub use error::MonteCarloError;
pub use request::{
    BASE_ENVIRONMENT, Environment, Environments, Options, Params, Request, Seen, thread_limit,
};
pub use run::{Control, ViewStage, run, run_with_control, run_with_progress, trial_curve};
pub use sampling::{Distribution, sample_deviation};
pub use statistics::wilson_interval;
pub use view::{monte_carlo_view, monte_carlo_trial_view};
