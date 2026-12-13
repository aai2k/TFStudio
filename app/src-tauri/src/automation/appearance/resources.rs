use serde_json::Value;
use std::io;
use std::path::Path;

// A packaged render needs at most one panorama and the STEP importer. The
// window and the private Node process use the same bytes from Tauri.
pub(super) fn stage(dir: &Path, request: &Value) -> io::Result<()> {
    if tauri::is_dev() {
        return Ok(()); // The dev server has no embedded assets. build.rs staged them.
    }
    let names = resources(request);
    if names.is_empty() {
        return Ok(());
    }
    let context = crate::desktop::context();
    let assets = context.assets();
    for name in names {
        let data = assets
            .iter()
            .find(|(key, _)| matches_asset(key, &name))
            .and_then(|(key, _)| assets.get(&key.as_ref().into()))
            .ok_or_else(|| io::Error::other(format!("Missing embedded asset {name}")))?;
        std::fs::write(dir.join(name), data)?;
    }
    Ok(())
}

fn resources(request: &Value) -> Vec<String> {
    let Some(options) = request.get("options") else {
        return Vec::new(); // listAppearanceCoatings
    };
    let mut names = Vec::new();
    if options.get("stepPath").is_some() {
        names.push("occt-import-js.wasm".to_owned());
    }
    let scene = options["surround"].as_str().unwrap_or("softbox");
    let quality = options["quality"].as_str().unwrap_or("balanced");
    // Only form local file names from valid settings. The renderer reports
    // invalid options and needs no panorama for a dark surround.
    if matches!(scene, "room" | "studio" | "softbox")
        && matches!(quality, "draft" | "balanced" | "high")
    {
        names.push(format!("{scene}-{quality}.rgb9e5"));
    }
    names
}

// Vite inserts a content hash before the extension, including on worker assets.
fn matches_asset(key: &str, name: &str) -> bool {
    let Some((stem, ext)) = name.rsplit_once('.') else {
        return false;
    };
    key.strip_prefix("/assets/")
        .and_then(|file| file.strip_prefix(stem))
        .is_some_and(|tail| {
            tail.starts_with('-') && tail.rsplit_once('.').is_some_and(|(_, e)| e == ext)
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_the_requested_inputs_are_staged() {
        let files = |opts| resources(&json!({"options": opts}));
        assert!(resources(&json!({"listCoatings": true})).is_empty());
        assert_eq!(files(json!({})), ["softbox-balanced.rgb9e5"]);
        assert_eq!(
            files(json!({"surround":"room","quality":"high","stepPath":"a.stp"})),
            ["occt-import-js.wasm", "room-high.rgb9e5"]
        );
        assert!(files(json!({"surround":"dark"})).is_empty());
        assert!(files(json!({"surround":"../room"})).is_empty());
        assert!(files(json!({"quality":"../high"})).is_empty());
    }

    #[test]
    fn resolves_only_the_matching_desktop_asset() {
        let map = "room-high.rgb9e5";
        assert!(matches_asset("/assets/room-high-Ab-_23.rgb9e5", map));
        assert!(matches_asset(
            "/assets/occt-import-js-BhHfLpto.wasm",
            "occt-import-js.wasm"
        ));
        assert!(!matches_asset("/assets/room-draft-b.rgb9e5", map));
        assert!(!matches_asset("/assets/room-high-b.js", map));
    }
}
