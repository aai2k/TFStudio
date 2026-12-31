use super::{assets::Assets, process::Run};
use serde_json::{Value, json};
use std::io::{self, Read};
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Default)]
pub struct PythonRuntime {
    assets: Mutex<Option<Assets>>,
}

impl PythonRuntime {
    pub fn command(&self, python: &Path) -> io::Result<Command> {
        let mut cached = self.assets.lock().unwrap();
        if cached.is_none() {
            let assets = Assets::create()?;
            assets.stage_python()?;
            *cached = Some(assets);
        }
        let package = cached.as_ref().unwrap().root().join("python");
        let mut command = python_command(python);
        command.args(["-B", "-u", "-c",
            "import sys; sys.path.insert(0, sys.argv[1]); from tfstudio._console import main; main()"])
            .arg(package);
        Ok(command)
    }
}

fn python_command(program: &Path) -> Command {
    let mut command = Command::new(program);
    command.env("PYTHONIOENCODING", "utf-8");
    #[cfg(target_os = "linux")]
    if let Ok(exe) = std::env::current_exe()
        && let Some(dir) = crate::host::portable::appimage_dir(&exe)
    {
        remove_appimage_paths(&mut command, &dir);
    }
    command
}

// AppRun points Python at the bundle's usr folder and shared libraries.
// The external interpreter needs its own standard library and OpenSSL.
#[cfg(target_os = "linux")]
fn remove_appimage_paths(command: &mut Command, dir: &Path) {
    if std::env::var_os("PYTHONHOME").is_some_and(|home| Path::new(&home).starts_with(dir)) {
        command.env_remove("PYTHONHOME");
    }
    for key in ["PYTHONPATH", "LD_LIBRARY_PATH", "QT_PLUGIN_PATH"] {
        let Some(value) = std::env::var_os(key) else {
            continue;
        };
        let paths = std::env::split_paths(&value).filter(|path| !path.starts_with(dir));
        command.env_remove(key);
        if let Ok(clean) = std::env::join_paths(paths)
            && !clean.is_empty()
        {
            command.env(key, clean);
        }
    }
}

pub fn hidden(command: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    command
}

fn probe(program: &str, args: &[&str], run: &Run) -> Option<(Vec<u64>, String)> {
    let mut command = python_command(Path::new(program));
    let child = hidden(&mut command)
        .args(args)
        .args([
            "-c",
            "import json, sys; print(json.dumps([list(sys.version_info[:3]), sys.executable]))",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let (child, _, stdout, _) = run.track(child);
    let deadline = Instant::now() + Duration::from_secs(15);
    loop {
        if let Some(status) = child.poll().ok()? {
            if !status.success() {
                return None;
            }
            break;
        }
        if Instant::now() >= deadline || run.stopped() {
            return None;
        }
        std::thread::sleep(Duration::from_millis(25));
    }
    let mut text = String::new();
    stdout?.take(4096).read_to_string(&mut text).ok()?;
    serde_json::from_str(text.lines().last()?).ok()
}

pub fn find_python(set_path: &str, run: &Run) -> Value {
    let explicit = set_path.trim();
    let mut candidates: Vec<(&str, &[&str])> = vec![("python3", &[]), ("python", &[])];
    if !explicit.is_empty() {
        candidates = vec![(explicit, &[])];
    } else if cfg!(windows) {
        candidates.insert(0, ("py", &["-3"]));
    }
    let mut old = None;
    for (program, args) in candidates {
        if run.stopped() {
            break;
        }
        if let Some((version, path)) = probe(program, args, run) {
            let number = version
                .iter()
                .map(u64::to_string)
                .collect::<Vec<_>>()
                .join(".");
            if version
                .get(..2)
                .is_some_and(|version| version >= [3, 8].as_slice())
            {
                return json!({ "found": { "path": path, "version": number } });
            }
            old.get_or_insert_with(|| json!({ "reason": "old", "path": path, "version": number }));
        }
    }
    let missing = old.unwrap_or_else(|| {
        if explicit.is_empty() {
            json!({ "reason": "none" })
        } else {
            json!({ "reason": "setPath", "path": explicit })
        }
    });
    json!({ "missing": missing })
}
