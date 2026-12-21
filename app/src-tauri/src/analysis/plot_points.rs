//! The values the Plot Engine reads at points of a sweep: for each point of a list, a design (of
//! the designs sent, which differ in a layer thickness a sweep moves), a wavelength in nm and an
//! angle of incidence in degrees, one quantity of one family. A curve along wavelength, angle or
//! a layer thickness and a surface over two of them are lists of such points.
//!
//! - `optical`: T, R and A of the side, in natural, s or p light, under the design's cone of
//!   incidence about the angle.
//! - `phase`: the phase (degrees, unwrapped along the order of the points as the Group Delay
//!   window unwraps it along wavelength), GD, GDD and TOD of the reflected or the transmitted
//!   light; the whole part's is the light transmitted through the front coating, the substrate
//!   and the back coating.
//! - `ellipsometric`: Psi and Delta of one coating in degrees, Delta in the sign an ellipsometer
//!   writes.
//! - `merit`: the merit function of the design, which does not depend on the point's wavelength
//!   or angle.

use crate::merit_view::{MeritRequest, MeritView};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::sync::Arc;
use std::sync::atomic::Ordering;
use tf_design::Design;
use tf_materials::Catalogs;
use tf_optics::cone::spectrum_in_cone;
use tf_optics::{
    Coefficient, DeltaConvention, EllipsometrySide, EvalMode, PhaseEvaluator, PhasePoint,
    PhaseSide, PolarizationChoice, ellipsometry_spectrum, unwrapped_phase_rad,
};

/// The most points one request may hold.
pub(super) const MAX_POINTS: usize = 1_000_000;

/// Keep the interval between Stop checks short without rebuilding a spectrum per point.
const POINTS_PER_BATCH: usize = 256;

struct SweepProgress<'a> {
    run: Option<&'a super::progress::Run>,
    done: usize,
    total: usize,
}

impl SweepProgress<'_> {
    fn advance(&mut self, points: usize) -> Result<(), String> {
        if let Some(run) = self.run {
            self.done += points;
            run.update(self.done, self.total);
            if run.stop_flag().load(Ordering::Relaxed) {
                return Err("Analysis stopped.".into());
            }
        }
        Ok(())
    }

    fn batch_size(&self, len: usize) -> usize {
        if self.run.is_some() {
            POINTS_PER_BATCH
        } else {
            len.max(1)
        }
    }
}

/// A number as JSON: null where it is not one.
fn number(x: f64) -> Value {
    if x.is_finite() { json!(x) } else { Value::Null }
}

struct Point {
    design: usize,
    lambda: f64,
    theta: f64,
}

/// The points of a group that share a design and an angle, with their places in the list.
struct Group {
    design: usize,
    theta: f64,
    at: Vec<usize>,
    lambdas: Vec<f64>,
}

fn groups(points: &[Point]) -> Vec<Group> {
    let mut by_key: BTreeMap<(usize, u64), usize> = BTreeMap::new();
    let mut out: Vec<Group> = Vec::new();
    for (index, point) in points.iter().enumerate() {
        let key = (point.design, point.theta.to_bits());
        let slot = *by_key.entry(key).or_insert_with(|| {
            out.push(Group {
                design: point.design,
                theta: point.theta,
                at: Vec::new(),
                lambdas: Vec::new(),
            });
            out.len() - 1
        });
        out[slot].at.push(index);
        out[slot].lambdas.push(point.lambda);
    }
    out
}

fn text<'a>(spec: &'a Value, key: &str, default: &'a str) -> &'a str {
    spec.get(key).and_then(Value::as_str).unwrap_or(default)
}

