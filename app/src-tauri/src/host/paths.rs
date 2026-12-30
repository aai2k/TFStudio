//! Where user data lives, and how names from the UI become paths under it (`main/paths.js`
//! and `main/userPaths.js` of the JavaScript app).
//!
//! One data folder, `Documents\TFStudio` unless Settings names another, holds all user files.
//! A folder chosen below the exe's own is written into settings relative to it, and a
//! relative choice is read relative to the exe, so a copy of the exe and its data folder can be
//! moved together. `settings.json`, which belongs to one copy of the exe, is in the folder
//! `host::portable` finds for it.

use super::portable::{as_recorded, resolve_chosen, same_folder};
use ring::rand::{SecureRandom, SystemRandom};
use serde_json::Value;
use std::fs::File;
use std::io::{self, Write};
use std::path::{Component, Path, PathBuf};

mod startup;
pub(crate) use startup::documents_dir;

/// The subfolders of the data folder as (key the UI uses, name on disk).
pub const SUBFOLDERS: [(&str, &str); 10] = [
    ("projects", "Projects"),
    ("materials", "Materials"),
    ("coatings", "Coatings"),
    ("scripts", "Scripts"),
    ("meritFunctions", "MeritFunctions"),
    ("qualifiers", "Qualifiers"),
    ("integrals", "IntegralPresets"),
    ("reportPresets", "ReportPresets"),
    ("branding", "Branding"),
    ("preferences", "Preferences"),
];

/// The environment variable that names another data folder than `Documents\TFStudio`.
pub const DATA_DIR_VARIABLE: &str = "TFSTUDIO_DATA_DIR";

fn data_dir_override() -> Option<PathBuf> {
    std::env::var_os(DATA_DIR_VARIABLE).filter(|path| !path.is_empty()).map(PathBuf::from)
}

/// The places of this run: the settings file and the data folder.
#[derive(Debug, Clone)]
pub struct UserPaths {
    /// `settings.json`.
    pub settings_path: PathBuf,
    /// `DocumentsTFStudio`, the data folder when none is chosen.
    pub default_root: PathBuf,
    /// The data folder this run uses.
    pub root: PathBuf,
    /// The folder settings.json names as the chosen one, if any.
    pub configured_root: Option<String>,
    /// The folder the user chose when it cannot be used and `root` is the default instead.
    pub rejected: Option<Rejected>,
    /// The folder of the exe, which a chosen folder below it is recorded relative to.
    exe_dir: PathBuf,
    /// What startup found that the user is told, until [`UserPaths::take_notices`] hands it over.
    notices: Vec<Value>,
}

/// A chosen data folder that cannot be used, and why: `code` names the cause the interface words
/// (notFound, notFolder, accessDenied, readOnly, other) and `reason` is its short form.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Rejected {
    pub configured: String,
    pub code: String,
    pub reason: String,
}

