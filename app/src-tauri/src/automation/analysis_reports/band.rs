use super::stack::validate_materials;
use super::{CallResult, QUANTITIES, ReportOptions, bad_value, error};
use crate::automation::parse_design;
use serde_json::{Value, json};
use std::sync::Arc;
use tf_materials::Catalogs;
use tf_merit::{BandCrossings, BandScan, Channel, Context, Pol, band_crossings};
use tf_optics::resolve_eval_mode;

const ANGLE: &str = "an angle of incidence in degrees, 0 <= angle < 90";

pub(super) fn call(name: &str, args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    let (feature, opts) = feature_options(name, args)?;
    let angle = opts.float("angle", 0.0, ANGLE, |n| (0.0..90.0).contains(&n))?;
    let mut search = search_options(&opts, feature)?;
    let angles = if name == "edgeShift" {
        edge_angles(&opts)?
    } else {
        vec![angle]
    };
    let design = parse_design(args.first().unwrap_or(&Value::Null), catalogs)?;
    validate_materials(&design)?;
    let mode = resolve_eval_mode(&design).name();
    let context = Context::new(&design).map_err(|err| error(err.to_string()))?;
    let mut rows = Vec::new();
    for &theta in &angles {
        search.scan.aoi_deg = theta;
        let crossings =
            band_crossings(&search.scan, &context).map_err(|err| error(err.to_string()))?;
        rows.push(feature_row(&crossings, feature, search.right_edge));
    }
    if name == "bandFeature" {
        Ok(single_report(rows.remove(0), feature, &search, mode, angle))
    } else {
        Ok(edge_report(&rows, &search, mode, &angles))
    }
}

fn feature_options<'a>(
    name: &'a str,
    args: &'a [Value],
) -> Result<(&'a str, ReportOptions<'a>), Value> {
    let given = args.get(1).unwrap_or(&Value::Null);
    let feature = if name == "edgeShift" {
        "edge"
    } else {
        given["feature"]
            .as_str()
            .filter(|f| ["peak", "edge", "fwhm"].contains(f))
            .ok_or_else(|| {
                bad_value(
                    name,
                    "feature",
                    "'peak', 'edge' or 'fwhm'",
                    given.get("feature"),
                )
            })?
    };
    let keys: &[&str] = match (name, feature) {
        ("edgeShift", _) => &[
            "from",
            "to",
            "angles",
            "quantity",
            "direction",
            "level",
            "edgeSide",
            "step",
            "env",
        ],
        (_, "peak") => &[
            "feature",
            "from",
            "to",
            "quantity",
            "angle",
            "direction",
            "step",
            "env",
        ],
        (_, "edge") => &[
            "feature",
            "from",
            "to",
            "quantity",
            "angle",
            "direction",
            "level",
            "edgeSide",
            "step",
            "env",
        ],
        _ => &[
            "feature",
            "from",
            "to",
            "quantity",
            "angle",
            "direction",
            "level",
            "step",
            "env",
        ],
    };
    Ok((feature, ReportOptions::parse(name, args, keys)?))
}

struct Search<'a> {
    quantity: &'a str,
    direction: &'a str,
    right_edge: bool,
    step: f64,
    scan: BandScan,
}

