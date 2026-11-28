//! The colour a window paints with before the page has drawn, and in any area a resize exposes.
//!
//! It has to be the background of the theme in use, or the app flashes the wrong colour as it
//! starts and along the edge while a window is resized, and a torn-off window is black or white
//! until its page is in. The renderer writes it into `settings.json` as `windowBackground`
//! whenever the theme changes; this reads it back. Dark is the safer colour for a first run, since
//! most of the themes are.

use serde_json::Value;
use std::path::Path;

/// The colour used when settings hold none, or one that is not `#rrggbb`.
pub const FALLBACK_BACKGROUND: [u8; 3] = [0x1e, 0x1e, 0x1e];

/// `#rrggbb` as its three channels; nothing else is a colour here, so that a value from a file
/// that was edited by hand never reaches a window as something odd.
pub fn parse_hex_color(text: &str) -> Option<[u8; 3]> {
    let digits = text.strip_prefix('#')?;
    if digits.len() != 6 || !digits.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    let channel = |at: usize| u8::from_str_radix(&digits[at..at + 2], 16).ok();
    Some([channel(0)?, channel(2)?, channel(4)?])
}

/// The window background the settings name, or the fallback.
pub fn window_background(settings: &Value) -> [u8; 3] {
    settings
        .get("windowBackground")
        .and_then(Value::as_str)
        .and_then(parse_hex_color)
        .unwrap_or(FALLBACK_BACKGROUND)
}

/// The window background in the settings file at `path`, or the fallback when the file is not
/// there or cannot be read.
pub fn read_window_background(path: &Path) -> [u8; 3] {
    let loaded = super::settings::load_settings(path);
    loaded.get("settings").map_or(FALLBACK_BACKGROUND, window_background)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_a_six_digit_hex_colour_is_taken() {
        assert_eq!(parse_hex_color("#1e1e1e"), Some([0x1e, 0x1e, 0x1e]));
        assert_eq!(parse_hex_color("#FFFFFF"), Some([255, 255, 255]));
        assert_eq!(parse_hex_color("#0a84Ff"), Some([0x0a, 0x84, 0xff]));
        for refused in ["", "#", "#fff", "#12345", "#1234567", "#ffffff80", "ffffff", "red", "rgb(1,2,3)", "#gggggg", "# 1e1e1e", "#1e1e1é"] {
            assert_eq!(parse_hex_color(refused), None, "{refused:?}");
        }
    }

    #[test]
    fn the_settings_give_the_background_or_the_fallback() {
        assert_eq!(window_background(&json!({ "windowBackground": "#f3f3f3" })), [0xf3, 0xf3, 0xf3]);
        for settings in [
            json!({}),
            json!({ "windowBackground": "blue" }),
            json!({ "windowBackground": 255 }),
            json!({ "windowBackground": null }),
            json!(null),
        ] {
            assert_eq!(window_background(&settings), FALLBACK_BACKGROUND, "{settings}");
        }
    }

    #[test]
    fn the_background_is_read_from_the_file_the_renderer_saved_into() {
        let dir = std::env::temp_dir().join(format!("tf-style-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("settings.json");
        assert_eq!(read_window_background(&file), FALLBACK_BACKGROUND, "no file yet");
        // What the renderer sends on a theme change goes through the settings save as it is.
        let saved = super::super::settings::save_settings(&file, &json!({ "theme": "Light", "locale": "en", "windowBackground": "#ffffff" }));
        assert_eq!(saved["success"], true);
        assert_eq!(read_window_background(&file), [255, 255, 255]);
        // A file that does not parse gives the fallback.
        std::fs::write(&file, "{ not json").unwrap();
        assert_eq!(read_window_background(&file), FALLBACK_BACKGROUND, "unreadable file");
        std::fs::remove_dir_all(dir).unwrap();
    }
}
