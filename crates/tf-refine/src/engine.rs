//! The refinement engine steps through layer thicknesses using the selected [`Method`].
//!
//! The merit is `MF = |r| / sqrt(W)` for the residual vector `r` of [`tf_merit::residuals`]. Every
//! method scores the same merit, over the same variables, inside the same thickness box and with
//! the same locked layers; a step is taken only where it lowers the merit, except in simulated
//! annealing and differential evolution, which keep the best point they have seen.
//!
//! Damped least squares solves the damped system `(J^T J + lambda diag(J^T J)) d = -J^T r` (Marquardt's
//! scaling of the damping by the curvature each variable sees) by QR on the augmented matrix
//! (`crate::qr`), limits it to a half wave per layer, projects the trial onto the thickness
//! box, and accepts it only if the merit falls. An accepted step halves the damping and a
//! rejected one multiplies it by 5. A layer held at a bound by the gradient leaves the step
//! (`crate::bounds`). The run ends on the tests of `crate::stopping` or at its iteration
//! budget.
//!
//! The Jacobian is the analytic one of [`tf_merit::jacobian`], and where that declines a row,
//! central differences of the residuals.

use crate::bounds::{
    box_start, half_wave_spans, limit_step_to_spans, movable_positions, projected_trial,
    residual_gradient, restrict_columns,
};
use crate::cg::ConjugateGradient;
use crate::de::Differential;
use crate::error::RefineError;
use crate::grouped::Grouped;
use crate::method::Method;
use crate::newton_cg::NewtonCg;
use crate::qr::solve_least_squares;
use crate::sa::Annealing;
use crate::stopping::{
    AcceptedStep, MAX_DAMPING, StopReason, predicted_reduction, scaled_step_ratio, stop_reason,
};
use crate::trust_region::TrustRegion;
use std::sync::Arc;
use tf_design::Design;
use tf_merit::{
    Context, Differences, NewtonSystem, Operand, calc_mf, calc_omf, evaluate_in, fd_jacobian,
    jacobian, merit_at, merit_gradient, newton_system, residuals,
};

/// Smallest damping a run reaches.
const MIN_DAMPING: f64 = 1e-8;

/// The settings of a run.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Options {
    /// How the thicknesses move.
    pub method: Method,
    /// The thinnest a layer may become, nm.
    pub min_thickness_nm: f64,
    /// The thickest, nm. No bound unless one is given: the thickness rows are the user's own.
    pub max_thickness_nm: f64,
    /// The merit under which the run has reached its target.
    pub tolerance: f64,
    /// The smallest step of the central differences taken where the analytic rows decline, nm.
    pub difference_step_nm: f64,
    /// The damping the run starts with.
    pub initial_damping: f64,
    /// The seed of the random numbers of differential evolution and simulated annealing, which
    /// give the same run for the same seed. A run without one takes a seed from the clock.
    pub seed: Option<u32>,
    /// The number of iterations the run is given, which the trust-region method ends on.
    pub max_iterations: usize,
    /// The first trust radius of the trust-region method, nm, where a run goes on from the radius
    /// an earlier one ended on; none starts from the method's own.
    pub initial_radius_nm: Option<f64>,
    /// Whether conjugate gradients persist past a failed line search, restarting from steepest
    /// descent and relaunching from the best point on a plateau, as the Refinement window runs
    /// them. A synthesis refines without.
    pub cg_persistent: bool,
    /// Whether the first probe of the conjugate-gradient line search moves the first layer by
    /// its half-wave span, as the Refinement window runs it. A synthesis scans a long range.
    pub cg_half_wave_probe: bool,
}

impl Default for Options {
    fn default() -> Options {
        Options {
            method: Method::DampedLeastSquares,
            min_thickness_nm: 1.0,
            max_thickness_nm: f64::INFINITY,
            tolerance: 1e-7,
            difference_step_nm: 1.0,
            initial_damping: 1e-2,
            seed: None,
            max_iterations: 200,
            initial_radius_nm: None,
            cg_persistent: true,
            cg_half_wave_probe: true,
        }
    }
}

/// The residuals and the Jacobian at one point, kept while the engine stays there: a rejected
/// trial changes only the damping.
struct Linearization {
    thicknesses_nm: Vec<f64>,
    free: Vec<usize>,
    residuals: Vec<f64>,
    jacobian: Vec<Vec<f64>>,
}

