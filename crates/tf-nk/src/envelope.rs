//! Envelope extraction of a film's index, thickness and absorption from the interference fringes
//! in its transmittance.
//!
//! Macleod, Thin-Film Optical Filters, 5th ed., "Measurement of the Optical Properties",
//! Eq. 14.12 to 14.15; with `n0 = 1` Eq. 14.15 is the form of Swanepoel, J. Phys. E 16, 1214
//! (1983). With `T_max` and `T_min` the two envelopes at one wavelength,
//!
//! ```text
//! N   = (n0^2 + nm^2)/2 + 2 n0 nm (T_max - T_min)/(T_max T_min)      (14.15)
//! nf  = [N + (N^2 - n0^2 nm^2)^(1/2)]^(1/2)
//! a   = C1 [1 - (T_max/T_min)^(1/2)] / (C2 [1 + (T_max/T_min)^(1/2)]) (14.12)
//! a   = exp(-4 pi kf df / lambda),   4 pi nf df / lambda = m pi        (14.13)
//! ```
//!
//! with `C1 = (nf + n0)(nm + nf)` and `C2 = (nf - n0)(nm - nf)`. It assumes a homogeneous film on
//! a thick transparent substrate with fringes that keep distinct peaks, so its answer is only the
//! starting point of the fit.

use crate::numeric::{ascending, max, max_of, not_above, not_at_least, round};
use serde::Serialize;

/// How shallow a ripple may be, against the deepest fringe of the curve, and still count as a
/// fringe. Fringes in one spectrum are of comparable depth and noise ripples orders of magnitude
/// shallower; the cut prunes rather than keeps, since losing a shallow fringe costs one envelope
/// point and keeping a false one costs the thickness.
const FRINGE_DEPTH_FRACTION: f64 = 0.1;

/// An order derived from a trial thickness is accepted within a quarter of an integer; past
/// that there is no telling which fringe a point belongs to.
const ORDER_TOLERANCE: f64 = 0.25;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ExtremumKind {
    Max,
    Min,
}

/// A turning point of the transmittance.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Extremum {
    pub index: usize,
    pub lambda: f64,
    pub value: f64,
    pub kind: ExtremumKind,
}

/// Index and extinction the envelopes give at one extremum; the extinction is unknown where
/// the envelopes could not produce an absorption factor.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct EnvelopePoint {
    pub lambda: f64,
    pub index: f64,
    pub extinction: Option<f64>,
}

/// What the envelope method made of a transmittance: a thickness and points, or the reason it
/// has none (`fringes`: fewer than four turning points; `orders`: no thickness fits them).
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Envelope {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thickness_nm: Option<f64>,
    pub extrema: Vec<Extremum>,
    pub extrema_count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub points: Option<Vec<EnvelopePoint>>,
}

/// Turning points by the sign change of the forward difference, alternating maximum and
/// minimum, without smoothing; a flat top reports its midpoint.
pub(crate) fn alternating_extrema(lambdas: &[f64], values: &[f64]) -> Vec<Extremum> {
    let mut extrema = Vec::new();
    let mut direction = 0;
    for index in 1..values.len() {
        let delta = values[index] - values[index - 1];
        if delta == 0.0 {
            continue;
        }
        let next = if delta > 0.0 { 1 } else { -1 };
        if direction != 0 && next != direction {
            let mut start = index - 1;
            while start > 0 && values[start - 1] == values[index - 1] {
                start -= 1;
            }
            let at = (start + index - 1) / 2;
            extrema.push(Extremum {
                index: at,
                lambda: lambdas[at],
                value: values[at],
                kind: if direction > 0 {
                    ExtremumKind::Max
                } else {
                    ExtremumKind::Min
                },
            });
        }
        direction = next;
    }
    extrema
}

/// Consecutive turning points of one kind reduced to the most extreme.
fn collapse_alternation(extrema: &[Extremum]) -> Vec<Extremum> {
    let mut kept: Vec<Extremum> = Vec::new();
    for item in extrema {
        match kept.last_mut() {
            Some(last) if last.kind == item.kind => {
                let deeper = if item.kind == ExtremumKind::Max {
                    item.value > last.value
                } else {
                    item.value < last.value
                };
                if deeper {
                    *last = *item;
                }
            }
            _ => kept.push(*item),
        }
    }
    kept
}

