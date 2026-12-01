mod recorded;

use std::io;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, mpsc::Sender};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{Map, Value, json};

use super::live::{Binding, Live};
use super::tools::{Designs, Tools, automation_error, same_layers};
use super::{same_request_id, tool_reply};

const MAX_WAIT_SECONDS: f64 = 50.0;
const STOP_GRACE: Duration = Duration::from_secs(10);
const PROGRESS_INTERVAL: Duration = Duration::from_millis(250);

pub(super) enum Event {
    Line(io::Result<Vec<u8>>),
    Eof,
    Tick,
    Finished(usize, Result<Value, String>),
    LiveAnswer(u64, Result<Value, String>, Option<String>),
}

pub(super) struct Jobs {
    sender: Sender<Event>,
    entries: Vec<Job>,
    waiters: Vec<Waiter>,
}

struct Waiter {
    request: Value,
    name: String,
    job: usize,
    started_job: bool,
    include_trials: bool,
    deadline: Instant,
}

struct Job {
    id: usize,
    kind: String,
    source_id: String,
    source_design: Arc<Value>,
    binding: Option<Binding>,
    apply_to_app: bool,
    applying: bool,
    applied: bool,
    app_refusal: Option<String>,
    started: Instant,
    stop: Arc<AtomicBool>,
    stop_deadline: Option<Instant>,
    progress: Arc<Mutex<Progress>>,
    ended: Option<Instant>,
    result: Option<Arc<Value>>,
    error: Option<String>,
    design_id: Option<String>,
}

#[derive(Default)]
struct Progress {
    latest: Map<String, Value>,
    published: Map<String, Value>,
    last_post: Option<Instant>,
    rows: usize,
    closed: bool,
    replace_readouts: bool,
}

impl Progress {
    fn update(&mut self, hook: &str, args: Value) {
        if self.closed {
            return;
        }
        let patch = match hook {
            "onRow" | "onGeneration" => {
                self.rows += 1;
                return;
            }
            "onProgress" => args[0].clone(),
            "onEvent" => json!({
                "event": args[0]["type"], "phase": args[0]["phase"],
                "round": args[0]["round"], "mf": args[1]["mf"],
            }),
            "onStart" => json!({"seed": args[0]["seed"]}),
            _ => return,
        };
        if let Value::Object(readouts) = patch {
            if self.replace_readouts {
                self.latest.clear();
            }
            self.latest.extend(
                readouts
                    .into_iter()
                    .filter(|(_, value)| value.is_number() || value.is_string()),
            );
        }
    }

    fn read(&mut self, ended: bool) -> &Map<String, Value> {
        let now = Instant::now();
        if self.latest != self.published
            && (ended
                || self
                    .last_post
                    .is_none_or(|last| now - last >= PROGRESS_INTERVAL))
        {
            self.published.clone_from(&self.latest);
            self.last_post = Some(now);
        }
        &self.published
    }
}

impl Job {
    fn stop(&mut self) {
        if self.ended.is_none() && self.stop_deadline.is_none() && !self.applying {
            self.stop.store(true, Ordering::Relaxed);
            self.stop_deadline = Some(Instant::now() + STOP_GRACE);
        }
    }

    fn summary(&self) -> Value {
        let state = match (self.ended, self.stop_deadline, &self.error) {
            (None, None, _) if self.applying => "applying",
            (None, None, _) => "running",
            (None, Some(_), _) => "stopping",
            (Some(_), Some(_), _) => "stopped",
            (Some(_), None, Some(_)) => "failed",
            (Some(_), None, None) => "done",
        };
        let elapsed = self.ended.unwrap_or_else(Instant::now) - self.started;
        let mut view = json!({
            "jobId": format!("j{}", self.id + 1), "kind": self.kind, "state": state,
            "sourceDesignId": self.source_id, "elapsedSec": (elapsed.as_secs_f64() * 10.0).round() / 10.0,
        });
        if let Some(error) = &self.error {
            view["error"] = json!(error);
        }
        if !self.applying
            && let Some(id) = &self.design_id
        {
            view["designId"] = json!(id);
        }
        view
    }

    fn view(&self, include_trials: bool) -> Value {
        let mut view = self.summary();
        let mut progress = self.progress.lock().unwrap_or_else(|err| err.into_inner());
        view["progress"] = json!(progress.read(self.ended.is_some() || self.applying));
        if progress.rows != 0 {
            view["rows"] = json!(progress.rows);
        }
        drop(progress);
        if !self.applying
            && let Some(result) = self.result.as_deref()
        {
            view["result"] = if self.kind == "sampleMonteCarlo" {
                recorded::sample_summary(result, include_trials)
            } else {
                result.clone()
            };
        }
        if self.apply_to_app && self.ended.is_some() {
            view["applied"] = json!(self.applied);
        }
        if let Some(refusal) = &self.app_refusal {
            view["appRefusal"] = json!(refusal);
        }
        view
    }
}

