//! A needle optimization of a design against its merit function, as the command that runs it
//! asks for it and gets it. These types cross into TypeScript: `npm run types` writes their
//! definitions to `app/src/backend/types/`.

use crate::error::AppError;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::Arc;
use tf_design::{Design, Layer};
use tf_materials::Catalogs;
use tf_merit::Operand;
use tf_refine::Method;
use tf_synth::{Generation, NeedleSettings, run_needle};
use ts_rs::TS;

/// What the needle optimization is asked to do.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct NeedleRequest {
    /// The design as the interface holds it, in the shape of a design file. Its merit function
    /// rows are the ones the run scores.
    #[ts(type = "unknown")]
    pub design: Value,
    /// The ids of the materials a needle may be made of.
    pub pool: Vec<String>,
    /// The most layers a side may grow to.
    pub max_layers: u32,
    /// The merit at which the run stops.
    pub target_merit: f64,
    /// The thickness step that probes each position, nm.
    pub delta_nm: f64,
    /// The thinnest a needle goes in, and the thinnest any layer may get, nm.
    pub min_thickness_nm: f64,
    /// The refinement iterations after each insertion.
    pub refine_iterations: u32,
    /// The method that refines the stack after each insertion: `dls`, `newton`, `trust-region`,
    /// `newton-cg`, `sqp` or `cg`.
    pub inner_method: String,
    /// How many batches of candidates a cycle refines: `fast` (1), `balanced` (2) or `thorough`
    /// (all).
    pub candidate_search: String,
    /// How weak a candidate may be, beside the strongest, and still be tried: `off`, `light`,
    /// `medium` or `aggressive`.
    pub sensitivity: String,
    /// How many candidates are refined as one batch; the answer depends on it.
    pub batch_size: u32,
}

impl NeedleRequest {
    /// The design of the request, read as a design file is, resolving the materials its ids name
    /// against catalogs as well.
    pub fn design(&self, catalogs: Option<Arc<Catalogs>>) -> Result<Design, AppError> {
        let mut design = Design::from_json(&self.design.to_string())?;
        design.catalogs = catalogs;
        Ok(design)
    }
}

/// One layer of a design the run reports.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct SynthLayer {
    pub id: Option<String>,
    pub material: String,
    pub thickness_nm: f64,
    pub locked: bool,
}

/// One accepted generation of the run.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct GenerationView {
    pub number: u32,
    pub merit: Option<f64>,
    pub optical_merit: Option<f64>,
    /// The change of the merit from the best so far.
    pub d_merit: Option<f64>,
    /// The first generation after a thin-start restart, which can read worse than the one
    /// before it.
    pub rescued: bool,
    /// The closing row of a final winner no accepted generation shows.
    pub closing: bool,
    /// `front` or `back`.
    pub side: String,
    pub layer_count: u32,
    /// The total thickness of both coatings, nm.
    pub total_nm: f64,
    /// The material of the needle that made the generation.
    pub inserted: Option<String>,
    pub front_layers: Vec<SynthLayer>,
    pub back_layers: Vec<SynthLayer>,
}

/// What a needle optimization came to. A merit that is not a finite number is null.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct NeedleView {
    /// Why the run ended: `maxLayers`, `needleOptimal` or `target`.
    pub end: String,
    pub merit: Option<f64>,
    pub optical_merit: Option<f64>,
    pub generations: Vec<GenerationView>,
    /// The layers of the design the run ends on, none where it ended with nothing grown.
    pub front_layers: Option<Vec<SynthLayer>>,
    pub back_layers: Option<Vec<SynthLayer>>,
}

pub(crate) fn finite(value: f64) -> Option<f64> {
    value.is_finite().then_some(value)
}

pub(crate) fn layers_of(layers: &[Layer]) -> Vec<SynthLayer> {
    layers
        .iter()
        .map(|l| SynthLayer {
            id: l.id.clone(),
            material: l.material.clone().unwrap_or_default(),
            thickness_nm: l.thickness_nm(),
            locked: l.locked == Some(true),
        })
        .collect()
}

pub(crate) fn count(value: usize) -> u32 {
    u32::try_from(value).unwrap_or(u32::MAX)
}

pub(crate) fn generation_of(g: &Generation) -> GenerationView {
    GenerationView {
        number: count(g.number),
        merit: finite(g.merit),
        optical_merit: g.optical_merit.and_then(finite),
        d_merit: g.d_merit.and_then(finite),
        rescued: g.rescued,
        closing: g.closing,
        side: match g.side {
            tf_design::Side::Front => "front",
            tf_design::Side::Back => "back",
        }
        .to_string(),
        layer_count: count(g.layer_count),
        total_nm: g.total_nm,
        inserted: g.inserted.clone(),
        front_layers: layers_of(&g.front_layers),
        back_layers: layers_of(&g.back_layers),
    }
}

