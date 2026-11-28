use super::{PORT_FILE, token};
use std::fs::{self, File, OpenOptions, TryLockError};
use std::io::{Read, Write};
use std::net::{Ipv4Addr, TcpListener};
use std::path::Path;

const ALTERNATE_PREFIX: &str = ".tfstudio-instance-port-";

/// Older copies read `.instance-port`. Rebind a saved port when possible, so the record can
/// stay immutable. A busy port or a user file at that name gets its own alternate record.
pub(super) fn listen(dir: &Path) -> Option<(TcpListener, String, File)> {
    let names = std::iter::once(PORT_FILE.to_owned()).chain((1_u64..).map(|n| format!("{ALTERNATE_PREFIX}{n}")));
    let mut options = OpenOptions::new();
    options.read(true).write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);

    for name in names {
        let path = dir.join(name);
        let (listener, token, file) = match options.open(&path) {
            Ok(mut file) => {
                let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).ok()?;
                let token = token();
                write!(file, "{} {token}", listener.local_addr().ok()?.port()).ok()?;
                (listener, token, file)
            }
            Err(_) if fs::symlink_metadata(&path).is_ok() => {
                let Some((port, token, file)) = read_record(&path) else { continue };
                let Ok(listener) = TcpListener::bind((Ipv4Addr::LOCALHOST, port)) else { continue };
                (listener, token, file)
            }
            Err(_) => return None,
        };
        // Readers can open a shared lock, including the older app's ordinary file read.
        file.lock_shared().ok()?;
        return Some((listener, token, file));
    }
    None
}

fn read_record(path: &Path) -> Option<(u16, String, File)> {
    let meta = fs::symlink_metadata(path).ok()?;
    if !meta.is_file() || meta.len() > 38 {
        return None;
    }
    let file = File::open(path).ok()?;
    let mut text = String::new();
    (&file).take(39).read_to_string(&mut text).ok()?;
    let (port, token) = text.split_once(' ')?;
    let port = port.parse::<u16>().ok()?;
    (port != 0 && token.len() == 32 && token.bytes().all(|byte| byte.is_ascii_hexdigit()))
        .then(|| (port, token.to_owned(), file))
}

fn held(file: &File) -> bool {
    matches!(file.try_lock(), Err(TryLockError::WouldBlock))
}

/// Only the current listener holds a record locked. A running earlier copy publishes its
/// loopback address in the original, unlocked record.
pub(super) fn current(dir: &Path) -> Option<(u16, String)> {
    let legacy = read_record(&dir.join(PORT_FILE)).map(|(port, token, file)| ((port, token), held(&file)));
    if let Some((address, true)) = legacy {
        return Some(address);
    }
    let active = fs::read_dir(dir).ok()?.flatten().find_map(|entry| {
        let name = entry.file_name();
        name.to_str()?.strip_prefix(ALTERNATE_PREFIX)?.parse::<u64>().ok()?;
        let (port, token, file) = read_record(&entry.path())?;
        held(&file).then_some((port, token))
    });
    active.or_else(|| legacy.map(|(address, _)| address))
}
