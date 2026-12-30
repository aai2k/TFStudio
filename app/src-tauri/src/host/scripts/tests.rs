use super::*;

fn scratch(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("tf-scripts-{}-{name}", std::process::id()));
    fs::create_dir(&dir).unwrap();
    dir
}

fn request(dir: &Path, input: Value) -> Result<Value, String> {
    serde_json::from_value::<Request>(input)
        .unwrap()
        .execute(dir)
}

#[test]
fn a_missing_scripts_folder_can_be_recreated_but_a_missing_data_root_is_not() {
    let dir = scratch("missing");
    let scripts = dir.join("Scripts");
    assert_eq!(Request::List.execute(&scripts).unwrap()["files"], json!([]));
    assert!(scripts.is_dir());
    fs::remove_dir_all(&dir).unwrap();
    assert_eq!(Request::List.execute(&scripts).unwrap_err(), "unavailable");
    assert!(!dir.exists());
}

#[test]
fn the_library_only_lists_files_the_console_can_open() {
    let dir = scratch("list");
    fs::write(dir.join("notes.txt"), "keep").unwrap();
    fs::create_dir(dir.join("nested.py")).unwrap();
    fs::write(dir.join("nested.py/test.py"), "pass").unwrap();
    fs::write(dir.join("ref.JS"), b"\xef\xbb\xbfconsole.log('R')").unwrap();
    fs::write(dir.join("Band.py"), "print('λ')").unwrap();
    assert_eq!(
        request(&dir, json!({"action":"list"})).unwrap(),
        json!({"folder": dir, "files": ["Band.py", "ref.JS"]})
    );
    let loaded = request(&dir, json!({"action":"read","name":"ref.JS"})).unwrap();
    assert_eq!(loaded["text"], "console.log('R')");
    assert_eq!(loaded["filePath"], json!(dir.join("ref.JS")));
    assert_eq!(loaded["fileName"], "ref.JS");
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn reveals_only_existing_scripts_in_the_library() {
    let dir = scratch("reveal");
    let name = "Réflecteur, A.py";
    let path = dir.join(name);
    fs::write(&path, "print('R')").unwrap();
    assert_eq!(path_to_show(&dir, name).unwrap(), path);
    fs::create_dir(dir.join("nested.js")).unwrap();
    fs::write(dir.join("notes.txt"), "keep").unwrap();
    for invalid in ["nested.js", "notes.txt", "../test.py", "nested.js/test.py"] {
        assert_eq!(path_to_show(&dir, invalid).unwrap_err(), "invalidName");
    }
    fs::remove_file(&path).unwrap();
    assert_eq!(path_to_show(&dir, name).unwrap_err(), "missing");
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn an_empty_script_can_be_edited_renamed_and_deleted() {
    let dir = scratch("edit");
    let new = json!({"action":"write", "name":"report.py", "text":"", "expectedText":null});
    assert_eq!(request(&dir, new).unwrap()["text"], "");
    let edit =
        json!({"action":"write", "name":"report.py", "text":"print('λ')", "expectedText":""});
    assert_eq!(request(&dir, edit).unwrap()["text"], "print('λ')");
    let rename =
        json!({"action":"rename", "name":"report.py","newName":"r.py","expectedText":"print('λ')"});
    let renamed = request(&dir, rename).unwrap();
    assert_eq!(renamed["fileName"], "r.py");
    assert_eq!(renamed["filePath"], json!(dir.join("r.py")));
    assert!(!dir.join("report.py").exists());
    assert_eq!(fs::read_to_string(dir.join("r.py")).unwrap(), "print('λ')");
    let delete = json!({"action":"delete", "name":"r.py", "expectedText":"print('λ')"});
    assert_eq!(request(&dir, delete.clone()).unwrap(), Value::Null);
    assert_eq!(request(&dir, delete).unwrap_err(), "missing");
    fs::remove_dir(dir).unwrap();
}

#[test]
fn conflicts_keep_the_other_script_and_any_edits_made_outside_the_console() {
    let dir = scratch("conflicts");
    fs::write(dir.join("t.py"), "pass").unwrap();
    fs::write(dir.join("r.py"), "updated").unwrap();
    let create = json!({"action":"write", "name":"t.py", "text":"R"});
    assert_eq!(request(&dir, create).unwrap_err(), "exists");
    let rename =
        json!({"action":"rename", "name":"r.py","newName":"t.py","expectedText":"updated"});
    assert_eq!(request(&dir, rename).unwrap_err(), "exists");
    let change_language =
        json!({"action":"rename","name":"r.py","newName":"r.js","expectedText":"updated"});
    assert_eq!(request(&dir, change_language).unwrap_err(), "invalidName");
    for action in ["write", "delete", "rename"] {
        let stale = json!({"action":action,"name":"r.py","text":"old","expectedText":"old","newName":"new.py"});
        assert_eq!(request(&dir, stale).unwrap_err(), "changed");
    }
    assert_eq!(fs::read_to_string(dir.join("t.py")).unwrap(), "pass");
    assert_eq!(fs::read_to_string(dir.join("r.py")).unwrap(), "updated");
    assert_eq!(fs::read_dir(&dir).unwrap().count(), 2);
    fs::remove_dir_all(dir).unwrap();
}

#[cfg(unix)]
#[test]
fn saving_a_private_executable_keeps_its_mode() {
    use std::os::unix::fs::PermissionsExt;
    let dir = scratch("mode");
    let path = dir.join("report.py");
    fs::write(&path, "pass").unwrap();
    fs::set_permissions(&path, fs::Permissions::from_mode(0o700)).unwrap();
    request(
        &dir,
        json!({"action":"write","name":"report.py","text":"print(1)","expectedText":"pass"}),
    )
    .unwrap();
    assert_eq!(path.metadata().unwrap().permissions().mode() & 0o777, 0o700);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn script_paths_require_one_portable_python_or_javascript_file_name() {
    let dir = scratch("names");
    for name in [
        "",
        ".js",
        "  .py",
        "notes.txt",
        "../outside.js",
        "/absolute.py",
        r"C:\test.js",
        r"..\other.py",
        "nested/t.py",
        "A:stream.py",
        "COM1.Py",
        "CON .file.js",
        "bad\0.py",
    ] {
        assert_eq!(
            script_path(&dir, name).unwrap_err(),
            "invalidName",
            "{name}"
        );
    }
    fs::remove_dir(dir).unwrap();
}

#[cfg(unix)]
#[test]
fn links_cannot_redirect_a_library_command() {
    use std::os::unix::fs::symlink;
    let root = scratch("links");
    let dir = root.join("Scripts");
    fs::create_dir(&dir).unwrap();
    let target = root.join("outside.py");
    fs::write(&target, "keep").unwrap();
    symlink(&target, dir.join("alias.py")).unwrap();
    assert_eq!(list(&dir).unwrap()["files"], json!([]));
    assert_eq!(path_to_show(&dir, "alias.py").unwrap_err(), "invalidName");
    for action in ["read", "write", "rename", "delete"] {
        let linked = json!({"action":action,"name":"alias.py","text":"new","expectedText":"keep","newName":"new.py"});
        assert_eq!(request(&dir, linked).unwrap_err(), "invalidName");
    }
    symlink(&root, root.join("linked-folder")).unwrap();
    assert_eq!(
        path_to_show(&root.join("linked-folder"), "outside.py").unwrap_err(),
        "unavailable"
    );
    assert_eq!(
        Request::List
            .execute(&root.join("linked-folder"))
            .unwrap_err(),
        "unavailable"
    );
    assert_eq!(fs::read_to_string(&target).unwrap(), "keep");
    assert!(dir.join("alias.py").is_symlink());
    fs::remove_dir_all(root).unwrap();
}
