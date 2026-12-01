//! The Monte Carlo run against what the JavaScript app's run gives on the same design with the same
//! seed (`tools/reference/monte_carlo.mjs`): the curves, the draws recorded for each trial, the
//! verdicts on the specification and the statistics.

use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::atomic::AtomicBool;
use tf_montecarlo::{Control, Request, run, run_with_progress, trial_curve};

#[derive(Deserialize)]
struct Recorded {
    cases: Vec<Case>,
    curves: Vec<Case>,
}

#[derive(Deserialize)]
struct Case {
    name: String,
    request: Value,
    expected: Value,
}

fn recorded() -> Recorded {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/data/monte_carlo.json");
    let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    serde_json::from_str(&text).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

/// Largest difference of two numbers, in units of the larger of 1 and the number. The two kernels
/// give a curve that differs by 1e-14 at most, a standard deviation over trials of such curves
/// differs by about as much, and a draw differs in its last bits where the C library's cos and ln
/// round differently; the runs agree to 1e-15.
const TOLERANCE: f64 = 1e-11;

#[derive(Default)]
struct Worst {
    difference: f64,
    numbers: usize,
}

// Walks both trees together; a number off by more than the tolerance, a key or a kind of value
// that is not in both, or a length that differs is a failure at `at`.
fn compare(expected: &Value, actual: &Value, at: &str, worst: &mut Worst) {
    match (expected, actual) {
        (Value::Number(e), Value::Number(a)) => {
            let (e, a) = (e.as_f64().unwrap(), a.as_f64().unwrap());
            let difference = (a - e).abs() / e.abs().max(1.0);
            assert!(
                difference <= TOLERANCE,
                "{at}: {a} is not {e} (off by {difference:e})"
            );
            worst.difference = worst.difference.max(difference);
            worst.numbers += 1;
        }
        (Value::Array(e), Value::Array(a)) => {
            assert_eq!(
                e.len(),
                a.len(),
                "{at}: {} entries, expected {}",
                a.len(),
                e.len()
            );
            for (index, (e, a)) in e.iter().zip(a).enumerate() {
                compare(e, a, &format!("{at}[{index}]"), worst);
            }
        }
        (Value::Object(e), Value::Object(a)) => {
            let keys = |m: &serde_json::Map<String, Value>| {
                let mut keys: Vec<String> = m.keys().cloned().collect();
                keys.sort();
                keys
            };
            assert_eq!(keys(e), keys(a), "{at}: keys differ");
            for (key, e) in e {
                compare(e, &a[key], &format!("{at}.{key}"), worst);
            }
        }
        (e, a) => assert_eq!(e, a, "{at}"),
    }
}

fn request(case: &Case) -> Request {
    Request::from_json(&case.request, None).unwrap_or_else(|e| panic!("{}: {e}", case.name))
}

#[test]
fn a_run_matches_the_javascript_app_with_the_same_seed() {
    let data = recorded();
    let mut worst = Worst::default();
    for case in &data.cases {
        let result =
            run(request(case), &Control::new()).unwrap_or_else(|e| panic!("{}: {e}", case.name));
        compare(&case.expected, &result, &case.name, &mut worst);
    }
    println!(
        "  {} runs, {} numbers, worst difference {:.1e} of {TOLERANCE:.0e}",
        data.cases.len(),
        worst.numbers,
        worst.difference
    );
}

#[test]
fn the_curve_of_a_trial_matches_the_javascript_app() {
    let data = recorded();
    let mut worst = Worst::default();
    for case in &data.curves {
        let curve =
            trial_curve(&case.request, None).unwrap_or_else(|e| panic!("{}: {e}", case.name));
        compare(&case.expected, &curve, &case.name, &mut worst);
    }
    println!(
        "  {} curves, {} numbers, worst difference {:.1e}",
        data.curves.len(),
        worst.numbers,
        worst.difference
    );
}

#[test]
fn a_run_that_is_stopped_is_the_run_of_the_trials_it_did() {
    let data = recorded();
    let case = &data.cases[0];
    let control = Control::new();
    control.stop();
    let stopped = run(request(case), &control).unwrap();
    let done = stopped["nTrials"].as_u64().unwrap();
    assert!(done > 0 && done < 40, "{done} trials");
    let mut shorter = case.request.clone();
    shorter["options"]["nTrials"] = Value::from(done);
    let whole = run(Request::from_json(&shorter, None).unwrap(), &Control::new()).unwrap();
    assert_eq!(stopped, whole);
    assert_eq!(control.progress(), (done as usize, 40));
}

#[test]
fn a_run_without_a_seed_reports_the_one_it_drew_and_replays_from_it() {
    let data = recorded();
    let mut open = data.cases[1].request.clone();
    open["options"].as_object_mut().unwrap().remove("seed");
    let first = run(Request::from_json(&open, None).unwrap(), &Control::new()).unwrap();
    let seed = first["seed"].as_u64().unwrap();
    assert!(seed >= 1);
    open["options"]["seed"] = Value::from(seed);
    let again = run(Request::from_json(&open, None).unwrap(), &Control::new()).unwrap();
    assert_eq!(first, again);
}

#[test]
fn the_scripting_spread_and_trial_replay_use_the_window_cone() {
    let mut payload = json!({
        "design": {
            "substrate": {"material":"BK7","thickness":1.0},
            "frontLayers": [{"material":"SiO2","thickness":100.0}],
            "cone": {"enabled":true,"halfAngleDeg":20}
        },
        "params": {
            "lambdaStart":550.0,"lambdaEnd":550.0,"lambdaStep":5.0,
            "theta":60.0,"polarization":"s"
        },
        "options": {
            "char":"R","evalMode":"front","nTrials":2,
            "rmsAbsNm":0,"rmsRelPct":0,"seed":5,"recordTrials":true,"evaluateSpec":true,
            "qualifiers": [
                {"enabled":true,"kind":"R_AT","lambda":550.0,"aoi":60.0,
                 "pol":"s","cmp":"le","target":0.16,"tol":0.0}
            ]
        }
    });
    let request = Request::from_json(&payload, None).unwrap();
    let window = run(request.clone(), &Control::new()).unwrap();
    let script = run_with_progress(request, &AtomicBool::new(false), |_, _| {}).unwrap();
    assert_eq!(script, window);
    // The single ray would pass at R = 0.14494. The cone reflects above the spec limit.
    let theory = script["theory"][0].as_f64().unwrap();
    assert!((theory - 0.18036607901345808).abs() < TOLERANCE, "{theory}");
    assert_eq!(script["mean"], script["theory"]);
    assert_eq!(script["spec"]["passCount"], 0);
    assert_eq!(script["spec"]["evaluated"], 2);

    payload["record"] = script["trials"][0].clone();
    let replay = trial_curve(&payload, None).unwrap();
    assert_eq!(replay["values"], script["mean"]);
    assert_eq!(replay["design"], script["theory"]);
}
