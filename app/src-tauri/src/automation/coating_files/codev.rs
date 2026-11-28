use std::path::Path;

use serde_json::{Value, json};

use super::{CallResult, error, file_name, file_path, read_text};

mod export;
mod import;
mod mic;
mod mul;
mod seq;
mod tokens;

pub(super) use export::save;
pub(super) use import::import;

const MAX_LAYERS: usize = 1000;
const MAX_WAVELENGTHS: usize = 100;
const MAX_ANGLES: usize = 5;
const VALUES_PER_COMMAND: usize = 21;
const FLOAT32_TOLERANCE: f64 = 1.0 / 8_388_608.0;
const NO_STACK: &str = "No coating in this file: it has no MDA stack with a COA layer.";
const NOT_MUL: &str = "This is not a .mul file saved by CODE V.";

type MicRow = [f64; 3];
type MicTables = Vec<(String, Vec<MicRow>)>;
type ParseResult<T> = Result<T, String>;

#[derive(Clone)]
enum Index {
    Label(String),
    Constant { n: f64, k: f64 },
}

impl Index {
    const AIR: Self = Self::Constant { n: 1.0, k: 0.0 };

    fn shown(&self) -> Value {
        match self {
            Self::Label(label) => json!({"label": label, "n": null, "k": null}),
            Self::Constant { n, k } => json!({"label": null, "n": n, "k": k}),
        }
    }
}

struct Layer {
    index: Index,
    thickness: f64,
    code: f64,
}

impl Layer {
    fn locked(&self) -> bool {
        self.code == 100.0
    }

    fn shown(&self) -> Value {
        json!({
            "index": self.index.shown(),
            "thickness": self.thickness,
            "code": self.code,
            "locked": self.locked(),
        })
    }
}

struct Stack {
    title: String,
    reference: f64,
    wavelengths: Vec<f64>,
    angles: Vec<f64>,
    incident: Index,
    substrate: Index,
    layers: Vec<Layer>,
    mic: MicTables,
    warnings: Vec<String>,
}

pub(super) fn read(args: &[Value]) -> CallResult {
    let call = "readCodevCoating";
    let path = file_path(call, args.first())?;
    let stack = read_stack(call, &path)?;
    Ok(json!({
        "fileName": file_name(&path),
        "title": stack.title,
        "reference": file_number(stack.reference),
        "wavelengths": stack.wavelengths.into_iter().map(file_number).collect::<Vec<_>>(),
        "angles": stack.angles,
        "incident": stack.incident.shown(),
        "substrate": stack.substrate.shown(),
        "layers": stack.layers.iter().map(Layer::shown).collect::<Vec<_>>(),
        "warnings": stack.warnings,
    }))
}

fn read_stack(call: &str, path: &Path) -> Result<Stack, Value> {
    let text = read_text(call, path)?;
    let result = if path
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("mul"))
    {
        mul::parse(&text)
    } else {
        seq::parse(&text)
    };
    result.map_err(|reason| error(format!("{call}: {}: {reason}", path.display())))
}

fn label_position<T>(entries: &[(String, T)], label: &str) -> Option<usize> {
    let folded = label.to_uppercase();
    entries
        .iter()
        .position(|(name, _)| name == label)
        .or_else(|| {
            entries
                .iter()
                .position(|(name, _)| name.to_uppercase() == folded)
        })
}

fn replace_exact<T>(entries: &mut Vec<(String, T)>, name: String, value: T) {
    if let Some((_, current)) = entries.iter_mut().find(|(key, _)| *key == name) {
        *current = value;
    } else {
        entries.push((name, value));
    }
}

fn unknown_material(label: &str) -> String {
    format!("'{label}' is not in the file's MIC catalog.")
}

fn significant(value: f64, digits: usize) -> f64 {
    format!("{value:.precision$e}", precision = digits - 1)
        .parse()
        .unwrap_or(value)
}

fn shortest_near(value: f64, tolerance: f64) -> f64 {
    (1..=15)
        .map(|digits| significant(value, digits))
        .find(|rounded| (rounded - value).abs() <= tolerance * value.abs())
        .unwrap_or(value)
}

fn file_number(value: f64) -> f64 {
    shortest_near(value, FLOAT32_TOLERANCE)
}
