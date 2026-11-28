//! A gradual evolution run on a design against its merit function, as the command that runs it
//! asks for it and gets it. These types cross into TypeScript: `npm run types` writes their
//! definitions to `app/src/backend/types/`.

use crate::error::AppError;
use crate::synthesis_view::{SynthLayer, inner_method_of, layers_of, search_of, sensitivity_of};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::Arc;
use tf_design::{Design, Side};
use tf_materials::Catalogs;
use tf_merit::Operand;
use tf_synth::{GeRow, GeSettings, run_gradual_evolution};
use ts_rs::TS;

/// What the gradual evolution is asked to do.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct GradualRequest {
    /// The design as the interface holds it, in the shape of a design file. Its merit function
    /// rows are the ones the run scores.
    #[ts(type = "unknown")]
    pub design: Value,
    /// The ids of the materials a needle may be made of.
    pub pool: Vec<String>,
    /// The most layers a side may hold; at the limit the run frees a layer rather than stopping.
    pub max_layers: u32,
    /// How many forced steps and freed layers the run may take in all.
    pub max_steps: u32,
    /// The merit at which the run stops.
    pub target_merit: f64,
    /// The thinnest a layer goes in, and the floor every layer is held at, nm.
    pub min_thickness_nm: f64,
    /// The refinement iterations after each insertion.
    pub refine_iterations: u32,
    /// The method that refines the stack between steps: `dls`, `newton`, `trust-region`,
    /// `newton-cg`, `sqp` or `cg`.
    pub inner_method: String,
    /// How many batches of candidates a step refines: `fast` (1), `balanced` (2) or `thorough`
    /// (all).
    pub candidate_search: String,
    /// How weak a candidate may be, beside the strongest, and still be tried: `off`, `light`,
    /// `medium` or `aggressive`.
    pub sensitivity: String,
    /// How many candidates are refined as one batch; the answer depends on it.
    pub batch_size: u32,
    /// Whether the starting design keeps its bulk: it is scored and not refined, and each step is
    /// refined gently.
    pub preserve_bulk: bool,
    /// Whether the best design is consolidated at the end, and how much the merit may rise, as a
    /// share of it, when that takes a layer out.
    pub consolidate: bool,
    pub consolidate_tolerance: f64,
}

/// One row of the history of a run.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct GradualRow {
    /// Names the row, so that a row told again replaces the same one.
    pub id: u32,
    pub number: u32,
    /// `baseline`, `needle`, `refine`, `ge` (a forced step) or `clean`.
    pub kind: String,
    pub merit: Option<f64>,
    pub optical_merit: Option<f64>,
    /// The change of the merit from the best so far.
    pub d_merit: Option<f64>,
    /// `front` or `back`.
    pub side: String,
    pub layer_count: u32,
    /// The total thickness of both coatings, nm.
    pub total_nm: f64,
    /// The material of the needle that made the row.
    pub inserted: Option<String>,
    pub front_layers: Vec<SynthLayer>,
    pub back_layers: Vec<SynthLayer>,
}

/// What a gradual evolution came to. A merit that is not a finite number is null.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct GradualView {
    /// Why the run ended: `target`, `maxGeCycles` or `stuck`.
    pub end: String,
    pub merit: Option<f64>,
    /// The forced steps and freed layers the run took.
    pub steps: u32,
    pub rows: Vec<GradualRow>,
    /// The layers of the design the run ends on.
    pub front_layers: Vec<SynthLayer>,
    pub back_layers: Vec<SynthLayer>,
}

fn count(value: usize) -> u32 {
    u32::try_from(value).unwrap_or(u32::MAX)
}

pub(crate) fn row_of(row: &GeRow) -> GradualRow {
    GradualRow {
        id: count(row.id),
        number: count(row.number),
        kind: row.kind.name().to_string(),
        merit: row.merit.is_finite().then_some(row.merit),
        optical_merit: row.optical_merit.filter(|m| m.is_finite()),
        d_merit: row.d_merit.filter(|m| m.is_finite()),
        side: match row.side {
            Side::Front => "front",
            Side::Back => "back",
        }
        .to_string(),
        layer_count: count(row.layer_count),
        total_nm: row.total_nm,
        inserted: row.inserted.clone(),
        front_layers: layers_of(&row.front_layers),
        back_layers: layers_of(&row.back_layers),
    }
}

