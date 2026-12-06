//! The true extremum of a band-extremum row over its band: the wavelength of the band's
//! maximum or minimum (MXW*, MNW*) and the worst case (TMN to AMX).
//!
//! T, 1 - R and A share one denominator, `(eta0 B + C)(eta0 B + C)*` (Macleod, Thin-Film
//! Optical Filters 5th ed., eqs 2.123-2.126, p. 45), which varies only on the fringe scale
//! of the stack (Tikhonravov, Appl. Opt. 32, 5417 (1993)). A narrow peak of T, 1 - R or A is
//! a near-zero of that denominator, and close to one `1/P` is nearly a parabola in
//! wavelength. The search therefore runs on `g = 1/P` for a row that looks for a peak of
//! `P` and on `g = -1/P` for one that looks for a dip; both are monotone in the row's
//! quantity.
//!
//! 1. A uniform grid over the band, low end first: the row's own grid, made finer where the
//!    design's fringes are finer than it, to three samples per fringe.
//! 2. Every local minimum of `g` on the grid gets one evaluation at the vertex of the
//!    parabola through its three samples. Under the polarization average at oblique
//!    incidence, so does every local minimum of each polarization's own `g`, since an s or a
//!    p resonance can hide in the average.
//! 3. Brent's method refines, inside the two cells around it, each minimum whose vertex
//!    value, less twice the parabola's misfit there, could still beat the best value found.
//! 4. A band end is the extremum unless `g` still falls just inside it.
//!
//! Two peaks closer than about two steps can read as one; the row's Step sets the step. The
//! extremum found is located to about 1e-6 nm. A sample with no value leaves the extremum
//! unknown: NaN.

use std::cell::RefCell;

use tf_optics::{cone::MeritConeGrid, resolve_eval_mode};

use crate::context::{Context, cone_channel};
use crate::error::RowError;
use crate::line_minimum::{Parabola, Point, Start, brent_minimum, local_minima};
use crate::operand::{Channel, Operand, Pol};
use crate::sampling::{
    band_grid_of_count, band_of, extremum_grid_count, extremum_search_count, looks_for_peak,
    sample_count_override,
};

/// Location tolerance of the refinement, nm.
const LOCATE_TOL_NM: f64 = 1e-6;
const MAX_REFINE_EVALS: usize = 60;
/// How far below its vertex value a minimum may lie, in units of the parabola's misfit at the
/// vertex. The misfit at one point understates it elsewhere in the two cells.
const MISFIT_REACH: f64 = 2.0;

/// The extremum of a row: its wavelength in nm and the value of the row's fraction there.
#[derive(Clone, Copy, Debug)]
pub struct Extremum {
    pub lambda_nm: f64,
    pub value: f64,
}

/// What a row looks for.
struct Spec {
    channel: Channel,
    pol: Pol,
    peak: bool,
}

fn spec_of(op: &Operand) -> Option<Spec> {
    op.kind.extremum().map(|search| Spec {
        channel: search.channel,
        pol: op.pol,
        peak: looks_for_peak(search.channel, search.lowest),
    })
}

/// The quantity whose narrow peaks are resonances: T, 1 - R or A.
fn peak_of(channel: Channel, c: f64) -> f64 {
    if channel == Channel::R { 1.0 - c } else { c }
}

/// `Math.max(x, floor)`, which is NaN where `x` is.
fn at_least(x: f64, floor: f64) -> f64 {
    if x.is_nan() { x } else { x.max(floor) }
}

/// The samples and the function the search runs on.
struct Search<'a> {
    lambdas: Vec<f64>,
    g_values: Vec<f64>,
    polarized: Option<[Vec<f64>; 2]>,
    g_at: &'a dyn Fn(f64) -> f64,
}

/// A probe at the vertex of a parabola through three samples.
struct Probe {
    i: usize,
    vertex: Option<(f64, f64)>,
    x: f64,
    g: f64,
    misfit: f64,
}

fn refine(f: &dyn Fn(f64) -> f64, a: f64, b: f64, start: Start) -> Point {
    brent_minimum(f, a, b, start, LOCATE_TOL_NM, MAX_REFINE_EVALS)
}

/// A band end that is a grid minimum: the end itself, unless `g` still falls one probe
/// inside it, in which case the minimum in the end cell.
fn refine_end(search: &Search, i: usize) -> Option<Point> {
    let (lams, gv) = (&search.lambdas, &search.g_values);
    let inward: isize = if i == 0 { 1 } else { -1 };
    let j = (i as isize + inward) as usize;
    let probe = lams[i] + inward as f64 * 1e-3 * (lams[j] - lams[i]).abs();
    let g_probe = (search.g_at)(probe);
    if g_probe >= gv[i] {
        return None;
    }
    Some(refine(
        search.g_at,
        lams[i].min(lams[j]),
        lams[i].max(lams[j]),
        Start {
            x: probe,
            fx: g_probe,
            w: lams[i],
            fw: gv[i],
            v: lams[j],
            fv: gv[j],
        },
    ))
}

