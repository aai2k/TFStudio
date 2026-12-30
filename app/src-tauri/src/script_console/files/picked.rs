//! Only a script picked for this console tab can be updated without another picker.

use crate::host::{paths::replace_entry_atomic, text::decode_text};
use std::collections::HashMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::{fs, io};
use tauri::{Manager, WebviewWindow, WindowEvent};

struct Script {
    path: PathBuf,
    target: PathBuf,
    extension: &'static str,
}

#[derive(Default)]
struct Picks(Mutex<HashMap<String, Tabs>>);

#[derive(Default)]
struct Tabs(HashMap<String, HashMap<OsString, Script>>);

impl Tabs {
    fn remember(&mut self, copy_id: String, path: &Path) {
        // A tab can hold several unsaved documents. Match the exact picker
        // path, including spelling, and recheck its target before each save.
        let files = self.0.entry(copy_id).or_default();
        if let Some(script) = picked(path) {
            files.insert(path.as_os_str().to_owned(), script);
        } else {
            files.remove(path.as_os_str());
        }
    }

    fn find(&self, copy_id: &str, requested: &Path) -> Result<&Script, String> {
        self.0
            .get(copy_id)
            .and_then(|files| files.get(requested.as_os_str()))
            .ok_or_else(|| "unavailable".into())
    }
}

fn file_error(error: io::Error) -> String {
    match error.kind() {
        io::ErrorKind::NotFound => "missing".into(),
        _ => error.to_string(),
    }
}

fn target(path: &Path) -> Result<PathBuf, String> {
    if !path.symlink_metadata().map_err(file_error)?.is_file() {
        return Err("unavailable".into());
    }
    path.canonicalize().map_err(file_error)
}

fn picked(path: &Path) -> Option<Script> {
    if !path.is_absolute() {
        return None;
    }
    let ext = path.extension()?;
    let extension = ["py", "js"]
        .into_iter()
        .find(|e| ext.eq_ignore_ascii_case(e))?;
    Some(Script {
        path: path.to_owned(),
        target: target(path).ok()?,
        extension,
    })
}

pub(super) fn remember(window: &WebviewWindow, copy_id: String, path: &Path) {
    window.manage(Picks::default());
    let picks = window.state::<Picks>();
    let owner = window.label().to_owned();
    let mut windows = picks.0.lock().unwrap();
    let first = !windows.contains_key(&owner);
    windows
        .entry(owner.clone())
        .or_default()
        .remember(copy_id, path);
    drop(windows);
    if first {
        let app = window.app_handle().clone();
        window.on_window_event(move |event| {
            if matches!(event, WindowEvent::Destroyed) {
                app.state::<Picks>().0.lock().unwrap().remove(&owner);
            }
        });
    }
}

fn save(script: &Script, extension: &str, expected: &str, text: &str) -> Result<(), String> {
    if script.extension != extension || target(&script.path)? != script.target {
        return Err("unavailable".into());
    }
    if decode_text(&fs::read(&script.target).map_err(file_error)?) != expected {
        return Err("changed".into());
    }
    // Neither the webview nor a redirected link gets to choose the write target.
    replace_entry_atomic(&script.target, text.as_bytes()).map_err(file_error)
}

