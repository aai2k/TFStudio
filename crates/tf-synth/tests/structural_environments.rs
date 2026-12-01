use serde_json::json;
use tf_design::{Design, Layer, Side};
use tf_merit::{NeedleScanSpec, NeedleSite, Operand};
use tf_refine::{EnvironmentGroup, Method};
use tf_synth::{
    Candidate, CandidateMerit, Mutation, NeedleEnvironments, Place, Scan, Stop, StructuralEnd,
    StructuralObserver, StructuralRow, StructuralSettings, SynthError,
    run_structural_in_environments, run_structural_with,
};

fn fixture() -> (Design, Vec<Operand>, Vec<String>) {
    let mut recipe = Design::new("Environments");
    recipe.front_layers = [
        ("TiO2", 24.0),
        ("SiO2", 32.0),
        ("TiO2", 110.0),
        ("SiO2", 92.0),
    ]
    .map(|(material, nm)| Layer::new(material, nm))
    .into();
    let rows = [
        json!({"id":"r480","type":"R","enabled":true,"lambdaStart":480,"aoi":0,"target":0,"weight":1}),
        json!({"id":"r560","type":"R","enabled":true,"lambdaStart":560,"aoi":20,"target":0,"weight":2}),
        json!({"id":"r640","type":"R","enabled":true,"lambdaStart":640,"aoi":0,"target":0,"weight":1}),
        json!({"id":"t520","type":"T","enabled":true,"lambdaStart":520,"aoi":0,"target":0.99,"weight":1,"env":"env2"}),
        json!({"id":"math","type":"OPVA","enabled":true,"refId":"t520","target":1,"weight":1}),
        json!({"id":"r600","type":"R","enabled":true,"lambdaStart":600,"aoi":0,"target":0,"weight":1,"env":"base"}),
    ].iter().map(Operand::from_value).collect();
    (
        recipe,
        rows,
        ["TiO2", "SiO2", "MgF2"].map(String::from).into(),
    )
}

fn deposits(recipe: &Design, rows: &[Operand]) -> Result<Vec<EnvironmentGroup>, SynthError> {
    let selected = |id: &str| {
        rows.iter()
            .enumerate()
            .filter_map(|(i, row)| {
                let everywhere = matches!(row.id.as_str(), "r480" | "r560" | "r640");
                let here = match id {
                    "base" => row.id == "r600",
                    "env2" => matches!(row.id.as_str(), "t520" | "math"),
                    _ => false,
                };
                (everywhere || here).then_some(i)
            })
            .collect()
    };
    let ones = vec![1.0; recipe.front_layers.len()];
    let mut wet = recipe.clone();
    wet.incident_medium = Some("H2O".into());
    wet.substrate.material = "Al2O3".into();
    let mut edge = recipe.clone();
    let factors = edge
        .front_layers
        .iter_mut()
        .map(|layer| match layer.material.as_deref() {
            Some("TiO2") => {
                layer.thickness_nm = Some(0.9 * layer.thickness_nm());
                0.9
            }
            Some("SiO2") => {
                layer.material = Some("MgF2".into());
                1.0
            }
            _ => 1.0,
        })
        .collect();
    Ok(vec![
        EnvironmentGroup {
            design: recipe.clone(),
            rows: selected("base"),
            factors: ones.clone(),
            base: true,
        },
        EnvironmentGroup {
            design: wet,
            rows: selected("env2"),
            factors: ones,
            base: false,
        },
        EnvironmentGroup {
            design: edge,
            rows: selected("env3"),
            factors,
            base: false,
        },
    ])
}

#[derive(Default)]
struct History(Vec<StructuralRow>);

impl StructuralObserver for History {
    fn row(&mut self, row: &StructuralRow) {
        self.0.push(row.clone());
    }
}

fn settings(refine_iterations: usize) -> StructuralSettings {
    StructuralSettings {
        method: Method::ConjugateGradient,
        seed: 11,
        threads: 1,
        max_iterations: 1,
        refine_iterations,
        ..StructuralSettings::default()
    }
}

fn close(actual: f64, expected: f64, tolerance: f64) {
    assert!(
        (actual - expected).abs() < tolerance,
        "{actual} vs {expected}"
    );
}

