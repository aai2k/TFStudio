//! Phase, GD, GDD, TOD and CDC of a design over a wavelength range.
//!
//! The wavelengths are an automatic grid: a uniform step of at most 2000 intervals
//! over the range and no finer than 0.2 nm, refined around the narrow minima of
//! `|c|^2`. GD, GDD and TOD are logarithmic derivatives of the coefficient, so they
//! grow by orders of magnitude over a fraction of a nanometre wherever it passes
//! near a zero; the refinement puts points on both sides of each such minimum, down
//! to 0.01 nm apart, so the excursion is drawn and not stepped over. Values at one
//! wavelength do not depend on any neighbour, so a refined grid changes no value
//! on it.
//!
//! The phase is unwrapped along the grid, run by run where values exist; of the
//! whole part only the coatings' phase is, the substrate's being added back as it
//! is. CDC is GDD against wavelength instead of angular frequency, `GDD 2 pi c /
//! lambda^2`, in fs/nm, with the sign of GDD as Essential Macleod reports it.

use crate::OpticsError;
use crate::phase::{ModelEntry, PhaseEvaluator, PhasePoint, PhaseSide, PolarizationChoice};
use std::collections::{HashMap, HashSet};
use std::f64::consts::PI;
use tf_materials::KnotSide;
use tmmcore::C_NM_PER_FS;

/// The finest step of the automatic grid, nm.
const FINE_STEP_NM: f64 = 0.2;
const MAX_INTERVALS: f64 = 2000.0;
/// A live preview, while an optimizer drives the design, is read for its shape and
/// not for detail: a coarse grid and no refinement keep the redraw fast.
const PREVIEW_FINE_STEP_NM: f64 = 1.0;
const PREVIEW_MAX_INTERVALS: f64 = 300.0;
/// An interval narrower than this is not refined further, nm.
const REFINEMENT_WIDTH_NM: f64 = 0.01;
const MAX_REFINEMENT_LEVELS: usize = 12;
/// A point is a pronounced minimum below this `|c|^2`, or when under half of the
/// lower neighbour.
const PRONOUNCED_MAGNITUDE: f64 = 0.05;

/// The spectrum of one coefficient of one side. Every quantity is NaN at a
/// wavelength with no value.
#[derive(Clone, Debug, PartialEq)]
pub struct DelaySpectrum {
    pub wavelengths_nm: Vec<f64>,
    /// Unwrapped along the grid, in degrees (Macleod's phase).
    pub phase_deg: Vec<f64>,
    pub gd_fs: Vec<f64>,
    pub gdd_fs2: Vec<f64>,
    pub tod_fs3: Vec<f64>,
    pub cdc_fs_per_nm: Vec<f64>,
    pub magnitude_squared: Vec<f64>,
    /// The name of the first material each point was taken outside the data of.
    pub outside_range: Vec<Option<String>>,
    /// The wavelengths with no value and why.
    pub invalid: Vec<InvalidPoint>,
    /// Points of the uniform grid, and points added by the refinement.
    pub base_point_count: usize,
    pub adaptive_point_count: usize,
    /// The one-sided values at each table knot on the grid, where the curve steps.
    pub knot_samples: Vec<KnotSample>,
    /// The lowest continuity order of the materials at any point: below 3, a derivative
    /// of that order jumps at a table knot. See [`PhasePoint::continuous_order`].
    pub phase_continuous_order: i32,
    /// The dispersion models read, as the window lists them: those of the first point that
    /// has a value.
    pub models: Vec<ModelEntry>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct InvalidPoint {
    pub wavelength_nm: f64,
    pub reason: String,
}

/// The values on the two sides of a table knot, `[left, right]` for each quantity.
#[derive(Clone, Debug, PartialEq)]
pub struct KnotSample {
    /// Where the knot is in the spectrum's wavelengths.
    pub index: usize,
    pub wavelength_nm: f64,
    pub gd_fs: [f64; 2],
    pub gdd_fs2: [f64; 2],
    pub tod_fs3: [f64; 2],
    pub cdc_fs_per_nm: [f64; 2],
}

/// `lambda_start`, then every `step_nm` after it, then `lambda_end` if the last
/// point falls short of it.
fn wavelength_grid(start: f64, end: f64, step: f64) -> Vec<f64> {
    let count = ((end - start) / step + 1e-12).floor().max(0.0) as usize + 1;
    let mut grid: Vec<f64> = (0..count).map(|i| start + i as f64 * step).collect();
    if end - grid[grid.len() - 1] > 1e-9 {
        grid.push(end);
    }
    grid
}

fn automatic_grid(start: f64, end: f64, preview: bool) -> Vec<f64> {
    let span = (end - start).abs();
    let step = if preview {
        PREVIEW_FINE_STEP_NM.max(span / PREVIEW_MAX_INTERVALS)
    } else {
        FINE_STEP_NM.max(span / MAX_INTERVALS)
    };
    wavelength_grid(start, end, step)
}

/// `|c|^2` at one wavelength, `None` where the point has no value.
type Magnitude = Option<f64>;

/// Whether the coefficient at `center` is a local minimum between its neighbours,
/// and a pronounced one.
fn pronounced_minimum(left: Magnitude, center: Magnitude, right: Magnitude) -> bool {
    let (Some(l), Some(c), Some(r)) = (left, center, right) else {
        return false;
    };
    let local_minimum = c <= l && c <= r;
    local_minimum && (c < PRONOUNCED_MAGNITUDE || c * 2.0 < l.min(r))
}

/// The points evaluated so far, by wavelength.
struct Points<'a> {
    evaluator: &'a PhaseEvaluator,
    polarization: PolarizationChoice,
    cache: HashMap<u64, crate::phase::PhasePoint>,
}

