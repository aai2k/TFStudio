use super::*;

fn design() -> Value {
    json!({
        "incidentMedium": "Air", "exitMedium": "Air",
        "substrate": {"material": "BK7", "thickness": 1, "diameterMm": 20},
        "frontLayers": [{"material": "SiO2", "thickness": 120, "locked": true}],
        "backLayers": [{"material": "builtin:SiO2", "thickness": 80}],
        "cone": {"enabled": true, "halfAngleDeg": 2},
    })
}

fn invoke(name: &str, args: &[Value]) -> CallResult {
    call(name, args, &Arc::new(Catalogs::new()))
}

#[test]
fn edits_merge_partial_fields_and_material_spellings() {
    let raw = design();
    let added = invoke("addEnvironment", &[raw.clone(), json!({
        "name": "Wet", "incidentMedium": "H2O", "substrate": "SiO2", "substrateThicknessMm": 2,
        "cone": {"halfAngleDeg": 8}, "thicknessFactors": {"SiO2": 0.5},
    })]).unwrap();
    let edited = invoke("setEnvironment", &[added, json!(2), json!({
        "substrate": null, "thicknessFactors": {"builtin:SiO2": 0.75}, "materialSwaps": {"builtin:SiO2": "TiO2"},
    })]).unwrap();
    let env = &edited["environments"][1];
    assert_eq!(env["substrate"], json!({"thickness": 2}));
    assert_eq!(env["thicknessFactors"], json!({"builtin:SiO2": 0.75}));
    let selected = materialize(&edited, env, "spectrum", &Arc::new(Catalogs::new())).unwrap();
    assert_eq!(selected["incidentMedium"], "H2O");
    assert_eq!(
        selected["substrate"],
        json!({"material": "BK7", "thickness": 2, "diameterMm": 20})
    );
    assert_eq!(
        selected["cone"],
        json!({"enabled": true, "halfAngleDeg": 8})
    );
    assert_eq!(
        selected["frontLayers"][0],
        json!({"material": "TiO2", "thickness": 90.0, "locked": true})
    );
    assert_eq!(
        selected["backLayers"][0],
        json!({"material": "TiO2", "thickness": 60.0})
    );
    let listed = invoke("environments", &[edited]).unwrap();
    assert_eq!(
        listed[1]["follows"],
        json!(["exitMedium", "substrate", "mfEvalMode", "temperatureC"])
    );
    assert_eq!(listed[1]["constantsMissing"], json!([]));
    assert!(raw.get("environments").is_none());
}

#[test]
fn all_uses_enabled_entries_with_original_numbers_and_base_fallback() {
    let mut raw = design();
    raw["environments"] = json!([
        {"id": "base", "enabled": false},
        {"id": "env2", "enabled": false, "incidentMedium": "H2O"},
        {"id": "env5", "name": "Wet", "exitMedium": "H2O"},
    ]);
    let media =
        |raw: &Value| Ok(json!({"incident": raw["incidentMedium"], "exit": raw["exitMedium"]}));
    let catalogs = Arc::new(Catalogs::new());
    let result = evaluate(&raw, Some(&json!("all")), "spectrum", &catalogs, media).unwrap();
    assert_eq!(
        result,
        json!({"environments": [{"number": 3, "id": "env5", "name": "Wet", "incident": "Air", "exit": "H2O"}]})
    );
    let result = evaluate(&raw, Some(&json!(2.0)), "spectrum", &catalogs, media).unwrap();
    assert_eq!(result, json!({"incident": "H2O", "exit": "Air"}));
    let err = evaluate(&raw, Some(&json!("Wet")), "spectrum", &catalogs, media).unwrap_err();
    assert_eq!(err["code"], "unknownEnvironment");
    assert_eq!(err["fields"]["numbers"], json!([1, 2, 3]));
    raw["environments"][2]["enabled"] = json!(false);
    let result = evaluate(&raw, Some(&json!("all")), "spectrum", &catalogs, media).unwrap();
    assert_eq!(
        result,
        json!({"environments": [{"number": 1, "id": "base", "name": null, "incident": "Air", "exit": "Air"}]})
    );
}

#[test]
fn removing_last_alternative_cleans_dependent_rows_and_selectors() {
    let mut raw = design();
    raw["environments"] = json!([{"id": "base"}, {"id": "env2"}]);
    raw["meritOperands"] = json!([
        {"id": "transitive", "type": "OPVA", "refId": "dependent"},
        {"id": "onlyWet", "type": "R", "env": "env2"},
        {"id": "dependent", "type": "PPEF", "refId1": "onlyWet"},
        {"id": "baseRow", "type": "T", "env": "base"},
    ]);
    raw["qualifiers"] = json!([{"id": "wet", "env": "env2"}, {"id": "dry", "env": "base"}]);
    let next = invoke("removeEnvironment", &[raw, json!("env2")]).unwrap();
    assert!(next.get("environments").is_none());
    assert_eq!(
        next["meritOperands"],
        json!([{"id": "baseRow", "type": "T"}])
    );
    assert_eq!(next["qualifiers"], json!([{"id": "dry"}]));
}

