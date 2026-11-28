//! The integral values of spectra, as the Integral Values window asks for them: each definition's
//! weighted average on each spectrum. After `computeIntegralValueBatch` of the JavaScript app.

use serde_json::{Value, json};
use tf_merit::{IntegralValue, Weighting, integral_value};

/// A number as JSON: null where it is not one, which the window reads as NaN.
fn number(x: f64) -> Value {
    if x.is_finite() { json!(x) } else { Value::Null }
}

fn result_json(result: &IntegralValue) -> Value {
    json!({
        "value": number(result.value),
        "min": number(result.min),
        "max": number(result.max),
        "lamAtMin": number(result.lambda_at_min),
        "lamAtMax": number(result.lambda_at_max),
        "lamMin": number(result.band_nm[0]),
        "lamMax": number(result.band_nm[1]),
        "nSamples": result.samples,
        "covered": result.covered,
        "spectrumSpan": [number(result.span_nm[0]), number(result.span_nm[1])],
    })
}

fn numbers(value: Option<&Value>) -> Vec<f64> {
    value
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .map(|x| x.as_f64().unwrap_or(f64::NAN))
                .collect()
        })
        .unwrap_or_default()
}

/// The band of a definition: its two ends, where it has them.
fn band_of(definition: &Value) -> Option<[f64; 2]> {
    let band = numbers(definition.get("band"));
    (band.len() == 2).then(|| [band[0], band[1]])
}

/// For each spectrum of the payload, the result of every definition by its key. A spectrum is
/// `{ lambda, T, R, A }`; a definition `{ key, char, sourceSpec, detectorSpec, band }`, the source
/// and the detector as a weighted merit row names them.
pub(super) fn values(payload: Value) -> Result<Value, String> {
    let spectra = payload
        .get("spectra")
        .and_then(Value::as_array)
        .ok_or("The payload has no spectra.")?;
    let definitions = payload
        .get("definitions")
        .and_then(Value::as_array)
        .ok_or("The payload has no definitions.")?;
    let mut answers = Vec::with_capacity(spectra.len());
    for spectrum in spectra {
        let lambdas = numbers(spectrum.get("lambda"));
        let mut by_key = serde_json::Map::new();
        for definition in definitions {
            let key = definition
                .get("key")
                .and_then(Value::as_str)
                .ok_or("A definition has no key.")?;
            let channel = definition
                .get("char")
                .and_then(Value::as_str)
                .ok_or("A definition has no channel.")?;
            let samples = spectrum
                .get(channel)
                .ok_or_else(|| format!("The spectrum has no {channel} channel."))?;
            let weighting =
                Weighting::of(definition.get("sourceSpec"), definition.get("detectorSpec"));
            let result = integral_value(
                &lambdas,
                &numbers(Some(samples)),
                &weighting,
                band_of(definition),
            );
            by_key.insert(key.to_string(), result_json(&result));
        }
        answers.push(Value::Object(by_key));
    }
    Ok(Value::Array(answers))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn payload() -> Value {
        let lambda: Vec<f64> = (0..=40).map(|i| 380.0 + 10.0 * f64::from(i)).collect();
        json!({
            "spectra": [{ "lambda": lambda, "T": vec![0.5; 41], "R": vec![0.2; 41], "A": vec![0.3; 41] }],
            "definitions": [
                { "key": "Tvis", "char": "T", "sourceSpec": { "id": "D65" }, "detectorSpec": { "id": "photopic" }, "band": [380, 780] },
                { "key": "Rflat", "char": "R", "sourceSpec": { "id": "E" }, "detectorSpec": { "id": "flat" }, "band": [200, 300] },
            ],
        })
    }

    #[test]
    fn a_flat_spectrum_averages_to_its_level_and_a_band_it_does_not_span_has_no_value() {
        let answer = values(payload()).unwrap();
        let tvis = &answer[0]["Tvis"];
        assert!((tvis["value"].as_f64().unwrap() - 0.5).abs() < 1e-12);
        assert_eq!(tvis["covered"], true);
        let flat = &answer[0]["Rflat"];
        assert_eq!(flat["value"], Value::Null);
        assert_eq!(flat["covered"], false);
        assert_eq!(flat["spectrumSpan"], json!([380.0, 780.0]));
    }

    #[test]
    fn a_payload_that_is_missing_something_is_refused_by_name() {
        assert!(
            values(json!({ "definitions": [] }))
                .unwrap_err()
                .contains("spectra")
        );
        assert!(
            values(json!({ "spectra": [] }))
                .unwrap_err()
                .contains("definitions")
        );
        let mut bad = payload();
        bad["definitions"][0]["char"] = json!("X");
        assert!(values(bad).unwrap_err().contains("X channel"));
    }
}
