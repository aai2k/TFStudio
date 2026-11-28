use thiserror::Error;

/// Why a filter cannot be designed or measured.
#[derive(Debug, Error)]
pub enum FilterError {
    /// A request that cannot be read: a field missing or of the wrong kind.
    #[error("{0}")]
    Request(String),
    /// The setup cannot be built: no index at the design wavelength, or mirrors and spacers that do not match.
    #[error("{0}")]
    Setup(String),
    /// A material of the setup that does not resolve.
    #[error(transparent)]
    Design(#[from] tf_design::DesignError),
    /// The transfer-matrix kernel refused a stack.
    #[error(transparent)]
    Tmm(#[from] tmmcore::TmmError),
}
