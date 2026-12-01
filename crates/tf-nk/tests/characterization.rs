//! tf-nk held to the JavaScript TFStudio's n,k Characterization window: every case of
//! `tests/data/characterization.json`, written by `tools/reference/nk_characterization.mjs` from
//! `characterizeFilm` on the requests the window builds, is run through `characterize_film` with
//! the same request, and the answer compared with the JavaScript's.

use num_complex::Complex64;
use serde::Deserialize;
use serde_json::{Value, json};
use std::cell::RefCell;
use std::sync::atomic::{AtomicBool, Ordering};
use tf_nk::{
    Characterization, Fit, Hooks, Progress, Quantity, Request, Stopped, channel_difference,
    characterize_film,
};
use tf_optics::psi_delta;
use tmmcore::{Layer, Polarization, Stack, coefficients};

#[derive(Deserialize)]
struct Data {
    cases: Vec<Case>,
}

#[derive(Deserialize)]
struct Case {
    name: String,
    request: Request,
    progress: Vec<Value>,
    expected: Value,
}

fn data() -> Data {
    let text = include_str!("data/characterization.json");
    serde_json::from_str(text).expect("the reference data reads")
}

fn numbers(value: &Value) -> Vec<f64> {
    value
        .as_array()
        .map(|list| {
            list.iter()
                .map(|v| v.as_f64().unwrap_or(f64::NAN))
                .collect()
        })
        .unwrap_or_default()
}

/// The largest difference between two lists, NaN against NaN counting as none.
fn largest(quantity: Quantity, a: &[f64], b: &[f64]) -> f64 {
    assert_eq!(a.len(), b.len(), "lists of different length");
    a.iter()
        .zip(b)
        .map(|(x, y)| {
            if x.is_nan() && y.is_nan() {
                0.0
            } else {
                channel_difference(quantity, *x, *y).abs()
            }
        })
        .fold(
            0.0,
            |m: f64, d| if d.is_nan() { f64::INFINITY } else { m.max(d) },
        )
}

fn quantity_of(name: &str) -> Quantity {
    serde_json::from_value(Value::String(name.into())).unwrap()
}

/// What a case's two answers differ by: the thickness in nm, the calculated curves and their
/// residuals (fractions for R and T, degrees for Psi and Delta), the model's n and k at the
/// measured wavelengths, the pointwise n and k where both resolve them, the envelope's thickness
/// and index, and the thickness spread with the JavaScript's own.
#[derive(Debug, Default)]
struct Differences {
    thickness_nm: f64,
    photometric: f64,
    angular: f64,
    fit_n: f64,
    fit_k: f64,
    points_n: f64,
    points_k: f64,
    resolved_mismatch: usize,
    envelope: f64,
    spread_nm: f64,
    spread_of_javascript_nm: f64,
    spread_dependent: bool,
}

// Both runs take the same steps in the same order; they part only in the last digits of the
// kernel, exp, ln and pow, which the stopping rules carry into the answer. A refinement stops on
// a relative change of the cost of 1e-14 or at its iteration limit (40 while thicknesses are
// ranked), so a direction the measurement hardly constrains is left wherever the rule stops it:
// the thickness of an ellipsometric film and the n of a film thinner than one order move by up
// to a few 1e-6 between the two runs, while every well-determined case agrees to 1e-9. These
// bounds hold that and nothing looser.
const THICKNESS_NM: f64 = 1e-5;
const PHOTOMETRIC: f64 = 1e-8;
/// Degrees: the 80 nm Ta2O5 ellipsometric fit with its thickness held leaves a residual of half
/// a degree, and its model moves along that flat minimum by 1.5e-4 degrees of Delta.
const ANGULAR_DEG: f64 = 1e-3;
const FIT_INDEX: f64 = 1e-5;
const POINTWISE_INDEX: f64 = 1e-6;
/// The envelope method is closed form on the same curves.
const ENVELOPE: f64 = 1e-9;
/// The spread is `s sqrt((J^T J)^-1)` at the solution, from a forward-difference Jacobian, held
/// to a hundredth of itself, and below the thickness bound to that bound since on these
/// noiseless curves s is often rounding.
const SPREAD_RELATIVE: f64 = 1e-2;
/// Where two parameters are nearly dependent (a correlation above 0.9999, the SiO2 cases) the
/// inverse comes from a nearly singular matrix and magnifies the last digits of the Jacobian:
/// those spreads come out 2 to 3 percent apart while the fits agree to 1e-8.
const DEPENDENT_SPREAD_RELATIVE: f64 = 0.1;
const DEPENDENT_CORRELATION: f64 = 0.9999;

