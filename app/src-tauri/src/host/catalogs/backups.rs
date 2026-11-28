use crate::host::new_file::write_new;
use crate::host::paths::{mtime_ms, temporary_sibling};
use crate::host::seed::is_link;
use ring::digest::{SHA256, digest};
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

fn backup_path(catalog: &Path, bytes: &[u8]) -> PathBuf {
    let sha = hex::encode(digest(&SHA256, bytes));
    catalog.with_file_name(format!("AGF-before-refresh-{sha}.bak"))
}

fn keep_original(catalog: &Path, bytes: &[u8]) -> io::Result<()> {
    let backup = backup_path(catalog, bytes);
    match write_new(&backup, bytes) {
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {
            let metadata = fs::symlink_metadata(&backup)?;
            if metadata.is_file() && !is_link(&metadata) && fs::read(&backup)? == bytes {
                return Ok(());
            }
            Err(io::Error::other(format!(
                "The previous AGF catalog could not be backed up at {}",
                backup.display()
            )))
        }
        answer => answer,
    }
}

pub(super) fn plain_catalog_path(path: &Path) -> io::Result<()> {
    for part in std::path::absolute(path)?.ancestors() {
        if is_link(&fs::symlink_metadata(part)?) {
            return Err(io::Error::other(format!(
                "Automatic AGF scan skipped a linked path: {}",
                part.display()
            )));
        }
    }
    Ok(())
}

/// A true change to the glass source refreshes its cache. Keep every byte of the original,
/// including hand edits and its encoding. A repeated refresh reuses an identical backup.
pub(super) fn refresh(path: &Path, original: &[u8], updated: &[u8], mtime: f64) -> io::Result<()> {
    if original == updated {
        return Ok(());
    }
    plain_catalog_path(path)?;
    keep_original(path, original)?;
    let target = fs::canonicalize(path)?;
    let (tmp, mut staged) = temporary_sibling(&target)?;
    let write = staged.write_all(updated);
    drop(staged);
    let result = write.and_then(|()| {
        plain_catalog_path(path)?;
        if mtime_ms(path) != Some(mtime)
            || fs::canonicalize(path)? != target
            || fs::read(path)? != original
        {
            return Err(io::Error::other("changed-on-disk"));
        }
        fs::rename(&tmp, target)
    });
    if result.is_err() {
        let _ = fs::remove_file(tmp);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    fn catalog(label: &str, bytes: &[u8]) -> PathBuf {
        let root =
            std::env::temp_dir().join(format!("tf-agf-backup-{}-{label}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let file = root.join("lab.catalog.json");
        fs::write(&file, bytes).unwrap();
        file
    }

    #[test]
    fn a_changed_glass_source_keeps_the_original_bytes_once() {
        let old: Vec<u8> = [0xff, 0xfe]
            .into_iter()
            .chain(
                r#"{"id":"lab","materials":{"glass":{"nd":1.77777,"note":"our lot"}}}"#
                    .encode_utf16()
                    .flat_map(u16::to_le_bytes),
            )
            .collect();
        let new = br#"{"id":"lab","materials":{"glass":{"nd":1.5168}}}"#;
        let path = catalog("original", &old);
        let backup = backup_path(&path, &old);
        refresh(&path, &old, new, mtime_ms(&path).unwrap()).unwrap();
        assert_eq!(fs::read(&path).unwrap(), new);
        assert_eq!(fs::read(&backup).unwrap(), old);
        refresh(&path, new, new, mtime_ms(&path).unwrap()).unwrap();
        fs::write(&path, &old).unwrap();
        refresh(&path, &old, new, mtime_ms(&path).unwrap()).unwrap();
        assert_eq!(fs::read(backup).unwrap(), old);
        let root = path.parent().unwrap();
        assert_eq!(fs::read_dir(root).unwrap().count(), 2);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_backup_collision_or_a_concurrent_catalog_edit_refuses_the_refresh() {
        let original = b"our coefficients";
        let updated = b"new source";
        let path = catalog("conflicts", original);
        let backup = backup_path(&path, original);
        fs::write(&backup, b"another document").unwrap();
        assert!(refresh(&path, original, updated, mtime_ms(&path).unwrap()).is_err());
        assert_eq!(fs::read(&path).unwrap(), original);
        assert_eq!(fs::read(&backup).unwrap(), b"another document");
        fs::remove_file(&backup).unwrap();
        fs::write(&path, b"new independent edit").unwrap();
        assert!(refresh(&path, original, updated, mtime_ms(&path).unwrap()).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"new independent edit");
        assert_eq!(fs::read(&backup).unwrap(), original);
        let root = path.parent().unwrap();
        assert_eq!(fs::read_dir(root).unwrap().count(), 2);
        fs::remove_dir_all(root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_linked_catalog_and_a_linked_directory_preserve_the_external_file() {
        use super::super::{Catalogs, SaveMode, agf_sources};
        use serde_json::json;
        use std::os::unix::fs::symlink;
        let old = br#"{"id":"lab","source":"agf","materials":{}}"#;
        let path = catalog("linked", old);
        let root = path.parent().unwrap();
        let linked_file = root.join("linked.catalog.json");
        let materials = root.join("Materials");
        fs::create_dir(&materials).unwrap();
        let linked_directory = materials.join("agf");
        symlink(&path, &linked_file).unwrap();
        symlink(root, &linked_directory).unwrap();
        let before = fs::read_dir(root).unwrap().count();
        for entry in [linked_file, linked_directory.join("lab.catalog.json")] {
            assert!(refresh(&entry, old, b"refreshed", mtime_ms(&entry).unwrap()).is_err());
        }
        let catalogs = Catalogs { dir: materials };
        let imported = json!({"id":"new-source", "source":"agf", "materials":{}});
        assert_eq!(
            catalogs.save(&imported, None, SaveMode::Scan)["success"],
            false
        );
        let source =
            serde_json::from_value(json!({"sourceFile":"Lab.AGF","sourceSize":2,"sourceMtime":3}))
                .unwrap();
        assert!(agf_sources::remember(&linked_directory, "lab", "uid", &source).is_err());
        assert_eq!(fs::read_dir(root).unwrap().count(), before);
        assert_eq!(fs::read(&path).unwrap(), old);
        assert!(!backup_path(&path, old).exists());
        fs::remove_dir_all(root).unwrap();
    }
}
