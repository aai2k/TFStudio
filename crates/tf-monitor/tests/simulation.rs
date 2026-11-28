use serde_json::{Value, json};
use std::sync::atomic::{AtomicBool, Ordering};
use tf_design::Design;
use tf_monitor::{
    MonitorError, SimulationSettings, Simulator, monitor_plan, monitor_preview, simulate_monitoring,
};

fn design(layers: &[(&str, f64)]) -> Design {
    let layers: Vec<_> = layers
        .iter()
        .map(|(material, thickness)| json!({ "material": material, "thickness": thickness }))
        .collect();
    Design::from_json(
        &json!({
            "name": "monitor fixture", "referenceWavelength": 550,
            "substrate": { "material": "BK7", "thickness": 1 },
            "frontLayers": layers,
        })
        .to_string(),
    )
    .unwrap()
}

fn scenarios() -> Value {
    serde_json::from_str(include_str!("data/monitoring-scenarios.json")).unwrap()
}

fn near(actual: f64, expected: &Value, label: &str) {
    let expected = expected.as_f64().unwrap();
    assert!(
        (actual - expected).abs() <= 1e-9 * expected.abs().max(1.0),
        "{label}: {actual} vs {expected}"
    );
}

#[test]
fn oblique_runs_match_the_reference_with_level_time_noise_shutter_and_index_errors() {
    let fixture = scenarios();
    let design = Design::from_json(&fixture["design"].to_string()).unwrap();
    for (case, scenario) in fixture["scenarios"].as_array().unwrap().iter().enumerate() {
        let mode = serde_json::from_value(scenario["mode"].clone()).unwrap();
        let cfg = serde_json::from_value(scenario["settings"].clone()).unwrap();
        let expected = &scenario["expected"];
        let actual =
            simulate_monitoring(&design, mode, &cfg, &AtomicBool::new(false), |_, _| {}).unwrap();
        for (index, layer) in actual.iter().enumerate() {
            for (key, value) in [
                ("asBuiltFront", layer.actual_nm),
                ("targetFront", layer.target_nm),
                ("estimatedFront", layer.estimated_nm),
                ("cutTimes", layer.cut_seconds),
                ("rates", layer.rate_nm_per_second),
            ] {
                near(
                    value,
                    &expected[key][index],
                    &format!("case {case}, layer {index}, {key}"),
                );
            }
            near(
                layer.index_delta.dn,
                &expected["matDeltas"][index]["dn"],
                "dn",
            );
            near(
                layer.index_delta.dk,
                &expected["matDeltas"][index]["dk"],
                "dk",
            );
            near(
                layer.index_delta.inh,
                &expected["matDeltas"][index]["inh"],
                "inh",
            );
            assert_eq!(json!(layer.strategy), expected["cutStrategies"][index]);
        }
    }
}

#[test]
fn default_and_auto_plans_and_monitor_previews_match_the_reference() {
    let fixture = scenarios();
    let design = Design::from_json(&fixture["design"].to_string()).unwrap();
    let cfg = serde_json::from_value(fixture["scenarios"][1]["settings"].clone()).unwrap();
    for (index, search) in [false, true].into_iter().enumerate() {
        let plan = monitor_plan(&design, &cfg, search).unwrap();
        for (i, row) in plan.iter().enumerate() {
            let expected = &fixture["plans"][index][i];
            assert_eq!(row.lambda, expected["lambda"].as_f64().unwrap());
            assert_eq!(json!(row.strategy), expected["strategy"]);
        }
    }
    let preview = &fixture["preview"];
    let index = preview["layer"].as_u64().unwrap() as usize;
    let revision = preview["revision"].as_u64().unwrap() as u32;
    for (mode, expected) in [
        (Simulator::Broadband, &preview["broadband"]),
        (Simulator::Monochromatic, &preview["monochromatic"]),
    ] {
        let actual = json!(monitor_preview(&design, mode, &cfg, index, revision).unwrap());
        for (series, values) in expected.as_object().unwrap() {
            let entries = values.as_array().unwrap();
            assert_eq!(actual[series].as_array().unwrap().len(), entries.len());
            for (point, value) in entries.iter().enumerate() {
                near(actual[series][point].as_f64().unwrap(), value, series);
            }
        }
    }
}

