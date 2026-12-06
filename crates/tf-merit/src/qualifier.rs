//! The checks of a design's specification: each qualifier is one requirement, such as "T at 550 nm
//! at least 99 %", worked out on the design and held against its threshold.
//!
//! A check reads the design through the merit function's own rows, so the specification and the
//! merit function cannot disagree: a point, a band average, a band extremum, an integral and the
//! wavelength of a peak are the rows of that name; the width and the edge of a band are
//! [`crate::band_crossings`]; a peak-to-peak error reads a measured-curve block; the layer count
//! and the thickness budget count the layers of the side the design is evaluated on.
//!
//! A qualifier is a JSON object as the design file holds it; its result is a JSON object of the
//! shape the Specification window reads: `value`, `pass`, `deviation`, `unit`, the `threshold` the
//! value was held to, or a `summaryKey` saying why it has no value.

use crate::band_scan::{BandScan, DEFAULT_CROSSING_FLAG, band_crossings, crossing_level};
use crate::context::Context;
use crate::error::MeritError;
use crate::evaluate::evaluate_in;
use crate::fringe::with_fringe_sample_counts;
use crate::operand::{Channel, Kind, Operand, Pol};
use crate::sampling::{flag_step_nm, looks_for_peak};
use serde_json::{Map, Value, json};
use tf_design::{Design, Layer};
use tf_optics::{EvalMode, resolve_eval_mode};

/// The result of a check that is switched off, which counts in no verdict.
fn disabled() -> Value {
    json!({ "value": null, "pass": null, "deviation": null, "unit": "", "summaryKey": "disabled" })
}

/// The number a field holds, none where it has none.
fn number(q: &Value, name: &str) -> Option<f64> {
    q.get(name).and_then(Value::as_f64)
}

/// The number a field holds, NaN where it has none.
fn nan_or(q: &Value, name: &str) -> f64 {
    number(q, name).unwrap_or(f64::NAN)
}

fn text<'a>(q: &'a Value, name: &str) -> Option<&'a str> {
    q.get(name).and_then(Value::as_str)
}

/// The polarization of a check: its own, natural light where it has none.
fn pol_name(q: &Value) -> &str {
    text(q, "pol").filter(|p| !p.is_empty()).unwrap_or("avg")
}

/// The channel of a check: the one its kind hard-codes (`T_AT`, `R_AVG`, ...), or its `channel`,
/// T where it has none.
fn channel_of(q: &Value, kind: &str) -> Option<(Channel, char)> {
    let named = match kind {
        "T_AT" | "T_AVG" => "T",
        "R_AT" | "R_AVG" => "R",
        "A_AT" | "A_AVG" => "A",
        _ => text(q, "channel").filter(|c| !c.is_empty()).unwrap_or("T"),
    };
    match named {
        "T" => Some((Channel::T, 'T')),
        "R" => Some((Channel::R, 'R')),
        "A" => Some((Channel::A, 'A')),
        _ => None,
    }
}

/// A check's Step as a row's flag, where it sets a step (`flagStepNm`).
fn own_flag(q: &Value) -> Option<f64> {
    number(q, "flag").filter(|f| flag_step_nm(Some(*f)).is_some())
}

/// The Step a check reads its row of `type_code` at: its own, on a row that takes one (a band row,
/// or a search for a peak); none when `coarse` asks for a first answer quickly.
fn step_flag(q: &Value, type_code: &str, coarse: bool) -> Option<f64> {
    if coarse {
        return None;
    }
    let kind = Kind::of(type_code);
    let takes = kind.is_band_grid_row()
        || kind
            .extremum()
            .is_some_and(|search| looks_for_peak(search.channel, search.lowest));
    if takes { own_flag(q) } else { None }
}