#[test]
fn temperature_settings_list_diagnostics_and_keep_a_film_without_constants() {
    let mut raw = design();
    raw["frontLayers"][0]["material"] = json!("test:Film");
    raw["materials"] = json!({"test:Film": {"id": "Film", "name": "Test film", "formulaNum": 102, "coefficients": [1.5]}});
    let hot = invoke("addEnvironment", &[raw, json!({"temperatureC": 70})]).unwrap();
    let listed = invoke("environments", &[hot.clone()]).unwrap();
    assert_eq!(listed[0]["temperatureC"], 20.0);
    assert_eq!(listed[1]["temperatureC"], 70.0);
    let missing = listed[1]["constantsMissing"].as_array().unwrap();
    assert_eq!(
        missing[0],
        json!({
            "material": "test:Film", "name": "Test film",
            "fields": ["linearExpansionPerK", "poissonsRatio", "dnDtPerK"],
        })
    );
    assert!(
        missing
            .iter()
            .all(|entry| entry["material"] != "builtin:SiO2")
    );
    let selected = materialize(
        &hot,
        &hot["environments"][1],
        "spectrum",
        &Arc::new(Catalogs::new()),
    )
    .unwrap();
    for field in ["material", "locked"] {
        assert_eq!(
            selected["frontLayers"][0][field],
            hot["frontLayers"][0][field]
        );
    }
    assert_eq!(
        selected["frontLayers"][0]["thickness"].as_f64(),
        hot["frontLayers"][0]["thickness"].as_f64()
    );
}

fn thermal_design() -> (Value, Arc<Catalogs>) {
    let mut catalogs = Catalogs::new();
    catalogs.insert(tf_materials::Catalog::from_value(json!({
        "id": "user_heat", "name": "Heat", "source": "user", "materials": {
            "H": {"id": "H", "name": "Hot film", "formulaNum": -1,
                "tabData": [[400, 2.3, 0.011], [500, 2.2, 0.018], [600, 2.0, 0.03]],
                "mechanical": {"linearExpansionPerK": 3.2e-6, "poissonsRatio": 0.24, "dnDtPerK": 2.1e-5}},
        }
    })).unwrap());
    let raw = json!({
        "incidentMedium": "Air", "exitMedium": "Air",
        "substrate": {"material": "BK7"},
        "frontLayers": [{"material": "SiO2", "thickness": 120}],
        "backLayers": [{"material": "user_heat:F", "thickness": 80}],
        "materials": {
            "user_heat:G": {"id": "G", "name": "Hot glass", "formulaNum": 102,
                "coefficients": [1.52], "mechanical": {"linearExpansionPerK": 7.1e-6, "dnDtPerK": 2.5e-6}},
            "user_heat:F": {"id": "F", "name": "Free film", "formulaNum": 102,
                "coefficients": [1.75], "mechanical": {"linearExpansionPerK": 8e-6, "poissonsRatio": "0.18", "dnDtPerK": 1.1e-5}},
        },
        "temperatureC": 25,
        "stress": {"depositionTemperatureC": 275},
        "environments": [{"id": "base"}, {
            "id": "hot", "temperatureC": 150, "exitMedium": "H2O",
            "substrate": {"material": "user_heat:G"}, "mfEvalMode": "total",
            "thicknessFactors": {"builtin:SiO2": 0.85, "user_heat:H": 0.42},
            "materialSwaps": {"SiO2": "user_heat:H"}
        }]
    });
    (raw, Arc::new(catalogs))
}

fn close(actual: f64, expected: f64) {
    assert!((actual - expected).abs() <= 1e-12, "{actual} vs {expected}");
}

