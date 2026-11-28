use super::{UserPaths, data_dir_override, folder_error, probe_usable, resolve_chosen, same_folder};
use crate::host::settings;
use serde_json::{Value, json};
use std::io;
use std::path::{Component, Path, PathBuf};

/// A Linux profile without an XDG Documents entry uses the Documents folder under the home directory.
pub(crate) fn documents_dir() -> io::Result<PathBuf> {
    if let Some(documents) = dirs::document_dir().or_else(|| dirs::home_dir().map(|home| home.join("Documents"))) {
        return Ok(documents);
    }
    // An explicit data root can also serve a run without a system Documents folder.
    if let Some(root) = data_dir_override() {
        return std::path::absolute(root);
    }
    Err(io::Error::new(
        io::ErrorKind::NotFound,
        "Cannot locate the user's Documents or home folder",
    ))
}

/// Documents can be redirected without moving the projects on disk.
pub(super) fn previous_root<'a>(settings: Option<&'a Value>, default: &Path, documents: &Path) -> Option<&'a str> {
    let settings = settings?;
    let old_documents = Path::new(settings.get("lastDocuments")?.as_str()?);
    let last = settings.get("lastDataFolder")?.as_str()?;
    let old_root = Path::new(last);
    if !old_root.is_absolute() || same_folder(old_documents, documents) || same_folder(old_root, default) {
        return None;
    }
    has_data_folders(old_root).then_some(last)
}

fn has_data_folders(dir: &Path) -> bool {
    dir.join("Projects").is_dir() && dir.join("Materials").is_dir()
}

/// An installed app can change executable directories while keeping the same profile and data.
/// The old absolute path must end in the exact relative folder saved by the application.
pub(super) fn installed_choice<'a>(
    settings: &'a Value,
    chosen: &str,
    exe_dir: &Path,
    default: &Path,
) -> Option<&'a str> {
    let relative = Path::new(chosen);
    if !relative.components().all(|part| matches!(part, Component::Normal(_))) {
        return None;
    }
    let last = settings.get("lastDataFolder")?.as_str()?;
    let old = Path::new(last);
    let old_exe = old.ancestors().nth(relative.components().count())?;
    if !old.is_absolute() || !same_folder(&old_exe.join(relative), old) {
        return None;
    }
    let current = resolve_chosen(exe_dir, relative);
    let used_old_default = settings["lastDocuments"]
        .as_str()
        .is_some_and(|docs| same_folder(old, &Path::new(docs).join("TFStudio")));
    if same_folder(old, &current) || same_folder(old, default) || used_old_default {
        return None;
    }
    // If the old drive is offline and no tree was moved to the new location, keep the recorded
    // choice so a temporary fallback to Documents does not lose it on the next launch.
    let disconnected = old.metadata().is_err() && !has_data_folders(&current);
    (has_data_folders(old) || disconnected).then_some(last)
}

fn prepare_default(root: &Path) -> Result<(), (&'static str, String)> {
    // On Windows recursive mkdir can report AlreadyExists for a file anywhere
    // in the path. Looking up the requested folder distinguishes those cases.
    if let Err(error) = std::fs::create_dir_all(root)
        && error.kind() != io::ErrorKind::AlreadyExists
    {
        return Err(folder_error(&error));
    }
    probe_usable(root)
}

impl UserPaths {
    /// Opens the project's data folders and records which ones were available for the next launch.
    pub(crate) fn for_desktop(settings_path: PathBuf, documents: &Path, exe_dir: &Path, installed: bool) -> Self {
        let read = settings::load_settings(&settings_path);
        let seen = read
            .get("settings")
            .filter(|s| s.is_object() && read["success"] == true);
        let mut paths = Self::resolve(settings_path, documents, exe_dir, seen, installed);
        let usable = paths.prepare_folders(seen);
        if data_dir_override().is_none()
            && let Some(settings) = seen
            && let Err(error) = paths.record_startup(settings, documents, usable)
        {
            eprintln!("TFStudio could not record the data folder: {error}");
        }
        paths
    }

    fn prepare_folders(&mut self, settings: Option<&Value>) -> bool {
        if self.root == self.default_root {
            let last = settings.and_then(|s| s.get("lastDataFolder")).and_then(Value::as_str);
            let was_gone = self.configured_root.is_none()
                && last.is_some_and(|dir| same_folder(Path::new(dir), &self.root))
                && !self.root.is_dir();
            if let Err((cause, reason)) = prepare_default(&self.root) {
                self.notices.push(json!({
                    "code": "defaultUnusable", "folder": self.root, "cause": cause, "reason": reason,
                }));
                return false;
            }
            if was_gone {
                self.notices
                    .push(json!({ "code": "createdEmpty", "folder": self.root }));
            }
        }
        self.ensure_all();
        true
    }

    fn record_startup(&self, seen: &Value, documents: &Path, usable: bool) -> Result<(), String> {
        settings::update_settings(&self.settings_path, |current| {
            // A different process may have selected a folder since startup read the file.
            if ["folders", "lastDocuments", "lastDataFolder"]
                .iter()
                .any(|key| current.get(*key) != seen.get(*key))
            {
                return;
            }
            if let Some(chosen) = &self.configured_root
                && seen["folders"]["root"].as_str() != Some(chosen)
            {
                let Some(folders) = current.entry("folders").or_insert_with(|| json!({})).as_object_mut() else {
                    return;
                };
                folders.insert("root".into(), json!(chosen));
            }
            current.insert("lastDocuments".into(), json!(documents));
            if usable {
                current.insert("lastDataFolder".into(), json!(self.root));
            }
        })
    }
}

#[cfg(test)]
mod tests;
