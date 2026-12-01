//! The design as a part: a front coating, a substrate and a back coating with the media
//! around them, and the `.tfs` file that holds it.
//!
//! A design names its materials by id. The ids of the built-in library resolve to it,
//! the catalogs on the computer (read by [`load_catalogs`]) serve the ids that name a
//! catalog material, and a design carries the definition of any other material it uses,
//! so a file opens on another computer; see [`Design::material`].
//!
//! # Conventions
//!
//! - Thicknesses of layers in nm, the substrate's thickness in mm, wavelengths in nm.
//! - Front layers run from the incident medium toward the substrate, back layers from
//!   the substrate toward the exit medium.
//! - Every field of a file that this crate does not model is kept and written back, in
//!   the order the file had it.
//!
//! The numbers and files this crate gives are held to the JavaScript TFStudio's by the
//! tests in `tests/`, which read the design files of its test corpus.

mod catalogs;
mod design;
mod edit;
mod error;
mod file;
mod layer_ops;
mod material_snapshot;
mod materials;
mod text;
mod thermal;
mod trial_design;

pub use catalogs::{CATALOG_FOLDERS, CatalogLoad, load_catalogs, with_catalog_uid};
pub use design::{Design, Extra, Layer, Substrate, new_design_id, new_layer_id};
pub use edit::{DormantReason, Follows, MAX_THICKNESS_NM, Side, SurfaceMode, ThicknessUnit};
pub use error::DesignError;
pub use file::TFS_VERSION;
pub use layer_ops::{cleanup_layers, mirror_layers};
pub use material_snapshot::freeze_materials;
pub use materials::MaterialStatus;
pub use thermal::{TemperatureEffects, ThermalChange, thermal_base_id};
pub use trial_design::{saved_trial_design, trial_offset_base};
