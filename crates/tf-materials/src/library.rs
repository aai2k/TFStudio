use crate::error::MaterialError;
use crate::material::Material;
use crate::record::MaterialRecord;
use serde::Deserialize;
use std::sync::OnceLock;

/// The groups of the built-in library, in the order a material list shows them.
pub const GROUPS: [&str; 7] = [
    "Ambient",
    "Substrate",
    "Plastic",
    "Dielectric",
    "Semiconductor",
    "Metal",
    "TCO",
];

/// The built-in library as catalog records, written by
/// `tools/reference/materials.mjs` from the JavaScript app's material modules.
/// Table and formula pages come from the refractiveindex.info database (CC0).
const BUILTIN_JSON: &str = include_str!("../data/builtin.json");

#[derive(Deserialize)]
struct CatalogFile {
    materials: Vec<MaterialRecord>,
}

/// An ordered set of materials, looked up by id.
#[derive(Clone, Debug)]
pub struct Library {
    materials: Vec<Material>,
}

impl Library {
    /// The built-in library: Air, the media water, NOA 61 and EVA, and the glasses,
    /// dielectrics, semiconductors, metals and ITO the app starts with.
    pub fn builtin() -> &'static Library {
        static BUILTIN: OnceLock<Library> = OnceLock::new();
        BUILTIN.get_or_init(|| {
            Library::from_json(BUILTIN_JSON)
                .expect("the embedded built-in library is valid; a test reads it")
        })
    }

    /// A library from the text of a catalog file: an object with a `materials`
    /// array of records.
    pub fn from_json(text: &str) -> Result<Library, MaterialError> {
        let file: CatalogFile =
            serde_json::from_str(text).map_err(|e| MaterialError::Catalog(e.to_string()))?;
        let materials = file
            .materials
            .into_iter()
            .map(Material::from_record)
            .collect::<Result<_, _>>()?;
        Ok(Library { materials })
    }

    pub fn materials(&self) -> &[Material] {
        &self.materials
    }

    pub fn get(&self, id: &str) -> Option<&Material> {
        self.materials.iter().find(|m| m.id() == id)
    }
}
