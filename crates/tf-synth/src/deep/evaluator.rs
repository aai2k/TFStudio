//! Merit, gradient and refinement of a deep synthesis run. The merit is the merit function of
//! `tf-merit`, scored on a context kept per material sequence; refinement is the refinement of the
//! lab's `refine_clean` and `refine_part` on the trust-region engine: steps up to an iteration
//! budget or a plateau, then, once the refinement has ended, the clean passes that merge what
//! refinement thinned away and refine again. A refinement goes on in parts, from the trust radius
//! the part before ended on.

use super::film::{Film, Stack, normalize};
use super::prep::{Item, Part};
use crate::error::SynthError;
use crate::{NeedleEnvironments, Stop};
use std::cell::RefCell;
use std::collections::{HashMap, VecDeque};
use std::rc::Rc;
use std::sync::Arc;
use tf_design::{Design, Layer, Side, mirror_layers};
use tf_merit::{
    Context, Differences, Operand, analytic_scan_available, evaluate_in, jacobian, merit_at,
    merit_gradient, operand_sample_lambdas,
};
use tf_refine::{Engine, Method, Options};

/// The wavelength a design with no reference wavelength is read at, nm.
pub const DEFAULT_REFERENCE_NM: f64 = 550.0;
/// Contexts kept for the merit and the gradient, one per material sequence.
pub const ENGINE_CACHE: usize = 16;
/// Passes of the clean-up that merges what a refinement thinned away.
pub const CLEAN_PASSES: usize = 1000;

/// How long a refinement goes on: the iterations it is given, the iterations over which its merit
/// must have gained, and the gain that counts, relative.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RefineOpts {
    pub max_iter: usize,
    pub plateau: usize,
    pub plateau_gain: f64,
}

impl RefineOpts {
    /// 60 iterations, a plateau of 6 iterations and a relative gain of 1e-4.
    pub const DEFAULT: RefineOpts = RefineOpts {
        max_iter: 60,
        plateau: 6,
        plateau_gain: 1e-4,
    };
}

/// What a run holds fixed: the rows, the pool, the limits and the design around the stack it grows.
pub struct SpecInput<'a> {
    /// The design with the definitions of the pool's materials in it.
    pub design: &'a Design,
    /// The rows the run fits: enabled, the thickness limits taken out, densified.
    pub rows: Vec<Operand>,
    pub pool: Vec<String>,
    /// The thinnest a layer may be, nm.
    pub floor_nm: f64,
    /// The thickest, nm.
    pub ceiling_nm: f64,
    pub max_layers: usize,
    pub refine: RefineOpts,
    pub target_mf: f64,
}

/// A run's fixed data, shared by every job of the run.
#[derive(Clone)]
pub struct Spec {
    pub rows: Vec<Operand>,
    pub pool: Vec<String>,
    pub floor: f64,
    pub ceiling: f64,
    pub max_layers: usize,
    pub refine: RefineOpts,
    pub target_mf: f64,
    pub side: Side,
    pub surface_mode: String,
    /// The wavelengths the rows are read at, sorted, nm.
    pub lambdas: Vec<f64>,
    pub lam_min: f64,
    pub lam_max: f64,
    /// The grid wavelength nearest the design's reference wavelength, nm.
    pub lam_ref: f64,
    /// The medium the light enters the active stack from.
    pub incident: String,
    /// Whether a needle scan has rows it differences, or does not run analytically at all.
    pub capped_scan: bool,
    base: Design,
    other: Vec<Layer>,
    n_ref: HashMap<String, f64>,
}

fn nearest(lambdas: &[f64], to: f64) -> f64 {
    let mut best = lambdas[0];
    for &lam in lambdas {
        if (lam - to).abs() < (best - to).abs() {
            best = lam;
        }
    }
    best
}

fn layer_of(id: String, film: &Film, locked: bool) -> Layer {
    Layer {
        id: Some(id),
        material: Some(film.material.clone()),
        thickness_nm: Some(film.thickness),
        locked: Some(locked),
        other: Default::default(),
    }
}

