//! Runs desktop console scripts against a private stdio automation session.

mod assets;
pub mod files;
mod interpreter;
mod process;
#[cfg(feature = "webview-scripts")]
pub mod worker;

#[cfg(any(not(feature = "webview-scripts"), test))]
pub(crate) use assets::Assets;
#[cfg(feature = "webview-scripts")]
pub(crate) use process::Running;
pub(crate) use {interpreter::hidden, process::Run};

use crate::commands::host::HostState;
use crate::host::settings;
use crate::main_window::is_main_app_page as allowed;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::{Emitter, Manager, State, WebviewWindow, async_runtime};

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Language {
    JavaScript,
    Python,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    text: String,
    file_name: String,
    file_path: Option<PathBuf>,
    design: Option<Value>,
    language: Language,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Output<'a> {
    run_id: &'a str,
    lines: Vec<String>,
    dropped: usize,
}

type Key = (String, String);
const MAX_EARLY_STOPS: usize = 128;

#[derive(Default)]
struct Runs {
    active: HashMap<Key, Arc<process::Run>>,
    early_stop: VecDeque<Key>,
}

#[derive(Default)]
pub struct RunRegistry {
    runs: Mutex<Runs>,
    runtimes: interpreter::Runtimes,
}

impl RunRegistry {
    pub fn stop_owner(&self, label: &str) {
        let mut runs = self.runs.lock().unwrap();
        runs.early_stop.retain(|(owner, _)| owner != label);
        for ((owner, _), run) in &runs.active {
            if owner == label {
                run.stop();
            }
        }
    }

    fn start(&self, key: Key) -> Option<Arc<process::Run>> {
        use std::collections::hash_map::Entry;
        let mut runs = self.runs.lock().unwrap();
        let Runs { active, early_stop } = &mut *runs;
        let pending = early_stop.iter().position(|stopped| *stopped == key);
        let stopped = pending.and_then(|index| early_stop.remove(index)).is_some();
        let Entry::Vacant(entry) = active.entry(key) else {
            return None;
        };
        let run = Arc::new(process::Run::default());
        if stopped {
            run.stop();
        }
        entry.insert(Arc::clone(&run));
        Some(run)
    }

    fn stop(&self, key: Key) -> bool {
        let mut runs = self.runs.lock().unwrap();
        if let Some(run) = runs.active.get(&key) {
            run.stop();
            return true;
        }
        // Stop is synchronous, whereas Tauri schedules Run on its async runtime.
        // Keep each console copy's pending click without accumulating late
        // requests for runs that have already finished.
        if !runs.early_stop.contains(&key) {
            if runs.early_stop.len() == MAX_EARLY_STOPS {
                runs.early_stop.pop_front();
            }
            runs.early_stop.push_back(key);
        }
        false
    }
}

fn python_path(host: &HostState) -> String {
    let file = host.paths().settings_path.clone();
    settings::load_settings(&file)["settings"]["pythonPath"]
        .as_str()
        .unwrap_or_default()
        .to_owned()
}

fn failed(text: impl ToString) -> Value {
    json!({ "state": "error", "text": text.to_string(), "line": null })
}

#[tauri::command]
pub async fn script_console_run(window: WebviewWindow, run_id: String, request: Request) -> Value {
    if !allowed(&window) {
        return json!({ "state": "refused" });
    }
    let app = window.app_handle().clone();
    let registry = app.state::<RunRegistry>();
    let key = (window.label().to_owned(), run_id.clone());
    let Some(run) = registry.start(key.clone()) else {
        return failed("A script with this run ID is already running");
    };
    let host = app.state::<HostState>();
    let data_dir = host.paths().root.clone();
    let python = python_path(&host);
    let worker_app = app.clone();
    let outcome = async_runtime::spawn_blocking(move || {
        let emit = |lines, dropped| {
            let output = Output {
                run_id: &run_id,
                lines,
                dropped,
            };
            let _ = window.emit_to(window.label(), "script-console-output", output);
        };
        let registry = worker_app.state::<RunRegistry>();
        process::execute(
            &run,
            &registry.runtimes,
            &request,
            process::Settings {
                data_dir: &data_dir,
                python: &python,
            },
            emit,
        )
    })
    .await;
    registry.runs.lock().unwrap().active.remove(&key);
    outcome.unwrap_or_else(failed)
}

#[tauri::command]
pub fn script_console_stop(
    window: WebviewWindow,
    run_id: String,
    registry: State<'_, RunRegistry>,
) -> bool {
    allowed(&window) && registry.stop((window.label().to_owned(), run_id))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stops_a_run_even_if_stop_is_processed_first() {
        let runs = RunRegistry::default();
        let key = ("main".to_owned(), "run-one".to_owned());
        let next = ("main".to_owned(), "run-next".to_owned());
        assert!(!runs.stop(key.clone()));
        assert!(!runs.stop(next.clone()));
        assert!(
            !runs
                .start(("main".to_owned(), "run-two".to_owned()))
                .unwrap()
                .stopped()
        );
        assert!(runs.start(key).unwrap().stopped());
        assert!(runs.start(next).unwrap().stopped());
    }
}

#[tauri::command]
pub async fn script_console_find_python(window: WebviewWindow, set_path: Option<String>) -> Value {
    if !allowed(&window) {
        return json!({ "missing": { "reason": "none" } });
    }
    let path = set_path.unwrap_or_else(|| python_path(&window.state::<HostState>()));
    async_runtime::spawn_blocking(move || interpreter::find_python(&path, &process::Run::default()))
        .await
        .unwrap_or_else(|_| json!({ "missing": { "reason": "none" } }))
}
