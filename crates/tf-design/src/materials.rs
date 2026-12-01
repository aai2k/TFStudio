//! The materials of a design: which definition an id in it resolves to.

use crate::design::{Design, Layer};
use crate::error::DesignError;
use crate::thermal::{parse_thermal_id, thermal_base_id};
use serde_json::Value;
use std::borrow::Cow;
use tf_materials::{Library, Material, MaterialRecord, from_another_catalog};

/// The prefix of an id of the built-in library.
const BUILTIN_PREFIX: &str = "builtin:";
/// The id of a Herpin equivalent layer's material starts with this.
const HERPIN_PREFIX: &str = "herpin-";
/// The material of a layer with no material, and of an empty id.
const AIR: &str = "Air";
/// How many definitions that shift or mix other ones are followed in a row.
const MAX_SHIFT_DEPTH: usize = 8;

/// What a definition made of two materials makes of them, with its number.
enum Derived {
    /// A linear mix, at this fraction of the second.
    Mix(f64),
    /// The layer of a rough surface of this rms roughness, nm.
    Scatter(f64),
}

/// The two materials a definition makes a rough surface between and the rms roughness in nm:
/// `scatterOf` names the two ids, `sigmaNm` is a number.
fn scatter_of(record: &Value) -> Option<(String, String, f64)> {
    let ids = record.get("scatterOf")?.as_array()?;
    let (first, second) = (ids.first()?.as_str()?, ids.get(1)?.as_str()?);
    Some((first.to_string(), second.to_string(), record.get("sigmaNm")?.as_f64()?))
}

/// The two materials a definition mixes and the fraction of the second: `mixOf` names the two
/// ids, `fraction` is a number.
fn mix_of(record: &Value) -> Option<(String, String, f64)> {
    let ids = record.get("mixOf")?.as_array()?;
    let (first, second) = (ids.first()?.as_str()?, ids.get(1)?.as_str()?);
    Some((first.to_string(), second.to_string(), record.get("fraction")?.as_f64()?))
}

/// The material a definition shifts, and the shifts of n and k: `shiftOf` names the material,
/// `dn` and `dk` are numbers (0 where absent).
fn shift_of(record: &Value) -> Option<(String, f64, f64)> {
    let base = record.get("shiftOf")?.as_str()?;
    let number = |key: &str| record.get(key).and_then(Value::as_f64).unwrap_or(0.0);
    Some((base.to_string(), number("dn"), number("dk")))
}

/// What serves an id of a design.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MaterialStatus {
    /// An empty id, which is Air.
    Unset,
    /// The built-in library, or a catalog on this computer.
    Catalog,
    /// The definition the design carries, no catalog here holding the id.
    Embedded,
    /// The definition the design carries, although a catalog here holds the id with other
    /// n,k: in this design the id means its copy.
    EmbeddedConflict,
    /// Nothing serves it.
    Missing,
}

