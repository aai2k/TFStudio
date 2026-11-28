use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::{Value, json};
use tf_materials::Catalogs;
use tf_nk::Quantity;

use super::measured::curve_list;
use super::{CallResult, error};

pub(super) mod fit;
mod surface;

const GET: &str = "batchMeasurements";
const SET: &str = "setBatchMeasurements";
const SURFACE: &str = "batchMeasurementSurface";
const QUANTITIES: [Quantity; 4] = [Quantity::T, Quantity::R, Quantity::Psi, Quantity::Del];
type Refs = HashMap<Quantity, String>;
type XY = [f64; 2];

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Shape {
    Rectangle,
    Circle,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Geometry {
    shape: Shape,
    width: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    height: Option<f64>,
}

impl Geometry {
    fn height(&self) -> f64 {
        match self.shape {
            Shape::Circle => self.width,
            Shape::Rectangle => self.height.unwrap_or_default(),
        }
    }

    fn contains(&self, [x, y]: XY) -> bool {
        let height = self.height();
        let tolerance = self.width.max(height) * 1e-12;
        match self.shape {
            Shape::Circle => x.hypot(y) <= self.width / 2.0 + tolerance,
            Shape::Rectangle => {
                x.abs() <= self.width / 2.0 + tolerance && y.abs() <= height / 2.0 + tolerance
            }
        }
    }
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Position {
    id: String,
    #[serde(default)]
    number: u32,
    #[serde(default)]
    xy: Option<XY>,
    #[serde(default)]
    refs: Refs,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct FitSettings {
    substrate_id: String,
    substrate_thickness_mm: f64,
    thickness_nm: f64,
    index_model: String,
}

impl FitSettings {
    fn for_design(design: &Value) -> Self {
        let mut layers = design["frontLayers"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|layer| layer["thickness"].as_f64())
            .filter(|d| *d > 0.0);
        let first = layers.next();
        let thickness_nm = first
            .filter(|_| layers.next().is_none())
            .map_or(100.0, f64::round);
        Self {
            substrate_id: text(&design["substrate"]["material"], "BK7").into(),
            substrate_thickness_mm: design["substrate"]["thickness"].as_f64().unwrap_or(1.0),
            thickness_nm,
            index_model: "cauchy".into(),
        }
    }

    fn validate(&self, call: &str) -> Result<(), Value> {
        if self.substrate_id.trim().is_empty()
            || self.substrate_thickness_mm <= 0.0
            || self.thickness_nm <= 0.0
        {
            return Err(error(format!(
                "{call}: settings need a substrateId, positive substrateThicknessMm and positive thicknessNm"
            )));
        }
        if !["cauchy", "sellmeier", "drude-lorentz"].contains(&self.index_model.as_str()) {
            return Err(error(format!(
                "{call}: indexModel is cauchy, sellmeier or drude-lorentz"
            )));
        }
        Ok(())
    }
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Worksheet {
    geometry: Geometry,
    #[serde(default)]
    positions: Vec<Position>,
    settings: FitSettings,
}

fn text<'a>(value: &'a Value, fallback: &'a str) -> &'a str {
    value
        .as_str()
        .filter(|text| !text.is_empty())
        .unwrap_or(fallback)
}

fn design<'a>(args: &'a [Value], call: &str) -> Result<&'a Value, Value> {
    args.first()
        .filter(|value| value.is_object())
        .ok_or_else(|| error(format!("{call}: give a design object")))
}

fn read<T: DeserializeOwned>(raw: &Value, call: &str, name: &str) -> Result<T, Value> {
    T::deserialize(raw).map_err(|why| error(format!("{call}: {name}: {why}")))
}

fn optional<T: DeserializeOwned + Default>(raw: Option<&Value>, call: &str) -> Result<T, Value> {
    raw.filter(|value| !value.is_null())
        .map_or_else(|| Ok(T::default()), |value| read(value, call, "options"))
}

fn worksheet(design: &Value, call: &str) -> Result<Worksheet, Value> {
    let raw = &design["batchMeasurements"];
    if !raw.is_null() {
        return read(raw, call, "worksheet");
    }
    Ok(Worksheet {
        geometry: Geometry {
            shape: Shape::Rectangle,
            width: 100.0,
            height: Some(100.0),
        },
        positions: Vec::new(),
        settings: FitSettings::for_design(design),
    })
}

struct Curves<'a>(HashMap<(&'a str, &'a str), &'a Value>);

impl<'a> Curves<'a> {
    fn new(design: &'a Value) -> Self {
        let curves = [
            ("measuredCurves", &QUANTITIES[..2]),
            ("measuredEllipsometry", &QUANTITIES[2..]),
        ];
        Self(
            curves
                .into_iter()
                .flat_map(|(key, quantities)| {
                    curve_list(design, key).iter().filter_map(|curve| {
                        let quantity = curve["quantity"].as_str()?;
                        let id = curve["id"].as_str()?;
                        quantities
                            .iter()
                            .any(|q| q.name() == quantity)
                            .then_some(((quantity, id), curve))
                    })
                })
                .collect(),
        )
    }

    fn get(&self, refs: &Refs, quantity: Quantity) -> Option<&'a Value> {
        let id = refs.get(&quantity)?;
        self.0.get(&(quantity.name(), id.as_str())).copied()
    }

    fn validate(&self, refs: &Refs, call: &str, owner: &str) -> Result<(), Value> {
        for quantity in QUANTITIES {
            if let Some(id) = refs.get(&quantity)
                && !id.is_empty()
                && self.get(refs, quantity).is_none()
            {
                return Err(error(format!(
                    "{call}: {owner} assigns '{}' to {}, but the design has no {} curve with that ID",
                    id,
                    quantity.name(),
                    quantity.name()
                )));
            }
        }
        Ok(())
    }

    fn summaries(&self) -> Vec<Value> {
        let mut curves: Vec<_> = self.0.iter().collect();
        curves.sort_by_key(|((quantity, id), curve)| (*quantity, curve["name"].as_str(), *id));
        curves
            .into_iter()
            .map(|((quantity, id), curve)| {
                json!({
                    "id": id, "quantity": quantity, "name": curve["name"], "angle": curve["aoi"],
                    "pol": text(&curve["pol"], "avg"), "side": text(&curve["side"], "front"),
                    "deltaConvention": curve["deltaConvention"], "cosDelta": curve["cosDelta"],
                })
            })
            .collect()
    }
}

