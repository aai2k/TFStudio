//! A run: the draws of its trials from one seeded stream, each trial's curve in every environment
//! of the run and its verdict on the specification, the statistics of them all.
//!
//! Every draw comes from one stream, Mulberry32 seeded with the run's seed, so the same seed with
//! the same settings gives the same run. The draws of a chunk of trials are made in order before
//! the chunk's spectra are worked out, which takes nothing from the stream, so the trials a run
//! gives do not depend on how many threads work them out.

use crate::error::MonteCarloError;
use crate::request::{BASE_ENVIRONMENT, Environment, Request, eval_mode};
use crate::spec::{Verdict, judge};
use crate::statistics::{Spread, Statistics};
use crate::trial::{Context, Draws, draws_record};
use serde_json::{Value, json};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use tf_design::Design;
use tf_optics::EvalMode;
use tf_optics::cone::spectrum_in_cone;
use tf_refine::Rng;

/// A batch sets the interval for progress and Stop. Auto uses the default batch and
/// at most that many workers. An explicit budget gives each worker one trial per batch.
const DEFAULT_BATCH: usize = 16;

#[derive(Clone, Copy)]
pub(crate) struct TrialWorkers {
    count: usize,
    pub batch: usize,
}

impl TrialWorkers {
    pub fn new(limit: Option<usize>) -> Self {
        let available = if cfg!(target_arch = "wasm32") {
            1
        } else {
            std::thread::available_parallelism().map_or(1, usize::from)
        };
        let count = available.min(limit.unwrap_or(DEFAULT_BATCH)).max(1);
        Self {
            count,
            batch: limit.map_or(DEFAULT_BATCH, |_| count),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ViewStage {
    DelayGrid,
    DelayTrials,
}

/// What a caller of a run can say to it and hear from it while it goes.
#[derive(Default)]
pub struct Control {
    stop: AtomicBool,
    done: AtomicUsize,
    total: AtomicUsize,
    view_progress: Mutex<Option<(ViewStage, usize)>>,
}

impl Control {
    pub fn new() -> Control {
        Control::default()
    }

    /// Asks the run to end after the chunk of trials under way; its result is the trials done.
    pub fn stop(&self) {
        self.stop.store(true, Ordering::SeqCst);
    }

    /// How many trials are done and how many the run asked for.
    pub fn progress(&self) -> (usize, usize) {
        (
            self.done.load(Ordering::SeqCst),
            self.total.load(Ordering::SeqCst),
        )
    }

    /// The current delay view stage and the number of trials completed in that stage.
    pub fn view_progress(&self) -> Option<(ViewStage, usize)> {
        *self.view_progress.lock().unwrap()
    }

    pub(crate) fn view_finished(&self, stage: ViewStage, done: usize) {
        *self.view_progress.lock().unwrap() = Some((stage, done));
    }

    pub(crate) fn begin(&self, total: usize) {
        *self.view_progress.lock().unwrap() = None;
        self.total.store(total, Ordering::SeqCst);
    }

    pub(crate) fn finished(&self, done: usize) {
        self.done.store(done, Ordering::SeqCst);
    }

    pub(crate) fn is_stopped(&self) -> bool {
        self.stop.load(Ordering::SeqCst)
    }
}

/// A seed for a run that was not given one, from the clock.
fn random_seed() -> u32 {
    let now = web_time::SystemTime::now()
        .duration_since(web_time::UNIX_EPOCH)
        .unwrap_or_default();
    1 + (now.subsec_nanos() ^ (now.as_secs() as u32)) % u32::MAX
}

/// The requested quantity and polarization of the design in `mode`, on the run's grid.
fn curve(context: &Context, design: &Design, mode: EvalMode) -> Result<Vec<f64>, MonteCarloError> {
    let request = &context.request;
    spectrum_curve(
        design,
        &context.lambdas_nm,
        SpectrumReading {
            theta_deg: request.params.theta_deg,
            mode,
            polarization: &request.params.polarization,
            quantity: request.options.quantity,
        },
    )
}

pub(crate) struct SpectrumReading<'a> {
    pub theta_deg: f64,
    pub mode: EvalMode,
    pub polarization: &'a str,
    pub quantity: char,
}

pub(crate) fn spectrum_curve(
    design: &Design,
    wavelengths_nm: &[f64],
    reading: SpectrumReading<'_>,
) -> Result<Vec<f64>, MonteCarloError> {
    let result = spectrum_in_cone(design, wavelengths_nm, reading.theta_deg, reading.mode)?;
    let part = match reading.polarization {
        "s" => result.s,
        "p" => result.p,
        _ => result.average,
    };
    Ok(match reading.quantity {
        'T' => part.transmittance,
        'A' => part.absorptance,
        _ => part.reflectance,
    })
}

struct Evaluated {
    runs: Vec<Vec<f64>>,
    verdict: Option<Verdict>,
    record: Option<Value>,
}

// Trial `number` (from 1), drawn as `draws`: its curve in each spread, its verdict on the
// specification and its record.
fn evaluate_trial(
    context: &Context,
    spreads: &[Arc<Environment>],
    draws: &Draws,
    number: usize,
) -> Result<Evaluated, MonteCarloError> {
    let request = &context.request;
    let runs = spreads
        .iter()
        .map(|env| {
            let design = context.trial_design(draws, Some(env));
            curve(context, &design, env.eval_mode)
        })
        .collect::<Result<Vec<_>, _>>()?;
    let verdict = judge(context, draws);
    let record = request.options.record_trials.then(|| {
        draws_record(
            context,
            draws,
            number,
            verdict.as_ref().map_or(Value::Null, |v| v.spec.clone()),
        )
    });
    Ok(Evaluated {
        runs,
        verdict,
        record,
    })
}

// The trials `drawn`, the first of them trial `first` (from 0), in trial order.
fn evaluate_chunk(
    context: &Context,
    spreads: &[Arc<Environment>],
    drawn: &[Draws],
    first: usize,
    workers: TrialWorkers,
) -> Result<Vec<Evaluated>, MonteCarloError> {
    let evaluate =
        |index, draws: &Draws| evaluate_trial(context, spreads, draws, first + index + 1);
    if spreads.is_empty()
        && (!context.request.options.evaluate_spec || context.request.options.qualifiers.is_empty())
    {
        return drawn
            .iter()
            .enumerate()
            .map(|(i, draws)| evaluate(i, draws))
            .collect();
    }
    ordered_chunk(drawn, workers, evaluate)
}

/// Evaluate each input independently, returning values in the original order.
pub(crate) fn ordered_chunk<I: Sync, O: Send>(
    inputs: &[I],
    workers: TrialWorkers,
    evaluate: impl Fn(usize, &I) -> Result<O, MonteCarloError> + Sync,
) -> Result<Vec<O>, MonteCarloError> {
    let threads = workers.count.min(inputs.len());
    if threads <= 1 {
        return inputs
            .iter()
            .enumerate()
            .map(|(k, input)| evaluate(k, input))
            .collect();
    }
    let per_thread = inputs.len().div_ceil(threads);
    let evaluate = &evaluate;
    std::thread::scope(|scope| {
        let handles: Vec<_> = inputs
            .chunks(per_thread)
            .enumerate()
            .map(|(part, slice)| {
                std::thread::Builder::new().spawn_scoped(scope, move || {
                    slice
                        .iter()
                        .enumerate()
                        .map(|(k, input)| evaluate(part * per_thread + k, input))
                        .collect::<Result<Vec<_>, _>>()
                })
            })
            .collect::<Result<_, _>>()
            .map_err(|error| {
                MonteCarloError::Request(format!("Cannot start trial workers: {error}"))
            })?;
        let mut all = Vec::with_capacity(inputs.len());
        for handle in handles {
            all.extend(handle.join().expect("a trial thread panicked")?);
        }
        Ok(all)
    })
}

/// The environments whose spread the run computes: those the request lists, or environment 1
/// alone on a design without environments.
fn spread_environments(request: &Request) -> Vec<Arc<Environment>> {
    if request.options.samples_only {
        return Vec::new();
    }
    match &request.environments {
        Some(environments) => environments.spreads.clone(),
        None => vec![Arc::new(Environment {
            id: BASE_ENVIRONMENT.to_string(),
            number: 1,
            name: None,
            eval_mode: request.options.eval_mode,
            seen: None,
        })],
    }
}

// Each spread before any trial: the curve of the design that environment sees without errors.
fn theories(
    context: &Context,
    spreads: &[Arc<Environment>],
) -> Result<Vec<Spread>, MonteCarloError> {
    let request = &context.request;
    let zero = Draws {
        thickness_front: vec![0.0; request.design.front_layers.len()],
        thickness_back: vec![0.0; request.design.back_layers.len()],
        n_front: vec![0.0; request.design.front_layers.len()],
        k_front: vec![0.0; request.design.front_layers.len()],
        n_back: vec![0.0; request.design.back_layers.len()],
        k_back: vec![0.0; request.design.back_layers.len()],
    };
    spreads
        .iter()
        .map(|env| {
            let design = context.trial_design(&zero, Some(env));
            let values = curve(context, &design, env.eval_mode)?;
            Ok(Spread::open(
                env.clone(),
                context.lambdas_nm.clone(),
                values,
            ))
        })
        .collect()
}

/// Runs the request and gives its result: `{ lambda, theory, mean, stdev, lower, upper, envLower,
/// envUpper, nTrials, char, seed, settings, spec, trials, environments }` (the curves of the
/// first spread, then those of each in `environments`). `control` hears the trials done and can
/// end the run early, which gives the result of the first trials, the same as a run of that many
/// with the same seed.
///
/// # Errors
/// A material that does not resolve, or a stack the kernel refuses.
pub fn run(request: Request, control: &Control) -> Result<Value, MonteCarloError> {
    run_with_control(request, control, |_, _| {})
}

pub fn run_with_control(
    request: Request,
    control: &Control,
    progress: impl FnMut(usize, usize),
) -> Result<Value, MonteCarloError> {
    run_controlled(request, control, None, progress)
}

/// Runs with an external Stop flag and reports the folded trials after each chunk. A stopped run
/// includes the trials already folded, at least one. The requested angle sets the cone axis
/// for the spread. Specification checks use their own angles.
pub fn run_with_progress(
    request: Request,
    stop: &AtomicBool,
    on_progress: impl FnMut(usize, usize),
) -> Result<Value, MonteCarloError> {
    run_controlled(request, &Control::new(), Some(stop), on_progress)
}

fn run_controlled(
    request: Request,
    control: &Control,
    external_stop: Option<&AtomicBool>,
    mut on_progress: impl FnMut(usize, usize),
) -> Result<Value, MonteCarloError> {
    let seed = request.options.seed.unwrap_or_else(random_seed);
    let workers = TrialWorkers::new(request.options.threads);
    let context = Context::new(request)?;
    let spreads = spread_environments(&context.request);
    let mut statistics = Statistics::open(&context.request, theories(&context, &spreads)?);
    let total = context.request.options.trials;
    control.begin(total);
    let mut rng = Rng::new(seed);
    let mut done = 0;
    let cancelled = || external_stop.is_some_and(|flag| flag.load(Ordering::SeqCst));
    while done < total {
        if done > 0 && cancelled() {
            break;
        }
        let count = if cancelled() {
            1
        } else {
            workers.batch.min(total - done)
        };
        let drawn: Vec<Draws> = (0..count).map(|_| context.draw(&mut rng)).collect();
        for trial in evaluate_chunk(&context, &spreads, &drawn, done, workers)? {
            statistics.fold(&trial.runs, trial.verdict.as_ref(), trial.record);
            done += 1;
            if cancelled() {
                break;
            }
        }
        control.finished(done);
        on_progress(done, total);
        if control.is_stopped() {
            break;
        }
    }
    let worker_limit = context.request.options.threads.map(|_| workers.count);
    Ok(statistics.result(&context.request, seed, worker_limit))
}

/// The curve of the trial a record holds, in the environment the payload names (environment 1
/// where it names none), and the design's own curve there without errors:
/// `{ lambda, values, design }`.
///
/// # Errors
/// A request that cannot be read, a material that does not resolve, or a stack the kernel refuses.
pub fn trial_curve(
    payload: &Value,
    catalogs: Option<Arc<tf_materials::Catalogs>>,
) -> Result<Value, MonteCarloError> {
    let request = Request::from_json(payload, catalogs.clone())?;
    let record = payload.get("record").cloned().unwrap_or(Value::Null);
    let environment = payload
        .get("environment")
        .filter(|e| !e.is_null())
        .map(|e| Environment::from_json(e, &catalogs))
        .transpose()?;
    let mode = environment.as_ref().map_or_else(
        || eval_mode(&request.options.eval_mode_name),
        |e| e.eval_mode,
    );
    let mut context = Context::new(request)?;
    context.has_index_errors = !record.get("dnF").is_none_or(Value::is_null)
        || !record.get("dnB").is_none_or(Value::is_null);
    let of = |held: &Value| -> Result<Vec<f64>, MonteCarloError> {
        let design = context.trial_design(&context.draws_from_record(held), environment.as_ref());
        curve(&context, &design, mode)
    };
    Ok(json!({ "lambda": context.lambdas_nm, "values": of(&record)?, "design": of(&json!({}))? }))
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;

    #[test]
    fn trial_workers_preserve_input_order_and_use_the_configured_budget() {
        use std::collections::HashSet;

        let workers = TrialWorkers { count: 3, batch: 7 };
        let records = [41, 12, 73, 7, 5, 28, 16];
        let results = ordered_chunk(&records, workers, |index, &trial| {
            Ok((index, trial, std::thread::current().id()))
        })
        .unwrap();
        let ordered = results.iter().map(|&(index, trial, _)| (index, trial));
        assert!(ordered.eq(records.into_iter().enumerate()));
        let threads: HashSet<_> = results.iter().map(|&(_, _, thread)| thread).collect();
        assert_eq!(threads.len(), workers.count);
    }
}
