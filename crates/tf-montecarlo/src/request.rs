//! What a run is asked for, read once from the JSON a window sends: the design, the wavelength
//! grid, the settings of the errors, and on a design with environments each environment as the
//! window has built it.
//!
//! An environment arrives as the design it sees (`design`, the design's own coating before any
//! error) with the factor each layer is thickened by there (`frontFactors`, `backFactors`, null
//! where nothing scales the layer). A trial's layer is then `factor * (d + dd)` thick and made of
//! the material the environment gives it. Environment 1 is the design itself and carries neither.

use crate::error::MonteCarloError;
use crate::sampling::Distribution;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::Arc;
use tf_design::Design;
use tf_materials::Catalogs;
use tf_optics::{EvalMode, wavelength_grid_up_to};

/// The id of environment 1.
pub const BASE_ENVIRONMENT: &str = "base";

/// The most points a grid may hold.
const MAX_POINTS: usize = 100_000;

/// The largest seed: seeds are 32-bit integers from 1 up, since 0 names the stream of 1.
const MAX_SEED: f64 = 4_294_967_295.0;

/// 'front', 'back' or 'total'; anything else is the front.
pub fn eval_mode(name: &str) -> EvalMode {
    match name {
        "back" => EvalMode::Back,
        "total" => EvalMode::Total,
        _ => EvalMode::Front,
    }
}

fn number(value: Option<&Value>) -> Option<f64> {
    value.and_then(Value::as_f64)
}

/// A requested maximum number of workers, or automatic selection for null.
pub fn thread_limit(value: &Value) -> Result<Option<usize>, MonteCarloError> {
    if value.is_null() {
        return Ok(None);
    }
    value
        .as_f64()
        .filter(|&n| n.fract() == 0.0 && (1.0..=f64::from(u32::MAX)).contains(&n))
        .map(|n| Some(n as usize))
        .ok_or_else(|| {
            MonteCarloError::Request(
                "Threads must be a positive whole number up to 2^32 - 1.".into(),
            )
        })
}

/// The wavelengths, angle and polarization of the curve a run follows.
#[derive(Clone, Debug)]
pub struct Params {
    pub lambda_start_nm: f64,
    pub lambda_end_nm: f64,
    pub lambda_step_nm: f64,
    /// Angle of incidence, degrees from the normal.
    pub theta_deg: f64,
    /// 's', 'p' or anything else for natural light, as the window names it.
    pub polarization: String,
}

impl Params {
    pub fn from_json(value: Option<&Value>) -> Params {
        let value = value.unwrap_or(&Value::Null);
        Params {
            lambda_start_nm: number(value.get("lambdaStart")).unwrap_or(400.0),
            lambda_end_nm: number(value.get("lambdaEnd")).unwrap_or(800.0),
            lambda_step_nm: number(value.get("lambdaStep")).unwrap_or(5.0),
            theta_deg: number(value.get("theta")).unwrap_or(0.0),
            polarization: value
                .get("polarization")
                .and_then(Value::as_str)
                .unwrap_or("avg")
                .to_string(),
        }
    }

    /// The wavelengths of the grid, nm.
    pub fn grid(&self) -> Result<Vec<f64>, MonteCarloError> {
        wavelength_grid_up_to(
            self.lambda_start_nm,
            self.lambda_end_nm,
            self.lambda_step_nm,
            MAX_POINTS,
        )
        .map_err(|e| MonteCarloError::Request(e.to_string()))
    }
}

/// The settings of a run.
#[derive(Clone, Debug)]
pub struct Options {
    /// 'T', 'R' or 'A'.
    pub quantity: char,
    pub eval_mode: EvalMode,
    pub eval_mode_name: String,
    pub trials: usize,
    /// Maximum trial workers. None chooses the desktop default or one browser worker.
    pub threads: Option<usize>,
    /// The corridor is the mean plus and minus this many standard deviations.
    pub corridor_sigma: f64,
    /// Thickness error: an absolute part in nm and a part in percent of the layer's thickness.
    pub rms_abs_nm: f64,
    pub rms_rel_pct: f64,
    /// Absolute errors of Re(n) and Im(n).
    pub rms_re_n: f64,
    pub rms_im_n: f64,
    pub distribution_name: String,
    pub distribution: Distribution,
    pub keep_optical_thickness: bool,
    pub per_material_errors: bool,
    pub seed: Option<u32>,
    pub evaluate_spec: bool,
    pub qualifiers: Vec<Value>,
    pub record_trials: bool,
    /// Retain draws for both coatings so a recorded trial can be evaluated on either side.
    pub retain_all_sides: bool,
    /// Draw trials and judge their specifications without evaluating any spectral spreads.
    pub samples_only: bool,
}