/// The row a check stands for: `type_code` over `lambda_start` to `lambda_end` at the check's
/// angle and polarization, with `flag` as its Step.
fn row(q: &Value, type_code: &str, lambda_start: f64, lambda_end: f64, flag: Option<f64>) -> Value {
    let mut row = json!({
        "id": "check", "enabled": true, "type": type_code,
        "lambdaStart": lambda_start, "lambdaEnd": lambda_end,
        "aoi": nan_or(q, "aoi"), "pol": pol_name(q), "target": 0, "weight": 1,
    });
    if let Some(flag) = flag {
        row["flag"] = json!(flag);
    }
    row
}

/// The value of a row read as the merit function table and a run read it: band rows sampled for
/// the design's fringes.
fn row_value(context: &Context, row: &Value) -> Option<f64> {
    let rows = with_fringe_sample_counts(&[Operand::from_value(row)], context);
    evaluate_in(context, &rows).values[0].filter(|v| v.is_finite())
}

/// Half a unit in the last digit a value in `unit` is shown to, in the value's own unit, or 0 for
/// a value written in full. A check passes a value this close past a bound, so a value shown on
/// its bound passes.
fn shown_slack(unit: &str) -> f64 {
    match unit {
        "%" => 0.5 / (100.0 * 1e3),
        "nm" => 0.5 / 1e2,
        "dB" => 0.5 / 1e3,
        _ => 0.0,
    }
}

/// The tolerance an equality check is held to: its `tol` when above 0, else none.
fn eq_tolerance(q: &Value) -> f64 {
    number(q, "tol").filter(|t| *t > 0.0).unwrap_or(0.0)
}

/// The verdict and the deviation of a finite value against a check's threshold. The verdict lets
/// the value `slack` past a bound; the deviation, which is above 0 where the check is violated,
/// does not.
fn compare_to_threshold(q: &Value, value: f64, slack: f64) -> (bool, f64) {
    let target = nan_or(q, "target");
    match text(q, "cmp") {
        Some("ge") => (value >= target - slack, target - value),
        Some("le") => (value <= target + slack, value - target),
        Some("eq") => {
            let tol = eq_tolerance(q) + slack;
            (
                value >= target - tol && value <= target + tol,
                (value - target).abs(),
            )
        }
        Some("between") => {
            let (lo, hi) = (nan_or(q, "lo"), nan_or(q, "hi"));
            let deviation = if value < lo {
                lo - value
            } else if value > hi {
                value - hi
            } else {
                0.0
            };
            (value >= lo - slack && value <= hi + slack, deviation)
        }
        _ => (false, 0.0),
    }
}

/// The threshold a check holds its value to, as the result states it.
fn threshold_of(q: &Value) -> Value {
    let mut out = Map::new();
    for name in ["cmp", "target", "tol", "lo", "hi"] {
        if let Some(value) = q.get(name) {
            out.insert(name.to_string(), value.clone());
        }
    }
    Value::Object(out)
}

/// A finished check: its value held to its threshold, or `notComputable` where it has none.
fn finish_compare(q: &Value, value: Option<f64>, unit: &str) -> Value {
    match value.filter(|v| v.is_finite()) {
        None => json!({
            "value": value, "pass": false, "deviation": null, "unit": unit, "summaryKey": "notComputable",
        }),
        Some(value) => {
            let (pass, deviation) = compare_to_threshold(q, value, shown_slack(unit));
            json!({
                "value": value, "pass": pass, "deviation": deviation, "unit": unit,
                "threshold": threshold_of(q),
            })
        }
    }
}

/// A check that cannot be worked out and says why.
fn without_value(unit: &str, key: &str, args: Vec<Value>) -> Value {
    let mut result = json!({
        "value": null, "pass": false, "deviation": null, "unit": unit, "summaryKey": key,
    });
    if !args.is_empty() {
        result["summaryArgs"] = Value::Array(args);
    }
    result
}

