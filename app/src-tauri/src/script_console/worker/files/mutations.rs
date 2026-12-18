use ring::rand::{SecureRandom, SystemRandom};
use serde_json::{Value, json};
use std::fs;
use std::io::{self, ErrorKind, Write};
#[cfg(unix)]
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
use std::path::{Path, PathBuf};

pub(super) fn temporary(prefix: &Path) -> io::Result<PathBuf> {
    let random = SystemRandom::new();
    loop {
        let mut suffix = [0; 3];
        random
            .fill(&mut suffix)
            .map_err(|_| io::Error::other("Could not name temporary folder"))?;
        let mut path = prefix.as_os_str().to_owned();
        path.push(hex::encode(suffix));
        match mkdir(Path::new(&path), false, 0o700) {
            Ok(_) => return Ok(path.into()),
            Err(error) if error.kind() == ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error),
        }
    }
}

pub(super) fn mkdir(path: &Path, recursive: bool, _mode: u32) -> io::Result<Value> {
    let mut builder = fs::DirBuilder::new();
    #[cfg(unix)]
    builder.mode(_mode);
    let first = recursive
        .then(|| path.ancestors().take_while(|p| !p.exists()).last())
        .flatten();
    builder.recursive(recursive).create(path)?;
    Ok(json!(first))
}

pub(super) fn write(path: &Path, data: &[u8], flag: &str, _mode: u32) -> io::Result<()> {
    let mut options = fs::OpenOptions::new();
    #[cfg(unix)]
    options.mode(_mode);
    options.write(true);
    match flag {
        "w" | "w+" => options.create(true).truncate(true),
        "wx" | "wx+" => options.create_new(true),
        "a" | "a+" => options.create(true).append(true),
        "ax" | "ax+" => options.create_new(true).append(true),
        "r+" => &mut options,
        _ => return Err(ErrorKind::InvalidInput.into()),
    };
    options.open(path)?.write_all(data)
}

pub(super) fn copy(from: &Path, to: &Path, exclusive: bool) -> io::Result<()> {
    if exclusive {
        let mut input = fs::File::open(from)?;
        if !input.metadata()?.is_file() {
            return Err(ErrorKind::InvalidInput.into());
        }
        let mut output = fs::File::create_new(to)?;
        io::copy(&mut input, &mut output)?;
        output.set_permissions(input.metadata()?.permissions())?;
    } else if !to.try_exists()? || !same_file::is_same_file(from, to)? {
        // fs::copy would truncate the source when both names point to the same file.
        fs::copy(from, to)?;
    }
    Ok(())
}

pub(super) fn remove(folder: &Path, path: &Path, recursive: bool, force: bool) -> io::Result<()> {
    let info = match path.symlink_metadata() {
        Err(err) if force && err.kind() == ErrorKind::NotFound => return Ok(()),
        result => result?,
    };
    // Never descend into a symbolic link. Windows has distinct APIs for file
    // and directory links, even when the target no longer exists.
    #[cfg(windows)]
    {
        use std::os::windows::fs::FileTypeExt;
        if info.file_type().is_symlink_dir() {
            return fs::remove_dir(path);
        }
    }
    if !info.is_dir() {
        return fs::remove_file(path);
    }
    if !recursive {
        return Err(ErrorKind::IsADirectory.into());
    }
    if path.file_name().is_none()
        || dunce::canonicalize(folder)?.starts_with(dunce::canonicalize(path)?)
    {
        return Err(ErrorKind::InvalidInput.into());
    }
    fs::remove_dir_all(path)
}
