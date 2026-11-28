use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use serde_json::{Map, Value, json};
use tf_design::new_layer_id;
use tf_materials::{Catalog, Catalogs, Interpolation, Interpolator};

use super::super::super::design_edit::{Side, open_side, with_layers};
use super::super::import_catalog::{catalog_for_path, free_id, new_catalog_id};
use super::super::{Options, file_name, file_path};
use super::{
    CallResult, Index, MicRow, ParseResult, Stack, error, label_position,
    mic::{Curve, LINE_MISS},
    read_stack, significant, unknown_material,
};

const CALL: &str = "importCodevCoating";
const D_LINE_NM: f64 = 587.5618;
// Keep the embedded recording within the optical API's one-million-point grid limit.
const MAX_IMPORTED_ROWS: usize = 1_000_000;

pub(in crate::automation::coating_files) fn import(
    args: &[Value],
    catalogs: &Arc<Catalogs>,
) -> CallResult {
    let path = file_path(CALL, args.get(1))?;
    let options = Options::new(CALL, args.get(2), &["side"])?;
    let mut design = args
        .first()
        .filter(|raw| raw.is_object())
        .cloned()
        .ok_or_else(|| error(format!("{CALL}: give a design object")))?;
    let side = open_side(CALL, &design, options.side(&design)?)?;
    let mut stack = read_stack(CALL, &path)?;
    let existing = catalog_for_path(catalogs, &path, "codev_");
    let catalog_id = existing.map_or_else(
        || {
            let stem = path.file_stem().unwrap_or_default().to_string_lossy();
            let base = slug(&stem, "coating");
            new_catalog_id(catalogs, &design, "codev_", &base)
        },
        |catalog| catalog.id.clone(),
    );
    let mut carried = design["materials"].as_object().cloned().unwrap_or_default();
    let ids = material_ids(
        &stack,
        &file_name(&path),
        existing,
        &catalog_id,
        &mut carried,
    )
    .map_err(|reason| error(format!("{CALL}: {reason}")))?;
    let mut layers = stack.layers.iter().map(|layer| {
        let id = ids.get(&index_key(&layer.index));
        json!({"id": new_layer_id(), "material": id, "thickness": layer.thickness, "locked": layer.locked()})
    }).collect::<Vec<_>>();
    if side == Side::Back {
        layers.reverse();
    }
    with_layers(&mut design, side, layers);
    design["materials"] = Value::Object(carried);
    note_coupled_layers(&mut stack);
    Ok(json!({"design": design, "warnings": stack.warnings}))
}

fn note_coupled_layers(stack: &mut Stack) {
    let count = stack
        .layers
        .iter()
        .filter(|layer| layer.code > 0.0 && layer.code < 100.0)
        .count();
    if count == 1 {
        stack.warnings.push("1 layer is coupled to others in CODE V (code 1 to 99). TFStudio has no coupled layers, so it comes in free.".to_owned());
    } else if count > 1 {
        stack.warnings.push(format!("{count} layers are coupled to others in CODE V (code 1 to 99). TFStudio has no coupled layers, so they come in free."));
    }
}

fn material_ids(
    stack: &Stack,
    file: &str,
    existing: Option<&Catalog>,
    catalog_id: &str,
    carried: &mut Map<String, Value>,
) -> ParseResult<HashMap<String, String>> {
    let used: HashSet<_> = stack
        .layers
        .iter()
        .map(|layer| index_key(&layer.index))
        .collect();
    let ordered = std::iter::once(&stack.incident)
        .chain(stack.layers.iter().map(|layer| &layer.index))
        .chain(std::iter::once(&stack.substrate));
    let mut imported = HashMap::new();
    let mut occupied = HashSet::new();
    for index in ordered {
        let key = index_key(index);
        if !used.contains(&key) || imported.contains_key(&key) {
            continue;
        }
        let name = index_name(index);
        let held = existing.and_then(|catalog| held_record(catalog, &name));
        let (id, record) = if let Some((id, record)) = held {
            (id.to_owned(), record.clone())
        } else {
            let id = free_id(&slug(&name, "material"), |id| {
                occupied.contains(id)
                    || existing.is_some_and(|catalog| catalog.material_id_taken(id))
            });
            let record = material_record(stack, index, &name, &id, file)?;
            (id, record)
        };
        occupied.insert(id.clone());
        let full_id = format!("{catalog_id}:{id}");
        carried.insert(full_id.clone(), record);
        imported.insert(key, full_id);
    }
    Ok(imported)
}

