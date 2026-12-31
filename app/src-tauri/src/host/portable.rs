//! Installed applications keep their settings in the user's TFStudio configuration directory.
//! A Windows portable copy keeps its own settings and web view in `AppData` beside the executable,
//! with the per-user directory as a fallback on read-only media.

mod installation;

use std::io;
use std::path::{Component, Path, PathBuf};

/// The folder beside the exe that holds `settings.json` and the profile of the web view.
pub const APP_DATA_DIR: &str = "AppData";

/// The name of the settings file in the user data folder.
pub const SETTINGS_FILE: &str = "settings.json";

/// The environment variable that names another folder for `settings.json` and the profile.
pub const USER_DATA_VARIABLE: &str = "TFSTUDIO_USER_DATA_DIR";

/// The environment variable WebView2 reads for the folder of its profile.
pub const WEBVIEW_VARIABLE: &str = "WEBVIEW2_USER_DATA_FOLDER";

/// The current AppImage's root. An application launched by another AppImage
/// can inherit its APPDIR even when it runs outside that bundle.
#[cfg(target_os = "linux")]
pub(crate) fn appimage_dir(exe: &Path) -> Option<PathBuf> {
    let dir = PathBuf::from(std::env::var_os("APPDIR")?);
    exe.starts_with(dir.join("usr/bin")).then_some(dir)
}

/// The places of this run that belong to the installation, not to the user's data.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Places {
    /// True when this executable belongs to a platform installation.
    pub installed: bool,
    /// The folder the exe is in, which a data folder chosen below it is written relative to.
    pub exe_dir: PathBuf,
    /// The folder of `settings.json`, and of the profile unless another is named.
    pub user_data_dir: PathBuf,
    /// The folder of the web view's profile, which the app gives to WebView2 through the
    /// environment variable it reads, so that every window shares it.
    pub webview_dir: PathBuf,
    /// Whether the folder beside the exe could not be written, so the per-user folder is used.
    pub fell_back: bool,
}

impl Places {
    /// The places of this run: the folder of the exe, the environment, and the per-user folder.
    pub fn detect() -> io::Result<Self> {
        let exe = std::env::current_exe()?;
        let exe_dir = exe
            .parent()
            .ok_or_else(|| io::Error::other("Missing executable directory"))?;
        let installed = installation::is_installed(&exe);
        let named = std::env::var_os(USER_DATA_VARIABLE)
            .filter(|p| !p.is_empty())
            .map(PathBuf::from);
        let config = dirs::config_dir().map(|p| p.join("TFStudio"));
        let per_user = match config.or_else(|| named.clone()) {
            Some(dir) => dir,
            None if !installed => exe_dir.join(APP_DATA_DIR),
            None => {
                return Err(io::Error::other(
                    "Cannot locate the user's TFStudio configuration directory",
                ));
            }
        };
        Ok(locate(
            exe_dir,
            &per_user,
            installed,
            named,
            std::env::var_os(WEBVIEW_VARIABLE).map(PathBuf::from),
        ))
    }

    /// `settings.json`.
    pub fn settings_path(&self) -> PathBuf {
        self.user_data_dir.join(SETTINGS_FILE)
    }
}

/// Whether `dir` can be made and a file written in it and removed again.
fn writable(dir: &Path) -> bool {
    std::fs::create_dir_all(dir)
        .and_then(|()| super::paths::check_writable(dir))
        .is_ok()
}

fn locate(
    exe_dir: &Path,
    per_user: &Path,
    installed: bool,
    named_user_data: Option<PathBuf>,
    named_webview: Option<PathBuf>,
) -> Places {
    let (user_data_dir, fell_back) = match named_user_data {
        Some(dir) => (dir, false),
        None if installed => (per_user.to_owned(), false),
        None => {
            let beside = exe_dir.join(APP_DATA_DIR);
            if writable(&beside) {
                (beside, false)
            } else if writable(per_user) {
                (per_user.to_path_buf(), true)
            } else {
                (beside, false)
            }
        }
    };
    let webview_dir = named_webview.unwrap_or_else(|| user_data_dir.clone());
    Places {
        installed,
        exe_dir: exe_dir.to_path_buf(),
        user_data_dir,
        webview_dir,
        fell_back,
    }
}

