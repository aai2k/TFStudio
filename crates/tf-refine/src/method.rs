//! The refinement methods of the Refinement window.

/// How a run moves the thicknesses. Every method minimizes the same merit over the same
/// variables, with the same bounds and locked layers; they differ in the step.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum Method {
    /// Damped least squares, the Levenberg-Marquardt step on the Jacobian.
    #[default]
    DampedLeastSquares,
    /// Newton with the exact Hessian where it is worked out, damped until it is positive definite.
    Newton,
    /// Newton in a trust region of its own radius, with Lin and More's projected search.
    TrustRegionNewton,
    /// Newton with the step found by truncated conjugate gradients on Hessian-vector products.
    NewtonCg,
    /// Newton with the layer-thickness limits as hard constraints of a quadratic program.
    Sqp,
    /// Polak-Ribiere conjugate gradients with a projected line search.
    ConjugateGradient,
    /// Differential evolution (Storn and Price 1997), a population search without gradients.
    DifferentialEvolution,
    /// Simulated annealing (Kirkpatrick, Gelatt and Vecchi 1983), a search without gradients.
    SimulatedAnnealing,
}

impl Method {
    /// The name the app uses: `dls`, `newton`, `trust-region`, `newton-cg`, `sqp`, `cg`, `de` or
    /// `sa`.
    pub fn name(self) -> &'static str {
        match self {
            Method::DampedLeastSquares => "dls",
            Method::Newton => "newton",
            Method::TrustRegionNewton => "trust-region",
            Method::NewtonCg => "newton-cg",
            Method::Sqp => "sqp",
            Method::ConjugateGradient => "cg",
            Method::DifferentialEvolution => "de",
            Method::SimulatedAnnealing => "sa",
        }
    }

    /// The method of an app name, none for a name no method has.
    pub fn from_name(name: &str) -> Option<Method> {
        Method::ALL.into_iter().find(|m| m.name() == name)
    }

    /// Every method, in the order the app lists them.
    pub const ALL: [Method; 8] = [
        Method::DampedLeastSquares,
        Method::Newton,
        Method::TrustRegionNewton,
        Method::NewtonCg,
        Method::Sqp,
        Method::ConjugateGradient,
        Method::DifferentialEvolution,
        Method::SimulatedAnnealing,
    ];

    /// Whether a run draws random numbers, so that its seed matters.
    pub fn is_stochastic(self) -> bool {
        matches!(
            self,
            Method::DifferentialEvolution | Method::SimulatedAnnealing
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_method_is_found_by_its_name() {
        for method in Method::ALL {
            assert_eq!(Method::from_name(method.name()), Some(method));
        }
        assert_eq!(Method::from_name("lbfgs"), None);
    }
}
