use super::*;

#[test]
fn appearance_tools_are_available_in_both_session_modes() {
    for live in [false, true] {
        let catalog = Catalog::load(live).unwrap();
        let list = catalog.find("listAppearanceCoatings").unwrap();
        assert!(schema::problem(list, &json!({}), "args").is_none());
        assert!(schema::problem(list, &json!({"designId": "d1"}), "args").is_some());
        let schema = catalog.find("renderAppearance").unwrap();
        let args = json!({
            "designId": "d1", "width": 160, "height": 120, "quality": "draft",
            "illuminant": {"name": "Lamp", "power": [[380, 0.1], [780, 1]]},
            "assignments": {"1": "front", "2": "bare"}, "observer": "10",
            "shape": "cad", "reflectionOnly": true, "yawDeg": 30, "exteriorMedium": "H2O"
        });
        assert!(schema::problem(schema, &args, "args").is_none());
        for invalid in [
            json!({}),
            json!({"designId": "d1", "settings": {"yawDeg": 30}}),
            json!({"designId": "d1", "frontHigherTerms": ["bad"]}),
            json!({"designId": "d1", "quality": "automatic"}),
            json!({"designId": "d1", "exteriorMedium": 1.33}),
        ] {
            assert!(schema::problem(schema, &invalid, "args").is_some());
        }
    }
}

#[test]
fn inline_pixels_are_an_image_only_and_file_results_are_metadata_only() {
    let metadata = json!({"designId": "d1", "width": 320, "height": 240, "quality": "balanced", "backend": "cpu"});
    let mut inline = metadata.clone();
    inline["pngBase64"] = json!("iVBORw0KGgo=");
    let answer = tool_reply(&json!(1), "renderAppearance", Ok(inline));
    let result = &answer["result"];
    assert_eq!(result["structuredContent"], metadata);
    assert_eq!(
        result["content"],
        json!([
            {"type": "text", "text": metadata.to_string()},
            {"type": "image", "mimeType": "image/png", "data": "iVBORw0KGgo="}
        ])
    );

    let mut saved = metadata;
    saved["path"] = json!("coating.png");
    let file = tool_reply(&json!(2), "renderAppearance", Ok(saved.clone()));
    assert_eq!(file["result"]["structuredContent"], saved);
    assert_eq!(
        file["result"]["content"],
        json!([{"type": "text", "text": saved.to_string()}])
    );
}

#[test]
fn normal_and_live_designs_check_paths_before_dispatching_render_options() {
    let mut tools = Tools::new(Arc::default());
    let design = tools.call("newDesign", Default::default()).unwrap();
    let id = design["designId"].as_str().unwrap();
    let raw = tools.designs.get(id).unwrap().as_ref().clone();
    let live_id = tools.designs.add_with_binding(
        raw,
        Some(live::Binding {
            app_design_id: "desktop-1".into(),
            revision: "r1".into(),
        }),
    );
    for id in [id, &live_id] {
        for key in ["path", "stepPath"] {
            let args = json!({"designId": id, (key): "relative.png"});
            let error = tools
                .call("renderAppearance", args.as_object().unwrap().clone())
                .unwrap_err();
            assert!(
                error.contains("absolute path") && error.contains(key),
                "{error}"
            );
        }
        let args = json!({"designId": id, "width": 15});
        let error = tools
            .call("renderAppearance", args.as_object().unwrap().clone())
            .unwrap_err();
        assert!(error.contains("width") && error.contains("2048"), "{error}");
    }
}
