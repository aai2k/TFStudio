//! Optical constants: dispersion formulas, n,k tables and the built-in library.
//!
//! [`Catalogs`] hold the materials a user keeps, in the form of TFStudio's catalog
//! files, and decide when two records are one material.
//!
//! A material is a formula with its coefficients, or a table of n and k with its
//! interpolation rule and an optional dispersion fit it is read through inside the
//! range the fit states, plus an optional k table beside a formula. It gives the
//! complex index n + ik at a wavelength; the numbers it gives are held to the
//! JavaScript TFStudio's by the tests in `tests/`.
//!
//! # Conventions
//!
//! - Complex index `n + ik` with `k >= 0`, the convention of `tmmcore`.
//! - Wavelengths of a material are in nm, as the rest of the program has them.
//!   A formula takes its wavelength in µm, and a record's k table and stated range
//!   are in µm, as in the catalog files.
//! - Where a formula gives no real, positive n the material has no index there:
//!   [`Material::nk`] returns NaN for n and [`Material::index_at`] an error. No
//!   stand-in value is given.
//! - [`Material::dispersion`] gives n and k with their first three derivatives with
//!   respect to the vacuum wavelength in nm, exactly: a formula in Taylor series
//!   arithmetic, a table from the cubic or the line of its piece, a table inside the
//!   range of an active dispersion fit from the fit.
//!
//! All arithmetic is `f64`.

mod catalog;
mod color;
mod error;
mod fit;
mod formula;
mod formula_series;
mod interpolation;
mod library;
mod material;
mod model;
mod range;
mod record;
mod series;

pub use catalog::{Catalog, Catalogs, from_another_catalog, same_dispersion};
pub use color::nd_color;
pub use error::MaterialError;
pub use formula::{Formula, RII_FORMULA_OFFSET};
pub use interpolation::{Interpolation, Interpolator, KnotSide, Sample};
pub use library::{GROUPS, Library};
pub use material::{Dispersion, Material, Nk};
pub use model::{Model, ModelPart};
pub use range::{
    Offender, RangeCoverage, UncoveredRegion, clamp_lambda_to_covered, clamp_to_covered,
    materials_range_coverage, range_exceeds, uncovered_material_regions,
};
pub use record::{KRow, MaterialRecord};
