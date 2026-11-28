use std::{cmp::Ordering, collections::HashSet, sync::Arc};

use serde_json::{Map, Value, json};
use tf_design::{Design, new_layer_id};
use tf_materials::{Catalogs, Nk};

use super::{
    CallResult,
    design::{bad_value, options},
    design_edit, error, optics, parse_design,
    wire::wire_number,
};

mod search;

use search::{Pass, Request, Solution};

const SEARCH: &[&str] = &[
    "pass", "edge", "angle", "a", "b", "incident", "lower", "upper", "step", "periods",
];
const APPLY: &[&str] = &["solution", "side", "mode"];

struct Inputs {
    request: Request,
    pass: String,
    ids: [String; 2],
    incident: String,
    absorbing: Vec<String>,
    periods: usize,
}

struct Options<'a> {
    call: &'a str,
    given: &'a Map<String, Value>,
}

impl<'a> Options<'a> {
    fn checked<T>(
        &self,
        key: &str,
        default: T,
        takes: &str,
        read: impl FnOnce(&'a Value) -> Option<T>,
    ) -> Result<T, Value> {
        let Some(value) = self.given.get(key) else {
            return Ok(default);
        };
        read(value).ok_or_else(|| bad_value(self.call, key, takes, value))
    }
}

fn whole(value: &Value) -> Option<usize> {
    let number = value.as_f64()?;
    (number.fract() == 0.0 && number >= 0.0 && number < usize::MAX as f64)
        .then_some(number as usize)
}

fn default_pair(design: &Design, lambda: f64) -> [String; 2] {
    let mut seen = HashSet::new();
    let mut ranked: Vec<_> = design
        .front_layers
        .iter()
        .filter_map(|layer| layer.material.as_deref())
        .filter(|id| !id.is_empty() && seen.insert(*id))
        .map(|id| {
            (
                id,
                design.material(id).map_or(f64::NAN, |mat| mat.nk(lambda).n),
            )
        })
        .collect();
    ranked.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(Ordering::Equal));
    match ranked.as_slice() {
        [high, .., low] => [low.0.to_owned(), high.0.to_owned()],
        _ => ["builtin:SiO2".into(), "builtin:TiO2".into()],
    }
}

fn search_inputs(
    raw: &Value,
    opts: &Options<'_>,
    design: &Design,
    catalogs: &Catalogs,
) -> Result<Inputs, Value> {
    let call = opts.call;
    let unresolved = design.unresolved_materials();
    if !unresolved.is_empty() {
        return Err(error(format!(
            "The design names materials that resolve to nothing: {}",
            unresolved.join(", ")
        )));
    }
    let reference = raw["referenceWavelength"]
        .as_f64()
        .filter(|lambda| *lambda != 0.0)
        .unwrap_or(550.0);
    let pass = opts.checked("pass", "short", "'short' or 'long'", |value| {
        value
            .as_str()
            .filter(|pass| matches!(*pass, "short" | "long"))
    })?;
    let lambda = opts.checked("edge", reference, "a wavelength in nm above 0", |value| {
        value.as_f64().filter(|v| *v > 0.0)
    })?;
    if lambda <= 0.0 {
        return Err(bad_value(
            call,
            "edge",
            "a wavelength in nm above 0",
            &json!(lambda),
        ));
    }
    let angle = opts.checked(
        "angle",
        0.0,
        "an angle of incidence in degrees, 0 <= angle < 90",
        |value| value.as_f64().filter(|v| (0.0..90.0).contains(v)),
    )?;
    let lower = opts.checked("lower", 0.1, "a number of quarter waves from 0", |value| {
        value.as_f64().filter(|v| *v >= 0.0)
    })?;
    let upper = opts.checked(
        "upper",
        1.0,
        "a number of quarter waves above lower and up to 2",
        |value| value.as_f64().filter(|v| *v > lower && *v <= 2.0),
    )?;
    if upper <= lower {
        return Err(bad_value(
            call,
            "upper",
            "a number of quarter waves above lower and up to 2",
            &json!(upper),
        ));
    }
    let step = opts.checked("step", 0.05, "a step of 0.0001 or more", |value| {
        value.as_f64().filter(|v| *v >= 0.0001)
    })?;
    let periods = opts.checked("periods", 10, "a whole number of periods from 1", |value| {
        whole(value).filter(|v| *v > 0)
    })?;
    let [base_a, base_b] = default_pair(design, reference);
    let base_incident = raw["incidentMedium"]
        .as_str()
        .filter(|id| !id.is_empty())
        .unwrap_or("builtin:Air");
    let material_id = |key, default: String| -> Result<(String, Nk), Value> {
        let id = opts.checked(key, default, "a material id", |value| {
            value
                .as_str()
                .filter(|id| !id.is_empty())
                .map(str::to_owned)
        })?;
        let material = design.material(&id).map_err(|_| {
            let failure = optics::unknown_material(&id, catalogs);
            let message = failure["message"].as_str().unwrap_or("Unknown material");
            error(format!("{call}: {key}: {message}"))
        })?;
        Ok((id, material.nk(lambda)))
    };
    let (a, na) = material_id("a", base_a)?;
    let (b, nb) = material_id("b", base_b)?;
    let (incident, ni) = material_id("incident", base_incident.to_owned())?;
    let absorbing = [(&a, na), (&b, nb)]
        .into_iter()
        .filter(|(_, index)| index.k > 0.0)
        .map(|(id, _)| id.clone())
        .collect();
    let direction = if pass == "short" {
        Pass::Short
    } else {
        Pass::Long
    };
    Ok(Inputs {
        request: Request {
            pass: direction,
            lambda,
            angle,
            incident: ni.n,
            indices: [na.n, nb.n],
            lower,
            upper,
            step,
        },
        pass: pass.to_owned(),
        ids: [a, b],
        incident,
        absorbing,
        periods,
    })
}