type Resolution = (Result<Cow<'static, Material>, DesignError>, MaterialStatus);

impl Design {
    /// The material `id` names in this design.
    ///
    /// An id of the built-in library (`builtin:SiO2`, or a bare name such as `BK7`
    /// from designs saved before ids had a prefix) resolves to the library. Any other
    /// id resolves first to a local catalog that contains it, so an edit to the catalog
    /// material reaches every design that uses it;
    /// the definition the design carries under it in `materials` serves an id no
    /// catalog here holds, such as one in a file from another computer, and an id a
    /// catalog holds but whose copy in the design was written from another catalog with
    /// other n,k (see [`tf_materials::from_another_catalog`]). A Herpin id
    /// (`herpin-...`) with no definition resolves to the constant index its layer holds.
    /// An empty id is Air.
    ///
    /// An id that resolves to none of these is an error and not Air, which would
    /// give the spectrum of a coating nobody designed. So is a definition that does
    /// not give optical constants here (see [`tf_materials::Material::from_record`]).
    /// A thermal id applies its real-index transform to the resolved base material.
    pub fn material(&self, id: &str) -> Result<Cow<'static, Material>, DesignError> {
        self.resolve(id).0
    }

    /// What serves `id`: see [`MaterialStatus`].
    pub fn material_status(&self, id: &str) -> MaterialStatus {
        self.resolve(id).1
    }

    fn resolve(&self, id: &str) -> Resolution {
        self.resolve_at(id, 0)
    }

    fn resolve_at(&self, id: &str, depth: usize) -> Resolution {
        match parse_thermal_id(id) {
            Some((scale, offset, base)) if depth < MAX_SHIFT_DEPTH => {
                let (material, status) = self.resolve_at(base, depth + 1);
                let material = material.map(|m| {
                    Cow::Owned(m.into_owned().at_temperature(id, scale, offset))
                });
                (material, status)
            }
            Some(_) => (
                Err(DesignError::MissingMaterial { id: id.to_string() }),
                MaterialStatus::Missing,
            ),
            None => self.resolve_definition(id, depth),
        }
    }

    /// Resolve an id met `depth` derivations deep. A definition that shifts another material
    /// (`shiftOf` with `dn` and `dk`, as the deviated designs of the systematic deviations
    /// write them) is that material with the shifts added to n and k; a chain of them is
    /// followed as far as [`MAX_SHIFT_DEPTH`], which stops one that comes back to itself.
    fn resolve_definition(&self, id: &str, depth: usize) -> Resolution {
        let derived = self.embedded_record(id);
        if let Some((base, dn, dk)) = derived.as_ref().and_then(shift_of) {
            if depth >= MAX_SHIFT_DEPTH {
                return (Err(DesignError::MissingMaterial { id: id.to_string() }), MaterialStatus::Missing);
            }
            let (material, status) = self.resolve_at(&base, depth + 1);
            return (material.map(|m| {
                let shifted = m.shifted(dn, dk);
                let named = derived.as_ref().and_then(|record| record["name"].as_str());
                Cow::Owned(match named {
                    Some(name) => shifted.with_identity(id, name),
                    None => shifted,
                })
            }), status);
        }
        let two = derived.as_ref().and_then(|record| {
            mix_of(record)
                .map(|(a, b, fraction)| (a, b, Derived::Mix(fraction)))
                .or_else(|| scatter_of(record).map(|(a, b, sigma)| (a, b, Derived::Scatter(sigma))))
        });
        if let Some((first, second, how)) = two {
            if depth >= MAX_SHIFT_DEPTH {
                return (Err(DesignError::MissingMaterial { id: id.to_string() }), MaterialStatus::Missing);
            }
            let (a, status) = self.resolve_at(&first, depth + 1);
            let (b, _) = self.resolve_at(&second, depth + 1);
            return match (a, b) {
                (Ok(a), Ok(b)) => {
                    let made = match how {
                        Derived::Mix(fraction) => Material::mixed(&a, &b, fraction),
                        Derived::Scatter(sigma) => Material::scatter_layer(&a, &b, sigma),
                    };
                    (Ok(Cow::Owned(made)), status)
                }
                (Err(error), _) | (_, Err(error)) => (Err(error), MaterialStatus::Missing),
            };
        }
        let library = Library::builtin();
        let served = |found: Result<&'static Material, DesignError>| match found {
            Ok(material) => (Ok(Cow::Borrowed(material)), MaterialStatus::Catalog),
            Err(error) => (Err(error), MaterialStatus::Missing),
        };
        if id.is_empty() {
            let (material, _) = served(builtin(library, AIR, AIR));
            return (material, MaterialStatus::Unset);
        }
        if let Some(name) = id.strip_prefix(BUILTIN_PREFIX) {
            return served(builtin(library, name, id));
        }
        // A bare name of the library is the library's, whatever else the design says.
        if !id.contains(':') && library.get(id).is_some() {
            return served(builtin(library, id, id));
        }
        let record = self.embedded_record(id).or_else(|| self.herpin_record(id));
        let registered = self
            .catalogs
            .as_ref()
            .and_then(|catalogs| Some((catalogs, catalogs.record(id)?)))
            .and_then(|(catalogs, value)| {
                let material = record_from_value(id, value.clone())
                    .ok()
                    .and_then(|r| Material::from_record(r).ok())?;
                Some((catalogs.local_uid(id).map(str::to_string), value, material))
            });
        let conflict = registered.as_ref().is_some_and(|(uid, value, _)| {
            from_another_catalog(record.as_ref(), uid.as_deref(), value)
        });
        let frozen = record.as_ref().is_some_and(|record| record["frozen"].as_bool() == Some(true));
        if let Some((_, _, material)) = registered
            && !conflict && !frozen
        {
            return (Ok(Cow::Owned(material)), MaterialStatus::Catalog);
        }
        match record {
            Some(value) => match record_from_value(id, value).and_then(|record| {
                Material::from_record(record).map_err(|source| DesignError::UncomputableMaterial {
                    id: id.to_string(),
                    source,
                })
            }) {
                Ok(material) => (
                    Ok(Cow::Owned(material)),
                    if conflict {
                        MaterialStatus::EmbeddedConflict
                    } else {
                        MaterialStatus::Embedded
                    },
                ),
                Err(error) => (Err(error), MaterialStatus::Missing),
            },
            None => (
                Err(DesignError::MissingMaterial { id: id.to_string() }),
                MaterialStatus::Missing,
            ),
        }
    }

    /// The material of a layer; a layer with no material is made of Air.
    pub fn layer_material(&self, layer: &Layer) -> Result<Cow<'static, Material>, DesignError> {
        self.material(layer.material.as_deref().unwrap_or(""))
    }

    /// Every id the design computes with that [`Design::material`] cannot give a
    /// material for: the media, the substrate and the layers of both sides, each once,
    /// in the order met. Empty for a design that can be evaluated.
    pub fn unresolved_materials(&self) -> Vec<String> {
        let ids = [
            self.incident_medium(),
            self.exit_medium(),
            self.substrate.material.as_str(),
        ]
        .into_iter()
        .chain(
            self.front_layers
                .iter()
                .chain(&self.back_layers)
                .map(|layer| layer.material.as_deref().unwrap_or("")),
        );
        let mut seen: Vec<&str> = Vec::new();
        let mut unresolved = Vec::new();
        for id in ids {
            if seen.contains(&id) {
                continue;
            }
            seen.push(id);
            if self.material(id).is_err() {
                unresolved.push(id.to_string());
            }
        }
        unresolved
    }

    /// The definition the design carries for `id`, as the file has it.
    pub fn embedded_record(&self, id: &str) -> Option<Value> {
        self.materials.as_ref()?.get(id).cloned()
    }

    /// The material of a Herpin equivalent layer, made from the layer when the file
    /// does not carry it (files of 1.6.3 to 1.8.4 do not): a constant index E with no
    /// absorption, at the reference wavelength the group was collapsed at.
    pub(crate) fn herpin_record(&self, id: &str) -> Option<Value> {
        if !id.starts_with(HERPIN_PREFIX) {
            return None;
        }
        let layer = self
            .front_layers
            .iter()
            .chain(&self.back_layers)
            .find(|layer| {
                layer.material.as_deref().map(thermal_base_id) == Some(id)
                    && layer.other.get("herpin").and_then(|h| h.get("version"))
                        == Some(&Value::from(1))
            })?;
        let herpin = layer.other.get("herpin")?;
        let index = herpin.get("equivalentIndex")?.as_f64()?;
        if !(index.is_finite() && index > 0.0) {
            return None;
        }
        let reference = herpin.get("referenceWavelength").and_then(Value::as_f64);
        Some(serde_json::json!({
            "id": id,
            "name": format!("Herpin E={index:.6} @ {} nm", reference.unwrap_or(f64::NAN)),
            "color": "#8b5cf6",
            "group": "Herpin",
            "formulaNum": -1,
            "coefficients": [],
            "kTable": [],
            "tabData": [[1, index, 0], [10_000_000, index, 0]],
        }))
    }
}

