//! RefractiveIndex.info: pages fetched over HTTPS and read from the offline mirror, and the
//! mirror itself under `Documents\TFStudio\Materials\refractiveindex-db` (`main/ipc/rii.js` of
//! the JavaScript app).
//!
//! The interface parses what the pages hold into materials. This side fetches a page, reads and
//! writes the mirror, reports how old the mirror is, and replaces it with the latest database from
//! GitHub. Every download has an inactivity limit and a size cap, so a stalled connection or a
//! runaway answer cannot hold the window.

use super::paths::safe_file_path;
use super::seed::plain_directory;
use serde_json::{Value, json};
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

mod update;
use update::{install_database, previous_path};

const HTTP_TIMEOUT: Duration = Duration::from_secs(60);
/// The whole database archive.
const MAX_ZIP_BYTES: u64 = 300 * 1024 * 1024;
/// One material page.
const MAX_YAML_BYTES: u64 = 16 * 1024 * 1024;

const GITHUB_RII_ZIP: &str =
    "https://codeload.github.com/polyanskiy/refractiveindex.info-database/zip/refs/heads/main";

/// The mirror of the database under a Materials folder.
pub fn mirror_dir(materials_dir: &Path) -> PathBuf {
    materials_dir.join("refractiveindex-db")
}

/// The seed and page cache must see a complete mirror throughout an explicit database swap.
pub(super) fn mirror_write_lock() -> MutexGuard<'static, ()> {
    static WRITES: Mutex<()> = Mutex::new(());
    WRITES.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn get_bytes(url: &str, cap: u64) -> Result<Vec<u8>, String> {
    let config = ureq::Agent::config_builder().timeout_global(Some(HTTP_TIMEOUT)).user_agent("TFStudio").build();
    let agent: ureq::Agent = config.into();
    let mut response = agent.get(url).call().map_err(|error| match error {
        ureq::Error::StatusCode(code) => format!("HTTP {code} for {url}"),
        other => other.to_string(),
    })?;
    response.body_mut().with_config().limit(cap).read_to_vec().map_err(|e| e.to_string())
}

fn parse_yaml(text: &str) -> Result<Value, String> {
    serde_yaml::from_str::<Value>(text).map_err(|e| e.to_string())
}

/// A page fetched from `url` and parsed: `{ success, data, text }`. The text is kept so the
/// interface can cache the page in the mirror.
pub fn fetch_yaml(url: &str) -> Value {
    let result = get_bytes(url, MAX_YAML_BYTES).and_then(|bytes| {
        let text = String::from_utf8_lossy(&bytes).into_owned();
        let data = parse_yaml(&text)?;
        Ok((data, text))
    });
    match result {
        Ok((data, text)) => json!({ "success": true, "data": data, "text": text }),
        Err(error) => json!({ "success": false, "error": error }),
    }
}

/// A path inside the mirror, from 'catalog-nk.yml' or 'data/<shelf>/<book>/<page>.yml'; one that
/// leaves the mirror is refused.
fn safe_path(mirror: &Path, relative: &str) -> Result<PathBuf, String> {
    let clean = relative.replace('\\', "/");
    let clean = clean.trim_start_matches('/');
    safe_file_path(mirror, &[clean.to_owned()]).map_err(|_| "Invalid RII path".to_owned())
}

/// A page read from the mirror and parsed: `{ success, data }`.
pub fn read_local(mirror: &Path, relative: &str) -> Value {
    let result = safe_path(mirror, relative).and_then(|path| {
        let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
        parse_yaml(&String::from_utf8_lossy(&bytes))
    });
    match result {
        Ok(data) => json!({ "success": true, "data": data }),
        Err(error) => json!({ "success": false, "error": error }),
    }
}

/// Caches a fetched page in the mirror so it is there offline next time.
pub fn write_local(mirror: &Path, relative: &str, text: &str) -> Value {
    let result = safe_path(mirror, relative).and_then(|path| {
        cache_missing_page(mirror, &path, text.as_bytes()).map_err(|e| e.to_string())
    });
    match result {
        Ok(()) => json!({ "success": true }),
        Err(error) => json!({ "success": false, "error": error }),
    }
}

