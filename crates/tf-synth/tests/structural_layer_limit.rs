use serde_json::Value;
use tf_design::Design;
use tf_merit::Operand;
use tf_refine::Method;
use tf_synth::{Stop, StructuralObserver, StructuralRow, StructuralSettings, run_structural_with};

#[derive(Default)]
struct LayerCounts(Vec<usize>);

impl StructuralObserver for LayerCounts {
    fn row(&mut self, row: &StructuralRow) {
        self.0
            .push(row.layers.iter().filter(|l| l.locked != Some(true)).count());
    }
}

#[test]
fn broadband_structural_search_keeps_every_recorded_recipe_within_its_limit() {
    let fixtures: Value = serde_json::from_str(include_str!("data/benchmark.json")).unwrap();
    let case = fixtures["synth"]
        .as_array()
        .unwrap()
        .iter()
        .find(|case| case["name"] == "ge-bbar")
        .unwrap();
    let design = Design::from_json(&case["start"].to_string()).unwrap();
    let rows: Vec<_> = case["ops"]
        .as_array()
        .unwrap()
        .iter()
        .map(Operand::from_value)
        .collect();
    let pool: Vec<String> = serde_json::from_value(case["pool"].clone()).unwrap();

    // TFStudio 2.1.0 and the pinned JS evaluator test the current count before a split.
    // A seed-7 run can consequently return five free layers at a cap of four, or seven at six.
    // These reference values came from JS 7c9762f with over-cap proposals removed before ranking.
    let cases: &[(usize, usize, &[usize], f64)] = &[
        (4, 2, &[2, 3, 4], 0.016942865652806338),
        (6, 3, &[2, 3, 5, 5], 0.016258439792223932),
    ];
    for &(max_layers, max_iterations, history, merit) in cases {
        let settings = StructuralSettings {
            seed: 7,
            threads: 1,
            target_merit: 0.0,
            method: Method::ConjugateGradient,
            refine_iterations: 5,
            max_layers,
            max_iterations,
            ..StructuralSettings::default()
        };
        let mut seen = LayerCounts::default();
        let run = run_structural_with(&design, &rows, &pool, &settings, Stop::never(), &mut seen)
            .unwrap();
        let best = run.best.unwrap();
        assert_eq!(seen.0, history);
        assert!(seen.0.iter().all(|&count| count <= max_layers));
        assert_eq!(Some(&best.layers), history.last());
        assert!(
            (best.merit - merit).abs() < 1e-10,
            "MF {} for cap {max_layers}",
            best.merit
        );
    }
}
