use super::{Language, assets::Assets, process::Run};
use serde_json::{Value, json};
use std::io::{self, Read};
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Default)]
pub struct Runtimes {
    #[cfg(not(feature = "webview-scripts"))]
    javascript: Mutex<Option<Assets>>,
    python: Mutex<Option<Assets>>,
}

impl Runtimes {
    pub fn command(&self, language: Language, python: &Path) -> io::Result<Command> {
        match language {
            #[cfg(feature = "webview-scripts")]
            Language::JavaScript => Err(io::Error::other("JavaScript runs in the Web Worker")),
            #[cfg(not(feature = "webview-scripts"))]
            Language::JavaScript => self.javascript(),
            Language::Python => self.python(python),
        }
    }

    #[cfg(not(feature = "webview-scripts"))]
    fn javascript(&self) -> io::Result<Command> {
        let mut cached = self.javascript.lock().unwrap();
        if cached.is_none() {
            let assets = Assets::create()?;
            assets.node()?;
            assets.stage("javascript")?;
            *cached = Some(assets);
        }
        let root = cached.as_ref().unwrap().root();
        let node = if cfg!(windows) { "node.exe" } else { "node" };
        let mut command = Command::new(root.join(node));
        command
            .arg(root.join("javascript/runner.mjs"))
            .env_remove("NODE_OPTIONS");
        Ok(command)
    }

    fn python(&self, python: &Path) -> io::Result<Command> {
        let mut cached = self.python.lock().unwrap();
        if cached.is_none() {
            let assets = Assets::create()?;
            assets.stage("python/tfstudio")?;
            *cached = Some(assets);
        }
        let package = cached.as_ref().unwrap().root().join("python");
        let mut command = Command::new(python);
        command.args(["-B", "-u", "-c",
            "import sys; sys.path.insert(0, sys.argv[1]); from tfstudio._console import main; main()"])
            .arg(package).env("PYTHONIOENCODING", "utf-8");
        Ok(command)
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
    let mut command = Command::new(program);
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