pub(super) fn update(
    window: &WebviewWindow,
    request: &super::SaveRequest,
    extension: &str,
    expected: &str,
) -> Result<(), String> {
    let picks = window.try_state::<Picks>().ok_or("unavailable")?;
    let files = picks.0.lock().unwrap();
    let tabs = files.get(window.label()).ok_or("unavailable")?;
    let script = tabs.find(&request.copy_id, Path::new(&request.suggested_name))?;
    save(script, extension, expected, &request.text)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("tf-picked-{}-{name}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        dir
    }

    #[test]
    fn only_a_matching_script_selected_in_this_session_can_be_saved() {
        let dir = scratch("selection");
        let path = dir.join("test.PY");
        let other = dir.join("other.py");
        let notes = dir.join("notes.txt");
        for item in [&path, &other, &notes] {
            fs::write(item, "").unwrap();
        }
        fs::create_dir(dir.join("directory.js")).unwrap();
        assert!(picked(&notes).is_none());
        assert!(picked(&dir.join("directory.js")).is_none());
        let mut tabs = Tabs::default();
        tabs.remember("A".into(), &path);
        assert!(tabs.find("B", &path).is_err());
        assert!(tabs.find("A", &other).is_err());
        let script = tabs.find("A", &path).unwrap();
        assert_eq!(save(script, "js", "", "wrong").unwrap_err(), "unavailable");
        save(script, "py", "", "print(1)").unwrap();
        save(script, "py", "print(1)", "print(2)").unwrap();
        assert_eq!(fs::read_to_string(path).unwrap(), "print(2)");
        assert_eq!(fs::read_to_string(other).unwrap(), "");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn two_docked_tabs_keep_their_own_picked_scripts_and_conflict_checks() {
        let dir = scratch("copies");
        let a = dir.join("a.py");
        let b = dir.join("b.py");
        for path in [&a, &b] {
            fs::write(path, "pass").unwrap();
        }
        let mut tabs = Tabs::default();
        tabs.remember("A".into(), &a);
        tabs.remember("B".into(), &b);
        assert!(tabs.find("A", &b).is_err());
        assert!(tabs.find("B", &a).is_err());
        let first = tabs.find("A", &a).unwrap();
        save(first, "py", "pass", "saved").unwrap();
        fs::write(&a, "external").unwrap();
        assert_eq!(save(first, "py", "saved", "wrong").unwrap_err(), "changed");
        save(tabs.find("B", &b).unwrap(), "py", "pass", "second").unwrap();
        tabs.remember("B".into(), &a);
        save(tabs.find("B", &b).unwrap(), "py", "second", "third").unwrap();
        assert!(tabs.find("A", &b).is_err());
        assert!(tabs.find("B", &a).is_ok());
        assert_eq!(fs::read_to_string(a).unwrap(), "external");
        assert_eq!(fs::read_to_string(b).unwrap(), "third");
        fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn picked_files_retain_their_private_access_mode() {
        use std::os::unix::fs::PermissionsExt;
        let dir = scratch("mode");
        let path = dir.join("private.py");
        fs::write(&path, "pass").unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).unwrap();
        save(&picked(&path).unwrap(), "py", "pass", "print(1)").unwrap();
        assert_eq!(path.metadata().unwrap().permissions().mode() & 0o777, 0o600);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn external_edits_and_removed_scripts_are_preserved() {
        let dir = scratch("conflicts");
        let path = dir.join("report.js");
        fs::write(&path, b"\xef\xbb\xbfconsole.log(1)").unwrap();
        let script = picked(&path).unwrap();
        let save_text = |old| save(&script, "js", old, "console.log(2)");
        save_text("console.log(1)").unwrap();
        fs::write(&path, "external").unwrap();
        assert_eq!(save_text("console.log(2)").unwrap_err(), "changed");
        assert_eq!(fs::read_to_string(&path).unwrap(), "external");
        fs::remove_file(&path).unwrap();
        assert_eq!(save_text("external").unwrap_err(), "missing");
        assert!(!path.exists());
        fs::remove_dir(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn neither_the_file_nor_its_folder_can_redirect_an_update() {
        use std::os::unix::fs::symlink;
        let dir = scratch("links");
        let folder = dir.join("original");
        fs::create_dir(&folder).unwrap();
        let path = folder.join("script.js");
        let other = dir.join("script.js");
        fs::write(&path, "same").unwrap();
        fs::write(&other, "same").unwrap();
        let script = picked(&path).unwrap();
        let attempt = || save(&script, "js", "same", "wrong");
        fs::remove_file(&path).unwrap();
        symlink(&other, &path).unwrap();
        assert!(picked(&path).is_none());
        assert_eq!(attempt().unwrap_err(), "unavailable");
        fs::remove_dir_all(&folder).unwrap();
        symlink(&dir, &folder).unwrap();
        assert_eq!(attempt().unwrap_err(), "unavailable");
        assert_eq!(fs::read_to_string(other).unwrap(), "same");
        fs::remove_dir_all(dir).unwrap();
    }
}