#[test]
fn structural_refines_and_places_a_needle_in_recipe_order_across_environments() {
    // The first Structural split in tests/environment_synthesis.mjs's three-environment
    // recipe at 7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9. One worker and one generation
    // isolate placement. The second case also gives each design five CG steps.
    for (iterations, baseline, gradient, expected, needle_nm) in [
        (
            0,
            0.17086202483552237,
            -0.009510966221059182,
            0.08512223405636905,
            13.911975986902917,
        ),
        (
            5,
            0.06542167470921507,
            -0.0071321149264309885,
            0.008653899934655486,
            14.337218130438721,
        ),
    ] {
        let profile = |recipe: &Design, _: &[Operand], spec: &NeedleScanSpec, step, _: Stop<'_>| {
            assert_eq!(recipe.front_layers.len(), 4);
            assert_eq!(spec.side, Side::Front);
            let candidate = spec
                .descriptors
                .iter()
                .find(|d| {
                    d.site
                        == NeedleSite::Inside {
                            layer: 3,
                            fraction: 7,
                        }
                        && spec.candidates[d.candidate] == "TiO2"
                })
                .expect("the pinned split is a recipe site");
            Ok(Scan {
                merit: baseline,
                candidates: vec![Candidate {
                    side: spec.side,
                    site: Place::Inside {
                        layer: 3,
                        fraction: spec.fractions[7],
                    },
                    material: spec.candidates[candidate.candidate].clone(),
                    gradient,
                    d_merit: gradient * step,
                }],
            })
        };
        let (mut recipe, rows, pool) = fixture();
        let merit = CandidateMerit::new(&deposits);
        let mut history = History::default();
        let stop = Stop::never();
        let result = run_structural_in_environments(
            &recipe,
            &rows,
            &pool,
            &settings(iterations),
            NeedleEnvironments {
                merit,
                profile: &profile,
            },
            stop,
            &mut history,
        )
        .unwrap();
        assert_eq!(result.end, StructuralEnd::MaxIterations);
        assert_eq!(
            history
                .0
                .iter()
                .map(|row| row.kind.as_str())
                .collect::<Vec<_>>(),
            ["baseline", "split"]
        );
        close(history.0[0].merit, baseline, 1e-11);
        let best = result.best.unwrap();
        let materials: Vec<_> = best
            .front
            .iter()
            .map(|l| l.material.as_deref().unwrap())
            .collect();
        assert_eq!(materials, ["TiO2", "SiO2", "TiO2", "SiO2", "TiO2", "SiO2"]);
        close(best.front[4].thickness_nm(), needle_nm, 1e-8);
        close(best.merit, expected, 1e-11);
        recipe.front_layers = best.front;
        let (mf, omf) = merit.score(&recipe, &rows, stop).unwrap();
        assert_eq!(best.merit, mf);
        assert_eq!(best.optical_merit, Some(omf));
    }
}

#[test]
fn structural_skips_a_scanned_split_inside_a_locked_layer() {
    let (mut recipe, rows, pool) = fixture();
    for layer in &mut recipe.front_layers {
        layer.locked = Some(true);
    }
    let profile = |_: &Design, _: &[Operand], spec: &NeedleScanSpec, step, _: Stop<'_>| {
        let gradient = -0.009510966221059182;
        Ok(Scan {
            merit: 0.17086202483552237,
            candidates: vec![Candidate {
                side: spec.side,
                site: Place::Inside {
                    layer: 3,
                    fraction: spec.fractions[7],
                },
                material: "TiO2".into(),
                gradient,
                d_merit: gradient * step,
            }],
        })
    };
    let settings = StructuralSettings {
        kinds: vec![Mutation::Split],
        ..settings(0)
    };
    let answer = run_structural_in_environments(
        &recipe,
        &rows,
        &pool,
        &settings,
        NeedleEnvironments {
            merit: CandidateMerit::new(&deposits),
            profile: &profile,
        },
        Stop::never(),
        &mut History::default(),
    )
    .unwrap();
    assert_eq!(answer.end, StructuralEnd::NoMutation);
    assert_eq!(answer.best.unwrap().front, recipe.front_layers);
}

#[test]
fn structural_with_only_base_merit_runs_like_a_recipe_without_environments() {
    let (recipe, mut rows, pool) = fixture();
    rows[3].weight = 0.0;
    rows[4].weight = 0.0;
    let base_only = |recipe: &Design, rows: &[Operand]| {
        let mut groups = deposits(recipe, rows)?;
        groups.truncate(2);
        groups[1].rows = vec![3, 4];
        Ok(groups)
    };
    let base_rows = [
        rows[0].clone(),
        rows[1].clone(),
        rows[2].clone(),
        rows[5].clone(),
    ];
    let profile = |_: &Design, _: &[Operand], _: &NeedleScanSpec, _: f64, _: Stop<'_>| {
        panic!("the base-only objective uses the ordinary recipe profile")
    };
    let settings = settings(5);
    let mut grouped = History::default();
    let env = NeedleEnvironments {
        merit: CandidateMerit::new(&base_only),
        profile: &profile,
    };
    let answer = run_structural_in_environments(
        &recipe,
        &rows,
        &pool,
        &settings,
        env,
        Stop::never(),
        &mut grouped,
    )
    .unwrap();
    let mut plain = History::default();
    let reference = run_structural_with(
        &recipe,
        &base_rows,
        &pool,
        &settings,
        Stop::never(),
        &mut plain,
    )
    .unwrap();
    assert_eq!(reference.end, StructuralEnd::MaxIterations);
    assert_eq!(answer.end, reference.end);
    assert!(!plain.0.is_empty());
    assert_eq!(grouped.0.len(), plain.0.len());
    for (a, b) in grouped.0.iter().zip(&plain.0) {
        assert_eq!(
            (&a.kind, a.merit, a.optical_merit),
            (&b.kind, b.merit, b.optical_merit)
        );
        assert_eq!(a.layers.len(), b.layers.len());
        for (a, b) in a.layers.iter().zip(&b.layers) {
            assert_eq!(
                (&a.material, a.thickness_nm()),
                (&b.material, b.thickness_nm())
            );
        }
    }
}

#[test]
fn structural_without_any_enabled_environment_has_no_rows() {
    let (recipe, rows, pool) = fixture();
    let no_groups = |_: &Design, _: &[Operand]| Ok(Vec::new());
    let profile = |_: &Design, _: &[Operand], _: &NeedleScanSpec, _: f64, _: Stop<'_>| {
        panic!("a run with no enabled environments cannot scan")
    };
    let env = NeedleEnvironments {
        merit: CandidateMerit::new(&no_groups),
        profile: &profile,
    };
    let mut history = History::default();
    let answer = run_structural_in_environments(
        &recipe,
        &rows,
        &pool,
        &settings(5),
        env,
        Stop::never(),
        &mut history,
    );
    assert!(matches!(answer, Err(SynthError::NoRows)));
    assert!(history.0.is_empty());
}
