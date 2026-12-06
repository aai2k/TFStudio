//! The wavelengths a row is read at, and how many a band row takes.
//!
//! A band row (an average or a range target) reads its band on a uniform grid, whose
//! count comes from the row's own Step or points, or at Step 0 from the design's fringes
//! (see [`crate::fringe`]). The rows that look for an extremum search from a grid of
//! their own.

use crate::operand::{Channel, Kind, Operand, PhaseRow};

/// The coarsest step, nm, of a band row's grid at Step 0: a 300 nm band gets 151 samples.
/// On a thin coating the grid of the fringes alone gives a handful of samples across a wide
/// band, and a low reflectance averaged over so few reads several percent high.
pub const AVG_STEP_NM: f64 = 2.0;

/// Fewest samples a band-extremum row starts its search from.
pub const EXTREMUM_MIN_POINTS: usize = 13;

/// The highest Step flag that is a decade step: flags 1 to 4 are 1, 0.1, 0.01 and 0.001 nm.
pub const EXTREMUM_FLAG_MAX: i32 = 4;

/// The finest step a row may be given, nm.
pub const FINEST_STEP_NM: f64 = 0.001;

/// Samples per fringe period of a band row's grid on a design.
pub const SAMPLES_PER_FRINGE: f64 = 8.0;

/// Samples per fringe period of the grid a band-extremum search starts from.
pub const SEARCH_SAMPLES_PER_FRINGE: f64 = 3.0;

/// Round to the nearest integer, with halves rounded up.
fn round_half_up(x: f64) -> f64 {
    (x + 0.5).floor()
}

/// The step, nm, a Step flag sets, or none for 0, no flag, or a flag that is none of: a
/// whole number from 1 to 4 (a step of 10^(1 - flag) nm) or a negative number at or below
/// -0.001 (a step typed in nm).
pub fn flag_step_nm(flag: Option<f64>) -> Option<f64> {
    let flag = flag?;
    if flag.fract() == 0.0 && (1.0..=f64::from(EXTREMUM_FLAG_MAX)).contains(&flag) {
        return Some(10f64.powf(1.0 - flag));
    }
    (flag.is_finite() && flag <= -FINEST_STEP_NM).then_some(-flag)
}

/// The row's last wavelength, or its first where it has none.
fn end_or_start(op: &Operand) -> f64 {
    if op.lambda_end.is_nan() {
        op.lambda_start
    } else {
        op.lambda_end
    }
}

/// The width of the band in nm, whichever way round it was entered.
fn band_width(op: &Operand) -> f64 {
    (end_or_start(op) - op.lambda_start).abs()
}

/// Samples of a band `width` nm wide no more than [`AVG_STEP_NM`] apart, its two ends at
/// least.
fn auto_step_count(width: f64) -> usize {
    ((width / AVG_STEP_NM).ceil() + 1.0).max(2.0) as usize
}

/// The samples a band row's own Step asks for over its band; 0 at Step 0.
pub fn band_flag_count(op: &Operand) -> usize {
    match flag_step_nm(op.flag) {
        None => 0,
        Some(step) => (band_width(op) / step).ceil() as usize + 1,
    }
}

/// The fewest samples a band row's own step allows: its count, and at least the band's two
/// ends; 0 at Step 0.
pub fn band_step_floor(op: &Operand) -> usize {
    match band_flag_count(op) {
        0 => 0,
        count => count.max(2),
    }
}

/// The design-free sample count of a band row: exactly its own step's count, or at Step 0
/// one every [`AVG_STEP_NM`].
pub fn band_sample_count(op: &Operand) -> usize {
    match band_step_floor(op) {
        0 => auto_step_count(band_width(op)),
        floor => floor,
    }
}

/// The number of samples a row carries itself (at least 2, rounded): the points of a range
/// target, the band points of every other band row.
pub fn sample_count_override(op: &Operand) -> Option<usize> {
    let points = if matches!(op.kind, Kind::RangeTarget(_)) {
        op.ramp_points
    } else {
        op.band_points
    };
    points
        .filter(|v| v.is_finite() && *v >= 2.0)
        .map(|v| round_half_up(v) as usize)
}