/// The Newton system at one point, kept while the engine stays there.
struct HeldSystem {
    thicknesses_nm: Vec<f64>,
    free: Vec<usize>,
    system: NewtonSystem,
}

/// What a method carries from one step to the next.
#[derive(Default)]
enum State {
    #[default]
    LevenbergMarquardt,
    Newton {
        damping: f64,
    },
    Sqp {
        damping: f64,
    },
    TrustRegion(TrustRegion),
    NewtonCg(NewtonCg),
    ConjugateGradient(Box<ConjugateGradient>),
    Differential(Box<Differential>),
    Annealing(Box<Annealing>),
}

/// A refinement in progress.
pub struct Engine {
    pub(crate) context: Context,
    pub(crate) operands: Vec<Operand>,
    pub(crate) groups: Option<Arc<Grouped>>,
    pub(crate) options: Options,
    pub(crate) locked: Vec<bool>,
    pub(crate) spans: Vec<f64>,
    /// The thicknesses the engine started from, which a locked layer keeps.
    pub(crate) start_nm: Vec<f64>,
    pub(crate) thicknesses_nm: Vec<f64>,
    pub(crate) merit: f64,
    pub(crate) best_merit: f64,
    pub(crate) best_thicknesses_nm: Vec<f64>,
    pub(crate) iterations: usize,
    pub(crate) damping: f64,
    pub(crate) stopped_by: Option<StopReason>,
    linearization: Option<Linearization>,
    system: Option<HeldSystem>,
    state: State,
}

impl Engine {
    /// An engine for `design` and the rows `operands`. Every material of the design must
    /// resolve and every row must have a value: a row that cannot be scored is an error naming
    /// it.
    pub fn new(
        design: &Design,
        operands: &[Operand],
        options: Options,
    ) -> Result<Engine, RefineError> {
        Self::with_groups(
            design,
            operands,
            options,
            None,
            tf_merit::Workers::default(),
        )
    }

    pub(crate) fn with_groups(
        design: &Design,
        operands: &[Operand],
        options: Options,
        groups: Option<Arc<Grouped>>,
        workers: tf_merit::Workers,
    ) -> Result<Engine, RefineError> {
        let context = Context::with_workers(design, workers)?;
        let locked = context.locked();
        let thicknesses_nm = box_start(
            &context.thicknesses_nm(),
            &locked,
            options.min_thickness_nm,
            options.max_thickness_nm,
        );
        let spans = match &groups {
            Some(groups) => groups.spans(thicknesses_nm.len()),
            None => half_wave_spans(operands, &context.variable_materials()),
        };
        let mut engine = Engine {
            context,
            operands: operands.to_vec(),
            groups,
            options,
            locked,
            spans,
            start_nm: thicknesses_nm.clone(),
            merit: f64::NAN,
            best_merit: f64::NAN,
            best_thicknesses_nm: thicknesses_nm.clone(),
            thicknesses_nm,
            iterations: 0,
            damping: options.initial_damping,
            stopped_by: None,
            linearization: None,
            system: None,
            state: State::default(),
        };
        engine.merit = engine.score_residuals(&engine.thicknesses_nm, false)?.1;
        engine.best_merit = engine.merit;
        engine.state = match options.method {
            Method::DampedLeastSquares => State::LevenbergMarquardt,
            Method::Newton => State::Newton { damping: 1e-3 },
            Method::Sqp => {
                engine.enter_start_box();
                State::Sqp { damping: 1e-3 }
            }
            Method::TrustRegionNewton => State::TrustRegion(TrustRegion::new(&engine)?),
            Method::NewtonCg => State::NewtonCg(NewtonCg::default()),
            Method::ConjugateGradient => {
                State::ConjugateGradient(Box::new(ConjugateGradient::new(&engine)))
            }
            Method::DifferentialEvolution => {
                State::Differential(Box::new(Differential::new(&mut engine)))
            }
            Method::SimulatedAnnealing => State::Annealing(Box::new(Annealing::new(&mut engine))),
        };
        Ok(engine)
    }

    pub fn method(&self) -> Method {
        self.options.method
    }

