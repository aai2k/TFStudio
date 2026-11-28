//! Reading the catalogs a computer holds, from the Materials folder.
//!
//! Each catalog is a file `Materials/<source>/<id>.catalog.json`, in the sub-folders
//! `agf`, `user`, `refractiveindex`, `library` and `optilayer`. A file that does not parse,
//! or holds no catalog id, is left out and named, so the user can be told that a catalog is
//! missing. A byte order mark, which a text editor may add on a hand edit, is read through.
//! Files are read in the order of those folders and, within one, of their names; of two
//! catalogs with the same id the last read is kept.
//!
//! Raw `.agf` files in the `agf` folder are not read here: only the catalogs made from them.

use crate::text;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::path::Path;
use tf_materials::{Catalog, Catalogs};

/// The sub-folders of the Materials folder that hold catalogs, in the order they are read.
pub const CATALOG_FOLDERS: [&str; 5] = ["agf", "user", "refractiveindex", "library", "optilayer"];

const CATALOG_SUFFIX: &str = ".catalog.json";

/// What reading the Materials folder gave.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct CatalogLoad {
    pub catalogs: Catalogs,
    /// The files left out, as `folder/file.catalog.json`.
    pub unreadable: Vec<String>,
}

/// Reads every catalog under `materials_dir`. A folder that is missing holds none.
pub fn load_catalogs(materials_dir: &Path) -> CatalogLoad {
    let mut load = CatalogLoad::default();
    for folder in CATALOG_FOLDERS {
        let Ok(entries) = std::fs::read_dir(materials_dir.join(folder)) else {
            continue;
        };
        let mut names: Vec<String> = entries
            .filter_map(Result::ok)
            .filter_map(|entry| entry.file_name().into_string().ok())
            .filter(|name| name.ends_with(CATALOG_SUFFIX))
            .collect();
        names.sort();
        for name in names {
            let path = materials_dir.join(folder).join(&name);
            match read_catalog(&path) {
                Some(catalog) => load.catalogs.insert(catalog),
                None => load.unreadable.push(format!("{folder}/{name}")),
            }
        }
    }
    load
}

fn read_catalog(path: &Path) -> Option<Catalog> {
    let bytes = std::fs::read(path).ok()?;
    let value = serde_json::from_str(&text::decode(&bytes).ok()?).ok()?;
    Catalog::from_value(with_catalog_uid(value, &bytes)).ok()
}

/// Supplies a missing provenance stamp in memory without rewriting an older catalog file.
/// Until the next catalog edit, identical files carry the same content-derived stamp.
pub fn with_catalog_uid(mut catalog: Value, bytes: &[u8]) -> Value {
    if matches!(catalog["source"].as_str(), Some("agf" | "user" | "refractiveindex"))
        && catalog["uid"].as_str().is_none_or(str::is_empty)
    {
        catalog["uid"] = Value::String(format!("file-{:x}", Sha256::digest(bytes)));
    }
    catalog
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn folder(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("tf-catalogs-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write(dir: &Path, folder: &str, file: &str, bytes: &[u8]) {
        fs::create_dir_all(dir.join(folder)).unwrap();
        fs::write(dir.join(folder).join(file), bytes).unwrap();
    }

    #[test]
    fn a_folder_that_is_missing_holds_no_catalogs() {
        let dir = folder("missing");
        let load = load_catalogs(&dir.join("nowhere"));
        assert!(load.catalogs.is_empty() && load.unreadable.is_empty());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn old_catalog_files_keep_their_bytes_and_their_stamp_across_reads() {
        let dir = folder("old-stamp");
        let old = br#"{ "id": "lab", "source": "user", "materials": {} }"#;
        write(&dir, "user", "lab.catalog.json", old);
        let first = load_catalogs(&dir);
        let uid = first.catalogs.get("lab").unwrap().uid.as_deref().unwrap();
        assert_eq!(with_catalog_uid(serde_json::from_slice(old).unwrap(), old)["uid"], uid);
        assert_eq!(load_catalogs(&dir).catalogs.get("lab").unwrap().uid.as_deref(), Some(uid));
        assert_eq!(fs::read(dir.join("user/lab.catalog.json")).unwrap(), old);
        let saved = br#"{"id":"lab","source":"user","uid":"from-another-install"}"#;
        assert_eq!(with_catalog_uid(serde_json::from_slice(saved).unwrap(), saved)["uid"], "from-another-install");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn the_catalogs_of_every_source_folder_are_read_and_the_others_are_named() {
        let dir = folder("sources");
        write(
            &dir,
            "user",
            "user_lab.catalog.json",
            br#"{"id":"user_lab","name":"Lab","source":"user","materials":{}}"#,
        );
        write(
            &dir,
            "agf",
            "schott.catalog.json",
            br#"{"id":"schott","name":"Schott","source":"agf","materials":{}}"#,
        );
        // A byte order mark is read through, and so is UTF-16.
        write(
            &dir,
            "library",
            "lib.catalog.json",
            b"\xEF\xBB\xBF{\"id\":\"lib\",\"materials\":{}}",
        );
        let utf16: Vec<u8> = [0xFF, 0xFE]
            .into_iter()
            .chain(
                "{\"id\":\"wide\",\"materials\":{}}"
                    .encode_utf16()
                    .flat_map(u16::to_le_bytes),
            )
            .collect();
        write(&dir, "optilayer", "wide.catalog.json", &utf16);
        // Left out: no id, not JSON, not a catalog file at all, an agf file not yet made into a catalog.
        write(&dir, "user", "no_id.catalog.json", br#"{"name":"x"}"#);
        write(&dir, "user", "broken.catalog.json", b"{ not json");
        write(&dir, "user", "notes.txt", b"hello");
        write(&dir, "agf", "raw.agf", b"NM N-BK7 ...");
        let load = load_catalogs(&dir);
        // Listed by name: Lab, lib (a catalog with no name goes by its id), Schott, wide.
        let ids: Vec<&str> = load.catalogs.list().iter().map(|c| c.id.as_str()).collect();
        assert_eq!(ids, ["user_lab", "lib", "schott", "wide"]);
        assert_eq!(
            load.unreadable,
            ["user/broken.catalog.json", "user/no_id.catalog.json"]
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn of_two_catalogs_with_one_id_the_one_read_last_is_kept() {
        let dir = folder("clash");
        write(
            &dir,
            "agf",
            "a.catalog.json",
            br#"{"id":"same","name":"from agf","materials":{}}"#,
        );
        write(
            &dir,
            "user",
            "a.catalog.json",
            br#"{"id":"same","name":"from user","materials":{}}"#,
        );
        let load = load_catalogs(&dir);
        assert_eq!(load.catalogs.get("same").unwrap().name, "from user");
        fs::remove_dir_all(dir).unwrap();
    }
}
