use crate::SynthError;
use crate::hooks::Stop;
use tf_design::Design;
use tf_merit::Operand;
use tf_refine::{Engine, EnvironmentGroup, Options, score_in_environments};

/// Builds the environment stacks of a candidate from its current recipe and operand list.
/// The stacks' row indices refer to the supplied list. A synthesis may select or resample rows
/// between calls. Return no stacks when no enabled environment has a row to evaluate.
pub type CandidateEnvironments<'a> =
    dyn Fn(&Design, &[Operand]) -> Result<Vec<EnvironmentGroup>, SynthError> + Sync + 'a;

/// Scores and refines candidate recipes on a shared set of environmental conditions.
#[derive(Clone, Copy)]
pub struct CandidateMerit<'a> {
    environments: &'a CandidateEnvironments<'a>,
}

impl<'a> CandidateMerit<'a> {
    pub fn new(environments: &'a CandidateEnvironments<'a>) -> Self {
        Self { environments }
    }

    pub(crate) fn groups(
        &self,
        candidate: &Design,
        rows: &[Operand],
        stop: Stop<'_>,
    ) -> Result<Vec<EnvironmentGroup>, SynthError> {
        if stop.requested() {
            return Err(SynthError::Stopped);
        }
        let groups = (self.environments)(candidate, rows)?;
        if stop.requested() {
            return Err(SynthError::Stopped);
        }
        if groups.is_empty() {
            return Err(SynthError::NoRows);
        }
        Ok(groups)
    }

    pub(crate) fn base_rows(
        &self,
        candidate: &Design,
        rows: &[Operand],
        stop: Stop<'_>,
    ) -> Result<Option<Vec<Operand>>, SynthError> {
        let groups = self.groups(candidate, rows, stop)?;
        let mut counted = groups.iter().filter(|group| group.has_weighted_rows(rows));
        Ok(match (counted.next(), counted.next()) {
            (Some(base), None) if base.base => Some(base.select_rows(rows)),
            _ => None,
        })
    }

    /// MF and OMF on the supplied grid, at the candidate's current thicknesses.
    pub fn score(
        &self,
        candidate: &Design,
        rows: &[Operand],
        stop: Stop<'_>,
    ) -> Result<(f64, f64), SynthError> {
        let groups = self.groups(candidate, rows, stop)?;
        Ok(score_in_environments(candidate, rows, groups)?)
    }