    /// The merit at the current point.
    pub fn merit(&self) -> f64 {
        self.merit
    }

    /// The lowest merit the run has reached.
    pub fn best_merit(&self) -> f64 {
        self.best_merit
    }

    /// The thicknesses of the variable layers, in the order of
    /// [`Context::thicknesses_nm`].
    pub fn thicknesses_nm(&self) -> &[f64] {
        &self.thicknesses_nm
    }

    /// The thicknesses at the best point the run has reached.
    pub fn best_thicknesses_nm(&self) -> &[f64] {
        &self.best_thicknesses_nm
    }

    /// How many steps have been made, rejected ones included.
    pub fn iterations(&self) -> usize {
        self.iterations
    }

    /// The damping of the Levenberg-Marquardt step, which Newton and SQP fall back to.
    pub fn damping(&self) -> f64 {
        self.damping
    }

    /// The test the last step met, or none. Only damped least squares and the trust-region
    /// method name one; the others end on the state they keep.
    pub fn stopped_by(&self) -> Option<StopReason> {
        match self.state {
            State::LevenbergMarquardt | State::TrustRegion(_) => self.stopped_by,
            _ => None,
        }
    }

    /// The trust radius of the trust-region method now, nm, none for the other methods.
    pub fn trust_radius_nm(&self) -> Option<f64> {
        match &self.state {
            State::TrustRegion(trust) => Some(trust.radius()),
            _ => None,
        }
    }

    /// The seed of the random numbers of a stochastic method, none for the others.
    pub fn seed(&self) -> Option<u32> {
        match &self.state {
            State::Differential(de) => Some(de.seed()),
            State::Annealing(sa) => Some(sa.seed()),
            _ => None,
        }
    }

    pub(crate) fn has_free_variables(&self) -> bool {
        self.locked.iter().any(|locked| !locked)
    }

    /// The positions of the variables that are not locked.
    pub(crate) fn free_positions(&self) -> Vec<usize> {
        free_variables_of(&self.locked)
    }

    /// Whether the run is over: nothing is free, the merit is under the tolerance, or the state
    /// the method keeps says it has nothing left to do.
    pub fn is_converged(&self) -> bool {
        let tolerance = self.options.tolerance;
        match &self.state {
            State::LevenbergMarquardt | State::TrustRegion(_) => {
                !self.has_free_variables()
                    || self.merit < tolerance
                    || self.damping >= MAX_DAMPING
                    || self.stopped_by.is_some()
            }
            State::Newton { damping } | State::Sqp { damping } => {
                !self.has_free_variables()
                    || self.merit < tolerance
                    || *damping >= MAX_DAMPING
                    || self.damping >= MAX_DAMPING
            }
            State::NewtonCg(state) => {
                !self.has_free_variables() || self.merit < tolerance || state.is_stalled()
            }
            State::ConjugateGradient(state) => state.is_converged(self),
            State::Differential(state) => state.is_converged(self),
            State::Annealing(state) => state.is_converged(self),
        }
    }

    /// The optical merit at the current point: the merit without the thickness rows (MNT, MXT,
    /// TT), which the windows show beside the merit.
    pub fn optical_merit(&self) -> f64 {
        self.optical_merit_at(&self.thicknesses_nm)
    }

    pub(crate) fn best_optical_merit(&self) -> f64 {
        self.optical_merit_at(&self.best_thicknesses_nm)
    }

    fn optical_merit_at(&self, thicknesses_nm: &[f64]) -> f64 {
        if let Some(groups) = &self.groups {
            return groups.merit(thicknesses_nm, true);
        }
        let there = self.context.with_thicknesses(thicknesses_nm);
        calc_omf(&self.operands, &evaluate_in(&there, &self.operands))
    }

    /// For each variable, whether the run holds it on the floor of the thickness box with the
    /// merit still pushing it down: a layer a synthesis leaves parked there. A locked layer
    /// never is.
    pub fn held_on_floor(&self) -> Result<Vec<bool>, RefineError> {
        let floor = self.options.min_thickness_nm;
        let on_floor: Vec<bool> = self
            .thicknesses_nm
            .iter()
            .zip(&self.locked)
            .map(|(&d, &locked)| !locked && d <= floor)
            .collect();
        if !on_floor.iter().any(|&on| on) {
            return Ok(on_floor);
        }
        let gradient = self.gradient_at(&self.thicknesses_nm, &self.free_positions())?;
        Ok(on_floor
            .iter()
            .zip(&gradient)
            .map(|(&on, &g)| on && g > 0.0)
            .collect())
    }

