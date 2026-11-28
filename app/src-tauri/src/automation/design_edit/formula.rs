use std::collections::{HashMap, HashSet};

use serde_json::json;
use tf_design::new_layer_id;
use tf_materials::Library;

use super::{
    Arc, CallResult, Catalogs, Design, Map, Side, Value, check, design_arg, error, explicit_side,
    mirrored, mode, number, options, parse_design, refusal, require_material, shown, with_layers,
};

mod parser;

const CALL: &str = "stackFromFormula";
const KNOWN: &[&str] = &[
    "side",
    "formula",
    "symbols",
    "referenceWavelength",
    "startFromSubstrate",
];

struct Issue {
    message: String,
    position: usize,
}

impl Issue {
    fn at(message: impl Into<String>, position: usize) -> Self {
        Self {
            message: message.into(),
            position,
        }
    }

    fn error(self) -> Value {
        error(format!(
            "{CALL}: the formula does not read: {}, at character {}",
            self.message,
            self.position + 1
        ))
    }
}

pub(super) fn apply(args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    let mut raw = design_arg(args, CALL)?;
    let opts = options(args.get(1), CALL, KNOWN)?;
    let side = explicit_side(opts.get("side"))?;
    let symmetric = mode(&raw) == "symmetric";
    if symmetric && side == Side::Back {
        return Err(error(
            "stackFromFormula: in symmetric mode the back mirrors the front; give the front",
        ));
    }
    let reference = opts
        .get("referenceWavelength")
        .or_else(|| raw.get("referenceWavelength").filter(|v| !v.is_null()));
    let reference = number(
        CALL,
        "referenceWavelength",
        reference.or(Some(&Value::from(550))),
        |n| n > 0.0,
        "a wavelength in nm above 0",
    )?;
    let from_substrate = opts.get("startFromSubstrate").unwrap_or(&Value::Bool(true));
    check(
        CALL,
        "startFromSubstrate",
        Some(from_substrate),
        from_substrate.is_boolean(),
        "true or false",
    )?;
    let design = parse_design(&raw, catalogs)?;
    let supplied = symbol_options(&opts, &design)?;
    let symbols = symbol_map(&supplied);
    let text = opts
        .get("formula")
        .filter(|value| !value.is_null())
        .map_or_else(String::new, formula_text);
    let parsed = parser::parse(&text).map_err(Issue::error)?;
    let mut front = compile(&parsed, &symbols, &supplied, &design, reference)?;
    if from_substrate == &Value::Bool(true) {
        front.reverse()
    }
    raw["referenceWavelength"] = json!(reference);
    raw["stackFormula"] = opts.get("formula").cloned().unwrap_or(Value::String(text));
    if side == Side::Back {
        front = mirrored(&front)
    }
    with_layers(&mut raw, side, front);
    if !symmetric {
        promote(&mut raw)
    }
    Ok(raw)
}

fn symbol_options(opts: &Map<String, Value>, design: &Design) -> Result<Map<String, Value>, Value> {
    let Some(given) = opts.get("symbols") else {
        return Ok(Map::new());
    };
    let entries = given.as_object().ok_or_else(|| error("stackFromFormula: symbols is an object naming each letter's material, such as {\"H\": \"Ta2O5\", \"L\": \"SiO2\"}"))?;
    for id in entries.values() {
        require_material(design, Some(id))
            .map_err(|e| error(format!("{CALL}: {}", shown(&e["message"]))))?;
    }
    Ok(entries.clone())
}

fn symbol_map(supplied: &Map<String, Value>) -> HashMap<&str, &str> {
    let mut symbols = HashMap::from([
        ("H", "builtin:TiO2"),
        ("L", "builtin:SiO2"),
        ("M", "builtin:Al2O3"),
    ]);
    symbols.extend(
        supplied
            .iter()
            .filter_map(|(symbol, id)| Some((symbol.as_str(), id.as_str()?))),
    );
    symbols
}

fn formula_text(given: &Value) -> String {
    match given {
        Value::Object(_) => "[object Object]".to_owned(),
        Value::Array(items) => items
            .iter()
            .map(|value| {
                if value.is_null() {
                    String::new()
                } else {
                    formula_text(value)
                }
            })
            .collect::<Vec<_>>()
            .join(","),
        _ => shown(given),
    }
}

fn promote(design: &mut Value) {
    let front = !Side::Front.layers(design).is_empty();
    let back = !Side::Back.layers(design).is_empty();
    match (mode(design), front, back) {
        ("front_only" | "back_only", true, true) => {
            design["surfaceMode"] = json!("both_independent")
        }
        ("front_only", false, true) => design["surfaceMode"] = json!("back_only"),
        ("back_only", true, false) => design["surfaceMode"] = json!("front_only"),
        _ => (),
    }
}

struct LayerSpec<'a> {
    symbol: Option<&'a str>,
    material: String,
    coefficient: f64,
    position: usize,
}

