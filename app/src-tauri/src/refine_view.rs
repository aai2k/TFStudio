//! A refinement of the open design against its merit function, as the command that runs it
//! asks for it and gets it. These types cross into TypeScript: `npm run types` writes their
//! definitions to `app/src/backend/types/`.

use crate::error::AppError;
use crate::view::DesignView;
use serde::{Deserialize, Serialize};
use tf_design::Design;
use tf_merit::Operand;
use tf_refine::{Method, Options, RefineError, refine, refine_in_environments};
use ts_rs::TS;

/// What the refinement is asked to do.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct RefineRequest {
    /// How the thicknesses move: `dls` (damped least squares), `newton`, `trust-region`,
    /// `newton-cg`, `sqp`, `cg` (conjugate gradients), `de` (differential evolution) or `sa`
    /// (simulated annealing).
    pub method: String,
    /// The most steps the run takes; it ends earlier where it converges.
    pub max_iterations: u32,
    /// The seed of the random numbers of `de` and `sa`, which give the same run for the same
    /// seed; null takes one from the clock. The other methods ignore it.
    pub seed: Option<u32>,
    /// Whether the thicknesses it finds are written into the open design.
    pub apply: bool,
}

/// What a refinement came to. A merit that is not a finite number is null.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct RefineView {
    pub initial_merit: Option<f64>,
    pub merit: Option<f64>,
    pub iterations: u32,
    /// Why the run ended on its own: for `dls` and `trust-region` the test it met (`target`,
    /// `damping`, `reduction`, `step`, `stationary`, `radius`, `plateau` or `iterations`), for
    /// the other methods `converged`; null where it used up its steps.
    pub stopped_by: Option<String>,
    /// The seed of the random numbers of a `de` or `sa` run, null for the other methods.
    pub seed: Option<u32>,
    /// The merit before the first step and after each one.
    pub trajectory: Vec<Option<f64>>,
    /// The thicknesses of the layers the design's surface mode optimizes, in nm, at the best
    /// point.
    pub thicknesses_nm: Vec<f64>,
    /// The open design after the thicknesses were written into it, when they were.
    pub applied: Option<DesignView>,
}

fn finite(value: f64) -> Option<f64> {
    value.is_finite().then_some(value)
}

