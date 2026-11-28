use crate::host::new_file::write_new;
use ring::digest::{Context, SHA256};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io;
use std::path::{Path, PathBuf};

/// The file behind an old AGF catalog. Its first observed time must survive a restart
/// so that a later change to the glass file can be distinguished from the initial scan.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AgfSource {
    source_file: String,
    source_size: u64,
    source_mtime: f64,
}

fn record_path(dir: &Path, id: &str, uid: &str) -> PathBuf {
    let mut digest = Context::new(&SHA256);
    digest.update(&(id.len() as u64).to_le_bytes());
    digest.update(id.as_bytes());
    digest.update(uid.as_bytes());
    dir.join(format!(
        ".tfstudio-agf-{}.json",
        hex::encode(digest.finish().as_ref())
    ))
}

pub(super) fn apply(dir: &Path, catalog: &mut Value) {
    if catalog["source"].as_str() != Some("agf")
        || (catalog["sourceSize"].is_number()
            && catalog["sourceMtime"].is_number()
            && catalog["sourceFile"].is_string())
    {
        return;
    }
    let (Some(id), Some(uid)) = (catalog["id"].as_str(), catalog["uid"].as_str()) else {
        return;
    };
    let Ok(bytes) = std::fs::read(record_path(dir, id, uid)) else {
        return;
    };
    if let Ok(source) = serde_json::from_slice::<AgfSource>(&bytes) {
        catalog["sourceFile"] = source.source_file.into();
        catalog["sourceSize"] = source.source_size.into();
        catalog["sourceMtime"] = source.source_mtime.into();
    }
}

pub(crate) fn remember(dir: &Path, id: &str, uid: &str, source: &AgfSource) -> io::Result<()> {
    super::backups::plain_catalog_path(dir)?;
    let path = record_path(dir, id, uid);
    match write_new(&path, &serde_json::to_vec(source)?) {
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => Ok(()),
        answer => answer,
    }
}
