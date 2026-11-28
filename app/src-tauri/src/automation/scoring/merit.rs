use std::collections::HashSet;
use std::sync::Arc;

use serde_json::{Value, json};
use tf_materials::Catalogs;
use tf_merit::{
    COLOR_QUANTITIES, Context, Evaluation, Kind, Operand, PhaseRow, calc_mf, calc_omf, evaluate_in,
    flag_step_nm, with_fringe_sample_counts,
};

use super::{
    BAND_FIELDS, CallResult, INCIDENCE_FIELDS, PRESET_FIELDS, ROW_ID_FIELDS, bad_value,
    environment_entry, environments, error, invalid_common_field, known_row_fields, one_of,
    resolve_row_environment, row_error, row_id, rows, scored_design,
};

const SET: &str = "setMerit";
const MERIT_FIELDS: &[&[&str]] = &[
    ROW_ID_FIELDS,
    &["type"],
    BAND_FIELDS,
    INCIDENCE_FIELDS,
    &["target", "targetEnd", "weight", "cmp", "comment"],
    &["detector", "quantity", "source"],
    &["refId", "refId1", "refId2", "baseType"],
    &[
        "bandPoints",
        "rampPoints",
        "curveId",
        "curveName",
        "levelFree",
        "measuredCurveBlockId",
        "measurementSide",
    ],
    &["side", "deltaConvention", "flag"],
    &[
        "sampleLambdas",
        "sampleTargets",
        "gridMode",
        "sourceSpacingNm",
    ],
    PRESET_FIELDS,
    &["env", "color", "illuminant", "observer"],
];

pub(super) fn set(raw: &Value, supplied: Option<&Value>) -> CallResult {
    let given = supplied
        .and_then(Value::as_array)
        .ok_or_else(|| error("setMerit: rows is a list of operand rows"))?;
    let mut ids = Vec::<(&Value, usize)>::new();
    for (i, row) in given.iter().enumerate() {
        if let Some(id) = row.get("id").filter(|id| !id.is_null()) {
            if let Some((_, previous)) = ids.iter().find(|(other, _)| *other == id) {
                let shown = id
                    .as_str()
                    .map(str::to_owned)
                    .unwrap_or_else(|| id.to_string());
                return Err(error(format!(
                    "setMerit: rows {previous} and {i} have the same id '{shown}'; a row's id names it for the math rows that read it, so each is given once"
                )));
            }
            ids.push((id, i));
        }
    }
    let operands = given
        .iter()
        .enumerate()
        .map(|(i, row)| completed(row, raw).map_err(|failure| row_error(failure, SET, i)))
        .collect::<Result<Vec<_>, _>>()?;
    let mut answer = raw.clone();
    answer["meritOperands"] = json!(operands);
    Ok(answer)
}

fn completed(given: &Value, raw: &Value) -> CallResult {
    let ty = given["type"].as_str().unwrap_or_default();
    let kind = Kind::of(ty);
    let fields = given
        .as_object()
        .filter(|_| kind != Kind::Unknown)
        .ok_or_else(|| error(format!("setMerit: unknown operand type '{ty}'")))?;
    known_row_fields(fields, MERIT_FIELDS, SET)?;
    for (name, value) in fields {
        if let Some(takes) = invalid_field(name, value, &kind) {
            return Err(bad_value(SET, name, takes, value));
        }
    }
    let constraint = matches!(kind, Kind::Constraint { .. });
    let mut row = json!({"enabled": true, "lambdaStart": if constraint {1} else {400},
        "lambdaEnd": if constraint {1000} else {700}, "aoi": 0, "pol": "avg", "weight": 1});
    let map = row.as_object_mut().expect("row object");
    if !constraint {
        map.insert("targetEnd".into(), Value::Null);
    }
    map.extend(fields.clone());
    if map.get("id").is_none_or(Value::is_null) {
        map.insert("id".into(), row_id());
    }
    seed(&mut row, ty, &kind);
    if (constraint || reads_band(ty, &kind))
        && row["lambdaStart"].as_f64() > row["lambdaEnd"].as_f64()
    {
        return Err(
            json!({"code": "bandOrder", "message": "setMerit: lambdaStart is above lambdaEnd",
            "fields": {"call": SET, "start": row["lambdaStart"], "end": row["lambdaEnd"]}}),
        );
    }
    resolve_row_environment(row.as_object_mut().expect("row object"), raw, SET)?;
    Ok(row)
}

