//! Coupled-cavity comb seeds for targets with several pass bands, each refined at the floor and
//! grown by the probe needle.
//!
//! A stack of equal periods of one thick cavity layer and one thin reflector layer is never an
//! absentee, so it has a stop band at every order
//!
//! ```text
//! m = 2 (n_c d_c cos t_c + n_r d_r cos t_r) / lambda
//! ```
//!
//! and a pass band between each two (Macleod, Thin-Film Optical Filters, 5th ed., 2018, pp. 208-211
//! and 286-297). The comb is written down from the target:
//!
//! 1. It applies when every point of the optical merit is a pass point (T = 1 or R = 0) or a stop
//!    point (T = 0 or R = 1), with at least two runs of pass points between stop points in
//!    wavelength order.
//! 2. Cavity and reflector are the pool's highest and lowest index materials, each way round. The
//!    reflector is the floor thick, and twice the floor while that does not pass a quarter wave at
//!    the middle of the target's range; without a floor the first is a fifth of that quarter wave.
//! 3. The cavity thickness maximizes the fit S(d_c) = sum w s cos(2 pi m) / sum w, s = +1 at stop
//!    points and -1 at pass points, over the range where the orders across the target spread by at
//!    least P - 1 and at most 2P (P pass runs). The two best local maxima with S > 0 are kept.
//! 4. Seeds: 4, 6 and 8 cavities with a reflector between each two, without and with a reflector at
//!    each end.
//! 5. Every seed is refined; seeds that refine to an earlier seed's design go.
//! 6. Every remaining seed is grown by the probe needle up to the layer cap, each run on its own
//!    trace so one seed's plateau does not stop another.
//!
//! Nothing here draws random numbers, so the result is the same on any number of threads.

use super::evaluator::{Evaluator, Spec};
use super::film::{Film, Held, not_above, same_design};
use super::needle::probe_needle_run;
use super::points::{Point, PointKind, n_cos, pass_runs, target_points};
use super::prep::Item;
use super::run::Run;
use super::trace::{Keeper, Log};
use crate::error::SynthError;

/// Cavity thicknesses kept per cavity, reflector and thickness.
pub const PERIODS: usize = 2;
/// The reflector at 1 and 2 floors.
pub const THICK_MULT: [f64; 2] = [1.0, 2.0];
pub const CAVITIES: [usize; 3] = [4, 6, 8];
/// Without and with end reflectors.
pub const ENDS: [bool; 2] = [false, true];
/// A scan step moves an order by 1/64 at most.
pub const STEPS_PER_ORDER: f64 = 64.0;
/// Without a floor the first reflector is a quarter wave over this.
pub const NO_FLOOR_DIVISOR: f64 = 5.0;
/// Candidates tried per scan with a floor.
pub const GROW_TRIES: usize = 10;

const TWO_PI: f64 = 2.0 * std::f64::consts::PI;

/// Where the comb applies.
#[derive(Clone, Debug)]
pub struct CombApplies {
    pub on: bool,
    /// `notPassStop` when some optical row or point is neither a pass nor a stop target,
    /// `passRuns` with fewer than two pass runs; none when the comb runs.
    pub why: Option<&'static str>,
    pub pass_runs: usize,
    pub points: Vec<Point>,
}

pub fn comb_applies(spec: &Spec) -> CombApplies {
    let (points, all_pass_stop) = target_points(spec);
    let runs = pass_runs(&points, all_pass_stop);
    let why = if !all_pass_stop {
        Some("notPassStop")
    } else if runs < 2 {
        Some("passRuns")
    } else {
        None
    };
    CombApplies {
        on: why.is_none(),
        why,
        pass_runs: runs,
        points,
    }
}

/// The index of the entry of largest key and of smallest key, the first listed on ties.
fn extremes<T>(list: &[T], key: impl Fn(&T) -> f64) -> (usize, usize) {
    let (mut hi, mut lo) = (0, 0);
    for (i, x) in list.iter().enumerate() {
        if key(x) > key(&list[hi]) {
            hi = i;
        }
        if key(x) < key(&list[lo]) {
            lo = i;
        }
    }
    (hi, lo)
}