impl Inputs {
    fn solutions(&self, call: &str) -> Result<Vec<Solution>, Value> {
        self.solutions_with_progress(call, |_, _| true)
    }

    fn solutions_with_progress(
        &self,
        call: &str,
        progress: impl Fn(usize, usize) -> bool,
    ) -> Result<Vec<Solution>, Value> {
        let r = &self.request;
        let [a, b] = r.indices;
        let mistake = if [a, b, r.incident]
            .iter()
            .any(|n| !n.is_finite() || *n <= 0.0)
        {
            "A material has no refractive index at the edge wavelength."
        } else if a == b {
            "Materials A and B have the same index at the edge wavelength."
        } else if a.min(b) <= r.incident * (r.angle * std::f64::consts::PI / 180.0).sin() {
            "A material is past its critical angle at this angle of incidence."
        } else {
            return Ok(search::search_with_progress(r, progress));
        };
        Err(error(format!("{call}: {mistake}")))
    }

    fn symbols(&self) -> [char; 2] {
        if self.request.indices[0] > self.request.indices[1] {
            ['H', 'L']
        } else {
            ['L', 'H']
        }
    }

    fn formula(&self, solution: &Solution) -> String {
        let symbols = self.symbols();
        let a = term(solution.a, symbols[solution.outer]);
        let b = term(solution.b, symbols[1 - solution.outer]);
        let body = match solution.c {
            Some(c) => format!("{a} {b} {} {b} {a}", term(c, symbols[solution.outer])),
            None => format!("{a} {b} {a}"),
        };
        if self.periods == 1 {
            body
        } else {
            format!("({body})^{}", self.periods)
        }
    }

    fn report(&self, solutions: &[Solution]) -> Value {
        let r = &self.request;
        let solutions: Vec<_> = solutions.iter().map(|solution| json!({
            "outer": (["A", "B"][solution.outer]),
            "a": solution.a, "b": solution.b, "c": solution.c, "sigma": solution.sigma,
            "zoneS": wire_number(solution.zone_s), "zoneP": wire_number(solution.zone_p),
            "passWidth": wire_number(solution.pass_width), "formula": self.formula(solution),
        })).collect();
        json!({
            "pass": self.pass, "edge": r.lambda, "angle": r.angle, "periods": self.periods,
            "materials": { "a": self.ids[0], "b": self.ids[1], "incident": self.incident },
            "indices": { "a": r.indices[0], "b": r.indices[1], "incident": r.incident },
            "absorbing": self.absorbing, "solutions": solutions,
        })
    }
}

fn term(coefficient: f64, symbol: char) -> String {
    let fixed = format!("{coefficient:.6}");
    format!(
        "{}{symbol}",
        fixed.trim_end_matches('0').trim_end_matches('.')
    )
}

fn joined(layers: Vec<Value>) -> Vec<Value> {
    let mut result: Vec<Value> = Vec::with_capacity(layers.len());
    for layer in layers {
        if let Some(previous) = result
            .last_mut()
            .filter(|previous| previous["material"] == layer["material"])
        {
            previous["thickness"] = json!(
                previous["thickness"].as_f64().unwrap_or(0.0)
                    + layer["thickness"].as_f64().unwrap_or(0.0)
            );
        } else {
            result.push(layer);
        }
    }
    result
}

