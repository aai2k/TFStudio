//! The `app_info` command: what the UI shows about the running build.

use serde::Serialize;
use ts_rs::TS;

/// Name and version of the running app, shown in the status bar.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct AppInfo {
    pub name: String,
    pub version: String,
}

impl AppInfo {
    fn current() -> Self {
        Self {
            name: "TFStudio".to_owned(),
            version: env!("CARGO_PKG_VERSION").to_owned(),
        }
    }
}

#[tauri::command]
pub fn app_info() -> AppInfo {
    AppInfo::current()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reports_the_cargo_package_version() {
        let info = app_info();
        assert_eq!(info.name, "TFStudio");
        assert_eq!(info.version, env!("CARGO_PKG_VERSION"));
    }
}