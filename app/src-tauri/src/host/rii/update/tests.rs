use super::*;
use crate::host::rii::tests::{archive, scratch};
use crate::host::rii::{read_local, status, write_local};

fn upstream(catalog: &str) -> Vec<u8> {
    archive(&[
        ("database-main/database/catalog-nk.yml", catalog),
        ("database-main/database/data/lab/nk/measured.yml", "DATA: []"),
    ])
}

#[test]
fn explicit_refresh_keeps_the_previous_tree_and_every_existing_sibling() {
    let materials = scratch("snapshots");
    let mirror = materials.join("refractiveindex-db");
    fs::create_dir_all(mirror.join("data/lab/nk")).unwrap();
    let page = mirror.join("data/lab/nk/measured.yml");
    fs::write(&page, "edited optical measurements").unwrap();
    fs::write(mirror.join("extra.csv"), b"460,2.016\r\n").unwrap();
    fs::write(mirror.join("catalog-nk.yml"), b"[broken catalogue").unwrap();
    fs::write(mirror.join("manifest.json"), b"{partial").unwrap();
    fs::hard_link(&page, materials.join("my-measurements")).unwrap();
    let siblings = [
        mirror.with_extension("new"),
        mirror.with_extension("old"),
        mirror.with_extension("previous"),
    ];
    for folder in &siblings {
        fs::create_dir(folder).unwrap();
        fs::write(folder.join("mine"), b"my files").unwrap();
    }
    fs::write(mirror.with_extension("previous-2"), b"another file").unwrap();

    let updated = install_database(&upstream("- SHELF: main"), &mirror, &|_| {}).unwrap();
    let previous = updated.previous.unwrap();
    assert_eq!(previous, mirror.with_extension("previous-3"));
    assert_eq!(status(&mirror)["previousMirror"], json!(previous));
    assert_eq!(fs::read(mirror.join("data/lab/nk/measured.yml")).unwrap(), b"DATA: []");
    assert_eq!(
        fs::read(previous.join("data/lab/nk/measured.yml")).unwrap(),
        b"edited optical measurements"
    );
    assert_eq!(fs::read(previous.join("extra.csv")).unwrap(), b"460,2.016\r\n");
    assert_eq!(fs::read(previous.join("manifest.json")).unwrap(), b"{partial");
    fs::write(materials.join("my-measurements"), b"confirm same hard link").unwrap();
    assert_eq!(
        fs::read(previous.join("data/lab/nk/measured.yml")).unwrap(),
        b"confirm same hard link"
    );
    for folder in &siblings {
        assert_eq!(fs::read(folder.join("mine")).unwrap(), b"my files");
    }
    assert_eq!(fs::read(mirror.with_extension("previous-2")).unwrap(), b"another file");
    fs::remove_dir_all(materials).unwrap();
}

#[test]
fn failed_publication_restores_the_old_tree_or_identifies_its_recovery_folder() {
    let materials = scratch("rollback");
    let mirror = materials.join("refractiveindex-db");
    let backup = mirror.with_extension("previous");
    fs::create_dir(&mirror).unwrap();
    fs::write(mirror.join("my.yml"), b"original").unwrap();
    let missing = materials.join("missing staged directory");
    let error = replace_mirror(&mirror, |_| publish_directory(&missing, &mirror));
    assert!(error.is_err());
    assert_eq!(fs::read(mirror.join("my.yml")).unwrap(), b"original");
    assert!(!backup.exists());
    let error = replace_mirror(&mirror, |_| {
        fs::create_dir(&mirror)?;
        fs::write(mirror.join("external-change"), b"new work")?;
        publish_directory(&missing, &mirror)
    })
    .unwrap_err();
    assert!(error.contains(&*backup.to_string_lossy()));
    assert_eq!(fs::read(backup.join("my.yml")).unwrap(), b"original");
    assert_eq!(fs::read(mirror.join("external-change")).unwrap(), b"new work");
    fs::remove_dir_all(materials).unwrap();
}

#[test]
fn damaged_downloads_and_a_regular_file_at_the_mirror_path_are_preserved() {
    let materials = scratch("broken-snapshot");
    let mirror = materials.join("refractiveindex-db");
    fs::write(&mirror, b"unrelated document").unwrap();
    let error = install_database(&upstream("- SHELF: main"), &mirror, &|_| {}).unwrap_err();
    assert!(error.contains("plain directory"));
    assert_eq!(fs::read(&mirror).unwrap(), b"unrelated document");
    fs::remove_file(&mirror).unwrap();
    fs::create_dir(&mirror).unwrap();
    fs::write(mirror.join("mine.yml"), b"my data").unwrap();
    for zip in [
        b"incomplete zip".to_vec(),
        upstream("["),
        upstream("- DIVIDER: no shelves"),
    ] {
        assert!(install_database(&zip, &mirror, &|_| {}).is_err());
        assert_eq!(fs::read(mirror.join("mine.yml")).unwrap(), b"my data");
    }
    assert_eq!(fs::read_dir(&materials).unwrap().count(), 1);
    fs::remove_dir_all(materials).unwrap();
}

#[test]
fn an_unparseable_local_page_survives_a_successful_network_fallback() {
    let materials = scratch("cache-edits");
    let mirror = materials.join("refractiveindex-db");
    fs::create_dir_all(mirror.join("data")).unwrap();
    let source = materials.join("measurement");
    fs::write(&source, b"DATA: [unfinished").unwrap();
    fs::hard_link(&source, mirror.join("data/page.yml")).unwrap();
    assert_eq!(read_local(&mirror, "data/page.yml")["success"], false);
    assert_eq!(write_local(&mirror, "data/page.yml", "DATA: []")["success"], true);
    assert_eq!(fs::read(&source).unwrap(), b"DATA: [unfinished");
    assert_eq!(fs::read(mirror.join("data/page.yml")).unwrap(), b"DATA: [unfinished");
    assert_eq!(write_local(&mirror, "data/new.yml", "DATA: []")["success"], true);
    assert_eq!(fs::read(mirror.join("data/new.yml")).unwrap(), b"DATA: []");
    fs::remove_dir_all(materials).unwrap();
}

#[cfg(unix)]
#[test]
fn root_and_nested_directory_links_do_not_receive_downloads() {
    let root = scratch("linked-mirror");
    let mirror = root.join("refractiveindex-db");
    let shared = root.join("shared");
    fs::create_dir(&shared).unwrap();
    std::os::unix::fs::symlink(&shared, &mirror).unwrap();
    assert!(install_database(&upstream("- SHELF: main"), &mirror, &|_| {}).is_err());
    assert_eq!(write_local(&mirror, "page.yml", "DATA: []")["success"], false);
    fs::remove_file(&mirror).unwrap();
    fs::create_dir(&mirror).unwrap();
    std::os::unix::fs::symlink(&shared, mirror.join("data")).unwrap();
    assert_eq!(write_local(&mirror, "data/page.yml", "DATA: []")["success"], false);
    let previous = install_database(&upstream("- SHELF: main"), &mirror, &|_| {})
        .unwrap()
        .previous
        .unwrap();
    assert_eq!(fs::read_link(previous.join("data")).unwrap(), shared);
    assert_eq!(fs::read_dir(&shared).unwrap().count(), 0);
    fs::remove_dir_all(root).unwrap();
}
