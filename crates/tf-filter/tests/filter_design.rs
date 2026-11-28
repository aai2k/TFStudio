//! The filter design engine against what the JavaScript app computes for the same parameters
//! (`tools/reference/filter_design.mjs`): the setup of the first four steps, the prototype of a
//! row, the curves of every step, the finished filter with its coat, and the integer search.

use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::atomic::AtomicBool;
use tf_design::Design;
use tf_filter::{
    ArMode, Params, Plot, Search, View, build, candidate_json, coupled_mirrors, curve,
    prototype_candidate, search, setup,
};

#[derive(Deserialize)]
struct Recorded {
    setups: Vec<Setup>,
    prototypes: Vec<Prototype>,
    curves: Vec<Curve>,
    builds: Vec<Build>,
    searches: Vec<SearchCase>,
}

#[derive(Deserialize)]
struct Setup {
    name: String,
    p: Value,
    cavities: Option<f64>,
    expected: Value,
}

#[derive(Deserialize)]
struct Prototype {
    name: String,
    p: Value,
    cavities: usize,
    mirror: f64,
    spacer: f64,
    expected: Value,
}

#[derive(Deserialize)]
struct Curve {
    name: String,
    p: Value,
    view: Value,
    plot: Value,
    expected: Value,
}

#[derive(Deserialize)]
struct Build {
    name: String,
    p: Value,
    mirrors: Vec<i64>,
    spacers: Vec<i64>,
    #[serde(rename = "arMode")]
    ar_mode: String,
    expected: Value,
}

#[derive(Deserialize)]
struct SearchCase {
    name: String,
    p: Value,
    search: Value,
    expected: Value,
}