impl Points<'_> {
    fn get(&mut self, wavelength_nm: f64) -> &crate::phase::PhasePoint {
        self.cache
            .entry(wavelength_nm.to_bits())
            .or_insert_with(|| self.evaluator.evaluate(wavelength_nm, self.polarization))
    }

    fn magnitude(&mut self, wavelength_nm: f64) -> Magnitude {
        self.get(wavelength_nm)
            .values
            .as_ref()
            .ok()
            .map(|v| v.magnitude_squared)
    }
}

/// The midpoints on either side of each pronounced minimum where the interval is
/// still wider than the refinement width, in order of discovery, each once.
fn refinement_candidates(ordered: &[f64], magnitudes: &[Magnitude]) -> Vec<f64> {
    let mut candidates: Vec<f64> = Vec::new();
    let mut add_midpoint = |low: f64, high: f64| {
        if high - low > REFINEMENT_WIDTH_NM {
            let midpoint = (low + high) / 2.0;
            if !candidates.contains(&midpoint) {
                candidates.push(midpoint);
            }
        }
    };
    for i in 1..ordered.len().saturating_sub(1) {
        if pronounced_minimum(magnitudes[i - 1], magnitudes[i], magnitudes[i + 1]) {
            add_midpoint(ordered[i - 1], ordered[i]);
            add_midpoint(ordered[i], ordered[i + 1]);
        }
    }
    candidates
}

fn adaptive_grid(base: &[f64], points: &mut Points<'_>) -> Vec<f64> {
    let mut wavelengths: Vec<f64> = base.to_vec();
    let mut known: HashSet<u64> = base.iter().map(|w| w.to_bits()).collect();
    let maximum_additional = 2048.min(base.len() * 2);
    let mut added = 0;
    for _ in 0..MAX_REFINEMENT_LEVELS {
        if added >= maximum_additional {
            break;
        }
        let mut ordered = wavelengths.clone();
        ordered.sort_by(f64::total_cmp);
        let magnitudes: Vec<Magnitude> = ordered.iter().map(|&w| points.magnitude(w)).collect();
        let candidates = refinement_candidates(&ordered, &magnitudes);
        if candidates.is_empty() {
            break;
        }
        for candidate in candidates {
            if added >= maximum_additional {
                break;
            }
            if known.insert(candidate.to_bits()) {
                wavelengths.push(candidate);
                added += 1;
            }
        }
    }
    wavelengths.sort_by(f64::total_cmp);
    wavelengths
}

/// A grid wavelength this close to a table knot is that knot, to the accuracy the grid is
/// accumulated with; the knot replaces it so the sample sits exactly on the discontinuity.
const KNOT_MATCH_TOLERANCE_NM: f64 = 1e-9;

/// Sampling a knot costs two more evaluations than the grid point it sits on, and past a
/// knot every this many plotted points a step drawn at one would fall within a few samples
/// of the next. So the band carries no knots at all where they are denser than this against
/// the grid.
const PLOTTED_POINTS_PER_KNOT: usize = 8;

