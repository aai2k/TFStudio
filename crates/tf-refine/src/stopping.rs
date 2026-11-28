//! Stopping tests of the Levenberg-Marquardt refiner.
//!
//! Damping that saturates is not enough on its own. Near a minimum with a nonzero residual a
//! step keeps being accepted with gains of a few parts in a billion, every acceptance halves
//! the damping, and the damping reaches its ceiling only after hundreds of further iterations.
//! The ftol and xtol tests of MINPACK-1 lmder (J. J. More, B. S. Garbow and K. E. Hillstrom,
//! User Guide for MINPACK-1, Argonne ANL-80-74, 1980, section 2.2) end the run there instead.
//! Both are judged on an accepted step:
//!
//! - [`StopReason::Reduction`]: the actual and the predicted relative reductions of the sum of
//!   squares are both at most [`FTOL`], and the actual one is at most twice the predicted one.
//!   The prediction is the linear model's, `1 - |r + J d|^2 / |r|^2`, so the test fires only
//!   when the model itself sees nothing left to gain, not when a slow crawl happens to make a
//!   small step.
//! - [`StopReason::Step`]: the step moved the design by at most [`XTOL`] of itself in the
//!   Marquardt scaling `D = diag(J^T J)^(1/2)`: `|D d| <= XTOL |D x|`. lmder applies this bound
//!   to its trust-region radius; this refiner has no radius, so the accepted step itself is
//!   tested.
//!
//! `FTOL = XTOL = sqrt(epsilon)`: MINPACK's lmder1 driver passes one tolerance as both, and its
//! documentation recommends the square root of the machine precision for it.

/// Relative reduction of the sum of squares below which a step gains nothing.
pub const FTOL: f64 = 1.490_116_119_384_765_6e-8;
/// Relative size of a step below which the design has stopped moving.
pub const XTOL: f64 = 1.490_116_119_384_765_6e-8;
/// The damping at which the run ends.
pub const MAX_DAMPING: f64 = 1e8;

/// Why a run ended on its own.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StopReason {
    /// The merit is under the engine's tolerance.
    Target,
    /// The damping is at its ceiling.
    Damping,
    /// An accepted step gained nothing the linear model predicted.
    Reduction,
    /// An accepted step moved the design by next to nothing.
    Step,
    /// The trust-region model predicts a gain below rounding in the merit.
    Stationary,
    /// A rejected trust-region step with a radius that short.
    Radius,
    /// The merit fell by too little over the last few trust-region iterations.
    Plateau,
    /// The trust-region method used its iterations.
    Iterations,
}

impl StopReason {
    /// The name the app uses: `target`, `damping`, `reduction`, `step`, `stationary`, `radius`,
    /// `plateau` or `iterations`.
    pub fn name(self) -> &'static str {
        match self {
            StopReason::Target => "target",
            StopReason::Damping => "damping",
            StopReason::Reduction => "reduction",
            StopReason::Step => "step",
            StopReason::Stationary => "stationary",
            StopReason::Radius => "radius",
            StopReason::Plateau => "plateau",
            StopReason::Iterations => "iterations",
        }
    }
}

/// An accepted step: the actual and the predicted relative reduction of the sum of squares,
/// and the step's size as a fraction of the design's, both in the Marquardt scaling.
#[derive(Clone, Copy, Debug)]
pub struct AcceptedStep {
    pub actual: f64,
    pub predicted: f64,
    pub ratio: f64,
}

/// `|D d| / |D x|` for a step `moved_nm` taken from `point_nm`, `scale2` the squared Marquardt
/// scale of each variable. Infinite when the point has no scaled size.
pub fn scaled_step_ratio(moved_nm: &[f64], point_nm: &[f64], scale2: &[f64]) -> f64 {
    let (mut step, mut size) = (0.0, 0.0);
    for c in 0..moved_nm.len() {
        step += scale2[c] * moved_nm[c] * moved_nm[c];
        size += scale2[c] * point_nm[c] * point_nm[c];
    }
    if size > 0.0 {
        (step / size).sqrt()
    } else {
        f64::INFINITY
    }
}