fn save(design: &Value, raw: &Value, curves: &Curves<'_>) -> CallResult {
    let mut sheet: Worksheet = read(raw, SET, "worksheet")?;
    if sheet.geometry.width <= 0.0
        || sheet.geometry.height() <= 0.0
        || sheet.geometry.height.is_some_and(|height| height <= 0.0)
    {
        return Err(error(format!(
            "{SET}: substrate dimensions in mm must be positive"
        )));
    }
    if sheet.geometry.height.is_none() {
        sheet.geometry.height = Some(sheet.geometry.width);
    }
    sheet.settings.validate(SET)?;
    let mut ids = HashSet::new();
    let mut numbers = HashSet::new();
    for (index, position) in sheet.positions.iter_mut().enumerate() {
        if position.id.trim().is_empty() || !ids.insert(position.id.as_str()) {
            return Err(error(format!(
                "{SET}: position IDs must be nonempty and unique"
            )));
        }
        if position.number == 0 {
            position.number = u32::try_from(index + 1).map_err(|e| error(e.to_string()))?;
        }
        if !numbers.insert(position.number) {
            return Err(error(format!("{SET}: position numbers must be unique")));
        }
        if position.xy.is_some_and(|xy| !sheet.geometry.contains(xy)) {
            return Err(error(format!(
                "{SET}: position '{}' is outside the substrate",
                position.id
            )));
        }
        curves.validate(&position.refs, SET, &position.id)?;
    }
    let mut result = design.clone();
    result["batchMeasurements"] = json!(sheet);
    Ok(result)
}

pub(super) fn call(name: &str, args: &[Value], _: &Arc<Catalogs>) -> CallResult {
    let design = design(args, name)?;
    let curves = Curves::new(design);
    let options = args.get(1);
    match name {
        GET => Ok(json!({ "worksheet": worksheet(design, GET)?, "curves": curves.summaries() })),
        SET => save(design, options.unwrap_or(&Value::Null), &curves),
        SURFACE => surface::run(
            &worksheet(design, SURFACE)?,
            &curves,
            optional(options, SURFACE)?,
        ),
        _ => Err(error(format!(
            "Unknown batch measurement operation '{name}'"
        ))),
    }
}