/// `wavelengths` with `knots` merged in, a knot within the tolerance of a wavelength
/// replacing it.
fn merge_sorted(wavelengths: &[f64], knots: &[f64]) -> Vec<f64> {
    let mut merged = Vec::with_capacity(wavelengths.len() + knots.len());
    let mut next = 0;
    for &wavelength in wavelengths {
        while next < knots.len() && knots[next] < wavelength - KNOT_MATCH_TOLERANCE_NM {
            merged.push(knots[next]);
            next += 1;
        }
        let replaced =
            next < knots.len() && (knots[next] - wavelength).abs() <= KNOT_MATCH_TOLERANCE_NM;
        if !replaced {
            merged.push(wavelength);
        }
    }
    merged.extend_from_slice(&knots[next..]);
    merged
}

/// The grid with a sample on every table knot strictly inside the range, or unchanged where
/// the knots are too dense against it to be worth sampling; the knots that were sampled come
/// with it.
pub(crate) fn knot_grid(
    wavelengths: Vec<f64>,
    knot_wavelengths: &[f64],
    start: f64,
    end: f64,
) -> (Vec<f64>, Vec<f64>) {
    let in_range = plottable_knots(knot_wavelengths, start, end, wavelengths.len());
    if in_range.is_empty() {
        return (wavelengths, in_range);
    }
    (merge_sorted(&wavelengths, &in_range), in_range)
}

fn plottable_knots(knot_wavelengths: &[f64], start: f64, end: f64, point_count: usize) -> Vec<f64> {
    let in_range: Vec<f64> = knot_wavelengths
        .iter()
        .copied()
        .filter(|&knot| knot > start && knot < end)
        .collect();
    if in_range.len() * PLOTTED_POINTS_PER_KNOT > point_count {
        return Vec::new();
    }
    in_range
}

/// Removes the 2 pi jumps between consecutive samples.
fn unwrap_phase(phases: &[f64]) -> Vec<f64> {
    let mut out = phases.to_vec();
    for i in 1..out.len() {
        let mut d = out[i] - out[i - 1];
        while d > PI {
            out[i] -= 2.0 * PI;
            d = out[i] - out[i - 1];
        }
        while d < -PI {
            out[i] += 2.0 * PI;
            d = out[i] - out[i - 1];
        }
    }
    out
}

/// `phases` unwrapped run by run over the finite entries, the rest left as they are.
fn unwrap_finite_runs(phases: &[f64]) -> Vec<f64> {
    let mut result = phases.to_vec();
    let mut start = 0;
    while start < result.len() {
        while start < result.len() && !result[start].is_finite() {
            start += 1;
        }
        let mut end = start;
        while end < result.len() && result[end].is_finite() {
            end += 1;
        }
        let run = unwrap_phase(&result[start..end]);
        result[start..end].copy_from_slice(&run);
        start = end + 1;
    }
    result
}

/// The phase of a run of points in radians, unwrapped along their order, NaN where a point has no
/// value. The whole part's substrate phase turns by pi over about 0.1 nm of wavelength in a
/// millimetre of glass, finer than any step, so it is left out of the unwrapping and added back.
pub fn unwrapped_phase_rad(points: &[PhasePoint], whole: bool) -> Vec<f64> {
    let phase = |p: &PhasePoint, read: fn(&crate::phase::PhaseValues) -> f64| {
        p.values.as_ref().map_or(f64::NAN, read)
    };
    if !whole {
        let raw: Vec<f64> = points.iter().map(|p| phase(p, |v| v.phase_rad)).collect();
        return unwrap_finite_runs(&raw);
    }
    let coatings: Vec<f64> = points
        .iter()
        .map(|p| phase(p, |v| v.phase_rad - v.substrate_phase_rad))
        .collect();
    unwrap_finite_runs(&coatings)
        .into_iter()
        .zip(points)
        .map(|(unwrapped, p)| unwrapped + phase(p, |v| v.substrate_phase_rad))
        .collect()
}

/// Chromatic dispersion coefficient in fs/nm: GDD against wavelength rather than
/// angular frequency, `GDD 2 pi c / lambda^2`. NaN where either number is not
/// finite or the wavelength is not positive.
pub fn chromatic_dispersion_coefficient(gdd_fs2: f64, wavelength_nm: f64) -> f64 {
    if !gdd_fs2.is_finite() || !wavelength_nm.is_finite() || wavelength_nm <= 0.0 {
        return f64::NAN;
    }
    gdd_fs2 * 2.0 * PI * C_NM_PER_FS / (wavelength_nm * wavelength_nm)
}

