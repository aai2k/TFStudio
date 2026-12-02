use super::{Catalogs, backups};
use crate::host::design_file::parse_design_bytes;
use crate::host::new_file::write_new;
use crate::host::paths::{mtime_ms, write_file_atomic};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{fs, io};

#[derive(Clone, Copy, Default, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) enum SaveMode {
    #[default]
    Edit,
    Create,
    Scan,
    Refresh,
}

pub(super) fn document(bytes: &[u8]) -> Option<Value> {
    Some(tf_design::with_catalog_uid(
        parse_design_bytes(bytes).ok()?,
        bytes,
    ))
}

impl Catalogs {
    /// Reads the record of a saved catalog, including the stamp supplied to older files.
    pub fn read_saved(&self, catalog: &Value) -> Option<Value> {
        let id = catalog.get("id")?.as_str()?;
        let path = self.file_of(id, catalog.get("source").and_then(Value::as_str));
        let mut saved = document(&fs::read(&path).ok()?)?;
        super::agf_sources::apply(path.parent()?, &mut saved);
        (saved["id"].as_str() == Some(id)).then_some(saved)
    }

    /// Saves a catalog and returns the new file time. A conflicting edit returns the current
    /// contents and time so the renderer can ask about the affected materials.
    pub fn save(&self, catalog: &Value, expected_mtime: Option<f64>, mode: SaveMode) -> Value {
        let Some(id) = catalog.get("id").and_then(Value::as_str) else {
            return json!({ "success": false, "error": "The catalog has no id." });
        };
        let path = self.file_of(id, catalog.get("source").and_then(Value::as_str));
        let data =
            serde_json::to_vec_pretty(catalog).expect("a JSON value serializes into a vector");
        let create = || {
            path.parent()
                .map_or(Ok(()), fs::create_dir_all)
                .and_then(|()| write_new(&path, &data))
        };
        let written = if mode == SaveMode::Scan {
            backups::plain_catalog_path(path.parent().expect("a catalog has a source directory"))
                .and_then(|()| create())
        } else if mode == SaveMode::Create {
            create()
        } else {
            match fs::read(&path) {
                Ok(bytes) => {
                    let on_disk = document(&bytes);
                    if on_disk.as_ref().and_then(|v| v["id"].as_str()) != Some(id) {
                        return json!({ "success": false, "error": format!("Another file already occupies {}", path.display()) });
                    }
                    if let (Some(expected), Some(mtime)) = (expected_mtime, mtime_ms(&path))
                        && mtime != expected
                    {
                        return json!({ "success": false, "error": "changed-on-disk", "catalog": on_disk, "mtime": mtime });
                    }
                    if mode == SaveMode::Refresh {
                        expected_mtime
                            .ok_or_else(|| io::Error::other("Missing file time for an AGF refresh"))
                            .and_then(|time| backups::refresh(&path, &bytes, &data, time))
                    } else {
                        write_file_atomic(&path, &data)
                    }
                }
                Err(error) if error.kind() == io::ErrorKind::NotFound && mode == SaveMode::Edit => {
                    create()
                }
                Err(error) => Err(error),
            }
        };
        match written {
            Ok(()) => json!({ "success": true, "mtime": mtime_ms(&path) }),
            Err(error) => json!({ "success": false, "error": error.to_string() }),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn older_catalogs_in_the_local_ansi_code_page_still_open() {
        let bytes = b"{\"id\":\"old\",\"source\":\"user\",\"name\":\"Lab-\xe9\",\"materials\":{}}";
        let catalog = document(bytes).unwrap();
        assert_eq!(catalog["id"], "old");
        assert_eq!(catalog["name"], crate::host::text::decode_text(b"Lab-\xe9"));
        assert!(catalog["uid"].as_str().unwrap().starts_with("file-"));
    }
}
