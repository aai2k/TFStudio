use serde_json::{Value, json};
use std::fs;
use std::io;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

pub(super) fn system(folder: &Path) -> Value {
    json!({
        "cwd": folder,
        "platform": match std::env::consts::OS {
            "windows" => "win32", "macos" => "darwin", other => other,
        },
        "arch": match std::env::consts::ARCH {
            "x86_64" => "x64", "x86" => "ia32", "aarch64" => "arm64", other => other,
        },
        "home": dirs::home_dir(),
        "tmpdir": std::env::temp_dir(),
        "parallelism": std::thread::available_parallelism().map_or(1, usize::from),
    })
}

// Fetch only the variable a trusted script asks for. Keep the desktop
// process environment out of the startup message and script output.
pub(super) fn env(name: &str) -> Value {
    if name.contains(['=', '\0']) || name.eq_ignore_ascii_case("NODE_OPTIONS") {
        return Value::Null;
    }
    json!(std::env::var(name).ok())
}

fn kind(ty: fs::FileType) -> &'static str {
    if ty.is_file() {
        "file"
    } else if ty.is_dir() {
        "directory"
    } else if ty.is_symlink() {
        "symlink"
    } else {
        "other"
    }
}

fn ms(time: io::Result<SystemTime>) -> Option<f64> {
    Some(match time.ok()?.duration_since(UNIX_EPOCH) {
        Ok(delta) => delta.as_secs_f64() * 1000.,
        Err(error) => -error.duration().as_secs_f64() * 1000.,
    })
}

pub(super) fn stat(path: &Path, follow: bool) -> io::Result<Value> {
    let info = if follow {
        fs::metadata(path)?
    } else {
        fs::symlink_metadata(path)?
    };
    Ok(json!({
        "kind": kind(info.file_type()), "size": info.len(),
        "atimeMs": ms(info.accessed()), "mtimeMs": ms(info.modified()),
        "birthtimeMs": ms(info.created()),
    }))
}

pub(super) fn list(path: &Path, types: bool) -> io::Result<Value> {
    let mut entries = fs::read_dir(path)?.collect::<io::Result<Vec<_>>>()?;
    entries.sort_by_key(fs::DirEntry::file_name);
    let mut names = Vec::with_capacity(entries.len());
    for entry in entries {
        let name = entry.file_name().to_string_lossy().into_owned();
        names.push(if types {
            json!({ "name": name, "kind": kind(entry.file_type()?) })
        } else {
            Value::String(name)
        });
    }
    Ok(Value::Array(names))
}