/// The layers a thickness budget or a layer count adds up: those of the side the check names
/// (both where it names none), as the design is evaluated with them. A design scored on one side
/// has no other; a symmetric design's back is its front mirrored.
fn counted_layers<'a>(q: &Value, design: &'a Design, mirrored: &'a [Layer]) -> Vec<&'a Layer> {
    let mode = resolve_eval_mode(design);
    let front: &[Layer] = if mode == EvalMode::Back {
        &[]
    } else {
        &design.front_layers
    };
    let back: &[Layer] = if mode == EvalMode::Front {
        &[]
    } else if design.surface_mode() == "symmetric" {
        mirrored
    } else {
        &design.back_layers
    };
    let side = text(q, "side").filter(|s| matches!(*s, "front" | "back"));
    let front = if side == Some("back") { &[] } else { front };
    let back = if side == Some("front") { &[] } else { back };
    front.iter().chain(back).collect()
}

/// The width or the edge a band check reads, in nm, with the reason it has none.
fn band_value(q: &Value, kind: &str, context: &Context, coarse: bool) -> Value {
    let Some((channel, _)) = channel_of(q, kind) else {
        return finish_compare(q, None, "nm");
    };
    let pol = match pol_name(q) {
        "s" => Pol::S,
        "p" => Pol::P,
        _ => Pol::Average,
    };
    let flag = if coarse {
        DEFAULT_CROSSING_FLAG
    } else {
        own_flag(q).unwrap_or(DEFAULT_CROSSING_FLAG)
    };
    let scan = BandScan {
        channel,
        pol,
        aoi_deg: nan_or(q, "aoi"),
        lambda_start: nan_or(q, "lambdaStart"),
        lambda_end: nan_or(q, "lambdaEnd"),
        notch: text(q, "direction") == Some("min"),
        level: number(q, "level"),
        flag: Some(flag),
        band_points: number(q, "bandPoints"),
    };
    let Ok(crossings) = band_crossings(&scan, context) else {
        return finish_compare(q, None, "nm");
    };
    let percent = format!("{:.0}", crossing_level(scan.level) * 100.0);
    if kind == "FWHM" {
        return match crossings.width() {
            Some(width) => finish_compare(q, Some(width), "nm"),
            None => without_value(
                "nm",
                "fwhmNotBracketed",
                vec![
                    json!(percent),
                    json!(scan.lambda_start),
                    json!(scan.lambda_end),
                ],
            ),
        };
    }
    let edge = match text(q, "edgeSide") {
        Some("left") => crossings.left(),
        Some("right") => crossings.right(),
        _ => crossings.edge(false),
    };
    match edge {
        Some(edge) => finish_compare(q, Some(edge), "nm"),
        None => without_value("nm", "edgeNotCrossed", vec![json!(percent)]),
    }
}

/// One check worked out on the design held by `context`.
fn qualifier_result(
    design: &Design,
    mirrored: &[Layer],
    context: &Context,
    q: &Value,
    coarse: bool,
) -> Value {
    if q.get("enabled") != Some(&Value::Bool(true)) {
        return disabled();
    }
    let kind = text(q, "kind").unwrap_or("");
    let known = [
        "THICKNESS_BUDGET",
        "LAYER_COUNT",
        "T_AT",
        "R_AT",
        "A_AT",
        "T_AVG",
        "R_AVG",
        "A_AVG",
        "MIN_MAX",
        "INTEGRAL",
        "CENTRAL_LAMBDA",
        "FWHM",
        "EDGE_LAMBDA",
        "PPEF",
    ];
    if !known.contains(&kind) {
        return without_value("", "unknownKind", vec![json!(kind)]);
    }
    // There is no spectrum at a wavelength of 0 or below, so a check that reads one has no value, in
    // the unit its value would have had.
    let wavelengths: Vec<f64> = match kind {
        "T_AT" | "R_AT" | "A_AT" => vec![nan_or(q, "lambda")],
        "THICKNESS_BUDGET" | "LAYER_COUNT" | "PPEF" => vec![],
        _ => vec![nan_or(q, "lambdaStart"), nan_or(q, "lambdaEnd")],
    };
    if wavelengths.iter().any(|l| *l <= 0.0) {
        let in_nm = matches!(kind, "CENTRAL_LAMBDA" | "FWHM" | "EDGE_LAMBDA");
        return finish_compare(q, None, if in_nm { "nm" } else { "%" });
    }
    match kind {
        "THICKNESS_BUDGET" => {
            let total = counted_layers(q, design, mirrored)
                .iter()
                .map(|l| l.thickness_nm())
                .sum();
            finish_compare(q, Some(total), "nm")
        }
        "LAYER_COUNT" => finish_compare(
            q,
            Some(counted_layers(q, design, mirrored).len() as f64),
            "",
        ),
        "FWHM" | "EDGE_LAMBDA" => band_value(q, kind, context, coarse),
        "PPEF" => ppef_result(q, design, context),
        _ => match scalar_row(q, kind, coarse) {
            Some((row, unit)) => finish_compare(q, row_value(context, &row), unit),
            None => finish_compare(q, None, "%"),
        },
    }
}

