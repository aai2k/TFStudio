//! A Web Worker runs the script. Its private API process uses the same stdio
//! protocol, working directory, cancellation and result checks as the console.

mod files;
pub(crate) mod replies;

use super::{HostState, Key, Language, Request, Run, RunRegistry, allowed, process};
use serde_json::{Value, json};
use std::io::{self, BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::ChildStdin;
use std::sync::{Arc, Mutex};
use tauri::{Manager, WebviewWindow, async_runtime, ipc::Channel};

pub(super) struct Session {
    input: Mutex<ChildStdin>,
    folder: PathBuf,
    before: Option<Value>,
    pub(super) replies: Option<replies::Mailbox>,
}

struct WorkerClient {
    events: Channel<String>,
    token: Option<String>,
}

fn key(window: &WebviewWindow, run_id: String) -> Result<Key, String> {
    if !allowed(window) {
        return Err("Script access refused".into());
    }
    Ok((window.label().to_owned(), run_id))
}

impl RunRegistry {
    // A previous reader can wake after the window has reused its run ID.
    fn remove_if_current(&self, key: &Key, run: &Arc<Run>) -> bool {
        let mut runs = self.runs.lock().unwrap();
        if runs.active.get(key).is_some_and(|r| Arc::ptr_eq(r, run)) {
            runs.active.remove(key);
            return true;
        }
        false
    }
}

#[tauri::command]
pub async fn worker_script_start(
    window: WebviewWindow,
    run_id: String,
    request: Request,
    events: Channel<String>,
    token: Option<String>,
) -> Result<(), String> {
    let key = key(&window, run_id)?;
    if !matches!(request.language, Language::JavaScript) {
        return Err("Expected a JavaScript run".into());
    }
    let registry = window.state::<RunRegistry>();
    let run = registry
        .start(key.clone())
        .ok_or("A script with this run ID is already running")?;
    let result = start_api(
        window.app_handle().clone(),
        key.clone(),
        Arc::clone(&run),
        request,
        WorkerClient { events, token },
    );
    if result.is_err() {
        registry.remove_if_current(&key, &run);
    }
    result.map_err(|error| error.to_string())
}

fn start_api(
    app: tauri::AppHandle,
    key: Key,
    run: Arc<Run>,
    request: Request,
    client: WorkerClient,
) -> io::Result<()> {
    if run.stopped() {
        return Err(io::Error::other("Script stopped"));
    }
    let data_dir = app.state::<HostState>().paths().root.clone();
    let folder = process::working_folder(&request, &data_dir).to_owned();
    let (guard, input, output) = process::spawn_api(&run, &data_dir, &folder)?;
    let session = Session {
        input: Mutex::new(input),
        folder,
        before: request.design,
        replies: client.token.map(replies::Mailbox::new),
    };
    run.worker
        .set(session)
        .map_err(|_| io::Error::other("Duplicate script session"))?;
    let events = client.events;
    std::thread::Builder::new().spawn(move || {
        let _guard = guard;
        for line in BufReader::new(output).lines() {
            let Ok(line) = line else { break };
            if run.stopped() || events.send(line).is_err() {
                break;
            }
        }
        // Every API frame contains a JSON value, so an empty line signals EOF.
        if app.state::<RunRegistry>().remove_if_current(&key, &run) {
            let _ = events.send(String::new());
        }
    })?;
    Ok(())
}

async fn with_session<T: Send + 'static>(
    window: WebviewWindow,
    run_id: String,
    task: impl FnOnce(&Session) -> io::Result<T> + Send + 'static,
) -> Result<T, String> {
    let key = key(&window, run_id)?;
    let registry = window.state::<RunRegistry>();
    let run = registry.runs.lock().unwrap().active.get(&key).cloned();
    async_runtime::spawn_blocking(move || {
        let session = run
            .as_ref()
            .filter(|run| !run.stopped())
            .and_then(|run| run.worker.get())
            .ok_or("No active worker script")?;
        task(session).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

fn send_line(mut input: impl Write, line: &str) -> io::Result<()> {
    // Forward non-finite numbers in the API wire syntax without JSON conversion.
    if line.is_empty() || line.contains(['\r', '\n']) {
        return Err(io::Error::other("Expected one API request"));
    }
    writeln!(input, "{line}")
}

#[tauri::command]
pub async fn worker_script_send(
    window: WebviewWindow,
    run_id: String,
    line: String,
) -> Result<(), String> {
    with_session(window, run_id, move |session| {
        send_line(&mut *session.input.lock().unwrap(), &line)
    })
    .await
}

#[derive(serde::Deserialize)]
pub struct FileRequest {
    op: String,
    path: String,
    data: Option<String>,
    exclusive: bool,
}

#[tauri::command]
pub fn worker_script_reply(
    window: WebviewWindow,
    run_id: String,
    token: String,
    sequence: u64,
    line: String,
) -> Result<(), String> {
    let key = key(&window, run_id)?;
    let registry = window.state::<RunRegistry>();
    let runs = registry.runs.lock().unwrap();
    let mailbox = runs
        .active
        .get(&key)
        .and_then(|run| run.worker.get())
        .and_then(|session| session.replies.as_ref())
        .ok_or("No active worker script")?;
    mailbox.send(&token, sequence, line)
}

#[tauri::command]
pub async fn worker_script_file(
    window: WebviewWindow,
    run_id: String,
    file: FileRequest,
) -> Result<String, String> {
    with_session(window, run_id, move |session| {
        files::access(
            &session.folder,
            &file.op,
            &file.path,
            file.data.as_deref(),
            file.exclusive,
        )
    })
    .await
}

#[tauri::command]
pub async fn worker_script_finish(window: WebviewWindow, run_id: String, end: Value) -> Value {
    let Ok(key) = key(&window, run_id) else {
        return json!({ "state": "refused" });
    };
    let registry = window.state::<RunRegistry>();
    let run = registry.runs.lock().unwrap().active.get(&key).cloned();
    let Some(run) = run else {
        return json!({ "state": "stopped" });
    };
    let Some(session) = run.worker.get() else {
        return json!({ "state": "refused" });
    };
    if !registry.remove_if_current(&key, &run) || run.stopped() {
        return json!({ "state": "stopped" });
    }
    run.stop();
    process::finish(Some(end), session.before.as_ref())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_one_api_record_without_changing_nonfinite_values() {
        let mut input = Vec::new();
        let line = r#"{"args":[NaN,Infinity,-Infinity]}"#;
        send_line(&mut input, line).unwrap();
        for invalid in ["", "{}\n{}", "{}\r{}"] {
            assert!(send_line(&mut input, invalid).is_err());
        }
        assert_eq!(String::from_utf8(input).unwrap(), format!("{line}\n"));
    }

    #[test]
    fn late_eof_cannot_remove_a_different_run_or_owner() {
        let runs = RunRegistry::default();
        let key = ("main".to_owned(), "test".to_owned());
        let other = ("other".to_owned(), "test".to_owned());
        let original = runs.start(key.clone()).unwrap();
        assert!(!runs.remove_if_current(&other, &original));
        assert!(runs.remove_if_current(&key, &original));
        let current = runs.start(key.clone()).unwrap();
        assert!(!runs.remove_if_current(&key, &original));
        runs.stop_owner("other");
        assert!(!current.stopped());
        runs.stop_owner("main");
        assert!(current.stopped());
    }
}
