//! Material catalogs and the offline RefractiveIndex.info database bundled with the desktop app.
//! A stored catalog can contain measurements and edits even when its name or ID matches a
//! bundled catalog. Startup only adds missing catalogs and installs a mirror at an unused path.

use super::catalogs::Catalogs;
use super::design_file::parse_design_bytes;
use super::new_file::write_new;
use super::paths::temporary_sibling;
use super::seed_archive::Archive;
use std::borrow::Cow;
use std::collections::HashSet;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

mod mirror;
#[cfg(test)]
#[path = "../../build/compression.rs"]
mod compression;
pub use mirror::seed_rii_mirror;
pub(super) use mirror::{publish_directory, staging_directory};

/// Also read by older installations sharing this Materials folder.
pub const SEED_VERSION: &str = "3";

/// The environment variable that names a seed folder to use in place of the one in the exe.
pub const SEED_DIR_VARIABLE: &str = "TFSTUDIO_SEED_DIR";

/// The seed as the build script packed it; holds no file when the build found no seed.
static EMBEDDED: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/materials-seed.bin"));

/// Where the bundled materials are read from.
pub enum Seed {
    /// A folder with the files in it, as the seed generator writes them.
    Folder(PathBuf),
    /// The files packed into the exe.
    Embedded(Archive<'static>),
}

impl Seed {
    /// The seed of this run: the folder `TFSTUDIO_SEED_DIR` names, else the files in the exe; none
    /// when neither has any.
    pub fn find() -> Option<Self> {
        let folder = std::env::var_os(SEED_DIR_VARIABLE).map(PathBuf::from).filter(|dir| dir.is_dir());
        match folder {
            Some(dir) => Some(Self::Folder(dir)),
            None => Archive::parse(EMBEDDED).filter(|archive| !archive.is_empty()).map(Self::Embedded),
        }
    }

    /// The names of the files directly in the folder `sub`.
    fn names(&self, sub: &str) -> Vec<String> {
        match self {
            Self::Folder(dir) => std::fs::read_dir(dir.join(sub))
                .map(|read| {
                    read.filter_map(Result::ok)
                        .filter(|entry| entry.path().is_file())
                        .filter_map(|entry| entry.file_name().into_string().ok())
                        .collect()
                })
                .unwrap_or_default(),
            Self::Embedded(archive) => archive.names_in(sub).into_iter().map(str::to_owned).collect(),
        }
    }

    /// Embedded files are individual Zstd frames. Folder overrides are plain files.
    fn stored(&self, name: &str) -> Option<Cow<'_, [u8]>> {
        match self {
            Self::Folder(dir) => std::fs::read(dir.join(name)).ok().map(Cow::Owned),
            Self::Embedded(archive) => archive.get(name).map(Cow::Borrowed),
        }
    }

    fn read(&self, name: &str) -> io::Result<Vec<u8>> {
        let bytes = self.stored(name).ok_or_else(|| io::Error::other(format!("Missing seed file {name}")))?;
        match self {
            Self::Folder(_) => Ok(bytes.into_owned()),
            Self::Embedded(_) => zstd::decode_all(bytes.as_ref()),
        }
    }
}

pub(super) fn is_link(metadata: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        use windows::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;
        metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT.0 != 0
    }
    #[cfg(not(windows))]
    {
        metadata.is_symlink()
    }
}

pub(super) fn plain_directory(dir: &Path) -> io::Result<()> {
    fs::create_dir_all(dir)?;
    let metadata = fs::symlink_metadata(dir)?;
    if metadata.is_dir() && !is_link(&metadata) {
        Ok(())
    } else {
        Err(io::Error::other(format!("Expected a directory at {}", dir.display())))
    }
}

fn catalog_id(bytes: &[u8]) -> Option<String> {
    parse_design_bytes(bytes).ok()?.get("id")?.as_str().map(str::to_owned)
}

