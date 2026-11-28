use serde_json::json;

use super::{Arc, Catalogs, Value, call};

fn invoke(name: &str, args: &[Value]) -> Value {
    call(name, args, &Arc::new(Catalogs::default())).unwrap()
}

#[test]
fn front_formula_and_seeded_kicks_match_the_javascript_api() {
    let base = invoke(
        "newDesign",
        &[json!({ "name": "Parity", "referenceWavelength": 500 })],
    );
    let front = invoke(
        "stackFromFormula",
        &[
            base,
            json!({ "formula": "(HL)^2 0.5M", "symbols": { "M": "SiO2" } }),
        ],
    );
    let kicked = invoke(
        "perturb",
        &[front.clone(), json!({ "seed": 19, "percent": 4 })],
    );
    let layers = front["frontLayers"].as_array().unwrap();
    let expected = [
        ("SiO2", 41.23068387569119),
        ("builtin:SiO2", 84.29641629562214),
        ("builtin:TiO2", 48.60054549337069),
        ("builtin:SiO2", 87.2372644103153),
        ("builtin:TiO2", 50.68492949361801),
    ];
    assert_eq!(kicked["seed"], 19);
    assert_eq!(layers.len(), expected.len());
    for (i, (material, thickness)) in expected.into_iter().enumerate() {
        assert_eq!(layers[i]["material"], material);
        assert!(
            (kicked["design"]["frontLayers"][i]["thickness"]
                .as_f64()
                .unwrap()
                - thickness)
                .abs()
                < 1e-8
        );
    }
}

#[test]
fn cleaner_reports_back_layer_numbers_before_cleanup() {
    let base = invoke("newDesign", &[json!({ "referenceWavelength": 500 })]);
    let back = invoke(
        "stackFromFormula",
        &[base, json!({ "side": "back", "formula": "L 0.02H 2L" })],
    );
    let cleaned = invoke("cleanDesign", &[back, json!({ "side": "back" })]);
    assert_eq!(cleaned["layersBefore"], json!({"front": 0, "back": 3}));
    assert_eq!(cleaned["layersAfter"], json!({"front": 0, "back": 1}));
    assert_eq!(cleaned["operations"][0]["number"], 2);
    assert_eq!(cleaned["operations"][0]["kind"], "remove");
    assert_eq!(cleaned["operations"][1]["number"], 3);
    assert_eq!(cleaned["operations"][1]["mergedInto"], 1);
    let thickness = cleaned["design"]["backLayers"][0]["thickness"]
        .as_f64()
        .unwrap();
    assert!((thickness - 258.1502854754402).abs() < 1e-8);
}
