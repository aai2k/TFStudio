//! How many terms a dispersion model is given. The extracted n and k go to the fitter that fits
//! a model to tabulated constants, once per term count, and every candidate is refined against
//! the measured spectrum before any of them is judged.

use crate::fits::{Fit, IndexModel, Row, TERM_GAIN, fit_dielectric, fit_metal_ladder};
use crate::pointwise::Extraction;
use crate::refine::{Measured, RefineSettings, Refined, refine};
use crate::resolution::resolvable_extinction;

/// What a model is fitted for.
#[derive(Clone, Copy)]
pub(crate) struct ModelContext<'a> {
    pub measured: Measured<'a>,
    pub model: IndexModel,
    pub settings: RefineSettings,
}

/// A refined candidate, the chain of metal seeds it was judged among, and whether that chain
/// was built from these rows alone.
pub(crate) struct BestModel {
    pub refined: Refined,
    pub seeds: Option<Vec<Fit>>,
    pub cold: bool,
}

/// The extracted constants as rows a model can be fitted to; an extinction below what the
/// measurement could resolve is set to zero, so a transparent film does not come back with an
/// absorption model fitted to photometric noise.
pub(crate) fn pointwise_rows(
    lambdas: &[f64],
    extraction: &Extraction,
    thickness_nm: f64,
) -> Vec<Row> {
    let mut rows = Vec::new();
    for (point, &lambda) in lambdas.iter().enumerate() {
        if !extraction.resolved[point] {
            continue;
        }
        let floor = resolvable_extinction(lambda, thickness_nm);
        let extinction = if extraction.k[point] > floor {
            extraction.k[point]
        } else {
            0.0
        };
        rows.push([lambda, extraction.n[point], extinction]);
    }
    rows
}

/// How a call to [`fit_best_model`] chooses.
#[derive(Clone, Default)]
pub(crate) struct Choice<'a> {
    /// Return the lowest residual at any term count rather than keeping a term only while it
    /// pays by `TERM_GAIN`; trial thicknesses are compared this way.
    pub not_parsimonious: bool,
    /// A metal chain already built from these rows.
    pub seeds: Option<&'a [Fit]>,
    /// A metal chain fitted to nearly the same rows, to start each count from.
    pub warm_start: Option<&'a [Fit]>,
}

/// The model with the terms the measurement supports. A term is kept while it cuts the residual
/// against the measured spectrum by `TERM_GAIN`; every count is tried, since one count's
/// nonlinear refinement can stall where a later one escapes. A metal's terms are its Lorentz
/// oscillators, each count of the chain refined and judged the same way.
pub(crate) fn fit_best_model(
    context: ModelContext,
    rows: &[Row],
    choice: Choice,
) -> Option<BestModel> {
    let margin = if choice.not_parsimonious {
        1.0
    } else {
        1.0 - TERM_GAIN
    };
    let mut best: Option<Refined> = None;
    let keep = |candidate: &Refined, best: &Option<Refined>| {
        best.as_ref().is_none_or(|b| candidate.rms < b.rms * margin)
    };
    let mut ladder = None;
    if context.model.is_metal() {
        let chain = match choice.seeds {
            Some(seeds) => seeds.to_vec(),
            None => fit_metal_ladder(
                rows,
                context.settings.range_nm,
                context.model,
                choice.warm_start,
            )
            .unwrap_or_default(),
        };
        for seed_fit in &chain {
            let candidate = refine(context.measured, seed_fit.clone(), context.settings);
            if keep(&candidate, &best) {
                best = Some(candidate);
            }
        }
        ladder = Some(chain);
    } else {
        let (first, last) = context.model.term_range();
        for terms in first..=last {
            let Ok(seed_fit) =
                fit_dielectric(rows, context.settings.range_nm, context.model, terms)
            else {
                continue;
            };
            let candidate = refine(context.measured, seed_fit, context.settings);
            if keep(&candidate, &best) {
                best = Some(candidate);
            }
        }
    }
    best.map(|refined| BestModel {
        refined,
        seeds: ladder,
        cold: choice.warm_start.is_none(),
    })
}