impl Jobs {
    pub fn new(sender: Sender<Event>) -> Self {
        Self {
            sender,
            entries: Vec::new(),
            waiters: Vec::new(),
        }
    }

    fn find(&self, id: &str) -> Result<usize, String> {
        if let Some(job) = super::tools::lookup_id(id, 'j', self.entries.len()) {
            return Ok(job);
        }
        let ids = super::tools::joined_ids('j', self.entries.len());
        let known = if ids.is_empty() { "none" } else { &ids };
        Err(format!("Unknown job '{id}'. Jobs: {known}"))
    }

    pub fn call(
        &mut self,
        id: &Value,
        name: &str,
        args: &mut Map<String, Value>,
        tools: &Tools,
    ) -> Option<Value> {
        let result = match name {
            "listJobs" => {
                Ok(json!({"jobs": self.entries.iter().map(Job::summary).collect::<Vec<_>>()}))
            }
            "stopJob" => self.find(text(&args["jobId"])).map(|id| {
                let job = &mut self.entries[id];
                job.stop();
                job.view(false)
            }),
            _ => return self.wait(id, name, args, tools),
        };
        Some(tool_reply(id, name, result))
    }

    fn wait(
        &mut self,
        id: &Value,
        name: &str,
        args: &mut Map<String, Value>,
        tools: &Tools,
    ) -> Option<Value> {
        let starting = name != "jobStatus";
        let include_trials = args.shift_remove("values") == Some(Value::Bool(true));
        let wait = args
            .remove("waitSeconds")
            .and_then(|raw| raw.as_f64())
            .unwrap_or(if starting { 30.0 } else { 0.0 });
        if !(0.0..=MAX_WAIT_SECONDS).contains(&wait) {
            return Some(tool_reply(
                id,
                name,
                Err("waitSeconds is from 0 to 50".into()),
            ));
        }
        let index = if starting {
            self.start(name, std::mem::take(args), tools)
        } else {
            self.find(text(&args["jobId"]))
        };
        match index {
            Err(error) => Some(tool_reply(id, name, Err(error))),
            Ok(job) if wait == 0.0 || self.entries[job].ended.is_some() => Some(tool_reply(
                id,
                name,
                Ok(self.entries[job].view(include_trials)),
            )),
            Ok(job) => {
                self.waiters.push(Waiter {
                    request: id.clone(),
                    name: name.into(),
                    job,
                    started_job: starting,
                    include_trials,
                    deadline: Instant::now() + Duration::from_secs_f64(wait),
                });
                None
            }
        }
    }

    fn start(
        &mut self,
        name: &str,
        mut args: Map<String, Value>,
        tools: &Tools,
    ) -> Result<usize, String> {
        let apply_to_app = args.shift_remove("applyToApp") == Some(Value::Bool(true));
        let source_id = args.get("designId").and_then(Value::as_str);
        let binding = source_id
            .and_then(|id| tools.designs.binding(id).ok().flatten())
            .cloned();
        if apply_to_app && binding.is_none() {
            let source_id = source_id.unwrap_or_default();
            return Err(format!(
                "applyToApp needs a design read from TFStudio, and {source_id} was not; readAppDesign reads one"
            ));
        }
        let input = self.input(name, &mut args, tools)?;
        let id = self.entries.len();
        let stop = Arc::new(AtomicBool::new(false));
        let progress = Arc::new(Mutex::new(Progress {
            replace_readouts: matches!(name, "characterizeFilm" | "fitBatchMeasurements"),
            ..Progress::default()
        }));
        let worker = Job {
            id,
            kind: name.into(),
            source_id: input.source_id.clone(),
            source_design: Arc::clone(&input.design),
            binding,
            apply_to_app,
            applying: false,
            applied: false,
            app_refusal: None,
            started: Instant::now(),
            stop: Arc::clone(&stop),
            stop_deadline: None,
            progress: Arc::clone(&progress),
            ended: None,
            result: None,
            error: None,
            design_id: None,
        };
        let sender = self.sender.clone();
        let catalogs = Arc::clone(&tools.catalogs);
        let kind = name.to_owned();
        thread::Builder::new()
            .name(format!("mcp-j{}", id + 1))
            .spawn(move || {
                let result = std::panic::catch_unwind(|| {
                    input.run(
                        &kind,
                        Value::Object(args),
                        &catalogs,
                        &stop,
                        |hook, readouts| {
                            progress
                                .lock()
                                .unwrap_or_else(|err| err.into_inner())
                                .update(hook, readouts);
                        },
                    )
                })
                .unwrap_or_else(|_| Err("the job ended without an answer".into()));
                let _ = sender.send(Event::Finished(id, result));
            })
            .map_err(|error| error.to_string())?;
        self.entries.push(worker);
        Ok(id)
    }

