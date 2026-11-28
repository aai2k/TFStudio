use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde_json::{Map, Value, json};
use tf_design::Design;
use tf_materials::Catalogs;

use super::design_edit::{Side, refusal};
use super::{CallResult, error};
use crate::host::{paths::write_file_atomic, text::decode_text};

mod codev;
mod import_catalog;
mod zemax;

pub(super) fn call(name: &str, args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    match name {
        "saveZemaxCoating" => zemax::save(args, catalogs),
        "readZemaxCoating" => zemax::read(args),
        "importZemaxCoating" => zemax::import(args, catalogs),
        "saveCodevCoating" => codev::save(args, catalogs),
        "readCodevCoating" => codev::read(args),
        "importCodevCoating" => codev::import(args, catalogs),
        _ => Err(error(format!("unknown call '{name}'"))),
    }
}

fn options<'a>(
    call: &str,
    value: Option<&'a Value>,
    allowed: &[&str],
) -> Result<Option<&'a Map<String, Value>>, Value> {
    let Some(value) = value.filter(|value| !value.is_null()) else {
        return Ok(None);
    };
    let names = allowed.join(", ");
    let fields = value
        .as_object()
        .ok_or_else(|| error(format!("{call}: the options are an object of {names}")))?;
    if let Some(option) = fields.keys().find(|key| !allowed.contains(&key.as_str())) {
        return Err(refusal(
            "unknownOption",
            json!({"call": call, "option": option, "options": allowed}),
            format!("{call}: unknown option '{option}'; the options are {names}"),
        ));
    }
    Ok(Some(fields))
}

fn bad_value(call: &str, option: &str, takes: &str, value: Option<&Value>) -> Value {
    let shown = value.map_or_else(
        || "undefined".to_owned(),
        |value| {
            value
                .as_str()
                .map_or_else(|| value.to_string(), |text| format!("'{text}'"))
        },
    );
    refusal(
        "badValue",
        json!({"call": call, "option": option, "takes": takes, "value": value}),
        format!("{call}: {option} is {takes}, not {shown}"),
    )
}

struct Options<'a> {
    call: &'a str,
    fields: Option<&'a Map<String, Value>>,
}

impl<'a> Options<'a> {
    fn new(call: &'a str, value: Option<&'a Value>, allowed: &[&str]) -> Result<Self, Value> {
        Ok(Self {
            call,
            fields: options(call, value, allowed)?,
        })
    }

    fn get(&self, key: &str) -> Option<&'a Value> {
        self.fields.and_then(|fields| fields.get(key))
    }

    fn choose<T>(
        &self,
        option: &str,
        default: T,
        takes: &str,
        parse: impl FnOnce(&'a Value) -> Option<T>,
    ) -> Result<T, Value> {
        match self.get(option) {
            None => Ok(default),
            Some(value) => {
                parse(value).ok_or_else(|| bad_value(self.call, option, takes, Some(value)))
            }
        }
    }

    fn positive(&self, option: &str, default: f64, takes: &str) -> Result<f64, Value> {
        self.choose(option, default, takes, |value| {
            value.as_f64().filter(|n| *n > 0.0 && n.is_finite())
        })
    }

    fn side(&self, raw: &Value) -> Result<Side, Value> {
        let default = if raw["surfaceMode"] == "back_only" {
            Side::Back
        } else {
            Side::Front
        };
        self.choose("side", default, "'front' or 'back'", Side::parse)
    }
}

fn file_path(call: &str, value: Option<&Value>) -> Result<PathBuf, Value> {
    let text = value
        .and_then(Value::as_str)
        .filter(|text| !text.is_empty())
        .ok_or_else(|| bad_value(call, "filePath", "the path of a file", value))?;
    std::path::absolute(text).map_err(|err| error(format!("{call}: {text}: {err}")))
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}

fn read_text(call: &str, path: &Path) -> Result<String, Value> {
    let bytes =
        fs::read(path).map_err(|err| error(format!("{call}: {}: {err}", path.display())))?;
    Ok(decode_text(&bytes))
}

fn file_exists(call: &str, path: &Path) -> Value {
    refusal(
        "fileExists",
        json!({"call": call, "path": path}),
        format!(
            "{} exists; pass {{ overwrite: true }} to write over it",
            path.display()
        ),
    )
}

fn write_text(call: &str, path: &Path, overwrite: bool, text: &str) -> Result<(), Value> {
    let result = if overwrite {
        write_file_atomic(path, text.as_bytes())
    } else {
        super::design::write_new(path, text.as_bytes())
    };
    result.map_err(|err| {
        if !overwrite && (err.kind() == std::io::ErrorKind::AlreadyExists || path.is_dir()) {
            file_exists(call, path)
        } else {
            error(format!("{call}: {}: {err}", path.display()))
        }
    })
}

fn require_resolved(design: &Design) -> Result<(), Value> {
    let missing = design.unresolved_materials();
    if missing.is_empty() {
        Ok(())
    } else {
        Err(error(format!(
            "The design names materials that resolve to nothing: {}",
            missing.join(", ")
        )))
    }
}
