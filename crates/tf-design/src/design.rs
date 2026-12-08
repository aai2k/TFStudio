use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{Map, Number, Value};
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};
use web_time::{SystemTime, UNIX_EPOCH};
use tf_materials::Catalogs;

/// The fields of a `.tfs` file this crate does not model, in file order: merit
/// operands, specification checks, environments, measured curves, anything a later
/// release wrote. They are read and written back as they are, so a save never drops
/// what the JavaScript app wrote.
pub type Extra = Map<String, Value>;

/// A design: a part made of a front coating, a substrate and a back coating, with the
/// media on either side. The file's JSON field names are kept, with the unit in the
/// Rust name where the file has none.
///
/// A field the file may lack is an `Option`, so that a design written back has exactly
/// the fields it was read with. The getters give the value the app computes with when
/// a field is absent.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Design {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// Material id of the medium the light arrives from at the front face.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub incident_medium: Option<String>,
    pub substrate: Substrate,
    /// Material id of the medium behind the back face.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub exit_medium: Option<String>,
    /// Which surfaces the optimizers work on: `front_only`, `back_only`,
    /// `both_independent` or `symmetric`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub surface_mode: Option<String>,
    /// How a one-sided design is scored: `side` or `total`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mf_eval_mode: Option<String>,
    /// Layers in the order light meets them, incident side first.
    #[serde(default)]
    pub front_layers: Vec<Layer>,
    /// Layers in the order of the substrate toward the exit medium.
    #[serde(default)]
    pub back_layers: Vec<Layer>,
    /// Wavelength in nm the design is specified at.
    #[serde(
        default,
        rename = "referenceWavelength",
        skip_serializing_if = "Option::is_none"
    )]
    pub reference_wavelength_nm: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    /// Definitions of the materials the design uses that are not in the built-in
    /// library, by material id, in the form of a catalog record.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub materials: Option<Map<String, Value>>,
    /// The catalogs of the computer the design is open on. Not part of the file: they
    /// say what an id that names a catalog material resolves to, see [`Design::material`].
    #[serde(skip)]
    pub catalogs: Option<Arc<Catalogs>>,
    #[serde(flatten)]
    pub other: Extra,
}

/// The substrate: a plate with the same material under the front and the back coating.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Substrate {
    /// Material id; never blank in a design that has been read.
    pub material: String,
    /// Thickness in mm, which sets the bulk absorption of the plate.
    #[serde(default, rename = "thickness", skip_serializing_if = "Option::is_none")]
    pub thickness_mm: Option<f64>,
    #[serde(flatten)]
    pub other: Extra,
}

/// One coating layer.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Layer {
    #[serde(
        default,
        deserialize_with = "read_layer_id",
        skip_serializing_if = "Option::is_none"
    )]
    pub id: Option<String>,
    /// Material id. A layer with none is made of Air.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub material: Option<String>,
    /// Physical thickness in nm. A layer with no positive thickness is absent from
    /// every calculation.
    #[serde(default, rename = "thickness", skip_serializing_if = "Option::is_none")]
    pub thickness_nm: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub locked: Option<bool>,
    #[serde(flatten)]
    pub other: Extra,
}

// Older design files stored layer IDs as numbers, including fractional timestamps.
fn read_layer_id<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<String>, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum LayerId {
        Text(String),
        Numeric(Number),
    }

    Ok(Option::<LayerId>::deserialize(deserializer)?.map(|id| match id {
        LayerId::Text(text) => text,
        LayerId::Numeric(number) => number.to_string(),
    }))
}

impl Layer {
    /// A layer of `material` and `thickness_nm`, unlocked, with a fresh id.
    pub fn new(material: &str, thickness_nm: f64) -> Layer {
        Layer {
            id: Some(new_layer_id()),
            material: Some(material.to_string()),
            thickness_nm: Some(thickness_nm),
            locked: Some(false),
            other: Extra::new(),
        }
    }

    /// Thickness in nm, 0 where the layer has none.
    pub fn thickness_nm(&self) -> f64 {
        self.thickness_nm.unwrap_or(0.0)
    }

    /// Whether the layer takes part in a calculation: its thickness is positive.
    pub fn is_present(&self) -> bool {
        self.thickness_nm() > 0.0
    }
}

