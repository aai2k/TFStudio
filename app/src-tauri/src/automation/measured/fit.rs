use std::sync::Arc;

use serde_json::{Map, Value, json};
use tf_design::{Design, new_layer_id};
use tf_materials::{Catalogs, clamp_to_covered, materials_range_coverage};
use tf_optics::resolve_eval_mode;

use super::records::{Curve, angular, held_curve};
use super::{CallResult, check, design, error, options};

mod sampling;

use sampling::median_spacing;

const CALL: &str = "fitMeasured";
const MAX_POINTS: f64 = 1_000_000.0;

pub(in crate::automation) struct Snapshot {
    pub grid: String,
    pub db: bool,
    pub clipped: bool,
    pub wavelength: Vec<f64>,
    pub measured: Vec<f64>,
}

pub(in crate::automation) fn snapshot(
    call: &str,
    fields: &Map<String, Value>,
    held: &Value,
    design: &Design,
) -> Result<Snapshot, Value> {
    let curve = Curve::from(held);
    let fit = Fit::new(call, fields, held, &curve)?;
    if angular(curve.quantity) {
        check_angle(call, design, held, held["aoi"].as_f64().unwrap_or(0.0))?;
    }
    let (bounds, clipped) = fit.bounds(design, &curve)?;
    let (wavelength, measured) = fit
        .points(curve.points, bounds, curve.quantity == "DEL")?
        .into_iter()
        .unzip();
    Ok(Snapshot {
        grid: fit.mode.into(),
        db: fit.db,
        clipped,
        wavelength,
        measured,
    })
}

pub(super) fn no_points(call: &str) -> Value {
    error(format!(
        "{call}: no measured point lies inside the range asked for and the span every material of the design has data for"
    ))
}

pub(super) fn apply(args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    let raw = design(args, CALL)?;
    let fields = options(
        args.get(2),
        CALL,
        &[
            "grid",
            "step",
            "thinEvery",
            "from",
            "to",
            "db",
            "weight",
            "output",
            "constraints",
        ],
    )?;
    let given = |key| fields.get(key);
    let name = args.get(1).and_then(Value::as_str);
    check(
        CALL,
        "curve",
        args.get(1),
        name.is_some(),
        "the name of a curve the design holds",
    )?;
    let held = held_curve(CALL, raw, name.unwrap_or_default())?;
    let curve = Curve::from(held);
    let fit = Fit::new(CALL, &fields, held, &curve)?;
    let weight = number(
        "weight",
        given("weight"),
        |v| v >= 0.0,
        "a weight of 0 or more",
    )?
    .unwrap_or(1.0);
    let output = given("output").map_or(Some("append"), Value::as_str);
    check(
        CALL,
        "output",
        given("output"),
        matches!(output, Some("append" | "replace")),
        "'append' or 'replace'",
    )?;
    let parsed = super::super::parse_design(raw, catalogs)?;
    let missing = parsed.unresolved_materials();
    if !missing.is_empty() {
        return Err(error(format!(
            "The design names materials that resolve to nothing: {}",
            missing.join(", ")
        )));
    }
    let limits = constraints(given("constraints"))?;
    let aoi = held["aoi"].as_f64().unwrap_or(0.0);
    let is_angular = angular(curve.quantity);
    if is_angular {
        check_angle(CALL, &parsed, held, aoi)?;
    }
    let (bounds, _) = fit.bounds(&parsed, &curve)?;
    let points = fit.points(curve.points, bounds, curve.quantity == "DEL")?;
    let (lambdas, targets): (Vec<_>, Vec<_>) = points.into_iter().unzip();
    let pol = if is_angular {
        "avg"
    } else {
        held["pol"].as_str().unwrap_or("avg")
    };
    let mut block = json!({ "id": new_layer_id(), "enabled": true, "type": "MCURVE", "target": 0, "targetEnd": null,
        "lambdaStart": lambdas[0], "lambdaEnd": lambdas[lambdas.len() - 1], "aoi": aoi, "pol": pol, "weight": weight,
        "quantity": if fit.db { "TDB" } else { curve.quantity }, "curveId": held["id"],
        "curveName": if curve.name.is_empty() { "Measured curve" } else { curve.name }, "gridMode": fit.mode,
        "sourceSpacingNm": fit.spacing, "sampleLambdas": lambdas, "sampleTargets": targets });
    if is_angular {
        block["side"] = json!("front");
    }
    if curve.quantity == "DEL" {
        block["deltaConvention"] = json!(held["deltaConvention"].as_str().unwrap_or("azzam"));
    }
    let mut merit = if output == Some("replace") {
        Vec::new()
    } else {
        raw["meritOperands"].as_array().cloned().unwrap_or_default()
    };
    merit.push(block);
    merit.extend(limits);
    let mut result = raw.clone();
    result["meritOperands"] = Value::Array(merit);
    Ok(result)
}

