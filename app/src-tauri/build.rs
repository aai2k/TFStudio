//! Builds the Tauri app and packs the bundled materials into it.
//!
//! The materials the app writes into the Materials folder on its first run (`agf/`, `library/`,
//! `rii-db.zip` and its manifest) are compressed separately at build time and embedded
//! in the exe, so that one file can be copied to a PC without the repository. A normal build
//! prepares the pinned seed in the build cache. Packaging can supply the same seed as an artifact
//! through `TFSTUDIO_SEED_DIR`.

use std::io::Read;
use std::path::{Path, PathBuf};

#[path = "src/host/seed_archive.rs"]
mod seed_archive;
#[path = "build/compression.rs"]
mod compression;

const SEED_VARIABLE: &str = "TFSTUDIO_SEED_DIR";

fn main() {
    if std::env::var("CARGO_CFG_TARGET_ARCH").as_deref() == Ok("wasm32") {
        return;
    }
    tauri_build::build();
    embed_seed();
    embed_python_client();
    embed_panoramas();
    embed_manual();
}

// The browser demo still serves the original gzip files. Desktop reuses
// the material decoder and inflates just the requested preset and resolution.
fn embed_panoramas() {
    let source = Path::new("../src/features/coatingAppearance/environments");
    println!("cargo:rerun-if-changed={}", source.display());
    let mut files = Vec::new();
    read_tree(source, "", &mut files);
    files.retain(|(name, _)| name.ends_with(".rgb9e5"));
    for (name, bytes) in &mut files {
        let mut rows = Vec::new();
        flate2::read::GzDecoder::new(bytes.as_slice())
            .read_to_end(&mut rows)
            .unwrap_or_else(|error| panic!("cannot read {name}: {error}"));
        *bytes = compression::compress(&rows);
    }
    let out = PathBuf::from(std::env::var_os("OUT_DIR").expect("OUT_DIR is set by cargo"));
    std::fs::write(out.join("panoramas.bin"), seed_archive::pack(&files))
        .expect("write the Appearance panoramas");
}

fn embed_manual() {
    let dist = Path::new("../../docs-site/dist");
    println!("cargo:rerun-if-changed={}", dist.display());
    let out = PathBuf::from(std::env::var_os("OUT_DIR").expect("OUT_DIR is set by cargo"));
    let mut files = Vec::new();
    if dist.join("index.html").is_file() {
        read_tree(dist, "", &mut files);
        compression::compress_manual(&mut files);
    }
    std::fs::write(out.join("manual.bin"), seed_archive::pack(&files))
        .expect("write the manual archive");
}

fn embed_python_client() {
    let source = Path::new("script-runtime/source");
    let out = PathBuf::from(std::env::var_os("OUT_DIR").expect("OUT_DIR is set by cargo"));
    println!("cargo:rerun-if-changed=script-runtime/source/python");
    println!("cargo:rerun-if-changed=script-runtime/source/LICENSE");
    let license = std::fs::read(source.join("LICENSE")).expect("read the API license");
    let mut files = vec![("LICENSE".to_owned(), license)];
    read_tree(&source.join("python/tfstudio"), "python/tfstudio", &mut files);
    files.retain(|(name, _)| name == "LICENSE" || name.ends_with(".py"));
    std::fs::write(out.join("script-sources.bin"), seed_archive::pack(&files))
        .expect("write the packaged Python sources");
}

fn seed_dir() -> PathBuf {
    if let Some(dir) = std::env::var_os(SEED_VARIABLE).map(PathBuf::from) {
        assert!(
            complete_seed(&dir),
            "{SEED_VARIABLE} does not contain a complete materials seed: {}",
            dir.display()
        );
        return dir;
    }
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let script = root.join("tools/prepare-material-seed.mjs");
    println!("cargo:rerun-if-changed={}", script.display());
    let dir = root.join("target/material-seed/bundled");
    if complete_seed(&dir) {
        return dir;
    }
    let output = std::process::Command::new("node")
        .arg(script)
        .arg(&dir)
        .output();
    match output {
        Ok(output) if output.status.success() => dir,
        Ok(output) => {
            eprint!("{}", String::from_utf8_lossy(&output.stderr));
            panic!(
                "Could not prepare the bundled materials. Check Git access or set {SEED_VARIABLE} to a complete seed."
            );
        }
        Err(err) => panic!(
            "Could not start Node to prepare the bundled materials: {err}. Set {SEED_VARIABLE} to use a prepared seed."
        ),
    }
}

fn complete_seed(dir: &Path) -> bool {
    [
        "agf/schott2025.AGF",
        "library/library_coatings.catalog.json",
        "library/library_substrates.catalog.json",
        "rii-db.zip",
        "rii-db.manifest.json",
    ]
    .iter()
    .all(|name| {
        dir.join(name)
            .metadata()
            .is_ok_and(|file| file.is_file() && file.len() > 0)
    })
}

/// Every file below `dir` as (name with `/` between folders, bytes), in a fixed order.
fn read_tree(dir: &Path, prefix: &str, into: &mut Vec<(String, Vec<u8>)>) {
    let mut entries: Vec<_> = std::fs::read_dir(dir)
        .unwrap_or_else(|e| panic!("cannot read the asset folder {}: {e}", dir.display()))
        .filter_map(Result::ok)
        .collect();
    entries.sort_by_key(std::fs::DirEntry::file_name);
    for entry in entries {
        let name = entry.file_name().to_string_lossy().into_owned();
        let full = if prefix.is_empty() { name } else { format!("{prefix}/{name}") };
        if entry.path().is_dir() {
            read_tree(&entry.path(), &full, into);
        } else {
            let bytes = std::fs::read(entry.path())
                .unwrap_or_else(|e| panic!("cannot read {}: {e}", entry.path().display()));
            into.push((full, bytes));
        }
    }
}

fn embed_seed() {
    println!("cargo:rerun-if-env-changed={SEED_VARIABLE}");
    let dir = seed_dir();
    println!("cargo:rerun-if-changed={}", dir.display());
    let mut files = Vec::new();
    read_tree(&dir, "", &mut files);
    compression::compress_materials(&mut files);
    let out = PathBuf::from(std::env::var_os("OUT_DIR").expect("OUT_DIR is set by cargo")).join("materials-seed.bin");
    std::fs::write(&out, seed_archive::pack(&files)).expect("the seed blob can be written");
}