fn invalid_field(name: &str, value: &Value, kind: &Kind) -> Option<&'static str> {
    match name {
        "lambdaStart" | "lambdaEnd" if !value.is_number() => Some("a number"),
        "target" if !value.is_number() => Some("a number (T, R and A as fractions of 1)"),
        "targetEnd" if !value.is_null() && !value.is_number() => Some("a number or null"),
        "weight" if value.as_f64().is_none_or(|v| v < 0.0) => Some("a number of 0 or more"),
        "cmp" if !one_of(value, &["eq", "le", "ge"]) => Some("'eq', 'le' or 'ge'"),
        "flag"
            if flag_step_nm(value.as_f64()).is_none()
                && !(value.as_f64() == Some(0.0) && kind.is_band_grid_row()) =>
        {
            Some(
                "a whole number from 1 to 4, a step in nm as a negative number, -0.001 or below, or 0 on a band row",
            )
        }
        "deltaConvention" if !one_of(value, &["azzam", "reversed"]) => {
            Some("'azzam' or 'reversed'")
        }
        "color" if !one_of(value, &COLOR_QUANTITIES) => {
            Some("a colour quantity from the Merit Function Editor")
        }
        "illuminant" if !one_of(value, &["D65", "D50", "A", "E"]) => {
            Some("'D65', 'D50', 'A' or 'E'")
        }
        "observer" if !matches!(value.as_f64(), Some(2.0 | 10.0)) => Some("2 or 10"),
        _ => invalid_common_field(name, value),
    }
}

fn default_target(row: &Value, ty: &str, kind: &Kind) -> f64 {
    match ty {
        "MNT" => 10.0,
        "MXT" | "TT" => 1000.0,
        "TDBMN" => -0.5,
        "TDBMX" | "RDBMX" => -30.0,
        "ODMN" => 3.0,
        "PSI" => 45.0,
        "DEL" => 180.0,
        "TANPSI" => 1.0,
        "STR" | "TDB" | "PPEF" | "CONS" => 0.0,
        _ => match kind {
            Kind::ArgWave { .. } => {
                (row["lambdaStart"].as_f64().unwrap_or_default()
                    + row["lambdaEnd"].as_f64().unwrap_or_default())
                    / 2.0
            }
            Kind::Phase(_) | Kind::Ellipsometric(_) | Kind::FieldPeak | Kind::Color(_) => 0.0,
            _ => 0.99,
        },
    }
}

fn seed(row: &mut Value, ty: &str, kind: &Kind) {
    match kind {
        Kind::Integral(_) => {
            default_field(row, "source", json!({"id": "D65"}));
            default_field(row, "detector", json!({"id": "photopic"}));
        }
        Kind::Color(_) => {
            row["lambdaStart"] = json!(380);
            row["lambdaEnd"] = json!(780);
            default_field(row, "color", json!("Y"));
            default_field(row, "illuminant", json!("D65"));
            default_field(row, "observer", json!(2));
        }
        Kind::Blank => default_field(row, "comment", json!("")),
        _ => (),
    }
    let target = json!(default_target(row, ty, kind));
    default_field(row, "target", target);
    match ty {
        "STR" => default_field(row, "cmp", json!("eq")),
        "DEL" => default_field(row, "deltaConvention", json!("azzam")),
        "MCURVE" => seed_measured(row),
        _ => (),
    }
    if matches!(kind, Kind::RangeTarget(_)) && row["targetEnd"].is_null() {
        row["targetEnd"] = row["target"].clone();
    }
    if kind.is_band_grid_row() {
        default_field(row, "flag", json!(0));
    }
}

