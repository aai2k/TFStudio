use super::{CallResult, error, parse_design};
use serde_json::{Map, Value, json};
use std::collections::HashSet;
use std::sync::Arc;
use tf_design::{Design, thermal_base_id};
use tf_materials::{Catalogs, Library, materials_range_coverage};
use tf_optics::cone::spectrum_in_cone;
use tf_optics::{EvalMode, resolve_eval_mode, wavelength_grid_up_to};

const SPECTRUM_OPTIONS: [&str; 5] = ["from", "to", "step", "angles", "env"];
const MAX_POINTS: usize = 1_000_000;

pub(super) fn call(name: &str, args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    match name {
        "spectrum" => spectrum(args, catalogs),
        "findMaterials" => Ok(find_materials(args.first(), catalogs)),
        "materialNK" => material_nk(args, catalogs),
        _ => Err(error(format!("Unknown optics call '{name}'."))),
    }
}

struct SpectrumOptions {
    from: f64,
    to: f64,
    step: f64,
    angles: Vec<f64>,
}

impl SpectrumOptions {
    fn parse(value: &Value) -> Result<Self, Value> {
        let empty = Map::new();
        let options = if value.is_null() {
            &empty
        } else {
            value.as_object().ok_or_else(|| {
                error("spectrum: the options are an object of from, to, step, angles, env")
            })?
        };
        if let Some(option) = options
            .keys()
            .find(|key| !SPECTRUM_OPTIONS.contains(&key.as_str()))
        {
            return Err(json!({
                "code": "unknownOption",
                "message": format!("spectrum: unknown option '{option}'; the options are {}", SPECTRUM_OPTIONS.join(", ")),
                "fields": { "call": "spectrum", "option": option, "options": SPECTRUM_OPTIONS },
            }));
        }
        let angles = parse_angles(options.get("angles"))?;
        let from = options.get("from").and_then(Value::as_f64);
        let to = options.get("to").and_then(Value::as_f64);
        let Some((from, to)) = from.zip(to).filter(|(from, to)| *from > 0.0 && from < to) else {
            return Err(json!({
                "code": "wavelengthRange",
                "message": "spectrum: from and to are wavelengths in nm, 0 < from < to",
                "fields": { "call": "spectrum", "from": options.get("from"), "to": options.get("to") },
            }));
        };
        let step = match options.get("step") {
            Some(value) => value.as_f64().filter(|step| *step > 0.0).ok_or_else(|| {
                let takes = "a wavelength step in nm above 0";
                json!({
                    "code": "badValue",
                    "message": format!("spectrum: step is {takes}, not {value}"),
                    "fields": { "call": "spectrum", "option": "step", "takes": takes, "value": value },
                })
            })?,
            None => 1.0,
        };
        if options.contains_key("env") {
            return Err(error(
                "spectrum: omit env to compute in the base environment",
            ));
        }
        Ok(Self {
            from,
            to,
            step,
            angles,
        })
    }
}

fn parse_angles(value: Option<&Value>) -> Result<Vec<f64>, Value> {
    let Some(value) = value else {
        return Ok(vec![0.0]);
    };
    value
        .as_array()
        .filter(|angles| !angles.is_empty())
        .and_then(|angles| {
            angles
                .iter()
                .map(|angle| angle.as_f64().filter(|angle| (0.0..90.0).contains(angle)))
                .collect::<Option<_>>()
        })
        .ok_or_else(|| {
            error("spectrum: angles is a list of angles of incidence in degrees, 0 <= angle < 90")
        })
}

fn spectrum(args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    let SpectrumOptions {
        from,
        to,
        step,
        angles,
    } = SpectrumOptions::parse(args.get(1).unwrap_or(&Value::Null))?;
    let grid = wavelength_grid_up_to(from, to, step, MAX_POINTS / angles.len()).map_err(|_| {
        error(format!(
            "spectrum: more than {MAX_POINTS} points (wavelengths times angles); take a larger step"
        ))
    })?;
    let design = parse_design(args.first().unwrap_or(&Value::Null), catalogs)?;
    let out_of_range = range_notices(&design, [from, to])?;
    let mode = resolve_eval_mode(&design);
    let mut by_angle = Map::new();
    for angle in angles {
        let result =
            spectrum_in_cone(&design, &grid, angle, mode).map_err(|err| error(err.to_string()))?;
        by_angle.insert(
            angle_key(angle),
            json!({
                "R": result.average.reflectance,
                "T": result.average.transmittance,
                "A": result.average.absorptance,
                "Rs": result.s.reflectance,
                "Rp": result.p.reflectance,
                "Ts": result.s.transmittance,
                "Tp": result.p.transmittance,
                "As": result.s.absorptance,
                "Ap": result.p.absorptance,
            }),
        );
    }
    Ok(
        json!({ "evalMode": mode.name(), "lambda": grid, "angles": by_angle, "outOfRange": out_of_range }),
    )
}

fn angle_key(angle: f64) -> String {
    if angle == 0.0 {
        "0".into()
    } else if angle < 1e-6 {
        format!("{angle:e}")
    } else {
        angle.to_string()
    }
}

fn range_notices(design: &Design, band: [f64; 2]) -> Result<Vec<Value>, Value> {
    range_notices_for(design, band, EvalMode::Total)
}