impl Options {
    fn from_json(value: &Value, design: &Design) -> Result<Options, MonteCarloError> {
        let text = |key: &str| value.get(key).and_then(Value::as_str);
        let flag = |key: &str| value.get(key).and_then(Value::as_bool).unwrap_or(false);
        let eval_mode_name = text("evalMode").unwrap_or("front").to_string();
        let distribution_name = text("distribution").unwrap_or("gaussian").to_string();
        let qualifiers = value
            .get("qualifiers")
            .or_else(|| design.other.get("qualifiers"))
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        Ok(Options {
            quantity: text("char").and_then(|c| c.chars().next()).unwrap_or('R'),
            eval_mode: eval_mode(&eval_mode_name),
            eval_mode_name,
            trials: number(value.get("nTrials")).map_or(20, |n| n.floor().max(1.0) as usize),
            threads: thread_limit(&value["threads"])?,
            corridor_sigma: number(value.get("corridorSigma")).unwrap_or(1.0),
            rms_abs_nm: number(value.get("rmsAbsNm")).unwrap_or(0.0),
            rms_rel_pct: number(value.get("rmsRelPct")).unwrap_or(1.0),
            rms_re_n: number(value.get("rmsReN")).unwrap_or(0.0),
            rms_im_n: number(value.get("rmsImN")).unwrap_or(0.0),
            distribution: Distribution::parse(&distribution_name),
            distribution_name,
            keep_optical_thickness: flag("keepOpticalThickness"),
            per_material_errors: flag("perMaterialErrors"),
            seed: number(value.get("seed"))
                .map(f64::floor)
                .filter(|s| (1.0..=MAX_SEED).contains(s))
                .map(|s| s as u32),
            evaluate_spec: flag("evaluateSpec"),
            qualifiers,
            record_trials: flag("recordTrials"),
            retain_all_sides: flag("retainAllSides"),
            samples_only: flag("samplesOnly"),
        })
    }
}

/// An environment as a run uses it: how it is named, the mode it is scored in and what it makes
/// of the design's coating. `seen` is none for environment 1.
#[derive(Clone, Debug)]
pub struct Environment {
    pub id: String,
    pub number: usize,
    pub name: Option<String>,
    pub eval_mode: EvalMode,
    pub seen: Option<Seen>,
}

/// The design an environment other than the first computes, before any error, and the factor
/// each layer of each coating is thickened by in it.
#[derive(Clone, Debug)]
pub struct Seen {
    pub design: Design,
    pub front_factors: Vec<Option<f64>>,
    pub back_factors: Vec<Option<f64>>,
}

impl Environment {
    /// The id, number and name of the environment as the result lists it.
    pub fn listing(&self) -> Value {
        serde_json::json!({ "id": self.id, "number": self.number, "name": self.name })
    }
}

/// The environments of a run: those whose spread is computed, those each trial is judged in, and
/// which of them judge each check of the specification.
#[derive(Clone, Debug)]
pub struct Environments {
    pub spreads: Vec<Arc<Environment>>,
    pub judged: Vec<Arc<Environment>>,
    /// For each check, the ids of the environments it is judged in.
    pub qualifier_environments: Vec<Vec<String>>,
}

/// A run: what it is asked for.
#[derive(Clone, Debug)]
pub struct Request {
    pub design: Design,
    pub params: Params,
    pub options: Options,
    /// None on a design without environments.
    pub environments: Option<Environments>,
}

