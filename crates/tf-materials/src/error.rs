use thiserror::Error;

#[derive(Debug, Error, PartialEq)]
pub enum MaterialError {
    #[error("material {id}: dispersion formula {number} is not one that is evaluated")]
    UnsupportedFormula { id: String, number: i64 },
    #[error("material {id}: no row of its n,k table has a wavelength and an n")]
    EmptyTable { id: String },
    #[error("material {id}: coefficient {index} is not finite")]
    NonFiniteCoefficient { id: String, index: usize },
    #[error("material {id}: its active dispersion fit states no range or no model that is read")]
    DispersionFit { id: String },
    /// Where a formula has no real, positive n, or a table is read at a
    /// wavelength that is not a number.
    #[error("material {id} has no refractive index at {lambda_nm} nm")]
    NoIndex { id: String, lambda_nm: f64 },
    #[error("material catalog: {0}")]
    Catalog(String),
}
