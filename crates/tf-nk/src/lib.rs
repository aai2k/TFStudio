//! The n, k and thickness of an unknown film from its measured reflectance and transmittance,
//! or from its ellipsometric Psi and Delta.
//!
//! Four steps, each supplying what the next needs:
//!
//! 1. The fringe envelopes give a first index and, from the fringe positions, a thickness, in
//!    closed form ([`envelope`]).
//! 2. At each trial thickness n and k are solved outright at every measured wavelength
//!    ([`pointwise`]).
//! 3. The thickness whose extracted index wanders least is kept, and a dispersion model is
//!    fitted to its n and k, choosing its own number of terms ([`fits`], [`model_terms`]).
//! 4. Model and thickness are refined together against the measurement through the exact
//!    transfer-matrix model of the witness ([`refine`]), the only step that sees the sample
//!    geometry, angle and polarization.
//!
//! Steps 1 to 3 put step 4 in the right basin: a fringed spectrum has one solution per
//! interference order and the residual cannot tell them apart.
//!
//! Wavelengths and thicknesses are in nm, angles in degrees, R and T fractions, Psi and Delta
//! degrees. The index is `n + ik` in tmmcore's convention.

mod channels;
mod diagnostics;
mod envelope;
mod fits;
mod lsq;
mod model_terms;
mod newton;
mod numeric;
mod pointwise;
mod refine;
mod request;
mod resolution;
mod result;
mod run;
mod sample;
mod search;
mod seeds;
mod trials;

pub use diagnostics::{Diagnostics, Warning};
pub use envelope::{Envelope, EnvelopePoint, Extremum, ExtremumKind};
pub use fits::{
    Component, ComponentKind, Fit, FitModel, FitResiduals, IndexModel, MetalKind, MetalModel,
    Oscillator, Summary,
};
pub use lsq::Spread;
pub use request::{Channel, NkRows, Request, Sample};
pub use result::{Characterization, FilmFit, Pointwise, QuantityMap, Refusal};
pub use run::{Hooks, Progress, Stopped};
pub use sample::{Geometry, Polarization, Quantity, channel_difference};

use channels::{PrepareError, Prepared, conditions_for, energy_comparable, prepare_channels};
use fits::Row;
use lsq::parameter_spread;
use model_terms::{Choice, ModelContext, fit_best_model};
use numeric::not_above;
use pointwise::{Extraction, Seed, invert_pointwise};
use refine::{Measured, REFINEMENT_ITERATIONS, RefineSettings, Refined, film_from_fit};
use request::Media;
use run::Run;
use sample::{SampleEvaluator, SolveChannel};
use search::{SCAN_POINTS, SearchError, search_thickness};
use seeds::{flat_seed_scan, on_subset, seed_flat, stride};
use trials::ScanError;

fn refused(error: &'static str) -> Characterization {
    Characterization::Refused(Refusal {
        error,
        points: None,
        envelope: None,
    })
}

/// Whether the curves would invert against a coating with no rear face. Asked only once the fit
/// has failed: a witness spectrum and a single-surface one differ by about four points of
/// reflectance on glass, and saying which it is gives the reader something to act on.
fn inverts_as_coating(run: &Run, prepared: &Prepared, request: &Request) -> bool {
    let thickness = request.thickness_nm;
    if !thickness.is_finite() || not_above(thickness, 0.0) {
        return false;
    }
    let lambdas = &prepared.lambdas;
    let channels: Vec<SolveChannel> = prepared
        .solve_channels
        .iter()
        .map(|channel| {
            let mut channel = channel.clone();
            channel.conditions.geometry = Geometry::Coating;
            channel
        })
        .collect();
    let scanned = match stride(lambdas.len(), SCAN_POINTS) {
        Some(positions) => on_subset(&channels, &seed_flat(lambdas.len(), 1.0, 0.0), &positions).0,
        None => channels,
    };
    let metallic = IndexModel::from_name(request.index_model_name()).is_metal();
    let seed = flat_seed_scan(&scanned, thickness, metallic, run.stop);
    let points = scanned[0].conditions.lambdas.len();
    invert_pointwise(
        &scanned,
        thickness,
        &seed_flat(points, seed.index, seed.extinction),
        None,
        run.stop,
    )
    .resolved_count
        > 0
}

/// n and k solved at the model's thickness starting from the model itself, so each point lands
/// on the root beside the model, which is the comparison the plot is for; with `held_at_zero`, k
/// held at zero and judged against the resolvable floor.
fn points_beside_model(
    run: &Run,
    solve_channels: &[SolveChannel],
    lambdas: &[f64],
    refined: &Refined,
    held_at_zero: bool,
) -> Extraction {
    let film = film_from_fit(&refined.fit, lambdas);
    let seed = Seed {
        n: film.iter().map(|c| c.re).collect(),
        k: if held_at_zero {
            vec![0.0; lambdas.len()]
        } else {
            film.iter().map(|c| c.im).collect()
        },
    };
    invert_pointwise(
        solve_channels,
        refined.thickness_nm,
        &seed,
        held_at_zero.then_some(refined.thickness_nm),
        run.stop,
    )
}

