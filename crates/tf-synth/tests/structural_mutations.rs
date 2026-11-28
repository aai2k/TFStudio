//! The structural mutations against what the JavaScript app does, `tools/reference/structural.mjs`:
//! the same seeded stream run through the same calls must give the same layers, ids and accept
//! rolls, so every draw is made in the same order. Thicknesses are compared exactly: the
//! arithmetic is the same operations in the same order.

use serde::Deserialize;
use std::collections::BTreeMap;
use tf_design::Layer;
use tf_refine::Rng;
use tf_synth::{
    Mutation, MutationContext, basin_kick, deep_temperature, metropolis_accept, pick_accepted_move,
    propose_mutation, temperature_at,
};

#[derive(Deserialize)]
struct File {
    stacks: BTreeMap<String, Vec<Layer>>,
    contexts: BTreeMap<String, Context>,
    cases: Vec<Case>,
    schedule: Vec<Schedule>,
    deep: Vec<Deep>,
}

#[derive(Deserialize)]
struct Context {
    pool: Vec<String>,
    #[serde(rename = "dMin")]
    d_min: f64,
    #[serde(rename = "dMax")]
    d_max: Option<f64>,
    #[serde(rename = "addMaxNm")]
    add_max_nm: f64,
    #[serde(rename = "jitterPct")]
    jitter: f64,
    kinds: Vec<String>,
}

#[derive(Deserialize)]
struct Case {
    stack: String,
    context: String,
    seed: u32,
    steps: Vec<Step>,
    next: f64,
}

#[derive(Deserialize)]
struct Step {
    op: String,
    layers: Option<Vec<Layer>>,
    kind: Option<String>,
    inserted: Option<String>,
    old: Option<f64>,
    merits: Option<Vec<f64>>,
    temperature: Option<f64>,
    index: Option<i64>,
    new: Option<f64>,
    accepted: Option<bool>,
}

#[derive(Deserialize)]
struct Schedule {
    fraction: f64,
    start: f64,
    end: f64,
    value: f64,
}

#[derive(Deserialize)]
struct Deep {
    cycle: usize,
    period: usize,
    start: f64,
    end: f64,
    value: f64,
}

fn reference() -> File {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/data/structural_mutations.json");
    serde_json::from_str(&std::fs::read_to_string(path).expect("the recorded mutations"))
        .expect("the file reads")
}

/// A layer as the JavaScript app keeps it: id, material, thickness and lock.
fn plain(layers: &[Layer]) -> Vec<(Option<String>, Option<String>, f64, bool)> {
    layers
        .iter()
        .map(|l| {
            (
                l.id.clone(),
                l.material.clone(),
                l.thickness_nm(),
                l.locked == Some(true),
            )
        })
        .collect()
}

fn mutation_kinds(names: &[String]) -> Vec<Mutation> {
    names
        .iter()
        .map(|n| Mutation::from_name(n).expect("a mutation name"))
        .collect()
}

#[test]
fn the_mutations_and_the_accept_rolls_are_the_javascript_apps() {
    let file = reference();
    let mut proposals = 0;
    let mut rolls = 0;
    for case in &file.cases {
        let label = format!("{} / {} / seed {}", case.stack, case.context, case.seed);
        let recorded = &file.contexts[&case.context];
        let kinds = mutation_kinds(&recorded.kinds);
        let context = MutationContext {
            pool: &recorded.pool,
            d_min_nm: recorded.d_min,
            d_max_nm: recorded.d_max.unwrap_or(f64::INFINITY),
            add_max_nm: recorded.add_max_nm,
            jitter: recorded.jitter,
            kinds: &kinds,
        };
        let mut rng = Rng::new(case.seed);
        let mut work = file.stacks[&case.stack].clone();
        for (number, step) in case.steps.iter().enumerate() {
            let at = format!("{label}, step {number} ({})", step.op);
            match step.op.as_str() {
                "propose" => {
                    let got = propose_mutation(&work, &context, &mut rng);
                    match (&got, &step.layers) {
                        (Some(got), Some(want)) => {
                            assert_eq!(plain(&got.layers), plain(want), "{at}: layers");
                            assert_eq!(Some(got.kind.name()), step.kind.as_deref(), "{at}: kind");
                            assert_eq!(got.inserted, step.inserted, "{at}: inserted material");
                            work = got.layers.clone();
                        }
                        (None, None) => {}
                        _ => panic!("{at}: one of the two has a proposal and the other none"),
                    }
                    proposals += 1;
                }
                "kick" => {
                    let got = basin_kick(&work, &context, &mut rng);
                    assert_eq!(
                        plain(&got),
                        plain(step.layers.as_ref().unwrap()),
                        "{at}: layers"
                    );
                    proposals += 1;
                }
                "pick" => {
                    let got = pick_accepted_move(
                        step.old.unwrap(),
                        step.merits.as_ref().unwrap(),
                        step.temperature.unwrap(),
                        &mut rng,
                    );
                    assert_eq!(
                        got.map_or(-1, |i| i as i64),
                        step.index.unwrap(),
                        "{at}: the move taken"
                    );
                    rolls += 1;
                }
                "metropolis" => {
                    let got = metropolis_accept(
                        step.old.unwrap(),
                        step.new.unwrap_or(f64::NAN),
                        step.temperature.unwrap(),
                        &mut rng,
                    );
                    assert_eq!(Some(got), step.accepted, "{at}: accepted");
                    rolls += 1;
                }
                other => panic!("{at}: unknown call {other}"),
            }
        }
        assert_eq!(
            rng.uniform(),
            case.next,
            "{label}: the stream after the calls"
        );
    }
    println!(
        "{} cases, {proposals} proposals, {rolls} accept rolls",
        file.cases.len()
    );
    assert!(proposals > 700 && rolls > 700);
}

#[test]
fn the_temperature_schedules_are_the_javascript_apps() {
    let file = reference();
    for point in &file.schedule {
        let got = temperature_at(point.fraction, point.start, point.end);
        assert!(
            (got - point.value).abs() <= 1e-15 * point.value.max(1e-300),
            "fraction {}",
            point.fraction
        );
    }
    for point in &file.deep {
        let got = deep_temperature(point.cycle, point.period, point.start, point.end);
        assert!(
            (got - point.value).abs() <= 1e-15 * point.value.max(1e-300),
            "cycle {}",
            point.cycle
        );
    }
}
