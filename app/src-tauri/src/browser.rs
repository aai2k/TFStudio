//! Entry points of the browser worker. Payloads use the same JSON as the desktop renderer.

use std::cell::RefCell;
use std::sync::atomic::{AtomicBool, Ordering};

use js_sys::Function;
use serde::{Serialize, de::DeserializeOwned};
use serde_json::{Value, json};
use wasm_bindgen::prelude::*;

use crate::{
    benchmark_run, deep_run, gradual_run, nk_run, refinement_run, structural_run, synthesis_run,
};

thread_local! {
    static REPORT: RefCell<Option<Function>> = const { RefCell::new(None) };
}

fn with_reporter<T>(reporter: Function, execute: impl FnOnce() -> T) -> T {
    REPORT.with(|report| {
        let previous = report.replace(Some(reporter));
        let result = execute();
        report.replace(previous);
        result
    })
}

pub(crate) fn report(value: impl Serialize) -> bool {
    REPORT.with(|report| {
        let reporter = report.borrow();
        let Some(reporter) = reporter.as_ref() else {
            return false;
        };
        let Ok(message) = serde_json::to_string(&value) else {
            return false;
        };
        reporter
            .call1(&JsValue::UNDEFINED, &JsValue::from_str(&message))
            .ok()
            .and_then(|answer| answer.as_bool())
            .unwrap_or(false)
    })
}

#[wasm_bindgen]
pub fn analyze(operation: &str, payload: &str, reporter: Function) -> Result<String, JsError> {
    let payload = serde_json::from_str(payload)?;
    let answer = with_reporter(reporter, || {
        crate::analysis::evaluate(operation, payload, None)
    })
    .map_err(|error| JsError::new(&error))?;
    Ok(serde_json::to_string(&answer)?)
}

struct Sink<'a>(&'a AtomicBool);

impl Sink<'_> {
    fn event(&self, value: impl Serialize) {
        if report(value) {
            self.0.store(true, Ordering::Relaxed);
        }
    }
}

impl refinement_run::Sink for Sink<'_> {
    fn send(&self, event: refinement_run::RefinementEvent) {
        self.event(event);
    }
}

impl synthesis_run::Sink for Sink<'_> {
    fn send(&self, event: synthesis_run::SynthesisEvent) {
        self.event(event);
    }
}

impl nk_run::Sink for Sink<'_> {
    fn send(&self, event: nk_run::CharacterizationEvent) {
        self.event(event);
    }
}

impl benchmark_run::Sink for Sink<'_> {
    fn send(&self, event: benchmark_run::BenchmarkEvent) {
        self.event(event);
    }
}

fn read<T: DeserializeOwned>(value: Value) -> Result<T, JsError> {
    Ok(serde_json::from_value(value)?)
}

#[wasm_bindgen]
pub fn run(command: &str, id: u32, payload: &str, reporter: Function) -> Result<(), JsError> {
    let request: Value = serde_json::from_str(payload)?;
    let stop = AtomicBool::new(false);
    let sink = Sink(&stop);
    with_reporter(reporter, || {
        match command {
            "start_refinement" => refinement_run::execute(id, &read(request)?, None, &stop, &sink),
            "start_needle" => synthesis_run::execute(id, &read(request)?, None, &stop, &sink),
            "start_gradual" => gradual_run::execute(id, &read(request)?, None, &stop, &sink),
            "start_structural" => structural_run::execute(id, &read(request)?, None, &stop, &sink),
            "start_deep" => deep_run::execute(id, &read(request)?, None, &stop, &sink),
            "start_characterization" => nk_run::execute(id, &read(request)?, None, &stop, &sink),
            "start_benchmark" => benchmark_run::execute(id, &read(request)?, None, &stop, &sink),
            _ => return Err(JsError::new(&format!("This browser cannot run {command}."))),
        }
        Ok(())
    })
}

#[wasm_bindgen]
pub fn merit_values(payload: &str) -> Result<String, JsError> {
    use crate::merit_view::{MeritRequest, MeritView};
    let request: MeritRequest = serde_json::from_str(payload)?;
    let design = request.design(None)?;
    Ok(serde_json::to_string(&MeritView::compute(
        &design, &request,
    )?)?)
}

pub(crate) fn should_stop() -> bool {
    report(Value::Null)
}

pub(crate) fn report_progress(done: usize, total: usize) -> bool {
    report(json!({ "done": done, "total": total }))
}

#[wasm_bindgen]
pub fn read_design(bytes: &[u8]) -> Result<String, JsError> {
    let design =
        crate::design_file::read_design_bytes(bytes).map_err(|error| JsError::new(&error))?;
    Ok(serde_json::to_string(&design)?)
}

#[wasm_bindgen]
pub fn material_yaml(text: &str) -> Result<String, JsError> {
    let data: Value = serde_yaml::from_str(text)?;
    Ok(serde_json::to_string(&data)?)
}

#[wasm_bindgen]
pub fn decode_text(bytes: &[u8]) -> String {
    crate::text::decode_text(bytes)
}