/// `path` as an absolute path with `.` and `..` folded away and no trailing separator, without
/// touching the file system.
pub fn normalize(path: &Path) -> PathBuf {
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

/// The comparison key of a folder: normalized, and lower case on Windows, whose file systems ignore
/// case.
fn key(path: &Path) -> PathBuf {
    let normal = normalize(path);
    if cfg!(windows) {
        PathBuf::from(normal.to_string_lossy().to_lowercase())
    } else {
        normal
    }
}

/// Whether two paths name the same folder: a trailing separator or a `..` does not matter, nor
/// does case on Windows.
pub fn same_folder(a: &Path, b: &Path) -> bool {
    key(a) == key(b)
}

/// `chosen` as a folder: a relative choice is relative to the exe's folder, where the portable
/// build keeps a data folder it was told to put below itself.
pub fn resolve_chosen(exe_dir: &Path, chosen: &Path) -> PathBuf {
    normalize(&exe_dir.join(chosen))
}

/// How a data folder is written into settings: the path relative to the exe's folder when the
/// folder is below it, so that the folder and the exe can be moved together, otherwise as it is.
pub fn as_recorded(exe_dir: &Path, root: &Path) -> String {
    let same_name = |a: Component, b: Component| {
        let (a, b) = (a.as_os_str().to_string_lossy(), b.as_os_str().to_string_lossy());
        if cfg!(windows) { a.to_lowercase() == b.to_lowercase() } else { a == b }
    };
    let (base, target) = (normalize(exe_dir), normalize(root));
    let (mut outer, mut inner) = (base.components(), target.components());
    loop {
        match (outer.next(), inner.next()) {
            (Some(a), Some(b)) if same_name(a, b) => {}
            (None, Some(first)) => {
                let rest: PathBuf = std::iter::once(first).chain(inner).collect();
                return rest.to_string_lossy().into_owned();
            }
            _ => return root.to_string_lossy().into_owned(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("tf-portable-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_copy_of_the_exe_keeps_its_settings_and_profile_in_a_folder_beside_itself() {
        let root = scratch("beside");
        let (exe_dir, per_user) = (root.join("stick"), root.join("per-user"));
        std::fs::create_dir_all(&exe_dir).unwrap();
        let places = locate(&exe_dir, &per_user, false, None, None);
        assert_eq!(places.user_data_dir, exe_dir.join("AppData"));
        assert_eq!(places.webview_dir, exe_dir.join("AppData"));
        assert_eq!(places.settings_path(), exe_dir.join("AppData").join("settings.json"));
        assert!(!places.fell_back);
        assert!(exe_dir.join("AppData").is_dir());
        assert!(!per_user.exists(), "nothing is written to the per-user folder");
        assert!(!exe_dir.join("AppData/.write-test").exists(), "the probe is taken away");
        // Another copy, in another folder, has a folder of its own.
        let other = root.join("other");
        std::fs::create_dir_all(&other).unwrap();
        assert_ne!(locate(&other, &per_user, false, None, None).user_data_dir, places.user_data_dir);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn an_installed_app_uses_the_existing_per_user_profile_even_if_its_binary_directory_is_writable()
     {
        let root = scratch("installed");
        let exe_dir = root.join("Programs/TFStudio");
        let per_user = root.join("user/TFStudio");
        std::fs::create_dir_all(&exe_dir).unwrap();
        std::fs::create_dir_all(&per_user).unwrap();
        let legacy = br#"{"folders":{"root":"custom"},"theme":"Charcoal"}"#;
        std::fs::write(per_user.join(SETTINGS_FILE), legacy).unwrap();
        let places = locate(&exe_dir, &per_user, true, None, None);
        assert_eq!(places.user_data_dir, per_user);
        assert_eq!(std::fs::read(places.settings_path()).unwrap(), legacy);
        assert!(!exe_dir.join(APP_DATA_DIR).exists());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn checking_the_profile_folder_keeps_a_preexisting_probe_name() {
        let root = scratch("user-file");
        let file = root.join(".write-test");
        std::fs::write(&file, b"user settings").unwrap();
        assert!(writable(&root));
        assert_eq!(std::fs::read(file).unwrap(), b"user settings");
        assert_eq!(std::fs::read_dir(&root).unwrap().count(), 1);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn an_exe_folder_that_cannot_be_written_falls_back_to_the_per_user_folder() {
        let root = scratch("fallback");
        // A file where the folder should be: nothing can be made below it.
        let exe_dir = root.join("locked");
        std::fs::write(&exe_dir, "not a folder").unwrap();
        let per_user = root.join("per-user").join("TFStudio");
        let places = locate(&exe_dir, &per_user, false, None, None);
        assert!(places.fell_back);
        assert_eq!(places.user_data_dir, per_user);
        assert_eq!(places.webview_dir, per_user);
        assert!(per_user.is_dir());
        // With no better place the folder beside the exe stays.
        let nowhere = root.join("nowhere");
        std::fs::write(&nowhere, "x").unwrap();
        let places = locate(&exe_dir, &nowhere.join("deeper"), false, None, None);
        assert!(!places.fell_back);
        assert_eq!(places.user_data_dir, exe_dir.join("AppData"));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_folder_named_by_the_environment_is_taken_as_it_is() {
        let root = scratch("named");
        let (exe_dir, per_user) = (root.join("exe"), root.join("per-user"));
        let (user, webview) = (root.join("check-user"), root.join("check-webview"));
        let places = locate(&exe_dir, &per_user, false, Some(user.clone()), None);
        assert_eq!((places.user_data_dir.clone(), places.webview_dir.clone()), (user.clone(), user.clone()));
        assert!(!exe_dir.exists() && !per_user.exists(), "no probe where the environment decides");
        let places = locate(&exe_dir, &per_user, false, Some(user.clone()), Some(webview.clone()));
        assert_eq!((places.user_data_dir, places.webview_dir), (user, webview.clone()));
        let places = locate(&exe_dir, &per_user, false, None, Some(webview.clone()));
        assert_eq!(places.user_data_dir, exe_dir.join("AppData"));
        assert_eq!(places.webview_dir, webview);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_relative_data_folder_is_relative_to_the_exe_and_a_folder_below_it_is_recorded_so() {
        let exe_dir = normalize(&std::env::temp_dir().join("tf-portable-rel").join("exe"));
        assert_eq!(resolve_chosen(&exe_dir, Path::new("Data")), exe_dir.join("Data"));
        assert_eq!(resolve_chosen(&exe_dir, Path::new("Data/../Other")), exe_dir.join("Other"));
        let elsewhere = normalize(&std::env::temp_dir().join("tf-portable-rel").join("elsewhere"));
        assert_eq!(resolve_chosen(&exe_dir, &elsewhere), elsewhere, "an absolute choice stays");

        let below = exe_dir.join("Data").join("Sub");
        assert_eq!(PathBuf::from(as_recorded(&exe_dir, &below)), PathBuf::from("Data").join("Sub"));
        assert_eq!(as_recorded(&exe_dir, &elsewhere), elsewhere.to_string_lossy());
        assert_eq!(as_recorded(&exe_dir, &exe_dir), exe_dir.to_string_lossy(), "the exe's own folder is not relative to itself");
        // A sibling whose name starts with the exe folder's is not below it.
        let sibling = PathBuf::from(format!("{}-two", exe_dir.display())).join("Data");
        assert_eq!(as_recorded(&exe_dir, &sibling), sibling.to_string_lossy());
    }

    #[test]
    fn folders_are_compared_as_the_platform_compares_them() {
        let dir = std::env::temp_dir().join("tf-same-folder");
        assert!(same_folder(&dir, &dir.join("x").join("..")));
        assert!(same_folder(&dir, &dir.join("")));
        assert!(!same_folder(&dir, &dir.join("x")));
        if cfg!(windows) {
            assert!(same_folder(&dir, Path::new(&dir.to_string_lossy().to_uppercase())));
        }
    }
}
