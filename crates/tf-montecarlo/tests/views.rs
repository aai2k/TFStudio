use serde_json::{Value, json};
use tf_design::Design;
use tf_montecarlo::{Control, Request, ViewStage, monte_carlo_trial_view, monte_carlo_view, run};
use tf_optics::{
    Coefficient, FIELD_SAMPLES_PER_LAYER, FieldPolarization, FieldSide, PhaseEvaluator, PhaseSide,
    PolarizationChoice, delay_spectrum, design_field,
};

fn coated() -> Value {
    json!({
        "name": "Coated window",
        "incidentMedium": "builtin:BK7",
        "substrate": { "material": "builtin:BK7", "thickness": 1.0 },
        "frontLayers": [
            { "id": "a", "material": "builtin:MgF2", "thickness": 90.0 },
            { "id": "b", "material": "builtin:Ta2O5", "thickness": 60.0 },
            { "id": "c", "material": "builtin:SiO2", "thickness": 110.0 }
        ],
        "backLayers": [{ "id": "d", "material": "builtin:TiO2", "thickness": 50.0 }],
    })
}

fn approx(got: &Value, want: f64) {
    if want.is_finite() {
        let got = got.as_f64().unwrap();
        assert!(
            (got - want).abs() <= 2e-12 * want.abs().max(1.0),
            "{got} vs {want}"
        );
    } else {
        assert!(got.is_null());
    }
}

fn span() -> Value {
    json!({ "lambdaStart": 440, "lambdaEnd": 670, "lambdaStep": 25, "theta": 24, "polarization": "p" })
}

fn spectrum(side: &str) -> Value {
    let mut view = span();
    view["kind"] = json!("spectrum");
    view["side"] = json!(side);
    view["char"] = json!("T");
    view
}

#[test]
fn recording_for_all_sides_is_independent_of_the_initial_side() {
    let mut input = json!({
        "design": coated(),
        "params": span(),
        "options": {
            "char": "T", "evalMode": "total", "seed": 8311, "nTrials": 11,
            "rmsRelPct": 4.0, "rmsReN": 0.02, "rmsImN": 0.005, "recordTrials": true
        },
    });
    let calculate =
        |input: &Value| run(Request::from_json(input, None).unwrap(), &Control::new()).unwrap();
    let combined = calculate(&input);
    input["options"]["evalMode"] = json!("front");
    let front = calculate(&input);
    assert!(front["trials"][0]["dThkB"].is_null());
    input["options"]["samplesOnly"] = json!(true);
    input["options"]["retainAllSides"] = json!(true);
    let recorded = calculate(&input);
    assert_eq!(recorded["lambda"], json!([]));
    assert_eq!(recorded["trials"], combined["trials"]);
    assert_ne!(recorded["trials"][0]["dThkB"][0].as_f64().unwrap(), 0.0);

    input["view"] = spectrum("total");
    input["records"] = recorded["trials"].clone();
    let view = monte_carlo_view(&input, None, &Control::new(), |_, _| {}).unwrap();
    assert_eq!(combined["lambda"], view["x"]);
    for key in ["theory", "mean", "stdev"] {
        for (want, got) in combined[key]
            .as_array()
            .unwrap()
            .iter()
            .zip(view[key].as_array().unwrap())
        {
            approx(got, 100.0 * want.as_f64().unwrap());
        }
    }

    // Selecting the back changes which coating is evaluated, not how the errors are drawn.
    input["view"] = spectrum("back");
    let back = monte_carlo_view(&input, None, &Control::new(), |_, _| {}).unwrap();
    assert_ne!(back["theory"], view["theory"]);
    assert_eq!(back["validCounts"][0], 11);

    // A legacy front-only record cannot silently return an unperturbed back.
    input["records"] = front["trials"].clone();
    assert!(monte_carlo_view(&input, None, &Control::new(), |_, _| {}).is_err());
}