// TFStudio 2.1.0 oracle from commit 7c9762f, tests/monitoring_refactor_guard.mjs.
#[test]
fn seeded_broadband_and_monochromatic_trajectories_match_the_legacy_reference() {
    let expected: Value =
        serde_json::from_str(include_str!("data/monitoring-simulation.json")).unwrap();
    let fixtures = [
        ("bbar", design(&[("MgF2", 99.78)]), vec![550]),
        (
            "4L",
            design(&[
                ("TiO2", 60.0),
                ("SiO2", 100.0),
                ("TiO2", 80.0),
                ("SiO2", 110.0),
            ]),
            vec![618, 647, 432, 641],
        ),
    ];
    for (label, design, waves) in fixtures {
        for (name, mode, dt) in [
            ("mono", Simulator::Monochromatic, 0.25),
            ("bbm", Simulator::Broadband, 0.4),
        ] {
            for noise in [0.0, 0.5] {
                let cfg = serde_json::from_value(json!({
                    "seed": 20260709,
                    "rates": {
                        "MgF2": {"mean": 0.5, "sigma": 0.02, "corrTime": 5},
                        "TiO2": {"mean": 0.4, "sigma": 0.02, "corrTime": 5},
                        "SiO2": {"mean": 0.5, "sigma": 0.02, "corrTime": 5},
                    },
                    "mon": { "lambdaStart": 400, "lambdaEnd": 800, "nPoints": 21, "scanIntervalSec": dt },
                    "sig": { "randomPct": noise },
                    "monTable": waves.iter().map(|lambda| json!({ "lambda": lambda })).collect::<Vec<_>>(),
                })).unwrap();
                let result =
                    simulate_monitoring(&design, mode, &cfg, &AtomicBool::new(false), |_, _| {})
                        .unwrap();
                let key = format!("{name} | {label} | noise={noise}");
                for (i, layer) in result.iter().enumerate() {
                    for (field, actual) in [
                        ("asBuilt", layer.actual_nm),
                        ("cut", layer.cut_seconds),
                        ("rates", layer.rate_nm_per_second),
                    ] {
                        let reference = expected[&key][field][i].as_f64().unwrap();
                        assert!(
                            (actual - reference).abs() <= reference.abs() * 1e-9,
                            "{key} layer {i} {field}: {actual} vs {reference}"
                        );
                    }
                }
            }
        }
    }
}

#[test]
fn excluded_layers_zero_thickness_shutter_and_cancellation() {
    let design = design(&[("SiO2", 50.0), ("SiO2", 0.0), ("SiO2", 40.0)]);
    let cfg: SimulationSettings = serde_json::from_value(json!({
        "excludeLayers": [0, 1, 2], "shutterDelayMeanS": 2.0,
        "matDev": { "SiO2": { "reNSyst": 0.02, "imNSyst": 0.01, "systInh": 0.2 } }
    }))
    .unwrap();
    let stop = AtomicBool::new(false);
    for (mode, cut) in [
        (Simulator::Broadband, 80.0),
        (Simulator::Monochromatic, 82.0),
    ] {
        let mut progress = Vec::new();
        let results = simulate_monitoring(&design, mode, &cfg, &stop, |done, total| {
            progress.push((done, total))
        })
        .unwrap();
        assert_eq!(progress, [(1, 3), (2, 3), (3, 3)]);
        assert_eq!(results[0].actual_nm, 51.0);
        assert_eq!(results[1].actual_nm, 0.0);
        assert_eq!(results[1].cut_seconds, 0.0);
        assert_eq!(results[2].actual_nm, 41.0);
        assert_eq!(results[2].cut_seconds, cut);
        assert_eq!(results[2].index_delta.dn, 0.02);
        assert_eq!(results[2].index_delta.dk, 0.01);
        assert_eq!(results[2].index_delta.inh, 0.2);
    }
    let stopped = simulate_monitoring(&design, Simulator::Broadband, &cfg, &stop, |_, _| {
        stop.store(true, Ordering::Relaxed)
    });
    assert!(matches!(stopped, Err(MonitorError::Stopped)));
}
