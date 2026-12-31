mod runner;
pub(crate) mod webview;

use super::{CallResult, design, error, parse_design};
use base64::prelude::*;
use serde_json::{Value, json};
use std::io::{self, Write};
use std::path::Path;
use std::sync::Arc;
use tf_materials::Catalogs;

const RENDER: &str = "renderAppearance";

pub(super) fn call(name: &str, args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    if name == "listAppearanceCoatings" {
        if !args.is_empty() {
            return Err(error("listAppearanceCoatings takes no arguments"));
        }
        let list = webview::invoke(&json!({"listCoatings": true}), None)?;
        if !list.as_array().is_some_and(|rows| {
            rows.iter()
                .all(|row| row["id"].is_string() && row["name"].is_string())
        }) {
            return Err(error("Invalid list of appearance coatings"));
        }
        return Ok(list);
    }
    let request = prepare(args, catalogs)?;
    let path = destination(&request["options"])?;
    let response = webview::invoke(&request, Some(catalogs))?;
    finish(response, path)
}

fn prepare(args: &[Value], catalogs: &Arc<Catalogs>) -> CallResult {
    let Some(raw) = args.first().filter(|d| d.is_object() && args.len() <= 2) else {
        return Err(error(
            "renderAppearance takes a design and optional settings",
        ));
    };
    let mut design = raw.clone();
    if let Some(reason) = crate::host::design_file::validate_design(&mut design) {
        return Err(error(reason));
    }
    let mut options = render_options(args.get(1))?;
    // The renderer may run outside the script folder. It reads the STEP
    // file itself, while the API writes any PNG in the caller's directory.
    if let Some(step) = options["stepPath"].as_str()
        && !step.trim().is_empty()
        && Path::new(step).is_relative()
    {
        let path = std::path::absolute(step).map_err(|e| error(e.to_string()))?;
        options["stepPath"] = serde_json::to_value(path).map_err(|e| error(e.to_string()))?;
    }
    // The renderer surrounds the entire solid with one medium. Resolve and
    // embed that material even when it is absent from the source design.
    let exterior = exterior_medium(&options)?;
    design["incidentMedium"] = Value::from(exterior);
    design["exitMedium"] = Value::from(exterior);
    let missing = parse_design(&design, catalogs)?.unresolved_materials();
    if !missing.is_empty() {
        return Err(error(format!(
            "Unresolved materials: {}",
            missing.join(", ")
        )));
    }
    design::embed_catalog_records(&mut design, catalogs);
    let mut request = json!({});
    request["design"] = design;
    request["options"] = options;
    Ok(request)
}

fn exterior_medium(options: &Value) -> Result<&str, Value> {
    let Some(value) = options.get("exteriorMedium") else {
        return Ok("Air");
    };
    value
        .as_str()
        .filter(|id| !id.trim().is_empty())
        .ok_or_else(|| design::bad_value(RENDER, "exteriorMedium", "a material id", value))
}

fn render_options(argument: Option<&Value>) -> CallResult {
    let options = match argument {
        None | Some(Value::Null) => json!({}),
        Some(value) if value.is_object() => value.clone(),
        _ => return Err(error("renderAppearance options must be an object")),
    };
    for key in ["width", "height"] {
        if let Some(value) = options.get(key)
            && !value
                .as_f64()
                .is_some_and(|n| n.fract() == 0.0 && (16.0..=2048.0).contains(&n))
        {
            return Err(design::bad_value(
                RENDER,
                key,
                "an integer from 16 to 2048",
                value,
            ));
        }
    }
    if let Some(value) = options.get("quality")
        && !matches!(value.as_str(), Some("draft" | "balanced" | "high"))
    {
        return Err(design::bad_value(
            RENDER,
            "quality",
            "draft, balanced or high",
            value,
        ));
    }
    Ok(options)
}

fn exists(path: &str) -> Value {
    json!({
        "message": format!("{path} exists; pass {{ overwrite: true }} to write over it"),
        "code": "fileExists", "fields": { "call": RENDER, "path": path },
    })
}

fn png_path(text: &str) -> bool {
    let path = Path::new(text);
    if cfg!(windows)
        && let Some(name) = path.file_name().and_then(|name| name.to_str())
        && (name.contains(':') || crate::host::paths::is_windows_device_name(name))
    {
        return false;
    }
    !text.ends_with(std::path::is_separator)
        && !text.contains('\0')
        && path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("png"))
}

fn destination(options: &Value) -> Result<Option<(&str, bool)>, Value> {
    let overwrite = match options.get("overwrite") {
        None => false,
        Some(value) => value
            .as_bool()
            .ok_or_else(|| design::bad_value(RENDER, "overwrite", "true or false", value))?,
    };
    let Some(value) = options.get("path") else {
        return Ok(None);
    };
    let path = value
        .as_str()
        .filter(|s| png_path(s))
        .ok_or_else(|| design::bad_value(RENDER, "path", "a PNG file path", value))?;
    let target = Path::new(path);
    match target.symlink_metadata() {
        Ok(_) if !overwrite => return Err(exists(path)),
        Ok(meta) if !meta.is_file() => return Err(error(format!("{path} is not a regular file"))),
        Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(error(format!("{path}: {e}"))),
        _ => {}
    }
    if let Some(parent) = target.parent().filter(|p| !p.as_os_str().is_empty())
        && !parent.is_dir()
    {
        return Err(error(format!("{} is not a directory", parent.display())));
    }
    Ok(Some((path, overwrite)))
}

// Publish by name without resolving a link that appeared during rendering.
fn replace_png(target: &Path, bytes: &[u8]) -> io::Result<()> {
    let (temporary, mut file) = crate::host::paths::temporary_sibling(target)?;
    let written = file.write_all(bytes);
    drop(file);
    let result = written.and_then(|()| std::fs::rename(&temporary, target));
    if result.is_err() {
        let _ = std::fs::remove_file(temporary);
    }
    result
}

fn finish(mut image: Value, destination: Option<(&str, bool)>) -> CallResult {
    let invalid = || error("renderAppearance received an invalid PNG from the renderer");
    let bytes = image["pngBase64"]
        .as_str()
        .and_then(|b| BASE64_STANDARD.decode(b).ok())
        .filter(|b| b.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR") && b.len() >= 24)
        .ok_or_else(invalid)?;
    let size = |i| u32::from_be_bytes(bytes[i..i + 4].try_into().unwrap());
    if image["backend"] != "cpu" || image["width"] != size(16) || image["height"] != size(20) {
        return Err(invalid());
    }
    if let Some((path, overwrite)) = destination {
        let target = Path::new(path);
        let write = if overwrite {
            replace_png
        } else {
            design::write_new
        };
        write(target, &bytes).map_err(|e| {
            if !overwrite
                && (e.kind() == io::ErrorKind::AlreadyExists || target.symlink_metadata().is_ok())
            {
                exists(path)
            } else {
                error(format!("{path}: {e}"))
            }
        })?;
        image.as_object_mut().unwrap().shift_remove("pngBase64");
        image["path"] = Value::from(path);
    }
    Ok(image)
}

#[cfg(test)]
mod tests;
