use thiserror::Error;

/// Why a run or a trial's curve cannot be worked out.
#[derive(Debug, Error)]
pub enum MonteCarloError {
    /// A request that cannot be read: a field missing or of the wrong kind.
    #[error("{0}")]
    Request(String),
    /// A material of the design that does not resolve.
    #[error(transparent)]
    Design(#[from] tf_design::DesignError),
    /// The transfer-matrix kernel refused a stack.
    #[error(transparent)]
    Optics(#[from] tf_optics::OpticsError),
}