    /// The design with the current thicknesses written into its variable layers.
    pub fn design(&self, design: &Design) -> Design {
        let mut out = design.clone();
        out.set_variable_thicknesses(&self.thicknesses_nm);
        out
    }

    /// Puts the engine back at the best point it has reached.
    pub fn restore_best(&mut self) {
        self.thicknesses_nm = self.best_thicknesses_nm.clone();
        self.merit = self.merit_of(&self.thicknesses_nm);
        if matches!(self.state, State::TrustRegion(_))
            && let Ok((sum, _)) = self.score_residuals(&self.thicknesses_nm, true)
            && let State::TrustRegion(state) = &mut self.state
        {
            state.restore(sum);
        }
    }

    pub(crate) fn differences(&self) -> Differences {
        Differences {
            step_nm: self.options.difference_step_nm,
            min_nm: self.options.min_thickness_nm,
            max_nm: self.options.max_thickness_nm,
        }
    }

    /// The merit at a point.
    pub(crate) fn merit_of(&self, thicknesses_nm: &[f64]) -> f64 {
        match &self.groups {
            Some(groups) => groups.merit(thicknesses_nm, false),
            None => merit_at(&self.context, &self.operands, thicknesses_nm),
        }
    }

    /// Half the sum of squared residuals and the merit, on the same evaluation.
    pub(crate) fn score_residuals(
        &self,
        thicknesses_nm: &[f64],
        trial: bool,
    ) -> Result<(f64, f64), RefineError> {
        if let Some(groups) = &self.groups {
            return groups.score_residuals(thicknesses_nm, trial);
        }
        let there = self.context.with_thicknesses(thicknesses_nm);
        let evaluation = evaluate_in(&there, &self.operands);
        let merit = calc_mf(&self.operands, &evaluation, false);
        if trial && !merit.is_finite() {
            return Ok((f64::INFINITY, merit));
        }
        let r = residuals(&self.operands, &evaluation)?;
        Ok((0.5 * crate::linalg::dot(&r, &r), merit))
    }

    /// The gradient of the merit at the supplied thicknesses in recipe order, in nm.
    /// `free` contains the indices to differentiate. The other entries in the result are zero.
    pub fn gradient_at(
        &self,
        thicknesses_nm: &[f64],
        free: &[usize],
    ) -> Result<Vec<f64>, RefineError> {
        if let Some(groups) = &self.groups {
            return groups.gradient(thicknesses_nm, free, &self.differences());
        }
        let there = self.context.with_thicknesses(thicknesses_nm);
        Ok(merit_gradient(
            &there,
            &self.operands,
            free,
            &self.differences(),
        )?)
    }

    /// Takes `thicknesses_nm` as the current point and as the best one if it is the lowest.
    pub(crate) fn adopt(&mut self, thicknesses_nm: Vec<f64>, merit: f64) {
        if merit < self.best_merit {
            self.best_merit = merit;
            self.best_thicknesses_nm = thicknesses_nm.clone();
        }
        self.thicknesses_nm = thicknesses_nm;
        self.merit = merit;
    }

    /// `thicknesses_nm` held to the thickness box, a locked layer at the thickness the run
    /// started with.
    pub(crate) fn clamp(&self, thicknesses_nm: &[f64]) -> Vec<f64> {
        let (min, max) = (self.options.min_thickness_nm, self.options.max_thickness_nm);
        thicknesses_nm
            .iter()
            .enumerate()
            .map(|(i, &d)| {
                if self.locked[i] {
                    self.start_nm[i]
                } else if d.is_nan() || d < min {
                    min
                } else if d > max {
                    max
                } else {
                    d
                }
            })
            .collect()
    }

