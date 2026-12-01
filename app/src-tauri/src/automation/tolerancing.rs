mod environments;
mod recorded;

pub(crate) use recorded::{recorded_trial_design, recorded_view};

use super::{CallResult, error, parse_design};
use serde_json::{Value, json};
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use tf_design::Design;
use tf_materials::Catalogs;
use tf_montecarlo::{Distribution, Options, Params, Request, run_with_progress, thread_limit};
use tf_optics::resolve_eval_mode;

const ERROR_OPTIONS: &[&str] = &[
    "runs",
    "threads",
    "thicknessRelPct",
    "thicknessAbsNm",
    "indexRe",
    "indexIm",
    "distribution",
    "seed",
];
const SPREAD_OPTIONS: &[&str] = &[
    "quantity",
    "from",
    "to",
    "step",
    "angle",
    "polarization",
    "runs",
    "threads",
    "thicknessRelPct",
    "thicknessAbsNm",
    "indexRe",
    "indexIm",
    "distribution",
    "seed",
    "env",
];

pub(super) fn run(
    name: &str,
    args: &[Value],
    catalogs: &Arc<Catalogs>,
    stop: &AtomicBool,
    mut emit: impl FnMut(&str, Value),
) -> CallResult {
    match name {
        recorded::SAMPLE => return recorded::sample(args, catalogs, stop, emit),
        recorded::VIEW => return recorded_view(
            args.first().unwrap_or(&Value::Null),
            args.get(1).unwrap_or(&Value::Null),
            args.get(2).unwrap_or(&Value::Null),
            stop,
            emit,
        ),
        _ => {}
    }
    let yield_only = name == "estimateYield";
    let raw = args
        .first()
        .ok_or_else(|| error(format!("{name}: a design is required")))?;
    let given = args.get(1).unwrap_or(&Value::Null);
    check_options(
        name,
        given,
        if yield_only {
            ERROR_OPTIONS
        } else {
            SPREAD_OPTIONS
        },
    )?;
    let design = parse_design(raw, catalogs)?;
    let (params, mut options) = settings(name, given, &design)?;
    let all = given["env"] == "all";
    let qualifiers = raw["qualifiers"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default();
    if yield_only && !qualifiers.iter().any(|row| row["enabled"] == true) {
        return Err(json!({
            "message": "estimateYield: the design has no enabled specification check; set them with setSpecification",
            "code": "noSpecification", "fields": {"call": name},
        }));
    }
    options.evaluate_spec = !qualifiers.is_empty();
    options.qualifiers = qualifiers.to_vec();
    let mode = options.eval_mode_name.clone();
    let mut request = Request {
        design,
        params,
        options,
        environments: None,
    };
    request.environments = environments::prepare(name, raw, &request, given.get("env"), catalogs)?;
    let result = run_with_progress(request, stop, |trial, total| {
        emit("onProgress", json!([{"trial": trial, "total": total}]));
    })
    .map_err(|failure| error(failure.to_string()))?;
    Ok(if yield_only {
        yield_result(result, &mode)
    } else {
        spread_result(result, all)
    })
}

fn check_options(call: &str, given: &Value, known: &[&str]) -> Result<(), Value> {
    if given.is_null() {
        return Ok(());
    }
    let options = given.as_object().ok_or_else(|| {
        error(format!(
            "{call}: the options are an object of {}",
            known.join(", ")
        ))
    })?;
    if let Some(key) = options.keys().find(|key| !known.contains(&key.as_str())) {
        return Err(json!({
            "message": format!("{call}: unknown option '{key}'; the options are {}", known.join(", ")),
            "code": "unknownOption", "fields": {"call": call, "option": key, "options": known},
        }));
    }
    Ok(())
}

fn bad_value(call: &str, name: &str, takes: &str, given: &Value) -> Value {
    json!({
        "message": format!("{call}: {name} is {takes}, not {given}"),
        "code": "badValue", "fields": {"call": call, "option": name, "takes": takes, "value": given},
    })
}

fn threads(call: &str, value: &Value) -> Result<Option<usize>, Value> {
    thread_limit(value).map_err(|_| {
        bad_value(
            call,
            "threads",
            "a whole number from 1 to 2^32 - 1, or null for automatic",
            value,
        )
    })
}

fn settings(call: &str, given: &Value, design: &Design) -> Result<(Params, Options), Value> {
    let number = |name, default, takes, valid: fn(f64) -> bool| match given.get(name) {
        None => Ok(default),
        Some(value) => value
            .as_f64()
            .filter(|&n| valid(n))
            .ok_or_else(|| bad_value(call, name, takes, value)),
    };
    let word = |name, default: &str, takes, allowed: &[&str]| match given.get(name) {
        None => Ok(default.to_string()),
        Some(value) => value
            .as_str()
            .filter(|word| allowed.contains(word))
            .map(str::to_string)
            .ok_or_else(|| bad_value(call, name, takes, value)),
    };
    let quantity = word("quantity", "R", "one of R, T, A", &["R", "T", "A"])?;
    let polarization = word(
        "polarization",
        "avg",
        "one of avg, s, p",
        &["avg", "s", "p"],
    )?;
    let distribution = word(
        "distribution",
        "gaussian",
        "one of gaussian, uniform, truncated",
        &["gaussian", "uniform", "truncated"],
    )?;
    let trials = number("runs", 100.0, "a whole number of 1 or more", |n| {
        n.fract() == 0.0 && (1.0..=usize::MAX as f64).contains(&n)
    })? as usize;
    let theta = number(
        "angle",
        0.0,
        "an angle of incidence in degrees, 0 <= angle < 90",
        |n| (0.0..90.0).contains(&n),
    )?;
    let nonnegative = |name, default| number(name, default, "a number of 0 or more", |n| n >= 0.0);
    let rms_rel_pct = nonnegative("thicknessRelPct", 1.0)?;
    let rms_abs_nm = nonnegative("thicknessAbsNm", 0.0)?;
    let rms_re_n = nonnegative("indexRe", 0.0)?;
    let rms_im_n = nonnegative("indexIm", 0.0)?;
    let seed = if given["seed"].is_null() {
        None
    } else {
        Some(number(
            "seed",
            1.0,
            "a whole number from 1 to 2^32 - 1, or null for a fresh one",
            |n| n.fract() == 0.0 && (1.0..=f64::from(u32::MAX)).contains(&n),
        )? as u32)
    };
    let sampling = call == recorded::SAMPLE;
    let (from, to) = if call == "estimateYield" || sampling {
        let reference = design.reference_wavelength_nm();
        let at = if reference == 0.0 { 550.0 } else { reference };
        (at, at)
    } else {
        let (Some(from), Some(to)) = (given["from"].as_f64(), given["to"].as_f64()) else {
            return Err(bad_range(call, given));
        };
        if !(from > 0.0 && to > from) {
            return Err(bad_range(call, given));
        }
        (from, to)
    };
    let step = number("step", 1.0, "a wavelength step in nm above 0", |n| n > 0.0)?;
    let mode = resolve_eval_mode(design);
    let params = Params {
        lambda_start_nm: from,
        lambda_end_nm: to,
        lambda_step_nm: step,
        theta_deg: theta,
        polarization,
    };
    let flag = |name| match given.get(name) {
        Some(value) => value
            .as_bool()
            .ok_or_else(|| bad_value(call, name, "true or false", value)),
        None => Ok(false),
    };
    let options = Options {
        quantity: quantity.chars().next().unwrap_or('R'),
        eval_mode: mode,
        eval_mode_name: mode.name().to_string(),
        trials,
        threads: threads(call, &given["threads"])?,
        corridor_sigma: number("corridorSigma", 1.0, "a number above 0", |n| n > 0.0)?,
        rms_abs_nm,
        rms_rel_pct,
        rms_re_n,
        rms_im_n,
        distribution: Distribution::parse(&distribution),
        distribution_name: distribution,
        keep_optical_thickness: flag("keepOpticalThickness")?,
        per_material_errors: flag("perMaterialErrors")?,
        seed,
        evaluate_spec: false,
        qualifiers: Vec::new(),
        record_trials: sampling,
        retain_all_sides: sampling,
        samples_only: sampling,
    };
    Ok((params, options))
}

fn bad_range(call: &str, given: &Value) -> Value {
    json!({
        "message": format!("{call}: from and to are wavelengths in nm, 0 < from < to"),
        "code": "wavelengthRange", "fields": {"call": call, "from": given["from"], "to": given["to"]},
    })
}

fn yield_result(mut result: Value, mode: &str) -> Value {
    let mut spec = result["spec"].take();
    let mut settings = result["settings"].take();
    if let Some(settings) = settings.as_object_mut() {
        for field in ["corridorSigma", "theta", "polarization"] {
            settings.remove(field);
        }
    }
    spec["seed"] = result["seed"].take();
    spec["settings"] = settings;
    spec["mode"] = json!(mode);
    spec
}

fn spread_result(mut result: Value, all: bool) -> Value {
    let spreads = result
        .as_object_mut()
        .and_then(|result| result.remove("environments"));
    if !all {
        return result;
    }
    let Some(Value::Array(mut spreads)) = spreads else {
        result["number"] = json!(1);
        result["id"] = json!("base");
        result["name"] = Value::Null;
        return json!({"environments": [result]});
    };
    for spread in &mut spreads {
        for field in ["nTrials", "char", "seed", "settings", "spec", "trials"] {
            spread[field] = result[field].clone();
        }
    }
    json!({"environments": spreads})
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::Ordering;

    fn recipe() -> Value {
        json!({
            "substrate": {"material": "BK7"},
            "frontLayers": [{"material": "TiO2", "thickness": 70}, {"material": "SiO2", "thickness": 90}],
            "qualifiers": [{"enabled": true, "kind": "R_AT", "lambda": 550, "aoi": 0,
                            "pol": "avg", "cmp": "le", "target": 0.3, "tol": 0}],
        })
    }

    #[test]
    fn yield_matches_the_same_seeded_trials_used_for_spreads_in_each_environment() {
        let catalogs = Arc::new(Catalogs::new());
        let stop = AtomicBool::new(false);
        let mut design = recipe();
        design["environments"] = json!([
            {"id": "base", "name": "Front"},
            {"id": "edge", "name": "Edge", "thicknessFactors": {"builtin:TiO2": 0.8}},
            {"id": "off", "enabled": false},
        ]);
        let mc = run(
            "monteCarlo",
            &[
                design.clone(),
                json!({
                    "from": 450, "to": 650, "step": 50, "runs": 4, "seed": 7, "env": "all", "threads": 1,
                }),
            ],
            &catalogs,
            &stop,
            |_, _| {},
        )
        .unwrap();
        let spreads = mc["environments"].as_array().unwrap();
        assert_eq!(spreads.len(), 2);
        assert_eq!(spreads[1]["id"], "edge");
        assert_ne!(spreads[0]["theory"], spreads[1]["theory"]);
        assert_eq!(spreads[0]["spec"], spreads[1]["spec"]);
        assert_eq!(spreads[0]["settings"]["threads"], 1);

        let answer = run(
            "estimateYield",
            &[design, json!({"runs": 4, "seed": 7, "threads": 1})],
            &catalogs,
            &stop,
            |_, _| {},
        )
        .unwrap();
        for field in [
            "yield",
            "yieldInterval",
            "passCount",
            "evaluated",
            "nTrials",
            "environments",
        ] {
            assert_eq!(spreads[0]["spec"][field], answer[field], "{field}");
        }
        assert_eq!(answer["seed"], 7);
        assert_eq!(answer["evaluated"], 4);
        assert_eq!(answer["settings"]["threads"], 1);
        assert!(answer["settings"].get("angle").is_none());
        assert!(answer["settings"].get("theta").is_none());
    }

    #[test]
    fn stop_returns_the_seeded_prefix_and_a_pre_stopped_run_reports_one_trial() {
        let catalogs = Arc::new(Catalogs::new());
        let stop = AtomicBool::new(true);
        let mut reports = Vec::new();
        let mut options = json!({"from": 450, "to": 650, "step": 50, "runs": 100, "seed": 5});
        let pre_stopped = run(
            "monteCarlo",
            &[recipe(), options.clone()],
            &catalogs,
            &stop,
            |hook, args| {
                assert_eq!(hook, "onProgress");
                reports.push(args);
            },
        )
        .unwrap();
        assert_eq!(pre_stopped["nTrials"], 1);
        assert_eq!(reports, vec![json!([{"trial": 1, "total": 100}])]);

        stop.store(false, Ordering::Relaxed);
        let stopped = run(
            "monteCarlo",
            &[recipe(), options.clone()],
            &catalogs,
            &stop,
            |_, _| {
                stop.store(true, Ordering::Relaxed);
            },
        )
        .unwrap();
        let count = stopped["nTrials"].as_u64().unwrap();
        assert!((1..100).contains(&count));
        options["runs"] = json!(count);
        stop.store(false, Ordering::Relaxed);
        let prefix = run(
            "monteCarlo",
            &[recipe(), options],
            &catalogs,
            &stop,
            |_, _| {},
        )
        .unwrap();
        assert_eq!(stopped, prefix);
    }
}
