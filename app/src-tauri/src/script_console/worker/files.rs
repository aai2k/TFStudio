use crate::host::new_file::write_new;
use ring::rand::{SecureRandom, SystemRandom};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

fn make_directory(prefix: &Path) -> io::Result<PathBuf> {
    let random = SystemRandom::new();
    loop {
        let mut suffix = [0; 3];
        random
            .fill(&mut suffix)
            .map_err(|_| io::Error::other("Could not name temporary folder"))?;
        let mut path = prefix.as_os_str().to_owned();
        path.push(hex::encode(suffix));
        match fs::create_dir(&path) {
            Ok(()) => return Ok(path.into()),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error),
        }
    }
}

pub(super) fn access(
    folder: &Path,
    op: &str,
    path: &str,
    data: Option<&str>,
    exclusive: bool,
) -> io::Result<String> {
    let target = folder.join(path);
    let directory = match op {
        "cwd" => folder.to_owned(),
        "home" => dirs::home_dir().ok_or_else(|| io::Error::other("Missing home folder"))?,
        "tmpdir" => std::env::temp_dir(),
        "mkdtemp" => make_directory(&target)?,
        "read" => return fs::read_to_string(target),
        "write" => {
            let data = data.ok_or_else(|| io::Error::other("Missing file contents"))?;
            if exclusive {
                write_new(&target, data.as_bytes())?;
            } else {
                fs::write(target, data)?;
            }
            return Ok(String::new());
        }
        _ => return Err(io::Error::other("Unknown script file operation")),
    };
    Ok(directory.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn relative_utf8_files_and_exclusive_writes_use_the_script_folder() {
        let dir = make_directory(&std::env::temp_dir().join("tf-worker-")).unwrap();
        let name = "test.csv";
        let contents = "λ,Ψ\n450,30";
        access(&dir, "write", name, Some(contents), true).unwrap();
        assert!(access(&dir, "write", name, Some("other"), true).is_err());
        assert_eq!(access(&dir, "read", name, None, false).unwrap(), contents);
        assert!(access(&dir, "write", name, None, false).is_err());
        access(&dir, "write", name, Some("other"), false).unwrap();
        assert_eq!(fs::read_to_string(dir.join(name)).unwrap(), "other");
        fs::remove_file(dir.join(name)).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}
