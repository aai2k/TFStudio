//! Target points of the deep synthesis (the lab's `Point` and `point_kind`): every sample
//! wavelength of the run's T and R targets, marked a pass point (T = 1 or R = 0), a stop point
//! (T = 0 or R = 1) or neither. The comb fits its cavities to them and the half-wave moves drop or
//! add a half wave at the pass points, so both read their n cos(theta) here.
//!
//! A row's weight is spread over its samples with the trapezoid weights of the band grid, so a
//! point carries its share: a band's points sum to the row's weight, however many samples the
//! run's grid gives it. Rows asking for the same kind of point at one wavelength and angle (a
//! shared band edge, a zero-width range row that samples one wavelength many times) give one point
//! with their shares added, so the half-wave moves draw that wavelength once.

use super::evaluator::{Evaluator, Spec};
use super::film::not_above;
use std::collections::HashMap;
use tf_merit::{Channel, Kind, Operand, band_quadrature_weights, operand_sample_lambdas};

/// What a target point asks of the coating there.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum PointKind {
    /// T = 1 or R = 0.
    Pass,
    /// T = 0 or R = 1.
    Stop,
    /// Neither.
    Neither,
}

/// One sample wavelength of a T or R target.
#[derive(Clone, Debug, PartialEq)]
pub struct Point {
    pub lam: f64,
    pub aoi: f64,
    /// The real index of the medium the light enters the active stack from.
    pub n0: f64,
    pub weight: f64,
    pub kind: PointKind,
}

const T_TYPES: [&str; 5] = ["T", "TAV", "TGT", "TS", "TP"];
const R_TYPES: [&str; 5] = ["R", "RAV", "RGT", "RS", "RP"];

/// T = 1 or R = 0 is a pass point, T = 0 or R = 1 a stop point. Exact comparisons: a target of
/// 0.99 is neither.
pub fn point_kind(channel: Channel, target: f64) -> PointKind {
    if target != 0.0 && target != 1.0 {
        return PointKind::Neither;
    }
    if (target == 1.0) == (channel == Channel::T) {
        PointKind::Pass
    } else {
        PointKind::Stop
    }
}

fn channel_of(type_code: &str) -> Option<Channel> {
    if T_TYPES.contains(&type_code) {
        Some(Channel::T)
    } else if R_TYPES.contains(&type_code) {
        Some(Channel::R)
    } else {
        None
    }
}

/// Rows that count toward the optical merit: enabled, weighted, and neither inert, a constant nor
/// a manufacturability row.
pub fn counts_optically(op: &Operand) -> bool {
    if !op.enabled || not_above(op.weight, 0.0) {
        return false;
    }
    !op.kind.is_manufacturability(&op.type_code)
        && !matches!(op.kind, Kind::Blank | Kind::Dmfs | Kind::Constant)
}

/// A range target whose line is not flat is neither a pass nor a stop target at any of its
/// samples.
fn is_ramp(op: &Operand) -> bool {
    matches!(op.kind, Kind::RangeTarget(_)) && op.target_end.is_some_and(|end| end != op.target)
}

/// The target line at sample `i` of `n`, as a range target draws it.
fn sample_target(op: &Operand, i: usize, n: usize) -> f64 {
    match op.target_end {
        Some(end) if is_ramp(op) => {
            op.target
                + (end - op.target)
                    * if n > 1 {
                        i as f64 / (n - 1) as f64
                    } else {
                        0.0
                    }
        }
        _ => op.target,
    }
}

fn operand_points(spec: &Spec, op: &Operand, channel: Channel) -> Vec<Point> {
    let lams = operand_sample_lambdas(op);
    let share = band_quadrature_weights(lams.len());
    let ramp = is_ramp(op);
    let aoi = if op.aoi_deg.is_nan() { 0.0 } else { op.aoi_deg };
    lams.iter()
        .enumerate()
        .map(|(i, &lam)| {
            let target = sample_target(op, i, lams.len());
            Point {
                lam,
                aoi,
                n0: spec.n(&spec.incident, lam),
                weight: op.weight * share[i],
                kind: if ramp {
                    PointKind::Neither
                } else {
                    point_kind(channel, target)
                },
            }
        })
        .collect()
}

/// Points of one kind at one wavelength and angle made one, at the place of the first, with the
/// weights added.
fn merge_points(points: Vec<Point>) -> Vec<Point> {
    let mut at: HashMap<(u64, u64, PointKind), usize> = HashMap::new();
    let mut out: Vec<Point> = Vec::new();
    for p in points {
        let key = (p.lam.to_bits(), p.aoi.to_bits(), p.kind);
        match at.get(&key) {
            Some(&k) => out[k].weight += p.weight,
            None => {
                at.insert(key, out.len());
                out.push(p);
            }
        }
    }
    out
}