fn index_key(index: &Index) -> String {
    match index {
        Index::Label(label) => format!("mic:{label}"),
        Index::Constant { n, k } => format!("n:{}:{}", canonical_number(*n), canonical_number(*k)),
    }
}

fn canonical_number(n: f64) -> f64 {
    if n == 0.0 { 0.0 } else { n }
}

fn index_name(index: &Index) -> String {
    match index {
        Index::Label(label) => label.clone(),
        Index::Constant { n, k } if *k == 0.0 => format!("n = {}", significant(*n, 6)),
        Index::Constant { n, k } => {
            format!("n = {}, k = {}", significant(*n, 6), significant(*k, 6))
        }
    }
}

fn material_record(
    stack: &Stack,
    index: &Index,
    name: &str,
    id: &str,
    file: &str,
) -> ParseResult<Value> {
    let comment = format!("Imported from CODE V {file}");
    let (rows, interpolation, comment) = match index {
        Index::Constant { n, k } => (vec![[200.0, *n, *k], [50000.0, *n, *k]], "pchip", comment),
        Index::Label(label) => {
            let at = label_position(&stack.mic, label).ok_or_else(|| unknown_material(label))?;
            let rows = mic_tabulation(stack, &stack.mic[at].1, label)?;
            let comment =
                format!("{comment}. The rows are CODE V's interpolation of its MIC table.");
            (rows, "linear", comment)
        }
    };
    let points = rows.iter().map(|row| (row[0], row[1])).collect::<Vec<_>>();
    let n_d = Interpolator::new(&points, Interpolation::Linear)
        .map(|interpolator| interpolator.sample(D_LINE_NM, None).value);
    let min_um = rows.first().map(|row| row[0] / 1000.0);
    let max_um = rows.last().map(|row| row[0] / 1000.0);
    Ok(json!({
        "id": id, "name": name, "formulaNum": -1, "interp": interpolation,
        "coefficients": [], "kTable": [], "tabData": rows, "lambdaMin": min_um,
        "lambdaMax": max_um, "nd": n_d, "vd": null, "density": null,
        "comment": comment, "color": null, "group": "Imported",
    }))
}

fn mic_tabulation(stack: &Stack, rows: &[MicRow], label: &str) -> ParseResult<Vec<MicRow>> {
    let curve =
        Curve::new(rows).ok_or_else(|| format!("MIC entry '{label}' has repeated wavelengths."))?;
    let mut marks: Vec<_> = curve
        .wavelengths()
        .chain(stack.wavelengths.iter().copied())
        .chain(std::iter::once(stack.reference))
        .filter(|nm| nm.is_finite())
        .collect();
    marks.sort_by(f64::total_cmp);
    marks.dedup();
    let mut samples = vec![marks[0]];
    for pair in marks.windows(2) {
        let lo = pair[0];
        let hi = pair[1];
        let bend = curve.bend_max(lo, hi);
        // A line of span h differs from the index by at most h² max|n''| / 8.
        let steps = if bend.is_finite() {
            ((hi - lo) * (bend / (8.0 * LINE_MISS)).sqrt())
                .ceil()
                .max(1.0) as usize
        } else {
            1
        };
        if steps > MAX_IMPORTED_ROWS.saturating_sub(samples.len()) {
            return Err(format!(
                "MIC entry '{label}' needs more than {MAX_IMPORTED_ROWS} samples to preserve its index."
            ));
        }
        samples.extend((1..steps).map(|i| lo + (hi - lo) * i as f64 / steps as f64));
        samples.push(hi);
    }
    samples
        .into_iter()
        .map(|wavelength| {
            let n = curve.n(wavelength);
            let k = curve.k(wavelength);
            if n.is_finite() && k.is_finite() {
                Ok([wavelength, n, k])
            } else {
                Err(format!(
                    "MIC entry '{label}' has no finite index at {wavelength} nm."
                ))
            }
        })
        .collect()
}

fn held_record<'a>(catalog: &'a Catalog, name: &str) -> Option<(&'a str, &'a Value)> {
    let key = name.trim().to_uppercase();
    catalog.materials().find(|(_, record)| {
        record["name"]
            .as_str()
            .unwrap_or_default()
            .trim()
            .to_uppercase()
            == key
    })
}

fn slug(text: &str, fallback: &str) -> String {
    let text = text.to_lowercase();
    let slug = text
        .split(|ch: char| !ch.is_ascii_alphanumeric())
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("_");
    if slug.is_empty() {
        fallback.to_owned()
    } else {
        slug
    }
}