fn number(
    option: &str,
    value: Option<&Value>,
    valid: impl FnOnce(f64) -> bool,
    takes: &str,
) -> Result<Option<f64>, Value> {
    option_number(CALL, option, value, valid, takes)
}

fn option_number(
    call: &str,
    option: &str,
    value: Option<&Value>,
    valid: impl FnOnce(f64) -> bool,
    takes: &str,
) -> Result<Option<f64>, Value> {
    let parsed = value
        .and_then(Value::as_f64)
        .filter(|v| v.is_finite() && valid(*v));
    check(
        call,
        option,
        value,
        value.is_none() || parsed.is_some(),
        takes,
    )?;
    Ok(parsed)
}

fn constraints(given: Option<&Value>) -> Result<Vec<Value>, Value> {
    if given.is_none() {
        return Ok(Vec::new());
    }
    let fields = options(given, "fitMeasured constraints", &["min", "max", "weight"])?;
    let value = |key| fields.get(key);
    let min = number(
        "constraints.min",
        value("min"),
        |v| v > 0.0,
        "a thickness above 0 nm",
    )?
    .unwrap_or(10.0);
    let max = number(
        "constraints.max",
        value("max"),
        |v| v >= min,
        "a thickness of at least min",
    )?
    .unwrap_or(1000.0);
    let weight = number(
        "constraints.weight",
        value("weight"),
        |v| v >= 0.0,
        "a weight of 0 or more",
    )?
    .unwrap_or(1.0);
    if max < min {
        return Err(error("fitMeasured: constraints require 0 < min <= max"));
    }
    Ok([("MNT", min), ("MXT", max)].into_iter().map(|(kind, target)| json!({
        "id": new_layer_id(), "enabled": true, "type": kind, "lambdaStart": 1, "lambdaEnd": 1000,
        "aoi": 0, "pol": "avg", "target": target, "weight": weight
    })).collect())
}

fn check_angle(call: &str, design: &Design, held: &Value, aoi: f64) -> Result<(), Value> {
    if aoi <= 0.0 {
        return Err(error(format!(
            "{call}: a Ψ or Δ curve at normal incidence says nothing about the film; its angle is the one the ellipsometer used, above 0",
        )));
    }
    if held["side"].as_str() == Some("back") {
        return Err(error(format!(
            "{call}: a Ψ or Δ curve measured on the back side is not scored: Ψ and Δ are scored on the front side only",
        )));
    }
    if resolve_eval_mode(design).name() == "back" {
        return Err(error(format!(
            "{call}: Ψ and Δ are scored on the front side, and this design is scored on its back alone",
        )));
    }
    Ok(())
}

struct Fit<'a> {
    call: &'a str,
    mode: &'a str,
    request: [f64; 2],
    step: f64,
    thin_every: usize,
    spacing: Option<f64>,
    db: bool,
}

