use thiserror::Error;

/// Why a synthesis cannot start or go on.
#[derive(Debug, Error)]
pub enum SynthError {
    /// A material of the design or of the pool does not resolve, or a row of the merit function
    /// cannot be scored.
    #[error(transparent)]
    Merit(#[from] tf_merit::MeritError),
    /// The refinement between insertions failed.
    #[error(transparent)]
    Refine(#[from] tf_refine::RefineError),
    /// The design holds no enabled row to fit, once the rows a synthesis leaves out are gone.
    #[error("The merit function has no row for a synthesis to fit.")]
    NoRows,
    /// The pool of materials is empty.
    #[error("The pool has no material to build the coating from.")]
    NoMaterials,
    /// A setting a run cannot take.
    #[error("Settings: {0}")]
    Settings(String),
    /// A layer of the coating the run works on is locked, and the moves delete and melt any layer.
    #[error("A layer of the coating is locked, and the moves delete and melt any layer.")]
    Locked,
    /// The run was stopped before it ended. The generations it had accepted were reported.
    #[error("The run was stopped.")]
    Stopped,
}