/// The delay spectrum of `evaluator` over `lambda_start_nm` to `lambda_end_nm`
/// (either order). `preview` takes the coarse grid with no refinement.
pub fn delay_spectrum(
    evaluator: &PhaseEvaluator,
    polarization: PolarizationChoice,
    lambda_start_nm: f64,
    lambda_end_nm: f64,
    preview: bool,
) -> DelaySpectrum {
    let mut points = Points {
        evaluator,
        polarization,
        cache: HashMap::new(),
    };
    let (wavelengths, knots, base_count, adaptive_count) =
        delay_grid(&mut points, lambda_start_nm, lambda_end_nm, preview);
    spectrum_values(points, wavelengths, &knots, base_count, adaptive_count)
}

/// Wavelengths sampled by a delay spectrum, without preparing its output curves.
pub fn delay_wavelengths(
    evaluator: &PhaseEvaluator,
    polarization: PolarizationChoice,
    lambda_start_nm: f64,
    lambda_end_nm: f64,
) -> Vec<f64> {
    let mut points = Points {
        evaluator,
        polarization,
        cache: HashMap::new(),
    };
    delay_grid(&mut points, lambda_start_nm, lambda_end_nm, false).0
}

/// A delay grid and selected values already evaluated while finding its wavelengths.
/// The returned samples are ordered, and omit any unevaluated points, such as added table knots.
pub fn delay_wavelengths_with_samples<T>(
    evaluator: &PhaseEvaluator,
    polarization: PolarizationChoice,
    lambda_start_nm: f64,
    lambda_end_nm: f64,
    select: impl Fn(&PhasePoint) -> T,
) -> (Vec<f64>, Vec<(f64, T)>) {
    let mut points = Points {
        evaluator,
        polarization,
        cache: HashMap::new(),
    };
    let wavelengths = delay_grid(&mut points, lambda_start_nm, lambda_end_nm, false).0;
    let mut samples = Vec::with_capacity(wavelengths.len());
    samples.extend(wavelengths.iter().filter_map(|&nm| {
        points
            .cache
            .get(&nm.to_bits())
            .map(|point| (nm, select(point)))
    }));
    (wavelengths, samples)
}

fn delay_grid(
    points: &mut Points<'_>,
    lambda_start_nm: f64,
    lambda_end_nm: f64,
    preview: bool,
) -> (Vec<f64>, Vec<f64>, usize, usize) {
    let (start, end) = (
        lambda_start_nm.min(lambda_end_nm),
        lambda_start_nm.max(lambda_end_nm),
    );
    let base = automatic_grid(start, end, preview);
    let base_count = base.len();
    // A preview reads no knots either: finding them walks every table the stack uses. The
    // points the refinement added are counted before the knots join them.
    if preview {
        return (base, Vec::new(), base_count, 0);
    }
    let refined = adaptive_grid(&base, points);
    let adaptive = refined.len() - base_count;
    let (wavelengths, knots) =
        knot_grid(refined, &points.evaluator.knot_wavelengths_nm(), start, end);
    (wavelengths, knots, base_count, adaptive)
}

/// The delays on a requested uniform grid, with the end appended where needed.
/// Reads both sides of a table knot that already lies on the grid.
pub fn uniform_delay_spectrum(
    evaluator: &PhaseEvaluator,
    polarization: PolarizationChoice,
    [start_nm, end_nm]: [f64; 2],
    step_nm: f64,
    max_points: usize,
) -> Result<DelaySpectrum, OpticsError> {
    let span = end_nm - start_nm;
    let positive_finite = |value: f64| value > 0.0 && value.is_finite();
    if ![start_nm, span, step_nm].into_iter().all(positive_finite) {
        return Err(OpticsError::GridTooLarge);
    }
    let count = (span / step_nm + 1e-12).floor() + 1.0;
    if count > max_points.min(usize::MAX / 16) as f64 {
        return Err(OpticsError::GridTooLarge);
    }
    let mut wavelengths = wavelength_grid(start_nm, end_nm, step_nm);
    if wavelengths.len() > max_points {
        return Err(OpticsError::GridTooLarge);
    }
    let knots = plottable_knots(
        &evaluator.knot_wavelengths_nm(),
        start_nm,
        end_nm,
        wavelengths.len(),
    );
    let on_grid: Vec<_> = knots
        .into_iter()
        .filter(|knot| {
            let index = ((*knot - start_nm) / step_nm).round() as usize;
            if let Some(sample) = wavelengths
                .get_mut(index)
                .filter(|sample| (**sample - knot).abs() <= KNOT_MATCH_TOLERANCE_NM)
            {
                *sample = *knot;
                true
            } else {
                false
            }
        })
        .collect();
    let count = wavelengths.len();
    let points = Points {
        evaluator,
        polarization,
        cache: HashMap::new(),
    };
    Ok(spectrum_values(points, wavelengths, &on_grid, count, 0))
}