/// The merit row a point, band, extremum, integral or centre check reads, with the unit of its
/// value.
fn scalar_row(q: &Value, kind: &str, coarse: bool) -> Option<(Value, &'static str)> {
    let (_, letter) = channel_of(q, kind)?;
    let (start, end) = (nan_or(q, "lambdaStart"), nan_or(q, "lambdaEnd"));
    let min = text(q, "direction") == Some("min");
    Some(match kind {
        "T_AT" | "R_AT" | "A_AT" => {
            let lambda = nan_or(q, "lambda");
            (row(q, &letter.to_string(), lambda, lambda, None), "%")
        }
        "T_AVG" | "R_AVG" | "A_AVG" => {
            let type_code = format!("{letter}AV");
            let flag = step_flag(q, &type_code, coarse);
            (row(q, &type_code, start, end, flag), "%")
        }
        "MIN_MAX" => {
            let type_code = format!("{letter}{}", if min { "MN" } else { "MX" });
            let flag = step_flag(q, &type_code, coarse);
            (row(q, &type_code, start, end, flag), "%")
        }
        "INTEGRAL" => {
            let type_code = format!("{letter}IW");
            let flag = step_flag(q, &type_code, coarse);
            let mut integral = row(q, &type_code, start, end, flag);
            let given = |name: &str, id: &str| {
                q.get(name)
                    .filter(|v| !v.is_null())
                    .cloned()
                    .unwrap_or_else(|| json!({ "id": id }))
            };
            integral["source"] = given("source", "D65");
            integral["detector"] = given("detector", "photopic");
            if let Some(points) = number(q, "bandPoints") {
                integral["bandPoints"] = json!(points);
            }
            (integral, "%")
        }
        "CENTRAL_LAMBDA" => {
            let type_code = format!("{}{letter}", if min { "MNW" } else { "MXW" });
            let flag = step_flag(q, &type_code, coarse);
            (row(q, &type_code, start, end, flag), "nm")
        }
        _ => return None,
    })
}

