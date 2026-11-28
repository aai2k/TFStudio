//! The wavelength grid a synthesis scores on as the design grows.
//!
//! A run starts with band sample counts set for its starting design and for any narrow feature
//! its range targets would step over (`tf_merit::densify_for_run`). Needles and forced steps then add layers and optical
//! thickness, so the fringes get finer than the grid resolves and the refinement can start
//! parking them between samples. Before each cycle the run re-samples for the design it is about
//! to work on; when that asks for more samples it moves to the finer grid and re-scores the
//! designs it compares against, so every merit in a comparison is on one grid. Counts only grow.

use crate::error::SynthError;
use tf_design::Design;
use tf_merit::{Context, Operand, calc_mf, evaluate_in, with_fringe_sample_counts};

/// The merit of `design` on `rows`, thickness rows included.
pub(crate) fn merit_of(rows: &[Operand], design: &Design) -> Result<f64, SynthError> {
    let context = Context::new(design)?;
    Ok(calc_mf(rows, &evaluate_in(&context, rows), false))
}

/// `rows` re-sampled for `design` when any band row needs more samples than it carries, else
/// none. A design whose materials do not resolve cannot be evaluated at all, so its rows are left
/// as they are and the evaluation reports the failure itself.
pub(crate) fn regrid_for(rows: &[Operand], design: &Design) -> Option<Vec<Operand>> {
    let context = Context::new(design).ok()?;
    let grown = with_fringe_sample_counts(rows, &context);
    (grown != rows).then_some(grown)
}
