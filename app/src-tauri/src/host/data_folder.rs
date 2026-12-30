//! Moving the data folder from one place to another (`main/dataFolderMove.js` of the JavaScript
//! app).
//!
//! [`check_target`] decides whether a folder may be moved to, and writes nothing.
//! [`move_tree`] does the work: a rename where the file system allows one, otherwise a copy that
//! is verified. It never deletes the source and never touches settings, so the caller still holds
//! a complete copy whatever the outcome.

use super::paths::{Rejected, UserPaths};
use super::settings::update_settings;
use serde_json::{Value, json};
use std::io::ErrorKind;
use std::path::{Component, Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

/// How a tree was moved.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Method {
    /// One rename, within one volume: instant, and it cannot leave half a folder behind.
    Rename,
    /// A copy to another volume, verified before it is accepted.
    Copy,
}

/// `path` as an absolute path with `.` and `..` folded away and no trailing separator.
fn normalize(path: &Path) -> PathBuf {
    let absolute = std::path::absolute(path).unwrap_or_else(|_| path.to_path_buf());
    let mut out = PathBuf::new();
    for component in absolute.components() {
        match component {
            Component::ParentDir => {
                out.pop();
            }
            Component::CurDir => {}
            other => out.push(other.as_os_str()),
        }
    }
    out
}

/// Whether `inner` is `outer` or below it, comparing as the platform does.
fn is_inside(inner: &Path, outer: &Path) -> bool {
    if cfg!(windows) {
        let (i, o) = (inner.to_string_lossy().to_lowercase(), outer.to_string_lossy().to_lowercase());
        PathBuf::from(i).starts_with(PathBuf::from(o))
    } else {
        inner.starts_with(outer)
    }
}

/// Why the data folder may not be moved to `target`, or `Ok` when it may:
/// the target is empty or not there yet, is not inside the current folder, and does not hold it;
/// moving to where it already is changes nothing.
pub fn check_target(current: &Path, target: &Path) -> Result<(), String> {
    let (cur, tgt) = (normalize(current), normalize(target));
    if cur == tgt {
        return Ok(());
    }
    if !cur.is_dir() {
        return Err("current root unavailable".to_owned());
    }
    if is_inside(&tgt, &cur) {
        return Err("target is inside current root".to_owned());
    }
    if is_inside(&cur, &tgt) {
        return Err("current root is inside target".to_owned());
    }
    if tgt.exists() {
        // A folder that cannot be read counts as not empty.
        let empty = std::fs::read_dir(&tgt).is_ok_and(|mut entries| entries.next().is_none());
        if !empty {
            return Err("target is not empty".to_owned());
        }
    }
    Ok(())
}

fn is_non_empty_dir(path: &Path) -> bool {
    std::fs::read_dir(path).is_ok_and(|mut entries| entries.next().is_some())
}

/// What is in a tree, for the check of a copy: files, folders and bytes.
fn tally(dir: &Path) -> std::io::Result<(u64, u64, u64)> {
    let (mut files, mut dirs, mut bytes) = (0, 0, 0);
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        if kind.is_dir() {
            dirs += 1;
            let (f, d, b) = tally(&entry.path())?;
            (files, dirs, bytes) = (files + f, dirs + d, bytes + b);
        } else {
            files += 1;
            bytes += entry.metadata()?.len();
        }
    }
    Ok((files, dirs, bytes))
}

fn copy_tree(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_tree(&entry.path(), &target)?;
        } else {
            std::fs::copy(entry.path(), &target)?;
        }
    }
    Ok(())
}

/// Copies `from` to `to` and accepts the copy only when the number of files, of folders and of
/// bytes all match the source. A copy that fails or does not verify takes its own output with it.
fn copy_with_verify(from: &Path, to: &Path) -> Result<Method, String> {
    // The target was checked before the move started, so check again: something may have been
    // written into it since, and a copy into an occupied folder would mix two sets of data.
    if to.exists() {
        if is_non_empty_dir(to) {
            return Err("target directory already exists and is not empty".to_owned());
        }
        std::fs::remove_dir(to).map_err(|e| e.to_string())?;
    }
    let cleanup = |error: String| {
        let _ = std::fs::remove_dir_all(to);
        error
    };
    copy_tree(from, to).map_err(|e| cleanup(e.to_string()))?;
    let (source, copy) = (tally(from).map_err(|e| cleanup(e.to_string()))?, tally(to).map_err(|e| cleanup(e.to_string()))?);
    if source != copy {
        return Err(cleanup(format!("verify failed: source (files, folders, bytes) {source:?}, target {copy:?}")));
    }
    Ok(Method::Copy)
}

