use super::Document;
use std::fs::{self, File, Metadata};
use std::io::{self, ErrorKind, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static TEMP_ID: AtomicU64 = AtomicU64::new(0);

pub(super) fn absolute(path: &Path) -> io::Result<PathBuf> {
    let absolute = std::path::absolute(path)?;
    let mut clean = PathBuf::new();
    for part in absolute.components() {
        if part == Component::ParentDir {
            clean.pop();
        } else {
            clean.push(part);
        }
    }
    Ok(clean)
}

pub(super) fn file_base(name: &str) -> String {
    let mut clean = String::new();
    let mut previous_bad = false;
    for c in name.chars() {
        let bad = c < ' ' || "<>:\"/\\|?*".contains(c);
        if !bad || !previous_bad {
            clean.push(if bad { '_' } else { c });
        }
        previous_bad = bad;
    }
    let trimmed = clean.trim();
    if trimmed.is_empty() {
        "process".into()
    } else {
        trimmed.into()
    }
}

pub(super) fn write(folder: &Path, documents: &[Document]) -> io::Result<Vec<PathBuf>> {
    let root = fs::canonicalize(folder)?;
    for file in documents {
        check_path(&root, &file.path)?;
    }
    for file in documents {
        let path = root.join(&file.path);
        let parent = path.parent().expect("export file has a parent");
        if parent != root {
            match fs::create_dir(parent) {
                Ok(()) => (),
                Err(err) if err.kind() == ErrorKind::AlreadyExists => (),
                Err(err) => return Err(err),
            }
        }
        check_path(&root, &file.path)?;
        replace_file(&path, file.contents.as_bytes())?;
    }
    Ok(documents
        .iter()
        .map(|file| folder.join(&file.path))
        .collect())
}

fn check_path(root: &Path, relative: &Path) -> io::Result<()> {
    let unsafe_path = || {
        io::Error::new(
            ErrorKind::InvalidInput,
            format!("Unsafe process output path: {}", relative.display()),
        )
    };
    if !relative
        .components()
        .all(|part| matches!(part, Component::Normal(_)))
        || reserved_file(relative)
    {
        return Err(unsafe_path());
    }
    let target = root.join(relative);
    let parent = target.parent().ok_or_else(unsafe_path)?;
    if parent != root {
        match fs::symlink_metadata(parent) {
            Ok(meta)
                if meta.is_dir()
                    && !redirects(&meta)
                    && fs::canonicalize(parent)?.starts_with(root) =>
            {
                ()
            }
            Ok(_) => return Err(unsafe_path()),
            Err(err) if err.kind() == ErrorKind::NotFound => (),
            Err(err) => return Err(err),
        }
    }
    match fs::symlink_metadata(target) {
        Ok(meta) if meta.is_file() && !redirects(&meta) => Ok(()),
        Ok(_) => Err(unsafe_path()),
        Err(err) if err.kind() == ErrorKind::NotFound => Ok(()),
        Err(err) => Err(err),
    }
}

fn redirects(meta: &Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // Reparse points include directory junctions as well as symbolic links.
        meta.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    {
        meta.file_type().is_symlink()
    }
}

fn reserved_file(path: &Path) -> bool {
    if !cfg!(windows) {
        return false;
    }
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_uppercase();
    matches!(
        stem.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) || stem
        .strip_prefix("COM")
        .or_else(|| stem.strip_prefix("LPT"))
        .is_some_and(|suffix| {
            ["1", "2", "3", "4", "5", "6", "7", "8", "9", "¹", "²", "³"].contains(&suffix)
        })
}

fn replace_file(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let parent = path.parent().expect("export file has a parent");
    let (temporary, mut file) = loop {
        let id = TEMP_ID.fetch_add(1, Ordering::Relaxed);
        let path = parent.join(format!(".tfstudio-process-{}-{id}.tmp", std::process::id()));
        match File::options().write(true).create_new(true).open(&path) {
            Ok(file) => break (path, file),
            Err(err) if err.kind() == ErrorKind::AlreadyExists => continue,
            Err(err) => return Err(err),
        }
    };
    let written = file.write_all(bytes);
    drop(file);
    let result = written.and_then(|()| fs::rename(&temporary, path));
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replacing_a_report_preserves_other_names_for_the_previous_file() {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir =
            std::env::temp_dir().join(format!("tfstudio-export-{}-{stamp}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let previous = dir.join("previous.csv");
        let destination = dir.join("01.csv");
        fs::write(&previous, "previous report").unwrap();
        fs::hard_link(&previous, &destination).unwrap();
        let paths = write(
            &dir,
            &[Document {
                path: "01.csv".into(),
                contents: "new report".into(),
            }],
        )
        .unwrap();
        assert_eq!(paths, [destination.clone()]);
        assert_eq!(fs::read_to_string(&destination).unwrap(), "new report");
        assert_eq!(fs::read_to_string(&previous).unwrap(), "previous report");
        fs::remove_file(destination).unwrap();
        fs::remove_file(previous).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}