/// The points of every T and R target in operand order, repeats merged, and whether every row
/// that counts toward the optical merit is such a target with all its points pass or stop points.
pub fn target_points(spec: &Spec) -> (Vec<Point>, bool) {
    let mut points = Vec::new();
    let mut all_pass_stop = true;
    for op in &spec.rows {
        if !counts_optically(op) {
            continue;
        }
        let channel = channel_of(&op.type_code);
        let own = channel.map_or_else(Vec::new, |c| operand_points(spec, op, c));
        if channel.is_none() || own.iter().any(|p| p.kind == PointKind::Neither) {
            all_pass_stop = false;
        }
        points.extend(own);
    }
    (merge_points(points), all_pass_stop)
}

/// The indices of the pass points.
pub fn pass_indices(points: &[Point]) -> Vec<usize> {
    points
        .iter()
        .enumerate()
        .filter(|(_, p)| p.kind == PointKind::Pass)
        .map(|(i, _)| i)
        .collect()
}

/// The runs of pass points between stop points in wavelength order, a pass point before a stop
/// point at one wavelength; 0 when some point or row is neither a pass nor a stop target.
pub fn pass_runs(points: &[Point], all_pass_stop: bool) -> usize {
    if !all_pass_stop || points.iter().any(|p| p.kind == PointKind::Neither) {
        return 0;
    }
    let mut marks: Vec<(f64, bool)> = points
        .iter()
        .map(|p| (p.lam, p.kind == PointKind::Pass))
        .collect();
    marks.sort_by(|x, y| x.0.total_cmp(&y.0).then(y.1.cmp(&x.1)));
    let mut runs = 0;
    for (i, m) in marks.iter().enumerate() {
        if m.1 && (i == 0 || !marks[i - 1].1) {
            runs += 1;
        }
    }
    runs
}

/// n cos(theta) in `material` at the point's wavelength and angle, with Snell's law from the
/// incident medium.
pub fn n_cos(spec: &Spec, material: &str, point: &Point) -> f64 {
    let n = spec.n(material, point.lam);
    let s = point.n0 * (point.aoi * std::f64::consts::PI / 180.0).sin() / n;
    n * (1.0 - s * s).sqrt()
}

/// The thickness that makes a layer of `material` an absentee at the point, nm.
pub fn half_wave(spec: &Spec, material: &str, point: &Point) -> f64 {
    point.lam / (2.0 * n_cos(spec, material, point))
}

/// The points and pass points of the evaluator's rows.
pub fn points_of(ev: &Evaluator) -> (Vec<Point>, Vec<usize>) {
    let (points, _) = target_points(ev.spec());
    let pass = pass_indices(&points);
    (points, pass)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_target_of_one_for_t_or_zero_for_r_is_a_pass_point() {
        assert_eq!(point_kind(Channel::T, 1.0), PointKind::Pass);
        assert_eq!(point_kind(Channel::R, 0.0), PointKind::Pass);
        assert_eq!(point_kind(Channel::T, 0.0), PointKind::Stop);
        assert_eq!(point_kind(Channel::R, 1.0), PointKind::Stop);
        assert_eq!(point_kind(Channel::T, 0.99), PointKind::Neither);
    }

    fn at(lam: f64, kind: PointKind) -> Point {
        Point {
            lam,
            aoi: 0.0,
            n0: 1.0,
            weight: 1.0,
            kind,
        }
    }

    #[test]
    fn runs_count_the_pass_bands_between_stop_bands() {
        use PointKind::{Pass, Stop};
        let points = [Stop, Pass, Pass, Stop, Pass, Stop]
            .iter()
            .enumerate()
            .map(|(i, k)| at(400.0 + 10.0 * i as f64, *k))
            .collect::<Vec<_>>();
        assert_eq!(pass_runs(&points, true), 2);
        assert_eq!(pass_runs(&points, false), 0);
        assert_eq!(pass_indices(&points), vec![1, 2, 4]);
    }

    #[test]
    fn points_of_one_kind_at_one_wavelength_merge_with_their_weights_added() {
        let mut twin = at(500.0, PointKind::Pass);
        twin.weight = 2.0;
        let merged = merge_points(vec![
            at(500.0, PointKind::Pass),
            twin,
            at(500.0, PointKind::Stop),
        ]);
        assert_eq!(merged.len(), 2);
        assert_eq!(merged[0].weight, 3.0);
    }
}
