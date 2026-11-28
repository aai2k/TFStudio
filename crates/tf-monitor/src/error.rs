use thiserror::Error;

/// Why a worksheet or a signal cannot be worked out.
#[derive(Debug, Error)]
pub enum MonitorError {
    /// A material of the run has no real, positive index at the wavelength the run needs it at,
    /// so there is no quarter wave and no signal.
    #[error("Material {material_id} has no refractive index at {lambda_nm} nm")]
    NoIndex { material_id: String, lambda_nm: f64 },
    /// A material of the design that does not resolve.
    #[error(transparent)]
    Design(#[from] tf_design::DesignError),
    /// The transfer-matrix kernel refused a stack.
    #[error(transparent)]
    Optics(#[from] tf_optics::OpticsError),
    /// A setting that is not usable.
    #[error("{0}")]
    Settings(String),
    #[error("Monitoring simulation stopped")]
    Stopped,
}

impl MonitorError {
    /// The code the windows tell a missing index by.
    pub fn code(&self) -> Option<&'static str> {
        matches!(self, MonitorError::NoIndex { .. }).then_some("MATERIAL_HAS_NO_INDEX")
    }
}
