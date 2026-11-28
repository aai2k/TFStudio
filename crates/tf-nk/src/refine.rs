//! A seeded dispersion model and the film thickness refined together against the measurement,
//! through the exact transfer-matrix model: the only step that sees the real sample geometry,
//! angle of incidence and polarization. Everything before it hands it a starting point in the
//! right interference order.

use crate::fits::{Codec, Fit, has_pole_in_range};
use crate::lsq::{levenberg_marquardt, sum_squares};
use crate::sample::{SampleEvaluator, SolveChannel, channel_difference, gridded_film};
use num_complex::Complex64;

/// Iterations of a refinement taken to convergence.
pub(crate) const REFINEMENT_ITERATIONS: usize = 120;
/// The residual of a model that cannot be evaluated: larger than any real one, and as long as
/// a real one so the Jacobian keeps its shape.
const REJECTED_RESIDUAL: f64 = 1e3;
/// Relative step of the finite differences behind the refinement's Jacobian, floored at one.
const JACOBIAN_STEP: f64 = 1e-6;

/// The film of a fit at the channels' wavelengths.
pub(crate) fn film_from_fit(fit: &Fit, lambdas: &[f64]) -> Vec<Complex64> {
    lambdas
        .iter()
        .map(|&lambda| {
            let (n, k) = fit.nk(lambda);
            Complex64::new(n, k)
        })
        .collect()
}

/// The measurement and sample a refinement is judged against.
#[derive(Clone, Copy)]
pub(crate) struct Measured<'a> {
    pub channels: &'a [SolveChannel],
    pub sample: &'a SampleEvaluator<'a>,
}

impl Measured<'_> {
    fn lambdas(&self) -> &[f64] {
        &self.channels[0].conditions.lambdas
    }

    fn residual_length(&self) -> usize {
        self.channels.iter().map(|c| c.values.len()).sum()
    }
}

/// A refinement's parameter vector and what it decodes to: `ln d` first unless the thickness is
/// held, then the model's own parameters. The thickness travels as its logarithm so no step
/// takes it through zero and a one percent change costs the same anywhere.
pub(crate) struct Problem {
    codec: Codec,
    fix_thickness: bool,
    held_thickness_nm: f64,
    bounds_nm: Option<[f64; 2]>,
    range_nm: [f64; 2],
}

impl Problem {
    fn decode(&self, values: &[f64]) -> (f64, Fit) {
        if self.fix_thickness {
            (self.held_thickness_nm, self.codec.decode(values))
        } else {
            (values[0].exp(), self.codec.decode(&values[1..]))
        }
    }

    /// A trial that cannot be evaluated, or has left the scanned bracket: the optimizer is free
    /// in `ln d`, and an opaque film gives it no gradient to hold it anywhere.
    fn unusable(&self, trial_nm: f64, fit: &Fit) -> bool {
        let out_of_bounds = !self.fix_thickness
            && self
                .bounds_nm
                .is_some_and(|[low, high]| trial_nm < low || trial_nm > high);
        crate::numeric::not_above(trial_nm, 0.0)
            || !trial_nm.is_finite()
            || out_of_bounds
            || has_pole_in_range(fit, self.range_nm)
    }

    pub fn residual(&self, measured: Measured, values: &[f64]) -> Vec<f64> {
        let (trial, fit) = self.decode(values);
        if self.unusable(trial, &fit) {
            return vec![REJECTED_RESIDUAL; measured.residual_length()];
        }
        let calculated = measured
            .sample
            .evaluate(&film_from_fit(&fit, measured.lambdas()), trial);
        let mut residual = Vec::with_capacity(measured.residual_length());
        for (index, channel) in measured.channels.iter().enumerate() {
            for point in 0..channel.values.len() {
                let error = channel_difference(
                    channel.quantity,
                    calculated[index][point],
                    channel.values[point],
                );
                residual.push(if error.is_finite() {
                    error
                } else {
                    REJECTED_RESIDUAL
                });
            }
        }
        residual
    }