    /// The Newton system at the current point over `free`, taken once while the engine stays
    /// there.
    pub(crate) fn newton_system_at(&mut self, free: &[usize]) -> Result<NewtonSystem, RefineError> {
        if let Some(held) = &self.system
            && held.thicknesses_nm == self.thicknesses_nm
            && held.free == free
        {
            return Ok(held.system.clone());
        }
        let system = match &self.groups {
            Some(groups) => groups.newton(&self.thicknesses_nm, free, &self.differences())?,
            None => {
                let there = self.context.with_thicknesses(&self.thicknesses_nm);
                newton_system(&there, &self.operands, free, &self.differences())?
            }
        };
        self.system = Some(HeldSystem {
            thicknesses_nm: self.thicknesses_nm.clone(),
            free: free.to_vec(),
            system: system.clone(),
        });
        Ok(system)
    }

    /// The residuals and the Jacobian over `free` at the current point.
    fn linearize(&mut self, free: &[usize]) -> Result<(), RefineError> {
        let at = &self.thicknesses_nm;
        if let Some(held) = &self.linearization
            && held.thicknesses_nm == *at
            && held.free == free
        {
            return Ok(());
        }
        let (r0, jacobian) = match &self.groups {
            Some(groups) => groups.linearize(at, free, &self.differences())?,
            None => {
                let there = self.context.with_thicknesses(at);
                let evaluation = evaluate_in(&there, &self.operands);
                let r0 = residuals(&self.operands, &evaluation)?;
                let jacobian = match jacobian(&there, &self.operands, &evaluation, free)? {
                    Some(rows) => rows,
                    None => {
                        fd_jacobian(&there, &self.operands, free, r0.len(), &self.differences())?
                    }
                };
                (r0, jacobian)
            }
        };
        self.linearization = Some(Linearization {
            thicknesses_nm: at.clone(),
            free: free.to_vec(),
            residuals: r0,
            jacobian,
        });
        Ok(())
    }

    /// One iteration of the method.
    pub fn step(&mut self) -> Result<(), RefineError> {
        let mut state = std::mem::take(&mut self.state);
        let result = match &mut state {
            State::LevenbergMarquardt => self.lm_step(),
            State::Newton { damping } => self.newton_step(damping),
            State::Sqp { damping } => self.sqp_step(damping),
            State::TrustRegion(trust) => self.trust_region_step(trust),
            State::NewtonCg(newton_cg) => self.newton_cg_step(newton_cg),
            State::ConjugateGradient(cg) => cg.step(self),
            State::Differential(de) => de.step(self),
            State::Annealing(sa) => sa.step(self),
        };
        self.state = state;
        result
    }

    /// The Levenberg-Marquardt step: a damped step from the current point, taken if it lowers
    /// the merit. Newton and SQP fall back to it where their own step fails.
    pub(crate) fn lm_step(&mut self) -> Result<(), RefineError> {
        let free = free_variables_of(&self.locked);
        if free.is_empty() {
            return Ok(());
        }
        self.linearize(&free)?;
        let held = self.linearization.as_ref().expect("a linearization");
        let (r0, j_free) = (&held.residuals, &held.jacobian);
        let m = r0.len();
        if m == 0 {
            return Ok(());
        }
        let thk = self.thicknesses_nm.clone();

        // Layers held at a bound by the gradient take no step.
        let columns = movable_positions(
            &thk,
            &free,
            &residual_gradient(j_free, r0),
            self.options.min_thickness_nm,
            self.options.max_thickness_nm,
        );
        if columns.is_empty() {
            self.damping = MAX_DAMPING;
            self.iterations += 1;
            self.stopped_by = Some(StopReason::Damping);
            return Ok(());
        }
        let moved: Vec<usize> = columns.iter().map(|&c| free[c]).collect();
        let n = columns.len();
        let j = restrict_columns(j_free, &columns);

        // Marquardt scaling: damp each variable by the curvature it sees, the squared column
        // norm of J. The off-diagonal coupling stays inside J and is handled by the QR
        // factorization, so J^T J is never formed.
        let damp_diagonal: Vec<f64> = (0..n)
            .map(|c| (0..m).map(|r| j[r][c] * j[r][c]).sum::<f64>() + 1e-10)
            .collect();

        // The augmented system [J; sqrt(lambda diag)] d = [-r; 0].
        let mut augmented: Vec<Vec<f64>> = j.clone();
        let mut right: Vec<f64> = r0.iter().map(|r| -r).collect();
        for c in 0..n {
            let mut row = vec![0.0; n];
            row[c] = (self.damping * damp_diagonal[c]).sqrt();
            augmented.push(row);
            right.push(0.0);
        }
        let mut delta = solve_least_squares(&augmented, &right);
        limit_step_to_spans(&mut delta, &moved, &self.spans);
        let trial = projected_trial(
            &thk,
            &free,
            &moved,
            &delta,
            self.options.min_thickness_nm,
            self.options.max_thickness_nm,
        );

        let merit_trial = self.merit_of(&trial);
        let mut accepted = None;
        if merit_trial < self.merit {
            let step_nm: Vec<f64> = moved.iter().map(|&k| trial[k] - thk[k]).collect();
            let from_nm: Vec<f64> = moved.iter().map(|&k| thk[k]).collect();
            accepted = Some(AcceptedStep {
                actual: 1.0 - (merit_trial / self.merit).powi(2),
                predicted: predicted_reduction(&j, r0, &step_nm),
                ratio: scaled_step_ratio(&step_nm, &from_nm, &damp_diagonal),
            });
            self.linearization = None;
            self.adopt(trial, merit_trial);
            self.damping = (self.damping * 0.5).max(MIN_DAMPING);
        } else {
            self.damping = (self.damping * 5.0).min(MAX_DAMPING);
        }
        self.iterations += 1;
        self.stopped_by = stop_reason(self.merit, self.options.tolerance, self.damping, accepted);
        Ok(())
    }
}