#[test]
fn hot_environment_follows_the_swap_then_uses_both_thickness_factors() {
    let (raw, catalogs) = thermal_design();
    let env = &raw["environments"][1];
    let selected = materialize(&raw, env, "spectrum", &catalogs).unwrap();
    let base = parse_design(&raw, &catalogs).unwrap();
    let hot = parse_design(&selected, &catalogs).unwrap();
    // Values from temperatureModel.js at 7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9.
    close(hot.substrate_thickness_mm(), 1.0008875);
    close(
        hot.material(&hot.substrate.material).unwrap().nk(500.0).n,
        1.5203125,
    );
    close(hot.front_layers[0].thickness_nm(), 102.00939473684211);
    close(hot.back_layers[0].thickness_nm(), 80.07999999999998);
    close(
        hot.layer_material(&hot.back_layers[0]).unwrap().nk(500.0).n,
        1.751375,
    );
    let factors = layer_thickness_factors(&raw, env, &base, &base.front_layers);
    close(factors[0].unwrap(), 0.8500782894736842);
    assert_eq!(selected["incidentMedium"], "Air");
    assert_eq!(selected["exitMedium"], "H2O");
    assert_eq!(
        selected["stress"],
        json!({"temperatureC": 145.0, "depositionTemperatureC": 275})
    );
    let film = hot.layer_material(&hot.front_layers[0]).unwrap();
    let unheated = base.material("user_heat:H").unwrap();
    close(film.nk(400.0).n, 2.301757631474917);
    close(film.nk(600.0).n, 2.001957390083515);
    assert_eq!(film.nk(400.0).k, 0.011);
    assert_eq!(film.nk(600.0).k, 0.03);
    assert_eq!(film.range_nm(), unheated.range_nm());
    assert_eq!(film.knot_wavelengths_nm(), unheated.knot_wavelengths_nm());
    let profile = super::super::analysis_reports::call(
        "indexProfile",
        &[
            selected.as_ref().clone(),
            json!({"side": "front", "wavelength": 390}),
        ],
        &catalogs,
    )
    .unwrap();
    assert_eq!(profile["layers"][0]["material"], "user_heat:H");
    assert_eq!(profile["substrate"]["material"], "user_heat:G");
    assert_eq!(
        profile["outOfRange"],
        json!([{
            "id": "user_heat:H", "name": "Hot film", "rangeNm": [400.0, 600.0], "heldFlat": true,
        }])
    );
    let response = film.dispersion(530.0, None).unwrap();
    let before = unheated.dispersion(530.0, None).unwrap();
    assert_eq!(response.k, before.k);
    for order in 1..=3 {
        assert_eq!(response.n[order], 0.9993341379713403 * before.n[order]);
    }
    let mut perturbed = hot.clone();
    perturbed.materials.as_mut().unwrap().insert(
        "user_heat:perturbed".into(),
        json!({
            "shiftOf": film.id(), "dn": 0.03, "dk": 0.001
        }),
    );
    let after = perturbed.material("user_heat:perturbed").unwrap().nk(500.0);
    close(after.n, film.nk(500.0).n + 0.03);
    close(after.k, film.nk(500.0).k + 0.001);
}

#[test]
fn hot_environment_total_spectrum_matches_javascript() {
    let (raw, catalogs) = thermal_design();
    let result = evaluate(
        &raw,
        Some(&json!("hot")),
        "spectrum",
        &catalogs,
        |selected| {
            super::super::optics::call(
                "spectrum",
                &[
                    selected.clone(),
                    json!({
                        "from": 430, "to": 570, "step": 70, "angles": [18]
                    }),
                ],
                &catalogs,
            )
        },
    )
    .unwrap();
    assert_eq!(result["evalMode"], "total");
    // spectrum() in 7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9 with the same n, k and constants.
    for (channel, expected) in [
        (
            "R",
            [
                0.09010911188555963,
                0.10836689918260298,
                0.17694568025946789,
            ],
        ),
        (
            "T",
            [0.8699034026345425, 0.8467712857601589, 0.7736997413660562],
        ),
        (
            "A",
            [
                0.03998748547989789,
                0.04486181505723813,
                0.04935457837447588,
            ],
        ),
    ] {
        let values = result["angles"]["18"][channel].as_array().unwrap();
        assert_eq!(values.len(), expected.len());
        for (actual, expected) in values.iter().zip(expected) {
            close(actual.as_f64().unwrap(), expected);
        }
    }
}

#[test]
fn a_saved_trial_offsets_the_swapped_hot_material_and_keeps_its_thickness_factor() {
    let (raw, catalogs) = thermal_design();
    let env = &raw["environments"][1];
    let original = parse_design(&raw, &catalogs).unwrap();
    let projected = materialize(&raw, env, "spectrum", &catalogs).unwrap();
    let expected = parse_design(&projected, &catalogs).unwrap();
    let count = original.front_layers.len();
    let trial = tf_design::saved_trial_design(
        original.clone(),
        &json!({ "i": 1, "dThkF": vec![0.3; count], "dThkB": vec![0.0; original.back_layers.len()], "dnF": vec![0.02; count], "dkF": vec![-0.001; count] }),
        "Hot trial", "trial offset",
    ).unwrap();
    let saved = serde_json::to_value(trial).unwrap();
    let projected_trial = materialize(&saved, env, "spectrum", &catalogs).unwrap();
    let hot_trial = parse_design(&projected_trial, &catalogs).unwrap();
    let factors = layer_thickness_factors(&raw, env, &original, &original.front_layers);
    for (index, (actual, nominal)) in hot_trial.front_layers.iter().zip(&expected.front_layers).enumerate() {
        close(actual.thickness_nm(), nominal.thickness_nm() + 0.3 * factors[index].unwrap_or(1.0));
        let result = hot_trial.layer_material(actual).unwrap().nk(430.0);
        let expected = expected.layer_material(nominal).unwrap().nk(430.0);
        close(result.n, expected.n + 0.02);
        close(result.k, (expected.k - 0.001).max(0.0));
    }
}