    pub fn cancel(&mut self, request: &Value) {
        let Some(index) = self
            .waiters
            .iter()
            .rposition(|waiter| same_request_id(&waiter.request, request))
        else {
            return;
        };
        let waiter = self.waiters.remove(index);
        if waiter.started_job {
            self.entries[waiter.job].stop();
        }
    }

    pub fn finish(
        &mut self,
        index: usize,
        result: Result<Value, String>,
        designs: &mut Designs,
        live: Option<&mut Live>,
    ) {
        let job = &mut self.entries[index];
        if job.ended.is_some() {
            return;
        }
        match result {
            Ok(mut value) if matches!(job.kind.as_str(), "refine" | "synthesize") => {
                let answer = value["design"].take();
                if !answer.is_null() {
                    let layers_changed = !same_layers(&answer, &job.source_design);
                    let reuse_source = !layers_changed
                        && designs
                            .get(&job.source_id)
                            .is_ok_and(|current| Arc::ptr_eq(current, &job.source_design));
                    job.design_id = Some(if reuse_source {
                        job.source_id.clone()
                    } else {
                        designs.add_with_binding(answer, job.binding.clone())
                    });
                    if layers_changed
                        && job.apply_to_app
                        && job.stop_deadline.is_none()
                        && let Some((binding, design)) =
                            job.binding.as_ref().zip(job.design_id.as_deref())
                    {
                        let apply = live
                            .ok_or_else(|| "The live link is unavailable".to_owned())
                            .and_then(|live| live.apply_job(index, design, binding, designs));
                        job.applying = apply.is_ok();
                        job.app_refusal = apply.err();
                    }
                }
                if let Value::Object(mut result) = value["result"].take() {
                    for key in ["frontLayers", "backLayers", "layers"] {
                        result.remove(key);
                    }
                    job.result = Some(Arc::new(Value::Object(result)));
                }
            }
            Ok(value) => job.result = Some(Arc::new(value)),
            Err(error) => {
                // Legacy worker errors settle a job as failed even after Stop.
                job.stop_deadline = None;
                job.error = Some(error);
            }
        }
        if !job.applying {
            job.ended = Some(Instant::now());
        }
    }

    pub fn app_answer(&mut self, index: usize, result: Result<(), String>) {
        let job = &mut self.entries[index];
        job.applying = false;
        job.applied = result.is_ok();
        job.app_refusal = result.err();
        job.ended = Some(Instant::now());
    }

    pub fn deadline(&self) -> Option<Instant> {
        self.waiters
            .iter()
            .map(|waiter| waiter.deadline)
            .chain(
                self.entries
                    .iter()
                    .filter(|job| job.ended.is_none())
                    .filter_map(|job| job.stop_deadline),
            )
            .min()
    }

    pub fn replies(&mut self) -> Vec<Value> {
        let now = Instant::now();
        for job in &mut self.entries {
            if job.ended.is_none() && job.stop_deadline.is_some_and(|deadline| deadline <= now) {
                job.error = Some("the job did not answer Stop in time".into());
                job.progress
                    .lock()
                    .unwrap_or_else(|err| err.into_inner())
                    .closed = true;
                job.ended = Some(now);
            }
        }
        let mut replies = Vec::new();
        self.waiters.retain(|waiter| {
            let job = &self.entries[waiter.job];
            if job.ended.is_none() && waiter.deadline > now {
                return true;
            }
            replies.push(tool_reply(
                &waiter.request,
                &waiter.name,
                Ok(job.view(waiter.include_trials)),
            ));
            false
        });
        replies
    }
}

impl Drop for Jobs {
    fn drop(&mut self) {
        for job in &mut self.entries {
            job.stop();
        }
    }
}

fn text(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}

fn job_error(request: &Value, error: Value) -> String {
    if error["code"] == "unknownOption" && error["details"]["call"] == "synthesize settings" {
        let method = match text(&request["method"]) {
            "needle" => "Needle",
            "ge" => "Gradual Evolution",
            "structural" => "Structural",
            "deep" => "Deep Synthesis",
            _ => return automation_error(error),
        };
        let option = text(&error["details"]["option"]);
        return format!("{method} settings: unknown setting '{option}'");
    }
    automation_error(error)
}