impl UserPaths {
    /// Reads the chosen data folder from `settings` (the `folders.root` of settings.json), a
    /// relative one being relative to `exe_dir`. A chosen folder that is not there or cannot be
    /// written to is passed over for this run and kept in settings, so the next start with the
    /// drive back uses it again.
    pub fn resolve(
        settings_path: PathBuf, documents_dir: &Path, exe_dir: &Path, settings: Option<&Value>, installed: bool,
    ) -> Self {
        let data_override = data_dir_override();
        let default_root = data_override.clone().unwrap_or_else(|| documents_dir.join("TFStudio"));
        let chosen = settings
            .and_then(|s| s.get("folders"))
            .and_then(|f| f.get("root"))
            .and_then(Value::as_str)
            .filter(|root| !root.is_empty())
            .filter(|root| !same_folder(&resolve_chosen(exe_dir, Path::new(root)), &default_root));
        let retained = if chosen.is_none() && data_override.is_none() {
            startup::previous_root(settings, &default_root, documents_dir)
        } else {
            None
        };
        let relocated = match (settings, chosen) {
            (Some(settings), Some(root)) if installed && data_override.is_none() => {
                startup::installed_choice(settings, root, exe_dir, &default_root)
            }
            _ => None,
        };
        let configured = relocated.or(chosen).or(retained);
        let configured_root = configured.map(str::to_owned);
        let mut notices = Vec::new();
        let (root, rejected) = match configured {
            Some(configured) => {
                let root = resolve_chosen(exe_dir, Path::new(configured));
                match probe_usable(&root) {
                    Ok(()) => {
                        if retained.is_some() {
                            notices.push(serde_json::json!({
                                "code": "documentsMoved", "documents": documents_dir, "folder": root,
                            }));
                        }
                        (root, None)
                    }
                    Err((code, reason)) => {
                        // The notice names the folder as it was looked for, which for a relative
                        // choice is the place below the exe.
                        let folder = root.to_string_lossy().into_owned();
                        let active = default_root.to_string_lossy().into_owned();
                        notices.push(if code == "notFound" {
                            serde_json::json!({ "code": "notFound", "folder": folder, "active": active })
                        } else {
                            serde_json::json!({
                                "code": "unusable", "folder": folder, "cause": code, "reason": reason, "active": active,
                            })
                        });
                        let rejected = Rejected { configured: configured.to_owned(), code: code.to_owned(), reason };
                        (default_root.clone(), Some(rejected))
                    }
                }
            }
            None => (default_root.clone(), None),
        };
        Self { settings_path, default_root, root, configured_root, rejected, exe_dir: exe_dir.to_path_buf(), notices }
    }

    /// The subfolder `key` names, as the UI names them.
    pub fn get(&self, key: &str) -> Option<PathBuf> {
        SUBFOLDERS.iter().find(|(k, _)| *k == key).map(|(_, dir)| self.root.join(dir))
    }

    /// The Projects folder.
    pub fn projects_dir(&self) -> PathBuf {
        self.root.join("Projects")
    }

    /// What Settings shows of the data folder: where it is, what the default is, what is chosen,
    /// why a chosen folder is not used, and the subfolders with whether each exists (`list`).
    pub fn list(&self) -> Value {
        let subfolders: Vec<Value> = SUBFOLDERS
            .iter()
            .map(|(key, dir)| {
                let path = self.root.join(dir);
                serde_json::json!({ "key": key, "path": path.to_string_lossy(), "exists": path.is_dir() })
            })
            .collect();
        serde_json::json!({
            "root": self.root.to_string_lossy(),
            "defaultRoot": self.default_root.to_string_lossy(),
            "configuredRoot": self.configured_root,
            "overridden": self.configured_root.is_some(),
            "rejected": self.rejected.as_ref().map(|r| {
                serde_json::json!({ "configured": r.configured, "code": r.code, "reason": r.reason })
            }),
            "subfolders": subfolders,
        })
    }

    /// What startup found that the user is told, given once.
    pub fn take_notices(&mut self) -> Vec<Value> {
        std::mem::take(&mut self.notices)
    }

    /// The data folder is now `root`: the folder in use, and the chosen one unless it is the
    /// default, with nothing rejected. A folder below the exe's is the chosen one as a path
    /// relative to the exe.
    pub fn apply_root(&mut self, root: PathBuf) {
        self.configured_root = (!same_folder(&root, &self.default_root)).then(|| as_recorded(&self.exe_dir, &root));
        self.root = root;
        self.rejected = None;
    }

    /// Gives up a chosen folder that could not be used.
    pub fn clear_override(&mut self) {
        self.configured_root = None;
        self.rejected = None;
    }

    /// The `folders` block of settings.json: the chosen folder, or nothing for the default.
    pub fn to_settings(&self) -> Value {
        match &self.configured_root {
            Some(root) => serde_json::json!({ "root": root }),
            None => serde_json::json!({}),
        }
    }

    /// Makes the subfolders under the data folder when they are missing.
    pub fn ensure_all(&self) {
        for (_, dir) in SUBFOLDERS {
            let _ = std::fs::create_dir_all(self.root.join(dir));
        }
    }
}