struct Term {
    /// The cavity's order per nm of cavity.
    a: f64,
    /// The reflector's order.
    b: f64,
    /// The signed weight, + at a stop point and - at a pass point.
    ws: f64,
}

fn order_terms(
    spec: &Spec,
    points: &[Point],
    cavity: &str,
    reflector: &str,
    reflector_nm: f64,
) -> Vec<Term> {
    points
        .iter()
        .map(|p| Term {
            a: 2.0 * n_cos(spec, cavity, p) / p.lam,
            b: 2.0 * n_cos(spec, reflector, p) * reflector_nm / p.lam,
            ws: p.weight * if p.kind == PointKind::Stop { 1.0 } else { -1.0 },
        })
        .collect()
}

/// The fit at cavity thickness `d` (nm), and whether the orders across the target spread by at
/// least P - 1 and at most 2P.
fn fit_at(terms: &[Term], sum_w: f64, d: f64, p: f64) -> (f64, bool) {
    let (mut s, mut mlo, mut mhi) = (0.0, f64::INFINITY, f64::NEG_INFINITY);
    for t in terms {
        let m = t.a * d + t.b;
        s += t.ws * (TWO_PI * m).cos();
        mlo = mlo.min(m);
        mhi = mhi.max(m);
    }
    let spread = mhi - mlo;
    (s / sum_w, spread >= p - 1.0 && spread <= 2.0 * p)
}

#[derive(Clone, Copy)]
struct Peak {
    dc: f64,
    s: f64,
}

/// Kept in order of S, ties to the thinner cavity, at most `max`.
fn keep_peak(best: &mut Vec<Peak>, peak: Peak, max: usize) {
    let k = best.iter().position(|b| b.s < peak.s).unwrap_or(best.len());
    best.insert(k, peak);
    best.truncate(max);
}

/// The [`PERIODS`] cavity thicknesses (nm) of best fit, best first. The scan runs on d = (g + 1) h,
/// h moving the fastest point's order by 1/64, up to where the orders of the fastest and slowest
/// points alone differ by 2P. Empty when every point has the same order per nm.
pub fn comb_periods(
    spec: &Spec,
    points: &[Point],
    cavity: &str,
    reflector: &str,
    reflector_nm: f64,
    runs: usize,
) -> Vec<f64> {
    if points.is_empty() {
        return Vec::new();
    }
    let terms = order_terms(spec, points, cavity, reflector, reflector_nm);
    let (hi, lo) = extremes(&terms, |t| t.a);
    let (hi, lo) = (&terms[hi], &terms[lo]);
    if not_above(hi.a, lo.a) {
        return Vec::new();
    }
    let p = runs as f64;
    let sum_w: f64 = points.iter().map(|q| q.weight).sum();
    let h = 1.0 / (STEPS_PER_ORDER * hi.a);
    let ng = ((2.0 * p + lo.b - hi.b) / (hi.a - lo.a) / h).trunc() as i64 + 2;
    let at = |g: i64| fit_at(&terms, sum_w, (g + 1) as f64 * h, p);
    let mut best: Vec<Peak> = Vec::new();
    let (mut prev, mut cur) = (at(0), at(1));
    let mut g = 1;
    while g + 1 < ng {
        let next = at(g + 1);
        if cur.1 && cur.0 > 0.0 && cur.0 > prev.0 && cur.0 >= next.0 {
            keep_peak(
                &mut best,
                Peak {
                    dc: (g + 1) as f64 * h,
                    s: cur.0,
                },
                PERIODS,
            );
        }
        prev = cur;
        cur = next;
        g += 1;
    }
    best.into_iter().map(|b| b.dc).collect()
}

/// A comb seed: cavity and reflector materials, the cavity count, whether the reflectors close the
/// ends, and the thicknesses.
#[derive(Clone, Debug, PartialEq)]
pub struct Seed {
    pub cavity: String,
    pub reflector: String,
    pub count: usize,
    pub ends: bool,
    pub reflector_nm: f64,
    pub dc: f64,
}

