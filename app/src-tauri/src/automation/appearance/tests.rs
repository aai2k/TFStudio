use super::*;
use crate::script_console::Assets;
use tf_materials::Catalog;

fn png() -> Value {
    json!({
        "width": 1, "height": 1, "quality": "draft", "backend": "cpu",
        "pngBase64": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aFGcAAAAASUVORK5CYII="
    })
}

fn glass_catalogs() -> Arc<Catalogs> {
    let mut catalogs = Catalogs::new();
    catalogs.insert(Catalog::from_value(json!({
        "id": "test", "source": "user", "uid": "local",
        "materials": { "Glass": { "id": "Glass", "name": "Glass", "formulaNum": 102, "coefficients": [1.5] } }
    })).unwrap());
    Arc::new(catalogs)
}

#[test]
fn renderer_resolves_step_input_in_the_callers_folder() {
    let design = json!({"substrate": {"material": "builtin:BK7", "thickness": 1}});
    let options = json!({"stepPath": "lens.step", "path": "preview.png"});
    let request = prepare(&[design, options], &glass_catalogs()).unwrap();
    assert_eq!(
        request["options"]["stepPath"],
        json!(std::env::current_dir().unwrap().join("lens.step"))
    );
    assert_eq!(request["options"]["path"], "preview.png");
}

#[test]
fn exterior_medium_applies_to_both_faces_only_in_the_render_copy() {
    let catalogs = glass_catalogs();
    let design = json!({
        "incidentMedium": "missing:OldMedium", "exitMedium": "builtin:BK7",
        "substrate": {"material": "builtin:BK7", "thickness": 1}
    });
    let defaults = prepare(std::slice::from_ref(&design), &catalogs).unwrap();
    assert_eq!(defaults["design"]["incidentMedium"], "Air");
    assert_eq!(defaults["design"]["exitMedium"], "Air");
    for id in ["H2O", "builtin:H2O", "test:Glass"] {
        let args = [design.clone(), json!({"exteriorMedium": id})];
        let request = prepare(&args, &catalogs).unwrap();
        assert_eq!(args[0], design);
        assert_eq!(request["options"]["exteriorMedium"], id);
        assert_eq!(request["design"]["incidentMedium"], id);
        assert_eq!(request["design"]["exitMedium"], id);
        assert_eq!(request["design"]["substrate"], design["substrate"]);
        if id == "test:Glass" {
            assert_eq!(request["design"]["materials"][id]["catalogUid"], "local");
        }
    }
}

#[test]
fn renderer_uses_registered_materials_and_receives_the_native_spectra() {
    let catalogs = glass_catalogs();
    let design = json!({"substrate":{"material":"test:Glass"}});
    let request = prepare(&[design.clone()], &catalogs).unwrap();
    assert_eq!(
        request["design"]["materials"]["test:Glass"]["coefficients"],
        json!([1.5])
    );
    assert_eq!(request["design"]["frontLayers"], json!([]));
    let payload = json!({
        "designs": [design], "evalModes": ["front"],
        "params": {"lambdas":[550], "thetas":[0], "faceRtOnly":true}
    });
    let replies = format!("{}\n{}\n", json!({"payload":payload}), png());
    let mut sent = Vec::new();
    let result =
        runner::exchange(&request, Some(&catalogs), &mut sent, replies.as_bytes()).unwrap();
    assert_eq!(finish(result, None).unwrap(), png());
    let lines = String::from_utf8(sent).unwrap();
    let messages: Vec<Value> = lines
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    assert_eq!(messages.len(), 2);
    assert_eq!(messages[0], request);
    let reflection = messages[1][0]["series"][0]["R"][0].as_f64().unwrap();
    assert!((reflection - 0.04).abs() < 1e-12);
}

#[test]
fn worker_errors_and_missing_payloads_are_reported() {
    let catalogs = Arc::new(Catalogs::new());
    for reply in [
        "",
        "not JSON",
        "{}",
        r#"{"error":"unknown coating"}"#,
        r#"{"payload":{}}"#,
    ] {
        assert!(
            runner::exchange(&json!({}), Some(&catalogs), Vec::new(), reply.as_bytes()).is_err()
        );
    }
    let list = json!([{"id":"bare","name":"Bare"}]);
    let result = runner::exchange(
        &json!({"listCoatings":true}),
        None,
        Vec::new(),
        list.to_string().as_bytes(),
    );
    assert_eq!(result.unwrap(), list);
    let mut invalid = png();
    invalid["width"] = json!(16);
    assert!(finish(invalid, None).is_err());
}

#[test]
fn simultaneous_exports_publish_one_complete_png_unless_overwrite_is_enabled() {
    let temp = Assets::create().unwrap();
    let target = temp.root().join("plate.PNG");
    let options = json!({"path":target});
    let path = destination(&options).unwrap();
    let mut results = std::thread::scope(|scope| {
        let workers = [0, 1].map(|_| scope.spawn(|| finish(png(), path)));
        workers.map(|worker| worker.join().unwrap())
    });
    results.sort_by_key(Result::is_err);
    let saved = results[0].as_ref().unwrap();
    assert_eq!(saved["path"], options["path"]);
    assert!(saved.get("pngBase64").is_none());
    assert_eq!(results[1].as_ref().unwrap_err()["code"], "fileExists");
    assert_eq!(destination(&options).unwrap_err()["code"], "fileExists");
    let bytes = BASE64_STANDARD
        .decode(png()["pngBase64"].as_str().unwrap())
        .unwrap();
    assert_eq!(std::fs::read(&target).unwrap(), bytes);
    std::fs::write(&target, b"previous").unwrap();
    let replace = json!({"path":target,"overwrite":true});
    finish(png(), destination(&replace).unwrap()).unwrap();
    assert_eq!(std::fs::read(&target).unwrap(), bytes);
}

#[test]
fn rejects_bad_inputs_before_launching_the_renderer() {
    let catalogs = Arc::new(Catalogs::new());
    let glass = json!({"substrate": {"material":"builtin:BK7"}});
    assert!(prepare(&[json!({})], &catalogs).is_err());
    for options in [
        json!("png"),
        json!({"width":15}),
        json!({"height":2049}),
        json!({"width":17.5}),
        json!({"quality":"auto"}),
        json!({"exteriorMedium": null}),
        json!({"exteriorMedium": 1.33}),
        json!({"exteriorMedium": " "}),
        json!({"exteriorMedium": "missing:Liquid"}),
    ] {
        assert!(prepare(&[glass.clone(), options], &catalogs).is_err());
    }
    for options in [
        json!({"path":"unsafe.txt"}),
        json!({"path":""}),
        json!({"overwrite":1}),
    ] {
        assert!(destination(&options).is_err());
    }
}
