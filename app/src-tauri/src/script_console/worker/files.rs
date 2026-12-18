//! File operations for trusted console scripts. Paths are relative to the run,
//! never to the desktop process. Binary payloads travel as base64 across JSON IPC.

mod metadata;
mod mutations;
#[cfg(test)]
mod tests;

use base64::prelude::*;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::fs;
use std::io::{self, ErrorKind};
use std::path::Path;

#[derive(Deserialize)]
pub struct Request {
    path: String,
    #[serde(flatten)]
    action: Action,
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
enum Action {
    Info,
    Env,
    Read,
    Write {
        data: String,
        flag: String,
        mode: u32,
    },
    Stat {
        follow: bool,
    },
    Readdir {
        types: bool,
    },
    Mkdir {
        recursive: bool,
        mode: u32,
    },
    Mkdtemp,
    Realpath,
    Readlink,
    Copy {
        dest: String,
        exclusive: bool,
    },
    Rename {
        dest: String,
    },
    Remove {
        recursive: bool,
        force: bool,
    },
    Unlink,
    Rmdir,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Reply {
    Result(Value),
    Failure { code: &'static str, message: String },
}

impl Request {
    pub(super) fn execute(self, folder: &Path) -> Reply {
        match self.run(folder) {
            Ok(value) => Reply::Result(value),
            Err(error) => Reply::Failure {
                code: code(error.kind()),
                message: error.to_string(),
            },
        }
    }

    fn run(self, folder: &Path) -> io::Result<Value> {
        use Action::*;
        let path = folder.join(&self.path);
        match self.action {
            Info => Ok(metadata::system(folder)),
            Env => Ok(metadata::env(&self.path)),
            _ if self.path.is_empty() => Err(ErrorKind::NotFound.into()),
            Read => Ok(Value::String(BASE64_STANDARD.encode(fs::read(path)?))),
            Write { data, flag, mode } => {
                let bytes = BASE64_STANDARD
                    .decode(data)
                    .map_err(|_| ErrorKind::InvalidInput)?;
                mutations::write(&path, &bytes, &flag, mode).map(|()| Value::Null)
            }
            Stat { follow } => metadata::stat(&path, follow),
            Readdir { types } => metadata::list(&path, types),
            Mkdir { recursive, mode } => mutations::mkdir(&path, recursive, mode),
            Mkdtemp => Ok(json!(mutations::temporary(&path)?)),
            Realpath => Ok(json!(dunce::canonicalize(path)?)),
            Readlink => Ok(json!(fs::read_link(path)?)),
            Copy { dest, exclusive } => {
                mutations::copy(&path, &folder.join(dest), exclusive).map(|()| Value::Null)
            }
            Rename { dest } => fs::rename(path, folder.join(dest)).map(|()| Value::Null),
            Remove { recursive, force } => {
                mutations::remove(folder, &path, recursive, force).map(|()| Value::Null)
            }
            Unlink => fs::remove_file(path).map(|()| Value::Null),
            Rmdir => fs::remove_dir(path).map(|()| Value::Null),
        }
    }
}

fn code(kind: ErrorKind) -> &'static str {
    match kind {
        ErrorKind::NotFound => "ENOENT",
        ErrorKind::AlreadyExists => "EEXIST",
        ErrorKind::PermissionDenied => "EACCES",
        ErrorKind::InvalidInput => "EINVAL",
        ErrorKind::IsADirectory => "EISDIR",
        ErrorKind::NotADirectory => "ENOTDIR",
        ErrorKind::DirectoryNotEmpty => "ENOTEMPTY",
        ErrorKind::ReadOnlyFilesystem => "EROFS",
        ErrorKind::StorageFull => "ENOSPC",
        ErrorKind::CrossesDevices => "EXDEV",
        ErrorKind::FileTooLarge => "EFBIG",
        _ => "EIO",
    }
}
