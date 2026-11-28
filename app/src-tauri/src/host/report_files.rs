//! Report templates in ReportPresets and the shared report branding profile.

use super::new_file::write_new;
use super::paths::{is_windows_device_name, safe_name, write_file_atomic};
use serde_json::{Map, Value, json};
use std::ffi::OsStr;
use std::fs;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};

const BRANDING_FILE: &str = "branding.json";
const TEMPLATE_FIELDS: &[&str] = &[
    "ver",
    "name",
    "paper",
    "lang",
    "blocks",
    "doc",
    "sections",
    "perSection",
    "cover",
    "format",
];
const BRANDING_FIELDS: &[&str] = &[
    "ver",
    "company",
    "line2",
    "accent",
    "footer",
    "designer",
    "logoDataUrl",
];

fn failure(error: impl ToString) -> Value {
    json!({ "success": false, "error": error.to_string() })
}

fn saved(result: io::Result<()>) -> Value {
    result.map_or_else(failure, |()| json!({ "success": true }))
}

fn json_file(path: &Path) -> io::Result<Value> {
    Ok(serde_json::from_slice(&fs::read(path)?)?)
}

fn template_files(dir: &Path) -> io::Result<Vec<PathBuf>> {
    let entries = match fs::read_dir(dir) {
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
        result => result?,
    };
    let mut files = Vec::new();
    for entry in entries {
        let path = entry?.path();
        if path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("tfsr"))
        {
            files.push(path);
        }
    }
    files.sort();
    Ok(files)
}

pub fn list(dir: &Path) -> Value {
    let files = match template_files(dir) {
        Ok(files) => files,
        Err(error) => return json!({ "success": false, "error": error.to_string(), "presets": [] }),
    };
    let presets: Vec<_> = files
        .iter()
        .filter_map(|path| {
            let preset = json_file(path).ok()?;
            let name = preset["name"].as_str().filter(|name| !name.is_empty())?;
            Some(json!({ "name": name, "file": path.file_name()?.to_str()? }))
        })
        .collect();
    json!({ "success": true, "presets": presets })
}

fn preset_path(dir: &Path, name: &str) -> io::Result<PathBuf> {
    let base = safe_name(name);
    let invalid_on_windows =
        cfg!(windows) && (base.chars().any(char::is_control) || is_windows_device_name(&base));
    if base.is_empty() || base.contains('\0') || invalid_on_windows {
        return Err(io::Error::new(
            ErrorKind::InvalidInput,
            "Invalid report template name",
        ));
    }
    let path = dir.join(format!("{base}.tfsr"));
    if path.try_exists()? {
        return Ok(path);
    }
    // A template moved from Windows can have an uppercase extension on a case-sensitive disk.
    let mut matches = template_files(dir)?
        .into_iter()
        .filter(|p| p.file_stem() == Some(OsStr::new(&base)));
    let named = matches.next().unwrap_or(path);
    if matches.next().is_some() {
        return Err(io::Error::other(
            "Multiple files match this report template name",
        ));
    }
    Ok(named)
}

fn requested_path(dir: &Path, name: &str) -> io::Result<PathBuf> {
    let Some((base, ext)) = name.rsplit_once('.') else {
        return preset_path(dir, name);
    };
    if !ext.eq_ignore_ascii_case("tfsr") {
        return preset_path(dir, name);
    }
    // The selector passes a display name. "A.tfsr" can itself be a template,
    // saved as "A.tfsr.tfsr", alongside the separate template named "A".
    let displayed = preset_path(dir, name)?;
    if base.is_empty() || displayed.try_exists()? {
        return Ok(displayed);
    }
    preset_path(dir, base)
}

pub fn load(dir: &Path, name: &str) -> Value {
    match requested_path(dir, name).and_then(|path| json_file(&path)) {
        Ok(preset) => json!({ "success": true, "preset": preset }),
        Err(error) if error.kind() == ErrorKind::NotFound => failure("not found"),
        Err(error) => failure(error),
    }
}

