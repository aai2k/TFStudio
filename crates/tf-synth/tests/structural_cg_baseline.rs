use serde_json::json;
use tf_design::{Design, Layer};
use tf_merit::Operand;
use tf_refine::Method;
use tf_synth::{Stop, StructuralObserver, StructuralRow, StructuralSettings, run_structural_with};

#[derive(Default)]
struct Baseline(Option<StructuralRow>);

impl StructuralObserver for Baseline {
    fn row(&mut self, row: &StructuralRow) {
        if row.kind == "baseline" {
            self.0 = Some(row.clone());
        }
    }
}

#[test]
fn structural_cg_baseline_matches_the_long_scan_in_javascript() {
    let high = ("builtin:TiO2", 54.6376359331482);
    let low = ("builtin:SiO2", 94.18383085873734);
    let layers = [high, low, high, low, high, low, high];
    let mut design = Design::new("(HL)^3 H");
    design.front_layers = layers
        .map(|(material, thickness)| Layer::new(material, thickness))
        .into();
    let rows = [Operand::from_value(&json!({
        "id": "r", "type": "RAV", "enabled": true, "lambdaStart": 450, "lambdaEnd": 650,
        "aoi": 0, "pol": "avg", "target": 0, "weight": 1
    }))];
    let pool = ["TiO2".into(), "SiO2".into()];
    let settings = StructuralSettings {
        seed: 7,
        threads: 1,
        method: Method::ConjugateGradient,
        refine_iterations: 5,
        max_iterations: 1,
        ..StructuralSettings::default()
    };
    let mut observer = Baseline::default();
    run_structural_with(
        &design,
        &rows,
        &pool,
        &settings,
        Stop::never(),
        &mut observer,
    )
    .expect("the Structural run succeeds");
    let baseline = observer
        .0
        .expect("the baseline is reported before mutation");

    // Pinned JavaScript 7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9, Structural with
    // seed 7, one worker, and five CG steps. Absolute tolerances allow floating-point
    // differences between the native and WASM optical kernels.
    let expected_merit = 0.3886918936083825;
    let expected_nm = [
        639.761232261341,
        522.0974249360936,
        998.1953097271831,
        636.7142036294575,
        977.1583422045094,
        480.7690247312464,
        394.8328029730946,
    ];
    assert!(
        (baseline.merit - expected_merit).abs() < 1e-12,
        "baseline merit {} differs from {expected_merit}",
        baseline.merit,
    );
    assert_eq!(baseline.layers.len(), expected_nm.len());
    for (i, layer) in baseline.layers.iter().enumerate() {
        assert_eq!(layer.material.as_deref(), Some(layers[i].0));
        let actual_nm = layer.thickness_nm();
        let expected_nm = expected_nm[i];
        assert!(
            (actual_nm - expected_nm).abs() < 1e-9,
            "layer {i} thickness {actual_nm} nm differs from {expected_nm} nm",
        );
    }
}
