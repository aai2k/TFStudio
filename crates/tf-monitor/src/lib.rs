//! Optical monitoring of a deposition: the signal a monitor reads from a growing layer on a
//! witness chip, and the worksheet that says, layer by layer, whether the design can be
//! terminated on it.
//!
//! A chip is a plane-parallel plate in the chamber with the growing coating on its front face and
//! a bare back face, read at one wavelength. [`build_monitor_worksheet`] gives, for each layer of
//! a run, the signal available to stop on, where the stop sits between the turning points that
//! bracket it, and the thickness error a monitor reading wrong by its own error leaves.
//! [`auto_chip_lambdas`] picks one monitoring wavelength for each chip.
//!
//! Wavelengths and thicknesses in nm, angles from the normal in degrees, signals as fractions of
//! 1. All arithmetic is `f64`.

mod chip;
mod deposition;
mod error;
mod signal;
mod simulation;
mod turning_sensitivity;
mod worksheet;

pub use chip::{ChipRows, Row, RowCurve, RunLayer, Settings, build_chip_rows};
pub use deposition::{
    ChipPlan, DepositedLayer, Run, Setup, Side, StepSpectra, deposition_run, live_spectrum,
    step_spectra,
};
pub use error::MonitorError;
pub use turning_sensitivity::{TurningRow, turning_sensitivity};
pub use signal::{
    Curve, Extremum, Polarization, Quantity, Situation, Strategy, System, auto_strategy,
    is_flat_curve, nearest_extremum, quarter_wave, sample_layer_curve, scan_extrema,
    signal_error_of, slope_at_cut, termination_error,
};
pub use simulation::{
    CutStrategy, IndexDelta, LayerResult, MonitorRow, SimulationSettings, Simulator, monitor_plan,
    monitor_preview, simulate_monitoring,
};
pub use worksheet::{
    ChipSummary, Options, Worksheet, answer, assign_chips, auto_chip_lambdas,
    build_monitor_worksheet, chips_in_run_order,
};