fn cache_missing_page(mirror: &Path, path: &Path, text: &[u8]) -> std::io::Result<()> {
    let _guard = mirror_write_lock();
    let parents = path.parent().and_then(|dir| dir.strip_prefix(mirror).ok())
        .ok_or_else(|| std::io::Error::other("Expected a page inside the mirror"))?;
    if let Some(materials) = mirror.parent() {
        plain_directory(materials)?;
    }
    let mut dir = mirror.to_path_buf();
    plain_directory(&dir)?;
    for part in parents.components() {
        dir.push(part);
        plain_directory(&dir)?;
    }
    if path.symlink_metadata().is_ok() {
        return Ok(());
    }
    match super::new_file::write_new(path, text) {
        Err(_) if path.symlink_metadata().is_ok() => Ok(()),
        other => other,
    }
}

fn read_json(path: &Path) -> Option<Value> {
    serde_json::from_slice(&std::fs::read(path).ok()?).ok()
}

/// What the "database last updated" indicator shows.
pub fn status(mirror: &Path) -> Value {
    let manifest = read_json(&mirror.join("manifest.json")).unwrap_or_else(|| json!({}));
    let has_local = mirror.join("catalog-nk.yml").is_file();
    let source = manifest
        .get("source")
        .and_then(Value::as_str)
        .map_or_else(|| if has_local { "bundled" } else { "none" }.to_owned(), str::to_owned);
    json!({
        "success": true,
        "hasLocal": has_local,
        "lastUpdated": manifest.get("lastUpdated").cloned().unwrap_or(Value::Null),
        "materialCount": manifest.get("materialCount").and_then(Value::as_u64).unwrap_or(0),
        "source": source,
        "previousMirror": manifest.get("previousMirror").and_then(Value::as_str)
            .and_then(|name| previous_path(mirror, name)),
    })
}

/// Writes the `.yml` pages of the archive's `database/` folder into `staging` and counts the
/// material pages (under `data/`). Other files of the repository are skipped.
fn extract_database(archive: &[u8], staging: &Path) -> Result<u64, String> {
    let mut zip = zip::ZipArchive::new(Cursor::new(archive)).map_err(|e| e.to_string())?;
    let mut count = 0;
    for index in 0..zip.len() {
        let mut entry = zip.by_index(index).map_err(|e| e.to_string())?;
        let name = entry.name().map_err(|e| e.to_string())?;
        let Some((_, rel)) = name.split_once("/database/") else { continue };
        if !rel.ends_with(".yml") || entry.is_dir() {
            continue;
        }
        let rel = rel.to_owned();
        let target = safe_file_path(staging, std::slice::from_ref(&rel)).map_err(|e| e.to_string())?;
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let mut file = std::fs::File::create_new(&target).map_err(|e| e.to_string())?;
        std::io::copy(&mut entry, &mut file).map_err(|e| e.to_string())?;
        if rel.starts_with("data/") {
            count += 1;
        }
    }
    Ok(count)
}

/// The date `days` after 1970-01-01 as YYYY-MM-DD.
fn civil_date(days: i64) -> String {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    format!("{:04}-{:02}-{:02}", y + i64::from(m <= 2), m, d)
}