/// The shallowest pair of turning points dropped over and over until every one left is a
/// fringe; neighbours of one kind left behind collapse to the deeper.
pub(crate) fn significant_extrema(extrema: &[Extremum]) -> Vec<Extremum> {
    let mut kept = collapse_alternation(extrema);
    if kept.len() < 2 {
        return kept;
    }
    let contrast =
        |list: &[Extremum], index: usize| (list[index].value - list[index + 1].value).abs();
    let deepest = max_of((0..kept.len()).map(|index| {
        if index + 1 < kept.len() {
            contrast(&kept, index)
        } else {
            0.0
        }
    }));
    let minimum = deepest * FRINGE_DEPTH_FRACTION;
    while kept.len() >= 2 {
        let mut at = None;
        let mut shallowest = f64::INFINITY;
        for index in 0..kept.len() - 1 {
            let value = contrast(&kept, index);
            if value < shallowest {
                shallowest = value;
                at = Some(index);
            }
        }
        let Some(at) = at else { break };
        if shallowest >= minimum {
            break;
        }
        kept.drain(at..at + 2);
        kept = collapse_alternation(&kept);
    }
    kept
}

/// The opposing envelope at one extremum, between the two neighbours of the other kind.
fn opposing_envelope(extrema: &[Extremum], position: usize) -> Option<f64> {
    let before = extrema[position - 1];
    let after = extrema[position + 1];
    let span = after.lambda - before.lambda;
    if not_above(span, 0.0) {
        return None;
    }
    let fraction = (extrema[position].lambda - before.lambda) / span;
    Some(before.value + (after.value - before.value) * fraction)
}

/// Eq. 14.15; none where the envelopes admit no real index.
fn envelope_index(t_max: f64, t_min: f64, incident: f64, substrate: f64) -> Option<f64> {
    if not_above(t_max, 0.0) || not_above(t_min, 0.0) || t_max <= t_min {
        return None;
    }
    let product = incident * substrate;
    let n2 = (incident * incident + substrate * substrate) / 2.0
        + 2.0 * product * (t_max - t_min) / (t_max * t_min);
    let discriminant = n2 * n2 - product * product;
    if not_at_least(discriminant, 0.0) {
        return None;
    }
    let squared = n2 + discriminant.sqrt();
    (squared > 0.0).then(|| squared.sqrt())
}

/// Eq. 14.12: the single-pass amplitude factor, or none outside `(0, 1]`.
fn envelope_absorption(
    t_max: f64,
    t_min: f64,
    film: f64,
    incident: f64,
    substrate: f64,
) -> Option<f64> {
    let c1 = (film + incident) * (substrate + film);
    let c2 = (film - incident) * (substrate - film);
    if not_above(c2.abs(), 0.0) {
        return Some(1.0);
    }
    let ratio = (t_max / t_min).sqrt();
    let alpha = (c1 * (1.0 - ratio)) / (c2 * (1.0 + ratio));
    (alpha > 0.0 && alpha <= 1.0).then_some(alpha)
}

struct OrderPoint {
    position: usize,
    lambda: f64,
    index: f64,
    alpha: Option<f64>,
}

/// Thickness from the wavelengths of the extrema. Adjacent extrema differ by one order, which
/// fixes a thickness without knowing any order; the median of those estimates assigns an order
/// to every point, and the thickness is the least-squares slope of order against `4 n / lambda`
/// through the origin.
fn thickness_from_orders(points: &[OrderPoint]) -> Option<(f64, Vec<&OrderPoint>)> {
    let mut estimates = Vec::new();
    for pair in points.windows(2) {
        let (previous, current) = (&pair[0], &pair[1]);
        if current.position != previous.position + 1 {
            continue;
        }
        let slope = previous.index / previous.lambda - current.index / current.lambda;
        if slope > 0.0 {
            estimates.push(1.0 / (4.0 * slope));
        }
    }
    if estimates.is_empty() {
        return None;
    }
    estimates.sort_by(ascending);
    let first = estimates[estimates.len() / 2];

    let mut ordered = Vec::new();
    for point in points {
        let raw = 4.0 * point.index * first / point.lambda;
        let order = round(raw);
        if order >= 1.0 && (raw - order).abs() <= ORDER_TOLERANCE {
            ordered.push((point, order));
        }
    }
    if ordered.len() < 2 {
        return None;
    }
    let (mut numerator, mut denominator) = (0.0, 0.0);
    for (point, order) in &ordered {
        let u = 4.0 * point.index / point.lambda;
        numerator += order * u;
        denominator += u * u;
    }
    if not_above(denominator, 0.0) {
        return None;
    }
    Some((
        numerator / denominator,
        ordered.into_iter().map(|(point, _)| point).collect(),
    ))
}