/// A band row's sample count: the count it carries, or the default grid, and never fewer
/// than its Step asks for.
pub fn band_row_count(op: &Operand) -> usize {
    match sample_count_override(op) {
        None => band_sample_count(op),
        Some(own) => own.max(band_flag_count(op)),
    }
}

/// The samples of a band row's grid, the last one the band's end itself: a grid whose
/// arithmetic lands one unit in the last place off it would read a band that ends on the
/// last wavelength of a material outside its data.
fn ends_on_band_end(op: &Operand, mut out: Vec<f64>) -> Vec<f64> {
    if op.lambda_start.is_finite()
        && op.lambda_end.is_finite()
        && let Some(last) = out.last_mut()
    {
        *last = op.lambda_end;
    }
    out
}

/// Whether `x` is a number above 0.
fn positive(x: f64) -> bool {
    x > 0.0
}

/// The grid of a band average: `(range * i) / (n - 1)` from the band's start.
fn band_lambdas(op: &Operand) -> Vec<f64> {
    let n = band_row_count(op);
    let range = op.lambda_end - op.lambda_start;
    let out = (0..n)
        .map(|i| op.lambda_start + (range * i as f64) / (n - 1) as f64)
        .collect();
    ends_on_band_end(op, out)
}

/// The grid of a range target: `range * (i / (n - 1))` from the band's start.
fn range_target_lambdas(op: &Operand) -> Vec<f64> {
    let n = band_row_count(op);
    let range = op.lambda_end - op.lambda_start;
    let out = (0..n)
        .map(|i| op.lambda_start + range * (i as f64 / (n - 1) as f64))
        .collect();
    ends_on_band_end(op, out)
}

/// Trapezoid weights of `n` samples of a uniform band grid, summing to 1, so that the sum of
/// weight times value is the band average.
pub fn band_quadrature_weights(n: usize) -> Vec<f64> {
    if n == 1 {
        return vec![1.0];
    }
    let h = 1.0 / (n - 1) as f64;
    let mut weights = vec![h; n];
    weights[0] = h / 2.0;
    weights[n - 1] = h / 2.0;
    weights
}

/// Whether the row looks for a peak of T, 1 - R or A, where a narrow resonance can sit,
/// and not for a dip. A peak of T or A is their maximum; a peak of 1 - R is the minimum of R.
pub fn looks_for_peak(channel: Channel, lowest: bool) -> bool {
    let highest = !lowest;
    if channel == Channel::R {
        !highest
    } else {
        highest
    }
}

/// The step, nm, a row that looks for a peak searches its band at: its Step's, 1 nm
/// without one.
pub fn extremum_step_nm(op: &Operand) -> f64 {
    flag_step_nm(op.flag).unwrap_or(1.0)
}

/// The row's band, low end first, whichever way it was entered.
pub fn band_of(op: &Operand) -> (f64, f64) {
    (
        op.lambda_start.min(op.lambda_end),
        op.lambda_start.max(op.lambda_end),
    )
}

/// `n` uniform samples over `[a, b]`, the last one exactly `b`, so a wavelength found on a
/// band end compares equal to it; a band of no width is its one wavelength.
pub fn band_grid_of_count(a: f64, b: f64, n: usize) -> Vec<f64> {
    if b == a || n < 2 {
        return vec![a];
    }
    let mut out: Vec<f64> = (0..n - 1)
        .map(|i| a + ((b - a) * i as f64) / (n - 1) as f64)
        .collect();
    out.push(b);
    out
}

/// The samples of the row's own search grid: its step for a row that looks for a peak,
/// [`EXTREMUM_MIN_POINTS`] for one that looks for a dip, and never fewer than that.
fn own_search_count(op: &Operand) -> usize {
    let (lo, hi) = band_of(op);
    let peak = op
        .kind
        .extremum()
        .is_some_and(|search| looks_for_peak(search.channel, search.lowest));
    let from_step = if peak {
        (((hi - lo) / extremum_step_nm(op)).ceil() as usize).saturating_add(1)
    } else {
        0
    };
    EXTREMUM_MIN_POINTS.max(from_step)
}

