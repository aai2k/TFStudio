//! The merit function of a design: the rows that say what the coating should do, their
//! values on the design, and the one number that says how far it is from doing it.
//!
//! A design file holds its rows under `meritOperands`; [`Operand::rows_of`] reads them.
//! [`evaluate`] gives the value of each row, [`calc_mf`] the merit function and [`calc_omf`]
//! the optical merit function, [`contributions`] each row's share of it.
//! The tests in `tests/` compare these values with the JavaScript app.
//!
//! # Rows
//!
//! | Type | Value |
//! |---|---|
//! | `T`, `R`, `A` (and the old `TS` to `AP`) | the fraction at one wavelength |
//! | `TAV`, `RAV`, `AAV` | the average over a band, by the trapezoid rule |
//! | `TIW`, `RIW`, `AIW` | the average over a band weighted by a source and a detector |
//! | `TGT`, `RGT`, `AGT` | the RMS deviation from a flat or sloping target across a band |
//! | `MCURVE`, `PPEF` | the RMS deviation from measurement samples and the spread of their error in dB |
//! | `TMN` to `AMX` | the lowest or highest value over a band, found to about 1e-6 nm |
//! | `MXWT` to `MNWA` | the wavelength of the band's highest or lowest value, nm |
//! | `PR`, `PT`, `DPR`, `DPT` | the phase of the reflection or transmission in degrees, or the p less the s phase |
//! | `GD`, `GDD`, `TOD` and with `T` | the group delay, GDD or TOD of the reflection or transmission, fs, fs^2, fs^3 |
//! | `GDFLAT` to `TODTFLAT` | the RMS deviation of a delay from its target across a band |
//! | `PSI`, `DEL`, `TANPSI`, `COSDEL` | the ellipsometric angles of the coating, tan Psi, cos Delta |
//! | `RCOL`, `TCOL` | one quantity of the colour of R or T under an illuminant and observer: X, Y, Z, x, y, u', v', u, v, L*, a*, b*, C*ab, hab, u*, v*, C*uv, huv, suv, Hunter L, a, b, the dominant and complementary wavelength, purity, CCT, Duv |
//! | `EFMX` | the peak normalized `|E|^2` anywhere in the coating, at one wavelength |
//! | `TDB` | T at one wavelength in decibels, `10 log10(T)` |
//! | `TDBMN`, `TDBMX`, `RDBMX`, `ODMN` | the lowest or highest T or R of a band in decibels, or the lowest optical density |
//! | `TT`, `MNT`, `MXT` | the total thickness, the thinnest or the thickest layer of a range |
//! | `OPGT` to `PROD` | a value computed from the values of other rows |
//! | `CONS`, `BLNK`, `DMFS` | a plain number, a comment, a marker |
//!
//! A film stress row scores signed bending force in N/m. Measured photometric rows
//! can be scored on a cone of incidence.
//!
//! # Conventions
//!
//! Wavelengths in nm, angles from the normal in degrees, T, R and A as fractions of 1,
//! thicknesses in nm. The spectra are `tf-optics`' for the design's surface mode and the way
//! it is scored, front, back or the whole part: [`tf_optics::resolve_eval_mode`].
//!
//! All arithmetic is `f64`.

mod adaptive_sampling;
mod band_scan;
mod color_rows;
mod context;
mod ellipsometry_rows;
mod error;
mod evaluate;
mod extremum;
mod extremum_slope;
mod fringe;
mod integral;
mod jacobian;
mod line_minimum;
mod log_reading;
mod measured_rows;
mod merit;
mod monitor;
mod needle_scan;
mod newton;
mod operand;
mod phase_rows;
mod qualifier;
mod residual;
mod sampling;
mod sensitivity;
mod stress_rows;
mod weighting;

pub use adaptive_sampling::densify_for_run;
pub use band_scan::{
    BandCrossings, BandScan, DEFAULT_CROSSING_FLAG, SampledBand, SampledBandError, band_crossings,
    band_crossings_up_to, crossing_level, refine_band_extrema_up_to,
};
pub use color_rows::COLOR_QUANTITIES;
pub use context::Context;
pub use error::{MeritError, RowError};
pub use evaluate::{Evaluation, constraint_range_indices, evaluate, evaluate_in};
pub use extremum::{Extremum, find_band_extremum};
pub use fringe::with_fringe_sample_counts;
pub use integral::{IntegralValue, integral_value};
pub use jacobian::{Differences, fd_jacobian, free_variables, jacobian, merit_at, merit_gradient};
pub use log_reading::{LOG_READING_FLOOR, LogUnit};
pub use merit::{
    ARGWAVE_RESIDUAL_SCALE_NM, calc_mf, calc_omf, contributions, operand_residual,
    operand_residual_at_chroma, operand_residual_scale, residual_scales, weight_denominator,
};
pub use monitor::{MONITOR_FLAG, monitor_values};
pub use needle_scan::{
    NeedleDescriptor, NeedleScanSpec, NeedleSite, NeedleSlopes, analytic_scan_available,
    needle_slopes, split_fits,
};
pub use newton::{HessianModel, NewtonSystem, full_newton_supported, newton_system};
pub use operand::{
    Channel, Comparison, EllipsometricQuantity, ExtremumSearch, Kind, MathKind, MeasuredSnapshot,
    Operand, PhaseQuantity, PhaseRow, Pol,
};
pub use qualifier::qualifier_results;
pub use residual::{operand_residual_rows, residual_counts, residuals};
pub use sampling::{
    AVG_STEP_NM, band_flag_count, band_quadrature_weights, band_row_count, band_sample_count,
    extremum_base_lambdas, extremum_search_count, flag_step_nm, fringe_sample_count,
    operand_sample_lambdas, operand_wavelength_span,
};
pub use sensitivity::{LayerRank, Perturbation, Scored, Sensitivity, layer_sensitivity};
pub use tf_optics::Workers;
pub use weighting::Weighting;