fn compare(name: &str, rust: &Value, js: &Value) -> Differences {
    let mut d = Differences::default();
    assert_eq!(rust["error"], js["error"], "{name}: refusal");
    if js.get("error").is_some_and(|e| !e.is_null()) {
        assert_eq!(rust["points"], js["points"], "{name}: points");
        if let Some(envelope) = js.get("envelope") {
            assert_eq!(
                &rust["envelope"]["error"], &envelope["error"],
                "{name}: envelope"
            );
        }
        return d;
    }
    assert_eq!(
        rust["thicknessStatus"], js["thicknessStatus"],
        "{name}: thickness status"
    );
    assert_eq!(rust["indexModel"], js["indexModel"], "{name}: model");
    assert_eq!(rust["resampled"], js["resampled"], "{name}: resampled");
    assert_eq!(
        numbers(&rust["lambdas"]),
        numbers(&js["lambdas"]),
        "{name}: wavelengths"
    );
    let keys = |v: &Value| -> Vec<String> { v.as_object().unwrap().keys().cloned().collect() };
    assert_eq!(
        keys(&rust["measured"]),
        keys(&js["measured"]),
        "{name}: measured curves"
    );
    for quantity in keys(&js["measured"]) {
        let (r, j) = (
            numbers(&rust["measured"][&quantity]),
            numbers(&js["measured"][&quantity]),
        );
        assert_eq!(
            largest(quantity_of(&quantity), &r, &j),
            0.0,
            "{name}: measured {quantity}"
        );
    }
    assert_eq!(rust["fit"]["source"], js["fit"]["source"], "{name}: source");
    assert_eq!(
        numbers(&rust["fit"]["rangeNm"]),
        numbers(&js["fit"]["rangeNm"]),
        "{name}: range"
    );
    let kinds = |fit: &Value| {
        (
            fit["n"]["kind"].clone(),
            fit["n"]["terms"].clone(),
            fit["n"]["coefficients"].as_array().map(Vec::len),
            fit["k"]["kind"].clone(),
            fit["complex"]["oscillators"].as_array().map(Vec::len),
        )
    };
    assert_eq!(
        kinds(&rust["fit"]),
        kinds(&js["fit"]),
        "{name}: model terms"
    );
    let codes = |v: &Value| -> Vec<Value> {
        v["diagnostics"]["warnings"]
            .as_array()
            .unwrap()
            .iter()
            .map(|w| w["code"].clone())
            .collect()
    };
    assert_eq!(codes(rust), codes(js), "{name}: warnings");
    assert_eq!(
        rust["envelope"].is_null(),
        js["envelope"].is_null(),
        "{name}: envelope"
    );
    assert_eq!(
        rust["pointwise"]["solvedExtinction"], js["pointwise"]["solvedExtinction"],
        "{name}: solved extinction"
    );

    d.thickness_nm =
        (rust["thicknessNm"].as_f64().unwrap() - js["thicknessNm"].as_f64().unwrap()).abs();
    let lambdas = numbers(&js["lambdas"]);
    for (quantity, values) in js["calculated"].as_object().unwrap() {
        let q = quantity_of(quantity);
        let (r, j) = (
            rust["residuals"][quantity]["rms"].as_f64().unwrap(),
            js["residuals"][quantity]["rms"].as_f64().unwrap(),
        );
        let worst = largest(q, &numbers(&rust["calculated"][quantity]), &numbers(values))
            .max((r - j).abs());
        if matches!(q, Quantity::Psi | Quantity::Del) {
            d.angular = d.angular.max(worst);
        } else {
            d.photometric = d.photometric.max(worst);
        }
    }
    if !js["envelope"].is_null() {
        let (r, j) = (&rust["envelope"], &js["envelope"]);
        assert_eq!(r["extremaCount"], j["extremaCount"], "{name}: extrema");
        if !j["thicknessNm"].is_null() {
            d.envelope =
                (r["thicknessNm"].as_f64().unwrap() - j["thicknessNm"].as_f64().unwrap()).abs();
            let index = |v: &Value| -> Vec<f64> {
                v["points"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|p| p["index"].as_f64().unwrap())
                    .collect()
            };
            d.envelope = d.envelope.max(largest(Quantity::T, &index(r), &index(j)));
        }
    }
    match (
        rust["thicknessSpreadNm"].as_f64(),
        js["thicknessSpreadNm"].as_f64(),
    ) {
        (Some(r), Some(j)) => {
            (d.spread_nm, d.spread_of_javascript_nm) = ((r - j).abs(), j.abs());
            d.spread_dependent =
                js["spread"]["maxCorrelation"].as_f64().unwrap_or(0.0) > DEPENDENT_CORRELATION;
        }
        (None, None) => {}
        (r, j) => panic!("{name}: thickness spread {r:?} against {j:?}"),
    }
    let rust_fit: Fit = serde_json::from_value(rust["fit"].clone()).unwrap();
    let js_fit: Fit = serde_json::from_value(js["fit"].clone()).unwrap();
    for &lambda in &lambdas {
        let (a, b) = (rust_fit.nk(lambda), js_fit.nk(lambda));
        d.fit_n = d.fit_n.max((a.0 - b.0).abs());
        d.fit_k = d.fit_k.max((a.1 - b.1).abs());
    }
    let resolved = |v: &Value| -> Vec<bool> {
        v["pointwise"]["resolved"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| r.as_bool().unwrap())
            .collect()
    };
    let (rr, jr) = (resolved(rust), resolved(js));
    let (rn, jn) = (
        numbers(&rust["pointwise"]["n"]),
        numbers(&js["pointwise"]["n"]),
    );
    let (rk, jk) = (
        numbers(&rust["pointwise"]["k"]),
        numbers(&js["pointwise"]["k"]),
    );
    for point in 0..jr.len() {
        if rr[point] != jr[point] {
            d.resolved_mismatch += 1;
        } else if jr[point] {
            d.points_n = d.points_n.max((rn[point] - jn[point]).abs());
            d.points_k = d.points_k.max((rk[point] - jk[point]).abs());
        }
    }
    d
}

