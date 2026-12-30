//! Python and JavaScript files directly inside the active Scripts directory.

use super::new_file::write_new;
use super::paths::{is_windows_device_name, replace_entry_atomic, safe_name};
use super::seed::{is_link, publish_directory as rename_new};
use super::text::decode_text;
use serde::Deserialize;
use serde_json::{Value, json};
use std::fs;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};

#[cfg(test)]
mod tests;

#[derive(Deserialize)]
#[serde(
    tag = "action",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Request {
    List,
    Read {
        name: String,
    },
    Write {
        name: String,
        text: String,
        expected_text: Option<String>,
    },
    Rename {
        name: String,
        new_name: String,
        expected_text: String,
    },
    Delete {
        name: String,
        expected_text: String,
    },
}

fn file_error(error: io::Error) -> String {
    match error.kind() {
        ErrorKind::AlreadyExists => "exists".into(),
        ErrorKind::NotFound => "missing".into(),
        _ => error.to_string(),
    }
}

fn valid_name(name: &str) -> bool {
    let Some((stem, ext)) = name.rsplit_once('.') else {
        return false;
    };
    if !ext.eq_ignore_ascii_case("py") && !ext.eq_ignore_ascii_case("js") {
        return false;
    }
    !stem.trim().is_empty()
        && !name.chars().any(char::is_control)
        && safe_name(name) == name
        && !is_windows_device_name(stem.split('.').next().unwrap_or_default().trim_end())
}

fn script_path(dir: &Path, name: &str) -> Result<PathBuf, String> {
    if !valid_name(name) {
        return Err("invalidName".into());
    }
    Ok(dir.join(name))
}

fn regular(metadata: &fs::Metadata) -> bool {
    metadata.is_file() && !is_link(metadata)
}

fn list(dir: &Path) -> Result<Value, String> {
    let mut files = Vec::new();
    for entry in fs::read_dir(dir).map_err(file_error)? {
        let entry = entry.map_err(file_error)?;
        if let Ok(name) = entry.file_name().into_string()
            && valid_name(&name)
            && entry.metadata().is_ok_and(|meta| regular(&meta))
        {
            files.push(name);
        }
    }
    files.sort_by_cached_key(|name| name.to_lowercase());
    Ok(json!({ "folder": dir, "files": files }))
}

fn check_file(path: &Path) -> Result<(), String> {
    if !regular(&path.symlink_metadata().map_err(file_error)?) {
        return Err("invalidName".into());
    }
    Ok(())
}

pub fn path_to_show(dir: &Path, name: &str) -> Result<PathBuf, String> {
    check_folder(dir)?;
    let path = script_path(dir, name)?;
    check_file(&path)?;
    Ok(path)
}

fn read(path: &Path) -> Result<String, String> {
    check_file(path)?;
    Ok(decode_text(&fs::read(path).map_err(file_error)?))
}

fn unchanged(path: &Path, expected: &str) -> Result<(), String> {
    if read(path)? == expected {
        Ok(())
    } else {
        Err("changed".into())
    }
}

fn script(path: &Path, text: &str) -> Value {
    json!({ "filePath": path, "fileName": path.file_name().and_then(|n| n.to_str()), "text": text })
}

fn write(path: &Path, text: &str, expected: Option<&str>) -> Result<Value, String> {
    if let Some(original) = expected {
        unchanged(path, original)?;
        replace_entry_atomic(path, text.as_bytes()).map_err(file_error)?;
    } else {
        write_new(path, text.as_bytes()).map_err(file_error)?;
    }
    Ok(script(path, text))
}

fn check_folder(dir: &Path) -> Result<(), String> {
    // The library can be removed between sessions. Only recreate its own folder.
    let folder = match dir.symlink_metadata() {
        Err(err) if err.kind() == ErrorKind::NotFound => {
            fs::create_dir(dir).map_err(|_| "unavailable")?;
            return Ok(());
        }
        result => result.map_err(file_error)?,
    };
    if folder.is_dir() && !is_link(&folder) {
        Ok(())
    } else {
        Err("unavailable".into())
    }
}

impl Request {
    pub fn execute(self, dir: &Path) -> Result<Value, String> {
        check_folder(dir)?;
        match self {
            Self::List => list(dir),
            Self::Read { name } => {
                let path = script_path(dir, &name)?;
                Ok(script(&path, &read(&path)?))
            }
            Self::Write {
                name,
                text,
                expected_text,
            } => write(&script_path(dir, &name)?, &text, expected_text.as_deref()),
            Self::Rename {
                name,
                new_name,
                expected_text,
            } => {
                let path = script_path(dir, &name)?;
                let dest = script_path(dir, &new_name)?;
                if !path
                    .extension()
                    .unwrap()
                    .eq_ignore_ascii_case(dest.extension().unwrap())
                {
                    return Err("invalidName".into());
                }
                unchanged(&path, &expected_text)?;
                if path != dest {
                    rename_new(&path, &dest).map_err(file_error)?;
                }
                Ok(script(&dest, &expected_text))
            }
            Self::Delete {
                name,
                expected_text,
            } => {
                let path = script_path(dir, &name)?;
                unchanged(&path, &expected_text)?;
                fs::remove_file(path).map_err(file_error)?;
                Ok(Value::Null)
            }
        }
    }
}