    /// An engine over the recipe's variables. The caller runs it with its usual Stop and
    /// progress checks and applies the result to the recipe.
    pub fn engine(
        &self,
        candidate: &Design,
        rows: &[Operand],
        options: Options,
        stop: Stop<'_>,
    ) -> Result<Engine, SynthError> {
        let groups = self.groups(candidate, rows, stop)?;
        Ok(Engine::new_in_environments(
            candidate, rows, groups, options,
        )?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        Candidate, NeedleEnd, NeedleEnvironments, NeedleSettings, Place, Scan, Silent,
        run_needle_in_environments, run_needle_with,
    };
    use serde_json::json;
    use std::sync::atomic::AtomicBool;
    use tf_design::{Layer, Side};
    use tf_merit::{NeedleScanSpec, NeedleSite};
    use tf_refine::Method;

    fn recipe() -> Design {
        let mut recipe = Design::new("Environments");
        recipe.front_layers = [24.0, 32.0, 110.0, 92.0]
            .into_iter()
            .enumerate()
            .map(|(i, thickness)| {
                let material = if i % 2 == 0 { "TiO2" } else { "SiO2" };
                let mut layer = Layer::new(material, thickness);
                layer.locked = Some(i == 2);
                layer
            })
            .collect();
        recipe
    }

    fn rows() -> Vec<Operand> {
        json!([
            {"id": "r480", "type": "R", "enabled": true, "lambdaStart": 480, "aoi": 0, "target": 0, "weight": 1},
            {"id": "r560", "type": "R", "enabled": true, "lambdaStart": 560, "aoi": 20, "target": 0.02, "weight": 2},
            {"id": "wet", "type": "T", "enabled": true, "lambdaStart": 520, "aoi": 0, "target": 0.99, "weight": 4},
            {"id": "base", "type": "R", "enabled": true, "lambdaStart": 600, "aoi": 0, "target": 0, "weight": 1},
            {"id": "edge", "type": "MNT", "enabled": true, "lambdaStart": 1, "lambdaEnd": 5, "target": 18, "weight": 1},
        ]).as_array().unwrap().iter().map(Operand::from_value).collect()
    }

    fn deposits(recipe: &Design, rows: &[Operand]) -> Result<Vec<EnvironmentGroup>, SynthError> {
        let selected = |id: &str| {
            rows.iter()
                .enumerate()
                .filter_map(|(i, row)| {
                    (row.id == id || matches!(row.id.as_str(), "r480" | "r560")).then_some(i)
                })
                .collect()
        };
        let ones = vec![1.0; recipe.front_layers.len()];
        let mut wet = recipe.clone();
        wet.incident_medium = Some("H2O".into());
        wet.substrate.material = "Al2O3".into();
        let mut edge = recipe.clone();
        let mut factors = Vec::new();
        for layer in &mut edge.front_layers {
            let factor = if layer.material.as_deref() == Some("SiO2") {
                layer.material = Some("MgF2".into());
                1.2
            } else {
                0.9
            };
            layer.thickness_nm = Some(layer.thickness_nm() * factor);
            factors.push(factor);
        }
        Ok(vec![
            EnvironmentGroup {
                design: recipe.clone(),
                rows: selected("base"),
                factors: ones.clone(),
                base: true,
            },
            EnvironmentGroup {
                design: wet,
                rows: selected("wet"),
                factors: ones,
                base: false,
            },
            EnvironmentGroup {
                design: edge,
                rows: selected("edge"),
                factors,
                base: false,
            },
        ])
    }

    fn close(actual: f64, expected: f64, tolerance: f64) {
        assert!(
            (actual - expected).abs() < tolerance,
            "{actual} vs {expected}"
        );
    }

    #[test]
    fn insertion_and_refinement_match_the_pinned_grouped_synthesis_merit() {
        // designMerits and DLSOptimizer at 7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9.
        let objective = CandidateMerit::new(&deposits);
        let rows = rows();
        let stop = Stop::never();
        let mut candidate = recipe();
        let (original, _) = objective.score(&candidate, &rows, stop).unwrap();
        close(original, 0.17916950219116068, 1e-11);
        candidate.front_layers.insert(0, Layer::new("SiO2", 14.0));
        let (inserted, inserted_optical) = objective.score(&candidate, &rows, stop).unwrap();
        close(inserted, 0.44678690397887166, 1e-11);
        close(inserted_optical, 0.19904405936130232, 1e-11);

        let optical_rows = &rows[..4];
        let mut engine = objective
            .engine(&candidate, optical_rows, Options::default(), stop)
            .unwrap();
        for _ in 0..8 {
            engine.step().unwrap();
        }
        let answer = engine.design(&candidate);
        let (refined, refined_optical) = objective.score(&answer, optical_rows, stop).unwrap();
        close(refined, 0.017470305833118493, 1e-11);
        close(refined_optical, refined, 1e-11);
        for (layer, expected) in answer.front_layers.iter().zip([
            1.0,
            2.2697012143502517,
            76.7724893018513,
            110.0,
            180.70504442525376,
        ]) {
            close(layer.thickness_nm(), expected, 1e-7);
        }
        assert_eq!(answer.front_layers[0].material.as_deref(), Some("SiO2"));
        assert_eq!(answer.front_layers[3].locked, Some(true));
    }

    #[test]
    fn no_environment_refuses_a_synthesis_but_monitor_rows_have_zero_merit() {
        let recipe = recipe();
        let only_off = CandidateMerit::new(&|_, _| Ok(Vec::new()));
        let rows = rows();
        assert!(matches!(
            only_off.score(&recipe, &rows, Stop::never()),
            Err(SynthError::NoRows)
        ));
        let stop = AtomicBool::new(true);
        assert!(matches!(
            only_off.score(&recipe, &rows, Stop::when(&stop)),
            Err(SynthError::Stopped)
        ));

        let mut rows = rows.clone();
        for row in &mut rows {
            row.weight = 0.0;
        }
        let objective = CandidateMerit::new(&deposits);
        assert_eq!(
            objective.score(&recipe, &rows, Stop::never()).unwrap(),
            (0.0, 0.0)
        );
    }

    #[test]
    fn a_grouped_needle_uses_the_pinned_scan_and_scores_its_answer() {
        // One TiO2 trial from the analytic scan of this recipe at 7c9762f, followed by
        // synthesize(needle) with one thread and smart seeding switched off.
        let profile = |_: &Design, _: &[Operand], spec: &NeedleScanSpec, step, _: Stop<'_>| {
            let site = NeedleSite::Inside {
                layer: 3,
                fraction: 6,
            };
            assert!(
                spec.descriptors
                    .iter()
                    .any(|descriptor| descriptor.site == site)
            );
            let gradient = -0.011025276170707383;
            Ok(Scan {
                merit: 0.17916950219116068,
                candidates: vec![Candidate {
                    side: spec.side,
                    material: spec.candidates[0].clone(),
                    site: Place::Inside {
                        layer: 3,
                        fraction: spec.fractions[6],
                    },
                    gradient,
                    d_merit: gradient * step,
                }],
            })
        };
        let merit = CandidateMerit::new(&deposits);
        let recipe = recipe();
        let rows = rows();
        let pool = ["TiO2".to_string()];
        let settings = NeedleSettings {
            max_layers: 6,
            target_merit: f64::INFINITY,
            threads: 1,
            batch_size: 1,
            refine_iterations: 12,
            sensitivity_floor: 0.0,
            inner_method: Method::DampedLeastSquares,
            ..NeedleSettings::default()
        };
        let outcome = run_needle_in_environments(
            &recipe,
            &rows[..4],
            &pool,
            &settings,
            NeedleEnvironments {
                merit,
                profile: &profile,
            },
            Stop::never(),
            &mut Silent,
        )
        .unwrap();
        assert_eq!(outcome.end, NeedleEnd::Target);
        let design = outcome.design.unwrap();
        let (mf, omf) = merit.score(&design, &rows[..4], Stop::never()).unwrap();
        close(outcome.merit.unwrap(), mf, 1e-11);
        close(outcome.optical_merit.unwrap(), omf, 1e-11);
        close(mf, 0.006877705202286829, 1e-10);
        assert_eq!(design.front_layers.len(), 6);
        assert_eq!(design.front_layers[2].thickness_nm(), 110.0);
        assert_eq!(outcome.generations[0].side, Side::Front);
    }