pub(super) fn range_notices_for(
    design: &Design,
    band: [f64; 2],
    mode: EvalMode,
) -> Result<Vec<Value>, Value> {
    let front = mode != EvalMode::Back;
    let back = mode != EvalMode::Front;
    let ids = [
        front.then(|| design.incident_medium()),
        back.then(|| design.exit_medium()),
        Some(design.substrate.material.as_str()),
    ]
    .into_iter()
    .flatten()
    .chain(
        [
            front.then_some(design.front_layers.as_slice()),
            back.then_some(design.back_layers.as_slice()),
        ]
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|layer| layer.material.as_deref()),
    );
    let mut seen = HashSet::new();
    let mut materials = Vec::new();
    let mut missing = Vec::new();
    for id in ids.filter(|id| !id.is_empty() && seen.insert(*id)) {
        match design.material(id) {
            Ok(material) => materials.push((id, material)),
            Err(_) => missing.push(id),
        }
    }
    if !missing.is_empty() {
        return Err(error(format!(
            "The design names materials that resolve to nothing: {}",
            missing.join(", ")
        )));
    }
    let materials: Vec<_> = materials
        .iter()
        .map(|(id, material)| (thermal_base_id(id), material.as_ref()))
        .collect();
    let coverage = materials_range_coverage(&materials, band);
    Ok(coverage
        .offenders
        .into_iter()
        .map(|offender| {
            json!({
                "id": offender.id,
                "name": offender.name,
                "rangeNm": offender.range_nm,
                "heldFlat": offender.held_flat,
            })
        })
        .collect())
}

struct ListedMaterial<'a> {
    id: String,
    name: &'a str,
    catalog: &'a str,
}

fn listed_materials(catalogs: &Catalogs) -> impl Iterator<Item = ListedMaterial<'_>> {
    Library::builtin()
        .materials()
        .iter()
        .map(|material| ListedMaterial {
            id: material.id().into(),
            name: material.name(),
            catalog: "builtin",
        })
        .chain(
            catalogs
                .list()
                .into_iter()
                .filter(|catalog| catalog.id != "builtin")
                .flat_map(|catalog| {
                    catalog
                        .materials()
                        .map(move |(key, record)| ListedMaterial {
                            id: format!("{}:{key}", catalog.id),
                            name: record
                                .get("name")
                                .and_then(Value::as_str)
                                .filter(|name| !name.is_empty())
                                .unwrap_or(key),
                            catalog: &catalog.id,
                        })
                }),
        )
}

fn find_materials(query: Option<&Value>, catalogs: &Catalogs) -> Value {
    let query = query
        .map(|value| {
            value
                .as_str()
                .map_or_else(|| value.to_string(), str::to_owned)
        })
        .unwrap_or_default()
        .to_lowercase();
    Value::Array(
        listed_materials(catalogs)
            .filter(|item| {
                item.id.to_lowercase().contains(&query) || item.name.to_lowercase().contains(&query)
            })
            .map(|item| json!({ "id": item.id, "name": item.name, "catalog": item.catalog }))
            .collect(),
    )
}

pub(super) fn unknown_material(id: &str, catalogs: &Catalogs) -> Value {
    let query = id.to_lowercase();
    let mut matches: Vec<_> = listed_materials(catalogs)
        .map(|item| {
            let key = item.id.to_lowercase();
            let shared = query
                .chars()
                .zip(key.chars())
                .filter(|(a, b)| a == b)
                .count();
            let substring = key.contains(&query) || query.contains(&key);
            (shared + usize::from(substring) * 100, item.id)
        })
        .collect();
    matches.sort_by_key(|(score, _)| std::cmp::Reverse(*score));
    let close: Vec<_> = matches.iter().take(5).map(|(_, id)| id.as_str()).collect();
    error(format!(
        "Unknown material '{id}'. Close matches: {}",
        close.join(", ")
    ))
}

fn material_nk(args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    let wavelengths: Vec<_> = args
        .get(1)
        .and_then(Value::as_array)
        .filter(|wavelengths| !wavelengths.is_empty())
        .and_then(|wavelengths| {
            wavelengths
                .iter()
                .map(|value| value.as_f64().filter(|wavelength| *wavelength > 0.0))
                .collect::<Option<_>>()
        })
        .ok_or_else(|| error("materialNK: wavelengths is a list of wavelengths in nm above 0"))?;
    let id = args.first().and_then(Value::as_str).unwrap_or_default();
    if id.is_empty() {
        return Err(unknown_material(id, catalogs));
    }
    let design = if let Some(raw) = args.get(2).filter(|raw| !raw.is_null()) {
        parse_design(raw, catalogs)?
    } else {
        let mut design = Design::new("");
        design.catalogs = Some(Arc::clone(catalogs));
        design
    };
    let material = design
        .material(id)
        .map_err(|_| unknown_material(id, catalogs))?;
    let range = material.range_nm();
    let nk: Vec<_> = wavelengths
        .into_iter()
        .map(|wavelength| {
            let nk = material.nk(wavelength);
            let mut point = json!({ "wavelength": wavelength, "n": nk.n, "k": nk.k });
            if range.is_some_and(|[low, high]| wavelength < low || wavelength > high) {
                point["outside"] = Value::Bool(true);
            }
            point
        })
        .collect();
    Ok(json!({ "id": id, "rangeNm": range, "nk": nk }))
}