fn optical(
    designs: &[Design],
    points: &[Point],
    spec: &Value,
    progress: &mut SweepProgress<'_>,
) -> Result<Vec<Value>, String> {
    let mode = match text(spec, "side", "front") {
        "back" => EvalMode::Back,
        "total" => EvalMode::Total,
        _ => EvalMode::Front,
    };
    let polarization = text(spec, "polarization", "avg");
    let mut values = vec![Value::Null; points.len()];
    for group in groups(points) {
        let size = progress.batch_size(group.at.len());
        for (lambdas, indices) in group.lambdas.chunks(size).zip(group.at.chunks(size)) {
            let result = spectrum_in_cone(&designs[group.design], lambdas, group.theta, mode)
                .map_err(|e| e.to_string())?;
            let series = match polarization {
                "s" => &result.s,
                "p" => &result.p,
                _ => &result.average,
            };
            for (k, &index) in indices.iter().enumerate() {
                values[index] = json!({
                    "T": number(series.transmittance[k]),
                    "R": number(series.reflectance[k]),
                    "A": number(series.absorptance[k]),
                });
            }
            progress.advance(indices.len())?;
        }
    }
    Ok(values)
}

fn phase(
    designs: &[Design],
    points: &[Point],
    spec: &Value,
    progress: &mut SweepProgress<'_>,
) -> Result<Vec<Value>, String> {
    let transmitted = text(spec, "response", "R") == "T";
    let side = match text(spec, "side", "front") {
        "back" => PhaseSide::Back,
        "total" if transmitted => PhaseSide::Whole,
        _ => PhaseSide::Front,
    };
    let coefficient = if transmitted {
        Coefficient::Transmission
    } else {
        Coefficient::Reflection
    };
    let polarization = match text(spec, "polarization", "avg") {
        "s" => PolarizationChoice::S,
        "p" => PolarizationChoice::P,
        _ => PolarizationChoice::Average,
    };
    let mut at: Vec<Option<PhasePoint>> = vec![None; points.len()];
    for group in groups(points) {
        let evaluator = PhaseEvaluator::new(&designs[group.design], side, coefficient, group.theta)
            .map_err(|e| e.to_string())?;
        let size = progress.batch_size(group.at.len());
        for (lambdas, indices) in group.lambdas.chunks(size).zip(group.at.chunks(size)) {
            for (&lambda, &index) in lambdas.iter().zip(indices) {
                at[index] = Some(evaluator.evaluate(lambda, polarization));
            }
            progress.advance(indices.len())?;
        }
    }
    let at: Vec<PhasePoint> = at.into_iter().flatten().collect();
    let unwrapped = unwrapped_phase_rad(&at, side == PhaseSide::Whole);
    Ok(at
        .iter()
        .zip(unwrapped)
        .map(|(point, phase_rad)| match &point.values {
            Ok(v) => json!({
                "valid": true,
                "phaseDeg": number(phase_rad.to_degrees()),
                "gd": number(v.gd_fs),
                "gdd": number(v.gdd_fs2),
                "tod": number(v.tod_fs3),
            }),
            Err(_) => {
                json!({ "valid": false, "phaseDeg": null, "gd": null, "gdd": null, "tod": null })
            }
        })
        .collect())
}

fn ellipsometric(
    designs: &[Design],
    points: &[Point],
    spec: &Value,
    progress: &mut SweepProgress<'_>,
) -> Result<Vec<Value>, String> {
    let side = if text(spec, "side", "front") == "back" {
        EllipsometrySide::Back
    } else {
        EllipsometrySide::Front
    };
    let mut values = vec![Value::Null; points.len()];
    for group in groups(points) {
        let size = progress.batch_size(group.at.len());
        for (lambdas, indices) in group.lambdas.chunks(size).zip(group.at.chunks(size)) {
            let result = ellipsometry_spectrum(
                &designs[group.design],
                side,
                lambdas,
                group.theta,
                DeltaConvention::Azzam,
            )
            .map_err(|e| e.to_string())?;
            for (k, &index) in indices.iter().enumerate() {
                values[index] = json!({ "psi": number(result.psi_deg[k]), "delta": number(result.delta_deg[k]) });
            }
            progress.advance(indices.len())?;
        }
    }
    Ok(values)
}