impl<'a> Fit<'a> {
    fn new(
        call: &'a str,
        fields: &'a Map<String, Value>,
        held: &Value,
        curve: &Curve,
    ) -> Result<Self, Value> {
        let given = |key| fields.get(key);
        let mode = given("grid").map_or(Some("measured"), Value::as_str);
        check(
            call,
            "grid",
            given("grid"),
            matches!(mode, Some("measured" | "thinned" | "uniform")),
            "'measured', 'thinned' or 'uniform'",
        )?;
        let mode = mode.unwrap_or("measured");
        let spacing = median_spacing(&curve.points);
        let step = option_number(
            call,
            "step",
            given("step"),
            |v| mode == "uniform" && v > 0.0,
            "a wavelength step in nm above 0, with grid 'uniform'",
        )?
        .unwrap_or(spacing.unwrap_or(1.0));
        let thin_every = option_number(
            call,
            "thinEvery",
            given("thinEvery"),
            |v| mode == "thinned" && v >= 1.0 && v.fract() == 0.0,
            "a whole number of 1 or more, with grid 'thinned'",
        )?
        .unwrap_or(2.0) as usize;
        let supplied_from = option_number(
            call,
            "from",
            given("from"),
            |v| v > 0.0,
            "a wavelength in nm above 0",
        )?;
        let supplied_to = option_number(
            call,
            "to",
            given("to"),
            |v| v > 0.0,
            "a wavelength in nm above 0",
        )?;
        let untrimmed_from = held["x"]
            .as_array()
            .and_then(|x| x.first())
            .and_then(Value::as_f64);
        let untrimmed_to = held["x"]
            .as_array()
            .and_then(|x| x.last())
            .and_then(Value::as_f64);
        if (supplied_from.is_some() || supplied_to.is_some())
            && !matches!(supplied_from.or(untrimmed_from).zip(supplied_to.or(untrimmed_to)), Some((a, b)) if a < b)
        {
            return Err(json!({
                "code": "wavelengthRange",
                "message": format!("{call}: from and to are wavelengths in nm, 0 < from < to; without them, the curve's first and last, {} and {} nm",
                    untrimmed_from.unwrap_or(400.0), untrimmed_to.unwrap_or(800.0)),
                "fields": { "call": call, "from": supplied_from.or(untrimmed_from), "to": supplied_to.or(untrimmed_to) },
            }));
        }
        let from = supplied_from.unwrap_or_else(|| curve.points.first().map_or(400.0, |p| p.0));
        let to = supplied_to.unwrap_or_else(|| curve.points.last().map_or(800.0, |p| p.0));
        let db = given("db").map_or(Some(false), Value::as_bool);
        check(
            call,
            "db",
            given("db"),
            db == Some(false) || (db == Some(true) && curve.quantity == "T"),
            &format!(
                "true or false; true for a T curve only, and this one is {}",
                curve.quantity
            ),
        )?;
        Ok(Self {
            call,
            mode,
            request: [from, to],
            step,
            thin_every,
            spacing,
            db: db.unwrap_or(false),
        })
    }

    fn bounds(&self, design: &Design, curve: &Curve) -> Result<([f64; 2], bool), Value> {
        let [from, to] = self.request;
        let Some((&first, &last)) = curve.points.first().zip(curve.points.last()) else {
            return Err(no_points(self.call));
        };
        let ids = [
            design.incident_medium(),
            design.exit_medium(),
            design.substrate.material.as_str(),
        ]
        .into_iter()
        .chain(
            design
                .front_layers
                .iter()
                .chain(&design.back_layers)
                .filter_map(|layer| layer.material.as_deref()),
        );
        let materials: Vec<_> = ids
            .filter_map(|id| design.material(id).ok().map(|material| (id, material)))
            .collect();
        let borrowed: Vec<_> = materials
            .iter()
            .map(|(id, material)| (*id, material.as_ref()))
            .collect();
        let coverage = materials_range_coverage(&borrowed, [from, to]);
        let [mut low, mut high] =
            clamp_to_covered(coverage.covered, [from, to]).unwrap_or([from.min(to), from.max(to)]);
        if high < from || low > to {
            return Err(no_points(self.call));
        }
        let count = ((high - low) / self.step).floor() + 1.0;
        if self.mode == "uniform" && count > MAX_POINTS {
            return Err(error(format!(
                "{}: {count:.0} points is more than {MAX_POINTS:.0}; take a larger step",
                self.call
            )));
        }
        if !coverage.offenders.is_empty()
            && let Some([a, b]) = coverage.covered
        {
            low = low.max(a);
            high = high.min(b);
        }
        let low = low.max(first.0);
        let high = high.min(last.0);
        Ok(([low, high], low > from || high < to))
    }
}