    /// The Jacobian of the residual from three spectrum evaluations however many parameters the
    /// model has: each wavelength depends on the model only through n and k there, so moving n
    /// at every wavelength at once gives d/dn everywhere, k likewise, and the model's own dn/dp
    /// and dk/dp come in closed form. Only the metal models, whose codec gives derivatives,
    /// take this path; the dielectrics keep parameter-wise differences.
    fn spectrum_jacobian(
        &self,
        measured: Measured,
        values: &[f64],
        residual: &[f64],
    ) -> Vec<Vec<f64>> {
        let (thickness, fit) = self.decode(values);
        if self.unusable(thickness, &fit) {
            return vec![vec![0.0; values.len()]; residual.len()];
        }
        let model_values = if self.fix_thickness {
            values
        } else {
            &values[1..]
        };
        let model: Vec<_> = measured
            .lambdas()
            .iter()
            .map(|&lambda| self.codec.derivatives(model_values, lambda))
            .collect();
        let n: Vec<f64> = model.iter().map(|p| p.n).collect();
        let k: Vec<f64> = model.iter().map(|p| p.k).collect();
        let step = |value: f64| JACOBIAN_STEP * crate::numeric::max(1.0, value.abs());
        let step_n: Vec<f64> = n.iter().map(|v| step(*v)).collect();
        let step_k: Vec<f64> = k.iter().map(|v| step(*v)).collect();
        let at = |indices: &[f64], extinctions: &[f64], d: f64| {
            measured
                .sample
                .evaluate(&gridded_film(indices, extinctions), d)
        };
        let calculated = at(&n, &k, thickness);
        let shifted_n: Vec<f64> = n.iter().zip(&step_n).map(|(v, s)| v + s).collect();
        let shifted_k: Vec<f64> = k.iter().zip(&step_k).map(|(v, s)| v + s).collect();
        let by_n = at(&shifted_n, &k, thickness);
        let by_k = at(&n, &shifted_k, thickness);
        let by_thickness =
            (!self.fix_thickness).then(|| at(&n, &k, thickness * JACOBIAN_STEP.exp()));
        let finite = |value: f64| if value.is_finite() { value } else { 0.0 };

        let mut jacobian = Vec::with_capacity(residual.len());
        for (index, channel) in measured.channels.iter().enumerate() {
            for point in 0..channel.values.len() {
                let slope = |shifted: &[Vec<f64>], size: f64| {
                    finite(
                        channel_difference(
                            channel.quantity,
                            shifted[index][point],
                            calculated[index][point],
                        ) / size,
                    )
                };
                let by_index = slope(&by_n, step_n[point]);
                let by_extinction = slope(&by_k, step_k[point]);
                let mut row = Vec::with_capacity(values.len());
                if let Some(by_thickness) = &by_thickness {
                    row.push(slope(by_thickness, JACOBIAN_STEP));
                }
                let derivatives = &model[point];
                for parameter in 0..derivatives.dn.len() {
                    row.push(finite(
                        by_index * derivatives.dn[parameter]
                            + by_extinction * derivatives.dk[parameter],
                    ));
                }
                jacobian.push(row);
            }
        }
        jacobian
    }

    pub fn labels(&self) -> Vec<String> {
        let mut labels = if self.fix_thickness {
            Vec::new()
        } else {
            vec!["ln d".to_string()]
        };
        labels.extend(self.codec.labels());
        labels
    }
}

/// A refined model and thickness, with the problem they solve so their spread can be read.
pub(crate) struct Refined {
    pub thickness_nm: f64,
    pub fit: Fit,
    pub parameters: Vec<f64>,
    pub cost: f64,
    pub rms: f64,
    pub problem: Problem,
}

/// What a refinement is run with besides its seed.
#[derive(Clone, Copy)]
pub(crate) struct RefineSettings {
    pub thickness_nm: f64,
    pub fix_thickness: bool,
    pub bounds_nm: Option<[f64; 2]>,
    pub range_nm: [f64; 2],
    pub iterations: usize,
}

/// Refines `seed_fit` and the thickness together against the measurement.
pub(crate) fn refine(measured: Measured, seed_fit: Fit, settings: RefineSettings) -> Refined {
    let problem = Problem {
        codec: Codec::new(seed_fit),
        fix_thickness: settings.fix_thickness,
        held_thickness_nm: settings.thickness_nm,
        bounds_nm: settings.bounds_nm,
        range_nm: settings.range_nm,
    };
    let mut initial = if settings.fix_thickness {
        Vec::new()
    } else {
        vec![settings.thickness_nm.ln()]
    };
    initial.extend(problem.codec.encode());
    let residual_at = |values: &[f64]| problem.residual(measured, values);
    let jacobian_at =
        |values: &[f64], residual: &[f64]| problem.spectrum_jacobian(measured, values, residual);
    let solution = levenberg_marquardt(
        &initial,
        &residual_at,
        settings.iterations,
        problem
            .codec
            .has_derivatives()
            .then_some(&jacobian_at as &dyn Fn(&[f64], &[f64]) -> Vec<Vec<f64>>),
    );
    let cost = sum_squares(&residual_at(&solution));
    let (thickness_nm, fit) = problem.decode(&solution);
    Refined {
        thickness_nm,
        fit,
        rms: (cost / measured.residual_length() as f64).sqrt(),
        cost,
        parameters: solution,
        problem,
    }
}