/// Samples a row searches on a coating whose group optical thickness at the band's short
/// end is `group_thickness_nm`: its own grid, or three per fringe of period
/// `lambda^2 / (2 G)` where that is finer.
pub fn extremum_search_count(op: &Operand, group_thickness_nm: f64) -> usize {
    let (lo, hi) = band_of(op);
    let own = own_search_count(op);
    if !positive(group_thickness_nm) || !positive(hi - lo) {
        return own;
    }
    let fringe_step = (lo * lo) / (2.0 * group_thickness_nm * SEARCH_SAMPLES_PER_FRINGE);
    own.max((((hi - lo) / fringe_step).ceil() as usize).saturating_add(1))
}

/// The sample count of the grid a row's search starts from: its own, or `count` when that
/// is larger.
pub fn extremum_grid_count(op: &Operand, count: Option<usize>) -> usize {
    own_search_count(op).max(count.unwrap_or(0))
}

/// The grid a row's search starts from, low end first.
pub fn extremum_base_lambdas(op: &Operand, count: Option<usize>) -> Vec<f64> {
    let (lo, hi) = band_of(op);
    band_grid_of_count(lo, hi, extremum_grid_count(op, count))
}

/// The samples a band row takes on a coating whose group optical thickness at the band's
/// short end is `group_thickness_nm`: eight per fringe of period `lambda^2 / (2 G)`, never
/// coarser than [`AVG_STEP_NM`], or exactly the row's own Step where it has one.
pub fn fringe_sample_count(op: &Operand, group_thickness_nm: f64) -> usize {
    let own = band_step_floor(op);
    if own > 0 {
        return own;
    }
    let (a, b) = (op.lambda_start, end_or_start(op));
    let short_end = a.min(b);
    let width = (b - a).abs();
    let floor = auto_step_count(width);
    if !positive(group_thickness_nm) || !positive(short_end) || !positive(width) {
        return floor;
    }
    let step = (short_end * short_end) / (2.0 * group_thickness_nm * SAMPLES_PER_FRINGE);
    floor.max((width / step).ceil() as usize + 1)
}

/// The wavelengths a row reads in the evaluation as it stands: a point at its start, a band
/// row on its grid, an extremum row on the grid its search starts from. A math row reads
/// none, an old OPGT or OPLT those of the row it names; rows of other kinds none.
pub fn operand_sample_lambdas(op: &Operand) -> Vec<f64> {
    if let Some(base) = op.legacy_base_row() {
        return operand_sample_lambdas(&base);
    }
    match op.kind {
        Kind::Point { .. } | Kind::LogPoint => vec![op.lambda_start],
        Kind::Phase(PhaseRow { flat: false, .. }) | Kind::Ellipsometric(_) => {
            vec![op.lambda_start]
        }
        Kind::BandAverage(_) | Kind::Integral(_) | Kind::Color(_) | Kind::Phase(_) => {
            band_lambdas(op)
        }
        Kind::RangeTarget(_) => range_target_lambdas(op),
        _ if op.kind.is_extremum_row() => extremum_base_lambdas(op, sample_count_override(op)),
        _ => Vec::new(),
    }
}

/// The first and last wavelength a row's grid gives, from the ends of the grid without
/// building it: a band row at a fine Step has a million samples. Each end is placed by the
/// grid's own arithmetic, so the span is bit for bit the lowest and highest wavelength the row
/// is read at. An end that is not a number is not a wavelength.
fn operand_sample_ends(op: &Operand) -> Vec<f64> {
    if let Some(base) = op.legacy_base_row() {
        return operand_sample_ends(&base);
    }
    match op.kind {
        Kind::Point { .. }
        | Kind::LogPoint
        | Kind::Phase(PhaseRow { flat: false, .. })
        | Kind::Ellipsometric(_) => vec![op.lambda_start],
        Kind::BandAverage(_)
        | Kind::Integral(_)
        | Kind::Color(_)
        | Kind::RangeTarget(_)
        | Kind::Phase(_) => {
            if op.lambda_start.is_finite() && op.lambda_end.is_finite() {
                vec![op.lambda_start, op.lambda_end]
            } else {
                Vec::new()
            }
        }
        _ if op.kind.is_extremum_row() => {
            let (low, high) = band_of(op);
            if (high - low).is_finite() {
                vec![low, high]
            } else {
                Vec::new()
            }
        }
        _ => Vec::new(),
    }
}