#[test]
fn a_stop_ends_the_run_where_it_is() {
    let data = data();
    let case = data
        .cases
        .iter()
        .find(|c| c.name == "TiO2 500 nm photometry")
        .expect("the case is recorded");
    let stop = AtomicBool::new(true);
    let stopped = Hooks {
        stop: Some(&stop),
        progress: None,
    };
    assert_eq!(characterize_film(&case.request, &stopped), Err(Stopped));

    // Stopped while thicknesses are ranked: the run ends at the next one.
    let stop = AtomicBool::new(false);
    let heard = RefCell::new(Vec::new());
    let listen = |p: &Progress| {
        heard.borrow_mut().push(p.stage);
        if p.stage == "ranking" {
            stop.store(true, Ordering::Relaxed);
        }
    };
    let hooks = Hooks {
        stop: Some(&stop),
        progress: Some(&listen),
    };
    assert_eq!(characterize_film(&case.request, &hooks), Err(Stopped));
    assert_eq!(*heard.borrow(), ["scan", "ranking"]);
}

#[test]
fn ellipsometry_alignment_follows_delta_through_a_turn() {
    let thickness = 150.0;
    let (n, k) = (2.2, 0.015);
    let angle = 65.0;
    let stack = Stack {
        incident: 1.0.into(),
        substrate: 1.52.into(),
        layers: &[Layer {
            index: Complex64::new(n, k),
            thickness_nm: thickness,
        }],
    };
    let angles = |lambda| {
        let reflection = |pol| coefficients(lambda, angle, pol, &stack).unwrap().reflection;
        psi_delta(reflection(Polarization::S), reflection(Polarization::P))
    };
    let psi_grid: Vec<_> = (450..=790).step_by(10).map(f64::from).collect();
    let delta_grid: Vec<_> = (445..=795).step_by(10).map(f64::from).collect();
    let psi: Vec<_> = psi_grid.iter().map(|&lambda| angles(lambda).0).collect();
    let delta: Vec<_> = delta_grid.iter().map(|&lambda| angles(lambda).1).collect();
    assert!(angles(595.0).1 < 10.0 && angles(605.0).1 > 350.0);
    let medium = |n| json!({"n": vec![n; psi_grid.len()], "k": vec![0.0; psi_grid.len()]});
    let request = serde_json::from_value(json!({
        "channels": [
            {"quantity":"PSI","lambdas":psi_grid,"values":psi,"aoi":angle},
            {"quantity":"DEL","lambdas":delta_grid,"values":delta,"aoi":angle,
             "deltaConvention":"reversed"}
        ],
        "sample": {
            "geometry":"coating","lambdas":psi_grid,"incident":medium(1.0),
            "substrate":medium(1.52),"exit":medium(1.0)
        },
        "indexModel":"cauchy","thicknessNm":thickness,"fixThickness":true
    }))
    .unwrap();
    let Characterization::Fitted(result) = characterize_film(&request, &Hooks::default()).unwrap()
    else {
        panic!("no ellipsometric fit");
    };
    assert_eq!(result.resampled, [Quantity::Del]);
    let measured_delta = result.measured.get(Quantity::Del).unwrap()[15];
    assert!((measured_delta - angles(600.0).1).abs() < 0.001);
    assert!(result.residuals.get(Quantity::Del).unwrap().rms < 0.001);
    let (fitted_n, fitted_k) = result.fit.nk(600.0);
    assert!((fitted_n - n).abs() < 0.0001 && (fitted_k - k).abs() < 0.0001);
}

