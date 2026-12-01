use std::path::PathBuf;
use tf_materials::MaterialError;
use thiserror::Error;

/// Why a design file could not be read or written, or a material of a design
/// could not be had. The texts of the first five are the JavaScript app's.
#[derive(Debug, Error)]
pub enum DesignError {
    #[error("Could not read {}: {source}", path.display())]
    Read {
        path: PathBuf,
        source: std::io::Error,
    },
    #[error("Could not write {}: {source}", path.display())]
    Write {
        path: PathBuf,
        source: std::io::Error,
    },
    /// The bytes are not text in UTF-8, or in UTF-16 with or without a byte order mark.
    #[error("Could not read design: the file is not UTF-8 or UTF-16 text")]
    Encoding,
    #[error("Could not read design: {0}")]
    Json(String),
    #[error("File is not a valid TFStudio design.")]
    NotADesign,
    #[error("This design names no substrate material, so it cannot be evaluated.")]
    NoSubstrateMaterial,
    #[error("This design's {side} is not a list of layers.")]
    LayersNotAList { side: &'static str },
    #[error("This design has a layer in {side} that is not a layer.")]
    LayerNotALayer { side: &'static str },
    #[error("This design's environments are not a list of environments, environment 1 first.")]
    Environments,
    /// A field this crate models holds a value of another type.
    #[error("This design is not in the .tfs format: {0}")]
    Shape(String),
    /// An id that is not in the built-in library and that the design carries no
    /// definition of. Resolving it to Air would give the spectrum of a coating nobody
    /// designed.
    #[error("Unresolved design material: {id}")]
    MissingMaterial { id: String },
    /// A definition the design carries that does not give optical constants here.
    #[error("Material {id} of this design cannot be computed: {source}")]
    UncomputableMaterial { id: String, source: MaterialError },
    /// An edit names a layer the design does not have.
    #[error("This design has no layer {id}.")]
    NoSuchLayer { id: String },
    /// A locked layer keeps its thickness.
    #[error("Layer {id} is locked, so its thickness stays as it is.")]
    LayerLocked { id: String },
    /// A value an edit was given is not a number that can be used there.
    #[error("The {what} is not a usable number.")]
    InvalidValue { what: &'static str },
    #[error("The trial's {field} does not match the saved layers.")]
    TrialDraws { field: &'static str },
    /// A new layer is a quarter wave at the reference wavelength, which needs the
    /// index of its material there.
    #[error("{id} has no refractive index at {lambda_nm} nm, the reference wavelength.")]
    NoIndexAtReference { id: String, lambda_nm: f64 },
}
