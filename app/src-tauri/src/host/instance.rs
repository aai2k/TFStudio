//! One running copy for each user data folder.
//!
//! Two copies on one folder would share its `settings.json` (the last writer wins) and its web
//! view profile, so a second start hands its request to the copy that is running and exits. The
//! lock is the folder's, not the exe's: a copy of the exe in another folder has a folder of its
//! own and runs beside the first.
//!
//! The running copy holds an exclusive lock on `.instance-lock` in the folder, which the system
//! drops when the process ends, however it ends. It listens on a port of the loopback address and
//! publishes the port and token in the profile. A second start sends the token and the design
//! file it was asked to open. A message without the token is ignored.

mod port;

use super::portable::normalize;
use serde_json::{Value, json};
use std::ffi::OsString;
use std::fs::{File, OpenOptions, TryLockError};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::time::Duration;

const LOCK_FILE: &str = ".instance-lock";
const PORT_FILE: &str = ".instance-port";
/// The extension of a design file.
const DESIGN_EXTENSION: &str = ".tfs";
/// How long a second start waits for the running copy to say where it listens: the copy may be
/// starting up still.
const HAND_OVER_ATTEMPTS: u32 = 30;
const HAND_OVER_PAUSE: Duration = Duration::from_millis(100);

/// What a second start asked of the running copy.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Request {
    /// The design file to open, when the second start named one.
    pub open: Option<PathBuf>,
}

/// How this start went.
pub enum Start {
    /// No other copy holds the folder: this one runs, and listens for the starts that follow.
    First(Instance),
    /// Another copy holds the folder and has been told what this start asked: this one leaves.
    HandedOver,
}

/// The lock on the folder, and where the starts that follow are heard.
pub struct Instance {
    lock: Option<File>,
    listener: Option<(TcpListener, String, File)>,
}

/// The first design file among `args` (the arguments after the exe's own), made absolute against
/// `cwd`, the folder the start ran in. A switch is skipped, so a value such as `--log=old.tfs` is
/// not taken for a design.
pub fn design_file_from_args(args: impl IntoIterator<Item = OsString>, cwd: &Path) -> Option<PathBuf> {
    args.into_iter()
        .filter(|arg| !arg.to_string_lossy().starts_with('-'))
        .find(|arg| arg.to_string_lossy().to_lowercase().ends_with(DESIGN_EXTENSION))
        .map(|arg| normalize(&cwd.join(arg)))
}

/// A token another process cannot guess: the clock, the process and the hasher's own random keys.
fn token() -> String {
    use std::hash::{BuildHasher, Hasher, RandomState};
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos());
    (0..2)
        .map(|round| {
            let mut hasher = RandomState::new().build_hasher();
            hasher.write_u128(nanos);
            hasher.write_u32(std::process::id());
            hasher.write_u8(round);
            format!("{:016x}", hasher.finish())
        })
        .collect()
}

/// Takes the folder `dir` for this copy, or hands `open` to the copy that holds it.
///
/// A folder that cannot be written has nothing to lock and nothing to be handed to, so this copy
/// runs on it as it is.
pub fn acquire(dir: &Path, open: Option<&Path>) -> Start {
    let _ = std::fs::create_dir_all(dir);
    let file = OpenOptions::new().read(true).write(true).create(true).truncate(false).open(dir.join(LOCK_FILE));
    let Ok(file) = file else {
        return Start::First(Instance { lock: None, listener: None });
    };
    match file.try_lock() {
        Ok(()) => Start::First(Instance { listener: port::listen(dir), lock: Some(file) }),
        Err(TryLockError::WouldBlock) => {
            hand_over(dir, open);
            Start::HandedOver
        }
        Err(TryLockError::Error(_)) => Start::First(Instance { lock: None, listener: None }),
    }
}

/// Tells the copy that holds `dir` what this start asked, waiting a little for it to be listening.
fn hand_over(dir: &Path, open: Option<&Path>) {
    for _ in 0..HAND_OVER_ATTEMPTS {
        if let Some((port, token)) = port::current(dir)
            && send(port, &token, open).is_ok()
        {
            return;
        }
        std::thread::sleep(HAND_OVER_PAUSE);
    }
}

fn send(port: u16, token: &str, open: Option<&Path>) -> std::io::Result<()> {
    let address = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    let mut stream = TcpStream::connect_timeout(&address, Duration::from_millis(500))?;
    stream.set_write_timeout(Some(Duration::from_secs(2)))?;
    let message = json!({ "open": open.map(|path| path.to_string_lossy()) });
    writeln!(stream, "{token}\n{message}")?;
    stream.flush()
}