fn spectrum_values(
    mut points: Points<'_>,
    wavelengths: Vec<f64>,
    knots: &[f64],
    base_point_count: usize,
    adaptive_point_count: usize,
) -> DelaySpectrum {
    let evaluator = points.evaluator;
    let polarization = points.polarization;
    let at: Vec<PhasePoint> = wavelengths.iter().map(|&w| points.get(w).clone()).collect();

    let value = |read: fn(&crate::phase::PhaseValues) -> f64| -> Vec<f64> {
        at.iter()
            .map(|p| p.values.as_ref().map_or(f64::NAN, read))
            .collect()
    };
    let phase_rad = unwrapped_phase_rad(&at, evaluator.side() == PhaseSide::Whole);
    let gdd_fs2 = value(|v| v.gdd_fs2);
    let phase_continuous_order = at
        .iter()
        .map(|p| p.continuous_order.unwrap_or(3))
        .min()
        .unwrap_or(3);
    // The models are those of the first point that carries any, as the window lists them.
    let models = at
        .iter()
        .find(|p| p.continuous_order.is_some())
        .map(|p| evaluator.model_entries(p.wavelength_nm, None))
        .unwrap_or_default();
    DelaySpectrum {
        knot_samples: sample_knots(evaluator, polarization, &wavelengths, knots),
        phase_continuous_order,
        models,
        phase_deg: phase_rad.iter().map(|p| p * 180.0 / PI).collect(),
        gd_fs: value(|v| v.gd_fs),
        tod_fs3: value(|v| v.tod_fs3),
        cdc_fs_per_nm: gdd_fs2
            .iter()
            .zip(&wavelengths)
            .zip(&at)
            .map(|((&gdd, &w), p)| {
                if p.values.is_ok() {
                    chromatic_dispersion_coefficient(gdd, w)
                } else {
                    f64::NAN
                }
            })
            .collect(),
        gdd_fs2,
        magnitude_squared: value(|v| v.magnitude_squared),
        outside_range: at.iter().map(|p| p.outside_range.clone()).collect(),
        invalid: at
            .iter()
            .filter_map(|p| {
                p.values.as_ref().err().map(|reason| InvalidPoint {
                    wavelength_nm: p.wavelength_nm,
                    reason: reason.clone(),
                })
            })
            .collect(),
        base_point_count,
        adaptive_point_count,
        wavelengths_nm: wavelengths,
    }
}

