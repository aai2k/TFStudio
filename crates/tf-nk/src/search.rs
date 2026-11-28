//! The thickness that reproduces the measurement best. The pointwise extraction runs at every
//! trial thickness, the roughness of the index it gives picks a shortlist, and each shortlisted
//! thickness gets a model fit so the measured residual can choose between them. Roughness cannot
//! choose on its own: it is smooth wherever the extraction stays on one branch, whether or not
//! that branch is the film.

use crate::channels::Prepared;
use crate::fits::{Fit, IndexModel, Row};
use crate::model_terms::{BestModel, Choice, ModelContext, fit_best_model, pointwise_rows};
use crate::numeric::{max_of, min_of};
use crate::pointwise::{Extraction, Seed, index_roughness, invert_pointwise};
use crate::refine::{Measured, REFINEMENT_ITERATIONS, RefineSettings};
use crate::run::{Progress, Run, Stopped};
use crate::sample::SampleEvaluator;
use crate::seeds::{on_subset, seed_from_envelope, starting_seeds, stride};
use crate::trials::{ScanError, Scanned, scan_thicknesses, shortlist_for_seed};

/// Points the ranking runs on: it only has to see where the fringes sit, and ranking on the
/// full grid costs tens of times more without changing the order.
pub(crate) const SCAN_POINTS: usize = 150;

/// Iterations while trial thicknesses are compared: all are fitted with the same model, so the
/// comparison does not need any of them taken to convergence.
const RANKING_ITERATIONS: usize = 40;

/// Why the search found nothing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum SearchError {
    Scan(ScanError),
    /// No trial thickness inverts at any wavelength.
    NotInvertible,
    /// No model could be fitted at any shortlisted thickness.
    NoModel,
}

/// A shortlisted trial thickness with the seed it came from and its extraction on every
/// wavelength.
pub(crate) struct Entry {
    pub thickness_nm: f64,
    seed: usize,
    candidate: usize,
    extraction: Extraction,
}

/// The winner of the ranking, with the rows its model was fitted from.
pub(crate) struct Chosen {
    pub entry: Entry,
    pub rows: Vec<Row>,
    pub cold: bool,
    pub seeds: Option<Vec<Fit>>,
}

pub(crate) struct Found {
    pub chosen: Chosen,
    pub best: BestModel,
    pub bounds_nm: [f64; 2],
}

/// The shortlist seed by seed, each seed's entries in ascending thickness.
fn warm_start_order(mut shortlist: Vec<Entry>) -> Vec<Entry> {
    let mut seeds: Vec<usize> = Vec::new();
    for entry in &shortlist {
        if !seeds.contains(&entry.seed) {
            seeds.push(entry.seed);
        }
    }
    let mut ordered = Vec::with_capacity(shortlist.len());
    for seed in seeds {
        let mut own: Vec<Entry> = Vec::new();
        let mut rest = Vec::new();
        for entry in shortlist {
            if entry.seed == seed {
                own.push(entry);
            } else {
                rest.push(entry);
            }
        }
        own.sort_by(|a, b| crate::numeric::ascending(&a.thickness_nm, &b.thickness_nm));
        ordered.extend(own);
        shortlist = rest;
    }
    ordered
}

/// The settings of a refinement at one thickness.
fn settings(base: RefineSettings, thickness_nm: f64, iterations: usize) -> RefineSettings {
    RefineSettings {
        thickness_nm,
        iterations,
        ..base
    }
}

/// The shortlisted thickness that reproduces the measurement best, each compared at the term
/// count it does best on, since a count too low to describe the film leaves a residual larger
/// than the step between interference orders. Metals keep the parsimony rule. A metal's chain
/// of seeds is warm-started from the entry fitted just before it when that entry is the
/// neighbouring scan point of the same seed.
fn rank_thicknesses(
    run: &Run,
    measured: Measured,
    model: IndexModel,
    base: RefineSettings,
    shortlist: Vec<Entry>,
    lambdas: &[f64],
) -> Result<Option<(Chosen, BestModel)>, Stopped> {
    let entries = warm_start_order(shortlist);
    let total = entries.len();
    let mut chosen: Option<(Entry, Vec<Row>, BestModel)> = None;
    let mut previous: Option<(usize, usize, Option<Vec<Fit>>)> = None;
    for (index, entry) in entries.into_iter().enumerate() {
        run.report(Progress::ranking(index + 1, total))?;
        let rows = pointwise_rows(lambdas, &entry.extraction, entry.thickness_nm);
        if rows.len() < 4 {
            continue;
        }
        let warm_start = previous
            .as_ref()
            .filter(|(seed, candidate, _)| *seed == entry.seed && candidate + 1 == entry.candidate)
            .and_then(|(_, _, seeds)| seeds.as_deref());
        let context = ModelContext {
            measured,
            model,
            settings: settings(base, entry.thickness_nm, RANKING_ITERATIONS),
        };
        let Some(ranked) = fit_best_model(
            context,
            &rows,
            Choice {
                not_parsimonious: !model.is_metal(),
                seeds: None,
                warm_start,
            },
        ) else {
            continue;
        };
        previous = Some((entry.seed, entry.candidate, ranked.seeds.clone()));
        if chosen
            .as_ref()
            .is_none_or(|(_, _, best)| ranked.refined.cost < best.refined.cost)
        {
            chosen = Some((entry, rows, ranked));
        }
    }
    Ok(chosen.map(|(entry, rows, ranked)| {
        (
            Chosen {
                entry,
                rows,
                cold: ranked.cold,
                seeds: ranked.seeds.clone(),
            },
            ranked,
        )
    }))
}