/// Runs one case and says how it went against the JavaScript: what failed, and whether it fitted.
fn check(case: &Case) -> (Vec<String>, bool) {
    let mut failures = Vec::new();
    let heard = RefCell::new(Vec::new());
    let listen = |p: &Progress| heard.borrow_mut().push(serde_json::to_value(p).unwrap());
    let hooks = Hooks {
        stop: None,
        progress: Some(&listen),
    };
    let started = std::time::Instant::now();
    let answer = characterize_film(&case.request, &hooks).expect("not stopped");
    let elapsed = started.elapsed().as_secs_f64();
    let rust = serde_json::to_value(&answer).unwrap();
    let d = compare(&case.name, &rust, &case.expected);
    println!("{}: {:.1} s {d:?}", case.name, elapsed);
    if *heard.borrow() != case.progress {
        failures.push(format!(
            "{}: progress {:?} against {:?}",
            case.name,
            heard.borrow(),
            case.progress
        ));
    }
    let within = d.thickness_nm <= THICKNESS_NM
        && d.photometric <= PHOTOMETRIC
        && d.angular <= ANGULAR_DEG
        && d.fit_n <= FIT_INDEX
        && d.fit_k <= FIT_INDEX
        && d.points_n <= POINTWISE_INDEX
        && d.points_k <= POINTWISE_INDEX
        && d.resolved_mismatch == 0
        && d.envelope <= ENVELOPE
        && d.spread_nm
            <= (if d.spread_dependent {
                DEPENDENT_SPREAD_RELATIVE
            } else {
                SPREAD_RELATIVE
            } * d.spread_of_javascript_nm)
                .max(THICKNESS_NM);
    if !within {
        failures.push(format!("{}: {d:?}", case.name));
    }
    (failures, matches!(answer, Characterization::Fitted(_)))
}

#[test]
fn every_case_gives_the_javascript_fit() {
    let data = data();
    // The cases are independent, so each runs on a thread of its own.
    let outcomes: Vec<(Vec<String>, bool)> = std::thread::scope(|scope| {
        let runs: Vec<_> = data
            .cases
            .iter()
            .map(|case| scope.spawn(move || check(case)))
            .collect();
        runs.into_iter()
            .map(|run| {
                run.join()
                    .unwrap_or_else(|panic| std::panic::resume_unwind(panic))
            })
            .collect()
    });
    let failures: Vec<&String> = outcomes.iter().flat_map(|(f, _)| f).collect();
    let fitted = outcomes.iter().filter(|(_, fitted)| *fitted).count();
    assert!(failures.is_empty(), "{failures:#?}");
    // The data holds both: fits, and refusals of every kind the window words.
    assert!(
        fitted >= 20 && fitted < data.cases.len(),
        "{fitted} of {}",
        data.cases.len()
    );
}