#[test]
fn spectral_logs_are_taken_before_the_mean_and_exclude_zero_and_absorptance_residue() {
    let mut input = json!({
        "design": coated(),
        "options": { "samplesOnly": true },
        "view": spectrum("front"),
        "records": [
            {"i": 1, "dThkF": [0, 0, 0]},
            {"i": 2, "dThkF": [-75, 110, 0]},
        ],
    });
    input["view"]["yScale"] = json!("fraction");
    let mut trial_input = input.clone();
    let linear: Vec<_> = input["records"]
        .as_array()
        .unwrap()
        .iter()
        .map(|record| {
            trial_input["record"] = record.clone();
            monte_carlo_trial_view(&trial_input, None).unwrap()
        })
        .collect();
    input["view"]["yScale"] = json!("dB");
    let logged = monte_carlo_view(&input, None, &Control::new(), |_, _| {}).unwrap();
    for (i, got) in logged["mean"].as_array().unwrap().iter().enumerate() {
        let readings =
            [0, 1].map(|trial| 10.0 * linear[trial]["values"][i].as_f64().unwrap().log10());
        approx(got, (readings[0] + readings[1]) / 2.0);
        approx(
            &logged["stdev"][i],
            (readings[0] - readings[1]).abs() / 2.0_f64.sqrt(),
        );
    }
    input["view"]["yScale"] = json!("OD");
    let density = monte_carlo_view(&input, None, &Control::new(), |_, _| {}).unwrap();
    approx(
        &density["mean"][0],
        -logged["mean"][0].as_f64().unwrap() / 10.0,
    );
    input["view"]["char"] = json!("A");
    assert!(monte_carlo_view(&input, None, &Control::new(), |_, _| {}).is_err());
    input["view"]["yScale"] = json!("dB");
    input["design"] = json!({
        "name": "Transparent film",
        "incidentMedium": "builtin:Air",
        "substrate": {"material": "test:glass"},
        "frontLayers": [{"material": "test:film", "thickness": 96.0}],
        "materials": {
            "test:glass": {"id": "test:glass", "formulaNum": 102, "coefficients": [1.5]},
            "test:film": {"id": "test:film", "formulaNum": 102, "coefficients": [1.38]}
        }
    });
    input["records"] = json!([{"dThkF": [0]}, {"dThkF": [25]}]);
    let absorption = monte_carlo_view(&input, None, &Control::new(), |_, _| {}).unwrap();
    assert!(
        absorption["mean"]
            .as_array()
            .unwrap()
            .iter()
            .all(Value::is_null)
    );
    assert!(
        absorption["validCounts"]
            .as_array()
            .unwrap()
            .iter()
            .all(|count| count == 0)
    );
}

#[test]
fn field_amplitude_uses_the_nominal_layer_grid_and_omits_a_disappearing_layer() {
    let design = coated();
    let wavelength_nm = 510.0;
    let angle_deg = 22.0;
    let reference_nm = 580.0;
    let input = json!({
        "design": design,
        "options": { "samplesOnly": true },
        "view": {
            "kind": "field", "side": "front", "theta": angle_deg, "polarization": "p",
            "wavelengthNm": wavelength_nm, "quantity": "amplitude", "component": "normal",
            "xUnit": "QWOT", "axisRefNm": reference_nm
        },
        "records": [
            {"i": 1, "dThkF": [8, 1, 0]},
            {"i": 2, "dThkF": [-7, -80, 11]}
        ],
    });
    let stats = monte_carlo_view(&input, None, &Control::new(), |_, _| {}).unwrap();
    let mut one = input.clone();
    let trials: Vec<Value> = input["records"]
        .as_array()
        .unwrap()
        .iter()
        .map(|record| {
            one["record"] = record.clone();
            monte_carlo_trial_view(&one, None).unwrap()
        })
        .collect();
    let steps = FIELD_SAMPLES_PER_LAYER;
    let want = Design::from_json(&design.to_string()).unwrap();
    let profile = design_field(
        &want,
        FieldSide::Front,
        wavelength_nm,
        angle_deg,
        FieldPolarization::P,
        Some(reference_nm),
        steps,
    )
    .unwrap()
    .unwrap();
    let incident_vpm = 27.449_237_27 / profile.incident_index.sqrt();

    assert_eq!(stats["x"].as_array().unwrap().len(), steps * 3 + 1);
    assert_eq!(stats["xUnit"], "QWOT");
    assert_eq!(stats["axisRefNm"], reference_nm);
    approx(
        &stats["layerBounds"][1],
        90.0 * profile.layers[0].reference_index * 4.0 / reference_nm,
    );
    approx(
        &stats["x"][steps],
        stats["layerBounds"][1].as_f64().unwrap(),
    );
    let want_vpm = incident_vpm * profile.p.as_ref().unwrap().e2_normal[5].sqrt();
    assert!((stats["theory"][5].as_f64().unwrap() - want_vpm).abs() < 1e-7);

    for trial in &trials {
        assert_eq!(trial["x"], stats["x"]);
    }
    assert_eq!(stats["validCounts"][steps], 2);
    assert_eq!(stats["validCounts"][steps + 1], 1);
    assert_eq!(stats["validCounts"][2 * steps + 1], 2);
    assert!(trials[1]["values"][steps + 1].is_null());
    assert!(stats["stdev"][steps + 1].is_null());
    for key in ["mean", "envLower", "envUpper"] {
        assert_eq!(stats[key][steps + 1], trials[0]["values"][steps + 1]);
    }
    // The thin film that disappeared changes the index of the last layer's
    // samples in the solved profile, but that layer still occupies its own slot.
    let mut missing = want.clone();
    for (layer, thickness) in missing.front_layers.iter_mut().zip([83.0, 0.0, 121.0]) {
        layer.thickness_nm = Some(thickness);
    }
    let direct = design_field(
        &missing,
        FieldSide::Front,
        wavelength_nm,
        angle_deg,
        FieldPolarization::P,
        Some(reference_nm),
        steps,
    )
    .unwrap()
    .unwrap();
    let last_layer_sample = direct.p.unwrap().e2_normal[steps + 4];
    let want_vpm = incident_vpm * last_layer_sample.sqrt();
    assert!((trials[1]["values"][2 * steps + 4].as_f64().unwrap() - want_vpm).abs() < 1e-7);
    for i in [3, steps + 1, 2 * steps + 1] {
        let finite: Vec<_> = trials
            .iter()
            .filter_map(|trial| trial["values"][i].as_f64())
            .collect();
        approx(
            &stats["mean"][i],
            finite.iter().sum::<f64>() / finite.len() as f64,
        );
    }
}