/// One evaluation of the row's `g` at the vertex of the parabola through samples `i - 1`,
/// `i` and `i + 1` of `gs` (the row's `g` or one polarization's), with the misfit of the row's
/// own parabola there.
fn vertex_probe(search: &Search, i: usize, gs: &[f64], is_row: bool) -> Probe {
    let (lams, gv) = (&search.lambdas, &search.g_values);
    let own = Parabola::through(lams, gs, i);
    let row = if is_row {
        None
    } else {
        Some(Parabola::through(lams, gv, i))
    };
    let u = if own.convex() { own.vertex() } else { lams[i] };
    if !(u > lams[i - 1] && u < lams[i + 1]) || u == lams[i] {
        return Probe {
            i,
            vertex: None,
            x: lams[i],
            g: gv[i],
            misfit: 0.0,
        };
    }
    let gu = (search.g_at)(u);
    let at_u = row.as_ref().unwrap_or(&own).at(u);
    Probe {
        i,
        vertex: Some((u, gu)),
        x: if gu < gv[i] { u } else { lams[i] },
        g: gu.min(gv[i]),
        misfit: (at_u - gu).abs(),
    }
}

/// Brent inside the two cells around a probe, started from its best three samples, or none
/// where the best of them is a cell end: no minimum inside.
fn refine_probe(search: &Search, probe: &Probe) -> Option<Point> {
    let (lams, gv) = (&search.lambdas, &search.g_values);
    let i = probe.i;
    let mut points = vec![
        (lams[i - 1], gv[i - 1]),
        (lams[i], gv[i]),
        (lams[i + 1], gv[i + 1]),
    ];
    if let Some(vertex) = probe.vertex {
        points.push(vertex);
    }
    points.sort_by(|p, q| p.1.partial_cmp(&q.1).unwrap_or(std::cmp::Ordering::Equal));
    let a = lams[i - 1].min(lams[i + 1]);
    let b = lams[i - 1].max(lams[i + 1]);
    let [x, w, v] = [points[0], points[1], points[2]];
    if !(x.0 > a && x.0 < b) {
        return None;
    }
    Some(refine(
        search.g_at,
        a,
        b,
        Start {
            x: x.0,
            fx: x.1,
            w: w.0,
            fw: w.1,
            v: v.0,
            fv: v.1,
        },
    ))
}

/// Probes at the row's interior grid minima and, where s and p differ under the
/// polarization average, at each polarization's: a narrow s resonance on the flank of a broad
/// p one shows in the row's samples only as a shoulder.
fn vertex_probes(search: &Search, minima: &[usize]) -> Vec<Probe> {
    let n = search.lambdas.len();
    let interior = |i: &usize| *i > 0 && *i < n - 1;
    let mut out: Vec<Probe> = minima
        .iter()
        .filter(|i| interior(i))
        .map(|&i| vertex_probe(search, i, &search.g_values, true))
        .collect();
    if let Some(polarized) = &search.polarized {
        for values in polarized {
            for i in local_minima(values).into_iter().filter(interior) {
                out.push(vertex_probe(search, i, values, false));
            }
        }
    }
    out
}