fn mirror(front: &[Value]) -> Vec<Value> {
    front
        .iter()
        .rev()
        .map(|layer| {
            let mut layer = layer.clone();
            if let Some(id) = layer["id"].as_str() {
                layer["id"] = json!(format!("b-{id}"));
            }
            layer
        })
        .collect()
}

fn ensure_ids(layers: &mut [Value]) {
    let mut seen = HashSet::new();
    for layer in layers {
        let keep = layer["id"]
            .as_str()
            .filter(|id| !id.is_empty())
            .is_some_and(|id| seen.insert(id.to_owned()));
        if !keep {
            let id = new_layer_id();
            seen.insert(id.clone());
            layer["id"] = json!(id);
        }
    }
}

fn compiled_layers(
    raw: &Value,
    input: &Inputs,
    formula: &str,
    catalogs: &Arc<Catalogs>,
) -> Result<Vec<Value>, Value> {
    let symbols: Map<_, _> = input
        .symbols()
        .into_iter()
        .zip(input.ids.iter().cloned())
        .map(|(symbol, id)| (symbol.to_string(), json!(id)))
        .collect();
    let compiled = design_edit::call(
        "stackFromFormula",
        &[
            raw.clone(),
            json!({
                "formula": formula, "symbols": symbols, "side": "front",
                "referenceWavelength": input.request.lambda, "startFromSubstrate": false,
            }),
        ],
        catalogs,
    )
    .map_err(|failure| {
        let cause = failure["message"].as_str().unwrap_or("unknown build error");
        error(format!(
            "applyEdgeFilter: the formula {formula} does not build: {cause}"
        ))
    })?;
    let Value::Array(layers) = compiled["frontLayers"].clone() else {
        return Err(error(
            "applyEdgeFilter: Stack Formula did not return a coating",
        ));
    };
    Ok(joined(layers))
}

fn put_layers(raw: &mut Value, side: &str, mode: &str, mut new_layers: Vec<Value>) {
    let symmetric = raw["surfaceMode"] == "symmetric";
    let key = if side == "front" {
        "frontLayers"
    } else {
        "backLayers"
    };
    if side == "back" {
        new_layers = mirror(&new_layers);
    }
    if mode == "append" {
        let previous = raw[key].as_array().cloned().unwrap_or_default();
        if side == "front" {
            new_layers.extend(previous);
        } else {
            new_layers.splice(..0, previous);
        }
    }
    if symmetric {
        raw["backLayers"] = json!(mirror(&new_layers));
    }
    raw[key] = Value::Array(new_layers);
    let front = raw["frontLayers"]
        .as_array()
        .is_some_and(|layers| !layers.is_empty());
    let back = raw["backLayers"]
        .as_array()
        .is_some_and(|layers| !layers.is_empty());
    match raw["surfaceMode"].as_str().unwrap_or("front_only") {
        "front_only" if back => {
            raw["surfaceMode"] = json!(if front {
                "both_independent"
            } else {
                "back_only"
            })
        }
        "back_only" if front => {
            raw["surfaceMode"] = json!(if back {
                "both_independent"
            } else {
                "front_only"
            })
        }
        _ => {}
    }
    for key in ["frontLayers", "backLayers"] {
        if let Some(layers) = raw.get_mut(key).and_then(Value::as_array_mut) {
            ensure_ids(layers);
        }
    }
}

fn apply(raw: &Value, opts: &Options<'_>, input: &Inputs, catalogs: &Arc<Catalogs>) -> CallResult {
    let call = opts.call;
    let mode = opts.checked("mode", "replace", "'replace' or 'append'", |value| {
        value
            .as_str()
            .filter(|mode| matches!(*mode, "replace" | "append"))
    })?;
    let default_side = if raw["surfaceMode"] == "back_only" {
        "back"
    } else {
        "front"
    };
    let side = opts.checked("side", default_side, "'front' or 'back'", |value| {
        value
            .as_str()
            .filter(|side| matches!(*side, "front" | "back"))
    })?;
    if raw["surfaceMode"] == "symmetric" && side == "back" {
        return Err(error(
            "applyEdgeFilter: in symmetric mode the back mirrors the front; give the front",
        ));
    }
    let solutions = input.solutions(call)?;
    let default = json!(0);
    let requested = opts.given.get("solution").unwrap_or(&default);
    let solution = whole(requested)
        .and_then(|index| solutions.get(index))
        .ok_or_else(|| {
            bad_value(
                call,
                "solution",
                &format!(
                    "the place of one of the {} solutions, from 0",
                    solutions.len()
                ),
                requested,
            )
        })?;
    let formula = input.formula(solution);
    let layers = compiled_layers(raw, input, &formula, catalogs)?;
    let mut output = raw.clone();
    if mode == "replace" {
        let medium = if side == "front" {
            "incidentMedium"
        } else {
            "exitMedium"
        };
        output[medium] = json!(input.incident);
        output["referenceWavelength"] = json!(input.request.lambda);
        output["stackFormula"] = json!(formula);
    }
    put_layers(&mut output, side, mode, layers);
    Ok(output)
}