/// Moves a tree: a rename first, which is what happens within one volume. A target on another
/// volume makes the move a verified copy. Windows answers 'in the way' when the target folder
/// already exists, so an empty one is removed and the rename tried again.
pub fn move_tree(from: &Path, to: &Path) -> Result<Method, String> {
    let (from, to) = (normalize(from), normalize(to));
    if from == to {
        return Ok(Method::Rename);
    }
    match std::fs::rename(&from, &to) {
        Ok(()) => Ok(Method::Rename),
        Err(error) if error.kind() == ErrorKind::CrossesDevices || error.raw_os_error() == Some(17) => {
            copy_with_verify(&from, &to)
        }
        Err(error) if matches!(error.kind(), ErrorKind::PermissionDenied | ErrorKind::AlreadyExists) => {
            if is_non_empty_dir(&to) {
                return Err(format!("target directory is not empty ({error})"));
            }
            if std::fs::remove_dir(&to).is_err() {
                return copy_with_verify(&from, &to);
            }
            std::fs::rename(&from, &to).map(|()| Method::Rename).or_else(|_| copy_with_verify(&from, &to))
        }
        Err(error) => Err(error.to_string()),
    }
}

fn locked(paths: &Mutex<UserPaths>) -> MutexGuard<'_, UserPaths> {
    paths.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Records the user's chosen folder and the data location used after a move or reset.
fn persist(paths: &UserPaths) -> Result<(), String> {
    update_settings(&paths.settings_path, |settings| {
        if paths.configured_root.is_some() {
            settings.insert("folders".into(), paths.to_settings());
        } else {
            settings.shift_remove("folders");
        }
        settings.insert("lastDataFolder".into(), json!(paths.root));
    })
}

fn failure(paths: &Mutex<UserPaths>, error: impl Into<String>) -> Value {
    json!({ "success": false, "error": error.into(), "folders": locked(paths).list() })
}

/// The settings write failed after a rename. The files are at `dir`, so they are moved back. If
/// that fails they stay where they are and settings are written a second time to match; if that
/// fails too the app runs from `dir` for this session and says so.
fn rollback_rename(paths: &Mutex<UserPaths>, dir: &Path, current: &Path, previous: PathBuf, error: String) -> Value {
    locked(paths).apply_root(previous);
    if std::fs::rename(dir, current).is_ok() {
        return failure(paths, error);
    }
    let mut guard = locked(paths);
    guard.apply_root(dir.to_path_buf());
    if persist(&guard).is_ok() {
        let warning = format!("data moved to {} but settings were recovered", dir.display());
        return json!({ "success": true, "folders": guard.list(), "warning": warning });
    }
    guard.ensure_all();
    guard.rejected = Some(Rejected {
        configured: current.to_string_lossy().into_owned(),
        code: "other".to_owned(),
        reason: "settings could not be saved".to_owned(),
    });
    json!({
        "success": false, "critical": true, "dataLocation": dir.to_string_lossy(),
        "reason": "settings could not be saved", "folders": guard.list(),
    })
}

/// The settings write failed after a copy. The copy is complete but nothing refers to it, so it is
/// dropped and the old folder kept.
fn rollback_copy(paths: &Mutex<UserPaths>, dir: &Path, previous: PathBuf, error: String) -> Value {
    locked(paths).apply_root(previous);
    match std::fs::remove_dir_all(dir) {
        Ok(()) => failure(paths, error),
        Err(cleanup) => failure(paths, format!("{error} (cleanup of {} failed: {cleanup})", dir.display())),
    }
}

