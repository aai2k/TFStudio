use std::collections::{HashMap, HashSet};
use std::fmt::Write;
use std::sync::Arc;

use serde_json::{Value, json};
use tf_design::{Design, Layer};
use tf_materials::{Catalogs, Library};
use tf_optics::wavelength_grid_up_to;

use super::super::super::parse_design;
use super::super::{Side, refusal, require_resolved, write_text};
use super::{CallResult, Options, error, file_path, sanitize};

/// Maximum grid size per material, checked before allocating or sampling the grid.
const MAX_POINTS: usize = 1_000_000;

struct ExportSettings<'a> {
    name: &'a str,
    relative: bool,
    wavelength: f64,
    grid: Vec<f64>,
    all_materials: bool,
}

impl<'a> ExportSettings<'a> {
    fn parse(options: &Options<'a>) -> Result<Self, Value> {
        let name = options.choose(
            "name",
            "TFSTUDIO_DESIGN",
            "the name of the COAT record",
            Value::as_str,
        )?;
        let relative =
            options.choose(
                "thickness",
                false,
                "'absolute' or 'relative'",
                |value| match value.as_str()? {
                    "absolute" => Some(false),
                    "relative" => Some(true),
                    _ => None,
                },
            )?;
        let wavelength = options.positive("wavelength", 550.0, "a wavelength in nm above 0")?;
        let grid = export_grid(options)?;
        let all_materials =
            options.choose("scope", false, "'used' or 'all'", |value| {
                match value.as_str()? {
                    "used" => Some(false),
                    "all" => Some(true),
                    _ => None,
                }
            })?;
        Ok(Self {
            name,
            relative,
            wavelength,
            grid,
            all_materials,
        })
    }
}

fn export_grid(options: &Options<'_>) -> Result<Vec<f64>, Value> {
    let from = options.get("from");
    let to = options.get("to");
    let start = from.map_or(Some(400.0), Value::as_f64);
    let end = to.map_or(Some(800.0), Value::as_f64);
    let call = options.call;
    let Some((start, end)) = start
        .zip(end)
        .filter(|(start, end)| *start > 0.0 && start < end)
    else {
        return Err(refusal(
            "wavelengthRange",
            json!({"call": call, "from": from.cloned().unwrap_or(json!(400)), "to": to.cloned().unwrap_or(json!(800))}),
            format!("{call}: from and to are wavelengths in nm, 0 < from < to"),
        ));
    };
    let step = options.positive("step", 25.0, "a wavelength step in nm above 0")?;
    wavelength_grid_up_to(start, end, step, MAX_POINTS).map_err(|_| {
        error(format!(
            "{call}: more than {MAX_POINTS} wavelengths; take a larger step"
        ))
    })
}

#[cfg(test)]
#[test]
fn zemax_rejects_an_oversized_wavelength_grid() {
    let given = json!({ "step": 0.0001 });
    let options = Options::new("saveZemaxCoating", Some(&given), &["step"]).unwrap();
    let refusal = export_grid(&options).unwrap_err();
    assert!(
        refusal["message"]
            .as_str()
            .unwrap()
            .contains("more than 1000000 wavelengths")
    );
}

pub(in crate::automation::coating_files) fn save(
    args: &[Value],
    catalogs: &Arc<Catalogs>,
) -> CallResult {
    let call = "saveZemaxCoating";
    let path = file_path(call, args.get(1))?;
    let options = Options::new(
        call,
        args.get(2),
        &[
            "name",
            "thickness",
            "wavelength",
            "from",
            "to",
            "step",
            "scope",
            "side",
            "overwrite",
        ],
    )?;
    let settings = ExportSettings::parse(&options)?;
    let raw = args.first().unwrap_or(&Value::Null);
    let side = options.side(raw)?;
    let design = parse_design(raw, catalogs)?;
    let layers: Vec<_> = if side == Side::Front {
        design.front_layers.iter().collect()
    } else {
        design.back_layers.iter().rev().collect()
    };
    if layers.is_empty() {
        let name = side.name();
        return Err(refusal(
            "emptySide",
            json!({"call": call, "side": name}),
            format!("{call}: the {name} has no layers"),
        ));
    }
    require_resolved(&design)?;
    let overwrite = options.choose("overwrite", false, "true or false", Value::as_bool)?;
    if !overwrite && path.exists() {
        return Err(super::super::file_exists(call, &path));
    }
    let text = export_text(&design, &layers, catalogs, &settings)
        .map_err(|reason| error(format!("{call}: {reason}")))?;
    write_text(call, &path, overwrite, &text)?;
    Ok(Value::Null)
}

fn canonical_id(id: &str) -> String {
    if id.is_empty() {
        "builtin:Air".to_owned()
    } else if !id.contains(':') && Library::builtin().get(id).is_some() {
        format!("builtin:{id}")
    } else {
        id.to_owned()
    }
}

