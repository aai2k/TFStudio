use std::cell::OnceCell;
use std::collections::{HashMap, HashSet};
use std::path::Path;

use serde_json::{Value, json};
use tf_materials::{Interpolation, Interpolator};

use super::{CallResult, Options, bad_value, error, file_name, file_path, read_text};

mod export;
mod import;
mod parse;

pub(super) use export::save;
pub(super) use import::import;

const NO_STACK: &str =
    "Only layer-stack (COAT) coatings import to a design. Ideal/Table/Encrypted are informational.";

struct Document {
    materials: Vec<Mate>,
    coatings: Vec<Coating>,
}

struct Mate {
    name: String,
    table: Vec<[f64; 3]>,
    index: OnceCell<Option<Interpolator>>,
}

impl Mate {
    fn index_at(&self, wavelength_nm: f64) -> Option<f64> {
        let interpolation = self
            .index
            .get_or_init(|| {
                let points: Vec<_> = self
                    .table
                    .iter()
                    .map(|[wavelength, n, _]| (*wavelength, *n))
                    .collect();
                Interpolator::new(&points, Interpolation::Linear)
            })
            .as_ref()?;
        Some(interpolation.sample(wavelength_nm, None).value)
    }
}

struct Coating {
    name: String,
    kind: CoatingKind,
}

enum CoatingKind {
    Stack(Vec<CoatLayer>),
    Ideal,
    Table,
    Encrypted,
}

impl CoatingKind {
    fn name(&self) -> &'static str {
        match self {
            Self::Stack(_) => "stack",
            Self::Ideal => "ideal",
            Self::Table => "table",
            Self::Encrypted => "encrypted",
        }
    }
}

struct CoatLayer {
    material: String,
    file_thickness: Option<f64>,
    absolute: bool,
    has_replication_or_taper: bool,
}

impl CoatLayer {
    fn thickness_nm(&self, wavelength_nm: f64, index: impl FnOnce() -> Option<f64>) -> Option<f64> {
        let value = self.file_thickness?;
        let nm = if self.absolute {
            value * 1000.0
        } else {
            let index = index().filter(|index| *index > 0.0)?;
            value * wavelength_nm / index
        };
        nm.is_finite().then_some(nm)
    }
}

fn read_document(call: &str, path: &Path) -> Result<Document, Value> {
    let doc = parse::document(&read_text(call, path)?);
    if doc.materials.is_empty() && doc.coatings.is_empty() {
        return Err(error(format!(
            "{call}: {}: Could not read this file as a Zemax COATING.DAT.",
            path.display()
        )));
    }
    Ok(doc)
}

struct DisplayMaterial {
    name: String,
    repeat: Option<(usize, usize)>,
}

fn displayed_materials(materials: &[Mate]) -> Vec<DisplayMaterial> {
    let mut counts = HashMap::new();
    for mate in materials {
        *counts.entry(mate.name.to_uppercase()).or_insert(0) += 1;
    }
    let mut used: HashSet<_> = counts.keys().cloned().collect();
    let mut seen = HashMap::new();
    materials
        .iter()
        .map(|mate| {
            let key = mate.name.to_uppercase();
            let count = counts[&key];
            let index = seen.entry(key).or_insert(0);
            *index += 1;
            let name = if *index == 1 {
                mate.name.clone()
            } else {
                (*index..)
                    .map(|suffix| format!("{} ({suffix})", mate.name))
                    .find(|candidate| used.insert(candidate.to_uppercase()))
                    .unwrap_or_else(|| mate.name.clone())
            };
            DisplayMaterial {
                name,
                repeat: (count > 1).then_some((*index, count)),
            }
        })
        .collect()
}

pub(super) fn read(args: &[Value]) -> CallResult {
    let call = "readZemaxCoating";
    let path = file_path(call, args.first())?;
    let options = Options::new(call, args.get(1), &["wavelength"])?;
    let wavelength = options.positive("wavelength", 550.0, "a wavelength in nm above 0")?;
    let doc = read_document(call, &path)?;
    let materials = doc.materials.iter().zip(displayed_materials(&doc.materials)).map(|(mate, display)| {
        json!({
            "name": mate.name, "importedAs": display.name,
            "repeat": display.repeat.map(|(index, count)| json!({"index": index, "count": count})),
            "wavelength": mate.table.iter().map(|point| point[0]).collect::<Vec<_>>(),
            "n": mate.table.iter().map(|point| point[1]).collect::<Vec<_>>(),
            "k": mate.table.iter().map(|point| point[2]).collect::<Vec<_>>(),
        })
    }).collect::<Vec<_>>();
    let by_name: HashMap<_, _> = doc
        .materials
        .iter()
        .map(|mate| (mate.name.to_uppercase(), mate))
        .collect();
    let coatings = doc
        .coatings
        .iter()
        .map(|coating| {
            let layers = if let CoatingKind::Stack(layers) = &coating.kind {
                Some(layers.iter().map(|layer| json!({
                "material": layer.material,
                "thickness": layer.thickness_nm(wavelength, || {
                    by_name.get(&layer.material.to_uppercase())?.index_at(wavelength)
                }),
                "fileThickness": layer.file_thickness,
                "mode": if layer.absolute { "absolute" } else { "relative" },
            })).collect::<Vec<_>>())
            } else {
                None
            };
            json!({"name": coating.name, "type": coating.kind.name(), "layers": layers})
        })
        .collect::<Vec<_>>();
    Ok(json!({"fileName": file_name(&path), "materials": materials, "coatings": coatings}))
}

fn selected_coating<'a>(
    call: &str,
    coatings: &'a [Coating],
    selected: Option<&Value>,
) -> Result<&'a Coating, Value> {
    let Some(wanted) = selected else {
        return coatings
            .iter()
            .find(|coating| matches!(coating.kind, CoatingKind::Stack(_)))
            .ok_or_else(|| error(format!("{call}: {NO_STACK}")));
    };
    if let Some(index) = wanted.as_f64().filter(|n| *n >= 0.0 && n.fract() == 0.0)
        && let Some(coating) = coatings.get(index as usize)
    {
        return Ok(coating);
    }
    if let Some(name) = wanted.as_str() {
        let name_upper = name.to_uppercase();
        let mut matches = coatings
            .iter()
            .filter(|coating| coating.name.to_uppercase() == name_upper);
        if let Some(one) = matches.next() {
            let count = matches.count() + 1;
            if count > 1 {
                return Err(error(format!(
                    "{call}: the file holds {count} coatings named '{name}'; give its place from 0"
                )));
            }
            return Ok(one);
        }
    }
    let names = coatings
        .iter()
        .map(|coating| coating.name.as_str())
        .collect::<Vec<_>>()
        .join(", ");
    let names = if names.is_empty() {
        "it holds none"
    } else {
        &names
    };
    Err(bad_value(
        call,
        "coating",
        &format!("the name of a coating of the file or its place from 0: {names}"),
        selected,
    ))
}

fn sanitize(name: &str) -> String {
    let result: String = name
        .trim()
        .to_uppercase()
        .encode_utf16()
        .map(|unit| {
            char::from_u32(unit.into())
                .filter(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '_' | '.'))
                .unwrap_or('_')
        })
        .take(32)
        .collect();
    if result.is_empty() {
        "MAT".to_owned()
    } else {
        result
    }
}
