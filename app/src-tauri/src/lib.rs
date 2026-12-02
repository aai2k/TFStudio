//! TFStudio calculations and application hosts.

#![cfg_attr(target_arch = "wasm32", allow(dead_code, reason = "The browser exports selected operations from the shared desktop engine"))]

mod admittance_view;
mod analysis;
mod automation;
mod benchmark_run;
mod color_view;
#[cfg(not(target_arch = "wasm32"))]
mod commands;
mod deep_run;
mod delay_view;
#[cfg(not(target_arch = "wasm32"))]
mod drag_ghost;
mod ellipsometry_view;
mod error;
mod field_view;
#[cfg(not(target_arch = "wasm32"))]
mod float_windows;
mod gradual_run;
mod gradual_view;
#[cfg(not(target_arch = "wasm32"))]
mod host;
#[cfg(not(target_arch = "wasm32"))]
mod live_link;
#[cfg(not(target_arch = "wasm32"))]
mod main_window;
mod material_view;
#[cfg(not(target_arch = "wasm32"))]
mod mcp;
mod merit_view;
mod nk_run;
mod refine_view;
mod refinement_run;
#[cfg(not(target_arch = "wasm32"))]
mod script_console;
#[cfg(not(target_arch = "wasm32"))]
mod session;
mod spectrum_view;
mod structural_run;
mod synthesis_run;
mod synthesis_view;
mod view;
#[cfg(not(target_arch = "wasm32"))]
mod window_shortcuts;

#[cfg(not(target_arch = "wasm32"))]
mod desktop;
#[cfg(not(target_arch = "wasm32"))]
pub use desktop::run;
#[cfg(target_arch = "wasm32")]
mod browser;
#[cfg(target_arch = "wasm32")]
#[path = "host/design_file.rs"]
mod design_file;
#[cfg(target_arch = "wasm32")]
#[path = "host/text.rs"]
mod text;