/// The finished model and the pointwise constants drawn beside it, with the extinction model
/// dropped when no resolved point reaches the extinction the measurement could resolve: the film
/// is then transparent as far as this measurement can say, and an extinction model kept anyway
/// describes nothing and cannot be determined. Judged on the points beside the model, not on the
/// rows it was fitted from, which can carry an absorption of another root.
fn settle_extinction(
    run: &Run,
    context: ModelContext,
    best: Refined,
    chosen_rows: &[Row],
    solve_channels: &[SolveChannel],
    lambdas: &[f64],
) -> (Refined, Extraction) {
    let shown = points_beside_model(run, solve_channels, lambdas, &best, false);
    let Some(extinction) = best.fit.extinction() else {
        return (best, shown);
    };
    let below_resolution = extinction.kind != ComponentKind::Zero
        && shown.resolved_count > 0
        && lambdas.iter().enumerate().all(|(point, &lambda)| {
            !shown.resolved[point]
                || shown.k[point] <= resolution::resolvable_extinction(lambda, best.thickness_nm)
        });
    if !below_resolution {
        return (best, shown);
    }
    let transparent: Vec<Row> = chosen_rows
        .iter()
        .map(|row| [row[0], row[1], 0.0])
        .collect();
    let Some(refit) = fit_best_model(context, &transparent, Choice::default()) else {
        return (best, shown);
    };
    // Points beside a k = 0 model hold k = 0 too; solved freely they would clamp against
    // k >= 0 wherever the exact root wants a small negative extinction.
    let shown = points_beside_model(run, solve_channels, lambdas, &refit.refined, true);
    (refit.refined, shown)
}

fn search_refusal(error: SearchError) -> &'static str {
    match error {
        SearchError::Scan(ScanError::NoThickness) => "noThickness",
        SearchError::Scan(ScanError::ThicknessUndetermined) => "thicknessUndetermined",
        SearchError::NotInvertible => "notInvertible",
        SearchError::NoModel => "noModel",
    }
}

/// The fit of `request`, or the reason there is none; [`Stopped`] when `hooks.stop` was set
/// before it finished. Progress is told to `hooks.progress` as the run moves on.
pub fn characterize_film(request: &Request, hooks: &Hooks) -> Result<Characterization, Stopped> {
    let model = IndexModel::from_name(request.index_model_name());
    if !request.fix_thickness
        && let Some(opaque) = opaque_metal_fit(request, model, hooks)?
    {
        return Ok(opaque);
    }
    let media = Media::new(&request.sample);
    let prepared = match prepare_channels(request, &media) {
        Ok(prepared) => prepared,
        Err(PrepareError::NoOverlap) => return Ok(refused("noOverlap")),
        Err(PrepareError::EllipsometryNormalIncidence) => {
            return Ok(refused("ellipsometryNormalIncidence"));
        }
        Err(PrepareError::TooFewPoints(points)) => {
            return Ok(Characterization::Refused(Refusal {
                error: "tooFewPoints",
                points: Some(points),
                envelope: None,
            }));
        }
    };
    let sample = SampleEvaluator::new(&prepared.solve_channels, hooks.stop);
    let found = match search_thickness(
        hooks,
        &prepared,
        &sample,
        model,
        request.fix_thickness,
        request.thickness_nm,
    )? {
        Ok(found) => found,
        Err(error) => {
            let mut code = search_refusal(error);
            if error == SearchError::NotInvertible && inverts_as_coating(hooks, &prepared, request)
            {
                code = "singleSurfaceSpectrum";
            }
            hooks.check()?;
            return Ok(Characterization::Refused(Refusal {
                error: code,
                points: None,
                envelope: Some(prepared.envelope.clone()),
            }));
        }
    };

    hooks.report(Progress::stage("points"))?;
    let lambdas = &prepared.lambdas;
    let measured = Measured {
        channels: &prepared.solve_channels,
        sample: &sample,
    };
    let context = ModelContext {
        measured,
        model,
        settings: RefineSettings {
            thickness_nm: found.chosen.entry.thickness_nm,
            fix_thickness: request.fix_thickness,
            bounds_nm: Some(found.bounds_nm),
            range_nm: prepared.range_nm,
            iterations: REFINEMENT_ITERATIONS,
        },
    };
    let (refined, shown) = settle_extinction(
        hooks,
        context,
        found.best.refined,
        &found.chosen.rows,
        &prepared.solve_channels,
        lambdas,
    );
    hooks.check()?;

    let mut measured_values = QuantityMap::default();
    for channel in &prepared.channels {
        measured_values.insert(channel.quantity, channel.values.clone());
    }
    let evaluated = sample.evaluate(&film_from_fit(&refined.fit, lambdas), refined.thickness_nm);
    let mut calculated = QuantityMap::default();
    for (channel, values) in prepared.channels.iter().zip(evaluated) {
        calculated.insert(channel.quantity, values);
    }
    let residuals = diagnostics::channel_residuals(&calculated, &measured_values);
    let spread = parameter_spread(
        &refined.parameters,
        &|values: &[f64]| refined.problem.residual(measured, values),
        refined.problem.labels(),
    );
    hooks.check()?;
    let fit = Fit {
        range_nm: prepared.range_nm,
        source: measured_source(&measured_values),
        residuals: FitResiduals::default(),
        ..refined.fit.clone()
    };
    let diagnostics = diagnostics::fit_diagnostics(
        &fit,
        prepared.range_nm,
        refined.thickness_nm,
        &measured_values,
        &residuals,
        fit.metal().is_some(),
        energy_comparable(&prepared.solve_channels),
    );
    Ok(Characterization::Fitted(Box::new(FilmFit {
        thickness_nm: refined.thickness_nm,
        thickness_status: if request.fix_thickness {
            "held"
        } else {
            "fitted"
        },
        // d travels as ln d, so its spread comes back relative.
        thickness_spread_nm: if request.fix_thickness {
            None
        } else {
            spread
                .as_ref()
                .map(|s| refined.thickness_nm * s.standard_errors[0])
        },
        fit,
        index_model: request.index_model_name().to_string(),
        lambdas: lambdas.clone(),
        measured: measured_values,
        calculated,
        residuals,
        pointwise: Pointwise {
            lambdas: lambdas.clone(),
            n: shown.n,
            k: shown.k,
            resolved: shown.resolved,
            solved_extinction: shown.solved_extinction,
        },
        envelope: prepared.envelope,
        resampled: prepared.resampled,
        spread,
        diagnostics,
    })))
}