fn layer_id(layer: &Layer) -> &str {
    layer.material.as_deref().unwrap_or_default()
}

fn export_ids(design: &Design, catalogs: &Catalogs, all: bool) -> Vec<String> {
    let layers = design
        .front_layers
        .iter()
        .chain(&design.back_layers)
        .map(layer_id);
    let media = [
        design.substrate.material.as_str(),
        design.incident_medium(),
        design.exit_medium(),
    ];
    let used = layers.chain(media).map(canonical_id);
    let builtin = Library::builtin()
        .materials()
        .iter()
        .map(|material| format!("builtin:{}", material.id()));
    let local = catalogs
        .list()
        .into_iter()
        .filter(|catalog| catalog.id != "builtin")
        .flat_map(|catalog| {
            catalog
                .materials()
                .map(|(id, _)| format!("{}:{id}", catalog.id))
        });
    let all_catalogs = builtin
        .chain(local)
        .filter(|id| design.material(id).is_ok());
    let mut seen = HashSet::new();
    all.then_some(all_catalogs)
        .into_iter()
        .flatten()
        .chain(used)
        .filter(|id| seen.insert(id.clone()))
        .collect()
}

fn export_text(
    design: &Design,
    layers: &[&Layer],
    catalogs: &Catalogs,
    settings: &ExportSettings<'_>,
) -> Result<String, String> {
    let mut text = String::from(concat!(
        "! Generated by TFStudio \u{2014} Zemax OpticStudio COATING.DAT export\r\n",
        "! Wavelengths in micrometres; imaginary index stored as -k (Zemax convention).\r\n",
        "! Coating layer order: incident-medium side -> substrate side.\r\n\r\n",
    ));
    let mut names = HashMap::new();
    let mut used: HashSet<_> = [
        "MATE",
        "COAT",
        "IDEAL",
        "IDEAL2",
        "TABLE",
        "TAPR",
        "ENCRYPTED",
    ]
    .into_iter()
    .map(str::to_owned)
    .collect();
    let coating_materials: HashSet<_> = layers
        .iter()
        .map(|layer| canonical_id(layer_id(layer)))
        .collect();
    for id in export_ids(design, catalogs, settings.all_materials) {
        let material = design.material(&id).map_err(|err| err.to_string())?;
        let base = sanitize(if material.name().is_empty() {
            &id
        } else {
            material.name()
        });
        let name = unused_name(&base, &mut used);
        let _ = write!(text, "MATE {name}\r\n");
        let begin = text.len();
        for &wavelength in &settings.grid {
            let nk = material.nk(wavelength);
            if nk.n.is_finite() {
                let _ = write!(
                    text,
                    "{} {} {}\r\n",
                    format_number(wavelength / 1000.0),
                    format_number(nk.n),
                    format_number(-nk.k.abs())
                );
            }
        }
        if text.len() == begin && coating_materials.contains(&id) {
            return Err(format!(
                "material '{id}' has no index on the export wavelength grid"
            ));
        }
        text.push_str("\r\n");
        names.insert(id, (name, material));
    }
    let name = sanitize(settings.name);
    let _ = write!(text, "COAT {name}\r\n");
    for layer in layers {
        let id = canonical_id(layer_id(layer));
        let (name, material) = names
            .get(&id)
            .ok_or_else(|| format!("Unresolved design material: {id}"))?;
        let n = settings
            .relative
            .then(|| material.nk(settings.wavelength).n);
        let (thickness, absolute) = if let Some(n) = n.filter(|n| *n > 0.0 && n.is_finite()) {
            (n * layer.thickness_nm() / settings.wavelength, 0)
        } else {
            (layer.thickness_nm() / 1000.0, 1)
        };
        let _ = write!(text, "{name} {} {absolute}\r\n", format_number(thickness));
    }
    Ok(text)
}

fn unused_name(base: &str, used: &mut HashSet<String>) -> String {
    if used.insert(base.to_owned()) {
        return base.to_owned();
    }
    (2..)
        .map(|suffix| {
            let suffix = format!("_{suffix}");
            format!("{}{suffix}", &base[..base.len().min(32 - suffix.len())])
        })
        .find(|name| used.insert(name.clone()))
        .unwrap_or_else(|| base.to_owned())
}

fn format_number(value: f64) -> String {
    if value == 0.0 || !value.is_finite() {
        return "0".to_owned();
    }
    let rounded = format!("{value:.7e}").parse::<f64>().unwrap_or(value);
    if rounded.abs() < 1e-6 || rounded.abs() >= 1e21 {
        let text = format!("{rounded:e}");
        if rounded.abs() >= 1e21 {
            return text.replace('e', "e+");
        }
        text
    } else {
        rounded.to_string()
    }
}