fn library_ids(dir: &Path) -> io::Result<HashSet<String>> {
    let mut ids = HashSet::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        if entry.file_name().to_string_lossy().ends_with(".catalog.json")
            && entry.file_type()?.is_file()
            && let Some(id) = catalog_id(&fs::read(entry.path())?)
        {
            ids.insert(id);
        }
    }
    Ok(ids)
}

fn write_missing(path: &Path, bytes: &[u8]) -> io::Result<()> {
    match write_new(path, bytes) {
        Err(err) if err.kind() == io::ErrorKind::AlreadyExists => Ok(()),
        result => result,
    }
}

fn seed_source(seed: &Seed, materials: &Path, sub: &str) -> io::Result<bool> {
    let mut names = seed.names(sub);
    if names.is_empty() {
        return Ok(false);
    }
    let to = materials.join(sub);
    plain_directory(&to)?;
    if sub == "agf" {
        let removed = Catalogs { dir: materials.to_path_buf() }.removed_agf_files();
        names.retain(|n| !removed.contains(&n.to_lowercase()));
    }
    // A renamed catalog already supplies its ID under the user's filename.
    names.retain(|name| to.join(name).symlink_metadata().is_err());
    let mut ids = if sub == "library" && !names.is_empty() { library_ids(&to)? } else { HashSet::new() };
    for name in names {
        let target = to.join(&name);
        let bytes = seed.read(&format!("{sub}/{name}"))?;
        if sub == "library" && catalog_id(&bytes).is_some_and(|id| !ids.insert(id)) {
            continue;
        }
        write_missing(&target, &bytes)?;
    }
    Ok(true)
}

fn record_seed_version(marker: &Path) -> io::Result<()> {
    match fs::symlink_metadata(marker) {
        Err(err) if err.kind() == io::ErrorKind::NotFound => return write_missing(marker, SEED_VERSION.as_bytes()),
        Err(err) => return Err(err),
        Ok(metadata) if !metadata.is_file() || is_link(&metadata) => return Ok(()),
        Ok(_) => (),
    }
    // Recording the version also prevents an older app from refreshing edited catalogs on rollback.
    if !matches!(std::str::from_utf8(&fs::read(marker)?).ok().map(str::trim), Some("1" | "2")) {
        return Ok(());
    }
    let (tmp, mut file) = temporary_sibling(marker)?;
    let written = file.write_all(SEED_VERSION.as_bytes());
    drop(file);
    let result = written.and_then(|()| fs::rename(&tmp, marker));
    if result.is_err() {
        let _ = fs::remove_file(tmp);
    }
    result
}