impl GradualRequest {
    /// The design of the request, read as a design file is, resolving the materials its ids name
    /// against `catalogs` as well.
    pub fn design(&self, catalogs: Option<Arc<Catalogs>>) -> Result<Design, AppError> {
        let mut design = Design::from_json(&self.design.to_string())?;
        design.catalogs = catalogs;
        Ok(design)
    }
}

impl GradualView {
    /// Evolves `design` against the merit function rows it holds, and reports the run and the
    /// layers it ends on. The design is not changed.
    pub fn compute(design: &Design, request: &GradualRequest) -> Result<GradualView, AppError> {
        let rows = Operand::rows_of(design);
        if rows.is_empty() {
            return Err(AppError::NoMeritFunction);
        }
        let settings = GeSettings {
            max_layers: request.max_layers as usize,
            max_steps: request.max_steps as usize,
            target_merit: request.target_merit,
            refine_iterations: request.refine_iterations as usize,
            d_min_nm: request.min_thickness_nm,
            inner_method: inner_method_of(&request.inner_method)?,
            max_batches: search_of(&request.candidate_search)?,
            batch_size: request.batch_size as usize,
            threads: request.batch_size as usize,
            sensitivity_floor: sensitivity_of(&request.sensitivity)?,
            preserve_bulk: request.preserve_bulk,
            consolidate: request.consolidate,
            consolidate_tolerance: request.consolidate_tolerance,
            ..GeSettings::default()
        };
        let out = run_gradual_evolution(design, &rows, &request.pool, &settings)?;
        Ok(GradualView {
            end: out.end.name().to_string(),
            merit: out.merit.is_finite().then_some(out.merit),
            steps: count(out.steps),
            rows: out.rows.iter().map(row_of).collect(),
            front_layers: layers_of(&out.design.front_layers),
            back_layers: layers_of(&out.design.back_layers),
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
        design.front_layers = vec![Layer::new("builtin:MgF2", 100.0)];
        design.other.insert(
            "meritOperands".into(),
            json!([{
                "id": "r", "type": "RAV", "enabled": true, "lambdaStart": 450, "lambdaEnd": 650,
                "aoi": 0, "pol": "avg", "target": 0, "weight": 1
            }]),
        );
        design
    }

    fn request() -> GradualRequest {
        GradualRequest {
            design: serde_json::to_value(design_with_rows()).unwrap(),
            pool: vec!["builtin:MgF2".into(), "builtin:TiO2".into()],
            max_layers: 3,
            max_steps: 1,
            target_merit: 1e-6,
            min_thickness_nm: 10.0,
            refine_iterations: 10,
            inner_method: "cg".into(),
            candidate_search: "fast".into(),
            sensitivity: "off".into(),
            batch_size: 3,
            preserve_bulk: false,
            consolidate: true,
            consolidate_tolerance: 0.05,
        }
    }

    #[test]
    fn a_run_reports_its_rows_and_the_layers_it_ends_on() {
        let design = design_with_rows();
        let view = GradualView::compute(&design, &request()).unwrap();
        assert!(["target", "maxGeCycles", "stuck"].contains(&view.end.as_str()));
        assert_eq!(view.rows[0].kind, "baseline");
        assert!(view.rows.windows(2).all(|w| w[0].number < w[1].number));
        assert!(!view.front_layers.is_empty());
        assert!(view.merit.unwrap() <= view.rows[0].merit.unwrap());
        assert_eq!(design.front_layers.len(), 1);
    }

    #[test]
    fn a_setting_nobody_knows_is_named() {
        let design = design_with_rows();
        let mut bad = request();
        bad.candidate_search = "slow".into();
        let error = GradualView::compute(&design, &bad).unwrap_err().to_string();
        assert_eq!(
            error,
            "slow is not a value the setting candidateSearch takes."
        );
    }

    #[test]
    fn a_design_without_rows_has_nothing_to_evolve_against() {
        let error = GradualView::compute(&Design::new("bare"), &request()).unwrap_err();
        assert!(matches!(error, AppError::NoMeritFunction));
    }
}
