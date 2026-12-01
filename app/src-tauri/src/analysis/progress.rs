use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::{
    Arc, LazyLock, Mutex, MutexGuard,
    atomic::{AtomicBool, AtomicUsize, Ordering},
};

#[derive(Default)]
struct Job {
    stopped: AtomicBool,
    done: AtomicUsize,
    total: AtomicUsize,
}

type Key = (&'static str, String);
static JOBS: LazyLock<Mutex<HashMap<Key, Arc<Job>>>> = LazyLock::new(Mutex::default);

fn jobs() -> MutexGuard<'static, HashMap<Key, Arc<Job>>> {
    JOBS.lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn key(operation: &'static str, payload: &Value) -> Option<Key> {
    Some((operation, payload.get("runId")?.as_str()?.to_string()))
}

pub(super) struct Run {
    key: Key,
    job: Arc<Job>,
}

impl Run {
    pub fn begin(operation: &'static str, payload: &Value) -> Result<Self, String> {
        let key = key(operation, payload).ok_or("The payload has no run ID.")?;
        let mut jobs = jobs();
        if jobs.contains_key(&key) {
            return Err("A job with that ID is already running.".into());
        }
        let job = Arc::new(Job::default());
        jobs.insert(key.clone(), job.clone());
        Ok(Self { key, job })
    }

    pub fn update(&self, done: usize, total: usize) {
        self.job.done.store(done, Ordering::Relaxed);
        self.job.total.store(total, Ordering::Relaxed);
        #[cfg(target_arch = "wasm32")]
        if crate::browser::report_progress(done, total) {
            self.job.stopped.store(true, Ordering::Relaxed);
        }
    }

    pub fn stop_flag(&self) -> &AtomicBool {
        &self.job.stopped
    }

    pub fn is_stopped(&self) -> bool {
        #[cfg(target_arch = "wasm32")]
        if crate::browser::should_stop() {
            self.job.stopped.store(true, Ordering::Relaxed);
        }
        self.job.stopped.load(Ordering::Relaxed)
    }
}

impl Drop for Run {
    fn drop(&mut self) {
        jobs().remove(&self.key);
    }
}

pub(super) fn progress(operation: &'static str, payload: &Value) -> Value {
    let Some(job) = key(operation, payload).and_then(|key| jobs().get(&key).cloned()) else {
        return Value::Null;
    };
    json!({ "done": job.done.load(Ordering::Relaxed), "total": job.total.load(Ordering::Relaxed) })
}

pub(super) fn stop(operation: &'static str, payload: &Value) -> Value {
    let Some(job) = key(operation, payload).and_then(|key| jobs().get(&key).cloned()) else {
        return Value::Bool(false);
    };
    job.stopped.store(true, Ordering::Relaxed);
    Value::Bool(true)
}