/// The values on both sides of each table knot of `knots` that is on the grid. The grid
/// sample there is the mean of the pair; these are what it was the mean of, so the curve can
/// be drawn as a step through both. A knot where either side has no value is left out.
fn sample_knots(
    evaluator: &PhaseEvaluator,
    polarization: PolarizationChoice,
    wavelengths: &[f64],
    knots: &[f64],
) -> Vec<KnotSample> {
    let wanted: HashSet<u64> = knots.iter().map(|k| k.to_bits()).collect();
    let mut samples = Vec::new();
    for (index, &wavelength_nm) in wavelengths.iter().enumerate() {
        if !wanted.contains(&wavelength_nm.to_bits()) {
            continue;
        }
        let side = |side: KnotSide| {
            evaluator
                .evaluate_at(wavelength_nm, polarization, Some(side))
                .values
                .ok()
        };
        let (Some(left), Some(right)) = (side(KnotSide::Left), side(KnotSide::Right)) else {
            continue;
        };
        samples.push(KnotSample {
            index,
            wavelength_nm,
            gd_fs: [left.gd_fs, right.gd_fs],
            gdd_fs2: [left.gdd_fs2, right.gdd_fs2],
            tod_fs3: [left.tod_fs3, right.tod_fs3],
            cdc_fs_per_nm: [
                chromatic_dispersion_coefficient(left.gdd_fs2, wavelength_nm),
                chromatic_dispersion_coefficient(right.gdd_fs2, wavelength_nm),
            ],
        });
    }
    samples
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_grid_steps_and_ends_on_the_last_wavelength() {
        assert_eq!(
            wavelength_grid(400.0, 410.0, 5.0),
            vec![400.0, 405.0, 410.0]
        );
        assert_eq!(
            wavelength_grid(400.0, 411.0, 5.0),
            vec![400.0, 405.0, 410.0, 411.0]
        );
        assert_eq!(wavelength_grid(500.0, 500.0, 0.2), vec![500.0]);
    }

    #[test]
    fn the_automatic_step_is_a_fifth_of_a_nanometre_up_to_2000_intervals() {
        assert_eq!(automatic_grid(400.0, 800.0, false).len(), 2001);
        // 10 000 nm in 2000 intervals is a step of 5 nm.
        let wide = automatic_grid(500.0, 10_500.0, false);
        assert_eq!(wide.len(), 2001);
        assert_eq!(wide[1] - wide[0], 5.0);
        // A preview takes at most 300 intervals and no step below 1 nm.
        assert_eq!(automatic_grid(400.0, 600.0, true).len(), 201);
        assert_eq!(automatic_grid(400.0, 4400.0, true).len(), 301);
    }

    #[test]
    fn a_knot_joins_the_grid_or_replaces_the_point_it_sits_on() {
        let grid = vec![400.0, 410.0, 420.0, 430.0];
        assert_eq!(
            merge_sorted(&grid, &[405.0, 420.0 + 1e-10, 435.0]),
            vec![400.0, 405.0, 410.0, 420.0 + 1e-10, 430.0, 435.0]
        );
    }

    #[test]
    fn knots_are_sampled_only_inside_the_range_and_where_they_are_not_dense() {
        let grid: Vec<f64> = (0..=80).map(|i| 400.0 + 5.0 * f64::from(i)).collect();
        // The range ends are not interior knots.
        let (merged, knots) = knot_grid(grid.clone(), &[400.0, 462.5, 800.0], 400.0, 800.0);
        assert_eq!(knots, vec![462.5]);
        assert_eq!(merged.len(), grid.len() + 1);
        // Eleven knots on 81 points are denser than one in eight: none is sampled.
        let dense: Vec<f64> = (0..11).map(|i| 401.0 + 30.0 * f64::from(i)).collect();
        let (unchanged, none) = knot_grid(grid.clone(), &dense, 400.0, 800.0);
        assert!(none.is_empty());
        assert_eq!(unchanged, grid);
    }

    #[test]
    fn only_a_pronounced_local_minimum_is_refined() {
        assert!(pronounced_minimum(Some(0.5), Some(0.01), Some(0.4)));
        assert!(pronounced_minimum(Some(0.9), Some(0.4), Some(0.9)));
        // A shallow dip, not under half of the lower neighbour.
        assert!(!pronounced_minimum(Some(0.9), Some(0.6), Some(0.9)));
        // Not a minimum.
        assert!(!pronounced_minimum(Some(0.01), Some(0.02), Some(0.4)));
        // A neighbour with no value.
        assert!(!pronounced_minimum(None, Some(0.01), Some(0.4)));
    }

    #[test]
    fn the_midpoints_stop_at_the_refinement_width() {
        let ordered = [500.0, 500.015, 500.03];
        let magnitudes = [Some(0.5), Some(0.001), Some(0.5)];
        // Both intervals are 0.015 wide, so each is split once.
        assert_eq!(
            refinement_candidates(&ordered, &magnitudes),
            vec![500.0075, 500.0225]
        );
        let narrow = [500.0, 500.005, 500.01];
        assert!(refinement_candidates(&narrow, &magnitudes).is_empty());
    }

    #[test]
    fn unwrapping_removes_jumps_and_skips_the_gaps() {
        let wrapped = [3.0, -3.0, -2.5, f64::NAN, 3.0, -3.0];
        let unwrapped = unwrap_finite_runs(&wrapped);
        assert!((unwrapped[1] - (2.0 * PI - 3.0)).abs() < 1e-15);
        assert!(unwrapped[3].is_nan());
        // The run after the gap is unwrapped on its own.
        assert!((unwrapped[5] - (2.0 * PI - 3.0)).abs() < 1e-15);
    }

    #[test]
    fn cdc_converts_gdd_to_a_wavelength_derivative() {
        let c = chromatic_dispersion_coefficient(100.0, 500.0);
        assert!((c - 100.0 * 2.0 * PI * C_NM_PER_FS / 250_000.0).abs() < 1e-12);
        assert!(chromatic_dispersion_coefficient(100.0, 0.0).is_nan());
        assert!(chromatic_dispersion_coefficient(f64::NAN, 500.0).is_nan());
    }
}