/// The lowest `g` found: on the grid, at the band ends, and by the probes and their
/// refinement, most promising first.
fn search_minimum(search: &Search) -> Point {
    let (lams, gv) = (&search.lambdas, &search.g_values);
    let mut best = Point {
        x: lams[0],
        fx: gv[0],
    };
    for (lam, value) in lams.iter().zip(gv) {
        consider(&mut best, *lam, *value);
    }
    if lams.len() < 3 {
        return best;
    }
    let minima = local_minima(gv);
    for i in [0, lams.len() - 1] {
        if minima.contains(&i)
            && let Some(found) = refine_end(search, i)
        {
            consider(&mut best, found.x, found.fx);
        }
    }
    let reach = |p: &Probe| p.g - MISFIT_REACH * p.misfit;
    let mut probes = vertex_probes(search, &minima);
    probes.sort_by(|p, q| {
        reach(p)
            .partial_cmp(&reach(q))
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    for probe in &probes {
        consider(&mut best, probe.x, probe.g);
    }
    for probe in &probes {
        if reach(probe) > best.fx {
            break;
        }
        if let Some(found) = refine_probe(search, probe) {
            consider(&mut best, found.x, found.fx);
        }
    }
    best
}

/// Keeps `(x, value)` if it is lower than the best so far.
fn consider(best: &mut Point, x: f64, value: f64) {
    if value < best.fx {
        *best = Point { x, fx: value };
    }
}

/// The sample count of the search grid: the count the row carries, or the one the design
/// being evaluated needs.
fn search_count(op: &Operand, ctx: &Context) -> usize {
    sample_count_override(op).unwrap_or_else(|| {
        extremum_search_count(
            op,
            ctx.group_thickness_nm(op.lambda_start.min(op.lambda_end)),
        )
    })
}

pub(crate) fn search_grid_count(op: &Operand, ctx: &Context) -> usize {
    extremum_grid_count(op, Some(search_count(op, ctx)))
}

/// The step, nm, of the grid the row's search starts from on this design: 0 for a band of one
/// sample.
pub(crate) fn search_step_nm(op: &Operand, ctx: &Context) -> f64 {
    let n = search_grid_count(op, ctx);
    if n > 1 {
        (op.lambda_end - op.lambda_start).abs() / (n - 1) as f64
    } else {
        0.0
    }
}

/// Whether an A row reads zero everywhere: nothing it counts absorbs at any grid wavelength
/// (Macleod eq. 2.126 with Re(BC*) = Re(eta_m) through lossless layers), so what the kernel
/// returns there is rounding.
fn is_lossless(ctx: &Context, lambdas: &[f64]) -> bool {
    ctx.absorbing_candidates()
        .iter()
        .all(|material| lambdas.iter().all(|&l| material.nk(l).k == 0.0))
}

/// The row's extremum over its band, or an extremum with NaN for both where a sample has no
/// value. A row that is not a band-extremum row has none.
pub fn find_band_extremum(op: &Operand, ctx: &Context) -> Option<Result<Extremum, RowError>> {
    find_band_extremum_up_to(op, ctx, usize::MAX)
}

pub(crate) fn find_band_extremum_up_to(
    op: &Operand,
    ctx: &Context,
    limit: usize,
) -> Option<Result<Extremum, RowError>> {
    let spec = spec_of(op)?;
    let count = search_grid_count(op, ctx);
    if count > limit {
        return Some(Err(RowError::TooManySamples { limit }));
    }
    let (lo, hi) = band_of(op);
    let lambdas = band_grid_of_count(lo, hi, count);
    if spec.channel == Channel::A && is_lossless(ctx, &lambdas) {
        return Some(Ok(Extremum {
            lambda_nm: lambdas[0],
            value: 0.0,
        }));
    }
    let sign = if spec.peak { 1.0 } else { -1.0 };
    let g = move |c: f64| sign / at_least(peak_of(spec.channel, c), 1e-300);
    let cone = ctx.cone_active().then(|| {
        RefCell::new(MeritConeGrid::new(
            ctx.design(),
            op.aoi_deg,
            resolve_eval_mode(ctx.design()),
        ))
    });
    let fraction_at = |lambda: f64| match &cone {
        Some(grid) => grid
            .borrow_mut()
            .sample(lambda, |spectrum| {
                cone_channel(spectrum, spec.pol, spec.channel)
            })
            .unwrap_or(f64::NAN),
        None => ctx
            .property(&[lambda], op.aoi_deg, spec.pol, spec.channel)
            .map_or(f64::NAN, |values| values[0]),
    };
    let fractions = match &cone {
        Some(grid) => grid
            .borrow_mut()
            .seed(&lambdas, |spectrum| {
                cone_channel(spectrum, spec.pol, spec.channel)
            })
            .map_err(|error| RowError::Optics(error.to_string())),
        None => ctx.property(&lambdas, op.aoi_deg, spec.pol, spec.channel),
    };
    let g_at = |lambda: f64| g(fraction_at(lambda));
    let g_values: Vec<f64> = match fractions {
        Ok(fractions) => fractions.into_iter().map(g).collect(),
        Err(error) => return Some(Err(error)),
    };
    if !g_values.iter().all(|v| v.is_finite()) {
        return Some(Ok(Extremum {
            lambda_nm: f64::NAN,
            value: f64::NAN,
        }));
    }
    let split =
        lambdas.len() >= 3 && spec.pol == Pol::Average && (op.aoi_deg != 0.0 || cone.is_some());
    let polarized = split.then(|| {
        [Pol::S, Pol::P].map(|pol| match &cone {
            Some(grid) => {
                let mut grid = grid.borrow_mut();
                lambdas
                    .iter()
                    .map(|&lambda| {
                        let fraction = grid
                            .sample(lambda, |spectrum| cone_channel(spectrum, pol, spec.channel))
                            .unwrap_or(f64::NAN);
                        g(fraction)
                    })
                    .collect()
            }
            None => ctx
                .property(&lambdas, op.aoi_deg, pol, spec.channel)
                .map(|values| values.into_iter().map(g).collect())
                .unwrap_or_else(|_| vec![f64::NAN; lambdas.len()]),
        })
    });
    let search = Search {
        lambdas,
        g_values,
        polarized,
        g_at: &g_at,
    };
    let best = search_minimum(&search);
    Some(Ok(Extremum {
        lambda_nm: best.x,
        value: fraction_at(best.x),
    }))
}
