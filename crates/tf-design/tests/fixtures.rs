//! Designs from the JavaScript app's test corpus and file format regressions.
//! Each design reads and writes back with the fields the file format preserves.
//! `tools/reference/spectra.mjs` copies the original corpus and its manifest.

use serde_json::Value;
use std::path::PathBuf;
use tf_design::Design;

fn folder() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("tests")
        .join("data")
        .join("designs")
}

/// `(fixture name, file bytes)` of every design file, in name order.
fn fixtures() -> Vec<(String, Vec<u8>)> {
    let mut found: Vec<(String, Vec<u8>)> = std::fs::read_dir(folder())
        .unwrap()
        .map(|e| e.unwrap().path())
        .filter(|p| p.extension().is_some_and(|e| e == "tfs"))
        .map(|p| {
            let name = p.file_stem().unwrap().to_string_lossy().into_owned();
            (name, std::fs::read(&p).unwrap())
        })
        .collect();
    found.sort();
    found
}

/// The JSON a file holds, decoded here by the three byte order marks the corpus
/// uses, independently of the crate's own reader.
fn original(bytes: &[u8]) -> Value {
    let text = match bytes {
        [0xFF, 0xFE, rest @ ..] => String::from_utf16(
            &rest
                .as_chunks::<2>()
                .0
                .iter()
                .map(|&pair| u16::from_le_bytes(pair))
                .collect::<Vec<_>>(),
        )
        .unwrap(),
        [0xEF, 0xBB, 0xBF, rest @ ..] => String::from_utf8(rest.to_vec()).unwrap(),
        _ => String::from_utf8(bytes.to_vec()).unwrap(),
    };
    serde_json::from_str(&text).unwrap()
}

/// Equal as JSON: the same numbers whether written `1` or `1.0`, the same keys in any
/// order.
fn same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => x.as_f64() == y.as_f64(),
        (Value::Array(x), Value::Array(y)) => {
            x.len() == y.len() && x.iter().zip(y).all(|(x, y)| same(x, y))
        }
        (Value::Object(x), Value::Object(y)) => {
            x.len() == y.len() && x.iter().all(|(k, v)| y.get(k).is_some_and(|w| same(v, w)))
        }
        _ => a == b,
    }
}

/// What the file holds once a load has filled absent layer lists, converted numeric
/// layer IDs to strings and dropped the version.
fn as_loaded(mut file: Value) -> Value {
    let map = file.as_object_mut().unwrap();
    map.shift_remove("tfs_version");
    for side in ["frontLayers", "backLayers"] {
        match map.get_mut(side).and_then(Value::as_array_mut) {
            Some(layers) => {
                for layer in layers {
                    if let Some(id) = layer["id"].as_number() {
                        layer["id"] = Value::String(id.to_string());
                    }
                }
            }
            None => {
                map.insert(side.to_string(), Value::Array(Vec::new()));
            }
        }
    }
    file
}

#[test]
fn the_corpus_is_all_there() {
    assert_eq!(fixtures().len(), 29);
}

#[test]
fn every_file_reads_and_writes_back_with_every_field() {
    for (name, bytes) in fixtures() {
        let design = Design::from_bytes(&bytes).unwrap_or_else(|e| panic!("{name}: {e}"));
        let written: Value = serde_json::from_str(&design.to_json().unwrap()).unwrap();
        assert_eq!(written["tfs_version"], "1.3", "{name}");

        let mut written = written;
        written.as_object_mut().unwrap().shift_remove("tfs_version");
        let expected = as_loaded(original(&bytes));
        assert!(
            same(&expected, &written),
            "{name}: the file written back differs from the file read"
        );
    }
}

#[test]
fn a_file_written_back_reads_the_same_and_writes_the_same_text() {
    for (name, bytes) in fixtures() {
        let design = Design::from_bytes(&bytes).unwrap();
        let text = design.to_json().unwrap();
        let again = Design::from_json(&text).unwrap();
        assert_eq!(again, design, "{name}");
        assert_eq!(again.to_json().unwrap(), text, "{name}");
    }
}

#[test]
fn the_fields_the_corpus_says_a_save_keeps_are_kept() {
    let manifest: Value =
        serde_json::from_slice(&std::fs::read(folder().join("manifest.json")).unwrap()).unwrap();
    let mut checked = 0;
    for (name, bytes) in fixtures() {
        let Some(paths) = manifest["fixtures"][&name]["keeps"].as_array() else {
            continue;
        };
        let file = original(&bytes);
        let written: Value =
            serde_json::from_str(&Design::from_bytes(&bytes).unwrap().to_json().unwrap()).unwrap();
        for path in paths {
            let pointer = format!("/{}", path.as_str().unwrap().replace('.', "/"));
            let kept = file.pointer(&pointer);
            assert!(kept.is_some(), "{name}: the file holds {path}");
            assert!(
                same(
                    kept.unwrap(),
                    written.pointer(&pointer).unwrap_or(&Value::Null)
                ),
                "{name}: a save keeps {path}"
            );
            checked += 1;
        }
    }
    // 8 fixtures name what they keep; the total is the length of their lists.
    assert_eq!(checked, 17);
}

#[test]
fn files_other_programs_wrote_read_like_the_app_s_own() {
    let read = |name: &str| {
        let (_, bytes) = fixtures().into_iter().find(|(n, _)| n == name).unwrap();
        Design::from_bytes(&bytes).unwrap()
    };
    // UTF-16 with a byte order mark, and no id: the app gives it one when it opens it.
    let utf16 = read("foreign-utf16-no-id");
    assert_eq!(utf16.id, None);
    assert!(!utf16.front_layers.is_empty());
    // UTF-8 with a byte order mark and CRLF line ends.
    let bom = read("foreign-utf8-bom-renamed");
    assert_eq!(bom.front_layers.len(), 1);
}

#[test]
fn the_fields_of_a_later_release_are_in_their_places() {
    let (_, bytes) = fixtures()
        .into_iter()
        .find(|(n, _)| n == "newer-release-unknown-fields")
        .unwrap();
    let d = Design::from_bytes(&bytes).unwrap();
    assert_eq!(d.substrate.other["wedgeArcmin"], 2);
    assert_eq!(d.back_layers[0].other["futureLayerNote"], "back");
    assert_eq!(d.front_layers[0].other["gradedProfile"]["steps"], 8);
    assert!(d.other.contains_key("futureTopLevel"));
    assert_eq!(d.other["futureNull"], Value::Null);
    assert!(d.other.contains_key("meritOperands"));
    assert_eq!(d.surface_mode.as_deref(), Some("both_independent"));
}

#[test]
fn the_materials_a_file_cannot_resolve_are_the_ones_expected() {
    let mut unresolved = Vec::new();
    for (name, bytes) in fixtures() {
        let d = Design::from_bytes(&bytes).unwrap();
        let ids = d.unresolved_materials();
        if !ids.is_empty() {
            unresolved.push((name, ids));
        }
    }
    // A material of a catalog the file carries no copy of, and the built-in Custom
    // material, which no release has had since 1.8.3.
    let expected: Vec<(String, Vec<String>)> = vec![
        ("builtin-custom-layer".into(), vec!["builtin:Custom".into()]),
        ("user-catalog-no-copy".into(), vec!["user_lab:Ta2O5".into()]),
    ];
    assert_eq!(unresolved, expected);
}