/// Why `dir` cannot be the data folder, as the cause the interface words and its short form, or
/// `Ok` when it exists and a file can be written in it.
fn probe_usable(dir: &Path) -> Result<(), (&'static str, String)> {
    match std::fs::metadata(dir) {
        Ok(meta) if !meta.is_dir() => return Err(("notFolder", "not a folder".to_owned())),
        Ok(_) => {}
        Err(error) => return Err(folder_error(&error)),
    }
    check_writable(dir).map_err(|error| folder_error(&error))
}

pub(super) fn folder_error(error: &io::Error) -> (&'static str, String) {
    match error.kind() {
        io::ErrorKind::NotFound | io::ErrorKind::NotADirectory => ("notFound", "not found".to_owned()),
        io::ErrorKind::PermissionDenied => ("accessDenied", "access denied".to_owned()),
        io::ErrorKind::ReadOnlyFilesystem => ("readOnly", "read-only".to_owned()),
        _ => ("other", error.raw_os_error().map_or_else(|| "error".to_owned(), |c| c.to_string())),
    }
}

/// Verifies file creation, writing and removal without opening any existing directory entry.
pub(super) fn check_writable(dir: &Path) -> io::Result<()> {
    let (probe, mut file) = temporary_file_in(dir, None)?;
    let written = file.write_all(b"test");
    drop(file);
    written.and(std::fs::remove_file(probe))
}

/// A single file name component: the characters Windows does not allow in one are replaced
/// (`safeName`).
pub fn safe_name(name: &str) -> String {
    name.chars()
        .map(|c| if "<>:\"/\\|?*".contains(c) { '_' } else { c })
        .collect()
}

/// The sanitized segments of a project folder id ('Archive/2026/Q3'). Only '/' separates, and
/// '.' and '..' are refused rather than dropped, since dropping them would retarget the call
/// at a folder the caller never named (`safeSegments`).
pub fn safe_segments(folder_id: &str) -> Result<Vec<String>, String> {
    let parts: Vec<&str> = folder_id.split('/').filter(|p| !p.is_empty()).collect();
    if parts.is_empty() || parts.contains(&".") || parts.contains(&"..") {
        return Err("Invalid path".to_owned());
    }
    Ok(parts.into_iter().map(safe_name).collect())
}

/// `base` joined with `parts`, refusing a result outside `base` (`safeFilePath`).
pub fn safe_file_path(base: &Path, parts: &[String]) -> Result<PathBuf, String> {
    let mut resolved = normalize(base);
    for part in parts {
        resolved = normalize(&resolved.join(part));
    }
    let base = normalize(base);
    if resolved.starts_with(&base) {
        Ok(resolved)
    } else {
        Err("Invalid path".to_owned())
    }
}

/// `path` with `.` and `..` folded away, without touching the file system.
fn normalize(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for component in path.components() {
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

/// Windows keeps CON, PRN, AUX, NUL, COM1-9 and LPT1-9, with any extension, for devices.
pub fn is_windows_device_name(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or(name).to_ascii_lowercase();
    let device = ["con", "prn", "aux", "nul"].contains(&stem.as_str())
        || (stem.len() == 4
            && (stem.starts_with("com") || stem.starts_with("lpt"))
            && stem.as_bytes()[3].is_ascii_digit()
            && stem.as_bytes()[3] != b'0');
    // `con.txt` is a device and `con-x` is not, which the stem split already tells.
    device && (name.len() == stem.len() || name.as_bytes().get(stem.len()) == Some(&b'.'))
}

/// A folder name Windows cannot open: a device name, or one ending in a dot or a space.
pub fn windows_refuses_folder_name(name: &str) -> bool {
    is_windows_device_name(name) || name.ends_with('.') || name.ends_with(' ')
}

/// Writes `data` to `path` through a sibling temporary file renamed into place, so a crash
/// never leaves a truncated file. A link is written through: the file it points at takes the
/// new content and the link stays a link.
pub fn write_file_atomic(path: &Path, data: &[u8]) -> std::io::Result<()> {
    let target = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    replace_entry_atomic(&target, data)
}

/// Replace the named directory entry itself without following a link at the destination.
pub(crate) fn replace_entry_atomic(target: &Path, data: &[u8]) -> io::Result<()> {
    let (tmp, mut file) = temporary_sibling(target)?;
    let written = write_replacement(target, &mut file, data);
    drop(file);
    let result = written.and_then(|()| std::fs::rename(&tmp, target));
    if result.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    result
}

// Set permissions before writing any data. A private script must stay private,
// and an executable script must still be runnable after an atomic save.
fn write_replacement(_target: &Path, file: &mut File, data: &[u8]) -> io::Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        match _target.symlink_metadata() {
            Ok(meta) if meta.is_file() => {
                let mode = meta.permissions().mode() & 0o777;
                file.set_permissions(std::fs::Permissions::from_mode(mode))?;
            }
            Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error),
            _ => {}
        }
    }
    file.write_all(data)
}

