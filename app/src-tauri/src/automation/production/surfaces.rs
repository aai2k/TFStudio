mod rough;

pub(super) use rough::roughness;

use super::{
    CallResult, bad_value, check_keys, check_options, choice, error, number, require_resolved,
    wavelength_band,
};
use serde_json::{Map, Value, json};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use tf_design::{Design, Layer, thermal_base_id};
use tf_materials::{Catalogs, materials_range_coverage};
use tf_optics::cone::{ConeSpectrum, spectrum_in_cone};
use tf_optics::{EvalMode, resolve_eval_mode, wavelength_grid_up_to};

const SIDES: [&str; 2] = ["front", "back"];
const PROFILES: [&str; 5] = [
    "linear",
    "parabolic",
    "invParabolic",
    "exponential",
    "sigmoid",
];

struct Scan {
    mode: EvalMode,
    angle: f64,
    band: [f64; 2],
    wavelengths: Vec<f64>,
}

impl Scan {
    fn new(call: &str, design: &Design, options: &Value) -> Result<Self, Value> {
        let [start, end, step] =
            wavelength_band(call, options, ["start", "end"], [400.0, 800.0, 0.5])?;
        let mode = resolve_eval_mode(design);
        let mode = choice(
            call,
            options,
            "side",
            mode.name(),
            &["front", "back", "total"],
        )?;
        let angle = number(
            (call, options),
            "angle",
            0.0,
            "an angle of incidence in degrees, 0 <= angle < 90",
            |n| (0.0..90.0).contains(&n),
        )?;
        let wavelengths = wavelength_grid_up_to(start, end, step, 1_000_000)
            .map_err(|err| error(format!("{call}: {err}")))?;
        Ok(Self {
            mode: EvalMode::from_name(mode).expect("validated side"),
            angle,
            band: [start, end],
            wavelengths,
        })
    }

    fn active(&self, side: usize) -> bool {
        self.mode == EvalMode::Total || self.mode.name() == SIDES[side]
    }

    fn evaluate(&self, call: &str, design: &Design) -> Result<ConeSpectrum, Value> {
        spectrum_in_cone(design, &self.wavelengths, self.angle, self.mode)
            .map_err(|err| error(format!("{call}: {err}")))
    }

    fn range_notices(&self, design: &Design) -> Vec<Value> {
        let mut ids = Vec::new();
        if self.active(0) {
            ids.push(design.incident_medium());
        }
        if self.active(1) {
            ids.push(design.exit_medium());
        }
        ids.push(design.substrate.material.as_str());
        for (_, layers) in layers_of(design)
            .into_iter()
            .enumerate()
            .filter(|(side, _)| self.active(*side))
        {
            ids.extend(layers.iter().filter_map(|layer| layer.material.as_deref()));
        }
        let materials: Vec<_> = ids
            .into_iter()
            .filter_map(|id| design.material(id).ok().map(|material| (id, material)))
            .collect();
        let materials: Vec<_> = materials
            .iter()
            .map(|(id, material)| (thermal_base_id(id), material.as_ref()))
            .collect();
        materials_range_coverage(&materials, self.band).offenders.into_iter().map(|offender| json!({
            "id": offender.id, "name": offender.name, "rangeNm": offender.range_nm, "heldFlat": offender.held_flat,
        })).collect()
    }
}

fn layers_of(design: &Design) -> [&[Layer]; 2] {
    [&design.front_layers, &design.back_layers]
}

fn modified(design: &Design) -> Design {
    let mut design = design.clone();
    if design.surface_mode() == "symmetric" {
        design.surface_mode = Some("both_independent".into());
    }
    design
}

fn row_list<'a>(
    call: &str,
    options: &'a Value,
    list: &str,
    fields: &[&str],
) -> Result<&'a [Value], Value> {
    let Some(value) = options.get(list) else {
        return Ok(&[]);
    };
    value.as_array().map(Vec::as_slice).ok_or_else(|| {
        bad_value(
            call,
            list,
            &format!("a list of rows, each {{ {} }}", fields.join(", ")),
            value,
        )
    })
}

struct RowReader<'a> {
    call: &'a str,
    mode: EvalMode,
    counts: [usize; 2],
    fields: &'a [&'a str],
    seen: HashSet<(usize, usize)>,
}

