//! Both the desktop and the hidden renderer request one built-in panorama at a time.

use crate::host::seed_archive::Archive;
use tauri::ipc::Response;

const PANORAMAS: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/panoramas.bin"));

#[tauri::command]
pub async fn appearance_panorama(name: String) -> Result<Response, String> {
    scanlines(&name).map(Response::new)
}

fn scanlines(name: &str) -> Result<Vec<u8>, String> {
    let frame = Archive::parse(PANORAMAS)
        .and_then(|archive| archive.get(name))
        .ok_or("Missing environment asset.")?;
    zstd::decode_all(frame).map_err(|error| error.to_string())
}

#[test]
fn desktop_scanlines_match_every_browser_panorama() {
    use std::io::Read;
    use std::path::Path;

    let source = Path::new("../src/features/coatingAppearance/environments");
    for preset in ["room", "studio", "softbox"] {
        for quality in ["draft", "balanced", "high"] {
            let name = format!("{preset}-{quality}.rgb9e5");
            let file = std::fs::File::open(source.join(&name)).unwrap();
            let mut rows = Vec::new();
            flate2::read::GzDecoder::new(file)
                .read_to_end(&mut rows)
                .unwrap();
            assert!(scanlines(&name).unwrap() == rows, "{name}");
        }
    }
    assert!(scanlines("../room-high.rgb9e5").is_err());
}