/// The measured block and the PPEF row read by a check.
fn ppef_rows(q: &Value, design: &Design) -> Option<[Operand; 2]> {
    let id = text(q, "curveId")?;
    let curve = design
        .other
        .get("measuredCurves")?
        .as_array()?
        .iter()
        .find(|curve| text(curve, "id") == Some(id))?;
    let lambdas = curve.get("x")?.as_array()?;
    let targets = curve.get("y")?.as_array()?;
    let min = number(curve, "trimMin").unwrap_or(f64::NEG_INFINITY);
    let max = number(curve, "trimMax").unwrap_or(f64::INFINITY);
    let (lambdas, targets): (Vec<_>, Vec<_>) = lambdas
        .iter()
        .zip(targets)
        .filter(|(lambda, _)| {
            lambda
                .as_f64()
                .is_none_or(|lambda| lambda >= min && lambda <= max)
        })
        .unzip();
    if lambdas.is_empty() {
        return None;
    }
    let quantity = text(curve, "quantity")
        .filter(|quantity| !quantity.is_empty())
        .unwrap_or("R");
    let block = Operand::from_value(&json!({
        "id": "curve", "enabled": true, "type": "MCURVE", "target": 0, "weight": 0,
        "quantity": quantity, "aoi": number(curve, "aoi").unwrap_or(0.0), "pol": pol_name(curve),
        "sampleLambdas": lambdas, "sampleTargets": targets,
    }));
    let row = Operand::from_value(&json!({
        "id": "check", "enabled": true, "type": "PPEF", "refId": "curve", "target": 0, "weight": 1,
    }));
    Some([block, row])
}

fn ppef_result(q: &Value, design: &Design, context: &Context) -> Value {
    let Some(rows) = ppef_rows(q, design) else {
        return without_value("dB", "noCurve", vec![]);
    };
    finish_compare(q, evaluate_in(context, &rows).values[1], "dB")
}