pub(crate) fn temporary_sibling(target: &Path) -> io::Result<(PathBuf, File)> {
    temporary_file_in(target.parent().unwrap_or_else(|| Path::new("")), target.file_name())
}

fn temporary_file_in(dir: &Path, exclude: Option<&std::ffi::OsStr>) -> io::Result<(PathBuf, File)> {
    let rng = SystemRandom::new();
    loop {
        let mut nonce = [0; 16];
        rng.fill(&mut nonce)
            .map_err(|_| io::Error::other("could not name the temporary file"))?;
        let name = format!(".tfstudio-{}.tmp", hex::encode(nonce));
        if exclude.is_some_and(|target| target.eq_ignore_ascii_case(&name)) {
            continue;
        }
        let path = dir.join(name);
        match File::create_new(&path) {
            Ok(file) => return Ok((path, file)),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error),
        }
    }
}

/// The modification time of `path` in milliseconds since the epoch, or `None` when it cannot
/// be read (`mtimeMs`).
pub fn mtime_ms(path: &Path) -> Option<f64> {
    let modified = std::fs::metadata(path).ok()?.modified().ok()?;
    Some(milliseconds_since_epoch(modified))
}

fn milliseconds_since_epoch(time: std::time::SystemTime) -> f64 {
    let nanos = match time.duration_since(std::time::UNIX_EPOCH) {
        Ok(d) => d.as_nanos() as i128,
        Err(e) => -(e.duration().as_nanos() as i128),
    };
    // Electron's fs.stat().mtimeMs rounds whole seconds and fractional milliseconds separately.
    // The stored AGF source timestamp is compared for equality when deciding to refresh.
    nanos.div_euclid(1_000_000_000) as f64 * 1000.0
        + nanos.rem_euclid(1_000_000_000) as f64 / 1_000_000.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_times_match_the_electron_catalog_source_stamp() {
        use std::time::{Duration, UNIX_EPOCH};
        let opal = UNIX_EPOCH + Duration::new(1_687_515_334, 421_280_900);
        assert_eq!(milliseconds_since_epoch(opal), 1_687_515_334_421.281);
        assert_ne!(milliseconds_since_epoch(opal + Duration::from_millis(1)), milliseconds_since_epoch(opal));
        assert_eq!(milliseconds_since_epoch(UNIX_EPOCH - Duration::from_millis(32)), -32.0);
    }

    #[test]
    fn a_data_folder_probe_preserves_existing_files_and_their_links() {
        let root = std::env::temp_dir().join(format!("tf-data-probe-{}", std::process::id()));
        std::fs::create_dir(&root).unwrap();
        let source = root.join("original");
        let alias = root.join(".tfstudio-write-test");
        std::fs::write(&source, b"user measurements").unwrap();
        std::fs::hard_link(&source, &alias).unwrap();
        probe_usable(&root).unwrap();
        assert_eq!(std::fs::read(&alias).unwrap(), b"user measurements");
        assert_eq!(std::fs::read(&source).unwrap(), b"user measurements");
        assert_eq!(std::fs::read_dir(&root).unwrap().count(), 2);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn concurrent_saves_use_independent_temporary_files() {
        let folder = std::env::temp_dir().join(format!("tf-atomic-{}", std::process::id()));
        std::fs::create_dir(&folder).unwrap();
        let path = folder.join("script.py");
        std::fs::write(&path, b"# original").unwrap();
        let start = std::sync::Barrier::new(8);
        std::thread::scope(|scope| {
            let writers: Vec<_> = (1..=8)
                .map(|index| {
                    let (path, start) = (&path, &start);
                    scope.spawn(move || {
                        let data = vec![index; usize::from(index) * 16_384];
                        start.wait();
                        write_file_atomic(path, &data)
                    })
                })
                .collect();
            for writer in writers {
                writer.join().unwrap().unwrap();
            }
        });
        let saved = std::fs::read(&path).unwrap();
        assert_eq!(saved.len(), usize::from(saved[0]) * 16_384);
        assert!(saved.iter().all(|&byte| byte == saved[0]));
        assert_eq!(std::fs::read_dir(&folder).unwrap().count(), 1);
        std::fs::remove_file(path).unwrap();
        std::fs::remove_dir(folder).unwrap();
    }

    #[test]
    fn a_chosen_folder_that_is_not_there_is_passed_over_and_listed_as_rejected() {
        let documents = std::env::temp_dir().join(format!("tf-paths-{}", std::process::id()));
        let settings = serde_json::json!({ "folders": { "root": documents.join("gone").to_string_lossy() } });
        let mut paths = UserPaths::resolve(documents.join("settings.json"), &documents, &documents.join("exe"), Some(&settings), false);
        assert_eq!(paths.root, documents.join("TFStudio"));
        let notices = paths.take_notices();
        assert_eq!(notices.len(), 1);
        assert_eq!(notices[0]["code"], "notFound");
        assert_eq!(notices[0]["active"], documents.join("TFStudio").to_string_lossy().as_ref());
        assert!(paths.take_notices().is_empty(), "a notice is given once");
        let listing = paths.list();
        assert_eq!(listing["overridden"], true);
        assert_eq!(listing["rejected"]["code"], "notFound");
        assert_eq!(listing["rejected"]["reason"], "not found");
        assert_eq!(
            listing["subfolders"].as_array().unwrap().len(),
            SUBFOLDERS.len()
        );
        assert_eq!(listing["subfolders"][0]["key"], "projects");
        let plain = UserPaths::resolve(documents.join("settings.json"), &documents, &documents.join("exe"), None, false).list();
        assert_eq!(plain["overridden"], false);
        assert!(plain["rejected"].is_null());
    }

    #[test]
    fn a_folder_that_is_a_file_is_unusable_and_a_move_switches_the_root_and_the_settings_block() {
        let documents = std::env::temp_dir().join(format!("tf-paths-file-{}", std::process::id()));
        std::fs::create_dir_all(&documents).unwrap();
        let file = documents.join("a file");
        std::fs::write(&file, "x").unwrap();
        let settings = serde_json::json!({ "folders": { "root": file.to_string_lossy() } });
        let mut paths = UserPaths::resolve(documents.join("settings.json"), &documents, &documents.join("exe"), Some(&settings), false);
        assert_eq!(paths.rejected.as_ref().unwrap().code, "notFolder");
        assert_eq!(paths.take_notices()[0]["cause"], "notFolder");
        let elsewhere = documents.join("Data");
        paths.apply_root(elsewhere.clone());
        assert_eq!(paths.root, elsewhere);
        assert!(paths.rejected.is_none());
        assert_eq!(paths.to_settings()["root"], elsewhere.to_string_lossy().as_ref());
        paths.apply_root(documents.join("TFStudio"));
        assert_eq!(paths.to_settings(), serde_json::json!({}));
        assert_eq!(paths.list()["overridden"], false);
        std::fs::remove_dir_all(documents).unwrap();
    }

    #[test]
    fn a_data_folder_below_the_exe_is_read_and_recorded_relative_to_it() {
        let base = std::env::temp_dir().join(format!("tf-paths-rel-{}", std::process::id()));
        let (documents, exe) = (base.join("Documents"), base.join("stick"));
        std::fs::create_dir_all(&documents).unwrap();
        std::fs::create_dir_all(exe.join("Data")).unwrap();
        let settings_file = exe.join("AppData").join("settings.json");

        let chosen = serde_json::json!({ "folders": { "root": "Data" } });
        let mut paths = UserPaths::resolve(settings_file.clone(), &documents, &exe, Some(&chosen), false);
        assert_eq!(paths.root, exe.join("Data"));
        assert!(paths.rejected.is_none());
        assert_eq!(paths.list()["configuredRoot"], "Data");
        assert_eq!(paths.to_settings()["root"], "Data");

        // A move below the exe is written relative, one elsewhere as it is.
        paths.apply_root(exe.join("Data").join("Two"));
        assert_eq!(PathBuf::from(paths.configured_root.clone().unwrap()), PathBuf::from("Data").join("Two"));
        paths.apply_root(documents.join("Elsewhere"));
        assert_eq!(paths.configured_root, Some(documents.join("Elsewhere").to_string_lossy().into_owned()));
        paths.apply_root(documents.join("TFStudio"));
        assert_eq!(paths.configured_root, None, "the default is no choice");

        // A relative folder that is not there is passed over and reported where it was looked for.
        let missing = serde_json::json!({ "folders": { "root": "Gone" } });
        let mut paths = UserPaths::resolve(settings_file.clone(), &documents, &exe, Some(&missing), false);
        assert_eq!(paths.root, documents.join("TFStudio"));
        assert_eq!(paths.rejected.as_ref().unwrap().configured, "Gone");
        assert_eq!(paths.take_notices()[0]["folder"], exe.join("Gone").to_string_lossy().as_ref());

        // The default folder named in another spelling is still the default.
        let spelled = serde_json::json!({ "folders": { "root": "../Documents/TFStudio" } });
        let paths = UserPaths::resolve(settings_file, &documents, &exe, Some(&spelled), false);
        assert_eq!(paths.configured_root, None);
        assert!(paths.rejected.is_none());
        std::fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn names_lose_the_characters_windows_refuses() {
        assert_eq!(safe_name("a/b:c*d?"), "a_b_c_d_");
        assert_eq!(safe_name("AR 400-700"), "AR 400-700");
    }

    #[test]
    fn folder_ids_split_on_slash_only_and_refuse_dots() {
        assert_eq!(safe_segments("Archive/2026/Q3").unwrap(), ["Archive", "2026", "Q3"]);
        assert_eq!(safe_segments("b\\c").unwrap(), ["b_c"]);
        assert!(safe_segments("").is_err());
        assert!(safe_segments("a/../b").is_err());
        assert!(safe_segments("./a").is_err());
    }

    #[test]
    fn a_path_cannot_leave_its_base() {
        let base = Path::new("C:/data/Projects");
        let ok = safe_file_path(base, &["Archive".to_owned(), "a.tfs".to_owned()]).unwrap();
        assert!(ok.ends_with("Archive/a.tfs") || ok.ends_with("Archive\\a.tfs"));
        assert!(safe_file_path(base, &["..".to_owned(), "x".to_owned()]).is_err());
    }

    #[test]
    fn device_names_are_told_with_and_without_an_extension() {
        for name in ["CON", "con.txt", "Nul", "COM1", "lpt9.tfs", "aux"] {
            assert!(is_windows_device_name(name), "{name}");
        }
        for name in ["console", "COM0", "com10", "con-x", "My Designs"] {
            assert!(!is_windows_device_name(name), "{name}");
        }
        assert!(windows_refuses_folder_name("name."));
        assert!(windows_refuses_folder_name("name "));
        assert!(!windows_refuses_folder_name("name"));
    }
}
