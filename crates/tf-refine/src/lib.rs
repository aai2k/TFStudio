//! Refines layer thicknesses by minimizing a design's merit function with damped least squares
//! (Levenberg-Marquardt), Newton, trust-region Newton, Newton-CG, SQP, conjugate gradients,
//! differential evolution or simulated annealing.
//!
//! [`refine`] runs the engine on a design and its [`tf_merit::Operand`] rows and returns the
//! best point it reached. [`Engine`] is one step at a time, for a caller that reports progress
//! or lets the user stop.
//!
//! # Method
//!
//! The variables are the thicknesses of the layers the design's surface mode optimizes (the
//! order of [`tf_merit::Context::thicknesses_nm`]); a locked layer is not one. Every
//! [`Method`] minimizes the same merit over them, inside the same thickness box.
//!
//! - Damped least squares: the residuals and their Jacobian are `tf-merit`'s; a step solves the
//!   damped normal equations `(J^T J + lambda diag(J^T J)) d = -J^T r` by QR (Sullivan and
//!   Dobrowolski, Appl. Opt. 35, 5484 (1996), for the method in thin-film design; Golub and Van
//!   Loan, Matrix Computations, section 5.3, for the solve), limits it to a half wave per layer,
//!   projects it onto the thickness box and keeps it only if the merit falls. The run ends on
//!   the merit tolerance, a saturated damping, or the MINPACK ftol and xtol tests
//!   ([`StopReason`]).
//! - Newton, trust-region Newton, Newton-CG and SQP: second-order steps on the Hessian of
//!   [`tf_merit::newton_system`], exact where the rows have analytic curvature and Gauss-Newton
//!   elsewhere (Tikhonov, Tikhonravov and Trubetskov, Comput. Math. Math. Phys. 33, 1339
//!   (1993); Nocedal and Wright, Numerical Optimization 2nd ed.).
//! - Conjugate gradients: Polak-Ribiere+ with a projected line search.
//! - Differential evolution and simulated annealing: gradient-free global searches. Both draw
//!   random numbers from mulberry32, the generator the JavaScript app uses, so a seed replays a
//!   run in either program.
//!
//! Units: thicknesses in nm, merit dimensionless.
//!
//! All arithmetic is `f64`.

mod bounds;
mod cg;
mod de;
mod engine;
mod error;
mod grouped;
mod linalg;
#[cfg(test)]
mod linalg_reference;
mod method;
mod newton;
mod newton_cg;
mod qr;
mod rng;
mod run;
mod sa;
mod sqp;
mod stopping;
mod trust_region;
mod trust_step;

pub use bounds::{
    box_start, half_wave_spans, limit_step_to_spans, movable_positions, projected_trial,
    residual_gradient, restrict_columns,
};
pub use engine::{Engine, Options, Refinement, refine, refine_in_environments};
pub use error::RefineError;
pub use grouped::{EnvironmentGroup, score_in_environments};
pub use method::Method;
pub use qr::{solve_full_rank_least_squares, solve_least_squares};
pub use rng::Rng;
pub use run::{
    DEFAULT_PERTURB_PERCENT, DEFAULT_RESTARTS, Hooks, MethodRecord, Progress, Quiet, RunEnd,
    RunMethod, RunOutcome, RunSettings, run_refinement, run_refinement_in_environments,
};
pub use stopping::{
    AcceptedStep, FTOL, MAX_DAMPING, StopReason, XTOL, predicted_reduction, scaled_step_ratio,
    stop_reason,
};