#[test]
fn delay_includes_the_standalone_nominal_grid_and_uses_direct_values_of_every_trial() {
    let input = json!({
        "design": coated(),
        "options": { "samplesOnly": true },
        "view": {
            "kind": "delay", "side": "back", "theta": 25.0, "polarization": "s",
            "quantity": "gdd", "response": "R", "lambdaStart": 550.0, "lambdaEnd": 560.0
        },
        "records": [{"i": 1, "dThkB": [10]}],
    });
    let result = monte_carlo_view(&input, None, &Control::new(), |_, _| {}).unwrap();
    let mut design = Design::from_json(&input["design"].to_string()).unwrap();
    let evaluator = |design: &Design| {
        PhaseEvaluator::new(design, PhaseSide::Back, Coefficient::Reflection, 25.0).unwrap()
    };
    let base = evaluator(&design);
    let nominal = delay_spectrum(&base, PolarizationChoice::S, 550.0, 560.0, false);
    design.back_layers[0].thickness_nm = Some(60.0);
    let trial = evaluator(&design);
    let knots = base.knot_wavelengths_nm();
    let x = result["x"].as_array().unwrap();
    assert!(
        nominal
            .wavelengths_nm
            .iter()
            .all(|&nm| x.contains(&json!(nm)))
    );
    for (i, nm) in x.iter().enumerate() {
        let nm = nm.as_f64().unwrap();
        if knots.contains(&nm) {
            assert!(result["theory"][i].is_null());
            assert!(result["mean"][i].is_null());
            continue;
        }
        let expected = base
            .evaluate(nm, PolarizationChoice::S)
            .values
            .ok()
            .map_or(f64::NAN, |v| v.gdd_fs2);
        approx(&result["theory"][i], expected);
        let expected = trial
            .evaluate(nm, PolarizationChoice::S)
            .values
            .ok()
            .map_or(f64::NAN, |v| v.gdd_fs2);
        approx(&result["mean"][i], expected);
    }
}