/// The lowest and highest wavelength the enabled rows are read at, or none where no row reads
/// a wavelength.
pub fn operand_wavelength_span(operands: &[Operand]) -> Option<(f64, f64)> {
    let ends: Vec<f64> = operands
        .iter()
        .filter(|op| op.enabled)
        .flat_map(operand_sample_ends)
        .filter(|lambda| lambda.is_finite())
        .collect();
    let low = ends.iter().copied().fold(f64::INFINITY, f64::min);
    let high = ends.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    (low <= high).then_some((low, high))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn row(value: serde_json::Value) -> Operand {
        Operand::from_value(&value)
    }

    #[test]
    fn the_span_is_the_lowest_and_the_highest_wavelength_any_enabled_row_is_read_at() {
        let rows: Vec<Operand> = [
            json!({ "type": "TAV", "enabled": true, "lambdaStart": 450, "lambdaEnd": 650 }),
            json!({ "type": "T", "enabled": true, "lambdaStart": 1550 }),
            json!({ "type": "RMX", "enabled": true, "lambdaStart": 700, "lambdaEnd": 380 }),
            json!({ "type": "TAV", "enabled": false, "lambdaStart": 100, "lambdaEnd": 9000 }),
            json!({ "type": "MNT", "enabled": true, "lambdaStart": 1, "lambdaEnd": 99 }),
            json!({ "type": "OPGT", "enabled": true, "baseType": "TAV", "lambdaStart": 300,
                    "lambdaEnd": 320 }),
        ]
        .iter()
        .map(Operand::from_value)
        .collect();
        assert_eq!(operand_wavelength_span(&rows), Some((300.0, 1550.0)));
        assert_eq!(operand_wavelength_span(&rows[4..5]), None);
        assert_eq!(operand_wavelength_span(&[]), None);
    }

    #[test]
    fn a_step_flag_sets_a_step() {
        assert_eq!(flag_step_nm(Some(1.0)), Some(1.0));
        assert_eq!(flag_step_nm(Some(2.0)), Some(0.1));
        assert_eq!(flag_step_nm(Some(3.0)), Some(0.01));
        assert_eq!(flag_step_nm(Some(4.0)), Some(0.001));
        assert_eq!(flag_step_nm(Some(-2.0)), Some(2.0));
        assert_eq!(flag_step_nm(Some(-0.25)), Some(0.25));
        for none in [
            None,
            Some(0.0),
            Some(5.0),
            Some(1.5),
            Some(-0.0005),
            Some(f64::NAN),
        ] {
            assert_eq!(flag_step_nm(none), None, "{none:?}");
        }
    }

    #[test]
    fn a_band_row_at_step_zero_is_sampled_every_2_nm() {
        let op = row(json!({ "type": "TAV", "lambdaStart": 400, "lambdaEnd": 700 }));
        assert_eq!(band_row_count(&op), 151);
        let lambdas = operand_sample_lambdas(&op);
        assert_eq!((lambdas[0], lambdas[150]), (400.0, 700.0));
        assert_eq!(lambdas[1], 402.0);
        // An odd width still lands its last sample on the band's end.
        let odd = row(json!({ "type": "TAV", "lambdaStart": 400, "lambdaEnd": 701 }));
        assert_eq!(band_row_count(&odd), 152);
        assert_eq!(*operand_sample_lambdas(&odd).last().unwrap(), 701.0);
    }

    #[test]
    fn a_row_with_its_own_step_or_points_takes_them() {
        let step = row(json!({ "type": "TAV", "lambdaStart": 400, "lambdaEnd": 410, "flag": -5 }));
        assert_eq!(band_row_count(&step), 3);
        let points =
            row(json!({ "type": "TAV", "lambdaStart": 400, "lambdaEnd": 410, "bandPoints": 7.4 }));
        assert_eq!(band_row_count(&points), 7);
        // Never fewer than the step asks for.
        let both = row(json!({
            "type": "TAV", "lambdaStart": 400, "lambdaEnd": 410, "bandPoints": 3, "flag": 1
        }));
        assert_eq!(band_row_count(&both), 11);
        // A range target counts its own points in rampPoints.
        let ramp = row(json!({
            "type": "TGT", "lambdaStart": 400, "lambdaEnd": 410, "rampPoints": 5, "bandPoints": 99
        }));
        assert_eq!(band_row_count(&ramp), 5);
    }

    #[test]
    fn a_band_entered_backwards_is_sampled_from_its_start_downwards() {
        let op = row(json!({ "type": "RAV", "lambdaStart": 700, "lambdaEnd": 696 }));
        assert_eq!(operand_sample_lambdas(&op), [700.0, 698.0, 696.0]);
    }

    #[test]
    fn the_trapezoid_weights_sum_to_one_and_halve_the_ends() {
        let w = band_quadrature_weights(5);
        assert_eq!(w, [0.125, 0.25, 0.25, 0.25, 0.125]);
        assert_eq!(band_quadrature_weights(1), [1.0]);
        assert!((band_quadrature_weights(151).iter().sum::<f64>() - 1.0).abs() < 1e-14);
    }

    #[test]
    fn the_fringes_of_a_thick_coating_ask_for_more_samples_than_2_nm() {
        let op = row(json!({ "type": "TAV", "lambdaStart": 400, "lambdaEnd": 700 }));
        assert_eq!(fringe_sample_count(&op, 0.0), 151);
        // G = 10 um: period 400^2 / 20000 = 8 nm, step 1 nm.
        assert_eq!(fringe_sample_count(&op, 10_000.0), 301);
        // A thin coating keeps the 2 nm grid.
        assert_eq!(fringe_sample_count(&op, 300.0), 151);
        let own = row(json!({ "type": "TAV", "lambdaStart": 400, "lambdaEnd": 700, "flag": -10 }));
        assert_eq!(fringe_sample_count(&own, 10_000.0), 31);
    }

    #[test]
    fn a_row_that_looks_for_a_dip_searches_13_points_and_one_for_a_peak_every_step() {
        let dip = row(json!({ "type": "TMN", "lambdaStart": 400, "lambdaEnd": 700 }));
        // The lowest T is a dip of T; its search starts from 13 points.
        assert!(!looks_for_peak(Channel::T, true));
        assert_eq!(extremum_grid_count(&dip, None), 13);
        let peak = row(json!({ "type": "TMX", "lambdaStart": 400, "lambdaEnd": 700 }));
        assert_eq!(extremum_grid_count(&peak, None), 301);
        // The highest R is a dip of 1 - R.
        assert!(!looks_for_peak(Channel::R, false));
        assert!(looks_for_peak(Channel::R, true));
        let fine = row(json!({ "type": "TMX", "lambdaStart": 400, "lambdaEnd": 410, "flag": 2 }));
        assert_eq!(extremum_grid_count(&fine, None), 101);
        // G = 10 um: a fringe is 8 nm there, three samples to a fringe is 2.67 nm.
        assert_eq!(extremum_search_count(&dip, 10_000.0), 114);
        assert_eq!(extremum_search_count(&dip, 0.0), 13);
    }

    #[test]
    fn an_extremum_grid_ends_exactly_on_the_band_end() {
        let grid = band_grid_of_count(400.0, 700.0, 13);
        assert_eq!((grid[0], grid[12]), (400.0, 700.0));
        assert_eq!(band_grid_of_count(500.0, 500.0, 13), [500.0]);
        assert_eq!(band_grid_of_count(500.0, 600.0, 1), [500.0]);
    }
}
