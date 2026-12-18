use crate::host::seed_archive::Archive;
use std::fs::{self, DirBuilder};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

static COUNT: AtomicU64 = AtomicU64::new(0);
const SOURCES: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/script-sources.bin"));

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

    pub fn stage_python(&self) -> io::Result<()> {
        let group = "python/tfstudio";
        let archive = Archive::parse(SOURCES).expect("script source archive");
        let dir = self.0.join(group);
        fs::create_dir_all(&dir)?;
        for name in archive.names_in(group) {
            let bytes = archive
                .get(&format!("{group}/{name}"))
                .expect("script source");
            fs::write(dir.join(name), bytes)?;
        }
        Ok(())
    }

    pub fn root(&self) -> &Path {
        &self.0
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

#[cfg(test)]
#[test]
fn script_archive_contains_python_and_no_node_runtime_or_renderer() {
    let archive = Archive::parse(SOURCES).unwrap();
    assert!(archive.get("LICENSE").is_some());
    assert!(archive.get("python/tfstudio/_console.py").is_some());
    assert!(archive.get("node").is_none());
    assert!(archive.get("node.exe").is_none());
    assert!(archive.names_in("javascript").is_empty());
    assert!(archive.names_in("appearance").is_empty());
}