/// The request in what a connection sent, when the token is the right one.
fn read_request(stream: impl Read, token: &str) -> Option<Request> {
    let mut lines = BufReader::new(stream.take(64 * 1024)).lines();
    if lines.next()?.ok()? != token {
        return None;
    }
    let message: Value = serde_json::from_str(&lines.next()?.ok()?).ok()?;
    Some(Request { open: message.get("open").and_then(Value::as_str).map(PathBuf::from) })
}

impl Instance {
    /// Hears the starts that follow on a thread of its own and passes each one to `handler`. The
    /// lock is held until the process ends.
    pub fn serve(self, handler: impl Fn(Request) + Send + 'static) {
        let Some((listener, token, port_file)) = self.listener else {
            // Nothing to listen on: the lock still has to outlast this call.
            std::mem::forget(self.lock);
            return;
        };
        let lock = self.lock;
        std::thread::spawn(move || {
            let _held = (lock, port_file);
            for stream in listener.incoming().filter_map(Result::ok) {
                let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
                if let Some(request) = read_request(stream, &token) {
                    handler(request);
                }
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("tf-instance-{name}-{}", token()));
        std::fs::create_dir(&dir).unwrap();
        dir
    }

    fn args(list: &[&str]) -> Vec<OsString> {
        list.iter().map(OsString::from).collect()
    }

    fn check_handover(dir: &Path) {
        let Start::First(first) = acquire(dir, None) else { panic!("the first start takes the lock") };
        let (listener, secret, _) = first.listener.as_ref().expect("first start listens");
        let path = dir.join("example.tfs");
        assert!(matches!(acquire(dir, Some(&path)), Start::HandedOver));
        // Fail immediately if no copy connected. On macOS the stream inherits nonblocking
        // mode, so restore blocking reads like serve() while the request is still in flight.
        listener.set_nonblocking(true).unwrap();
        let (stream, _) = listener.accept().unwrap();
        stream.set_nonblocking(false).unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(2)))
            .unwrap();
        assert_eq!(
            read_request(stream, secret),
            Some(Request { open: Some(path) })
        );
    }