pub fn load_branding(dir: &Path) -> Value {
    match json_file(&dir.join(BRANDING_FILE)) {
        Ok(branding) => json!({ "success": true, "branding": branding }),
        Err(error) if error.kind() == ErrorKind::NotFound => {
            json!({ "success": true, "branding": null })
        }
        Err(error) => failure(error),
    }
}

/// Require a readable, ordinary report document before replacing or deleting it.
fn existing_record(path: &Path) -> io::Result<Option<Map<String, Value>>> {
    let metadata = match fs::symlink_metadata(path) {
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        result => result?,
    };
    if !metadata.is_file() {
        return Err(io::Error::other(
            "The destination is not a regular report file",
        ));
    }
    match json_file(path)? {
        Value::Object(fields) => Ok(Some(fields)),
        _ => Err(io::Error::other(
            "The existing report file does not contain a JSON object",
        )),
    }
}

fn directory_for_write(dir: &Path) -> io::Result<()> {
    fs::create_dir_all(dir)?;
    if !fs::symlink_metadata(dir)?.is_dir() {
        return Err(io::Error::other(
            "The report directory is not an ordinary folder",
        ));
    }
    Ok(())
}

#[derive(PartialEq, Eq)]
enum ReportKind {
    Template,
    Branding,
}

fn write_record(path: &Path, input: &Map<String, Value>, kind: ReportKind) -> io::Result<()> {
    let (version, fields) = match kind {
        ReportKind::Template => (2, TEMPLATE_FIELDS),
        ReportKind::Branding => (1, BRANDING_FIELDS),
    };
    directory_for_write(
        path.parent()
            .ok_or_else(|| io::Error::other("Missing report folder"))?,
    )?;
    let mut output = Map::from_iter([("ver".into(), json!(version))]);
    output.extend(input.clone());
    let Some(previous) = existing_record(path)? else {
        return write_new(path, &serde_json::to_vec_pretty(&output)?);
    };
    if kind == ReportKind::Template && previous.get("name") != input.get("name") {
        return Err(io::Error::other(
            "A different report template uses this file name",
        ));
    }
    if previous
        .get("ver")
        .is_some_and(|v| v.as_u64().is_none_or(|n| n > version))
    {
        return Err(io::Error::other(
            "The existing report file has an unsupported version",
        ));
    }
    // The renderer only sends editable fields. Keep extensions another version may have added.
    for (key, value) in &previous {
        if !fields.contains(&key.as_str()) {
            output.entry(key).or_insert_with(|| value.clone());
        }
    }
    if previous == output {
        return Ok(());
    }
    write_file_atomic(path, &serde_json::to_vec_pretty(&output)?)
}

pub fn save(dir: &Path, preset: &Value) -> Value {
    let Some(name) = preset["name"].as_str().filter(|name| !name.is_empty()) else {
        return failure("preset.name required");
    };
    let Some(fields) = preset.as_object() else {
        return failure("preset.name required");
    };
    saved(preset_path(dir, name).and_then(|path| write_record(&path, fields, ReportKind::Template)))
}

pub fn save_branding(dir: &Path, branding: &Value) -> Value {
    let Some(fields) = branding.as_object() else {
        return failure("branding required");
    };
    saved(write_record(
        &dir.join(BRANDING_FILE),
        fields,
        ReportKind::Branding,
    ))
}

pub fn delete(dir: &Path, name: &str) -> Value {
    saved(requested_path(dir, name).and_then(|path| {
        let Some(record) = existing_record(&path)? else {
            return Ok(());
        };
        let filename = path.file_name().and_then(OsStr::to_str).unwrap_or_default();
        if record.get("name").and_then(Value::as_str) != Some(name)
            && !filename.eq_ignore_ascii_case(name)
        {
            return Err(io::Error::other(
                "A different report template uses this file name",
            ));
        }
        directory_for_write(dir)?;
        fs::remove_file(path)
    }))
}

#[cfg(test)]
mod tests;