impl Spec {
    pub fn new(input: SpecInput<'_>) -> Result<Spec, SynthError> {
        let SpecInput {
            design,
            rows,
            pool,
            floor_nm,
            ceiling_nm,
            max_layers,
            refine,
            target_mf,
        } = input;
        let surface_mode = design.surface_mode().to_string();
        let side = if surface_mode == "back_only" {
            Side::Back
        } else {
            Side::Front
        };
        let other: Vec<Layer> = match (surface_mode.as_str(), side) {
            ("symmetric", _) => Vec::new(),
            (_, Side::Back) => design.front_layers.clone(),
            (_, Side::Front) => design.back_layers.clone(),
        };
        let mut base = design.clone();
        base.other.remove("meritOperands");
        base.front_layers = Vec::new();
        base.back_layers = Vec::new();
        let mut spec = Spec {
            rows,
            pool,
            floor: floor_nm,
            ceiling: ceiling_nm,
            max_layers,
            refine,
            target_mf,
            side,
            surface_mode,
            lambdas: Vec::new(),
            lam_min: 0.0,
            lam_max: 0.0,
            lam_ref: 0.0,
            incident: String::new(),
            capped_scan: false,
            base,
            other,
            n_ref: HashMap::new(),
        };
        let reference = spec.reference_nm();
        spec.set_grid(reference);
        let probe = spec
            .pool
            .first()
            .map(|id| spec.design_of(&[Film::new(id, 100.0)]))
            .unwrap_or_else(|| spec.design_of(&[]));
        let context = Context::new(&probe)?;
        spec.incident = if context.evaluated_side() == "back" {
            spec.base.exit_medium().to_string()
        } else {
            spec.base.incident_medium().to_string()
        };
        spec.capped_scan =
            !analytic_scan_available(&context) || rows_difference(&context, &spec.rows);
        let mut materials: Vec<String> = spec.pool.clone();
        materials.extend(spec.other.iter().filter_map(|l| l.material.clone()));
        materials.extend(
            design
                .front_layers
                .iter()
                .chain(&design.back_layers)
                .filter_map(|l| l.material.clone()),
        );
        for id in materials {
            if !spec.n_ref.contains_key(&id) {
                let n = spec.index(&id, spec.lam_ref);
                spec.n_ref.insert(id, n);
            }
        }
        Ok(spec)
    }

    /// The same run on other rows: a denser sampling grid for a grown design.
    pub fn with_rows(&self, rows: Vec<Operand>) -> Spec {
        let mut next = self.clone();
        let reference = next.reference_nm();
        next.rows = rows;
        next.set_grid(reference);
        next.n_ref.clear();
        let materials: Vec<String> = self.n_ref.keys().cloned().collect();
        for id in materials {
            let n = next.index(&id, next.lam_ref);
            next.n_ref.insert(id, n);
        }
        next
    }

    fn reference_nm(&self) -> f64 {
        self.base
            .reference_wavelength_nm
            .filter(|nm| *nm > 0.0)
            .unwrap_or(DEFAULT_REFERENCE_NM)
    }

    /// The wavelengths the rows are read at, and the grid wavelength nearest `reference_nm`.
    fn set_grid(&mut self, reference_nm: f64) {
        let mut lambdas: Vec<f64> = self
            .rows
            .iter()
            .filter(|op| op.enabled)
            .flat_map(operand_sample_lambdas)
            .collect();
        lambdas.sort_by(f64::total_cmp);
        lambdas.dedup();
        if lambdas.is_empty() {
            lambdas.push(DEFAULT_REFERENCE_NM);
        }
        self.lam_min = lambdas[0];
        self.lam_max = lambdas[lambdas.len() - 1];
        self.lam_ref = nearest(&lambdas, reference_nm);
        self.lambdas = lambdas;
    }

    fn index(&self, material: &str, lambda_nm: f64) -> f64 {
        self.base
            .material(material)
            .ok()
            .and_then(|m| m.index_at(lambda_nm).ok())
            .unwrap_or(f64::NAN)
    }

    /// The real index of `material` at `lambda_nm`.
    pub fn n(&self, material: &str, lambda_nm: f64) -> f64 {
        self.index(material, lambda_nm)
    }

    /// The real index of `material` at the reference wavelength of the run's grid.
    pub fn n_ref(&self, material: &str) -> f64 {
        match self.n_ref.get(material) {
            Some(n) => *n,
            None => self.index(material, self.lam_ref),
        }
    }

    /// The design of `layers`: the active stack on the run's side, the other side fixed (locked
    /// where both sides are independent, so the run stays on one stack), and in symmetric mode the
    /// back mirrored from the front.
    pub fn design_of(&self, layers: &[Film]) -> Design {
        let active: Vec<Layer> = layers
            .iter()
            .enumerate()
            .map(|(i, film)| layer_of(format!("L{i}"), film, false))
            .collect();
        let locked = self.surface_mode == "both_independent";
        let other: Vec<Layer> = self
            .other
            .iter()
            .enumerate()
            .map(|(i, layer)| {
                let mut out = layer.clone();
                out.id = Some(format!("O{i}"));
                out.locked = Some(locked);
                out
            })
            .collect();
        let mut design = self.base.clone();
        if self.surface_mode == "symmetric" {
            design.back_layers = mirror_layers(&active);
            design.front_layers = active;
        } else if self.side == Side::Back {
            design.front_layers = other;
            design.back_layers = active;
        } else {
            design.front_layers = active;
            design.back_layers = other;
        }
        design
    }

