mod output;

use super::{
    Language, Request, failed,
    interpreter::{PythonRuntime, find_python, hidden},
};
use output::Output;
use serde_json::{Value, json};
use std::io::{self, BufRead, BufReader, Read, Write};
use std::path::Path;
use std::process::{Child, ChildStderr, ChildStdin, ChildStdout, Command, ExitStatus, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, Weak, mpsc};
use std::thread;
use std::time::Duration;

#[derive(Default)]
pub struct Run {
    stopped: AtomicBool,
    children: Mutex<Vec<Weak<Mutex<Child>>>>,
    pub(super) worker: std::sync::OnceLock<super::worker::Session>,
}

pub struct Running(Arc<Mutex<Child>>);

impl Running {
    pub fn poll(&self) -> io::Result<Option<ExitStatus>> {
        self.0.lock().unwrap().try_wait()
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        let mut child = self.0.lock().unwrap();
        let _ = child.kill();
        let _ = child.wait();
    }
}

impl Run {
    pub fn stop(&self) {
        self.stopped.store(true, Ordering::Relaxed);
        if let Some(mailbox) = self
            .worker
            .get()
            .and_then(|session| session.replies.as_ref())
        {
            mailbox.close();
        }
        for child in self
            .children
            .lock()
            .unwrap()
            .iter()
            .filter_map(Weak::upgrade)
        {
            let _ = child.lock().unwrap().kill();
        }
    }

    pub fn stopped(&self) -> bool {
        self.stopped.load(Ordering::Relaxed)
    }

    pub fn track(
        &self,
        mut child: Child,
    ) -> (
        Running,
        Option<ChildStdin>,
        Option<ChildStdout>,
        Option<ChildStderr>,
    ) {
        let (input, output, stderr) =
            (child.stdin.take(), child.stdout.take(), child.stderr.take());
        let child = Running(Arc::new(Mutex::new(child)));
        let mut children = self.children.lock().unwrap();
        children.retain(|child| child.strong_count() > 0);
        children.push(Arc::downgrade(&child.0));
        if self.stopped() {
            let _ = child.0.lock().unwrap().kill();
        }
        (child, input, output, stderr)
    }
}

pub struct Settings<'a> {
    pub data_dir: &'a Path,
    pub python: &'a str,
}

struct Execution<'a> {
    run: &'a Run,
    request: &'a Request,
    data_dir: &'a Path,
    folder: &'a Path,
}

pub(super) fn working_folder<'a>(
    request: &'a Request,
    data_dir: &'a Path,
) -> Result<&'a Path, Value> {
    let folder = request
        .file_path
        .as_ref()
        .and_then(|file| file.parent())
        .unwrap_or(data_dir);
    if !folder.is_dir() {
        return Err(json!({ "state": "noFolder", "folder": folder }));
    }
    Ok(folder)
}

pub fn execute(
    run: &Run,
    runtime: &PythonRuntime,
    request: &Request,
    settings: Settings<'_>,
    emit: impl Fn(Vec<String>, usize),
) -> Value {
    if !matches!(request.language, Language::Python) {
        return failed("JavaScript runs in the Web Worker");
    }
    let folder = match working_folder(request, settings.data_dir) {
        Ok(folder) => folder,
        Err(answer) => return answer,
    };
    let python = find_python(settings.python, run);
    let answer = if run.stopped() {
        Value::Null
    } else if let Some(missing) = python.get("missing") {
        json!({ "state": "noPython", "missing": missing })
    } else {
        let python = Path::new(python["found"]["path"].as_str().unwrap_or_default());
        let execution = Execution {
            run,
            request,
            data_dir: settings.data_dir,
            folder,
        };
        runtime
            .command(python)
            .and_then(|command| launch(execution, command, emit))
            .unwrap_or_else(failed)
    };
    if run.stopped() {
        json!({ "state": "stopped" })
    } else {
        answer
    }
}

pub(super) fn spawn_api(
    run: &Run,
    data_dir: &Path,
    folder: &Path,
) -> io::Result<(Running, ChildStdin, ChildStdout)> {
    let mut api = Command::new(std::env::current_exe()?);
    let api = hidden(&mut api)
        .arg("--api")
        .arg("--data")
        .arg(data_dir)
        .current_dir(folder);
    let (guard, input, output, _) = run.track(piped(api).stderr(Stdio::null()).spawn()?);
    Ok((
        guard,
        input.expect("API stdin"),
        output.expect("API stdout"),
    ))
}

