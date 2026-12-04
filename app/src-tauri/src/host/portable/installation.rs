use std::path::Path;

#[cfg(windows)]
pub(super) fn is_installed(exe: &Path) -> bool {
    use winreg::RegKey;
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_64KEY};

    const UNINSTALL: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall";
    [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE]
        .into_iter()
        .any(|hive| {
            let key =
                RegKey::predef(hive).open_subkey_with_flags(UNINSTALL, KEY_READ | KEY_WOW64_64KEY);
            let Ok(key) = key else { return false };
            key.enum_keys()
                .filter_map(Result::ok)
                .filter(|name| is_tfstudio_registration(name))
                .filter_map(|name| {
                    key.open_subkey_with_flags(name, KEY_READ | KEY_WOW64_64KEY)
                        .ok()
                })
                .any(|registration| {
                    let (Ok(dir), Ok(name)) = (
                        registration.get_value::<String, _>("InstallLocation"),
                        registration.get_value::<String, _>("MainBinaryName"),
                    ) else {
                        return false;
                    };
                    registered_exe(exe, &dir, &name)
                })
        })
}

#[cfg(windows)]
fn is_tfstudio_registration(name: &str) -> bool {
    name.eq_ignore_ascii_case("TFStudio")
        || name.split_once('-').is_some_and(|(product, id)| {
            product.eq_ignore_ascii_case("TFStudio")
                && id.len() == 32
                && id.bytes().all(|byte| byte.is_ascii_hexdigit())
        })
}

#[cfg(windows)]
fn registered_exe(exe: &Path, dir: &str, name: &str) -> bool {
    let dir = Path::new(dir.trim_matches('"'));
    let name = Path::new(name);
    dir.is_absolute()
        && name.file_name() == Some(name.as_os_str())
        && super::same_folder(exe, &dir.join(name))
}

#[cfg(target_os = "linux")]
pub(super) fn is_installed(exe: &Path) -> bool {
    let system_binary = [Path::new("/usr/bin/tfstudio"), Path::new("/app/bin/tfstudio")].contains(&exe);
    let app_image = std::env::var_os("APPIMAGE").is_some()
        || std::env::var_os("APPDIR").is_some_and(|dir| exe.starts_with(dir));
    system_binary || app_image
}

#[cfg(not(any(windows, target_os = "linux")))]
pub(super) fn is_installed(_: &Path) -> bool {
    // Keep mutable files in the user's configuration directory on macOS.
    cfg!(target_os = "macos")
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn only_the_registered_binary_in_the_registered_directory_is_installed() {
        let dir = r#""C:\Apps\TFStudio""#;
        let exe = Path::new(r"C:\Apps\TFStudio\tf-app.exe");
        assert!(registered_exe(exe, dir, "tf-app.exe"));
        assert!(!registered_exe(exe, r"C:\Other", "tf-app.exe"));
        assert!(!registered_exe(exe, dir, "Portable.exe"));
        assert!(!registered_exe(exe, ".", "tf-app.exe"));
    }

    #[test]
    fn accepts_primary_and_alternate_installer_keys() {
        assert!(is_tfstudio_registration("TFStudio"));
        assert!(is_tfstudio_registration(
            "TFStudio-a123b456c789d012e345f6789012abcd"
        ));
        assert!(!is_tfstudio_registration("TFStudio-other"));
    }
}