fn search_options<'a>(opts: &ReportOptions<'a>, feature: &str) -> Result<Search<'a>, Value> {
    let bounds = opts
        .get("from")
        .and_then(Value::as_f64)
        .zip(opts.get("to").and_then(Value::as_f64));
    let (from, to) = bounds
        .filter(|(from, to)| *from > 0.0 && from < to)
        .ok_or_else(|| {
            json!({
                "code": "wavelengthRange",
                "message": format!("{}: from and to are wavelengths in nm, 0 < from < to", opts.name),
                "fields": {"call": opts.name, "from": opts.get("from"), "to": opts.get("to")},
            })
        })?;
    let quantity = opts.string(
        "quantity",
        "T",
        &QUANTITIES,
        "one of R, T, A, Rs, Rp, Ts, Tp, As, Ap",
    )?;
    let direction = opts.string(
        "direction",
        "max",
        &["max", "min"],
        "'max', a peak, or 'min', a dip",
    )?;
    let level = opts.float("level", 0.5, "a fraction, 0 to 1", |n| {
        (0.0..=1.0).contains(&n)
    })?;
    let edge_side = opts.string("edgeSide", "left", &["left", "right"], "'left' or 'right'")?;
    let step = opts.float("step", 1.0, "1, 0.1, 0.01 or 0.001 nm", |n| {
        [1.0, 0.1, 0.01, 0.001].contains(&n)
    })?;
    let channel = match quantity.as_bytes()[0] {
        b'R' => Channel::R,
        b'T' => Channel::T,
        _ => Channel::A,
    };
    let pol = match quantity.as_bytes().get(1) {
        Some(b's') => Pol::S,
        Some(b'p') => Pol::P,
        _ => Pol::Average,
    };
    let notch = direction == "min";
    if step != 1.0 && feature == "peak" && ((channel == Channel::R) != notch) {
        let kind = if notch { "dip" } else { "peak" };
        return Err(opts.bad_value(
            "step",
            &format!(
                "1, as the {kind} of {} is found without a step",
                &quantity[..1]
            ),
        ));
    }
    let scan = BandScan {
        channel,
        pol,
        aoi_deg: 0.0,
        lambda_start: from,
        lambda_end: to,
        notch,
        level: Some(level),
        flag: [1.0, 0.1, 0.01, 0.001]
            .iter()
            .position(|&n| n == step)
            .filter(|&i| i != 0)
            .map(|i| (i + 1) as f64),
        band_points: None,
    };
    Ok(Search {
        quantity,
        direction,
        right_edge: edge_side == "right",
        step,
        scan,
    })
}

fn edge_angles(opts: &ReportOptions<'_>) -> Result<Vec<f64>, Value> {
    opts.get("angles")
        .and_then(Value::as_array)
        .filter(|a| !a.is_empty())
        .and_then(|a| {
            a.iter()
                .map(|n| n.as_f64().filter(|n| (0.0..90.0).contains(n)))
                .collect::<Option<Vec<_>>>()
        })
        .ok_or_else(|| {
            opts.bad_value(
                "angles",
                "a list of angles of incidence in degrees, each 0 <= angle < 90",
            )
        })
}

fn feature_row(crossings: &BandCrossings<'_>, feature: &str, right_edge: bool) -> Value {
    let mut row = json!({"peak": crossings.peak_nm, "peakValue": crossings.peak_value});
    if feature != "peak" {
        row["level"] = json!(crossings.level);
        row["levelValue"] = json!(crossings.level_value);
    }
    if feature == "edge" {
        let edge = crossings.edge(right_edge);
        row["edge"] = json!(edge);
        row["reason"] = json!(edge.is_none().then_some("edgeNotCrossed"));
    } else if feature == "fwhm" {
        let left = crossings.left();
        let right = crossings.right();
        let both = left.zip(right);
        row["left"] = json!(left);
        row["right"] = json!(right);
        row["width"] = json!(both.map(|(l, r)| r - l));
        row["centre"] = json!(both.map(|(l, r)| (l + r) / 2.0));
        row["reason"] = json!(both.is_none().then_some("fwhmNotBracketed"));
    }
    row
}

fn single_report(
    mut row: Value,
    feature: &str,
    search: &Search<'_>,
    mode: &str,
    angle: f64,
) -> Value {
    row["feature"] = json!(feature);
    row["mode"] = json!(mode);
    row["quantity"] = json!(search.quantity);
    row["angle"] = json!(angle);
    row["direction"] = json!(search.direction);
    row["step"] = json!(search.step);
    row
}

fn edge_report(rows: &[Value], search: &Search<'_>, mode: &str, angles: &[f64]) -> Value {
    let mut answer = json!({"mode": mode, "quantity": search.quantity, "direction": search.direction, "step": search.step, "level": rows[0]["level"], "angles": angles});
    for key in ["edge", "peak", "peakValue", "levelValue", "reason"] {
        answer[key] = json!(rows.iter().map(|row| &row[key]).collect::<Vec<_>>());
    }
    let first = rows[0]["edge"].as_f64();
    answer["shift"] = json!(
        rows.iter()
            .map(|row| row["edge"]
                .as_f64()
                .zip(first)
                .map(|(edge, first)| edge - first))
            .collect::<Vec<_>>()
    );
    answer
}