/// How a saved material records where its constants came from.
fn measured_source(measured: &QuantityMap<Vec<f64>>) -> String {
    let has = |q| measured.get(q).is_some();
    if has(Quantity::T) && has(Quantity::R) {
        return "measured R/T".into();
    }
    if has(Quantity::Psi) && has(Quantity::Del) {
        return "measured Ψ/Δ".into();
    }
    let names: Vec<&str> = measured.keys().map(Quantity::name).collect();
    format!("measured {}", names.join("/"))
}

/// Whether a fifth more or less thickness leaves every channel numerically unchanged.
fn thickness_insensitive(request: &Request, result: &FilmFit, stop: &Run) -> bool {
    let media = Media::new(&request.sample);
    let channels: Vec<SolveChannel> = request
        .channels
        .iter()
        .map(|source| SolveChannel {
            quantity: source.quantity,
            values: Vec::new(),
            conditions: conditions_for(source, &result.lambdas, &media),
        })
        .collect();
    let evaluate = SampleEvaluator::new(&channels, stop.stop);
    let film = film_from_fit(&result.fit, &result.lambdas);
    [0.8, 1.2].iter().all(|factor| {
        let calculated = evaluate.evaluate(&film, result.thickness_nm * factor);
        channels.iter().zip(&calculated).all(|(channel, values)| {
            let tolerance = if channel.quantity.is_angular() {
                1e-5
            } else {
                1e-8
            };
            let reference = result.calculated.get(channel.quantity);
            values.iter().enumerate().all(|(point, value)| {
                let expected = reference
                    .and_then(|r| r.get(point).copied())
                    .unwrap_or(f64::NAN);
                channel_difference(channel.quantity, *value, expected).abs() <= tolerance
            })
        })
    })
}

/// The pre-pass for a metal the measurement cannot see through: once a metal is opaque its
/// spectrum stops depending on its thickness, and a search can carry it anywhere. The constants
/// are fitted at the entered thickness; when a fifth either way changes nothing, that thickness
/// is kept and labelled an assumption. None when the thickness is worth solving for after all.
fn opaque_metal_fit(
    request: &Request,
    model: IndexModel,
    hooks: &Hooks,
) -> Result<Option<Characterization>, Stopped> {
    if !model.is_metal()
        || !request.thickness_nm.is_finite()
        || not_above(request.thickness_nm, 0.0)
    {
        return Ok(None);
    }
    hooks.report(Progress::stage("held"))?;
    let held_request = Request {
        fix_thickness: true,
        ..request.clone()
    };
    let Characterization::Fitted(mut held) = characterize_film(&held_request, &hooks.silent())?
    else {
        return Ok(None);
    };
    if !thickness_insensitive(request, &held, hooks) {
        hooks.check()?;
        return Ok(None);
    }
    held.thickness_status = "unresolved";
    held.diagnostics.warnings.push(Warning {
        code: "thicknessUnresolved",
        detail: serde_json::json!({ "assumedNm": request.thickness_nm }),
    });
    Ok(Some(Characterization::Fitted(held)))
}
