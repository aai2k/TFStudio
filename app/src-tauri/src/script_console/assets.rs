use crate::host::seed_archive::Archive;
use std::fs::{self, DirBuilder};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

static COUNT: AtomicU64 = AtomicU64::new(0);
const SOURCES: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/script-sources.bin"));
#[cfg(not(feature = "webview-scripts"))]
const NODE: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/script-node.bin"));

pub struct Assets(PathBuf);

impl Assets {
    pub fn create() -> io::Result<Self> {
        let builder = private_directory();
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let count = COUNT.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "tfstudio-script-{}-{now}-{count}",
            std::process::id()
        ));
        builder.create(&dir)?;
        Ok(Self(dir))
    }

    pub fn stage(&self, group: &str) -> io::Result<PathBuf> {
        let archive = Archive::parse(SOURCES).expect("script source archive");
        let dir = self.0.join(group);
        fs::create_dir_all(&dir)?;
        for name in archive.names_in(group) {
            let bytes = archive
                .get(&format!("{group}/{name}"))
                .expect("script source");
            fs::write(dir.join(name), bytes)?;
        }
        Ok(dir)
    }

    pub fn root(&self) -> &Path {
        &self.0
    }

    #[cfg(not(feature = "webview-scripts"))]
    pub fn node(&self) -> io::Result<PathBuf> {
        let archive = Archive::parse(NODE).ok_or_else(|| {
            io::Error::other(
                "The build is missing the JavaScript runtime. Stage Node before building TFStudio.",
            )
        })?;
        let executable = self.0.join(if cfg!(windows) { "node.exe" } else { "node" });
        for (name, path) in [
            ("node", executable.clone()),
            ("LICENSE", self.0.join("LICENSE.node")),
        ] {
            let bytes = archive
                .get(name)
                .ok_or_else(|| io::Error::other(format!("Missing Node runtime file {name}")))?;
            zstd::stream::copy_decode(bytes, fs::File::create(path)?)?;
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&executable, fs::Permissions::from_mode(0o700))?;
        }
        Ok(executable)
    }
}

fn private_directory() -> DirBuilder {
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        let mut builder = DirBuilder::new();
        builder.mode(0o700);
        builder
    }
    #[cfg(not(unix))]
    DirBuilder::new()
}

impl Drop for Assets {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[cfg(all(test, feature = "webview-scripts"))]
#[test]
fn webview_package_keeps_python_and_drops_the_node_entries() {
    let archive = Archive::parse(SOURCES).unwrap();
    assert!(archive.get("LICENSE").is_some());
    assert!(archive.get("python/tfstudio/_console.py").is_some());
    assert!(archive.names_in("javascript").is_empty());
    assert!(archive.names_in("appearance").is_empty());
}