#[test]
fn missing_thermal_constants_belong_to_the_film_deposited_before_the_trial_draw() {
    let (mut raw, catalogs) = thermal_design();
    raw["frontLayers"][0]["material"] = json!("trial:offset");
    raw["materials"]["trial:offset"] = json!({"trialOffset": true, "shiftOf": "SiO2", "dn": 0.02});
    raw["backLayers"] = json!([]);
    raw["environments"][1]["materialSwaps"]["SiO2"] = json!("user_heat:F");
    let listed = call("environments", &[raw], &catalogs).unwrap();
    assert_eq!(listed[1]["constantsMissing"], json!([{
        "material": "user_heat:F", "name": "Free film", "fields": ["poissonsRatio"],
    }]));
}

#[test]
fn a_saved_offset_used_as_a_swap_keeps_its_optics_for_other_layers_and_media() {
    let catalogs = Arc::new(Catalogs::new());
    let mut recipe = design();
    recipe["surfaceMode"] = json!("both_independent");
    recipe["mfEvalMode"] = json!("total");
    recipe["frontLayers"].as_array_mut().unwrap().push(json!({
        "material": "SiO2", "thickness": 50
    }));
    let trial = tf_design::saved_trial_design(
        parse_design(&recipe, &catalogs).unwrap(),
        &json!({ "i": 1, "dThkF": [0, 0], "dThkB": [0],
            "dnF": [0.02, 0], "dkF": [0.001, 0], "dnB": [-0.01], "dkB": [0.002] }),
        "Trial", "offset",
    ).unwrap();
    let mut saved = serde_json::to_value(trial).unwrap();
    let front = saved["frontLayers"][0]["material"].as_str().unwrap().to_owned();
    let back = saved["backLayers"][0]["material"].as_str().unwrap().to_owned();
    let coating = "lab:coating";
    saved["materials"][coating] = json!({"id": coating, "shiftOf": front, "dn": 0.03, "dk": 0.0005});
    let occupied = format!("__envOffset:{front}:1");
    saved["materials"][&occupied] = json!({"id": occupied, "shiftOf": "TiO2", "dn": 0.1});
    let options = json!({"from": 430, "to": 690, "step": 65, "angles": [0, 40]});
    let spectrum = |raw: &Value| {
        super::super::optics::call("spectrum", &[raw.clone(), options.clone()], &catalogs).unwrap()
    };
    for (replacement, dn, dk) in [(front.as_str(), 0.02, 0.001), (coating, 0.05, 0.0015)] {
        let configured = invoke("addEnvironment", &[saved.clone(), json!({
            "materialSwaps": {"builtin:SiO2": replacement}, "thicknessFactors": {"SiO2": 0.8},
            "incidentMedium": front,
        })]).unwrap();
        let env = &configured["environments"][1];
        let selected = materialize(&configured, env, "spectrum", &catalogs).unwrap();
        let result = spectrum(&selected);
        for (id, record) in configured["materials"].as_object().unwrap() {
            assert_eq!(selected["materials"][id], *record);
        }
        let base = parse_design(&configured, &catalogs).unwrap();
        let candidates = project_materials(&configured, env, &base, &[front.clone(), back.clone()]);
        assert_eq!(selected["frontLayers"][0]["material"], candidates[0].0);
        assert_eq!(selected["backLayers"][0]["material"], candidates[1].0);
        assert_eq!((candidates[0].1, candidates[1].1), (0.8, 0.8));

        let mut reference = configured.clone();
        reference["incidentMedium"] = json!(front);
        reference["materials"]["ref:front"] = json!({"shiftOf": "SiO2", "dn": dn + 0.02, "dk": dk + 0.001});
        reference["materials"]["ref:back"] = json!({"shiftOf": "SiO2", "dn": dn - 0.01, "dk": dk + 0.002});
        reference["frontLayers"] = json!([
            {"material": "ref:front", "thickness": 96}, {"material": replacement, "thickness": 40}
        ]);
        reference["backLayers"] = json!([{"material": "ref:back", "thickness": 64}]);
        let expected = spectrum(&reference);
        assert_eq!(result["evalMode"], "total");
        for angle in ["0", "40"] {
            for channel in ["R", "T", "A"] {
                let values = expected["angles"][angle][channel].as_array().unwrap();
                for (index, value) in values.iter().enumerate() {
                    close(result["angles"][angle][channel][index].as_f64().unwrap(), value.as_f64().unwrap());
                }
            }
        }
    }
}
