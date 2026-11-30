//! Save the plot's rendered PNG to a user-selected file.

use crate::host::paths::{safe_name, write_file_atomic};
use base64::prelude::*;
use tauri::WebviewWindow;
use tauri_plugin_dialog::DialogExt;

fn png_bytes(data_url: &str) -> Result<Vec<u8>, String> {
    let data = data_url
        .strip_prefix("data:image/png;base64,")
        .ok_or("Expected a PNG picture.")?;
    let bytes = BASE64_STANDARD
        .decode(data)
        .map_err(|error| error.to_string())?;
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err("Invalid PNG picture.".into());
    }
    Ok(bytes)
}

/// Returns true after writing the PNG and false if the user cancels.
#[tauri::command]
pub async fn host_save_chart_picture(
    window: WebviewWindow,
    data_url: String,
    suggested_name: String,
    title: String,
) -> Result<bool, String> {
    let png = png_bytes(&data_url)?;
    let file = window
        .dialog()
        .file()
        .set_parent(&window)
        .set_title(title)
        .set_file_name(safe_name(&suggested_name))
        .add_filter("PNG", &["png"])
        .blocking_save_file();
    let Some(file) = file else { return Ok(false) };
    let path = file.into_path().map_err(|error| error.to_string())?;
    write_file_atomic(&path, &png).map_err(|error| error.to_string())?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn restores_png_bytes_from_a_canvas_data_url() {
        let png = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR";
        let url = format!("data:image/png;base64,{}", BASE64_STANDARD.encode(png));
        assert_eq!(png_bytes(&url).unwrap(), png);
        assert!(png_bytes("data:,").is_err());
        assert!(png_bytes("data:image/png;base64,dGV4dA==").is_err());
    }
}