fn recorded() -> Recorded {
    let path =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/data/filter_design.json");
    let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    serde_json::from_str(&text).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

fn design() -> Design {
    Design::from_json(r#"{"name":"filter","substrate":{"material":"builtin:BK7"},"frontLayers":[],"backLayers":[]}"#).unwrap()
}

/// Largest difference of two numbers, in units of the larger of 1 and the number. Both kernels
/// give a transmittance to 1e-14 and the layer arithmetic is the same sums in the same order.
const TOLERANCE: f64 = 1e-9;

struct Worst {
    tolerance: f64,
    difference: f64,
    numbers: usize,
}

impl Worst {
    fn new(tolerance: f64) -> Worst {
        Worst {
            tolerance,
            difference: 0.0,
            numbers: 0,
        }
    }
}

fn compare(expected: &Value, actual: &Value, at: &str, worst: &mut Worst) {
    match (expected, actual) {
        (Value::Number(e), Value::Number(a)) => {
            let (e, a) = (e.as_f64().unwrap(), a.as_f64().unwrap());
            let difference = (a - e).abs() / e.abs().max(1.0);
            assert!(
                difference <= worst.tolerance,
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

fn report(what: &str, count: usize, worst: &Worst) {
    println!(
        "  {count} {what}, {} numbers, worst difference {:.1e} of {:.0e}",
        worst.numbers, worst.difference, worst.tolerance
    );
}

#[test]
fn the_setup_of_the_first_four_steps_matches_the_javascript_app() {
    let data = recorded();
    let mut worst = Worst::new(TOLERANCE);
    for case in &data.setups {
        let params = Params::from_json(&case.p).unwrap();
        let actual = setup(&design(), &params, case.cavities)
            .unwrap_or_else(|e| panic!("{}: {e}", case.name));
        compare(&case.expected, &actual, &case.name, &mut worst);
    }
    report("setups", data.setups.len(), &worst);
}

#[test]
fn the_prototype_of_a_row_matches_the_javascript_app() {
    let data = recorded();
    let mut worst = Worst::new(TOLERANCE);
    for case in &data.prototypes {
        let params = Params::from_json(&case.p).unwrap();
        let actual =
            prototype_candidate(&design(), &params, case.cavities, case.mirror, case.spacer)
                .unwrap();
        compare(&case.expected, &actual, &case.name, &mut worst);
    }
    report("prototypes", data.prototypes.len(), &worst);
}

#[test]
fn the_curve_of_every_step_matches_the_javascript_app() {
    let data = recorded();
    let mut worst = Worst::new(TOLERANCE);
    for case in &data.curves {
        let params = Params::from_json(&case.p).unwrap();
        let view = View::from_json(&case.view).unwrap();
        let actual = curve(&design(), &params, &view, &Plot::from_json(&case.plot))
            .unwrap_or_else(|e| panic!("{}: {e}", case.name));
        compare(&case.expected, &actual, &case.name, &mut worst);
    }
    report("curves", data.curves.len(), &worst);
}

#[test]
fn the_finished_filter_and_its_coat_match_the_javascript_app() {
    let data = recorded();
    let mut worst = Worst::new(TOLERANCE);
    // The thickness of a one-layer coat is the minimum of a flat reflectance, found by a ternary search,
    // which fixes it to about the square root of the rounding error, 1e-8 of a phase thickness.
    let mut one_layer = Worst::new(1e-6);
    for case in &data.builds {
        let params = Params::from_json(&case.p).unwrap();
        let actual = build(
            &design(),
            &params,
            &case.mirrors,
            &case.spacers,
            ArMode::parse(&case.ar_mode),
        )
        .unwrap_or_else(|e| panic!("{}: {e}", case.name));
        compare(
            &case.expected,
            &actual,
            &case.name,
            if case.ar_mode == "1layer" {
                &mut one_layer
            } else {
                &mut worst
            },
        );
    }
    report("builds", data.builds.len(), &worst);
    report("one-layer builds", 0, &one_layer);
}

#[test]
fn the_integer_search_finds_the_candidates_the_javascript_app_finds() {
    let data = recorded();
    let mut worst = Worst::new(TOLERANCE);
    for case in &data.searches {
        let params = Params::from_json(&case.p).unwrap();
        let found = search(
            &design(),
            &params,
            &Search::from_json(&case.search),
            &AtomicBool::new(false),
            &mut |_, _| {},
        )
        .unwrap_or_else(|e| panic!("{}: {e}", case.name));
        let actual = Value::Array(found.iter().map(candidate_json).collect());
        compare(&case.expected, &actual, &case.name, &mut worst);
    }
    report("searches", data.searches.len(), &worst);
}

#[test]
fn a_search_that_is_stopped_keeps_what_it_has_and_reports_progress() {
    let data = recorded();
    let case = &data.searches[0];
    let params = Params::from_json(&case.p).unwrap();
    let mut heard = Vec::new();
    let stop = AtomicBool::new(true);
    let found = search(
        &design(),
        &params,
        &Search::from_json(&case.search),
        &stop,
        &mut |list, restart| heard.push((list.len(), restart)),
    )
    .unwrap();
    // The seed and the descent from it are always there; the restarts are not run.
    assert!(!found.is_empty() && found.len() <= 2);
    assert_eq!(heard.last().map(|h| h.1), Some(0));
    let again = search(
        &design(),
        &params,
        &Search::from_json(&case.search),
        &AtomicBool::new(false),
        &mut |_, _| {},
    )
    .unwrap();
    assert!(again.len() >= found.len());
    let _ = json!(null);
}

#[test]
fn a_search_without_seed_mirrors_starts_from_the_coupled_prototype() {
    let data = recorded();
    let case = &data.searches[0];
    let params = Params::from_json(&case.p).unwrap();
    let run = |mut request: Value| {
        request["restarts"] = json!(0);
        let found = search(
            &design(),
            &params,
            &Search::from_json(&request),
            &AtomicBool::new(false),
            &mut |_, _| {},
        )
        .unwrap();
        Value::Array(found.iter().map(candidate_json).collect())
    };
    let order = setup(&design(), &params, None).unwrap()["couplingD"]
        .as_i64()
        .unwrap();
    let mut named = case.search.clone();
    named["seedMirrors"] = json!(coupled_mirrors(4, 9.0, order));
    assert_ne!(named["seedMirrors"], case.search["seedMirrors"]);
    let mut without = case.search.clone();
    without.as_object_mut().unwrap().remove("seedMirrors");
    assert_eq!(run(without), run(named));
}
