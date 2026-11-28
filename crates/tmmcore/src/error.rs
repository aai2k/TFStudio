use thiserror::Error;

/// Where in a stack a bad input sits.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Location {
    Incident,
    Substrate,
    /// A layer, counted from 0 on the incident side.
    Layer(usize),
    /// A material a needle scan tries, counted from 0 in the order given.
    Candidate(usize),
}

impl std::fmt::Display for Location {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Location::Incident => f.write_str("the incident medium"),
            Location::Substrate => f.write_str("the substrate"),
            Location::Layer(i) => write!(f, "layer {i}"),
            Location::Candidate(i) => write!(f, "candidate {i}"),
        }
    }
}

#[derive(Debug, Error, PartialEq)]
pub enum TmmError {
    #[error("wavelength must be finite and positive, got {0} nm")]
    InvalidWavelength(f64),
    #[error("angle of incidence must be finite, got {0} degrees")]
    InvalidAngle(f64),
    #[error("angular frequency must be finite and positive, got {0}")]
    InvalidFrequency(f64),
    #[error("refractive index of {0} is not finite")]
    InvalidIndex(Location),
    /// NaN, zero and negative thicknesses are not errors: such a layer is absent.
    #[error("thickness of layer {0} is infinite")]
    InvalidThickness(usize),
    #[error("a needle's position inside a layer must be finite, got {0}")]
    InvalidFraction(f64),
    #[error("{what} has {found} entries, expected {expected}")]
    GridLength {
        what: &'static str,
        expected: usize,
        found: usize,
    },
}