fn parse_design(raw: &Value, catalogs: &Option<Arc<Catalogs>>) -> Result<Design, MonteCarloError> {
    let mut design =
        Design::from_json(&raw.to_string()).map_err(|e| MonteCarloError::Request(e.to_string()))?;
    design.catalogs = catalogs.clone();
    Ok(design)
}

fn factors(value: Option<&Value>) -> Vec<Option<f64>> {
    value
        .and_then(Value::as_array)
        .map(|list| list.iter().map(Value::as_f64).collect())
        .unwrap_or_default()
}

impl Environment {
    /// Reads `{ id, number, name, evalMode, design, frontFactors, backFactors }`; an environment
    /// with no `design` is environment 1.
    ///
    /// # Errors
    /// An environment with no id, or a design that cannot be read.
    pub fn from_json(
        value: &Value,
        catalogs: &Option<Arc<Catalogs>>,
    ) -> Result<Environment, MonteCarloError> {
        let id = value
            .get("id")
            .and_then(Value::as_str)
            .ok_or_else(|| MonteCarloError::Request("An environment has no id.".into()))?;
        let seen = match value.get("design").filter(|d| !d.is_null()) {
            Some(design) => Some(Seen {
                design: parse_design(design, catalogs)?,
                front_factors: factors(value.get("frontFactors")),
                back_factors: factors(value.get("backFactors")),
            }),
            None => None,
        };
        Ok(Environment {
            id: id.to_string(),
            number: value.get("number").and_then(Value::as_u64).unwrap_or(1) as usize,
            name: value
                .get("name")
                .and_then(Value::as_str)
                .map(str::to_string),
            eval_mode: eval_mode(
                value
                    .get("evalMode")
                    .and_then(Value::as_str)
                    .unwrap_or("front"),
            ),
            seen,
        })
    }
}

fn parse_environments(
    value: &Value,
    catalogs: &Option<Arc<Catalogs>>,
) -> Result<Environments, MonteCarloError> {
    let mut by_id: HashMap<String, Arc<Environment>> = HashMap::new();
    for entry in value
        .get("list")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default()
    {
        let environment = Environment::from_json(entry, catalogs)?;
        by_id.insert(environment.id.clone(), Arc::new(environment));
    }
    let named = |key: &str| -> Result<Vec<Arc<Environment>>, MonteCarloError> {
        value
            .get(key)
            .and_then(Value::as_array)
            .map(Vec::as_slice)
            .unwrap_or_default()
            .iter()
            .filter_map(Value::as_str)
            .map(|id| {
                by_id.get(id).cloned().ok_or_else(|| {
                    MonteCarloError::Request(format!("This design has no environment {id}."))
                })
            })
            .collect()
    };
    let qualifier_environments = value
        .get("qualifierEnvironments")
        .and_then(Value::as_array)
        .map(|lists| {
            lists
                .iter()
                .map(|ids| {
                    ids.as_array()
                        .map(|l| {
                            l.iter()
                                .filter_map(Value::as_str)
                                .map(str::to_string)
                                .collect()
                        })
                        .unwrap_or_default()
                })
                .collect()
        })
        .unwrap_or_default();
    Ok(Environments {
        spreads: named("spreads")?,
        judged: named("judged")?,
        qualifier_environments,
    })
}

impl Request {
    /// Reads `payload`: `{ design, params, options, environments }`, the materials resolved
    /// against `catalogs`.
    ///
    /// # Errors
    /// A payload without a design, or a design or environment that cannot be read.
    pub fn from_json(
        payload: &Value,
        catalogs: Option<Arc<Catalogs>>,
    ) -> Result<Request, MonteCarloError> {
        let raw = payload
            .get("design")
            .ok_or_else(|| MonteCarloError::Request("The payload has no design.".into()))?;
        let design = parse_design(raw, &catalogs)?;
        let options = Options::from_json(payload.get("options").unwrap_or(&Value::Null), &design)?;
        let environments = match payload.get("environments").filter(|e| !e.is_null()) {
            Some(value) => Some(parse_environments(value, &catalogs)?),
            None => None,
        };
        Ok(Request {
            design,
            params: Params::from_json(payload.get("params")),
            options,
            environments,
        })
    }
}
