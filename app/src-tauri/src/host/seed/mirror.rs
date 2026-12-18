use super::{Seed, plain_directory};
use crate::host::rii::{mirror_dir, mirror_write_lock};
use ring::rand::{SecureRandom, SystemRandom};
use std::fs;
use std::io::{self, Cursor};
use std::path::{Component, Path, PathBuf};

/// Creates an exclusively owned sibling for extracting a complete snapshot.
pub(in crate::host) fn staging_directory(materials: &Path) -> io::Result<PathBuf> {
    let rng = SystemRandom::new();
    loop {
        let mut nonce = [0; 16];
        rng.fill(&mut nonce)
            .map_err(|_| io::Error::other("Could not name the mirror staging directory"))?;
        let path = materials.join(format!(".tfstudio-rii-{}", hex::encode(nonce)));
        match fs::create_dir(&path) {
            Ok(()) => return Ok(path),
            Err(err) if err.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(err) => return Err(err),
        }
    }
}

fn extract(mut entry: zip::read::ZipFile<'_, impl io::Read>, staging: &Path) -> io::Result<()> {
    if entry.is_dir() {
        return Ok(());
    }
    let relative = entry
        .enclosed_name()
        .filter(|p| p.components().all(|c| matches!(c, Component::Normal(_))))
        .ok_or_else(|| {
            io::Error::new(
                io::ErrorKind::InvalidData,
                "Invalid path in the bundled mirror",
            )
        })?;
    let target = staging.join(relative);
    fs::create_dir_all(target.parent().unwrap_or(staging))?;
    io::copy(&mut entry, &mut fs::File::create_new(target)?)?;
    Ok(())
}

fn unpack(seed: &Seed, bytes: &[u8], staging: &Path) -> io::Result<()> {
    match seed {
        Seed::Folder(_) => {
            let mut archive = zip::ZipArchive::new(Cursor::new(bytes))?;
            for index in 0..archive.len() {
                extract(archive.by_index(index)?, staging)?;
            }
        }
        Seed::Embedded(_) => {
            let mut stream = zstd::Decoder::with_buffer(bytes)?;
            while let Some(entry) = zip::read::read_zipfile_from_stream(&mut stream)? {
                extract(entry, staging)?;
            }
            // Read past the central directory to verify the frame checksum before publishing.
            io::copy(&mut stream, &mut io::sink())?;
        }
    }
    if !staging.join("catalog-nk.yml").is_file() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "The bundled mirror has no catalog",
        ));
    }
    let manifest = staging.join("manifest.json");
    if !manifest.is_file() {
        let bytes = seed.read("rii-db.manifest.json")?;
        fs::write(manifest, bytes)?;
    }
    Ok(())
}

#[cfg(windows)]
pub(in crate::host) use crate::host::new_file::publish as publish_directory;

#[cfg(any(target_os = "linux", target_os = "macos"))]
pub(in crate::host) fn publish_directory(source: &Path, destination: &Path) -> io::Result<()> {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;
    let from = CString::new(source.as_os_str().as_bytes())?;
    let to = CString::new(destination.as_os_str().as_bytes())?;
    #[cfg(target_os = "linux")]
    // SAFETY: Both strings are null-terminated and live for the duration of the call.
    let result = unsafe {
        libc::renameat2(
            libc::AT_FDCWD,
            from.as_ptr(),
            libc::AT_FDCWD,
            to.as_ptr(),
            libc::RENAME_NOREPLACE,
        )
    };
    #[cfg(target_os = "macos")]
    // SAFETY: Both strings are null-terminated and live for the duration of the call.
    let result = unsafe { libc::renamex_np(from.as_ptr(), to.as_ptr(), libc::RENAME_EXCL) };
    if result == 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

#[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
pub(in crate::host) fn publish_directory(_: &Path, _: &Path) -> io::Result<()> {
    Err(io::Error::new(
        io::ErrorKind::Unsupported,
        "Atomic directory installation is unavailable on this platform",
    ))
}

/// Installs a complete mirror only at an unused path. A pre-existing directory, its local
/// pages and its manifest belong to the user, even when a newer snapshot is bundled.
pub fn seed_rii_mirror(seed: &Seed, materials: &Path) -> Result<(), String> {
    let mirror = mirror_dir(materials);
    match fs::symlink_metadata(&mirror) {
        Ok(_) => return Ok(()),
        Err(err) if err.kind() == io::ErrorKind::NotFound => (),
        Err(err) => return Err(err.to_string()),
    }
    let Some(bytes) = seed.stored("rii-db.zip") else {
        return Ok(());
    };
    plain_directory(materials).map_err(|err| err.to_string())?;
    let staging = staging_directory(materials).map_err(|err| err.to_string())?;
    let result = unpack(seed, &bytes, &staging).and_then(|()| {
        let _guard = mirror_write_lock();
        match publish_directory(&staging, &mirror) {
            Ok(()) => Ok(true),
            Err(_) if mirror.symlink_metadata().is_ok() => Ok(false),
            Err(err) => Err(err),
        }
    });
    if !matches!(result, Ok(true)) {
        fs::remove_dir_all(&staging).map_err(|cleanup| cleanup.to_string())?;
    }
    result.map(|_| ()).map_err(|err| err.to_string())
}
