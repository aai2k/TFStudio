use std::collections::hash_map::RandomState;
use std::hash::BuildHasher;
use std::path::Path;

use serde_json::Value;
use tf_materials::{Catalog, Catalogs};

pub(super) fn catalog_for_path<'a>(
    catalogs: &'a Catalogs,
    path: &Path,
    prefix: &str,
) -> Option<&'a Catalog> {
    let spelling = path.to_string_lossy();
    let mut eligible = catalogs
        .list()
        .into_iter()
        .filter(|catalog| catalog.id.starts_with(prefix));
    eligible
        .clone()
        .find(|catalog| catalog.source_file.as_deref() == Some(spelling.as_ref()))
        .or_else(|| {
            if !cfg!(windows) {
                return None;
            }
            let spelling = spelling.to_lowercase();
            eligible.find(|catalog| {
                catalog
                    .source_file
                    .as_ref()
                    .is_some_and(|file| file.to_lowercase() == spelling)
            })
        })
}

pub(super) fn new_catalog_id(
    catalogs: &Catalogs,
    design: &Value,
    prefix: &str,
    base: &str,
) -> String {
    loop {
        let suffix = RandomState::new().hash_one(base) as u32;
        let id = format!("{prefix}{base}_{suffix:08x}");
        if catalogs.get(&id).is_none()
            && design["materials"].as_object().is_none_or(|records| {
                !records.keys().any(|key| {
                    key.split_once(':')
                        .is_some_and(|(catalog, _)| catalog == id)
                })
            })
        {
            return id;
        }
    }
}

pub(super) fn free_id(base: &str, taken: impl Fn(&str) -> bool) -> String {
    if !taken(base) {
        return base.to_owned();
    }
    (2..)
        .map(|i| format!("{base}_{i}"))
        .find(|id| !taken(id))
        .unwrap_or_else(|| base.to_owned())
}
