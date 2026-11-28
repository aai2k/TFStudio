use serde::Deserialize;

/// A material as a catalog file stores it, with the field names of TFStudio's
/// catalog JSON. A field this crate does not use is ignored when reading.
///
/// `formula_num` says how n is given: -1 for a table (`tab_data`, rows of
/// `[wavelength nm, n, k]`), a formula number for a formula over `coefficients`
/// with its k from `k_table` (see [`crate::Formula`]).
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MaterialRecord {
    pub id: String,
    pub name: String,
    pub formula_num: i64,
    pub coefficients: Vec<f64>,
    /// Rows of `[wavelength nm, n, k]`. A cell with no number is missing: a row
    /// without a wavelength or an n is left out, a k without a number is 0.
    pub tab_data: Vec<Vec<Option<f64>>>,
    /// k beside a formula, by wavelength in µm.
    pub k_table: Vec<KRow>,
    /// "pchip" or "linear"; PCHIP when absent or anything else.
    pub interp: Option<String>,
    /// The range the material states, in µm. It counts only when `range_declared`
    /// is set: a catalog fills in a placeholder span for a material that states none.
    pub lambda_min: Option<f64>,
    pub lambda_max: Option<f64>,
    pub range_declared: bool,
    pub comment: String,
    /// `#rrggbb`, or `auto` for one derived from the index.
    pub color: Option<String>,
    /// n at the d line (587.6 nm), which the colour of a material with none is derived from.
    pub nd: Option<f64>,
    pub group: Option<String>,
    /// A dispersion fit the material is read through inside its range when its `active` is
    /// set: see [`crate::Material`].
    pub dispersion_fit: Option<serde_json::Value>,
    /// The thermo-mechanical constants the film stress reads (`youngsModulusGPa`,
    /// `poissonsRatio`, `linearExpansionPerK`, `intrinsicStressMPa`, `referenceTemperatureC`,
    /// `surfaceEnergyJm2`, `dnDtPerK`), as the catalog holds them; none for a material with no
    /// known value.
    pub mechanical: Option<serde_json::Value>,
}

/// One row of a k table: wavelength in µm and k.
#[derive(Clone, Debug, Deserialize)]
pub struct KRow {
    pub lam_um: Option<f64>,
    pub k: Option<f64>,
}