/// The library's material called `name`, for the design's id `id`, which is the name
/// as written in the file, with its prefix.
fn builtin(
    library: &'static Library,
    name: &str,
    id: &str,
) -> Result<&'static Material, DesignError> {
    library
        .get(name)
        .ok_or_else(|| DesignError::MissingMaterial { id: id.to_string() })
}

fn record_from_value(id: &str, value: Value) -> Result<MaterialRecord, DesignError> {
    serde_json::from_value(value).map_err(|e| DesignError::UncomputableMaterial {
        id: id.to_string(),
        source: tf_materials::MaterialError::Catalog(e.to_string()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn design(extra: Value) -> Design {
        let mut file = json!({
            "substrate": { "material": "BK7", "thickness": 1 },
            "incidentMedium": "Air", "exitMedium": "Air",
            "frontLayers": [], "backLayers": [],
        });
        file.as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        Design::from_json(&file.to_string()).unwrap()
    }

    #[test]
    fn a_definition_that_shifts_another_material_gives_its_index_shifted() {
        let d = design(json!({ "materials": {
            "shifted": { "id": "shifted", "shiftOf": "builtin:SiO2", "dn": 0.01, "dk": 0.002 },
            "again": { "id": "again", "shiftOf": "shifted", "dn": 0.01 },
            "loop": { "id": "loop", "shiftOf": "loop", "dn": 0.01 },
            "missing": { "id": "missing", "shiftOf": "nowhere", "dn": 0.01 },
        } }));
        let base = d.material("builtin:SiO2").unwrap().nk(550.0);
        let once = d.material("shifted").unwrap().nk(550.0);
        assert!((once.n - base.n - 0.01).abs() < 1e-15 && (once.k - 0.002).abs() < 1e-15);
        assert!((d.material("again").unwrap().nk(550.0).n - base.n - 0.02).abs() < 1e-15);
        assert!(d.material("loop").is_err());
        assert!(d.material("missing").is_err());
        assert_eq!(d.material_status("shifted"), MaterialStatus::Catalog);
    }

    #[test]
    fn a_definition_that_mixes_two_materials_gives_the_linear_mix() {
        let d = design(json!({ "materials": {
            "half": { "id": "half", "mixOf": ["builtin:SiO2", "builtin:TiO2"], "fraction": 0.25 },
            "of_mixes": { "id": "of_mixes", "mixOf": ["half", "builtin:TiO2"], "fraction": 0.5 },
            "broken": { "id": "broken", "mixOf": ["builtin:SiO2", "nowhere"], "fraction": 0.5 },
            "loop": { "id": "loop", "mixOf": ["loop", "builtin:SiO2"], "fraction": 0.5 },
        } }));
        let (a, b) = (
            d.material("builtin:SiO2").unwrap().nk(550.0),
            d.material("builtin:TiO2").unwrap().nk(550.0),
        );
        let half = d.material("half").unwrap().nk(550.0);
        assert!((half.n - (0.75 * a.n + 0.25 * b.n)).abs() < 1e-15);
        assert!((half.k - (0.75 * a.k + 0.25 * b.k)).abs() < 1e-15);
        let of_mixes = d.material("of_mixes").unwrap().nk(550.0);
        assert!((of_mixes.n - (0.5 * half.n + 0.5 * b.n)).abs() < 1e-15);
        assert!(d.material("broken").is_err());
        assert!(d.material("loop").is_err());
    }

    #[test]
    fn a_definition_of_a_rough_surface_gives_the_single_layer_model() {
        let d = design(json!({ "materials": {
            "rough": { "id": "rough", "scatterOf": ["builtin:SiO2", "builtin:TiO2"], "sigmaNm": 3.0 },
            "loop": { "id": "loop", "scatterOf": ["loop", "builtin:SiO2"], "sigmaNm": 3.0 },
        } }));
        let (a, b) = (
            d.material("builtin:SiO2").unwrap().nk(550.0).n,
            d.material("builtin:TiO2").unwrap().nk(550.0).n,
        );
        let layer = d.material("rough").unwrap().nk(550.0);
        let n = ((a * a + b * b) / 2.0).sqrt();
        // Carniglia and Jensen, Appl. Opt. 41, 3167 (2002), Eqs. 16 and 43, d = 2 sigma.
        let k = std::f64::consts::PI * (a - b).powi(2) * (a + b) * 6.0 / (4.0 * n * 550.0);
        assert!((layer.n - n).abs() < 1e-15 && (layer.k - k).abs() < 1e-15);
        assert!(layer.k > 0.0);
        assert!(d.material("loop").is_err());
    }

    #[test]
    fn built_in_ids_resolve_with_or_without_the_prefix() {
        let d = design(json!({}));
        for id in ["builtin:SiO2", "SiO2", "BK7", "builtin:BK7", "Air", ""] {
            assert!(d.material(id).is_ok(), "{id}");
        }
        assert_eq!(d.material("").unwrap().id(), "Air");
        assert_eq!(d.material("builtin:SiO2").unwrap().id(), "SiO2");
    }

    #[test]
    fn an_id_the_library_does_not_hold_is_an_error_not_air() {
        let d = design(json!({}));
        for id in ["builtin:Custom", "user_lab:Ta2O5", "agf:N-BK7", "Custom"] {
            assert!(
                matches!(d.material(id), Err(DesignError::MissingMaterial { .. })),
                "{id}"
            );
        }
    }

    #[test]
    fn a_definition_the_design_carries_serves_its_id() {
        let d = design(json!({ "materials": { "user_lab:Glass": {
            "id": "Glass", "name": "Glass", "formulaNum": 102, "coefficients": [1.7],
        }}}));
        let m = d.material("user_lab:Glass").unwrap();
        assert_eq!(m.nk(550.0).n, 1.7);
    }

    fn lab_catalog(index: f64, uid: Option<&str>) -> std::sync::Arc<tf_materials::Catalogs> {
        let mut file = json!({
            "id": "user_lab", "name": "Lab", "source": "user",
            "materials": { "Glass": { "id": "Glass", "name": "Lab glass", "formulaNum": 102, "coefficients": [index] } },
        });
        if let Some(uid) = uid {
            file["uid"] = uid.into();
        }
        let mut catalogs = tf_materials::Catalogs::new();
        catalogs.insert(tf_materials::Catalog::from_value(file).unwrap());
        std::sync::Arc::new(catalogs)
    }

    fn lab_design(
        copy: Option<Value>,
        catalogs: Option<std::sync::Arc<tf_materials::Catalogs>>,
    ) -> Design {
        let mut d = design(match copy {
            Some(record) => json!({ "materials": { "user_lab:Glass": record } }),
            None => json!({}),
        });
        d.catalogs = catalogs;
        d
    }

    #[test]
    fn a_catalog_on_this_computer_serves_its_ids_and_an_edit_of_it_reaches_the_design() {
        let copy =
            json!({ "id": "Glass", "name": "copy", "formulaNum": 102, "coefficients": [1.5] });
        // No catalog: the copy serves, or nothing does.
        let d = lab_design(Some(copy.clone()), None);
        assert_eq!(d.material("user_lab:Glass").unwrap().nk(550.0).n, 1.5);
        assert_eq!(
            d.material_status("user_lab:Glass"),
            MaterialStatus::Embedded
        );
        assert_eq!(
            lab_design(None, None).material_status("user_lab:Glass"),
            MaterialStatus::Missing
        );
        // A catalog that holds the id comes first, whatever the copy says: an unstamped copy follows it.
        let d = lab_design(Some(copy), Some(lab_catalog(1.7, Some("mine"))));
        assert_eq!(d.material("user_lab:Glass").unwrap().nk(550.0).n, 1.7);
        assert_eq!(
            d.material("user_lab:Glass").unwrap().record().name,
            "Lab glass"
        );
        assert_eq!(d.material_status("user_lab:Glass"), MaterialStatus::Catalog);
        // With no copy at all, the catalog serves it.
        let d = lab_design(None, Some(lab_catalog(1.7, None)));
        assert_eq!(d.material("user_lab:Glass").unwrap().nk(550.0).n, 1.7);
        assert!(d.unresolved_materials().is_empty());
        // A catalog that does not hold the id does not serve it.
        let mut other = lab_design(None, Some(lab_catalog(1.7, None)));
        other.front_layers = vec![crate::Layer::new("user_lab:Other", 10.0)];
        assert_eq!(other.unresolved_materials(), ["user_lab:Other"]);
    }

    #[test]
    fn a_copy_written_from_another_catalog_with_other_n_k_is_the_designs_own() {
        let copy = |index: f64| {
            json!({
                "id": "Glass", "name": "copy", "catalogUid": "theirs", "formulaNum": 102, "coefficients": [index],
            })
        };
        // Another catalog's stamp and other n,k: the design keeps its copy, and says so.
        let d = lab_design(Some(copy(1.5)), Some(lab_catalog(1.7, Some("mine"))));
        assert_eq!(d.material("user_lab:Glass").unwrap().nk(550.0).n, 1.5);
        assert_eq!(
            d.material_status("user_lab:Glass"),
            MaterialStatus::EmbeddedConflict
        );
        // The same n,k under another stamp is one material, and follows this catalog.
        let d = lab_design(Some(copy(1.7)), Some(lab_catalog(1.7, Some("mine"))));
        assert_eq!(d.material_status("user_lab:Glass"), MaterialStatus::Catalog);
        // A user catalog with no stamp on disk counts as stamped, as the JavaScript app
        // stamps it when it loads it: the copy of another catalog is the design's own.
        let d = lab_design(Some(copy(1.5)), Some(lab_catalog(1.7, None)));
        assert_eq!(
            d.material_status("user_lab:Glass"),
            MaterialStatus::EmbeddedConflict
        );
        // A library catalog has no stamp, and is followed.
        let mut catalogs = tf_materials::Catalogs::new();
        catalogs.insert(
            tf_materials::Catalog::from_value(json!({
                "id": "user_lab", "source": "library",
                "materials": { "Glass": { "formulaNum": 102, "coefficients": [1.7] } },
            }))
            .unwrap(),
        );
        let d = lab_design(Some(copy(1.5)), Some(std::sync::Arc::new(catalogs)));
        assert_eq!(d.material("user_lab:Glass").unwrap().nk(550.0).n, 1.7);
    }

    #[test]
    fn a_catalog_entry_that_cannot_be_computed_is_not_served_and_the_copy_is() {
        let mut catalogs = tf_materials::Catalogs::new();
        catalogs.insert(
            tf_materials::Catalog::from_value(json!({
                "id": "user_lab", "materials": { "Glass": { "formulaNum": 14, "coefficients": [1] } },
            }))
            .unwrap(),
        );
        let copy = json!({ "id": "Glass", "formulaNum": 102, "coefficients": [1.5] });
        let d = lab_design(Some(copy), Some(std::sync::Arc::new(catalogs)));
        assert_eq!(d.material("user_lab:Glass").unwrap().nk(550.0).n, 1.5);
        assert_eq!(
            d.material_status("user_lab:Glass"),
            MaterialStatus::Embedded
        );
    }

    #[test]
    fn the_status_of_the_library_ids_and_of_an_empty_id() {
        let d = design(json!({}));
        assert_eq!(d.material_status(""), MaterialStatus::Unset);
        assert_eq!(d.material_status("builtin:SiO2"), MaterialStatus::Catalog);
        assert_eq!(d.material_status("BK7"), MaterialStatus::Catalog);
        assert_eq!(d.material_status("builtin:Custom"), MaterialStatus::Missing);
        assert_eq!(d.material_status("user:Gone"), MaterialStatus::Missing);
    }

    #[test]
    fn a_definition_that_gives_no_constants_is_an_error_naming_the_id() {
        let d = design(json!({ "materials": { "user:Odd": {
            "id": "Odd", "formulaNum": 14, "coefficients": [1],
        }, "user:Bad": { "id": "Bad", "formulaNum": "x" }}}));
        for id in ["user:Odd", "user:Bad"] {
            assert!(
                matches!(
                    d.material(id),
                    Err(DesignError::UncomputableMaterial { .. })
                ),
                "{id}"
            );
        }
    }

    #[test]
    fn a_herpin_layer_without_its_material_gets_a_constant_index() {
        let d = design(json!({ "frontLayers": [{
            "material": "herpin-1", "thickness": 120,
            "herpin": { "version": 1, "equivalentIndex": 1.8, "referenceWavelength": 550 },
        }]}));
        let m = d.layer_material(&d.front_layers[0]).unwrap();
        assert_eq!(m.nk(400.0).n, 1.8);
        assert_eq!(m.nk(9000.0).n, 1.8);
        assert_eq!(m.nk(550.0).k, 0.0);
        assert_eq!(m.record().name, "Herpin E=1.800000 @ 550 nm");
    }

    #[test]
    fn a_herpin_layer_with_a_bad_index_or_version_has_no_material() {
        for herpin in [
            json!({ "version": 2, "equivalentIndex": 1.8 }),
            json!({ "version": 1, "equivalentIndex": 0 }),
            json!({ "version": 1, "equivalentIndex": -1.2 }),
            json!({ "version": 1 }),
        ] {
            let d = design(json!({ "frontLayers": [
                { "material": "herpin-1", "thickness": 120, "herpin": herpin }] }));
            assert!(d.material("herpin-1").is_err(), "{herpin}");
        }
    }

    #[test]
    fn unresolved_materials_lists_each_id_once_in_the_order_met() {
        let d = design(json!({
            "incidentMedium": "builtin:Custom",
            "frontLayers": [
                { "material": "user:A", "thickness": 10 }, { "material": "SiO2", "thickness": 10 },
                { "material": "user:A", "thickness": 10 }],
            "backLayers": [{ "material": "user:B", "thickness": 10 }],
        }));
        assert_eq!(
            d.unresolved_materials(),
            ["builtin:Custom", "user:A", "user:B"]
        );
        assert!(Design::new("x").unresolved_materials().is_empty());
    }
}