impl RowReader<'_> {
    fn read(&mut self, path: &str, row: &Value) -> Result<(usize, usize), Value> {
        if !row.is_object() {
            return Err(bad_value(
                self.call,
                path,
                &format!("a row {{ {} }}", self.fields.join(", ")),
                row,
            ));
        }
        check_keys(self.call, row, self.fields, &format!("{path}."))?;
        let mode = self.mode.name();
        let fallback = match (self.mode, self.counts) {
            (EvalMode::Total, [front, back]) if front > 0 && back > 0 => None,
            (EvalMode::Total, [0, back]) if back > 0 => Some("back"),
            (EvalMode::Total, _) => Some("front"),
            _ => Some(mode),
        };
        let given = row.get("side").filter(|value| !value.is_null());
        let side = given.map_or(fallback, Value::as_str);
        let side = SIDES
            .iter()
            .position(|&name| side == Some(name) && (mode == "total" || name == mode))
            .ok_or_else(|| {
                let takes = match (self.mode, fallback) {
                    (EvalMode::Total, Some(_)) => "'front' or 'back'".into(),
                    (EvalMode::Total, None) => {
                        "'front' or 'back', given on each row of a whole part coated on both sides"
                            .into()
                    }
                    _ => format!("'{mode}', the side computed"),
                };
                let mut refusal = bad_value(
                    self.call,
                    &format!("{path}.side"),
                    &takes,
                    given.unwrap_or(&Value::Null),
                );
                if given.is_none() {
                    refusal["fields"]
                        .as_object_mut()
                        .expect("refusal fields")
                        .remove("value");
                    refusal["message"] = json!(format!(
                        "{}: {path}.side is {takes}, not undefined",
                        self.call
                    ));
                }
                refusal
            })?;
        let name = SIDES[side];
        let count = self.counts[side];
        if count == 0 {
            return Err(
                json!({ "code": "emptySide", "message": format!("{}: the {name} has no layers", self.call), "fields": { "call": self.call, "side": name } }),
            );
        }
        let option = format!("{path}.interface");
        let value = &row["interface"];
        let index = value.as_f64().filter(|&n| n >= 0.0 && n < count as f64 && n.fract() == 0.0).map(|n| n as usize).ok_or_else(|| {
            bad_value(self.call, &option, &format!("a whole number from 0, the substrate's surface, to {}, the {name}'s layer count", count - 1), value)
        })?;
        if !self.seen.insert((side, index)) {
            return Err(bad_value(
                self.call,
                &option,
                &format!("an interface no other row of the {name} names"),
                value,
            ));
        }
        Ok((side, index))
    }
}

fn curve_values(spectrum: &ConeSpectrum) -> [&[f64]; 9] {
    let [avg, s, p] = [&spectrum.average, &spectrum.s, &spectrum.p];
    [
        &avg.reflectance,
        &avg.transmittance,
        &s.reflectance,
        &s.transmittance,
        &p.reflectance,
        &p.transmittance,
        &avg.absorptance,
        &s.absorptance,
        &p.absorptance,
    ]
}

const CURVE_KEYS: [&str; 9] = ["R", "T", "Rs", "Ts", "Rp", "Tp", "A", "As", "Ap"];

fn curves(spectrum: &ConeSpectrum, count: usize) -> Map<String, Value> {
    CURVE_KEYS
        .into_iter()
        .zip(curve_values(spectrum))
        .take(count)
        .map(|(key, values)| (key.into(), json!(values)))
        .collect()
}

fn add_slices(
    materials: &mut Map<String, Value>,
    out: &mut Vec<Layer>,
    ids: [&str; 2],
    grade: Grade<'_>,
    label: &str,
) -> Result<(), Value> {
    let Grade {
        thickness,
        profile,
        slices,
    } = grade;
    out.try_reserve(slices)
        .map_err(|err| error(format!("Cannot reserve {slices} graded slices: {err}")))?;
    for i in 0..slices {
        let id = format!("__ilMix:{label}:{i}");
        let t = (i as f64 + 0.5) / slices as f64;
        let fraction = match profile {
            "parabolic" => t * t,
            "invParabolic" => 1.0 - (1.0 - t) * (1.0 - t),
            "exponential" => (t * 3.0).exp_m1() / 3.0_f64.exp_m1(),
            "sigmoid" => {
                let logistic = |x: f64| 1.0 / (1.0 + x.exp());
                (logistic(-12.0 * (t - 0.5)) - logistic(6.0)) / (logistic(-6.0) - logistic(6.0))
            }
            _ => t,
        };
        materials.insert(
            id.clone(),
            json!({ "id": id, "mixOf": ids, "fraction": fraction }),
        );
        out.push(derived_layer(id, thickness / slices as f64));
    }
    Ok(())
}

fn derived_layer(id: String, thickness: f64) -> Layer {
    Layer {
        id: Some(id.clone()),
        material: Some(id),
        thickness_nm: Some(thickness),
        locked: Some(false),
        other: Map::new(),
    }
}

fn material(layer: &Layer) -> &str {
    layer.material.as_deref().unwrap_or("Air")
}