fn seed_measured(row: &mut Value) {
    row["target"] = json!(0);
    row["targetEnd"] = Value::Null;
    for name in ["sampleLambdas", "sampleTargets"] {
        if !row[name].is_array() {
            row[name] = json!([]);
        }
    }
    default_field(row, "quantity", json!("R"));
    if row["quantity"] == "DEL" {
        default_field(row, "deltaConvention", json!("azzam"));
    }
    if let Some(band) = row["sampleLambdas"]
        .as_array()
        .filter(|samples| !samples.is_empty())
    {
        let start = band[0].clone();
        let end = band[band.len() - 1].clone();
        row["lambdaStart"] = start;
        row["lambdaEnd"] = end;
    }
}

fn default_field(row: &mut Value, key: &str, value: Value) {
    if row[key].is_null() {
        row[key] = value;
    }
}

fn reads_band(ty: &str, kind: &Kind) -> bool {
    matches!(
        kind,
        Kind::BandAverage(_)
            | Kind::RangeTarget(_)
            | Kind::WorstCase { .. }
            | Kind::LogWorstCase { .. }
            | Kind::Integral(_)
            | Kind::Color(_)
            | Kind::ArgWave { .. }
            | Kind::Phase(PhaseRow { flat: true, .. })
    ) || ty == "MCURVE"
}

fn add_fields(target: &mut Value, row: &Value, fields: &[&str]) {
    for key in fields {
        if let Some(value) = row.get(*key) {
            target[*key] = value.clone();
        }
    }
}

fn row_view(row: &Value) -> Value {
    let ty = row["type"].as_str().unwrap_or_default();
    let kind = Kind::of(ty);
    let mut answer = json!({"value": null, "enabled": row["enabled"] != false, "env": row["env"], "error": null});
    add_fields(&mut answer, row, &["type", "target", "weight"]);
    match &kind {
        Kind::TotalThickness => {
            answer["cmp"] = row.get("cmp").cloned().unwrap_or_else(|| json!("eq"))
        }
        Kind::Constraint { .. } => add_fields(&mut answer, row, &["lambdaStart", "lambdaEnd"]),
        Kind::Color(_) => add_fields(
            &mut answer,
            row,
            &["color", "illuminant", "observer", "aoi", "pol"],
        ),
        Kind::Math(_) | Kind::Constant | Kind::Blank | Kind::Dmfs => (),
        _ if ty == "STR" => answer["cmp"] = row.get("cmp").cloned().unwrap_or_else(|| json!("eq")),
        _ if ty == "PPEF" => (),
        _ if ty == "MCURVE" => {
            add_fields(&mut answer, row, &["lambdaStart", "lambdaEnd"]);
            answer["aoi"] = row.get("aoi").cloned().unwrap_or_else(|| json!(0));
            if !matches!(row["quantity"].as_str(), Some("PSI" | "DEL")) {
                answer["pol"] = row.get("pol").cloned().unwrap_or_else(|| json!("avg"));
            }
        }
        _ => {
            add_fields(&mut answer, row, &["lambdaStart", "aoi"]);
            if reads_band(ty, &kind) {
                add_fields(&mut answer, row, &["lambdaEnd"]);
            }
            if !matches!(kind, Kind::Ellipsometric(_)) && !matches!(ty, "DPR" | "DPT") {
                let pol = match ty {
                    "TS" | "RS" | "AS" => Some("s"),
                    "TP" | "RP" | "AP" => Some("p"),
                    _ => None,
                };
                if let Some(pol) = pol {
                    answer["pol"] = json!(pol);
                } else {
                    add_fields(&mut answer, row, &["pol"]);
                }
            }
        }
    }
    answer
}