impl Design {
    /// A bare BK7 substrate 1 mm thick in air, with no layers, its reference
    /// wavelength at 550 nm and the front coated alone: the design a new project starts
    /// with. Its id is fresh.
    pub fn new(name: &str) -> Design {
        Design {
            id: Some(new_design_id()),
            name: Some(name.to_string()),
            incident_medium: Some("Air".to_string()),
            substrate: Substrate {
                material: "BK7".to_string(),
                thickness_mm: Some(1.0),
                other: Extra::new(),
            },
            exit_medium: Some("Air".to_string()),
            surface_mode: Some("front_only".to_string()),
            mf_eval_mode: Some("side".to_string()),
            front_layers: Vec::new(),
            back_layers: Vec::new(),
            reference_wavelength_nm: Some(550.0),
            notes: Some(String::new()),
            materials: None,
            catalogs: None,
            other: Extra::new(),
        }
    }

    pub fn name(&self) -> &str {
        self.name.as_deref().unwrap_or("")
    }

    /// The incident medium's material id; a design with none computes in Air.
    pub fn incident_medium(&self) -> &str {
        self.incident_medium.as_deref().unwrap_or("")
    }

    /// The exit medium's material id; a design with none computes in Air.
    pub fn exit_medium(&self) -> &str {
        self.exit_medium.as_deref().unwrap_or("")
    }

    /// Substrate thickness in mm, 1 where the design gives none.
    pub fn substrate_thickness_mm(&self) -> f64 {
        self.substrate.thickness_mm.unwrap_or(1.0)
    }

    /// Wavelength in nm the design is specified at, 550 where it gives none.
    pub fn reference_wavelength_nm(&self) -> f64 {
        self.reference_wavelength_nm.unwrap_or(550.0)
    }
}

/// Characters of a base-36 number.
const DIGITS: &[u8; 36] = b"0123456789abcdefghijklmnopqrstuvwxyz";

/// `value` in base 36, with as many characters as it needs and at least `width`.
fn base36(mut value: u64, width: usize) -> String {
    let mut out = Vec::new();
    while value > 0 || out.len() < width {
        out.push(DIGITS[(value % 36) as usize]);
        value /= 36;
    }
    out.reverse();
    String::from_utf8(out).unwrap_or_default()
}

fn millis_now() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis())
}

static SEQUENCE: AtomicU32 = AtomicU32::new(0);

/// An id for a new design, `design-<ms>-<counter>`: unique within the session, and
/// across sessions by the millisecond.
pub fn new_design_id() -> String {
    let count = SEQUENCE.fetch_add(1, Ordering::Relaxed);
    format!("design-{}-{}", millis_now(), base36(u64::from(count), 5))
}

/// An id for a new layer, `l-<ms>-<counter>`, unique in the same way.
pub fn new_layer_id() -> String {
    let count = SEQUENCE.fetch_add(1, Ordering::Relaxed);
    format!("l-{}-{}", millis_now(), base36(u64::from(count), 1))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base_36_has_as_many_characters_as_it_needs() {
        assert_eq!(base36(0, 1), "0");
        assert_eq!(base36(35, 1), "z");
        assert_eq!(base36(36, 1), "10");
        assert_eq!(base36(1, 5), "00001");
        assert_eq!(base36(36u64.pow(5), 5), "100000");
    }

    #[test]
    fn ids_made_together_differ() {
        let ids: Vec<String> = (0..50).map(|_| new_design_id()).collect();
        let mut sorted = ids.clone();
        sorted.sort();
        sorted.dedup();
        assert_eq!(sorted.len(), ids.len());
        assert!(ids[0].starts_with("design-"));
        let layers: Vec<String> = (0..50).map(|_| new_layer_id()).collect();
        let mut sorted = layers.clone();
        sorted.sort();
        sorted.dedup();
        assert_eq!(sorted.len(), layers.len());
    }

    #[test]
    fn a_new_design_is_a_bare_substrate_in_air() {
        let d = Design::new("New Design");
        assert_eq!(d.name(), "New Design");
        assert_eq!(d.incident_medium(), "Air");
        assert_eq!(d.exit_medium(), "Air");
        assert_eq!(d.substrate.material, "BK7");
        assert_eq!(d.substrate_thickness_mm(), 1.0);
        assert_eq!(d.reference_wavelength_nm(), 550.0);
        assert!(d.front_layers.is_empty() && d.back_layers.is_empty());
    }

    #[test]
    fn a_layer_with_no_positive_thickness_is_absent() {
        assert!(Layer::new("SiO2", 90.0).is_present());
        assert!(!Layer::new("SiO2", 0.0).is_present());
        assert!(!Layer::new("SiO2", -3.0).is_present());
        assert!(!Layer::new("SiO2", f64::NAN).is_present());
    }
}