/// The relative reduction of the sum of squares the linear model predicts for a step:
/// `1 - |r + J d|^2 / |r|^2`, `J` the Jacobian over the moved variables. 0 when `r` is zero.
pub fn predicted_reduction(j: &[Vec<f64>], r: &[f64], moved_nm: &[f64]) -> f64 {
    let (mut before, mut after) = (0.0, 0.0);
    for i in 0..r.len() {
        let mut v = r[i];
        for (c, step) in moved_nm.iter().enumerate() {
            v += j[i][c] * step;
        }
        before += r[i] * r[i];
        after += v * v;
    }
    if before > 0.0 {
        1.0 - after / before
    } else {
        0.0
    }
}

/// The test that ends the run after this iteration, or none to go on. `step` describes the
/// accepted step, none when the trial was rejected.
pub fn stop_reason(
    merit: f64,
    tolerance: f64,
    damping: f64,
    step: Option<AcceptedStep>,
) -> Option<StopReason> {
    if merit < tolerance {
        return Some(StopReason::Target);
    }
    if damping >= MAX_DAMPING {
        return Some(StopReason::Damping);
    }
    let AcceptedStep {
        actual,
        predicted,
        ratio,
    } = step?;
    if actual.abs() <= FTOL && predicted <= FTOL && actual <= 2.0 * predicted {
        return Some(StopReason::Reduction);
    }
    (ratio <= XTOL).then_some(StopReason::Step)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_tolerances_are_the_square_root_of_the_machine_precision() {
        assert_eq!(FTOL, f64::EPSILON.sqrt());
        assert_eq!(XTOL, f64::EPSILON.sqrt());
    }

    #[test]
    fn the_predicted_reduction_is_the_linear_models() {
        // r = [3, 4], J = [[1], [0]], a step of -3 removes the first residual: 25 -> 16.
        let reduction = predicted_reduction(&[vec![1.0], vec![0.0]], &[3.0, 4.0], &[-3.0]);
        assert!((reduction - 9.0 / 25.0).abs() < 1e-15);
        assert_eq!(predicted_reduction(&[vec![1.0]], &[0.0], &[1.0]), 0.0);
    }

    #[test]
    fn the_step_ratio_is_taken_in_the_marquardt_scaling() {
        let ratio = scaled_step_ratio(&[1.0, 0.0], &[10.0, 10.0], &[4.0, 1.0]);
        assert!((ratio - (4.0_f64 / 500.0).sqrt()).abs() < 1e-15);
        assert_eq!(scaled_step_ratio(&[1.0], &[0.0], &[1.0]), f64::INFINITY);
    }

    #[test]
    fn the_tests_run_in_their_order() {
        let step = |actual, predicted, ratio| {
            Some(AcceptedStep {
                actual,
                predicted,
                ratio,
            })
        };
        assert_eq!(
            stop_reason(1e-8, 1e-7, 1e-2, None),
            Some(StopReason::Target)
        );
        assert_eq!(stop_reason(0.1, 1e-7, 1e8, None), Some(StopReason::Damping));
        assert_eq!(stop_reason(0.1, 1e-7, 1e-2, None), None);
        assert_eq!(
            stop_reason(0.1, 1e-7, 1e-2, step(1e-9, 1e-9, 1.0)),
            Some(StopReason::Reduction)
        );
        // A gain well above what the model predicts is not a stall.
        assert_eq!(stop_reason(0.1, 1e-7, 1e-2, step(1e-9, 1e-10, 1.0)), None);
        assert_eq!(
            stop_reason(0.1, 1e-7, 1e-2, step(1e-3, 1e-3, 1e-9)),
            Some(StopReason::Step)
        );
        assert_eq!(stop_reason(0.1, 1e-7, 1e-2, step(1e-3, 1e-3, 1e-3)), None);
    }
}
