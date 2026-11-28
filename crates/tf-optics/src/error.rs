use tf_design::DesignError;
use tmmcore::TmmError;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum OpticsError {
    /// A material of the design that does not resolve, or a file that does not read.
    #[error(transparent)]
    Design(#[from] DesignError),
    /// The kernel refused the stack: a wavelength or angle that is not a number, or a
    /// material with no real, positive index at a wavelength of the grid.
    #[error(transparent)]
    Kernel(#[from] TmmError),
    /// A wavelength range and step that give more points than memory holds.
    #[error("the wavelength range and step give more points than can be held")]
    GridTooLarge,
}