    /// The thickness vector of the context: the active layers first, then, where both sides are
    /// independent, the other side's.
    fn vector_of(&self, layers: &[Film]) -> Vec<f64> {
        let mut out: Vec<f64> = layers.iter().map(|l| l.thickness).collect();
        if self.surface_mode == "both_independent" {
            out.extend(self.other.iter().map(Layer::thickness_nm));
        }
        out
    }

    fn differences(&self) -> Differences {
        Differences {
            step_nm: 1.0,
            min_nm: self.floor,
            max_nm: self.ceiling,
        }
    }
}

/// Whether the analytic Jacobian declines a row of the run, so that a needle scan differences it.
pub(super) fn rows_difference(context: &Context, rows: &[Operand]) -> bool {
    let free: Vec<usize> = (0..context.thicknesses_nm().len()).collect();
    if free.is_empty() {
        return false;
    }
    let evaluation = evaluate_in(context, rows);
    matches!(jacobian(context, rows, &evaluation, &free), Ok(None))
}

/// A refinement's result.
#[derive(Clone, Debug)]
pub struct Refined {
    pub layers: Stack,
    pub mf: f64,
}

/// The evaluator of a thread: merit and gradient on contexts kept per material sequence, and the
/// refinement. Every merit of a run comes from the same rows.
pub struct Evaluator<'a> {
    spec: Arc<Spec>,
    cache: RefCell<VecDeque<(Vec<String>, Rc<Context>)>>,
    pub environments: Option<NeedleEnvironments<'a>>,
    pub stop: Stop<'a>,
}

impl<'a> Evaluator<'a> {
    #[cfg(test)]
    pub fn new(spec: Arc<Spec>) -> Self {
        Self::with_environments(spec, None, Stop::never())
    }

    pub fn with_environments(
        spec: Arc<Spec>,
        environments: Option<NeedleEnvironments<'a>>,
        stop: Stop<'a>,
    ) -> Self {
        Evaluator {
            spec,
            cache: RefCell::new(VecDeque::new()),
            environments,
            stop,
        }
    }

    pub fn spec(&self) -> &Arc<Spec> {
        &self.spec
    }

    /// The context of the material sequence of `layers`, the last [`ENGINE_CACHE`] kept. A
    /// sequence whose context cannot be built is not kept, so a later design tries again.
    fn context_for(&self, layers: &[Film]) -> Option<Rc<Context>> {
        let key: Vec<String> = layers.iter().map(|l| l.material.clone()).collect();
        let mut cache = self.cache.borrow_mut();
        if let Some(at) = cache.iter().position(|(k, _)| *k == key) {
            let entry = cache.remove(at)?;
            let context = entry.1.clone();
            cache.push_back(entry);
            return Some(context);
        }
        let context = Rc::new(Context::new(&self.spec.design_of(layers)).ok()?);
        cache.push_back((key, context.clone()));
        if cache.len() > ENGINE_CACHE {
            cache.pop_front();
        }
        Some(context)
    }

    /// The merit of `layers`; infinite where the rows cannot be scored.
    pub fn mf(&self, layers: &[Film]) -> f64 {
        if let Some(environments) = self.environments {
            let design = self.spec.design_of(layers);
            return environments
                .merit
                .score(&design, &self.spec.rows, self.stop)
                .map_or(f64::INFINITY, |(mf, _)| mf);
        }
        let Some(context) = self.context_for(layers) else {
            return f64::INFINITY;
        };
        let mf = merit_at(&context, &self.spec.rows, &self.spec.vector_of(layers));
        if mf.is_nan() { f64::INFINITY } else { mf }
    }

    /// dMF/dd per active layer, per nm; zeros where the merit cannot be scored.
    pub fn grad(&self, layers: &[Film]) -> Vec<f64> {
        let zeros = vec![0.0; layers.len()];
        let free: Vec<usize> = (0..layers.len()).collect();
        if let Some(environments) = self.environments {
            let design = self.spec.design_of(layers);
            let options = Options {
                min_thickness_nm: self.spec.floor,
                max_thickness_nm: self.spec.ceiling,
                ..Options::default()
            };
            return environments
                .merit
                .engine(&design, &self.spec.rows, options, self.stop)
                .and_then(|engine| Ok(engine.gradient_at(&self.spec.vector_of(layers), &free)?))
                .map_or(zeros, |mut gradient| {
                    gradient.truncate(layers.len());
                    gradient
                });
        }
        let Some(context) = self.context_for(layers) else {
            return zeros;
        };
        let at = context.with_thicknesses(&self.spec.vector_of(layers));
        match merit_gradient(&at, &self.spec.rows, &free, &self.spec.differences()) {
            Ok(g) if g.len() >= layers.len() => g[..layers.len()].to_vec(),
            _ => zeros,
        }
    }

