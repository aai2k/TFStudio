//! The refinement between insertions: the engine a synthesis runs on a design, stepped until it
//! converges, uses its iterations or stops gaining.

use crate::candidate_merit::CandidateMerit;
use crate::error::SynthError;
use crate::hooks::{CandidatePreview, Stop};
use tf_design::{Design, cleanup_layers};
use tf_merit::Operand;
use tf_refine::{Engine, Method, Options};

/// The smallest relative fall of the merit that counts as progress. A refinement stops once its
/// merit has fallen by less than this over its last [`PATIENCE`] iterations, and a needle
/// generation is kept only if it lowers the merit by at least this much of it: one a refinement
/// would call converged would, repeated, fill the layer budget with needles that stay near the
/// thickness floor.
pub const MIN_GAIN: f64 = 1e-4;

/// Iterations over which a refinement measures its progress.
const PATIENCE: usize = 6;

/// A design the refinement left, with its merit and optical merit.
#[derive(Clone, Debug)]
pub struct Scored {
    pub design: Design,
    /// The merit of the rows the synthesis fits, thickness rows included.
    pub merit: f64,
    /// The merit without the thickness rows.
    pub optical_merit: f64,
}

/// What every refinement of a run shares: the rows, the method and the thickness floor.
#[derive(Clone, Copy)]
pub(crate) struct Refiner<'a> {
    pub rows: &'a [Operand],
    pub candidate_merit: Option<CandidateMerit<'a>>,
    pub preview: Option<&'a dyn CandidatePreview>,
    pub method: Method,
    pub d_min_nm: f64,
    /// Read before every iteration: a refinement that is asked to stop ends in
    /// [`SynthError::Stopped`].
    pub stop: Stop<'a>,
}

/// `design` with unlocked neighbours of one material merged, on both coatings. Optically the same
/// design, so a merit taken before the merge holds.
pub(crate) fn merge_same_material(design: &Design) -> Design {
    let mut out = design.clone();
    out.front_layers = cleanup_layers(&design.front_layers, 0.0);
    out.back_layers = cleanup_layers(&design.back_layers, 0.0);
    out
}

impl Refiner<'_> {
    /// The engine on `design` after at most `max_iterations` iterations, stopped early once the
    /// merit gains less than [`MIN_GAIN`] of itself over the last few iterations.
    pub(crate) fn engine(
        &self,
        design: &Design,
        max_iterations: usize,
    ) -> Result<Engine, SynthError> {
        let options = Options {
            method: self.method,
            min_thickness_nm: self.d_min_nm,
            max_iterations,
            cg_persistent: false,
            cg_half_wave_probe: false,
            ..Options::default()
        };
        let mut engine = match self.candidate_merit {
            Some(merit) => merit.engine(design, self.rows, options, self.stop)?,
            None => Engine::new(design, self.rows, options)?,
        };
        let mut history = vec![engine.merit()];
        while !(engine.is_converged() || engine.iterations() >= max_iterations) {
            if self.stop.requested() {
                return Err(SynthError::Stopped);
            }
            engine.step()?;
            if let Some(preview) = self.preview {
                preview.iteration(design, &engine);
            }
            history.push(engine.merit());
            let h = history.len() - 1;
            if h >= PATIENCE {
                let past = history[h - PATIENCE];
                let gain = if past > 0.0 {
                    (past - engine.merit()) / past
                } else {
                    0.0
                };
                if gain < MIN_GAIN {
                    break;
                }
            }
        }
        Ok(engine)
    }

    /// `design` refined, with its same-material neighbours merged, and then refined again with
    /// `extra_iterations` more where that is above zero, a fresh engine each time.
    pub(crate) fn passes(
        &self,
        design: &Design,
        max_iterations: usize,
        extra_iterations: usize,
    ) -> Result<Scored, SynthError> {
        let pass = |from: &Design, iterations: usize| -> Result<Scored, SynthError> {
            let engine = self.engine(from, iterations)?;
            Ok(Scored {
                design: merge_same_material(&engine.design(from)),
                merit: engine.merit(),
                optical_merit: engine.optical_merit(),
            })
        };
        let first = pass(design, max_iterations)?;
        if extra_iterations > 0 {
            pass(&first.design, extra_iterations)
        } else {
            Ok(first)
        }
    }
}
