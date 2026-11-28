use super::{civil_date, extract_database, mirror_write_lock};
use crate::host::seed::{is_link, plain_directory, publish_directory, staging_directory};
use serde_json::{Value, json};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

#[derive(Debug)]
pub(super) struct Snapshot {
    pub date: String,
    pub count: u64,
    pub previous: Option<PathBuf>,
}

/// The previous database is kept next to the active one, so both can move with the data folder.
pub(super) fn previous_path(mirror: &Path, name: &str) -> Option<PathBuf> {
    let suffix = name
        .strip_prefix(mirror.file_name()?.to_str()?)?
        .strip_prefix(".previous")?;
    if !suffix.is_empty() && suffix.strip_prefix('-')?.parse::<u64>().ok()? < 2 {
        return None;
    }
    let path = mirror.with_file_name(name);
    let metadata = path.symlink_metadata().ok()?;
    (metadata.is_dir() && !is_link(&metadata)).then_some(path)
}

fn save_previous(mirror: &Path) -> io::Result<Option<PathBuf>> {
    match mirror.symlink_metadata() {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error),
        Ok(meta) if !meta.is_dir() || is_link(&meta) => {
            return Err(io::Error::other(format!(
                "The database path is not a plain directory: {}",
                mirror.display()
            )));
        }
        Ok(_) => (),
    }
    let mut number = 1;
    loop {
        let extension = if number == 1 {
            "previous".to_owned()
        } else {
            format!("previous-{number}")
        };
        let saved = mirror.with_extension(extension);
        match publish_directory(mirror, &saved) {
            Ok(()) => return Ok(Some(saved)),
            Err(_) if saved.symlink_metadata().is_ok() => number += 1,
            Err(error) => return Err(error),
        }
    }
}

fn replace_mirror(
    mirror: &Path,
    install: impl FnOnce(Option<&Path>) -> io::Result<()>,
) -> Result<Option<PathBuf>, String> {
    let _guard = mirror_write_lock();
    let saved = save_previous(mirror).map_err(|e| e.to_string())?;
    if let Err(error) = install(saved.as_deref()) {
        if let Some(previous) = &saved
            && let Err(restore_error) = publish_directory(previous, mirror)
        {
            return Err(format!(
                "{error}. The previous database is at {}. It could not be restored to {} ({restore_error}).",
                previous.display(),
                mirror.display(),
            ));
        }
        return Err(error.to_string());
    }
    Ok(saved)
}

fn verify_catalog(staging: &Path, count: u64) -> Result<(), String> {
    let file = fs::File::open(staging.join("catalog-nk.yml"))
        .map_err(|e| format!("Cannot open downloaded catalog-nk.yml: {e}"))?;
    let catalog: Value =
        serde_yaml::from_reader(file).map_err(|e| format!("Invalid downloaded catalog-nk.yml: {e}"))?;
    let has_shelf = catalog
        .as_array()
        .is_some_and(|rows| rows.iter().any(|row| row["SHELF"].is_string()));
    if !has_shelf || count == 0 {
        return Err("The downloaded database has no material shelves or pages".into());
    }
    Ok(())
}

fn prepare(archive: &[u8], staging: &Path, mirror: &Path) -> Result<Snapshot, String> {
    let count = extract_database(archive, staging)?;
    verify_catalog(staging, count)?;
    let seconds = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let date = civil_date((seconds / 86_400) as i64);
    let previous = replace_mirror(mirror, |previous| {
        let mut manifest = json!({ "lastUpdated": date, "materialCount": count, "source": "updated" });
        if let Some(name) = previous.and_then(Path::file_name).and_then(|n| n.to_str()) {
            manifest["previousMirror"] = json!(name);
        }
        fs::write(staging.join("manifest.json"), serde_json::to_vec_pretty(&manifest)?)?;
        publish_directory(staging, mirror)
    })?;
    Ok(Snapshot { date, count, previous })
}

pub(super) fn install_database(archive: &[u8], mirror: &Path, emit: &dyn Fn(Value)) -> Result<Snapshot, String> {
    emit(json!({ "phase": "extracting" }));
    let parent = mirror.parent().ok_or("Expected a database folder under Materials")?;
    plain_directory(parent).map_err(|e| e.to_string())?;
    let staging = staging_directory(parent).map_err(|e| e.to_string())?;
    let result = prepare(archive, &staging, mirror);
    if result.is_err() {
        let _ = fs::remove_dir_all(&staging);
    }
    result
}

#[cfg(test)]
mod tests;