/// The result of each check of `qualifiers` on `design`, in order. A check that is switched off
/// has none (`pass` null). A material of the design that does not resolve stops the evaluation.
/// `coarse` reads every check at its default step instead of its own, for a first answer quickly.
pub fn qualifier_results(
    design: &Design,
    qualifiers: &[Value],
    coarse: bool,
) -> Result<Vec<Value>, MeritError> {
    let context = Context::new(design)?;
    let mirrored: Vec<Layer> = design.front_layers.iter().rev().cloned().collect();
    Ok(qualifiers
        .iter()
        .map(|q| qualifier_result(design, &mirrored, &context, q, coarse))
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn design() -> Design {
        let mut design = Design::new("spec");
        design.front_layers = vec![
            Layer::new("builtin:MgF2", 100.0),
            Layer::new("builtin:TiO2", 30.0),
        ];
        design
    }

    fn check(q: Value) -> Value {
        qualifier_results(&design(), &[q], false).unwrap().remove(0)
    }

    fn at(cmp: &str, target: f64) -> Value {
        json!({ "enabled": true, "kind": "T_AT", "lambda": 550, "aoi": 0, "pol": "avg", "cmp": cmp, "target": target })
    }

    #[test]
    fn a_value_is_held_to_its_threshold() {
        let low = check(at("ge", 0.5));
        assert_eq!(low["pass"], true);
        assert_eq!(low["unit"], "%");
        assert!(low["deviation"].as_f64().unwrap() < 0.0);
        let high = check(at("ge", 0.9999));
        assert_eq!(high["pass"], false);
        assert!(high["deviation"].as_f64().unwrap() > 0.0);
        assert_eq!(high["threshold"]["cmp"], "ge");
        assert_eq!(check(at("le", 0.0))["pass"], false);
    }

    #[test]
    fn a_value_shown_on_its_bound_passes() {
        let value = check(at("ge", 0.0))["value"].as_f64().unwrap();
        // 5e-6 of a fraction is half the last digit of a percent shown to three places.
        assert_eq!(check(at("ge", value + 4e-6))["pass"], true);
        assert_eq!(check(at("ge", value + 6e-6))["pass"], false);
    }

    #[test]
    fn an_equality_and_a_range_check_their_bounds() {
        let value = check(at("ge", 0.0))["value"].as_f64().unwrap();
        let mut eq = at("eq", value);
        eq["tol"] = json!(0.001);
        assert_eq!(check(eq.clone())["pass"], true);
        eq["target"] = json!(value + 0.01);
        assert_eq!(check(eq)["pass"], false);
        let mut between = at("between", 0.0);
        between["lo"] = json!(value - 0.01);
        between["hi"] = json!(value + 0.01);
        assert_eq!(check(between.clone())["pass"], true);
        between["lo"] = json!(value + 0.005);
        let outside = check(between);
        assert_eq!(outside["pass"], false);
        assert!((outside["deviation"].as_f64().unwrap() - 0.005).abs() < 1e-12);
    }

    #[test]
    fn the_geometry_checks_count_the_layers_of_a_side() {
        let budget = check(
            json!({ "enabled": true, "kind": "THICKNESS_BUDGET", "cmp": "le", "target": 200 }),
        );
        assert_eq!(budget["value"], 130.0);
        assert_eq!(budget["unit"], "nm");
        assert_eq!(budget["pass"], true);
        let count = check(
            json!({ "enabled": true, "kind": "LAYER_COUNT", "cmp": "eq", "target": 2, "tol": 0 }),
        );
        assert_eq!(count["value"], 2.0);
        assert_eq!(count["pass"], true);
        let back = check(
            json!({ "enabled": true, "kind": "LAYER_COUNT", "side": "back", "cmp": "ge", "target": 0 }),
        );
        assert_eq!(back["value"], 0.0);
    }

    #[test]
    fn a_check_that_cannot_be_worked_out_says_why() {
        assert_eq!(
            check(json!({ "enabled": false, "kind": "T_AT" }))["summaryKey"],
            "disabled"
        );
        assert_eq!(
            check(json!({ "enabled": false, "kind": "T_AT" }))["pass"],
            Value::Null
        );
        let unknown = check(json!({ "enabled": true, "kind": "NOPE" }));
        assert_eq!(
            (
                unknown["summaryKey"].as_str(),
                unknown["summaryArgs"][0].as_str()
            ),
            (Some("unknownKind"), Some("NOPE"))
        );
        let no_wavelength = check(
            json!({ "enabled": true, "kind": "T_AVG", "lambdaStart": 0, "lambdaEnd": 700, "cmp": "ge", "target": 0 }),
        );
        assert_eq!(
            (
                no_wavelength["summaryKey"].as_str(),
                no_wavelength["pass"].clone()
            ),
            (Some("notComputable"), json!(false))
        );
        let no_curve = check(
            json!({ "enabled": true, "kind": "PPEF", "curveId": "x", "cmp": "le", "target": 1 }),
        );
        assert_eq!(no_curve["summaryKey"], "noCurve");
    }

    #[test]
    fn a_band_check_reads_the_rows_of_the_merit_function() {
        let design = design();
        let q = json!({
            "enabled": true, "kind": "T_AVG", "lambdaStart": 450, "lambdaEnd": 650, "aoi": 0, "pol": "avg",
            "cmp": "ge", "target": 0,
        });
        let got = qualifier_results(&design, &[q], false).unwrap().remove(0)["value"]
            .as_f64()
            .unwrap();
        let row = Operand::from_value(&json!({
            "id": "t", "enabled": true, "type": "TAV", "lambdaStart": 450, "lambdaEnd": 650, "aoi": 0,
            "pol": "avg", "target": 0, "weight": 1,
        }));
        let context = Context::new(&design).unwrap();
        let rows = with_fringe_sample_counts(&[row], &context);
        assert_eq!(got, evaluate_in(&context, &rows).values[0].unwrap());
    }

    #[test]
    fn a_width_that_is_not_in_the_band_says_so() {
        let q = json!({
            "enabled": true, "kind": "FWHM", "channel": "T", "lambdaStart": 540, "lambdaEnd": 560, "aoi": 0,
            "pol": "avg", "direction": "max", "level": 0.5, "cmp": "le", "target": 10,
        });
        let result = check(q);
        assert_eq!(result["summaryKey"], "fwhmNotBracketed");
        assert_eq!(result["summaryArgs"], json!(["50", 540.0, 560.0]));
        assert_eq!(result["pass"], false);
    }
}
