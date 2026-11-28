use super::tests::scratch;
use super::*;
use std::fs;

#[test]
fn existing_settings_keep_their_bytes_until_a_value_changes() {
    let root = scratch("upgrade");
    let path = root.join("settings.json");
    let original = "{ \"olderTool\": { \"grid\": [5, 6] }, \"theme\": \"Charcoal\", \"pythonPath\": \"C:/Python/python.exe\" }\r\n";
    fs::write(&path, original).unwrap();
    assert_eq!(load_settings(&path)["exists"], true);
    assert_eq!(save_settings(&path, &json!({ "theme": "Charcoal" }))["success"], true);
    assert_eq!(fs::read(&path).unwrap(), original.as_bytes());
    assert_eq!(save_settings(&path, &json!({ "theme": "Light", "pythonPath": "" }))["success"], true);
    let loaded = &load_settings(&path)["settings"];
    assert_eq!(loaded["olderTool"], json!({ "grid": [5, 6] }));
    assert_eq!(loaded["pythonPath"], "");
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn a_failed_read_never_turns_into_permission_to_replace_an_existing_file() {
    let root = scratch("bad-upgrade");
    let path = root.join("settings.json");
    assert_eq!(load_settings(&path)["exists"], false);
    for original in [b"{ \"theme\":".as_slice(), b"[]", b"null", b"{\"x\":\"\xff\"}"] {
        fs::write(&path, original).unwrap();
        assert_eq!(load_settings(&path)["success"], false);
        assert_eq!(save_settings(&path, &json!({ "theme": "Light" }))["success"], false);
        assert!(update_settings(&path, |cfg| { cfg.insert("folders".into(), json!({ "root": "elsewhere" })); }).is_err());
        assert_eq!(fs::read(&path).unwrap(), original);
    }
    fs::remove_file(&path).unwrap();
    fs::create_dir(&path).unwrap();
    assert_eq!(load_settings(&path)["success"], false);
    assert_eq!(save_settings(&path, &json!({ "theme": "Light" }))["success"], false);
    assert!(path.is_dir());
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn simultaneous_renderer_and_folder_updates_keep_both_edits() {
    let root = scratch("parallel");
    let path = root.join("settings.json");
    let barrier = std::sync::Barrier::new(8);
    std::thread::scope(|scope| {
        for n in 0..8 {
            let (barrier, path) = (&barrier, &path);
            scope.spawn(move || {
                barrier.wait();
                let name = format!("key{n}");
                if n % 2 == 0 {
                    assert_eq!(save_settings(path, &json!({ name: n }))["success"], true);
                } else {
                    update_settings(path, |cfg| { cfg.insert(name, json!(n)); }).unwrap();
                }
            });
        }
    });
    assert_eq!(load_settings(&path)["settings"].as_object().unwrap().len(), 8);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn malformed_preferences_are_preserved_on_start_and_backed_up_on_explicit_save() {
    let root = scratch("malformed-prefs");
    let file = root.join(PREFERENCES_FILE);
    let settings_path = root.join("settings.json");
    let settings = r#"{ "analysis": { "profile": 4 }, "theme": "Light" }"#;
    fs::write(&settings_path, settings).unwrap();
    let broken = b"{ \"quickAccess\": [ ";
    fs::write(&file, broken).unwrap();
    assert_eq!(load_preferences(&settings_path, &root), Value::Object(empty_preferences()));
    assert_eq!(fs::read(&file).unwrap(), broken);
    assert_eq!(fs::read(&settings_path).unwrap(), settings.as_bytes());
    assert_eq!(fs::read_dir(&root).unwrap().count(), 2);

    assert_eq!(save_preferences_block(&settings_path, &root, "quickAccess", &json!(["save"]))["success"], true);
    let copies: Vec<_> = fs::read_dir(&root).unwrap().flatten()
        .filter(|e| e.file_name().to_string_lossy().contains(".unreadable-")).collect();
    assert_eq!(copies.len(), 1);
    assert_eq!(fs::read(copies[0].path()).unwrap(), broken);
    assert_eq!(load_preferences(&settings_path, &root)["quickAccess"], json!(["save"]));
    assert_eq!(load_preferences(&settings_path, &root)["analysis"], json!({ "profile": 4 }));
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn changing_one_preferences_block_preserves_all_other_blocks_as_written() {
    let root = scratch("prefs-shape");
    let settings = root.join("settings.json");
    let file = root.join(PREFERENCES_FILE);
    fs::write(&file, r#"{"version":1,"toolState":"unrecognized","other":{"x":2}}"#).unwrap();
    assert_eq!(save_preferences_block(&settings, &root, "quickAccess", &json!([]))["success"], true);
    let saved = read_object(&file).unwrap().unwrap();
    assert_eq!(saved["toolState"], "unrecognized");
    assert_eq!(saved["other"], json!({ "x": 2 }));
    assert_eq!(saved["quickAccess"], json!([]));
    fs::remove_dir_all(root).unwrap();
}
