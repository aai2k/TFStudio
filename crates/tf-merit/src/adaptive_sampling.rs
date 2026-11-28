//! The sample counts a run scores on, and the densifying of a range target's grid for a narrow
//! spectral feature.

use crate::context::Context;
use crate::fringe::with_fringe_sample_counts;
use crate::operand::{Kind, Operand};
use crate::sampling::operand_sample_lambdas;
use tf_design::Design;

/// The settings of the adaptive sampling that finds narrow spectral features.
const PROBE_STEP_NM: f64 = 0.25;
/// Features that rise or fall less than this, as a fraction, are ignored.
const MIN_PROMINENCE: f64 = 0.02;
/// Samples wanted across the narrowest feature.
const SAMPLES_PER_FEATURE: f64 = 4.0;
/// The most samples one row is densified to.
const MAX_POINTS: f64 = 2001.0;
/// The most probe evaluations of one row.
const MAX_PROBE: usize = 12001;
/// How much finer than the row's own grid the probe is.
const PROBE_VS_NOMINAL: f64 = 4.0;

/// The prominence-based width, nm, of the extremum at probe index `i`, none where it is not one
/// or rises less than `MIN_PROMINENCE` above its surroundings. A minimum is handled in the
/// sign-normalized space `s = sgn * value`, which reduces it to the maximum case.
fn feature_width(v: &[f64], i: usize, probe_step: f64) -> Option<f64> {
    let vi = v[i];
    let is_max = vi >= v[i - 1] && vi >= v[i + 1];
    let is_min = vi <= v[i - 1] && vi <= v[i + 1];
    if !is_max && !is_min {
        return None;
    }
    let sgn = if is_max { 1.0 } else { -1.0 };
    let si = sgn * vi;
    // The lowest level reached walking out from the extremum until the curve rises above it
    // again: the local baseline on that side.
    let baseline = |direction: isize| {
        let mut base = si;
        let mut j = i as isize + direction;
        while j >= 0 && (j as usize) < v.len() {
            let s = sgn * v[j as usize];
            if s > si {
                break;
            }
            base = base.min(s);
            j += direction;
        }
        base
    };
    let prominence = si - baseline(-1).max(baseline(1));
    if prominence.is_nan() || prominence < MIN_PROMINENCE {
        return None;
    }
    // The contiguous span, in samples, where the curve stays at or above half the prominence.
    let level = si - prominence * 0.5;
    let (mut l, mut r) = (i, i);
    while l > 0 && sgn * v[l] >= level {
        l -= 1;
    }
    while r < v.len() - 1 && sgn * v[r] >= level {
        r += 1;
    }
    Some(probe_step.max((r - l) as f64 * probe_step))
}

/// The sample count that resolves the narrowest feature a range target's uniform grid steps over,
/// or none where there is none (or the count would not rise).
fn adaptive_count(op: &Operand, context: &Context) -> Option<f64> {
    let (a, b) = (op.lambda_start, op.lambda_end);
    let width = (b - a).abs();
    if width.is_nan() || width <= 0.0 {
        return None;
    }
    let current = operand_sample_lambdas(op).len();
    if current < 2 {
        return None;
    }
    let nominal_step = width / (current - 1) as f64;
    let (channel, pol) = op.reads()?;
    let low = a.min(b);
    let probe_target = PROBE_STEP_NM.min(nominal_step / PROBE_VS_NOMINAL);
    let probes = ((width / probe_target).round() as usize + 1).min(MAX_PROBE);
    if probes <= current {
        return None;
    }
    let probe_step = width / (probes - 1) as f64;
    let lambdas: Vec<f64> = (0..probes).map(|i| low + probe_step * i as f64).collect();
    let v = context.property(&lambdas, op.aoi_deg, pol, channel).ok()?;
    let narrowest = (1..probes - 1)
        .filter_map(|i| feature_width(&v, i, probe_step))
        .fold(f64::INFINITY, f64::min);
    // Only where the feature is narrower than the grid steps over it.
    if !narrowest.is_finite() || narrowest >= nominal_step {
        return None;
    }
    let desired = probe_step.max(narrowest / SAMPLES_PER_FEATURE);
    let needed = (width / desired).round() + 1.0;
    let count = MAX_POINTS.min((current as f64).max(needed));
    (count > current as f64).then_some(count)
}

/// The rows a run launches with: the sample count the design's fringes need, then each range
/// target whose band hides a feature narrower than its step given the uniform count that
/// resolves it (Macleod, Thin-Film Optical Filters 5th ed., on the sampling of a merit). A
/// range target's merit is the RMS over a uniform grid, so a feature between two samples has no
/// value and no gradient and the refinement cannot suppress it.
pub fn densify_for_run(rows: Vec<Operand>, design: &Design) -> Vec<Operand> {
    let Ok(context) = Context::new(design) else {
        return rows;
    };
    let sized = with_fringe_sample_counts(&rows, &context);
    sized
        .into_iter()
        .map(|mut op| {
            if op.enabled
                && matches!(op.kind, Kind::RangeTarget(_))
                && let Some(count) = adaptive_count(&op, &context)
            {
                op.ramp_points = Some(count);
            }
            op
        })
        .collect()
}