/// The batches of candidates a search mode refines, and the floor a sensitivity mode culls under.
pub(crate) fn search_of(name: &str) -> Result<usize, AppError> {
    match name {
        "fast" => Ok(1),
        "balanced" => Ok(2),
        "thorough" => Ok(usize::MAX),
        other => Err(AppError::BadSetting {
            name: "candidateSearch".into(),
            value: other.into(),
        }),
    }
}

pub(crate) fn sensitivity_of(name: &str) -> Result<f64, AppError> {
    match name {
        "off" => Ok(0.0),
        "light" => Ok(0.01),
        "medium" => Ok(0.05),
        "aggressive" => Ok(0.15),
        other => Err(AppError::BadSetting {
            name: "sensitivity".into(),
            value: other.into(),
        }),
    }
}

/// The method that refines between insertions: the ones a synthesis offers.
pub(crate) fn inner_method_of(name: &str) -> Result<Method, AppError> {
    match Method::from_name(name) {
        Some(method) if !method.is_stochastic() => Ok(method),
        _ => Err(AppError::BadSetting {
            name: "innerMethod".into(),
            value: name.into(),
        }),
    }
}

impl NeedleView {
    /// Grows `design` against the merit function rows it holds, and reports the run and the
    /// layers it ends on. The design is not changed.
    pub fn compute(design: &Design, request: &NeedleRequest) -> Result<NeedleView, AppError> {
        let rows = Operand::rows_of(design);
        if rows.is_empty() {
            return Err(AppError::NoMeritFunction);
        }
        let settings = NeedleSettings {
            max_layers: request.max_layers as usize,
            target_merit: request.target_merit,
            delta_nm: request.delta_nm,
            d_min_nm: request.min_thickness_nm,
            refine_iterations: request.refine_iterations as usize,
            inner_method: inner_method_of(&request.inner_method)?,
            max_batches: search_of(&request.candidate_search)?,
            batch_size: request.batch_size as usize,
            threads: request.batch_size as usize,
            sensitivity_floor: sensitivity_of(&request.sensitivity)?,
            ..NeedleSettings::default()
        };
        let out = run_needle(design, &rows, &request.pool, &settings)?;
        Ok(NeedleView {
            end: out.end.name().to_string(),
            merit: out.merit.and_then(finite),
            optical_merit: out.optical_merit.and_then(finite),
            generations: out.generations.iter().map(generation_of).collect(),
            front_layers: out.design.as_ref().map(|d| layers_of(&d.front_layers)),
            back_layers: out.design.as_ref().map(|d| layers_of(&d.back_layers)),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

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

    fn request() -> NeedleRequest {
        NeedleRequest {
            design: serde_json::to_value(design_with_rows()).unwrap(),
            pool: vec!["builtin:MgF2".into(), "builtin:TiO2".into()],
            max_layers: 3,
            target_merit: 1e-6,
            delta_nm: 0.5,
            min_thickness_nm: 1.0,
            refine_iterations: 12,
            inner_method: "trust-region".into(),
            candidate_search: "balanced".into(),
            sensitivity: "off".into(),
            batch_size: 3,
        }
    }

    #[test]
    fn a_run_grows_the_film_and_leaves_the_design_as_it_was() {
        let design = design_with_rows();
        let view = NeedleView::compute(&design, &request()).unwrap();
        assert_eq!(view.end, "maxLayers");
        let front = view
            .front_layers
            .as_ref()
            .expect("the layers the run ends on");
        assert!(front.len() > 1);
        assert!(!view.generations.is_empty());
        let last = view.generations.last().unwrap();
        assert_eq!(last.layer_count as usize, front.len());
        assert!(view.merit.unwrap() < 5e-3, "{:?}", view.merit);
        assert_eq!(design.front_layers.len(), 1);
    }

    #[test]
    fn the_design_comes_from_the_request_as_a_design_file_is_read() {
        let design = request().design(None).unwrap();
        assert_eq!(design.front_layers.len(), 1);
        assert_eq!(Operand::rows_of(&design).len(), 1);
        let mut bad = request();
        bad.design = json!(["not", "a", "design"]);
        assert!(bad.design(None).is_err());
    }

    #[test]
    fn a_setting_nobody_knows_is_named() {
        let design = design_with_rows();
        let mut bad = request();
        bad.sensitivity = "huge".into();
        let error = NeedleView::compute(&design, &bad).unwrap_err().to_string();
        assert_eq!(error, "huge is not a value the setting sensitivity takes.");
        let mut bad = request();
        bad.inner_method = "de".into();
        let error = NeedleView::compute(&design, &bad).unwrap_err().to_string();
        assert_eq!(error, "de is not a value the setting innerMethod takes.");
        let mut bad = request();
        bad.candidate_search = "slow".into();
        let error = NeedleView::compute(&design, &bad).unwrap_err().to_string();
        assert_eq!(
            error,
            "slow is not a value the setting candidateSearch takes."
        );
    }

    #[test]
    fn a_design_without_rows_has_nothing_to_grow_against() {
        let error = NeedleView::compute(&Design::new("bare"), &request()).unwrap_err();
        assert!(matches!(error, AppError::NoMeritFunction));
    }
}
