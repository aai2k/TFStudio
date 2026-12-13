use super::{Answer, Map, Value, remove};
use std::path::Path;

fn absolute_path<'a>(file: &'a Value, key: &str) -> Result<&'a Path, String> {
    let name = file.as_str().unwrap_or_default();
    let path = Path::new(name);
    if !path.is_absolute() {
        return Err(format!("{key} is an absolute path, not '{name}'"));
    }
    Ok(path)
}

pub(super) fn path(options: &mut Map<String, Value>, key: &str, tfs: bool) -> Answer {
    let file = remove(options, key);
    let path = absolute_path(&file, key)?;
    if tfs
        && !path
            .extension()
            .is_some_and(|extension| extension.eq_ignore_ascii_case("tfs"))
    {
        return Err("path names a .tfs file".into());
    }
    Ok(file)
}

// Unlike the file tools, renderAppearance accepts both paths in its options.
pub(super) fn check_appearance_paths(options: &Map<String, Value>) -> Result<(), String> {
    for key in ["path", "stepPath"] {
        if let Some(file) = options.get(key) {
            absolute_path(file, key)?;
        }
    }
    Ok(())
}
