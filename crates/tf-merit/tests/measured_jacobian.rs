use serde_json::json;
use tf_design::{Design, Layer};
use tf_merit::{Context, Differences, Operand, evaluate_in, fd_jacobian, jacobian, residuals};

#[test]
fn measured_residuals_follow_their_pointwise_thickness_derivatives() {
    let mut design = Design::new("Measurement");
    design.front_layers = vec![
        Layer::new("builtin:TiO2", 52.0),
        Layer::new("builtin:SiO2", 83.0),
    ];
    let context = Context::new(&design).unwrap();
    let rows = json!([
        { "type": "MCURVE", "id": "t", "enabled": true, "quantity": "TDB", "weight": 2,
          "aoi": 35, "pol": "s", "levelFree": true,
          "sampleLambdas": [450, 510, 620, 700], "sampleTargets": [-1, -0.75, -0.95, -0.5] },
        { "type": "MCURVE", "id": "delta", "enabled": true, "quantity": "DEL", "weight": 3,
          "aoi": 63, "side": "front", "deltaConvention": "azzam",
          "sampleLambdas": [470, 550, 680], "sampleTargets": [25, 33, 41] },
        { "type": "PPEF", "id": "peak", "enabled": true, "refId": "t", "weight": 2, "target": 0 },
        { "type": "PPEF", "id": "loose", "enabled": true, "refId": "t", "weight": 2, "target": 100 },
        { "type": "OPVA", "id": "rms", "enabled": true, "refId": "t", "weight": 1, "target": 0 }
    ]);
    let operands: Vec<_> = rows
        .as_array()
        .unwrap()
        .iter()
        .map(Operand::from_value)
        .collect();
    let evaluation = evaluate_in(&context, &operands);
    let residuals = residuals(&operands, &evaluation).unwrap();
    assert_eq!(residuals.len(), 10);
    assert_eq!(residuals[8], 0.0);
    let free = [0, 1];
    let analytic = jacobian(&context, &operands, &evaluation, &free)
        .unwrap()
        .unwrap();
    let numeric = fd_jacobian(
        &context,
        &operands,
        &free,
        residuals.len(),
        &Differences {
            step_nm: 1e-4,
            ..Default::default()
        },
    )
    .unwrap();
    for (r, (got, want)) in analytic.iter().zip(numeric).enumerate() {
        for (column, (&actual, expected)) in got.iter().zip(want).enumerate() {
            assert!(
                (actual - expected).abs() < 2e-7,
                "row {r}, layer {column}: {actual} vs {expected}"
            );
        }
    }
}

#[test]
fn peak_to_peak_can_read_saved_expanded_points() {
    let context = Context::new(&Design::new("Measurement")).unwrap();
    let peak = json!({"type": "PPEF", "enabled": true, "refId": "curve", "target": 0, "weight": 1});
    let block = json!({"type": "MCURVE", "id": "curve", "enabled": true, "quantity": "TDB",
        "sampleLambdas": [470, 570], "sampleTargets": [-1, -0.5], "aoi": 30});
    let reference = evaluate_in(
        &context,
        &[Operand::from_value(&block), Operand::from_value(&peak)],
    );
    let mut expanded = vec![Operand::from_value(&peak)];
    for (index, (wavelength, target)) in [(470, -1.0), (570, -0.5)].into_iter().enumerate() {
        expanded.push(Operand::from_value(
            &json!({ "type": "TDB", "id": format!("point-{index}"),
            "enabled": true, "measuredCurveBlockId": "curve", "lambdaStart": wavelength,
            "lambdaEnd": wavelength, "target": target, "aoi": 30 }),
        ));
    }
    assert_eq!(
        evaluate_in(&context, &expanded).values[0],
        reference.values[1]
    );
    expanded[1].enabled = false;
    assert!(
        evaluate_in(&context, &expanded).errors[0]
            .as_ref()
            .unwrap()
            .to_string()
            .contains("switched off")
    );
}