    #[test]
    fn a_hardlinked_user_file_survives_first_launch_handover_and_restart() {
        let root = scratch("port-hardlink");
        let source = root.join("measurement.txt");
        let data = b"Wavelength [nm], T\r\n532, 0.98\r\n";
        std::fs::write(&source, data).unwrap();
        let port_file = root.join(PORT_FILE);
        std::fs::hard_link(&source, &port_file).unwrap();
        for _ in 0..2 {
            check_handover(&root);
            assert_eq!(std::fs::read(&source).unwrap(), data);
            assert_eq!(std::fs::read(&port_file).unwrap(), data);
        }
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_directory_and_an_unrelated_alternate_are_preserved() {
        let root = scratch("port-directory");
        let directory = root.join(PORT_FILE);
        std::fs::create_dir(&directory).unwrap();
        let inside = directory.join("notes");
        let alternate = root.join(".tfstudio-instance-port-1");
        std::fs::write(&inside, "lab rules").unwrap();
        std::fs::write(&alternate, "keep this file").unwrap();
        check_handover(&root);
        check_handover(&root);
        assert_eq!(std::fs::read(inside).unwrap(), b"lab rules");
        assert_eq!(std::fs::read(alternate).unwrap(), b"keep this file");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_dangling_port_link_survives_without_creating_its_target() {
        let root = scratch("port-link");
        let target = root.join("measurement.txt");
        let alias = root.join(PORT_FILE);
        std::os::unix::fs::symlink(&target, &alias).unwrap();
        check_handover(&root);
        assert_eq!(std::fs::read_link(alias).unwrap(), target);
        assert!(!target.exists());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_busy_saved_port_uses_the_active_record_and_keeps_the_original() {
        let root = scratch("busy-port");
        let busy = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let old = format!("{} {}", busy.local_addr().unwrap().port(), token());
        let path = root.join(PORT_FILE);
        std::fs::write(&path, &old).unwrap();
        check_handover(&root);
        assert_eq!(std::fs::read_to_string(path).unwrap(), old);
        busy.set_nonblocking(true).unwrap();
        assert_eq!(busy.accept().unwrap_err().kind(), std::io::ErrorKind::WouldBlock);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn previous_and_current_copies_can_hand_over_to_each_other() {
        let root = scratch("legacy-port");
        let path = root.join(PORT_FILE);
        let old_owner = File::create(root.join(LOCK_FILE)).unwrap();
        old_owner.lock().unwrap();
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let secret = token();
        let port = listener.local_addr().unwrap().port();
        let record = format!("{port} {secret}");
        std::fs::write(&path, &record).unwrap();
        assert!(matches!(acquire(&root, None), Start::HandedOver));
        assert_eq!(read_request(listener.accept().unwrap().0, &secret), Some(Request { open: None }));
        drop(listener);
        drop(old_owner);

        let Start::First(first) = acquire(&root, None) else { panic!("new owner takes the lock") };
        assert_eq!(std::fs::read_to_string(&path).unwrap(), record);
        send(port, &secret, None).unwrap();
        let (listener, secret, _) = first.listener.as_ref().unwrap();
        assert_eq!(read_request(listener.accept().unwrap().0, secret), Some(Request { open: None }));
        drop(first);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn the_design_file_of_a_start_is_found_by_its_extension_and_made_absolute() {
        let cwd = normalize(&std::env::temp_dir().join("tf-instance-cwd"));
        assert_eq!(design_file_from_args(args(&["AR.tfs"]), &cwd), Some(cwd.join("AR.tfs")));
        assert_eq!(design_file_from_args(args(&["--flag", "x.TFS", "y.tfs"]), &cwd), Some(cwd.join("x.TFS")));
        assert_eq!(design_file_from_args(args(&["--log=old.tfs", "sub/../b.tfs"]), &cwd), Some(cwd.join("b.tfs")));
        assert_eq!(design_file_from_args(args(&["notes.txt"]), &cwd), None);
        assert_eq!(design_file_from_args(args(&[]), &cwd), None);
        let absolute = normalize(&std::env::temp_dir().join("elsewhere").join("c.tfs"));
        assert_eq!(design_file_from_args([absolute.clone().into_os_string()], &cwd), Some(absolute));
    }

    #[test]
    fn a_second_start_on_the_same_folder_hands_over_and_leaves_one_on_another_folder_does_not() {
        let root = scratch("handover");
        let (mine, other) = (root.join("a"), root.join("b"));
        let Start::First(first) = acquire(&mine, None) else { panic!("the first start runs") };
        let (sent, received) = mpsc::channel();
        first.serve(move |request| sent.send(request).unwrap());

        // Same folder: handed over, with the design it was asked to open.
        let design = root.join("AR.tfs");
        assert!(matches!(acquire(&mine, Some(&design)), Start::HandedOver));
        assert_eq!(received.recv_timeout(Duration::from_secs(5)).unwrap(), Request { open: Some(design) });
        // No design named: the copy is still told, to come forward.
        assert!(matches!(acquire(&mine, None), Start::HandedOver));
        assert_eq!(received.recv_timeout(Duration::from_secs(5)).unwrap(), Request { open: None });

        // Another folder has its own copy.
        let Start::First(second) = acquire(&other, None) else { panic!("another folder runs beside") };
        second.serve(|_| {});
        // The running copies still hold their locks, so the folder may not go.
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn a_message_without_the_token_is_ignored() {
        let message = |text: &str| read_request(text.as_bytes(), "secret");
        assert_eq!(
            message("secret\n{\"open\":\"C:\\\\a.tfs\"}\n"),
            Some(Request { open: Some(PathBuf::from("C:\\a.tfs")) })
        );
        assert_eq!(message("secret\n{\"open\":null}\n"), Some(Request { open: None }));
        assert_eq!(message("wrong\n{\"open\":\"C:\\\\a.tfs\"}\n"), None);
        assert_eq!(message("POST / HTTP/1.1\r\nHost: localhost\r\n\r\n"), None);
        assert_eq!(message("secret\nnot json\n"), None);
        assert_eq!(message(""), None);
    }

    #[test]
    fn a_folder_that_cannot_be_written_runs_without_a_lock() {
        let root = scratch("unwritable");
        let file = root.join("a file");
        std::fs::write(&file, "x").unwrap();
        // Nothing can be made below a file.
        assert!(matches!(acquire(&file.join("AppData"), None), Start::First(_)));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn tokens_differ() {
        assert_ne!(token(), token());
        assert_eq!(token().len(), 32);
    }
}
