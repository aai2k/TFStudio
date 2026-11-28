use super::random_hex;
use std::{
    fs, io,
    os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt},
    path::{Path, PathBuf},
};
use tokio::net::UnixListener;

pub(in super::super) use tokio::net::UnixStream as Stream;

pub(in super::super) struct Listener {
    socket: UnixListener,
    folder: PathBuf,
}

impl Listener {
    pub(in super::super) fn bind() -> io::Result<(Self, String)> {
        let folder = std::env::temp_dir().join(format!("tfstudio-live-{}", random_hex::<16>()?));
        let path = folder.join("pipe");
        let address = path
            .to_str()
            .ok_or_else(|| io::Error::other("invalid live socket path"))?
            .to_owned();
        fs::DirBuilder::new().mode(0o700).create(&folder)?;
        let open = UnixListener::bind(&path).and_then(|socket| {
            fs::set_permissions(&path, fs::Permissions::from_mode(0o600))?;
            Ok(socket)
        });
        match open {
            Ok(socket) => Ok((Self { socket, folder }, address)),
            Err(error) => {
                clear_socket(&folder);
                Err(error)
            }
        }
    }

    pub(in super::super) async fn accept(&mut self) -> io::Result<Stream> {
        self.socket.accept().await.map(|(stream, _)| stream)
    }
}

impl Drop for Listener {
    fn drop(&mut self) {
        clear_socket(&self.folder);
    }
}

fn clear_socket(folder: &Path) {
    let _ = fs::remove_file(folder.join("pipe"));
    let _ = fs::remove_dir(folder);
}

pub(in super::super) async fn connect(address: &str) -> io::Result<Stream> {
    if !Path::new(address).is_absolute() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "invalid live socket path",
        ));
    }
    Stream::connect(address).await
}

pub(in super::super) fn preflight(stream: &Stream) -> io::Result<()> {
    match stream.try_read(&mut [0]) {
        Err(error) if error.kind() == io::ErrorKind::WouldBlock => Ok(()),
        Err(error) => Err(error),
        Ok(0) => Err(io::ErrorKind::UnexpectedEof.into()),
        Ok(_) => Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "unexpected idle live link data",
        )),
    }
}

pub(super) fn private_file(path: &Path) -> io::Result<fs::File> {
    fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .mode(0o600)
        .open(path)
}