fn tabulated_delay() -> Value {
    json!({
        "design": {
            "incidentMedium": "builtin:Air", "substrate": {"material": "test:linear"},
            "frontLayers": [{"material": "test:pchip", "thickness": 115.0}],
            "materials": {
                "test:pchip": {"id": "test:pchip", "formulaNum": -1,
                    "tabData": [[525, 2.0, 0], [550, 1.8, 0], [575, 1.75, 0]]},
                "test:linear": {"id": "test:linear", "formulaNum": -1, "interp": "linear",
                    "tabData": [[525, 1.4, 0], [555, 1.6, 0], [575, 1.45, 0]]}
            }
        },
        "options": {"samplesOnly": true},
        "view": {"kind": "delay", "side": "front", "theta": 15, "polarization": "s",
                 "quantity": "gd", "response": "T", "lambdaStart": 545, "lambdaEnd": 560},
        "records": [{"dThkF": [0]}, {"dThkF": [0]}], "record": {"dThkF": [0]}
    })
}

#[test]
fn delay_masks_the_orders_that_jump_at_each_materials_own_knot() {
    let mut input = tabulated_delay();
    let design = Design::from_json(&input["design"].to_string()).unwrap();
    let evaluator =
        PhaseEvaluator::new(&design, PhaseSide::Front, Coefficient::Transmission, 15.0).unwrap();
    let reference = delay_spectrum(&evaluator, PolarizationChoice::S, 545.0, 560.0, false);
    let knots = &reference.knot_samples;
    assert_eq!(knots.len(), 2);
    assert!((knots[0].gd_fs[0] - knots[0].gd_fs[1]).abs() < 1e-12);
    assert!((knots[0].gdd_fs2[0] - knots[0].gdd_fs2[1]).abs() > 0.1);
    assert!((knots[1].gd_fs[0] - knots[1].gd_fs[1]).abs() > 0.01);
    for quantity in ["phase", "gd", "gdd", "cdc", "tod"] {
        input["view"]["quantity"] = json!(quantity);
        let spread = monte_carlo_view(&input, None, &Control::new(), |_, _| {}).unwrap();
        let overlay = monte_carlo_trial_view(&input, None).unwrap();
        assert_eq!(spread["x"], overlay["x"]);
        assert_eq!(spread["theory"], spread["mean"], "{quantity}");
        assert_eq!(spread["theory"], overlay["values"], "{quantity}");
        for knot in knots {
            let i = knot.index;
            assert_eq!(spread["x"][i], knot.wavelength_nm);
            let defined = quantity == "phase" || (quantity == "gd" && knot.wavelength_nm == 550.0);
            assert_eq!(
                spread["theory"][i].is_number(),
                defined,
                "{quantity} at {}",
                knot.wavelength_nm
            );
            assert_eq!(spread["validCounts"][i], if defined { 2 } else { 0 });
            for neighbor in [i - 1, i + 1] {
                assert!(spread["theory"][neighbor].is_number(), "{quantity}");
            }
        }
    }
}

#[test]
fn mixed_film_delay_follows_the_knots_of_its_contributing_materials() {
    let mut input = tabulated_delay();
    input["design"]["substrate"]["material"] = json!("builtin:BK7");
    input["design"]["frontLayers"][0]["material"] = json!("test:mix");
    input["design"]["materials"]["test:mix"] = json!({
        "id": "test:mix", "mixOf": ["test:linear", "test:pchip"], "fraction": 0.5
    });
    let mixed = monte_carlo_trial_view(&input, None).unwrap();
    let grid = mixed["x"].as_array().unwrap();
    let pchip = grid.iter().position(|nm| nm == 550.0).unwrap();
    let linear = grid.iter().position(|nm| nm == 555.0).unwrap();
    assert!(mixed["values"][pchip].is_number());
    assert!(mixed["values"][linear].is_null());
    input["design"]["materials"]["test:mix"]["fraction"] = json!(1.0);
    let pure = monte_carlo_trial_view(&input, None).unwrap();
    assert!(
        pure["values"]
            .as_array()
            .unwrap()
            .iter()
            .all(Value::is_number)
    );
}

