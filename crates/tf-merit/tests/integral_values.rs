//! `integral_value` held to the JavaScript app's Integral Values window: every integral of the
//! built-in set and of custom ones (a blackbody, a table as source or detector, a band the
//! detector does not reach, an empty band) on spectra of every kind of grid, recorded by
//! `tools/reference/integral_values.mjs` into `tests/data/integral_values.json`. The built-in ones
//! are given the way the Merit Function Editor names them, a source, a detector and a band, so the
//! test also holds that naming to the JavaScript's own weightings.

use serde_json::Value;
use std::collections::BTreeMap;
use tf_merit::{Weighting, integral_value};

fn reference() -> Value {
    let path =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/data/integral_values.json");
    serde_json::from_str(&std::fs::read_to_string(path).expect("the recorded integrals")).unwrap()
}

fn numbers(value: &Value) -> Vec<f64> {
    value
        .as_array()
        .unwrap()
        .iter()
        .map(|x| x.as_f64().unwrap())
        .collect()
}

/// A number the JavaScript recorded, NaN for the null it writes where there is none.
fn number(value: &Value) -> f64 {
    value.as_f64().unwrap_or(f64::NAN)
}

fn same(got: f64, want: f64, what: &str) {
    if want.is_nan() {
        assert!(
            got.is_nan(),
            "{what}: {got} for a value that is not available"
        );
    } else {
        let tolerance = 1e-12 * want.abs().max(1.0);
        assert!(
            (got - want).abs() <= tolerance,
            "{what}: {got} against {want}"
        );
    }
}

#[test]
fn every_integral_is_the_javascript_apps() {
    let file = reference();
    let spectra = file["spectra"].as_array().unwrap();
    let definitions = file["definitions"].as_array().unwrap();
    let mut compared = 0;
    let mut unavailable = 0;
    for (k, spectrum) in spectra.iter().enumerate() {
        let name = spectrum["name"].as_str().unwrap();
        let lambdas = numbers(&spectrum["lambda"]);
        let expected: BTreeMap<String, Value> =
            serde_json::from_value(file["results"][k].clone()).unwrap();
        for definition in definitions {
            let key = definition["key"].as_str().unwrap();
            let values = numbers(&spectrum[definition["char"].as_str().unwrap()]);
            let weighting = Weighting::of(
                Some(&definition["sourceSpec"]),
                Some(&definition["detectorSpec"]),
            );
            let band = numbers(&definition["band"]);
            let got = integral_value(&lambdas, &values, &weighting, Some([band[0], band[1]]));
            let want = &expected[key];
            let at = format!("{name}, {key}");
            same(got.value, number(&want["value"]), &format!("{at}: value"));
            same(got.min, number(&want["min"]), &format!("{at}: min"));
            same(got.max, number(&want["max"]), &format!("{at}: max"));
            same(
                got.lambda_at_min,
                number(&want["lamAtMin"]),
                &format!("{at}: where the min is"),
            );
            same(
                got.lambda_at_max,
                number(&want["lamAtMax"]),
                &format!("{at}: where the max is"),
            );
            same(
                got.band_nm[0],
                number(&want["lamMin"]),
                &format!("{at}: band start"),
            );
            same(
                got.band_nm[1],
                number(&want["lamMax"]),
                &format!("{at}: band end"),
            );
            assert_eq!(
                got.samples as u64,
                want["nSamples"].as_u64().unwrap(),
                "{at}: samples"
            );
            assert_eq!(
                got.covered,
                want["covered"].as_bool().unwrap(),
                "{at}: covered"
            );
            let span = numbers(&want["spectrumSpan"]);
            same(got.span_nm[0], span[0], &format!("{at}: span start"));
            same(got.span_nm[1], span[1], &format!("{at}: span end"));
            compared += 1;
            unavailable += usize::from(got.value.is_nan());
        }
    }
    println!("  {compared} integrals compared, {unavailable} with no value");
    assert!(compared >= 100);
    assert!(
        unavailable > 10,
        "the reference should hold integrals that have no value"
    );
}
