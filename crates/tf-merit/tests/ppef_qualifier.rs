use serde_json::{Value, json};
use tf_design::{Design, Layer};
use tf_merit::qualifier_results;

fn design_with_curves() -> Design {
    let mut design = Design::new("PPEF specification");
    design.front_layers = vec![
        Layer::new("builtin:MgF2", 100.0),
        Layer::new("builtin:TiO2", 30.0),
    ];
    design.other.insert(
        "measuredCurves".into(),
        json!([
            { "id": "transmit", "quantity": "T", "aoi": 43, "pol": "p", "visible": false, "side": "back",
              "x": [450.5, 612.25, 515.125, 580.75, 687.5, 541], "y": [0.005, 0.72, 0.82, 0.61, 0.0001],
              "trimMin": 515.125, "trimMax": 612.25 },
            { "id": "transmit", "quantity": "T", "x": [400, 500], "y": [0.7, 0.9] },
            { "id": "reflect", "x": [520, 620, 630], "y": [0.08, 0.06, 0.09] },
            { "id": "absorb", "quantity": "A", "x": [425, 515, 620], "y": [0, 1e-17, 0.00035], "aoi": 30, "pol": "s" },
            { "id": "decibels", "quantity": "TDB", "x": [490.5, 527, 648.75], "y": [-0.1, -3.2, -2.0], "aoi": 15, "pol": "s" },
            { "id": "empty", "quantity": "T", "x": [450], "y": [] },
            { "id": "trimmedAway", "quantity": "T", "x": [450, 600], "y": [0.5, 0.6], "trimMin": 615, "trimMax": 650 },
            { "id": "one", "quantity": "T", "x": [500, 600], "y": [0.5] },
            { "id": "ellip", "quantity": "PSI", "x": [500], "y": [45] },
            { "id": "delta", "quantity": "DEL", "x": [500], "y": [45] },
            { "id": "unknown", "quantity": "SPECTRUM", "x": [500], "y": [45] },
            { "id": "invalid", "quantity": "T", "x": [500, 600], "y": [0.5, "no number"] }
        ]),
    );
    design.other.insert(
        "measuredEllipsometry".into(),
        json!([{ "id": "ellipElsewhere", "quantity": "PSI", "x": [500], "y": [45] }]),
    );
    design
}

fn check(id: &str, target: f64) -> Value {
    json!({
        "enabled": true, "kind": "PPEF", "curveId": id, "cmp": "le", "target": target,
        "aoi": 0, "pol": "s", "flag": -129,
    })
}

#[test]
fn ppef_uses_the_trimmed_curve_grid_channel_angle_and_polarization() {
    // evaluateQualifiers in JavaScript at 7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9.
    let expected = [
        ("transmit", 1.332_472_220_370_147_3),
        ("reflect", 1.721_334_561_401_041_8),
        ("absorb", 115.440_680_443_502_76),
        ("decibels", 3.135_091_443_267_524),
        ("one", 0.0),
    ];
    let design = design_with_curves();
    let checks: Vec<_> = expected.iter().map(|(id, _)| check(id, 0.5)).collect();
    let results = qualifier_results(&design, &checks, false).unwrap();
    assert_eq!(results, qualifier_results(&design, &checks, true).unwrap());
    for ((id, expected), result) in expected.into_iter().zip(results) {
        let value = result["value"].as_f64().unwrap();
        assert!(
            (value - expected).abs() < 1e-9,
            "{id}: {value} vs {expected}"
        );
        assert_eq!(result["unit"], "dB");
        assert_eq!(result["pass"], expected <= 0.5);
        assert_eq!(result["deviation"], value - 0.5);
        assert_eq!(result["threshold"], json!({ "cmp": "le", "target": 0.5 }));
    }
}

#[test]
fn ppef_averages_over_the_cone_about_the_measurement_angle() {
    let mut design = design_with_curves();
    design.other.insert(
        "cone".into(),
        json!({ "enabled": true, "halfAngleDeg": 30, "gridPoints": 12 }),
    );
    // Same pinned JavaScript run, with the illumination cone enabled.
    let expected = 1.368_650_858_143_612_3;
    let checks = [
        check("transmit", expected - 0.0004),
        check("transmit", expected - 0.0006),
    ];
    let results = qualifier_results(&design, &checks, false).unwrap();
    assert!((results[0]["value"].as_f64().unwrap() - expected).abs() < 1e-9);
    assert_eq!(results[0]["pass"], true);
    assert_eq!(results[1]["pass"], false);
}

#[test]
fn ppef_distinguishes_an_absent_curve_from_an_unavailable_value() {
    let design = design_with_curves();
    let cases = [
        ("missing", "noCurve"),
        ("ellipElsewhere", "noCurve"),
        ("empty", "noCurve"),
        ("trimmedAway", "noCurve"),
        ("ellip", "notComputable"),
        ("delta", "notComputable"),
        ("unknown", "notComputable"),
        ("invalid", "notComputable"),
    ];
    let checks: Vec<_> = cases.iter().map(|(id, _)| check(id, 0.5)).collect();
    let results = qualifier_results(&design, &checks, false).unwrap();
    for ((id, summary), result) in cases.into_iter().zip(results) {
        assert_eq!(
            result,
            json!({
                "value": null, "pass": false, "deviation": null, "unit": "dB", "summaryKey": summary,
            }),
            "{id}"
        );
    }
}