#[test]
fn delay_refines_at_a_shifted_trial_reflection_minimum() {
    let film_index = 1.5_f64.sqrt() + 0.00001;
    let input = json!({
        "design": {
            "name": "Near-zero reflection",
            "incidentMedium": "builtin:Air",
            "substrate": {"material": "test:substrate"},
            "frontLayers": [{"material": "test:film", "thickness": 550.0 / (4.0 * film_index)}],
            "materials": {
                "test:substrate": {"id": "test:substrate", "formulaNum": 102, "coefficients": [1.5]},
                "test:film": {"id": "test:film", "formulaNum": 102, "coefficients": [film_index]}
            }
        },
        "options": { "samplesOnly": true },
        "view": {
            "kind": "delay", "side": "front", "theta": 0.0, "polarization": "s",
            "quantity": "gdd", "response": "R", "lambdaStart": 500.0, "lambdaEnd": 600.0
        },
        "records": [{"i": 1, "dThkF": [-4.275]}],
        "record": {"i": 1, "dThkF": [-4.275]},
    });
    let stats = monte_carlo_view(&input, None, &Control::new(), |_, _| {}).unwrap();
    let overlay = monte_carlo_trial_view(&input, None).unwrap();
    assert_eq!(stats["x"], overlay["x"]);
    assert_eq!(stats["mean"], overlay["values"]);
    let (index, largest) = stats["mean"]
        .as_array()
        .unwrap()
        .iter()
        .enumerate()
        .filter_map(|(i, value)| value.as_f64().map(|number| (i, number.abs())))
        .max_by(|(_, a), (_, b)| a.total_cmp(b))
        .unwrap();
    assert!(largest > 7.0e7, "the trial peak was {largest} fs²");
    assert!((stats["x"][index].as_f64().unwrap() - 529.05).abs() < 0.01);

    // The closely spaced samples added around the shifted minimum do not
    // change the wavelength used to reference phase.
    let mut phase = input;
    phase["view"]["quantity"] = json!("phase");
    phase["view"]["referenceNm"] = json!(529.05);
    let stats = monte_carlo_view(&phase, None, &Control::new(), |_, _| {}).unwrap();
    let overlay = monte_carlo_trial_view(&phase, None).unwrap();
    assert_eq!(stats["referenceNm"], 529.0);
    assert_eq!(overlay["referenceNm"], stats["referenceNm"]);
    let sample = stats["x"]
        .as_array()
        .unwrap()
        .iter()
        .position(|nm| nm == &stats["referenceNm"])
        .unwrap();
    assert_eq!(stats["theory"][sample], 0.0);
    assert_eq!(overlay["values"][sample], 0.0);
}

#[test]
fn a_view_uses_its_explicit_side_in_the_recorded_environment() {
    let mut environment = coated();
    environment["backLayers"][0]["thickness"] = json!(75.0);
    let input = json!({
        "design": coated(),
        "options": { "samplesOnly": true },
        "view": spectrum("back"),
        "environment": {
            "id": "hot", "evalMode": "front", "design": environment,
            "backFactors": [1.5]
        },
        "records": [{"i": 1, "dThkB": [10]}],
    });
    let result = monte_carlo_view(&input, None, &Control::new(), |_, _| {}).unwrap();
    let mut design = Design::from_json(&coated().to_string()).unwrap();
    let x = result["x"]
        .as_array()
        .unwrap()
        .iter()
        .map(|w| w.as_f64().unwrap())
        .collect::<Vec<_>>();
    for (thickness_nm, key) in [(75.0, "theory"), (90.0, "mean")] {
        design.back_layers[0].thickness_nm = Some(thickness_nm);
        let expected =
            tf_optics::cone::spectrum_in_cone(&design, &x, 24.0, tf_optics::EvalMode::Back)
                .unwrap()
                .p
                .transmittance;
        for (i, value) in expected.into_iter().enumerate() {
            approx(&result[key][i], 100.0 * value);
        }
    }
}

#[test]
fn masked_delay_points_have_no_statistics_or_valid_trials() {
    let design = json!({
        "name": "No reflection",
        "incidentMedium": "builtin:BK7",
        "substrate": {"material": "builtin:BK7"}
    });
    let input = json!({
        "design": design,
        "options": { "samplesOnly": true },
        "view": {
            "kind": "delay", "side": "front", "theta": 0.0, "polarization": "s",
            "quantity": "gd", "response": "R", "lambdaStart": 550.0, "lambdaEnd": 551.0
        },
        "records": [{"i": 1, "dThkF": []}],
    });
    let result = monte_carlo_view(&input, None, &Control::new(), |_, _| {}).unwrap();
    assert_eq!(result["validCounts"][0], 0);
    for key in ["theory", "mean", "stdev", "envLower", "envUpper"] {
        assert!(
            result[key].as_array().unwrap().iter().all(Value::is_null),
            "{key}"
        );
    }
}