/// The envelope method over one transmittance curve, the wavelengths ascending, with the real
/// index of the incident medium and of the substrate at a wavelength.
pub(crate) fn extract_envelope(
    lambdas: &[f64],
    transmittance: &[f64],
    incident_index: impl Fn(f64) -> f64,
    substrate_index: impl Fn(f64) -> f64,
) -> Envelope {
    let extrema = significant_extrema(&alternating_extrema(lambdas, transmittance));
    let failed = |error, extrema: Vec<Extremum>| Envelope {
        error: Some(error),
        thickness_nm: None,
        extrema_count: extrema.len(),
        extrema,
        points: None,
    };
    if extrema.len() < 4 {
        return failed("fringes", extrema);
    }
    let mut points = Vec::new();
    for position in 1..extrema.len() - 1 {
        let here = extrema[position];
        let Some(other) = opposing_envelope(&extrema, position) else {
            continue;
        };
        let (t_max, t_min) = if here.kind == ExtremumKind::Max {
            (here.value, other)
        } else {
            (other, here.value)
        };
        let incident = incident_index(here.lambda);
        let substrate = substrate_index(here.lambda);
        let Some(index) = envelope_index(t_max, t_min, incident, substrate) else {
            continue;
        };
        points.push(OrderPoint {
            position,
            lambda: here.lambda,
            index,
            alpha: envelope_absorption(t_max, t_min, index, incident, substrate),
        });
    }
    let solved = match thickness_from_orders(&points) {
        Some((thickness, kept)) if thickness > 0.0 => (thickness, kept),
        _ => return failed("orders", extrema),
    };
    let (thickness_nm, kept) = solved;
    let points = kept
        .iter()
        .map(|point| EnvelopePoint {
            lambda: point.lambda,
            index: point.index,
            // alpha = exp(-4 pi k d / lambda), Eq. 14.13, solved for k.
            extinction: point.alpha.map(|alpha| {
                max(
                    0.0,
                    -point.lambda * alpha.ln() / (4.0 * std::f64::consts::PI * thickness_nm),
                )
            }),
        })
        .collect();
    Envelope {
        error: None,
        thickness_nm: Some(thickness_nm),
        extrema_count: extrema.len(),
        extrema,
        points: Some(points),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ripples_inside_a_fringe_are_dropped() {
        let lambdas: Vec<f64> = (0..9).map(|i| 400.0 + 10.0 * i as f64).collect();
        let values = [0.80, 0.90, 0.80, 0.70, 0.7001, 0.6999, 0.80, 0.90, 0.80];
        let all = alternating_extrema(&lambdas, &values);
        assert_eq!(all.len(), 5);
        let kept = significant_extrema(&all);
        let kinds: Vec<_> = kept.iter().map(|e| e.kind).collect();
        assert_eq!(
            kinds,
            [ExtremumKind::Max, ExtremumKind::Min, ExtremumKind::Max]
        );
        assert_eq!(kept[1].value, 0.6999);
    }

    #[test]
    fn a_transparent_film_on_glass_gives_its_index() {
        // Eq. 14.15 with T_min of a quarter wave of index 2 on 1.5 in air: T_max is the bare
        // substrate, 1 - 0.04, and T_min = 4 n0 nm nf^2 / (n0 nm + nf^2)^2.
        let (n0, nm, nf): (f64, f64, f64) = (1.0, 1.5, 2.0);
        let t_max = 4.0 * n0 * nm / (n0 + nm) * (1.0 / (n0 + nm));
        let t_min = 4.0 * n0 * nm * nf * nf / (n0 * nm + nf * nf).powi(2);
        let index = envelope_index(t_max, t_min, n0, nm).unwrap();
        assert!((index - nf).abs() < 1e-12, "{index}");
        // No absorption: the factor is 1, or a rounding past it, which reads as unknown.
        let alpha = envelope_absorption(t_max, t_min, index, n0, nm);
        assert!(alpha.is_none_or(|a| (a - 1.0).abs() < 1e-12), "{alpha:?}");
    }
}