    #[test]
    fn needle_on_base_alone_reuses_the_recipe_scan() {
        let recipe = recipe();
        let rows = rows();
        let pool = ["TiO2".to_string()];
        let settings = NeedleSettings {
            max_layers: 5,
            target_merit: f64::INFINITY,
            threads: 1,
            batch_size: 1,
            ..NeedleSettings::default()
        };
        let base_only = |recipe: &Design, rows: &[Operand]| {
            let mut groups = deposits(recipe, rows)?;
            groups.truncate(1);
            Ok(groups)
        };
        let merit = CandidateMerit::new(&base_only);
        let profile = |_: &Design, _: &[Operand], _: &NeedleScanSpec, _: f64, _: Stop<'_>| {
            panic!("base-only refinement must use the recipe scan")
        };
        let grouped = run_needle_in_environments(
            &recipe,
            &rows[..4],
            &pool,
            &settings,
            NeedleEnvironments {
                merit,
                profile: &profile,
            },
            Stop::never(),
            &mut Silent,
        )
        .unwrap();
        let base_rows = [rows[0].clone(), rows[1].clone(), rows[3].clone()];
        let plain = run_needle_with(
            &recipe,
            &base_rows,
            &pool,
            &settings,
            Stop::never(),
            &mut Silent,
        )
        .unwrap();
        assert_eq!(
            (grouped.end, grouped.merit, grouped.optical_merit),
            (plain.end, plain.merit, plain.optical_merit)
        );
    }
}
