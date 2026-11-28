//! Builds the Tauri app and packs the bundled materials into it.
//!
//! The materials the app writes into the Materials folder on its first run (`agf/`, `library/`,
//! `rii-db.zip` and its manifest, 23 MB) are read from a seed folder at build time and embedded
//! in the exe, so that one file can be copied to a PC without the repository. The folder is the one
//! `tools/gen_material_seed.mjs` of the JavaScript app writes (`npm run seed`, into `build/seed`);
//! it is `TFSTUDIO_SEED_DIR` when that is set, else `build/seed` of the JavaScript app's checkout
//! next to this repository. A build that finds none embeds nothing and says so.

use std::io::Write;
use std::path::{Path, PathBuf};

#[path = "src/host/seed_archive.rs"]
mod seed_archive;

const SEED_VARIABLE: &str = "TFSTUDIO_SEED_DIR";

fn main() {
    tauri_build::build();
    embed_seed();
    embed_script_runtime();
    embed_manual();
}

fn embed_manual() {
    let dist = Path::new("../../docs-site/dist");
    println!("cargo:rerun-if-changed={}", dist.display());
    let out = PathBuf::from(std::env::var_os("OUT_DIR").expect("OUT_DIR is set by cargo"));
    let file = std::fs::File::create(out.join("manual.zip")).expect("create the manual archive");
    if !dist.join("index.html").is_file() {
        return;
    }
    let mut files = Vec::new();
    read_tree(dist, "", &mut files);
    let mut archive = zip::ZipWriter::new(file);
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);
    for (name, contents) in files {
        archive.start_file(name, options).expect("add a manual file");
        archive.write_all(&contents).expect("write the manual file");
    }
    archive.finish().expect("finish the manual archive");
}

fn embed_script_runtime() {
    let root = Path::new("script-runtime");
    let out = PathBuf::from(std::env::var_os("OUT_DIR").expect("OUT_DIR is set by cargo"));
    println!("cargo:rerun-if-changed=script-runtime/source");
    let mut files = Vec::new();
    read_tree(&root.join("source"), "", &mut files);
    std::fs::write(out.join("script-sources.bin"), seed_archive::pack(&files))
        .expect("write the packaged script sources");

    let os = std::env::var("CARGO_CFG_TARGET_OS").expect("Cargo target OS");
    let arch = std::env::var("CARGO_CFG_TARGET_ARCH").expect("Cargo target architecture");
    let node = root.join("staged").join(format!("{os}-{arch}"));
    let files = staged_node_files(&node, os == "windows");
    let staged = if files.is_empty() {
        Vec::new()
    } else {
        seed_archive::pack(&files)
    };
    std::fs::write(out.join("script-node.bin"), staged).expect("write the packaged Node runtime");
}

fn staged_node_files(dir: &Path, windows: bool) -> Vec<(String, Vec<u8>)> {
    let names: &[&str] = if windows {
        &["node.zip"]
    } else {
        &["node", "LICENSE"]
    };
    // Cargo checks can run before the optional Tauri staging hook.
    if !dir.join(names[0]).exists() {
        if let Some(nearest) = dir.ancestors().find(|path| path.is_dir()) {
            println!("cargo:rerun-if-changed={}", nearest.display());
        }
        return Vec::new();
    }
    names
        .iter()
        .map(|&name| {
            let path = dir.join(name);
            println!("cargo:rerun-if-changed={}", path.display());
            assert!(
                std::fs::symlink_metadata(&path).is_ok_and(|metadata| metadata.is_file()),
                "the staged Node file {} must be a regular file",
                path.display()
            );
            let bytes = std::fs::read(&path).unwrap_or_else(|error| {
                panic!(
                    "cannot read the staged Node file {}: {error}",
                    path.display()
                )
            });
            (name.to_owned(), bytes)
        })
        .collect()
}

fn seed_dir() -> Option<PathBuf> {
    let checkout = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../TFStudio Open-source GH/TFStudio/build/seed");
    std::env::var_os(SEED_VARIABLE)
        .map(PathBuf::from)
        .into_iter()
        .chain([checkout])
        .find(|dir| dir.is_dir())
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
    let mut files = Vec::new();
    match seed_dir() {
        Some(dir) => {
            println!("cargo:rerun-if-changed={}", dir.display());
            read_tree(&dir, "", &mut files);
        }
        None => {
            println!("cargo:warning=no materials seed found: this exe will not carry the bundled materials. Run `npm run seed` in the JavaScript app, or set {SEED_VARIABLE}.");
            // A seed made later is noticed through the nearest folder of its place that exists:
            // a path that is not there makes cargo run this script on every build.
            let place = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../TFStudio Open-source GH/TFStudio/build/seed");
            if let Some(nearest) = place.ancestors().find(|dir| dir.is_dir()) {
                println!("cargo:rerun-if-changed={}", nearest.display());
            }
        }
    }
    let out = PathBuf::from(std::env::var_os("OUT_DIR").expect("OUT_DIR is set by cargo")).join("materials-seed.bin");
    std::fs::write(&out, seed_archive::pack(&files)).expect("the seed blob can be written");
}