fn inherited_environment<'a>(
    index: usize,
    rows: &'a [Value],
    visiting: &mut HashSet<usize>,
) -> Option<&'a str> {
    let row = &rows[index];
    if let Some(id) = row["env"].as_str() {
        return Some(id);
    }
    let ty = row["type"].as_str().unwrap_or_default();
    if !(matches!(Kind::of(ty), Kind::Math(_)) || ty == "PPEF") || !visiting.insert(index) {
        return None;
    }
    let mut environments = ["refId", "refId1", "refId2"]
        .into_iter()
        .filter_map(|field| row.get(field).filter(|id| !id.is_null()))
        .flat_map(|id| {
            rows.iter()
                .rposition(|row| row.get("id") == Some(id))
                .map_or_else(
                    || {
                        rows.iter()
                            .enumerate()
                            .filter_map(|(i, row)| {
                                (row.get("measuredCurveBlockId") == Some(id)).then_some(i)
                            })
                            .collect()
                    },
                    |i| vec![i],
                )
        })
        .filter_map(|i| inherited_environment(i, rows, visiting))
        .collect::<HashSet<_>>();
    visiting.remove(&index);
    (environments.len() == 1)
        .then(|| environments.drain().next())
        .flatten()
}

pub(super) fn row_environments(rows: &[Value]) -> Vec<Option<&str>> {
    (0..rows.len())
        .map(|i| inherited_environment(i, rows, &mut HashSet::new()))
        .collect()
}

pub(super) fn indices(row_environments: &[Option<&str>], env: &Value) -> Vec<usize> {
    row_environments
        .iter()
        .enumerate()
        .filter_map(|(i, id)| (id.is_none() || *id == env["id"].as_str()).then_some(i))
        .collect()
}

fn evaluated(row: &Operand) -> bool {
    row.enabled && !matches!(row.kind, Kind::Blank | Kind::Dmfs)
}

fn counts(row: &Operand) -> bool {
    evaluated(row) && row.kind != Kind::Constant && row.weight > 0.0
}

pub(super) fn optical(row: &Operand) -> bool {
    counts(row) && !row.kind.is_manufacturability(&row.type_code)
}

fn totals(operands: &[Operand], evaluation: &Evaluation) -> (Option<f64>, Option<f64>) {
    if evaluation.has_errors() {
        return (None, None);
    }
    (
        Some(calc_mf(operands, evaluation, false)),
        Some(calc_omf(operands, evaluation)),
    )
}

fn mean_square(values: &[f64]) -> f64 {
    match values {
        [] => 0.0,
        [one] => *one,
        _ => (values.iter().map(|value| value * value).sum::<f64>() / values.len() as f64).sqrt(),
    }
}

fn evaluate_environment(
    raw: &Value,
    env: &Value,
    operands: &[Operand],
    selected: &[usize],
    catalogs: &Arc<Catalogs>,
) -> Result<(Vec<Operand>, Evaluation), Value> {
    let resolved = environments::materialize(raw, env, "merit", catalogs)?;
    let design = scored_design(&resolved, catalogs)?;
    let context = Context::new(&design).map_err(|failure| error(failure.to_string()))?;
    let mut grouped = operands.to_vec();
    for (index, operand) in grouped.iter_mut().enumerate() {
        operand.enabled &= selected.contains(&index);
    }
    let evaluation = evaluate_in(&context, &grouped);
    Ok((grouped, evaluation))
}

pub(crate) struct MeritGroup<'a> {
    pub env: &'a Value,
    pub number: usize,
    pub selected: Vec<usize>,
    pub scored: bool,
    pub optical: bool,
    pub merits: (Option<f64>, Option<f64>),
    pub evaluation: Result<(Vec<Operand>, Evaluation), Value>,
}

