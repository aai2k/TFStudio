use super::*;
use std::fs;

struct Profile(PathBuf);

impl Profile {
    fn new(name: &str) -> Self {
        let root = std::env::temp_dir().join(format!("tf-documents-{}-{name}", std::process::id()));
        fs::create_dir(&root).unwrap();
        Self(root)
    }

    fn settings(&self) -> PathBuf {
        self.0.join("settings.json")
    }

    fn write(&self, value: &Value) {
        fs::write(self.settings(), serde_json::to_vec_pretty(value).unwrap()).unwrap();
    }

    fn read(&self) -> Value {
        serde_json::from_slice(&fs::read(self.settings()).unwrap()).unwrap()
    }

    fn launch(&self, documents: &Path) -> UserPaths {
        UserPaths::for_desktop(self.settings(), documents, &self.0.join("Program"), false)
    }
}

impl Drop for Profile {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap();
    }
}

fn existing_tree(root: &Path) -> PathBuf {
    fs::create_dir_all(root.join("Materials")).unwrap();
    fs::create_dir_all(root.join("Projects/Old")).unwrap();
    let file = root.join("Projects/Old/Coating.tfs");
    fs::write(&file, br#"{ "name": "Coating", "notes": "keep this exact text" }"#).unwrap();
    file
}

#[test]
fn redirected_documents_keeps_the_existing_projects_and_all_settings() {
    let profile = Profile::new("redirected");
    let old = profile.0.join("OneDrive").join("Documents");
    let data = old.join("TFStudio");
    let project = existing_tree(&data);
    let before = fs::read(&project).unwrap();
    let docs = profile.0.join("Documents");
    profile.write(&json!({
        "folders": { "projects": "old folder path", "materials": "old catalog path" },
        "lastDocuments": old, "lastDataFolder": data, "custom": { "nested": ["preserve"] }
    }));

    let mut paths = profile.launch(&docs);
    assert_eq!(paths.root, data);
    assert_eq!(
        paths.take_notices(),
        [json!({ "code": "documentsMoved", "folder": data, "documents": docs })]
    );
    assert!(paths.take_notices().is_empty());
    assert!(!docs.join("TFStudio").exists());
    assert_eq!(fs::read(project).unwrap(), before);
    assert_eq!(
        profile.read(),
        json!({
            "folders": { "projects": "old folder path", "materials": "old catalog path", "root": data },
            "lastDocuments": docs, "lastDataFolder": data, "custom": { "nested": ["preserve"] }
        })
    );

    let mut formatted = fs::read(profile.settings()).unwrap();
    formatted.extend_from_slice(b"\r\n\r\n");
    fs::write(profile.settings(), &formatted).unwrap();
    let mut next = profile.launch(&docs);
    assert_eq!(next.root, data);
    assert!(next.take_notices().is_empty());
    assert_eq!(fs::read(profile.settings()).unwrap(), formatted);
}

#[test]
fn changing_documents_requires_both_an_existing_data_tree_and_a_previous_documents_record() {
    let profile = Profile::new("record");
    let docs = profile.0.join("Documents");
    let data = profile.0.join("old-data");
    let old_docs = profile.0.join("old-documents");
    existing_tree(&data);
    let default = docs.join("TFStudio");
    for settings in [
        json!({ "lastDataFolder": data }),
        json!({ "lastDocuments": docs, "lastDataFolder": data }),
        json!({ "lastDocuments": old_docs, "lastDataFolder": profile.0.join("missing") }),
    ] {
        profile.write(&settings);
        let mut paths = profile.launch(&docs);
        assert_eq!(paths.root, default);
        assert!(paths.take_notices().is_empty());
    }
    fs::remove_dir(data.join("Materials")).unwrap();
    profile.write(&json!({ "lastDocuments": old_docs, "lastDataFolder": data }));
    assert_eq!(profile.launch(&docs).root, default);
}

#[test]
fn an_offline_chosen_folder_survives_the_update_and_is_used_when_it_returns() {
    let profile = Profile::new("offline");
    let docs = profile.0.join("Documents");
    let default = docs.join("TFStudio");
    let offline = profile.0.join("Program").join("Archive");
    let previous = profile.0.join("previous-data");
    existing_tree(&previous);
    let folders = json!({ "root": "Archive", "projects": "preserve this path" });
    profile.write(
        &json!({ "folders": folders, "lastDocuments": profile.0.join("old-documents"), "lastDataFolder": previous }),
    );
    let mut paths = profile.launch(&docs);
    assert_eq!(paths.root, default);
    assert_eq!(
        paths.take_notices(),
        [json!({ "code": "notFound", "folder": offline, "active": default })]
    );
    assert_eq!(profile.read()["folders"], folders);
    assert_eq!(profile.read()["lastDataFolder"], json!(default));
    assert!(!offline.exists());
    let project = existing_tree(&offline);
    let before = fs::read(&project).unwrap();
    let mut reconnected = profile.launch(&docs);
    assert_eq!(reconnected.root, offline);
    assert!(reconnected.take_notices().is_empty());
    assert_eq!(fs::read(project).unwrap(), before);
    assert_eq!(profile.read()["folders"], folders);
}

#[test]
fn startup_distinguishes_a_missing_default_from_an_unusable_one() {
    let profile = Profile::new("default");
    let docs = profile.0.join("Documents");
    let data = docs.join("TFStudio");
    let project = existing_tree(&data);
    let before = fs::read(project).unwrap();
    let renamed = docs.join("TFStudio archive");
    fs::rename(&data, &renamed).unwrap();
    profile.write(&json!({ "lastDataFolder": data, "lastDocuments": docs }));
    let mut paths = profile.launch(&docs);
    assert_eq!(
        paths.take_notices(),
        [json!({ "code": "createdEmpty", "folder": data })]
    );
    assert!(data.join("Projects").is_dir());
    assert_eq!(fs::read(renamed.join("Projects/Old/Coating.tfs")).unwrap(), before);

    let blocked_docs = profile.0.join("not-mounted");
    fs::write(&blocked_docs, b"this is a file").unwrap();
    let unknown = profile.0.join("unavailable");
    profile.write(&json!({ "lastDataFolder": unknown, "lastDocuments": docs }));
    let mut blocked = profile.launch(&blocked_docs);
    let notices = blocked.take_notices();
    assert_eq!(notices.len(), 1);
    assert_eq!(notices[0]["code"], "defaultUnusable");
    assert_eq!(notices[0]["cause"], "notFound");
    assert_eq!(profile.read()["lastDataFolder"], json!(unknown));
    assert_eq!(fs::read(blocked_docs).unwrap(), b"this is a file");
}

#[test]
fn startup_leaves_unreadable_settings_intact() {
    let profile = Profile::new("malformed");
    let docs = profile.0.join("Documents");
    for bytes in [&b"{ broken"[..], &b"[]"[..]] {
        fs::write(profile.settings(), bytes).unwrap();
        assert!(profile.launch(&docs).root.is_dir());
        assert_eq!(fs::read(profile.settings()).unwrap(), bytes);
    }
}

#[test]
fn an_installer_relocation_keeps_the_exact_existing_data_tree_on_later_launches() {
    let profile = Profile::new("installed-relocation");
    let docs = profile.0.join("Documents");
    let old_data = profile.0.join("Install A").join("Field coatings");
    let old_project = existing_tree(&old_data);
    let bytes = fs::read(&old_project).unwrap();
    let new_exe = profile.0.join("Install B");
    let legacy = json!({
        "folders": { "root": "Field coatings", "extra": "retain me" }, "lastDocuments": docs,
        "lastDataFolder": old_data, "unknown": { "arr": [true, 17] }
    });
    profile.write(&legacy);
    let before = fs::read(profile.settings()).unwrap();
    let api = UserPaths::resolve(profile.settings(), &docs, &new_exe, Some(&legacy), true);
    assert_eq!(api.root, old_data);
    assert_eq!(fs::read(profile.settings()).unwrap(), before);

    let active = UserPaths::for_desktop(profile.settings(), &docs, &new_exe, true);
    assert_eq!(active.root, old_data);
    assert!(active.rejected.is_none());
    assert!(!new_exe.join("Field coatings").exists());
    assert!(!docs.join("TFStudio").exists());
    let mut expected = legacy;
    expected["folders"]["root"] = json!(old_data);
    assert_eq!(profile.read(), expected);
    let persisted = fs::read(profile.settings()).unwrap();

    // Someone later creates a distinct tree below the new executable.
    let new_project = existing_tree(&new_exe.join("Field coatings"));
    fs::write(&new_project, b"independent work at B").unwrap();
    let next = UserPaths::for_desktop(profile.settings(), &docs, &new_exe, true);
    assert_eq!(next.root, old_data);
    assert_eq!(fs::read(&old_project).unwrap(), bytes);
    assert_eq!(fs::read(&new_project).unwrap(), b"independent work at B");
    assert_eq!(fs::read(profile.settings()).unwrap(), persisted);
}

#[test]
fn an_offline_install_relative_folder_reconnects_after_an_upgrade_to_another_directory() {
    let profile = Profile::new("installed-drive");
    let docs = profile.0.join("Documents");
    let new_exe = profile.0.join("Install B");
    let old = profile.0.join("Install A").join("Lab").join("Coatings");
    let saved = json!({ "folders": { "root": "Lab/Coatings" }, "lastDataFolder": old, "lastDocuments": docs });
    profile.write(&saved);
    let mut first = UserPaths::for_desktop(profile.settings(), &docs, &new_exe, true);
    assert_eq!(first.root, docs.join("TFStudio"));
    assert_eq!(first.take_notices()[0]["folder"], json!(old));
    assert_eq!(profile.read()["folders"]["root"], json!(old));
    assert_eq!(profile.read()["lastDataFolder"], json!(first.root));
    assert!(!old.exists() && !new_exe.join("Lab/Coatings").exists());

    let file = existing_tree(&old);
    let next = UserPaths::for_desktop(profile.settings(), &docs, &new_exe, true);
    assert_eq!(next.root, old);
    assert!(file.is_file());
    assert_eq!(profile.read()["lastDataFolder"], json!(old));
}

#[test]
fn moved_portables_follow_their_own_tree_and_installed_apps_keep_the_existing_tree() {
    let profile = Profile::new("relocation-choices");
    let docs = profile.0.join("Documents");
    let exe = profile.0.join("Install B");
    let old = profile.0.join("Install A").join("Lab").join("Coatings");
    let new = exe.join("Lab").join("Coatings");
    existing_tree(&old);
    existing_tree(&new);
    let settings = json!({ "folders": { "root": "Lab/Coatings" }, "lastDataFolder": old, "lastDocuments": docs });
    let read =
        |settings: &Value, installed| UserPaths::resolve(profile.settings(), &docs, &exe, Some(settings), installed);
    assert_eq!(read(&settings, true).root, old);
    assert_eq!(read(&settings, false).root, new);

    fs::rename(&old, profile.0.join("disconnected")).unwrap();
    assert_eq!(read(&settings, true).root, new);
    profile.write(&settings);
    assert_eq!(UserPaths::for_desktop(profile.settings(), &docs, &exe, false).root, new);
    assert_eq!(profile.read()["folders"]["root"], "Lab/Coatings");
    assert_eq!(profile.read()["lastDataFolder"], json!(new));

    let unrelated = profile.0.join("Other/Coatings");
    existing_tree(&unrelated);
    let mut mismatch = settings;
    mismatch["lastDataFolder"] = json!(unrelated);
    assert_eq!(read(&mismatch, true).root, new);
}
