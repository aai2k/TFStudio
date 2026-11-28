use super::*;

fn scratch(name: &str) -> PathBuf {
    let path = std::env::temp_dir().join(format!("tfstudio-reports-{}-{name}", std::process::id()));
    fs::create_dir(&path).unwrap();
    path
}

#[test]
fn opens_existing_templates_and_branding_without_rewriting_them() {
    let root = scratch("legacy");
    let presets = root.join("ReportPresets");
    let branding = root.join("Branding");
    assert_eq!(list(&presets), json!({ "success": true, "presets": [] }));
    assert_eq!(
        load(&presets, "missing"),
        json!({ "success": false, "error": "not found" })
    );
    assert_eq!(
        load_branding(&branding),
        json!({ "success": true, "branding": null })
    );
    assert!(!presets.exists() && !branding.exists());
    fs::create_dir(&presets).unwrap();
    fs::create_dir(&branding).unwrap();
    let template = r#"{ "ver":1, "name":"old", "sections":[{"id":"cover","on":true},{"id":"notes","on":true}],
 "perSection":{"notes":{"text":"Kept from the preset."}}, "cover":{"title":"Old title","customer":"Acme"} }"#;
    let profile = r##"{ "ver":1,"company":"Optics","accent":"#014681","logoDataUrl":"data:image/png;base64,AA==","custom":[false] }"##;
    let file = presets.join("old.TFSR");
    fs::write(&file, template).unwrap();
    fs::write(presets.join("broken.tfsr"), "{").unwrap();
    fs::write(branding.join(BRANDING_FILE), profile).unwrap();
    assert_eq!(
        list(&presets),
        json!({ "success": true, "presets": [{"name":"old","file":"old.TFSR"}] })
    );
    assert_eq!(
        load(&presets, "old")["preset"],
        serde_json::from_str::<Value>(template).unwrap()
    );
    assert_eq!(
        load(&presets, "old.TFSR")["preset"]["cover"]["title"],
        "Old title"
    );
    assert_eq!(
        load_branding(&branding)["branding"],
        serde_json::from_str::<Value>(profile).unwrap()
    );
    assert_eq!(fs::read(&file).unwrap(), template.as_bytes());
    assert_eq!(
        fs::read(branding.join(BRANDING_FILE)).unwrap(),
        profile.as_bytes()
    );
    assert_eq!(fs::read(presets.join("broken.tfsr")).unwrap(), b"{");
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn saved_files_reopen_in_the_same_format_and_explicit_edits_keep_extensions() {
    let root = scratch("write");
    let presets = root.join("ReportPresets");
    let branding = root.join("Branding");
    let ok = json!({"success":true});
    let template = json!({"name":"Optics/AR","blocks":[{"type":"notes","on":true}],"x":[3]});
    assert_eq!(save(&presets, &template), ok);
    let path = presets.join("Optics_AR.tfsr");
    let mut expected = json!({"ver":2});
    expected
        .as_object_mut()
        .unwrap()
        .extend(template.as_object().unwrap().clone());
    assert_eq!(
        fs::read(&path).unwrap(),
        serde_json::to_vec_pretty(&expected).unwrap()
    );
    assert_eq!(load(&presets, "Optics_AR.tfsr")["preset"], expected);
    assert_eq!(save(&presets, &json!({"name":"Optics/AR","blocks":[]})), ok);
    assert_eq!(
        load(&presets, "Optics/AR")["preset"],
        json!({"ver":2,"name":"Optics/AR","blocks":[],"x":[3]})
    );
    assert_eq!(
        save_branding(
            &branding,
            &json!({"company":"Optics","logoDataUrl":"data:image/png;base64,AA==","x":2})
        ),
        ok
    );
    assert_eq!(
        save_branding(&branding, &json!({"company":"Optics","logoDataUrl":null})),
        ok
    );
    assert_eq!(
        load_branding(&branding)["branding"],
        json!({"ver":1,"company":"Optics","logoDataUrl":null,"x":2})
    );
    assert_eq!(delete(&presets, "Optics/AR"), ok);
    assert_eq!(delete(&presets, "Optics/AR"), ok);
    assert!(!path.exists());
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn a_template_name_ending_in_the_extension_opens_and_deletes_only_its_own_file() {
    let root = scratch("names");
    for name in ["A", "A.tfsr"] {
        assert_eq!(save(&root, &json!({"name":name}))["success"], true);
    }
    let original = fs::read(root.join("A.tfsr")).unwrap();
    assert_eq!(load(&root, "A.tfsr")["preset"]["name"], "A.tfsr");
    assert_eq!(delete(&root, "A.tfsr")["success"], true);
    assert_eq!(fs::read(root.join("A.tfsr")).unwrap(), original);
    assert_eq!(load(&root, "A.tfsr")["preset"]["name"], "A");
    fs::remove_dir_all(root).unwrap();
}

#[cfg(unix)]
#[test]
fn unix_can_reopen_a_template_whose_name_is_a_device_on_windows() {
    let root = scratch("unix-name");
    let original = br#"{"name":"CON","ver":1,"sections":[]}"#;
    fs::write(root.join("CON.tfsr"), original).unwrap();
    assert_eq!(load(&root, "CON")["preset"]["name"], "CON");
    assert_eq!(fs::read(root.join("CON.tfsr")).unwrap(), original);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn unreadable_or_unrelated_data_survives_save_and_delete_requests() {
    let root = scratch("refusals");
    let template = json!({"name":"A/B","blocks":[]});
    let file = root.join("A_B.tfsr");
    assert_eq!(save(&root, &json!({}))["error"], "preset.name required");
    assert_eq!(
        save_branding(&root, &Value::Null)["error"],
        "branding required"
    );
    for original in [r#"{"name":"A?B","ver":2}"#, "{", "[]"] {
        fs::write(&file, original).unwrap();
        assert_eq!(save(&root, &template)["success"], false);
        assert_eq!(delete(&root, "A/B")["success"], false);
        assert_eq!(fs::read(&file).unwrap(), original.as_bytes());
    }
    let future = r#"{"name":"A/B","ver":3,"custom":{"new":true}}"#;
    fs::write(&file, future).unwrap();
    assert_eq!(load(&root, "A/B")["preset"]["ver"], 3);
    assert_eq!(save(&root, &template)["success"], false);
    assert_eq!(fs::read(&file).unwrap(), future.as_bytes());
    for original in [r#"{"ver":5,"custom":42}"#, "{", "[]"] {
        fs::write(root.join(BRANDING_FILE), original).unwrap();
        assert_eq!(
            save_branding(&root, &json!({"company":"New"}))["success"],
            false
        );
        assert_eq!(
            fs::read(root.join(BRANDING_FILE)).unwrap(),
            original.as_bytes()
        );
    }
    fs::remove_dir_all(root).unwrap();
}