fn merit(
    raw: &[Value],
    points: &[Point],
    catalogs: &Option<Arc<Catalogs>>,
    progress: &mut SweepProgress<'_>,
) -> Result<Vec<Value>, String> {
    let mut by_design: BTreeMap<usize, Value> = BTreeMap::new();
    let mut values = Vec::with_capacity(points.len());
    for batch in points.chunks(progress.batch_size(points.len())) {
        values.extend(batch.iter().map(|point| {
            by_design
                .entry(point.design)
                .or_insert_with(|| {
                    let request = MeritRequest {
                        design: raw[point.design].clone(),
                        operands: None,
                        fringes: true,
                    };
                    let mf = request
                        .design(catalogs.clone())
                        .ok()
                        .and_then(|d| MeritView::compute(&d, &request).ok())
                        .and_then(|view| view.mf);
                    json!({ "mf": mf.map_or(Value::Null, number) })
                })
                .clone()
        }));
        progress.advance(batch.len())?;
    }
    Ok(values)
}

/// The value of `payload.quantity` at each of `payload.points`, in order, as `{ values }`.
/// `designs` are the designs the points name by `design`, `quantity` is `{ family, side,
/// polarization, response }` (`response` `R` or `T` for a phase).
pub(super) fn values(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    evaluate(payload, catalogs, None)
}

pub(super) fn run(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let run = super::progress::Run::begin("plotPoints", &payload)?;
    let result = evaluate(payload, catalogs, Some(&run));
    if run.is_stopped() {
        return Ok(json!({ "stopped": true }));
    }
    result
}