    /// The engine on `layers` for at most `budget` steps from the trust radius `radius`, stopped
    /// early on a plateau. A design the merit cannot score ends at once with an infinite merit.
    fn run_engine(&self, layers: &[Film], budget: usize, radius: Option<f64>) -> Engine1 {
        let spec = &self.spec;
        let options = Options {
            method: Method::TrustRegionNewton,
            min_thickness_nm: spec.floor,
            max_thickness_nm: spec.ceiling,
            max_iterations: usize::MAX,
            initial_radius_nm: radius,
            cg_persistent: false,
            cg_half_wave_probe: false,
            ..Options::default()
        };
        let design = spec.design_of(layers);
        let engine = match self.environments {
            Some(environments) => environments
                .merit
                .engine(&design, &spec.rows, options, self.stop),
            None => Engine::new(&design, &spec.rows, options).map_err(SynthError::from),
        };
        let Ok(mut engine) = engine else {
            return Engine1 {
                layers: layers.to_vec(),
                mf: f64::INFINITY,
                steps: 0,
                ended: true,
                radius: None,
            };
        };
        let mut history = vec![engine.merit()];
        let mut steps = 0;
        let mut ended = false;
        while !self.stop.requested() && !engine.is_converged() && steps < budget {
            if engine.step().is_err() {
                ended = true;
                break;
            }
            steps += 1;
            history.push(engine.merit());
            if at_plateau(&history, &spec.refine) {
                ended = true;
                break;
            }
        }
        let ended = ended || self.stop.requested() || engine.is_converged();
        let best: Stack = engine
            .best_thicknesses_nm()
            .iter()
            .zip(layers)
            .map(|(t, film)| Film::new(&film.material, *t))
            .collect();
        Engine1 {
            layers: best,
            mf: engine.best_merit(),
            steps,
            ended,
            radius: engine.trust_radius_nm(),
        }
    }

    /// Normalizes; when that merged or dropped a layer, refines again from a fresh engine with
    /// the full budget. With a floor above zero no layer reaches zero and this is one normalize.
    fn clean_passes(&self, held: Engine1) -> Engine1 {
        let mut current = held;
        for _ in 0..CLEAN_PASSES {
            if self.stop.requested() {
                break;
            }
            let next = normalize(&current.layers);
            if next.len() == current.layers.len() {
                break;
            }
            current = self.run_engine(&next, self.spec.refine.max_iter, None);
        }
        current
    }

    /// Goes on from where the part stopped until its iterations reach min(upto, max_iter) or the
    /// refinement ends; a part already there, or done, comes back unchanged. Clean passes once it
    /// is done.
    pub fn refine_part(&self, item: Item, upto: usize) -> Item {
        let max_iter = self.spec.refine.max_iter;
        let cap = upto.min(max_iter);
        let part = &item.part;
        if part.done || (part.iters > 0 && cap <= part.iters) {
            return item;
        }
        let radius = if part.iters > 0 { part.radius } else { None };
        let run = self.run_engine(&item.layers, cap - part.iters, radius);
        let iters = part.iters + run.steps;
        let done = run.ended || iters >= max_iter;
        let state = run.radius;
        let end = if done { self.clean_passes(run) } else { run };
        Item {
            layers: end.layers,
            prep: item.prep,
            part: Part {
                iters,
                radius: state,
                done,
                mf: end.mf,
                void: false,
            },
        }
    }

    /// One refinement to the end.
    pub fn refine(&self, layers: &[Film]) -> Refined {
        let item = Item {
            layers: layers.to_vec(),
            prep: None,
            part: Part::new(),
        };
        let out = self.refine_part(item, self.spec.refine.max_iter);
        Refined {
            layers: out.layers,
            mf: out.part.mf,
        }
    }
}

struct Engine1 {
    layers: Stack,
    mf: f64,
    steps: usize,
    ended: bool,
    radius: Option<f64>,
}

/// Stops when the merit fell by less than `plateau_gain` of itself over the last `plateau` steps.
fn at_plateau(history: &[f64], opts: &RefineOpts) -> bool {
    let k = history.len() - 1;
    if opts.plateau == 0 || k < opts.plateau {
        return false;
    }
    let past = history[k - opts.plateau];
    !(past > 0.0 && (past - history[k]) / past >= opts.plateau_gain)
}