impl LayerSpec<'_> {
    fn build(
        &self,
        design: &Design,
        indices: &mut HashMap<String, f64>,
        lambda: f64,
    ) -> CallResult {
        let n = *indices.entry(self.material.clone()).or_insert_with(|| {
            design
                .material(&self.material)
                .map_or(f64::NAN, |material| material.nk(lambda).n)
        });
        if n.is_nan() || n <= 0.0 {
            let name = self
                .material
                .split_once(':')
                .map_or(self.material.as_str(), |(_, name)| name);
            return Err(Issue::at(format!("{name} has no refractive index at λ₀ = {lambda} nm, so its quarter wave has no thickness there. Choose another λ₀ or material"), self.position).error());
        }
        let thickness = self.coefficient * lambda / (4.0 * n);
        Ok(
            json!({ "id": new_layer_id(), "material": self.material, "thickness": thickness, "locked": false }),
        )
    }
}

fn compile(
    parsed: &parser::Formula<'_>,
    symbols: &HashMap<&str, &str>,
    supplied: &Map<String, Value>,
    design: &Design,
    lambda: f64,
) -> Result<Vec<Value>, Value> {
    let (named_media, mut unknown) = media(parsed, symbols);
    let mut specs = Vec::new();
    for &atom in &parsed.atoms {
        if let Some(resolved) = resolve(atom, symbols) {
            specs.extend(resolved)
        } else {
            unknown.push(atom)
        }
        if specs.len() > parser::MAX_LAYERS {
            return Err(parser::too_many(atom.position).error());
        }
    }
    if !unknown.is_empty() {
        return Err(unknown_symbols(unknown));
    }
    let mut indices = HashMap::new();
    let layers = specs
        .iter()
        .map(|spec| spec.build(design, &mut indices, lambda))
        .collect::<Result<_, _>>()?;
    check_used(&specs, supplied)?;
    if named_media {
        return Err(refusal(
            "formulaMedia",
            json!({ "call": CALL }),
            "stackFromFormula: the formula names media; write the layers alone, such as '(HL)^5 H', and set the media with setDesignSetup",
        ));
    }
    Ok(layers)
}

fn media<'a>(
    parsed: &parser::Formula<'a>,
    symbols: &HashMap<&str, &str>,
) -> (bool, Vec<parser::Atom<'a>>) {
    let substrate = parsed.substrate.filter(|side| {
        !["sub", "substrate"]
            .iter()
            .any(|name| side.symbol.eq_ignore_ascii_case(name))
    });
    let mut unknown = Vec::new();
    let mut named = false;
    for atom in [parsed.incident, substrate].into_iter().flatten() {
        if direct(atom.symbol).is_some() || symbols.contains_key(atom.symbol) {
            named = true
        } else {
            unknown.push(atom)
        }
    }
    (named, unknown)
}

fn unknown_symbols(mut unknown: Vec<parser::Atom<'_>>) -> Value {
    unknown.sort_by_key(|a| a.position);
    let first = unknown.first().map_or(0, |a| a.position);
    let mut seen = HashSet::new();
    let names: Vec<_> = unknown
        .iter()
        .map(|a| a.symbol)
        .filter(|&sym| seen.insert(sym))
        .collect();
    let suffix = if names.len() > 1 { "s" } else { "" };
    Issue::at(
        format!(
            "Unknown symbol{suffix}: {}. Assign a material",
            names.join(", ")
        ),
        first,
    )
    .error()
}

fn check_used(specs: &[LayerSpec<'_>], supplied: &Map<String, Value>) -> Result<(), Value> {
    let mut seen = HashSet::new();
    let used: Vec<_> = specs
        .iter()
        .filter_map(|spec| spec.symbol)
        .filter(|&sym| seen.insert(sym))
        .collect();
    if let Some(unused) = supplied.keys().find(|key| !seen.contains(key.as_str())) {
        return Err(error(format!(
            "{CALL}: the formula does not use the symbol '{unused}'; it uses {}",
            used.join(", ")
        )));
    }
    Ok(())
}

fn direct(symbol: &str) -> Option<String> {
    if symbol == "Glass" {
        return Some("builtin:BK7".to_owned());
    }
    Library::builtin()
        .get(symbol)
        .map(|_| format!("builtin:{symbol}"))
}

fn resolve<'a>(
    atom: parser::Atom<'a>,
    symbols: &HashMap<&str, &str>,
) -> Option<Vec<LayerSpec<'a>>> {
    let symbol = atom.symbol;
    let position = atom.position;
    let spec = |symbol, material, coefficient| LayerSpec {
        symbol,
        material,
        coefficient,
        position,
    };
    if let Some(material) = symbols.get(symbol) {
        return Some(vec![spec(
            Some(symbol),
            (*material).to_owned(),
            atom.coefficient,
        )]);
    }
    if let Some(material) = direct(symbol) {
        return Some(vec![spec(None, material, atom.coefficient)]);
    }
    let mut layers = Vec::new();
    let mut start = 0;
    for (i, c) in symbol.bytes().enumerate() {
        if c.is_ascii_digit() {
            continue;
        }
        if !c.is_ascii_alphabetic() {
            return None;
        }
        let letter = &symbol[i..i + 1];
        let material = symbols.get(letter)?;
        let coefficient = if layers.is_empty() {
            atom.coefficient
        } else {
            symbol[start..i].parse().unwrap_or(1.0)
        };
        layers.push(spec(Some(letter), (*material).to_owned(), coefficient));
        start = i + 1;
    }
    if start != symbol.len() {
        return None;
    }
    Some(layers)
}