/// The positions of the variables that are not locked.
fn free_variables_of(locked: &[bool]) -> Vec<usize> {
    locked
        .iter()
        .enumerate()
        .filter_map(|(k, locked)| (!locked).then_some(k))
        .collect()
}

/// What a run came to.
#[derive(Clone, Debug)]
pub struct Refinement {
    /// The design at the best point, written into the variable layers.
    pub design: Design,
    /// The thicknesses of the variable layers at the best point, nm, in the order of
    /// [`Context::thicknesses_nm`].
    pub thicknesses_nm: Vec<f64>,
    pub initial_merit: f64,
    pub merit: f64,
    pub iterations: usize,
    /// The test that ended the run, none where it used up its steps.
    pub stopped_by: Option<StopReason>,
    /// The merit before the first step and after each one.
    pub trajectory: Vec<f64>,
    /// Whether the engine had converged when the loop ended, and not run out of steps.
    pub converged: bool,
    /// The seed of a stochastic method's random numbers.
    pub seed: Option<u32>,
}

/// Refines `design` against `operands` for at most `max_iterations` steps, or until the
/// engine converges, and returns the best point reached: the loop the Refinement window runs.
pub fn refine(
    design: &Design,
    operands: &[Operand],
    options: Options,
    max_iterations: usize,
) -> Result<Refinement, RefineError> {
    let options = Options {
        max_iterations,
        ..options
    };
    let engine = Engine::new(design, operands, options)?;
    refine_engine(engine, design, max_iterations)
}

/// Refines the recipe against its deposited stacks and keeps the per-step merit trajectory.
pub fn refine_in_environments(
    design: &Design,
    operands: &[Operand],
    groups: Vec<crate::EnvironmentGroup>,
    options: Options,
    max_iterations: usize,
) -> Result<Refinement, RefineError> {
    let options = Options {
        max_iterations,
        ..options
    };
    let engine = Engine::new_in_environments(design, operands, groups, options)?;
    refine_engine(engine, design, max_iterations)
}

fn refine_engine(
    mut engine: Engine,
    design: &Design,
    max_iterations: usize,
) -> Result<Refinement, RefineError> {
    let initial_merit = engine.merit();
    let mut trajectory = vec![initial_merit];
    let mut steps = 0;
    while steps < max_iterations && !engine.is_converged() {
        engine.step()?;
        trajectory.push(engine.merit());
        steps += 1;
    }
    let converged = engine.is_converged();
    engine.restore_best();
    Ok(Refinement {
        design: engine.design(design),
        thicknesses_nm: engine.thicknesses_nm().to_vec(),
        initial_merit,
        merit: engine.best_merit(),
        iterations: engine.iterations(),
        stopped_by: engine.stopped_by(),
        trajectory,
        converged,
        seed: engine.seed(),
    })
}