pub(super) fn inhomogeneities(
    design: &Design,
    options: &Value,
    original: &Value,
    catalogs: &Arc<Catalogs>,
) -> CallResult {
    let call = "inhomogeneities";
    check_options(
        call,
        options,
        &[
            "interlayers",
            "start",
            "end",
            "step",
            "angle",
            "side",
            "env",
        ],
    )?;
    let scan = Scan::new(call, design, options)?;
    let layers = layers_of(design);
    let counts = layers.map(|layers| {
        if layers.is_empty() {
            0
        } else {
            layers.len() + 1
        }
    });
    let fields = &["side", "interface", "thickness", "profile", "slices"];
    let mut reader = RowReader {
        call,
        mode: scan.mode,
        counts,
        fields,
        seen: HashSet::new(),
    };
    let mut grades = [HashMap::new(), HashMap::new()];
    let mut rows = Vec::new();
    let mut added_thickness = 0.0;
    for (i, row) in row_list(call, options, "interlayers", fields)?
        .iter()
        .enumerate()
    {
        let path = format!("interlayers[{i}]");
        let (side, interface) = reader.read(&path, row)?;
        let options = RowOptions {
            call,
            row,
            path: &path,
        };
        let thickness = options.number("thickness", 5.0, "a thickness in nm, 0 or more", |n| {
            n >= 0.0
        })?;
        let profile = options.choice("profile", "linear", &PROFILES)?;
        let slices = options.number("slices", 10.0, "a whole number of slices, 2 or more", |n| {
            n >= 2.0 && n.fract() == 0.0
        })? as usize;
        let n = layers[side].len();
        let boundary = if side == 0 { n - interface } else { interface };
        let ids = adjoining(design, side, boundary).map(thermal_base_id);
        rows.push(json!({ "side": SIDES[side], "interface": interface, "thickness": thickness, "profile": profile, "slices": slices, "materials": ids }));
        if thickness > 0.0 {
            grades[side].insert(
                boundary,
                Grade {
                    thickness,
                    profile,
                    slices,
                },
            );
            added_thickness += thickness;
        }
    }
    require_resolved(design)?;
    let graded = graded_design(design, &grades)?;
    let homogeneous = scan.evaluate(call, design)?;
    let changed = scan.evaluate(call, &graded)?;
    let specification = if original
        .get("qualifiers")
        .and_then(Value::as_array)
        .is_some_and(|rows| !rows.is_empty())
    {
        super::super::scoring::check_with(original, catalogs, |design| {
            graded_design(&design, &grades)
        })?
    } else {
        Value::Null
    };
    Ok(json!({
        "mode": scan.mode.name(), "angle": scan.angle, "wavelength": scan.wavelengths,
        "homogeneous": curves(&homogeneous, 9), "graded": curves(&changed, 9), "interlayers": rows,
        "addedThickness": added_thickness, "specification": specification, "outOfRange": scan.range_notices(design),
    }))
}

#[derive(Clone, Copy)]
struct Grade<'a> {
    thickness: f64,
    profile: &'a str,
    slices: usize,
}

fn adjoining(design: &Design, side: usize, boundary: usize) -> [&str; 2] {
    let layers = layers_of(design)[side];
    let [first, last] = if side == 0 {
        [design.incident_medium(), &design.substrate.material]
    } else {
        [&design.substrate.material, design.exit_medium()]
    };
    [
        boundary
            .checked_sub(1)
            .and_then(|i| layers.get(i))
            .map_or(first, material),
        layers.get(boundary).map_or(last, material),
    ]
}

fn graded_design(
    design: &Design,
    grades: &[HashMap<usize, Grade<'_>>; 2],
) -> Result<Design, Value> {
    let mut graded = modified(design);
    let layers = layers_of(design);
    let materials = graded.materials.get_or_insert_with(Map::new);
    for (side, (grades, out)) in grades
        .iter()
        .zip([&mut graded.front_layers, &mut graded.back_layers])
        .enumerate()
    {
        if grades.is_empty() {
            continue;
        }
        out.clear();
        for index in 0..=layers[side].len() {
            if let Some(grade) = grades.get(&index) {
                let label = format!("{}:{}", SIDES[side], index as isize - 1);
                add_slices(
                    materials,
                    out,
                    adjoining(design, side, index),
                    *grade,
                    &label,
                )?;
            }
            out.extend(layers[side].get(index).cloned());
        }
    }
    Ok(graded)
}

struct RowOptions<'row, 'context> {
    call: &'context str,
    row: &'row Value,
    path: &'context str,
}

impl<'row> RowOptions<'row, '_> {
    fn number(
        &self,
        key: &str,
        default: f64,
        takes: &str,
        allowed: impl FnOnce(f64) -> bool,
    ) -> Result<f64, Value> {
        number((self.call, self.row), key, default, takes, allowed)
            .map_err(|refusal| self.prefix(key, refusal))
    }

    fn choice(&self, key: &str, default: &'row str, choices: &[&str]) -> Result<&'row str, Value> {
        choice(self.call, self.row, key, default, choices)
            .map_err(|refusal| self.prefix(key, refusal))
    }

    fn prefix(&self, key: &str, refusal: Value) -> Value {
        let takes = refusal["fields"]["takes"]
            .as_str()
            .expect("bad-value refusal");
        bad_value(
            self.call,
            &format!("{}.{key}", self.path),
            takes,
            &self.row[key],
        )
    }
}