pub(crate) fn evaluate_groups<'a>(
    raw: &'a Value,
    source_rows: &[Value],
    operands: &[Operand],
    catalogs: &Arc<Catalogs>,
) -> Vec<MeritGroup<'a>> {
    let row_envs = row_environments(source_rows);
    environments::entries(raw)
        .iter()
        .enumerate()
        .filter(|(_, env)| environments::is_enabled(env))
        .filter_map(|(i, env)| {
            let selected = indices(&row_envs, env);
            let assigned = || selected.iter().map(|&index| &operands[index]);
            if !assigned().any(evaluated) {
                return None;
            }
            let scored = assigned().any(counts);
            let optical = assigned().any(optical);
            let evaluation = evaluate_environment(raw, env, operands, &selected, catalogs);
            let merits = evaluation
                .as_ref()
                .map_or((None, None), |(rows, evaluation)| totals(rows, evaluation));
            Some(MeritGroup {
                env,
                number: i + 1,
                selected,
                scored,
                optical,
                merits,
                evaluation,
            })
        })
        .collect()
}

pub(crate) fn grouped_merits(groups: &[MeritGroup<'_>]) -> (Option<f64>, Option<f64>) {
    let mut total_merits = Vec::new();
    let mut optical_merits = Vec::new();
    for group in groups {
        let (Some(total), Some(optical)) = group.merits else {
            return (None, None);
        };
        if group.scored {
            total_merits.push(total);
        }
        if group.optical {
            optical_merits.push(optical);
        }
    }
    (
        Some(mean_square(&total_merits)),
        Some(mean_square(&optical_merits)),
    )
}

fn attach_environment_values(views: &mut [Value], answers: Vec<Vec<Value>>) {
    for (row, values) in views.iter_mut().zip(answers) {
        row["value"] = values
            .first()
            .map_or(Value::Null, |first| first["value"].clone());
        row["error"] = values
            .iter()
            .map(|value| &value["error"])
            .find(|error| !error.is_null())
            .cloned()
            .unwrap_or(Value::Null);
        row["values"] = Value::Array(values);
    }
}

pub(super) fn read(raw: &Value, catalogs: &Arc<Catalogs>) -> CallResult {
    let envs = environments::entries(raw);
    let base = environments::materialize(raw, &envs[0], "merit", catalogs)?;
    let design = scored_design(&base, catalogs)?;
    let context = Context::new(&design).map_err(|failure| error(failure.to_string()))?;
    let source_rows = rows(raw, "meritOperands");
    let operands = with_fringe_sample_counts(&Operand::rows_of(&design), &context);
    let views = source_rows.iter().map(row_view).collect::<Vec<_>>();
    if envs.len() <= 1 {
        let evaluation = evaluate_in(&context, &operands);
        let (total, optical) = totals(&operands, &evaluation);
        let mut env = environment_entry(1, &envs[0]);
        env["total"] = json!(total);
        env["optical"] = json!(optical);
        let views = views
            .into_iter()
            .enumerate()
            .map(|(i, mut row)| {
                row["value"] = json!(evaluation.values[i]);
                row["error"] = json!(evaluation.errors[i].as_ref().map(ToString::to_string));
                row
            })
            .collect::<Vec<_>>();
        return Ok(
            json!({"total": total, "optical": optical, "environments": [env], "rows": views}),
        );
    }
    read_environments(
        views,
        evaluate_groups(raw, source_rows, &operands, catalogs),
    )
}

fn read_environments(mut views: Vec<Value>, groups: Vec<MeritGroup<'_>>) -> CallResult {
    let mut answers = vec![Vec::new(); views.len()];
    let mut envs = Vec::new();
    let (total, optical) = grouped_merits(&groups);
    for group in groups {
        let (mf, omf) = group.merits;
        let (_, evaluation) = group.evaluation?;
        for index in group.selected {
            answers[index].push(
                json!({"number": group.number, "id": group.env["id"], "value": evaluation.values[index],
                "error": evaluation.errors[index].as_ref().map(ToString::to_string)}),
            );
        }
        if group.scored {
            let mut answer = environment_entry(group.number, group.env);
            answer["total"] = json!(mf);
            answer["optical"] = json!(omf);
            envs.push(answer);
        }
    }
    attach_environment_values(&mut views, answers);
    Ok(json!({"total": total, "optical": optical, "environments": envs, "rows": views}))
}
