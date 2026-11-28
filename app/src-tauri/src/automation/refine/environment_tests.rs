use super::*;

fn recipe() -> Value {
    json!({
        "name": "Environments", "incidentMedium": "Air", "exitMedium": "Air",
        "substrate": {"material": "BK7", "thickness": 1},
        "frontLayers": [
            {"id": "L0", "material": "TiO2", "thickness": 80, "locked": false},
            {"id": "L1", "material": "SiO2", "thickness": 140, "locked": false},
            {"id": "L2", "material": "TiO2", "thickness": 60, "locked": false},
            {"id": "L3", "material": "SiO2", "thickness": 120, "locked": false},
        ],
        "backLayers": [], "surfaceMode": "front_only", "mfEvalMode": "side",
    })
}

fn three_environments() -> Value {
    let mut design = recipe();
    design["environments"] = json!([
        {"id": "base"},
        {"id": "env2", "incidentMedium": "H2O", "substrate": {"material": "Al2O3"}},
        {"id": "env3", "thicknessFactors": {"TiO2": 0.95}, "materialSwaps": {"SiO2": "MgF2"}},
    ]);
    design["meritOperands"] = json!([
        {"enabled": true, "type": "RAV", "aoi": 0, "lambdaStart": 450, "lambdaEnd": 650, "target": 0, "weight": 1},
        {"enabled": true, "type": "T", "aoi": 0, "lambdaStart": 550, "target": 0.98, "weight": 2, "env": "env2"},
        {"enabled": true, "type": "R", "aoi": 0, "lambdaStart": 600, "target": 0, "weight": 1, "env": "base"},
        {"enabled": true, "type": "MNT", "lambdaStart": 1, "lambdaEnd": 4, "target": 70, "weight": 1},
        {"enabled": true, "type": "TAV", "aoi": 0, "lambdaStart": 700, "lambdaEnd": 800, "target": 0.9, "weight": 1, "env": "env3"},
    ]);
    design
}

fn thermal_recipe() -> Value {
    let mut design = recipe();
    design["frontLayers"][1]["locked"] = json!(true);
    design["materials"] = json!({
        "user_heat:S": {"id": "user_heat:S", "name": "S", "formulaNum": -1, "interp": "linear",
            "tabData": [[400, 1.531, 0], [900, 1.509, 0]],
            "mechanical": {"linearExpansionPerK": 7.1e-6, "dnDtPerK": 2.5e-6}},
        "user_heat:L": {"id": "user_heat:L", "name": "L", "formulaNum": -1, "interp": "linear",
            "tabData": [[400, 1.475, 0], [900, 1.452, 0]],
            "mechanical": {"linearExpansionPerK": 2e-5, "poissonsRatio": 0.17, "dnDtPerK": 2e-4}},
    });
    design["environments"] = json!([
        {"id": "base"},
        {"id": "hot", "incidentMedium": "H2O", "temperatureC": 180,
            "substrate": {"material": "user_heat:S"},
            "thicknessFactors": {"TiO2": 0.85, "SiO2": 1.05},
            "materialSwaps": {"SiO2": "user_heat:L"}},
    ]);
    design
}

fn close(actual: &Value, expected: f64, tolerance: f64) {
    let actual = actual.as_f64().expect("finite number");
    assert!(
        (actual - expected).abs() <= tolerance,
        "{actual} vs {expected}"
    );
}

fn check(
    design: Value,
    settings: Value,
    expected_merits: [f64; 4],
    expected_thicknesses: [f64; 4],
) {
    let catalogs = Arc::new(Catalogs::new());
    let answer = run(
        &[design.clone(), settings.clone()],
        &catalogs,
        &AtomicBool::new(false),
        |_, _| {},
    )
    .unwrap();
    let result = &answer["result"];
    assert_eq!(result["completed"], true, "{result}");
    assert_eq!(result["stopReason"], "maxiter");
    assert_eq!(result["iter"], settings["maxIter"]);
    for (field, expected) in ["mfInitial", "omfInitial", "mf", "omf"]
        .into_iter()
        .zip(expected_merits)
    {
        close(&result[field], expected, 2e-8);
    }
    for (layer, expected) in result["frontLayers"]
        .as_array()
        .unwrap()
        .iter()
        .zip(expected_thicknesses)
    {
        close(&layer["thickness"], expected, 2e-5);
    }
    assert_eq!(answer["design"]["environments"], design["environments"]);
    assert_eq!(answer["design"]["frontLayers"][1]["material"], "SiO2");
    let score = scoring::call("merit", &[answer["design"].clone()], &catalogs).unwrap();
    close(&score["total"], expected_merits[2], 2e-8);
    close(&score["optical"], expected_merits[3], 2e-8);
}

// Reference runs use the InThreadOptimizerWorker at 7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9.
#[test]
fn three_environment_dls_matches_legacy_mf_and_recipe() {
    check(
        three_environments(),
        json!({"method": "dls", "maxIter": 8}),
        [
            7.490447689127438,
            0.40294185574364444,
            0.1259253890092897,
            0.1259251909756299,
        ],
        [
            101.78699659388965,
            215.4653613276628,
            121.29820718784627,
            69.99966500969093,
        ],
    );
}

#[test]
fn heated_and_swapped_films_refine_one_recipe_with_a_locked_layer() {
    let mut design = thermal_recipe();
    design["meritOperands"] = json!([
        {"enabled": true, "type": "R", "aoi": 0, "lambdaStart": 550, "target": 0.02, "weight": 2},
        {"id": "wet", "enabled": true, "type": "T", "lambdaStart": 620, "aoi": 30, "pol": "s", "target": 0.99, "weight": 7, "env": "hot"},
        {"enabled": true, "type": "OPGT", "target": 0.9, "weight": 0, "refId": "wet"},
    ]);
    check(
        design,
        json!({"method": "dls", "maxIter": 5}),
        [
            0.43107950689416624,
            0.43107950689416624,
            0.23953727298781077,
            0.23953727298781077,
        ],
        [103.87999586386401, 140.0, 14.630116037846554, 1.0],
    );
}

#[test]
fn sqp_applies_the_thickness_limit_to_the_deposited_layers() {
    let mut design = thermal_recipe();
    design["meritOperands"] = json!([
        {"enabled": true, "type": "R", "aoi": 0, "lambdaStart": 550, "target": 0, "weight": 2},
        {"enabled": true, "type": "MXT", "lambdaStart": 1, "lambdaEnd": 4, "target": 96, "weight": 1, "env": "hot"},
    ]);
    check(
        design,
        json!({"method": "sqp", "maxIter": 6}),
        [
            15.256214831058319,
            0.20285614995816129,
            0.024288911910437375,
            0.024288911910437375,
        ],
        [86.76799443311559, 140.0, 83.60742413548132, 1.0],
    );
}

#[test]
fn stopping_grouped_refinement_keeps_the_input_recipe_and_emits_no_record() {
    let design = three_environments();
    let stop = AtomicBool::new(false);
    let mut records = 0;
    let answer = run(
        &[design.clone(), json!({"method": "dls", "maxIter": 8})],
        &Arc::new(Catalogs::new()),
        &stop,
        |name, _| match name {
            "onMethodStart" => stop.store(true, Ordering::Relaxed),
            "onRecord" => records += 1,
            _ => (),
        },
    )
    .unwrap();
    assert_eq!(answer["result"]["completed"], false);
    assert_eq!(answer["result"]["stopReason"], "stopped");
    assert_eq!(answer["design"], design);
    assert_eq!(records, 0);
}