/// Moves the data folder to `dir`: check, move the files, switch the root, write settings. Every
/// failure after the files have moved is compensated, so the user is always left with one complete
/// copy of the data and settings that point at it. Answers as `paths:set` does.
pub fn set_root(paths: &Mutex<UserPaths>, dir: &Path) -> Value {
    let current = locked(paths).root.clone();
    if let Err(reason) = check_target(&current, dir) {
        return failure(paths, reason);
    }
    let method = match move_tree(&current, dir) {
        Ok(method) => method,
        Err(error) => return failure(paths, error),
    };
    let previous = locked(paths).root.clone();
    let saved = {
        let mut guard = locked(paths);
        guard.apply_root(dir.to_path_buf());
        persist(&guard)
    };
    match (saved, method) {
        (Ok(()), method) => {
            locked(paths).ensure_all();
            if method == Method::Rename || current == dir {
                return json!({ "success": true, "folders": locked(paths).list() });
            }
            // Only a copy leaves the old folder behind, and one that will not delete is a warning.
            match std::fs::remove_dir_all(&current) {
                Ok(()) => json!({ "success": true, "folders": locked(paths).list() }),
                Err(_) => json!({
                    "success": true, "folders": locked(paths).list(),
                    "warning": format!("old folder still exists at {}", current.display()),
                }),
            }
        }
        (Err(error), Method::Rename) => rollback_rename(paths, dir, &current, previous, error),
        (Err(error), Method::Copy) => rollback_copy(paths, dir, previous, error),
    }
}