fn launch(
    execution: Execution<'_>,
    mut script: Command,
    emit: impl Fn(Vec<String>, usize),
) -> io::Result<Value> {
    let Execution {
        run,
        request,
        data_dir,
        folder,
    } = execution;
    let script = hidden(&mut script).current_dir(folder);
    let (_api, api_in, api_out) = spawn_api(run, data_dir, folder)?;
    let (script, script_in, script_out, stderr) =
        run.track(piped(script).stderr(Stdio::piped()).spawn()?);
    let mut script_in = script_in.expect("script stdin");
    let script_out = script_out.expect("script stdout");
    serde_json::to_writer(&mut script_in, request)?;
    script_in.write_all(b"\n")?;
    let output = Arc::new(Mutex::new(Output::default()));
    let printed = Arc::clone(&output);
    let stderr = stderr.expect("script stderr");
    let drain = thread::spawn(move || output::collect(stderr, &printed));
    thread::spawn(move || {
        let _ = io::copy(&mut BufReader::new(api_out), &mut script_in);
    });
    let (tx, rx) = mpsc::channel();
    thread::spawn(move || {
        let _ = tx.send(relay(script_out, api_in));
    });
    let end = wait_for_end(run, &script, rx, &output, &emit)?;
    // An end record is final. Close the process even when a script left timers or threads open.
    drop(script);
    if drain.is_finished() {
        let _ = drain.join();
    } else {
        // A subprocess can inherit stderr. Bound the delay even if it keeps the pipe open.
        for _ in 0..10 {
            if drain.is_finished() {
                let _ = drain.join();
                break;
            }
            thread::sleep(Duration::from_millis(10));
        }
    }
    output::flush(&output, &emit);
    Ok(finish(end, request.design.as_ref()))
}

fn wait_for_end(
    run: &Run,
    script: &Running,
    completion: mpsc::Receiver<io::Result<Option<Value>>>,
    output: &Mutex<Output>,
    emit: &impl Fn(Vec<String>, usize),
) -> io::Result<Option<Value>> {
    let mut exited = false;
    loop {
        match completion.recv_timeout(Duration::from_millis(250)) {
            Ok(end) => return end,
            Err(mpsc::RecvTimeoutError::Disconnected) => return Ok(None),
            Err(mpsc::RecvTimeoutError::Timeout) => output::flush(output, emit),
        }
        // Give buffered replies another interval to arrive. A subprocess
        // holding the script's stdout open cannot keep the run active.
        if exited || run.stopped() {
            return Ok(None);
        }
        exited = script.poll()?.is_some();
    }
}

fn piped(command: &mut Command) -> &mut Command {
    command.stdin(Stdio::piped()).stdout(Stdio::piped())
}

fn relay(stdout: impl Read, mut api_in: impl Write) -> io::Result<Option<Value>> {
    let mut reader = BufReader::new(stdout);
    let mut line = String::new();
    while reader.read_line(&mut line)? != 0 {
        if line.starts_with("{\"end\":") {
            let end = match serde_json::from_str::<Value>(&line) {
                Ok(mut value) => value
                    .as_object_mut()
                    .and_then(|fields| fields.shift_remove("end")),
                Err(error) => Some(json!({
                    "invalid": format!("tf.design holds data TFStudio cannot read: {error}"),
                })),
            };
            return Ok(end);
        }
        api_in.write_all(line.as_bytes())?;
        line.clear();
    }
    Ok(None)
}

pub(super) fn finish(end: Option<Value>, before: Option<&Value>) -> Value {
    let Some(end) = end else {
        return json!({ "state": "error", "text": null, "line": null });
    };
    if let Some(error) = end.get("error") {
        return json!({ "state": "error", "text": error, "line": end["line"] });
    }
    if let Some(invalid) = end.get("invalid") {
        return json!({ "state": "done", "invalid": invalid });
    }
    let Some(design) = end.get("design") else {
        return json!({ "state": "done" });
    };
    let unnamed = |value: &Value| {
        let mut value = value.clone();
        if let Some(fields) = value.as_object_mut() {
            fields.shift_remove("name");
        }
        value
    };
    if before.is_some_and(|before| unnamed(before) == unnamed(design)) {
        return json!({ "state": "done" });
    }
    match tf_design::Design::from_json(&design.to_string()) {
        Ok(_) => json!({ "state": "done", "design": design }),
        Err(error) => json!({ "state": "done", "invalid": error.to_string() }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn subprocess_runner_rejects_javascript_before_interpreter_discovery() {
        let request = Request {
            language: Language::JavaScript,
            text: String::new(),
            file_name: "test.js".into(),
            file_path: None,
            design: None,
        };
        let answer = execute(
            &Run::default(),
            &PythonRuntime::default(),
            &request,
            Settings {
                data_dir: Path::new("."),
                python: "missing-interpreter",
            },
            |_, _| panic!("Unexpected subprocess output"),
        );
        assert_eq!(answer, failed("JavaScript runs in the Web Worker"));
    }

    #[test]
    fn forwards_automation_requests_and_keeps_the_script_result() {
        let mut wire = Vec::new();
        let incoming = b"{\"id\":1,\"call\":\"findMaterials\"}\n{\"end\":{\"design\":{\"name\":\"Edited\"}}}\n";
        let end = relay(&incoming[..], &mut wire).unwrap();
        assert_eq!(wire, b"{\"id\":1,\"call\":\"findMaterials\"}\n");
        assert_eq!(end, Some(json!({"design": {"name": "Edited"}})));
    }

    #[test]
    fn a_nonfinite_python_design_is_reported_without_sending_it_to_automation() {
        let mut wire = Vec::new();
        let end = relay(
            &b"{\"end\":{\"design\":{\"thickness\":NaN}}}\n"[..],
            &mut wire,
        )
        .unwrap()
        .unwrap();
        assert!(wire.is_empty());
        assert!(end["invalid"].as_str().unwrap().contains("cannot read"));
    }
}