/// Adds missing glass and library catalogs. The offline mirror is installed separately.
pub fn seed_catalogs(seed: &Seed, materials: &Path) {
    if plain_directory(materials).is_err() {
        return;
    }
    let agf = seed_source(seed, materials, "agf");
    let library = seed_source(seed, materials, "library");
    if let (Ok(glass_shipped), Ok(library_shipped)) = (agf, library)
        && (glass_shipped || library_shipped)
    {
        let _ = record_seed_version(&materials.join(".seed-version"));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::host::seed_archive::pack;
    use std::io::Cursor;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("tf-seed-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn mirror_zip() -> Vec<u8> {
        let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default();
        for (name, text) in [("catalog-nk.yml", "- SHELF: main"), ("data/main/Ag/nk/J.yml", "DATA: []")] {
            writer.start_file(name, options).unwrap();
            writer.write_all(text.as_bytes()).unwrap();
        }
        writer.finish().unwrap().into_inner()
    }

    /// The files of a seed, by name.
    fn seed_files(mirror_date: &str) -> Vec<(String, Vec<u8>)> {
        vec![
            ("agf/schott.AGF".to_owned(), b"CC Schott".to_vec()),
            ("library/coatings.catalog.json".to_owned(), br#"{"id":"library_coatings","materials":{}}"#.to_vec()),
            ("rii-db.zip".to_owned(), mirror_zip()),
            ("rii-db.manifest.json".to_owned(), format!(r#"{{"lastUpdated":"{mirror_date}"}}"#).into_bytes()),
        ]
    }

    /// The seed as a folder of files.
    fn seed_with(root: &Path, mirror_date: &str) -> Seed {
        let seed = root.join("seed");
        for (name, data) in seed_files(mirror_date) {
            let file = seed.join(&name);
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            std::fs::write(file, data).unwrap();
        }
        Seed::Folder(seed)
    }

    /// The seed as the exe holds it.
    fn packed(mirror_date: &str) -> Seed {
        let mut files = seed_files(mirror_date);
        compression::compress_materials(&mut files);
        embedded(&files)
    }

    fn embedded(files: &[(String, Vec<u8>)]) -> Seed {
        let blob: &'static [u8] = Box::leak(pack(files).into_boxed_slice());
        Seed::Embedded(Archive::parse(blob).unwrap())
    }

    #[test]
    fn the_first_run_writes_the_bundled_catalogs_and_the_mirror() {
        let root = scratch("first");
        for (seed, label) in [(seed_with(&root, "2026-05-01"), "folder"), (packed("2026-05-01"), "exe")] {
            let materials = root.join(format!("Materials-{label}"));
            seed_catalogs(&seed, &materials);
            seed_rii_mirror(&seed, &materials).unwrap();
            assert_eq!(fs::read(materials.join("agf/schott.AGF")).unwrap(), b"CC Schott", "{label}");
            let library = fs::read(materials.join("library/coatings.catalog.json")).unwrap();
            assert_eq!(library, br#"{"id":"library_coatings","materials":{}}"#, "{label}");
            assert_eq!(std::fs::read_to_string(materials.join(".seed-version")).unwrap(), SEED_VERSION);
            let mirror = materials.join("refractiveindex-db");
            assert_eq!(fs::read(mirror.join("catalog-nk.yml")).unwrap(), b"- SHELF: main", "{label}");
            assert_eq!(fs::read(mirror.join("data/main/Ag/nk/J.yml")).unwrap(), b"DATA: []", "{label}");
            assert_eq!(fs::read(mirror.join("manifest.json")).unwrap(), br#"{"lastUpdated":"2026-05-01"}"#);
        }
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn damaged_frames_are_rejected_on_install_and_skipped_for_existing_files() {
        let root = scratch("damaged");
        let mut files = seed_files("2026-05-01");
        compression::compress_materials(&mut files);
        for (_, bytes) in &mut files {
            *bytes.last_mut().unwrap() ^= 1;
        }
        let broken = embedded(&files);
        assert!(seed_source(&broken, &root, "library").is_err());
        assert!(seed_rii_mirror(&broken, &root).is_err());
        assert!(!root.join("library/coatings.catalog.json").exists());
        assert!(!root.join("refractiveindex-db").exists());

        let intact = packed("2026-05-01");
        seed_catalogs(&intact, &root);
        seed_rii_mirror(&intact, &root).unwrap();
        assert!(seed_source(&broken, &root, "library").unwrap());
        seed_rii_mirror(&broken, &root).unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn what_the_user_changed_survives_a_later_start_and_a_bump() {
        let root = scratch("kept");
        let seed = packed("2026-05-01");
        let materials = root.join("Materials");
        seed_catalogs(&seed, &materials);
        std::fs::write(materials.join("library/coatings.catalog.json"), r#"{"id":"library_coatings","edited":true}"#).unwrap();
        std::fs::write(materials.join("agf/schott.AGF"), "edited glass").unwrap();
        // The same version leaves both alone.
        seed_catalogs(&seed, &materials);
        assert!(std::fs::read_to_string(materials.join("library/coatings.catalog.json")).unwrap().contains("edited"));
        assert_eq!(std::fs::read_to_string(materials.join("agf/schott.AGF")).unwrap(), "edited glass");
        // Older seed metadata cannot establish who last wrote either catalog.
        std::fs::write(materials.join(".seed-version"), "2").unwrap();
        seed_catalogs(&seed, &materials);
        assert_eq!(std::fs::read_to_string(materials.join("agf/schott.AGF")).unwrap(), "edited glass");
        assert_eq!(std::fs::read_to_string(materials.join(".seed-version")).unwrap(), SEED_VERSION);
        assert!(std::fs::read_to_string(materials.join("library/coatings.catalog.json")).unwrap().contains("edited"));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_deleted_glass_catalog_does_not_come_back() {
        let root = scratch("removed");
        let seed = packed("2026-05-01");
        let materials = root.join("Materials");
        std::fs::create_dir_all(&materials).unwrap();
        Catalogs { dir: materials.clone() }.set_agf_files_removed(&["schott.AGF".to_owned()], true);
        seed_catalogs(&seed, &materials);
        assert!(!materials.join("agf/schott.AGF").exists());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_renamed_user_edited_catalog_keeps_its_path_and_supplies_its_id() {
        let root = scratch("renamed");
        let seed = packed("2026-05-01");
        let materials = root.join("Materials");
        std::fs::create_dir_all(materials.join("library")).unwrap();
        let edited = br#"{"id":"library_coatings","materials":{"my-layer":{"n":1.51}}}"#;
        std::fs::write(materials.join("library/old_name.catalog.json"), edited).unwrap();
        std::fs::write(materials.join("library/mine.catalog.json"), r#"{"id":"mine"}"#).unwrap();
        seed_catalogs(&seed, &materials);
        assert_eq!(fs::read(materials.join("library/old_name.catalog.json")).unwrap(), edited);
        assert!(materials.join("library/mine.catalog.json").is_file());
        assert!(!materials.join("library/coatings.catalog.json").exists());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn upgrades_keep_old_and_newer_mirrors_and_their_metadata() {
        let root = scratch("mirror");
        let seed = packed("2026-05-01");
        let materials = root.join("Materials");
        let mirror = materials.join("refractiveindex-db");
        std::fs::create_dir_all(&mirror).unwrap();
        std::fs::write(mirror.join("catalog-nk.yml"), "downloaded later").unwrap();
        std::fs::write(mirror.join("manifest.json"), r#"{"lastUpdated":"2026-09-01"}"#).unwrap();
        seed_rii_mirror(&seed, &materials).unwrap();
        assert_eq!(std::fs::read_to_string(mirror.join("catalog-nk.yml")).unwrap(), "downloaded later");
        std::fs::write(mirror.join("manifest.json"), r#"{"lastUpdated":"2026-01-01"}"#).unwrap();
        std::fs::write(mirror.join("my-measurements.yml"), "measured data").unwrap();
        let sibling = mirror.with_extension("new");
        fs::create_dir(&sibling).unwrap();
        fs::write(sibling.join("my-notes"), b"notes").unwrap();
        seed_rii_mirror(&seed, &materials).unwrap();
        assert_eq!(fs::read_to_string(mirror.join("catalog-nk.yml")).unwrap(), "downloaded later");
        assert_eq!(fs::read_to_string(mirror.join("manifest.json")).unwrap(), r#"{"lastUpdated":"2026-01-01"}"#);
        assert_eq!(fs::read_to_string(mirror.join("my-measurements.yml")).unwrap(), "measured data");
        assert_eq!(fs::read(sibling.join("my-notes")).unwrap(), b"notes");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn incomplete_mirror_archives_leave_the_destination_available_to_retry() {
        let root = scratch("retry");
        let seed = seed_with(&root, "2026-05-01");
        let materials = root.join("Materials");
        let archive = root.join("seed/rii-db.zip");
        fs::write(&archive, b"interrupted archive").unwrap();
        fs::create_dir_all(materials.join("refractiveindex-db.new")).unwrap();
        let sentinel = materials.join("refractiveindex-db.new/unrelated");
        fs::write(&sentinel, b"data").unwrap();
        assert!(seed_rii_mirror(&seed, &materials).is_err());
        assert_eq!(fs::read_dir(&materials).unwrap().count(), 1);
        fs::write(archive, mirror_zip()).unwrap();
        std::thread::scope(|scope| {
            for _ in 0..4 {
                scope.spawn(|| seed_rii_mirror(&seed, &materials).unwrap());
            }
        });
        assert_eq!(fs::read(&sentinel).unwrap(), b"data");
        assert_eq!(fs::read_dir(&materials).unwrap().count(), 2);
        assert!(materials.join("refractiveindex-db/data/main/Ag/nk/J.yml").is_file());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_missing_or_unrecognized_marker_does_not_rewrite_a_hardlinked_agf() {
        let root = scratch("marker");
        let materials = root.join("Materials");
        let seed = packed("2026-05-01");
        fs::create_dir_all(materials.join("agf")).unwrap();
        let original = root.join("source.agf");
        fs::write(&original, b"custom glass").unwrap();
        fs::hard_link(&original, materials.join("agf/schott.AGF")).unwrap();
        seed_catalogs(&seed, &materials);
        let marker = materials.join(".seed-version");
        assert_eq!(fs::read(&marker).unwrap(), SEED_VERSION.as_bytes());
        fs::write(&marker, b"other data").unwrap();
        seed_catalogs(&seed, &materials);
        assert_eq!(fs::read(&marker).unwrap(), b"other data");
        assert_eq!(fs::read(&original).unwrap(), b"custom glass");
        assert_eq!(fs::read(materials.join("agf/schott.AGF")).unwrap(), b"custom glass");
        fs::remove_dir_all(root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn seed_writes_do_not_follow_links_in_the_materials_folder() {
        use std::os::unix::fs::symlink;
        let root = scratch("symlinks");
        let seed = packed("2026-05-01");
        let materials = root.join("Materials");
        let external = root.join("external");
        fs::create_dir_all(&external).unwrap();
        fs::create_dir_all(&materials).unwrap();
        symlink(&external, materials.join("agf")).unwrap();
        symlink(&external, materials.join("refractiveindex-db")).unwrap();
        symlink(root.join("absent"), materials.join(".seed-version")).unwrap();
        seed_catalogs(&seed, &materials);
        seed_rii_mirror(&seed, &materials).unwrap();
        assert!(materials.join("library/coatings.catalog.json").is_file());
        assert!(materials.join(".seed-version").is_symlink());
        assert!(!root.join("absent").exists());
        assert_eq!(fs::read_dir(&external).unwrap().count(), 0);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn an_empty_seed_does_nothing() {
        let root = scratch("none");
        let blob: &'static [u8] = Box::leak(pack(&[]).into_boxed_slice());
        for seed in [Seed::Folder(root.join("no seed")), Seed::Embedded(Archive::parse(blob).unwrap())] {
            seed_catalogs(&seed, &root.join("Materials"));
            assert!(seed_rii_mirror(&seed, &root.join("Materials")).is_ok());
            assert!(!root.join("Materials/library").exists());
            assert!(!root.join("Materials/.seed-version").exists());
        }
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn the_seed_packed_into_this_build_is_the_whole_seed_or_nothing() {
        // With a seed folder at build time the exe carries the glass catalog, the coating catalogs and
        // the mirror; without one it carries none, and seeding does nothing.
        let Some(Seed::Embedded(archive)) = Seed::find().filter(|s| matches!(s, Seed::Embedded(_))) else { return };
        assert!(!archive.names_in("agf").is_empty());
        assert!(!archive.names_in("library").is_empty());
        assert!(archive.get("rii-db.zip").is_some_and(|zip| zip.len() > 1_000_000));
        assert!(archive.get("rii-db.manifest.json").is_some());
    }
}