pub(super) fn call(name: &str, args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    let raw = args
        .first()
        .ok_or_else(|| error(format!("{name}: design is required")))?;
    call_on_design(name, raw, args.get(1), catalogs, |_, _| true)
}

/// Search an interactive window can stop by returning false from `progress`.
pub(crate) fn call_on_design(
    name: &str,
    raw: &Value,
    given: Option<&Value>,
    catalogs: &Arc<Catalogs>,
    progress: impl Fn(usize, usize) -> bool,
) -> CallResult {
    let applying = name == "applyEdgeFilter";
    let known = [SEARCH, if applying { APPLY } else { &[] }].concat();
    let given = options(given, name, &known)?;
    let opts = Options {
        call: name,
        given: &given,
    };
    let design = parse_design(raw, catalogs)?;
    let input = search_inputs(raw, &opts, &design, catalogs)?;
    if applying {
        apply(raw, &opts, &input, catalogs)
    } else {
        Ok(input.report(&input.solutions_with_progress(name, progress)?))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn design() -> Value {
        json!({
            "substrate": { "material": "BK7", "thickness": 2 },
            "incidentMedium": "Air", "exitMedium": "H2O",
            "referenceWavelength": 550, "surfaceMode": "front_only",
            "frontLayers": [
                { "id": "held", "material": "SiO2", "thickness": 67.25, "locked": false },
                { "id": "inner", "material": "TiO2", "thickness": 39.75, "locked": false }
            ], "backLayers": [],
        })
    }

    #[test]
    fn replace_and_append_use_joined_formula_layers_and_side_storage_order() {
        let catalogs = Arc::new(Catalogs::new());
        let raw = design();
        let replace = call(
            "applyEdgeFilter",
            &[
                raw.clone(),
                json!({"edge": 700, "periods": 2, "side": "back", "incident": "MgF2"}),
            ],
            &catalogs,
        )
        .unwrap();
        assert_eq!(replace["surfaceMode"], "both_independent");
        assert_eq!(replace["referenceWavelength"], 700.0);
        assert_eq!(replace["exitMedium"], "MgF2");
        assert_eq!(replace["incidentMedium"], raw["incidentMedium"]);
        assert_eq!(replace["substrate"], raw["substrate"]);
        assert_eq!(replace["frontLayers"], raw["frontLayers"]);
        assert_eq!(replace["stackFormula"], "(0.581777L 1.163553H 0.581777L)^2");
        assert_eq!(replace["backLayers"].as_array().unwrap().len(), 5);
        assert_eq!(replace["backLayers"][0]["material"], "SiO2");
        assert!(
            (replace["backLayers"][0]["thickness"].as_f64().unwrap() - 69.959_116_370_256_03).abs()
                < 1e-9
        );

        let append = call(
            "applyEdgeFilter",
            &[
                raw.clone(),
                json!({"edge": 700, "periods": 2, "mode": "append"}),
            ],
            &catalogs,
        )
        .unwrap();
        assert_eq!(append["referenceWavelength"], raw["referenceWavelength"]);
        assert_eq!(append["incidentMedium"], raw["incidentMedium"]);
        assert!(append.get("stackFormula").is_none());
        assert_eq!(append["frontLayers"].as_array().unwrap().len(), 7);
        assert_eq!(append["frontLayers"][5]["id"], "held");
    }

    #[test]
    fn the_symmetric_back_and_out_of_range_selection_are_refused() {
        let catalogs = Arc::new(Catalogs::new());
        let mut raw = design();
        raw["surfaceMode"] = json!("symmetric");
        let refusal = call(
            "applyEdgeFilter",
            &[raw.clone(), json!({"side": "back"})],
            &catalogs,
        )
        .unwrap_err();
        assert!(
            refusal["message"]
                .as_str()
                .unwrap()
                .contains("symmetric mode")
        );
        let refusal =
            call("applyEdgeFilter", &[raw, json!({"solution": 2})], &catalogs).unwrap_err();
        assert_eq!(refusal["code"], "badValue");
        assert_eq!(refusal["fields"]["option"], "solution");
    }
}