/// The grid wavelength nearest the middle of the points' range, the shorter on ties, nm.
fn middle_lambda(spec: &Spec, points: &[Point]) -> f64 {
    let (hi, lo) = extremes(points, |p| p.lam);
    let mid = 0.5 * (points[lo].lam + points[hi].lam);
    let mut best = spec.lambdas[0];
    for &lam in &spec.lambdas {
        if (lam - mid).abs() < (best - mid).abs() {
            best = lam;
        }
    }
    best
}

/// The reflector thicknesses, nm. Past a quarter wave a thicker reflector reflects less, so a
/// multiple beyond it is not tried; the first thickness always is.
fn reflector_thicknesses(spec: &Spec, reflector: &str, lam_mid: f64) -> Vec<f64> {
    let qw = lam_mid / (4.0 * spec.n(reflector, lam_mid));
    let t0 = if spec.floor > 0.0 {
        spec.floor
    } else {
        qw / NO_FLOOR_DIVISOR
    };
    let mut out = Vec::new();
    for (j, mult) in THICK_MULT.iter().enumerate() {
        if j == 0 || t0 * mult <= qw {
            out.push(t0 * mult);
        } else {
            break;
        }
    }
    out
}

fn side_seeds(
    spec: &Spec,
    points: &[Point],
    runs: usize,
    lam_mid: f64,
    cavity: &str,
    reflector: &str,
) -> Vec<Seed> {
    let mut out = Vec::new();
    for reflector_nm in reflector_thicknesses(spec, reflector, lam_mid) {
        for dc in comb_periods(spec, points, cavity, reflector, reflector_nm, runs) {
            if dc < spec.floor {
                continue;
            }
            for count in CAVITIES {
                for ends in ENDS {
                    out.push(Seed {
                        cavity: cavity.into(),
                        reflector: reflector.into(),
                        count,
                        ends,
                        reflector_nm,
                        dc,
                    });
                }
            }
        }
    }
    out
}

/// The seeds, with cavity and reflector the pool's highest and lowest index at the reference
/// wavelength. Order: high-index cavity first, reflector thickness, period (best fit first), cavity
/// count, ends.
pub fn comb_seeds(spec: &Spec, points: &[Point], runs: usize) -> Vec<Seed> {
    if points.is_empty() || spec.pool.is_empty() {
        return Vec::new();
    }
    let (hi, lo) = extremes(&spec.pool, |id| spec.n_ref(id));
    let (hi, lo) = (spec.pool[hi].as_str(), spec.pool[lo].as_str());
    let lam_mid = middle_lambda(spec, points);
    let mut seeds = side_seeds(spec, points, runs, lam_mid, hi, lo);
    seeds.extend(side_seeds(spec, points, runs, lam_mid, lo, hi));
    seeds
}

/// `count` cavities with a reflector between each two and, with ends, one outside each end. Index 0
/// faces the incident medium.
pub fn build_seed(seed: &Seed) -> Vec<Film> {
    let mirror = || Film::new(&seed.reflector, seed.reflector_nm);
    let mut layers = if seed.ends {
        vec![mirror()]
    } else {
        Vec::new()
    };
    for k in 0..seed.count {
        if k > 0 {
            layers.push(mirror());
        }
        layers.push(Film::new(&seed.cavity, seed.dc));
    }
    if seed.ends {
        layers.push(mirror());
    }
    layers
}

/// A comb seed grown by the probe needle: the design it ends on, the run's own trace points and the
/// best design it kept within the layer cap.
#[derive(Clone, Debug)]
pub struct Grown {
    pub layers: Vec<Film>,
    pub mf: f64,
    pub points: Vec<(f64, usize)>,
    pub kept: Option<Held>,
}

/// The probe needle's growth of a refined seed: the run has its own trace, so the stop rule reads
/// this run only, and its own keeper of the best design within the layer cap. Bounded by the layer
/// cap, so a job runs it without polling for a stop.
pub fn grow_seed(ev: &Evaluator, layers: &[Film]) -> Grown {
    let spec = ev.spec();
    let mut log = Log {
        keep: Some(Keeper::new(spec.max_layers)),
        ..Log::default()
    };
    let tries = if spec.floor > 0.0 { GROW_TRIES } else { 1 };
    let r = probe_needle_run(
        ev,
        layers,
        tries,
        spec.max_layers,
        &mut log,
        spec.target_mf,
        &|| false,
    );
    Grown {
        layers: r.layers,
        mf: r.mf,
        points: log.trace.points,
        kept: log.keep.and_then(|k| k.held()),
    }
}