fn evaluate(
    payload: Value,
    catalogs: Option<Arc<Catalogs>>,
    run: Option<&super::progress::Run>,
) -> Result<Value, String> {
    let raw = payload
        .get("designs")
        .and_then(Value::as_array)
        .ok_or("The payload has no designs.")?;
    let listed = payload
        .get("points")
        .and_then(Value::as_array)
        .ok_or("The payload has no points.")?;
    let spec = payload
        .get("quantity")
        .ok_or("The payload has no quantity.")?;
    if listed.len() > MAX_POINTS {
        return Err(format!("That is more than {MAX_POINTS} points."));
    }
    let mut progress = SweepProgress {
        run,
        done: 0,
        total: listed.len(),
    };
    progress.advance(0)?;
    let points: Vec<Point> = listed
        .iter()
        .map(|p| {
            let design = p.get("design").and_then(Value::as_u64).unwrap_or(0) as usize;
            if design >= raw.len() {
                return Err("A point names a design the payload does not have.".to_string());
            }
            Ok(Point {
                design,
                lambda: p.get("lambda").and_then(Value::as_f64).unwrap_or(f64::NAN),
                theta: p.get("theta").and_then(Value::as_f64).unwrap_or(0.0),
            })
        })
        .collect::<Result<_, _>>()?;
    let family = text(spec, "family", "optical");
    let designs: Vec<Design> = if family == "merit" {
        Vec::new()
    } else {
        raw.iter()
            .map(|r| {
                let mut design = Design::from_json(&r.to_string()).map_err(|e| e.to_string())?;
                design.catalogs = catalogs.clone();
                Ok(design)
            })
            .collect::<Result<_, String>>()?
    };
    let values = match family {
        "optical" => optical(&designs, &points, spec, &mut progress)?,
        "phase" => phase(&designs, &points, spec, &mut progress)?,
        "ellipsometric" => ellipsometric(&designs, &points, spec, &mut progress)?,
        "merit" => merit(raw, &points, &catalogs, &mut progress)?,
        other => {
            return Err(format!(
                "The backend has no plot quantity family called {other}."
            ));
        }
    };
    Ok(json!({ "values": values }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn coated(thickness: f64) -> Value {
        json!({
            "name": "AR", "substrate": { "material": "builtin:BK7" },
            "frontLayers": [{ "id": "a", "material": "builtin:MgF2", "thickness": thickness }],
            "backLayers": [],
            "meritOperands": [{ "id": "t", "type": "T", "enabled": true, "lambdaStart": 550, "aoi": 0,
                                "pol": "avg", "target": 1, "weight": 1 }],
        })
    }

    #[test]
    fn cancellable_sweep_keeps_point_order_and_honors_stop() {
        let payload = json!({
            "runId": "plot-points-test",
            "designs": [coated(100.0)],
            "points": (0..300).map(|k| json!({"lambda": 400 + k, "theta": 10})).collect::<Vec<_>>(),
            "quantity": { "family": "optical", "side": "front", "polarization": "avg" }
        });
        assert_eq!(run(payload.clone(), None), values(payload.clone(), None));
        let job = super::super::progress::Run::begin("plotPoints", &payload).unwrap();
        assert_eq!(
            super::super::progress::stop("plotPoints", &payload),
            json!(true)
        );
        assert_eq!(
            evaluate(payload, None, Some(&job)).unwrap_err(),
            "Analysis stopped."
        );
    }

    fn ask(family: &str, extra: Value, points: Vec<Value>) -> Value {
        let mut quantity = json!({ "family": family, "side": "front", "polarization": "avg" });
        for (key, value) in extra.as_object().unwrap() {
            quantity[key] = value.clone();
        }
        values(
            json!({ "designs": [coated(100.0), coated(120.0)], "points": points, "quantity": quantity }),
            None,
        )
        .unwrap()
    }

    #[test]
    fn optical_points_are_the_spectrum_of_their_design_and_angle() {
        let points = vec![
            json!({ "design": 0, "lambda": 550.0, "theta": 0.0 }),
            json!({ "design": 1, "lambda": 550.0, "theta": 0.0 }),
            json!({ "design": 0, "lambda": 600.0, "theta": 40.0 }),
        ];
        let answer = ask("optical", json!({}), points);
        let at = |i: usize, k: &str| answer["values"][i][k].as_f64().unwrap();
        for i in 0..3 {
            assert!((at(i, "T") + at(i, "R") + at(i, "A") - 1.0).abs() < 1e-12);
        }
        assert!(
            (at(0, "R") - at(1, "R")).abs() > 1e-6,
            "a thicker layer reflects differently"
        );
        let alone = values(
            json!({
                "designs": [coated(100.0)],
                "points": [{ "design": 0, "lambda": 600.0, "theta": 40.0 }],
                "quantity": { "family": "optical", "side": "front", "polarization": "avg" },
            }),
            None,
        )
        .unwrap();
        assert_eq!(alone["values"][0]["R"], answer["values"][2]["R"]);
    }

    #[test]
    fn a_phase_is_unwrapped_along_the_order_of_the_points() {
        let points: Vec<Value> = (0..40)
            .map(|i| json!({ "design": 0, "lambda": 500.0 + 5.0 * f64::from(i), "theta": 0.0 }))
            .collect();
        let answer = ask("phase", json!({ "response": "R" }), points);
        let phases: Vec<f64> = answer["values"]
            .as_array()
            .unwrap()
            .iter()
            .map(|v| v["phaseDeg"].as_f64().unwrap())
            .collect();
        assert!(
            phases.windows(2).all(|w| (w[1] - w[0]).abs() < 180.0),
            "no jump of a turn: {phases:?}"
        );
        assert!(answer["values"][0]["gdd"].is_number());
    }

    #[test]
    fn psi_delta_and_the_merit_are_read_at_each_design() {
        let points = vec![
            json!({ "design": 0, "lambda": 550.0, "theta": 65.0 }),
            json!({ "design": 1, "lambda": 550.0, "theta": 65.0 }),
        ];
        let ellipsometric = ask("ellipsometric", json!({}), points.clone());
        assert!(
            ellipsometric["values"][0]["psi"].is_number()
                && ellipsometric["values"][1]["delta"].is_number()
        );
        let merit = ask("merit", json!({}), points);
        let (a, b) = (
            merit["values"][0]["mf"].as_f64().unwrap(),
            merit["values"][1]["mf"].as_f64().unwrap(),
        );
        assert_ne!(a, b);
    }

    #[test]
    fn a_bad_request_is_refused_by_name() {
        assert!(
            values(
                json!({ "designs": [], "points": [], "quantity": { "family": "nothing" } }),
                None
            )
            .unwrap_err()
            .contains("nothing")
        );
        let stray = json!({ "designs": [coated(1.0)], "points": [{ "design": 4 }], "quantity": { "family": "optical" } });
        assert!(values(stray, None).unwrap_err().contains("design"));
    }
}
