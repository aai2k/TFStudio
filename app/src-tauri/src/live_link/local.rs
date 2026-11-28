use super::protocol::{LinkFile, random_hex};
use std::{
    fs,
    io::{self, Read, Write},
    path::Path,
};

#[cfg(unix)]
#[path = "local/unix.rs"]
mod platform;
#[cfg(windows)]
#[path = "local/windows.rs"]
mod platform;

pub(super) use platform::{Listener, Stream, connect, preflight};

pub(super) fn read_file(path: &Path) -> io::Result<LinkFile> {
    let mut bytes = Vec::new();
    fs::File::open(path)?.take(4097).read_to_end(&mut bytes)?;
    if bytes.len() > 4096 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "live link file is too large",
        ));
    }
    Ok(serde_json::from_slice(&bytes)?)
}

pub(super) fn publish(path: &Path, link: &LinkFile) -> io::Result<()> {
    let data = serde_json::to_vec(link)?;
    let temporary = path.with_extension(format!("tmp-{}", random_hex::<16>()?));
    let mut file = platform::private_file(&temporary)?;
    let written = file.write_all(&data);
    drop(file);
    let result = written.and_then(|()| fs::rename(&temporary, path));
    if result.is_err() {
        let _ = fs::remove_file(temporary);
    }
    result
}

pub(super) fn remove_file(path: &Path, address: &str) {
    if read_file(path).is_ok_and(|link| link.pipe == address) {
        let _ = fs::remove_file(path);
    }
}