impl RefineView {
    /// Refines `design` against the merit function rows it holds. The design is not changed.
    pub fn compute(design: &Design, request: &RefineRequest) -> Result<RefineView, AppError> {
        let rows = Operand::rows_of(design);
        if rows.is_empty() {
            return Err(AppError::NoMeritFunction);
        }
        let method =
            Method::from_name(&request.method).ok_or_else(|| AppError::UnknownRefineMethod {
                name: request.method.clone(),
            })?;
        let options = Options {
            method,
            seed: request.seed,
            ..Options::default()
        };
        let iterations = request.max_iterations as usize;
        let grouped = design.other.get("environments").and_then(serde_json::Value::as_array)
            .is_some_and(|envs| envs.len() > 1);
        let run = if grouped {
            let groups = crate::automation::candidate_environments(design, &rows)
                .map_err(|error| RefineError::Settings(error.to_string()))?;
            refine_in_environments(design, &rows, groups, options, iterations)?
        } else {
            refine(design, &rows, options, iterations)?
        };
        let stopped_by = match run.stopped_by {
            Some(reason) => Some(reason.name().to_string()),
            None => run.converged.then(|| "converged".to_string()),
        };
        Ok(RefineView {
            initial_merit: finite(run.initial_merit),
            merit: finite(run.merit),
            iterations: u32::try_from(run.iterations).unwrap_or(u32::MAX),
            stopped_by,
            seed: run.seed,
            trajectory: run.trajectory.into_iter().map(finite).collect(),
            thicknesses_nm: run.thicknesses_nm,
            applied: None,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tf_design::Layer;

    fn design_with_rows() -> Design {
        let mut design = Design::new("antireflection");
        design.front_layers = vec![Layer::new("builtin:MgF2", 60.0)];
        design.other.insert(
            "meritOperands".into(),
            json!([{
                "id": "r", "type": "RAV", "enabled": true, "lambdaStart": 450, "lambdaEnd": 650,
                "aoi": 0, "pol": "avg", "target": 0, "weight": 1
            }]),
        );
        design
    }

    fn request(method: &str, max_iterations: u32) -> RefineRequest {
        RefineRequest {
            method: method.into(),
            max_iterations,
            seed: Some(7),
            apply: false,
        }
    }

    #[test]
    fn a_design_with_rows_is_refined_and_left_as_it_was() {
        let design = design_with_rows();
        let view = RefineView::compute(&design, &request("dls", 60)).unwrap();
        assert!(view.merit.unwrap() < view.initial_merit.unwrap());
        assert_eq!(view.trajectory.len(), view.iterations as usize + 1);
        assert_eq!(view.thicknesses_nm.len(), 1);
        assert!((90.0..110.0).contains(&view.thicknesses_nm[0]));
        assert!(view.stopped_by.is_some() && view.applied.is_none());
        assert_eq!(design.front_layers[0].thickness_nm(), 60.0);
    }

    #[test]
    fn every_method_lowers_the_merit_of_the_antireflection_film() {
        let design = design_with_rows();
        for method in Method::ALL.map(Method::name) {
            let view = RefineView::compute(&design, &request(method, 60)).unwrap();
            assert!(
                view.merit.unwrap() < view.initial_merit.unwrap(),
                "{method}"
            );
            let random = matches!(method, "de" | "sa");
            assert_eq!(view.seed.is_some(), random, "{method}");
        }
    }

    #[test]
    fn detailed_refinement_keeps_the_grouped_merit_trajectory() {
        let mut design = design_with_rows();
        design.other.insert("environments".into(), json!([
            {"id": "base"},
            {"id": "wet", "incidentMedium": "H2O", "thicknessFactors": {"MgF2": 0.8}},
        ]));
        let catalogs = std::sync::Arc::new(tf_materials::Catalogs::new());
        let merit = |design: &Design| crate::automation::call("merit", vec![json!(design)], &catalogs)
            .unwrap()["total"].as_f64().unwrap();
        let view = RefineView::compute(&design, &request("dls", 25)).unwrap();
        assert!((view.initial_merit.unwrap() - merit(&design)).abs() < 1e-12);
        assert_eq!(view.trajectory.len(), view.iterations as usize + 1);
        design.front_layers[0].thickness_nm = Some(view.thicknesses_nm[0]);
        assert!((view.merit.unwrap() - merit(&design)).abs() < 1e-12);
        assert!(view.merit.unwrap() < view.initial_merit.unwrap());
    }

    #[test]
    fn the_second_order_methods_find_the_quarter_wave_of_the_film() {
        // One MgF2 film reflects least over 450 to 650 nm near 550 / (4 * 1.38) = 100 nm. The
        // methods that step by a half wave or draw at random can land on the next minimum, at
        // three quarter waves.
        let design = design_with_rows();
        for method in ["newton", "trust-region", "newton-cg", "sqp"] {
            let view = RefineView::compute(&design, &request(method, 60)).unwrap();
            assert!(
                (90.0..110.0).contains(&view.thicknesses_nm[0]),
                "{method}: {}",
                view.thicknesses_nm[0]
            );
        }
    }

    #[test]
    fn a_seed_replays_a_random_method() {
        let design = design_with_rows();
        let a = RefineView::compute(&design, &request("de", 5)).unwrap();
        let b = RefineView::compute(&design, &request("de", 5)).unwrap();
        assert_eq!(
            (a.trajectory, a.thicknesses_nm),
            (b.trajectory, b.thicknesses_nm)
        );
        assert_eq!(a.seed, Some(7));
    }

    #[test]
    fn a_method_nobody_knows_is_named() {
        let error = RefineView::compute(&design_with_rows(), &request("lbfgs", 5))
            .unwrap_err()
            .to_string();
        assert_eq!(error, "There is no refinement method called lbfgs.");
    }

    #[test]
    fn a_design_without_rows_has_nothing_to_refine_against() {
        let error = RefineView::compute(&Design::new("bare"), &request("dls", 10)).unwrap_err();
        assert!(matches!(error, AppError::NoMeritFunction));
    }

    #[test]
    fn a_row_that_cannot_be_scored_is_named() {
        let mut design = design_with_rows();
        design.other.insert(
            "meritOperands".into(),
            json!([{ "id": "x", "type": "PSI", "enabled": true, "weight": 1 }]),
        );
        let error = RefineView::compute(&design, &request("dls", 10))
            .unwrap_err()
            .to_string();
        assert!(error.starts_with("row 1 PSI"), "{error}");
    }
}
