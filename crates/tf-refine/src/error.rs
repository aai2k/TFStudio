use thiserror::Error;

/// Why a refinement cannot start or go on.
#[derive(Debug, Error)]
pub enum RefineError {
    /// A material of the design does not resolve, or a row of the merit function cannot be
    /// scored.
    #[error(transparent)]
    Merit(#[from] tf_merit::MeritError),
    /// A setting of a run that it cannot take.
    #[error("Refinement settings: {0}.")]
    Settings(String),
}