#[test]
fn finite_trial_phase_survives_zero_nominal_reflection() {
    let record = |thickness_error: f64, index_error: f64| json!({"dThkF": [thickness_error], "dnF": [index_error], "dkF": [0.0]});
    let mut input = json!({
        "design": {
            "incidentMedium": "builtin:BK7", "substrate": {"material": "builtin:BK7"},
            "frontLayers": [{"material": "builtin:BK7", "thickness": 100.0}]
        },
        "options": {"samplesOnly": true, "rmsReN": 0.02},
        "view": {"kind": "delay", "side": "front", "theta": 0, "polarization": "s",
                 "quantity": "phase", "response": "R", "lambdaStart": 550.4, "lambdaEnd": 550.4},
        "record": record(0.0, 0.02)
    });
    let trial = monte_carlo_trial_view(&input, None).unwrap();
    assert!(trial["theory"][0].is_null());
    let phase = trial["values"][0].as_f64().unwrap();
    assert!((phase - 169.3721).abs() < 0.001, "{phase}");

    // Two thicknesses on opposite sides of a quarter wave straddle the principal phase cut.
    let mut phases = Vec::new();
    for thickness_error in [-11.5, -9.5] {
        input["record"] = record(thickness_error, 0.02);
        let trial = monte_carlo_trial_view(&input, None).unwrap();
        phases.push(trial["values"][0].as_f64().unwrap());
    }
    let first = phases[0];
    let second = phases[1];
    assert!((first - second).abs() > 350.0);
    input["records"] = json!([record(0.0, 0.0), record(-11.5, 0.02), record(-9.5, 0.02)]);
    let spread = monte_carlo_view(&input, None, &Control::new(), |_, _| {}).unwrap();
    let second = second + first.signum() * 360.0;
    assert_eq!(spread["validCounts"][0], 2);
    approx(&spread["mean"][0], (first + second) / 2.0);
    approx(&spread["stdev"][0], (first - second).abs() / 2_f64.sqrt());
    approx(&spread["envLower"][0], first.min(second));
    approx(&spread["envUpper"][0], first.max(second));

    input["view"]["referenceNm"] = json!(550.4);
    let spread = monte_carlo_view(&input, None, &Control::new(), |_, _| {}).unwrap();
    let trial = monte_carlo_trial_view(&input, None).unwrap();
    assert_eq!(spread["referenceNm"], 550.4);
    assert_eq!(spread["validCounts"][0], 2);
    assert_eq!(spread["mean"][0], 0.0);
    assert_eq!(trial["values"][0], 0.0);
}

#[test]
fn a_cancelled_view_does_not_return_a_partial_spread() {
    let input = json!({
        "design": coated(), "options": { "samplesOnly": true },
        "view": spectrum("front"),
        "records": vec![json!({"dThkF": [2, 1, -3]}); 22],
    });
    let control = Control::new();
    let mut progress = Vec::new();
    let cancelled = monte_carlo_view(&input, None, &control, |done, total| {
        progress.push((done, total));
        if done > 0 {
            control.stop();
        }
    })
    .unwrap();
    assert!(cancelled.is_null());
    assert_eq!(progress.first(), Some(&(0, 22)));
    assert_eq!(control.progress(), *progress.last().unwrap());
    assert!(control.progress().0 < 22);
}

#[test]
fn delay_progress_counts_trials_in_each_stage_and_allows_stopping_at_the_transition() {
    let input = json!({
        "design": coated(), "options": { "samplesOnly": true },
        "view": {
            "kind": "delay", "side": "front", "theta": 0.0, "polarization": "avg",
            "quantity": "gd", "response": "R", "lambdaStart": 550.0, "lambdaEnd": 551.0
        },
        "records": vec![json!({"dThkF": [2, 1, -3]}); 22],
    });
    let control = Control::new();
    let mut progress = Vec::new();
    let result = monte_carlo_view(&input, None, &control, |done, total| {
        let stage = control.view_progress().unwrap();
        progress.push((done, total, stage));
        if stage == (ViewStage::DelayTrials, 0) {
            control.stop();
        }
    })
    .unwrap();
    assert!(result.is_null());
    assert_eq!(progress.first(), Some(&(0, 22, (ViewStage::DelayGrid, 0))));
    assert!(progress.contains(&(11, 22, (ViewStage::DelayGrid, 22))));
    assert_eq!(
        progress.last(),
        Some(&(11, 22, (ViewStage::DelayTrials, 0)))
    );
}
