use serde::Deserialize;
use serde_json::Value;
use tf_design::Design;
use tf_merit::Operand;
use tf_synth::{NeedleEnd, NeedleSettings, run_needle};

#[derive(Deserialize)]
struct Case {
    name: String,
    start: Value,
    ops: Vec<Value>,
    pool: Vec<String>,
}

fn case(name: &str) -> Case {
    #[derive(Deserialize)]
    struct Inputs {
        synth: Vec<Case>,
    }
    let inputs: Inputs = serde_json::from_str(include_str!("data/benchmark.json")).unwrap();
    inputs
        .synth
        .into_iter()
        .find(|run| run.name == name)
        .unwrap()
}

#[test]
fn needle_keeps_the_last_generation_that_fits_the_limit() {
    let run = case("needle-otf4");
    let design = Design::from_json(&run.start.to_string()).unwrap();
    let rows = run
        .ops
        .iter()
        .map(|row| {
            let mut band = row.clone();
            band["type"] = Value::from("TAV");
            band["flag"] = Value::from(-0.5);
            Operand::from_value(&band)
        })
        .collect::<Vec<_>>();
    let run_with_limit = |max_layers| {
        let settings = NeedleSettings {
            max_layers,
            target_merit: 0.0,
            refine_iterations: 24,
            batch_size: 1,
            threads: 1,
            ..NeedleSettings::default()
        };
        run_needle(&design, &rows, &run.pool, &settings).unwrap()
    };

    let tight = run_with_limit(20);
    let allowed = run_with_limit(21);
    assert_eq!(tight.end, NeedleEnd::MaxLayers);
    assert_eq!(allowed.end, NeedleEnd::MaxLayers);
    assert_eq!(tight.generations.len(), 9);
    assert_eq!(allowed.generations.len(), 10);
    let previous = &allowed.generations[8];
    assert_eq!(tight.merit, Some(previous.merit));
    let kept = tight.design.unwrap().front_layers;
    assert_eq!(kept.len(), 19);
    assert!(
        kept.iter()
            .zip(&previous.front_layers)
            .all(|(kept, previous)| {
                kept.material == previous.material && kept.thickness_nm() == previous.thickness_nm()
            })
    );
    assert_eq!(allowed.design.unwrap().front_layers.len(), 21);
    assert!(
        tight
            .generations
            .iter()
            .all(|generation| generation.layer_count <= 20)
    );
}

#[test]
fn needle_can_use_the_last_place_with_a_gap_insertion() {
    let run = case("ge-bbar");
    let mut design = Design::from_json(&run.start.to_string()).unwrap();
    design.front_layers.clear();
    let settings = NeedleSettings {
        max_layers: 1,
        target_merit: 0.0,
        refine_iterations: 10,
        threads: 1,
        ..NeedleSettings::default()
    };
    let rows: Vec<_> = run.ops.iter().map(Operand::from_value).collect();
    let outcome = run_needle(&design, &rows, &run.pool, &settings).unwrap();
    assert_eq!(outcome.end, NeedleEnd::MaxLayers);
    assert_eq!(outcome.design.unwrap().front_layers.len(), 1);
}
