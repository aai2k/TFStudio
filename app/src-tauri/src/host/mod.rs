//! What the JavaScript app's main process does for the window and the UI has no business
//! doing: the data folder, settings, and the project tree on disk. Nothing here touches
//! Tauri, so it is tested on its own; `commands/host.rs` exposes it.

pub mod catalogs;
#[cfg(test)]
#[path = "../../build/compression.rs"]
mod compression;
pub mod data_folder;
pub mod design_file;
pub mod design_import;
pub mod instance;
pub mod manual;
pub(crate) mod new_file;
pub mod paths;
pub mod portable;
pub mod presets;
pub mod projects;
pub mod report_files;
pub mod rii;
pub mod scripts;
pub mod seed;
pub mod seed_archive;
pub mod settings;
pub mod text;
pub mod updates;
pub mod window_style;
