//! Builds the Tauri app and packs the bundled materials into it.
//!
//! The materials the app writes into the Materials folder on its first run (`agf/`, `library/`,
//! `rii-db.zip` and its manifest) are compressed separately at build time and embedded
//! in the exe, so that one file can be copied to a PC without the repository. A normal build
//! prepares the pinned seed in the build cache. Packaging can supply the same seed as an artifact
//! through `TFSTUDIO_SEED_DIR`.

use std::io::Write;
use std::path::{Path, PathBuf};

#[path = "src/host/seed_archive.rs"]
mod seed_archive;
#[path = "build/compression.rs"]
mod compression;
#[path = "build/node_archive.rs"]
mod node_archive;

const SEED_VARIABLE: &str = "TFSTUDIO_SEED_DIR";

fn main() {
    if std::env::var("CARGO_CFG_TARGET_ARCH").as_deref() == Ok("wasm32") {
        return;
    }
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
    if cfg!(feature = "webview-scripts") {
        // Vite bundles both JavaScript entry points. Keep Python and the API license,
        // and ignore even a previously staged Node.
        files.retain(|(name, _)| !name.starts_with("javascript/"));
        std::fs::write(out.join("script-sources.bin"), seed_archive::pack(&files))
            .expect("write the packaged Python sources");
        return;
    }
    // The Tauri staging hook builds the headless renderer alongside Node.
    // Plain Cargo checks can run before either asset group exists.
    let appearance = root.join("staged/appearance");
    if appearance.is_dir() {
        println!("cargo:rerun-if-changed={}", appearance.display());
        // Only dev builds use a server instead of the embedded desktop assets.
        // In a package the renderer shares the window's panoramas and STEP importer.
        if tauri_build::is_dev() {
            read_tree(&appearance, "appearance", &mut files);
        } else {
            for name in ["renderer.cjs", "occt.cjs"] {
                let bytes = std::fs::read(appearance.join(name)).expect("staged appearance script");
                files.push((format!("appearance/{name}"), bytes));
            }
        }
    }
    std::fs::write(out.join("script-sources.bin"), seed_archive::pack(&files))
        .expect("write the packaged script sources");

    let os = std::env::var("CARGO_CFG_TARGET_OS").expect("Cargo target OS");
    let arch = std::env::var("CARGO_CFG_TARGET_ARCH").expect("Cargo target architecture");
    let node = root.join("staged").join(format!("{os}-{arch}"));
    let mut files = staged_node_files(&node, os == "windows");
    for (_, bytes) in &mut files {
        *bytes = compression::compress(bytes);
    }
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
    let mut files: Vec<_> = names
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
        .collect();
    if windows {
        let (_, zip) = files.pop().expect("Windows Node ZIP");
        return node_archive::windows_files(&zip);
    }
    files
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