/// The comb's result: the best grown design (it may pass the layer cap), the seed counts and why the
/// comb did not run or stopped early (`notPassStop`, `passRuns`, `noPeriod`, `stopped`).
#[derive(Clone, Debug, Default)]
pub struct Combed {
    pub grown: Option<Held>,
    pub kept: Option<Held>,
    pub distinct: usize,
    pub why: Option<&'static str>,
}

/// Every seed refined to the end, recorded in seed order; a seed whose refined design an earlier
/// kept seed reached is dropped.
fn refine_seeds(run: &mut Run<'_>, seeds: &[Seed]) -> Result<Vec<(Held, usize)>, SynthError> {
    let spec = run.spec();
    let items: Vec<Item> = seeds
        .iter()
        .map(|s| Item::new(build_seed(s), None))
        .collect();
    let refined = run.runner.rung(&spec, items, spec.refine.max_iter)?;
    let n_ref = |m: &str| spec.n_ref(m);
    let mut distinct: Vec<(Held, usize)> = Vec::new();
    for (seed, item) in refined.into_iter().enumerate() {
        let held = Held {
            layers: item.layers,
            mf: item.part.mf,
        };
        run.log.record(held.mf, &held.layers);
        if !distinct.iter().any(|(d, _)| same_design(&n_ref, &held, d)) {
            distinct.push((held, seed));
        }
    }
    Ok(distinct)
}

/// Each distinct seed grown, best refined first; in that order each run's trace is appended to the
/// run's and its kept design offered to the keeper. The best grown design, ties to the earlier run.
fn grow_seeds(run: &mut Run<'_>, ranked: &[(Held, usize)]) -> Result<Held, SynthError> {
    let spec = run.spec();
    let grown = run.runner.grow(
        &spec,
        ranked.iter().map(|(h, _)| h.layers.clone()).collect(),
    )?;
    let mut best = 0;
    for (i, g) in grown.iter().enumerate() {
        run.log.trace.append(&g.points);
        if let (Some(kept), Some(keep)) = (&g.kept, run.log.keep.as_mut()) {
            keep.offer(kept.mf, &kept.layers);
        }
        if g.mf < grown[best].mf {
            best = i;
        }
    }
    let g = &grown[best];
    Ok(Held {
        layers: g.layers.clone(),
        mf: g.mf,
    })
}

/// The seeds, or why there are none (`notPassStop`, `passRuns`, `noPeriod`).
fn comb_plan(spec: &Spec) -> (Vec<Seed>, Option<&'static str>) {
    let applies = comb_applies(spec);
    if !applies.on {
        return (Vec::new(), applies.why);
    }
    let seeds = comb_seeds(spec, &applies.points, applies.pass_runs);
    let why = seeds.is_empty().then_some("noPeriod");
    (seeds, why)
}

/// The comb. Refined seeds and grown runs go to the run's trace; the refined seeds and each
/// growth's kept design are offered to the run's keeper, the keeper the caller sets for the comb,
/// so they are there when a job does not come back.
pub fn run_comb(run: &mut Run<'_>) -> Result<Combed, SynthError> {
    let spec = run.spec();
    let (seeds, why) = comb_plan(&spec);
    let mut out = Combed::default();
    if why.is_some() || run.stopped() {
        out.why = why.or(Some("stopped"));
        return Ok(out);
    }
    if run.log.keep.is_none() {
        run.log.keep = Some(Keeper::new(spec.max_layers));
    }
    let mut ranked = refine_seeds(run, &seeds)?;
    ranked.sort_by(|x, y| {
        x.0.mf
            .partial_cmp(&y.0.mf)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then(x.1.cmp(&y.1))
    });
    out.distinct = ranked.len();
    if run.stopped() {
        out.kept = run.log.keep.as_ref().and_then(Keeper::held);
        out.why = Some("stopped");
        return Ok(out);
    }
    out.grown = Some(grow_seeds(run, &ranked)?);
    out.kept = run.log.keep.as_ref().and_then(Keeper::held);
    Ok(out)
}