/// Puts the data folder back to the default, as `paths:reset` does: nothing when it is there, a
/// plain release of the choice when the default is in use because the chosen folder could not be
/// used, and a move otherwise.
pub fn reset_root(paths: &Mutex<UserPaths>) -> Value {
    let (default, root, rejected) = {
        let guard = locked(paths);
        (guard.default_root.clone(), guard.root.clone(), guard.rejected.is_some())
    };
    if root == default && !rejected {
        return json!({ "success": true, "folders": locked(paths).list() });
    }
    if root == default {
        let mut guard = locked(paths);
        guard.clear_override();
        return match persist(&guard) {
            Ok(()) => json!({ "success": true, "folders": guard.list() }),
            Err(error) => json!({ "success": false, "error": error, "folders": guard.list() }),
        };
    }
    set_root(paths, &default)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("tf-move-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn tree(root: &Path) {
        std::fs::create_dir_all(root.join("Projects/A")).unwrap();
        std::fs::create_dir_all(root.join("Materials/user")).unwrap();
        std::fs::write(root.join("Projects/A/AR.tfs"), "design").unwrap();
        std::fs::write(root.join("Materials/user/m.catalog.json"), "{}").unwrap();
    }

    fn registry(name: &str) -> (PathBuf, Mutex<UserPaths>) {
        let documents = scratch(name);
        let paths = UserPaths::resolve(documents.join("settings.json"), &documents, &documents.join("exe"), None, false);
        paths.ensure_all();
        std::fs::write(paths.root.join("Projects/AR.tfs"), "design").unwrap();
        (documents, Mutex::new(paths))
    }

    fn settings_of(documents: &Path) -> Value {
        serde_json::from_slice(&std::fs::read(documents.join("settings.json")).unwrap()).unwrap()
    }

    #[test]
    fn the_data_folder_moves_away_and_back_with_its_settings() {
        let (documents, paths) = registry("transaction");
        let default = documents.join("TFStudio");
        let elsewhere = documents.join("Elsewhere");
        std::fs::write(default.join("Scripts/report.py"), "print(1)").unwrap();
        let answer = set_root(&paths, &elsewhere);
        assert_eq!(answer["success"], true, "{answer}");
        assert_eq!(answer["folders"]["root"], elsewhere.to_string_lossy().as_ref());
        assert_eq!(answer["folders"]["overridden"], true);
        assert!(!default.exists());
        assert_eq!(std::fs::read_to_string(elsewhere.join("Projects/AR.tfs")).unwrap(), "design");
        let scripts = locked(&paths).get("scripts").unwrap();
        assert_eq!(scripts, elsewhere.join("Scripts"));
        assert_eq!(
            std::fs::read_to_string(scripts.join("report.py")).unwrap(),
            "print(1)"
        );
        assert_eq!(settings_of(&documents)["folders"]["root"], elsewhere.to_string_lossy().as_ref());
        assert_eq!(settings_of(&documents)["lastDataFolder"], json!(elsewhere));
        // Reset moves it home and leaves no block in settings.
        let answer = reset_root(&paths);
        assert_eq!(answer["success"], true, "{answer}");
        assert_eq!(answer["folders"]["overridden"], false);
        assert!(default.join("Projects/AR.tfs").is_file() && !elsewhere.exists());
        assert!(default.join("Scripts/report.py").is_file());
        assert!(settings_of(&documents).get("folders").is_none());
        assert_eq!(settings_of(&documents)["lastDataFolder"], json!(default));
        // Reset where it already is does nothing.
        assert_eq!(reset_root(&paths)["success"], true);
        std::fs::remove_dir_all(documents).unwrap();
    }

    #[test]
    fn a_refused_target_moves_nothing() {
        let (documents, paths) = registry("refused");
        let busy = documents.join("busy");
        std::fs::create_dir_all(&busy).unwrap();
        std::fs::write(busy.join("file"), "x").unwrap();
        let answer = set_root(&paths, &busy);
        assert_eq!(answer["success"], false);
        assert_eq!(answer["error"], "target is not empty");
        assert!(documents.join("TFStudio/Projects/AR.tfs").is_file());
        assert_eq!(locked(&paths).root, documents.join("TFStudio"));
        std::fs::remove_dir_all(documents).unwrap();
    }

    #[test]
    fn giving_up_a_folder_that_could_not_be_used_needs_no_move() {
        let documents = scratch("giveup");
        let gone = documents.join("gone");
        let settings = json!({ "folders": { "root": gone.to_string_lossy() } });
        std::fs::write(documents.join("settings.json"), serde_json::to_string(&settings).unwrap()).unwrap();
        let paths = Mutex::new(UserPaths::resolve(documents.join("settings.json"), &documents, &documents.join("exe"), Some(&settings), false));
        assert!(locked(&paths).rejected.is_some());
        let answer = reset_root(&paths);
        assert_eq!(answer["success"], true, "{answer}");
        assert!(answer["folders"]["rejected"].is_null());
        assert!(settings_of(&documents).get("folders").is_none());
        std::fs::remove_dir_all(documents).unwrap();
    }

    #[test]
    fn a_target_is_checked_before_a_file_is_touched() {
        let base = scratch("check");
        let current = base.join("TFStudio");
        tree(&current);
        assert_eq!(check_target(&current, &current), Ok(()));
        assert_eq!(check_target(&current, &base.join("elsewhere")), Ok(()));
        assert_eq!(check_target(&current, &current.join("inner")), Err("target is inside current root".to_owned()));
        assert_eq!(check_target(&current.join("Projects"), &current), Err("current root is inside target".to_owned()));
        assert_eq!(check_target(&base.join("none"), &base.join("x")), Err("current root unavailable".to_owned()));
        std::fs::create_dir_all(base.join("full")).unwrap();
        std::fs::write(base.join("full/file"), "x").unwrap();
        assert_eq!(check_target(&current, &base.join("full")), Err("target is not empty".to_owned()));
        std::fs::create_dir_all(base.join("empty")).unwrap();
        assert_eq!(check_target(&current, &base.join("empty")), Ok(()));
        assert!(!base.join("elsewhere").exists(), "the check writes nothing");
        std::fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn a_tree_is_moved_by_rename_into_an_empty_or_new_folder() {
        let base = scratch("rename");
        let from = base.join("from");
        tree(&from);
        assert_eq!(move_tree(&from, &base.join("to")), Ok(Method::Rename));
        assert!(!from.exists());
        assert_eq!(std::fs::read_to_string(base.join("to/Projects/A/AR.tfs")).unwrap(), "design");
        std::fs::create_dir_all(base.join("empty")).unwrap();
        assert_eq!(move_tree(&base.join("to"), &base.join("empty")), Ok(Method::Rename));
        assert!(base.join("empty/Materials/user/m.catalog.json").is_file());
        std::fs::create_dir_all(base.join("busy")).unwrap();
        std::fs::write(base.join("busy/file"), "x").unwrap();
        assert!(move_tree(&base.join("empty"), &base.join("busy")).is_err());
        assert!(base.join("empty/Projects").is_dir(), "a refused move leaves the source");
        std::fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn a_copy_is_accepted_only_when_it_matches_the_source() {
        let base = scratch("copy");
        let from = base.join("from");
        tree(&from);
        assert_eq!(copy_with_verify(&from, &base.join("to")), Ok(Method::Copy));
        assert_eq!(tally(&from).unwrap(), tally(&base.join("to")).unwrap());
        assert_eq!(tally(&from).unwrap(), (2, 4, 8));
        assert!(from.join("Projects/A/AR.tfs").is_file(), "the source is never deleted");
        // An occupied target is refused and left as it is.
        assert!(copy_with_verify(&from, &base.join("to")).unwrap_err().contains("not empty"));
        assert!(base.join("to/Projects/A/AR.tfs").is_file());
        std::fs::remove_dir_all(base).unwrap();
    }
}
