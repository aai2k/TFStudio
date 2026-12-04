//! Save the HTML shown in the Report preview, print it to PDF, or embed a branding image.

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(any(target_os = "linux", target_os = "macos"))]
mod margins;
#[cfg(windows)]
mod windows;

use crate::host::paths::{safe_name, write_file_atomic};
use base64::prelude::*;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

#[derive(Default)]
pub(super) struct PrintOptions {
    letter: bool,
    header: String,
    footer: String,
}

impl PrintOptions {
    fn from_fields(fields: &Value) -> Self {
        Self {
            letter: fields["pageSize"] == "Letter",
            header: fields["headerTemplate"].as_str().unwrap_or_default().into(),
            footer: fields["footerTemplate"].as_str().unwrap_or_default().into(),
        }
    }

    fn inches(&self) -> (f64, f64) {
        if self.letter {
            (8.5, 11.0)
        } else {
            (210.0 / 25.4, 297.0 / 25.4)
        }
    }

    fn has_running_text(&self) -> bool {
        !self.header.is_empty() || !self.footer.is_empty()
    }
}

const TOP: f64 = 0.55;
const BOTTOM: f64 = 0.63;
const SIDE: f64 = 0.47;

/// Reports contain inline styles, drawings, and images. Printing never needs a network resource or script.
fn offline_html(html: &str) -> String {
    const POLICY: &str = r#"<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'">"#;
    if let Some(head) = html.strip_prefix("<!DOCTYPE html>") {
        return format!("<!DOCTYPE html>{POLICY}{head}");
    }
    format!("<!DOCTYPE html>{POLICY}{html}")
}

fn selected_file(
    window: &WebviewWindow,
    name: Option<&str>,
    extension: &str,
    title: &str,
) -> Result<Option<PathBuf>, String> {
    let default = format!("TFStudio_Report.{extension}");
    let mut dialog = window
        .dialog()
        .file()
        .set_parent(window)
        .set_title(title)
        .set_file_name(safe_name(
            name.filter(|name| !name.is_empty()).unwrap_or(&default),
        ))
        .add_filter(extension.to_uppercase(), &[extension]);
    if let Some(dir) = dirs::document_dir() {
        dialog = dialog.set_directory(dir);
    }
    dialog
        .blocking_save_file()
        .map(|file| file.into_path().map_err(|e| e.to_string()))
        .transpose()
}

fn report_result(result: Result<Option<PathBuf>, String>) -> Value {
    match result {
        Ok(Some(path)) => json!({ "success": true, "path": path }),
        Ok(None) => json!({ "canceled": true }),
        Err(error) => json!({ "success": false, "error": error }),
    }
}

#[tauri::command]
pub async fn host_save_report_html(
    window: WebviewWindow,
    html: String,
    suggested_name: Option<String>,
) -> Value {
    report_result((|| {
        if html.is_empty() {
            return Err("no html".into());
        }
        let chosen = selected_file(
            &window,
            suggested_name.as_deref(),
            "html",
            "Save report (HTML)",
        )?;
        if let Some(path) = &chosen {
            write_file_atomic(path, html.as_bytes()).map_err(|e| e.to_string())?;
        }
        Ok(chosen)
    })())
}

#[tauri::command]
pub async fn host_export_report_pdf(
    app: AppHandle,
    window: WebviewWindow,
    html: String,
    suggested_name: Option<String>,
    options: Option<Value>,
) -> Value {
    report_result(
        async {
            if html.is_empty() {
                return Err("no html".into());
            }
            let Some(path) = selected_file(
                &window,
                suggested_name.as_deref(),
                "pdf",
                "Export report (PDF)",
            )?
            else {
                return Ok(None);
            };
            let settings = PrintOptions::from_fields(&options.unwrap_or_default());
            let pdf = print_report(&app, offline_html(&html), &settings).await?;
            write_file_atomic(&path, &pdf).map_err(|e| e.to_string())?;
            Ok(Some(path))
        }
        .await,
    )
}

#[cfg(target_os = "linux")]
use linux::print_html;
#[cfg(target_os = "macos")]
use macos::print_html;
#[cfg(windows)]
use windows::print_report;

#[cfg(any(target_os = "linux", target_os = "macos"))]
async fn print_report(
    app: &AppHandle,
    html: String,
    options: &PrintOptions,
) -> Result<Vec<u8>, String> {
    let body = print_html(app, html, options, false).await?;
    if !options.has_running_text() {
        return Ok(body);
    }
    let mut document = lopdf::Document::load_mem(&body).map_err(|error| error.to_string())?;
    let pages = document.get_pages().len();
    if pages == 0 {
        return Err("The report has no printable pages".into());
    }
    let html = margins::numbered_html(options, pages);
    let printed = print_html(app, html, options, true).await?;
    margins::add(&mut document, &printed).map_err(|error| error.to_string())
}

#[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
async fn print_report(_: &AppHandle, _: String, _: &PrintOptions) -> Result<Vec<u8>, String> {
    Err("PDF export is unavailable on this platform".to_owned())
}

fn logo_data(path: &Path) -> Result<String, String> {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let subtype = match ext.as_str() {
        "svg" => "svg+xml",
        "jpg" | "jpeg" => "jpeg",
        "" => "png",
        other => other,
    };
    let bytes = std::fs::read(path).map_err(|error| error.to_string())?;
    Ok(format!(
        "data:image/{subtype};base64,{}",
        BASE64_STANDARD.encode(bytes)
    ))
}

#[tauri::command]
pub async fn host_load_report_logo(window: WebviewWindow) -> Value {
    let file = window
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Select logo")
        .add_filter("Images", &["png", "jpg", "jpeg", "gif", "webp", "svg"])
        .blocking_pick_file();
    let Some(file) = file else {
        return json!({ "canceled": true });
    };
    match file
        .into_path()
        .map_err(|error| error.to_string())
        .and_then(|path| logo_data(&path))
    {
        Ok(data) => json!({ "success": true, "dataUrl": data }),
        Err(error) => json!({ "success": false, "error": error }),
    }
}