/// Downloads the latest database from GitHub and replaces the mirror. `emit` gets the phases
/// ('downloading', 'extracting', then 'done' or 'error').
pub fn update(mirror: &Path, emit: &dyn Fn(Value)) -> Value {
    emit(json!({ "phase": "downloading" }));
    let result = get_bytes(GITHUB_RII_ZIP, MAX_ZIP_BYTES).and_then(|archive| install_database(&archive, mirror, emit));
    match result {
        Ok(snapshot) => {
            emit(json!({ "phase": "done", "lastUpdated": snapshot.date, "materialCount": snapshot.count, "previousMirror": snapshot.previous }));
            json!({ "success": true, "lastUpdated": snapshot.date, "materialCount": snapshot.count, "previousMirror": snapshot.previous })
        }
        Err(error) => {
            emit(json!({ "phase": "error", "error": error }));
            json!({ "success": false, "error": error })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    pub(super) fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("tf-rii-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    pub(super) fn archive(files: &[(&str, &str)]) -> Vec<u8> {
        let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default();
        for (name, text) in files {
            writer.start_file(*name, options).unwrap();
            writer.write_all(text.as_bytes()).unwrap();
        }
        writer.finish().unwrap().into_inner()
    }

    #[test]
    fn a_page_is_written_into_the_mirror_and_read_back_parsed() {
        let mirror = scratch("pages");
        let page = "REFERENCES: Johnson 1972\nDATA:\n  - type: tabulated nk\n    data: |\n        0.188 1.28 1.24\n        0.191 1.32 1.21\n";
        assert_eq!(write_local(&mirror, "data/main/Ag/nk/Johnson.yml", page)["success"], true);
        let read = read_local(&mirror, "data/main/Ag/nk/Johnson.yml");
        assert_eq!(read["success"], true);
        assert_eq!(read["data"]["DATA"][0]["type"], "tabulated nk");
        assert!(read["data"]["DATA"][0]["data"].as_str().unwrap().contains("0.191 1.32 1.21"));
        assert_eq!(read_local(&mirror, "data/none.yml")["success"], false);
        std::fs::remove_dir_all(mirror).unwrap();
    }

    #[test]
    fn a_path_cannot_leave_the_mirror() {
        let mirror = scratch("escape");
        assert_eq!(write_local(&mirror, "../outside.yml", "a: 1")["error"], "Invalid RII path");
        assert_eq!(read_local(&mirror, "..\\..\\x.yml")["success"], false);
        assert!(!mirror.parent().unwrap().join("outside.yml").exists());
        std::fs::remove_dir_all(mirror).unwrap();
    }

    #[test]
    fn the_status_says_where_the_mirror_came_from() {
        let mirror = scratch("status");
        assert_eq!(status(&mirror)["source"], "none");
        assert_eq!(status(&mirror)["hasLocal"], false);
        std::fs::write(mirror.join("catalog-nk.yml"), "- SHELF: main").unwrap();
        assert_eq!(status(&mirror)["source"], "bundled");
        std::fs::write(
            mirror.join("manifest.json"),
            r#"{"lastUpdated":"2026-05-01","materialCount":4000,"source":"updated"}"#,
        )
        .unwrap();
        let listed = status(&mirror);
        assert_eq!(listed["source"], "updated");
        assert_eq!(listed["lastUpdated"], "2026-05-01");
        assert_eq!(listed["materialCount"], 4000);
        std::fs::remove_dir_all(mirror).unwrap();
    }

    #[test]
    fn an_update_replaces_the_mirror_with_the_pages_of_the_database_folder_only() {
        let root = scratch("update");
        let mirror = root.join("refractiveindex-db");
        std::fs::create_dir_all(&mirror).unwrap();
        std::fs::write(mirror.join("catalog-nk.yml"), "old").unwrap();
        let zip = archive(&[
            ("repo-main/README.md", "readme"),
            ("repo-main/database/catalog-nk.yml", "- SHELF: main"),
            ("repo-main/database/data/main/Ag/nk/Johnson.yml", "DATA: []"),
            ("repo-main/database/data/main/Au/nk/Olmon.yml", "DATA: []"),
            ("repo-main/database/notes.txt", "skipped"),
        ]);
        let phases = std::cell::RefCell::new(Vec::new());
        let snapshot = install_database(&zip, &mirror, &|event| phases.borrow_mut().push(event)).unwrap();
        assert_eq!(snapshot.count, 2);
        assert_eq!(std::fs::read_to_string(snapshot.previous.unwrap().join("catalog-nk.yml")).unwrap(), "old");
        assert_eq!(std::fs::read_to_string(mirror.join("catalog-nk.yml")).unwrap(), "- SHELF: main");
        assert!(mirror.join("data/main/Au/nk/Olmon.yml").is_file());
        assert!(!mirror.join("notes.txt").exists());
        assert!(!root.join("refractiveindex-db.new").exists() && !root.join("refractiveindex-db.old").exists());
        let listed = status(&mirror);
        assert_eq!(listed["source"], "updated");
        assert_eq!(listed["materialCount"], 2);
        assert_eq!(phases.borrow()[0]["phase"], "extracting");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn an_archive_without_the_catalog_leaves_the_mirror_as_it_was() {
        let root = scratch("broken");
        let mirror = root.join("refractiveindex-db");
        std::fs::create_dir_all(&mirror).unwrap();
        std::fs::write(mirror.join("catalog-nk.yml"), "old").unwrap();
        let zip = archive(&[("repo-main/database/data/main/Ag/nk/Johnson.yml", "DATA: []")]);
        let error = install_database(&zip, &mirror, &|_| {}).unwrap_err();
        assert!(error.contains("catalog-nk.yml"));
        assert_eq!(std::fs::read_to_string(mirror.join("catalog-nk.yml")).unwrap(), "old");
        assert!(!root.join("refractiveindex-db.new").exists());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn the_date_is_written_year_month_day() {
        assert_eq!(civil_date(0), "1970-01-01");
        assert_eq!(civil_date(20_000), "2024-10-04");
        assert_eq!(civil_date(19_782), "2024-02-29");
    }
}