/// The winner's full fit, from the seeds it was ranked on and, when those were warm-started
/// from a neighbour, from its own cold chain as well, the lower residual winning: a chain handed
/// along a run of thin-film thicknesses can arrive at the winner in the wrong basin.
fn final_fit(context: ModelContext, chosen: &Chosen) -> Option<BestModel> {
    let from_ranking = fit_best_model(
        context,
        &chosen.rows,
        Choice {
            seeds: chosen.seeds.as_deref(),
            ..Choice::default()
        },
    );
    if chosen.cold {
        return from_ranking;
    }
    let from_cold = fit_best_model(context, &chosen.rows, Choice::default());
    match (from_cold, from_ranking) {
        (Some(cold), Some(ranking)) => Some(if cold.refined.rms <= ranking.refined.rms {
            cold
        } else {
            ranking
        }),
        (cold, ranking) => cold.or(ranking),
    }
}

/// The trial thickness and model that reproduce the measurement best: every seed extracted at
/// every trial thickness on a subset of the wavelengths, a shortlist extracted on all of them,
/// the measured residual choosing, and the winner fitted again without the ranking's iteration
/// limit.
pub(crate) fn search_thickness(
    run: &Run,
    prepared: &Prepared,
    sample: &SampleEvaluator,
    model: IndexModel,
    fix_thickness: bool,
    thickness_nm: f64,
) -> Result<Result<Found, SearchError>, Stopped> {
    let lambdas = &prepared.lambdas;
    let channels = &prepared.solve_channels;
    let candidates = match scan_thicknesses(fix_thickness, thickness_nm, prepared.envelope.as_ref())
    {
        Ok(candidates) => candidates,
        Err(error) => return Ok(Err(SearchError::Scan(error))),
    };
    let seeds: Vec<Seed> = starting_seeds(
        lambdas,
        channels,
        &candidates,
        model.is_metal(),
        seed_from_envelope(lambdas, prepared.envelope.as_ref()),
        prepared.has_transmittance,
        run.stop,
    );

    run.report(Progress::scan(candidates.len()))?;
    let positions = stride(lambdas.len(), SCAN_POINTS);
    let mut shortlist = Vec::new();
    let mut any = false;
    for (seed_index, seed) in seeds.iter().enumerate() {
        let subset = positions.as_ref().map(|p| on_subset(channels, seed, p));
        let (sub_channels, sub_seed) = match &subset {
            Some((c, s)) => (c.as_slice(), s),
            None => (channels.as_slice(), seed),
        };
        let mut scanned = Vec::new();
        let mut candidate_of = Vec::new();
        for (candidate, &thickness) in candidates.iter().enumerate() {
            run.check()?;
            let extraction = invert_pointwise(sub_channels, thickness, sub_seed, None, run.stop);
            let roughness = index_roughness(&extraction.n, &extraction.resolved);
            if extraction.resolved_count > 0 && roughness.is_finite() {
                scanned.push(Scanned {
                    thickness_nm: thickness,
                    roughness,
                });
                candidate_of.push(candidate);
            }
        }
        any |= !scanned.is_empty();
        for picked in shortlist_for_seed(&scanned, fix_thickness, model.is_metal(), thickness_nm) {
            let thickness = scanned[picked].thickness_nm;
            run.check()?;
            shortlist.push(Entry {
                thickness_nm: thickness,
                seed: seed_index,
                candidate: candidate_of[picked],
                extraction: invert_pointwise(channels, thickness, seed, None, run.stop),
            });
        }
    }
    if !any {
        return Ok(Err(SearchError::NotInvertible));
    }

    let bounds_nm = [
        min_of(candidates.iter().copied()),
        max_of(candidates.iter().copied()),
    ];
    let measured = Measured { channels, sample };
    let base = RefineSettings {
        thickness_nm,
        fix_thickness,
        bounds_nm: Some(bounds_nm),
        range_nm: prepared.range_nm,
        iterations: REFINEMENT_ITERATIONS,
    };
    let Some((chosen, ranked)) = rank_thicknesses(run, measured, model, base, shortlist, lambdas)?
    else {
        return Ok(Err(SearchError::NoModel));
    };

    run.report(Progress::stage("final"))?;
    let context = ModelContext {
        measured,
        model,
        settings: settings(base, chosen.entry.thickness_nm, REFINEMENT_ITERATIONS),
    };
    let best = final_fit(context, &chosen).unwrap_or(ranked);
    Ok(Ok(Found {
        chosen,
        best,
        bounds_nm,
    }))
}
