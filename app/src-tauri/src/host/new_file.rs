use std::fs;
use std::io::{self, Write};
use std::path::Path;

use crate::host::paths::temporary_sibling;

/// Publishes the complete file only if its name is still unused.
pub(crate) fn write_new(path: &Path, data: &[u8]) -> io::Result<()> {
    let terminal = path
        .as_os_str()
        .as_encoded_bytes()
        .rsplit(|&byte| byte == b'/' || cfg!(windows) && byte == b'\\')
        .next();
    if matches!(terminal, Some(b"" | b"." | b"..")) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Expected a file name",
        ));
    }
    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    let name = path
        .file_name()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "Expected a file name"))?;
    let parent = fs::canonicalize(parent)?;
    let target = parent.join(name);
    let (temp, mut file) = temporary_sibling(&target)?;

    let written = file.write_all(data);
    drop(file);
    let result = written.and_then(|()| publish(&temp, &target));
    if result.is_err() || cfg!(not(windows)) {
        let _ = fs::remove_file(&temp);
    }
    result
}

#[cfg(windows)]
pub(super) fn publish(temp: &Path, target: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows::Win32::Foundation::{ERROR_ALREADY_EXISTS, ERROR_FILE_EXISTS};
    use windows::Win32::Storage::FileSystem::{MOVE_FILE_FLAGS, MoveFileExW};
    use windows::core::{HRESULT, PCWSTR};

    fn wide_path(path: &Path) -> io::Result<Vec<u16>> {
        let mut wide: Vec<u16> = path.as_os_str().encode_wide().collect();
        if wide.contains(&0) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "Path contains a null character",
            ));
        }
        wide.push(0);
        Ok(wide)
    }

    let from = wide_path(temp)?;
    let to = wide_path(target)?;
    // Both name buffers are null terminated and remain valid for the duration of the call.
    let result = unsafe {
        MoveFileExW(
            PCWSTR(from.as_ptr()),
            PCWSTR(to.as_ptr()),
            MOVE_FILE_FLAGS(0),
        )
    };
    result.map_err(|err| {
        if [ERROR_FILE_EXISTS, ERROR_ALREADY_EXISTS]
            .iter()
            .any(|code| err.code() == HRESULT::from_win32(code.0))
        {
            io::Error::new(io::ErrorKind::AlreadyExists, err)
        } else {
            io::Error::other(err)
        }
    })
}

#[cfg(not(windows))]
fn publish(temp: &Path, target: &Path) -> io::Result<()> {
    fs::hard_link(temp, target)
}
