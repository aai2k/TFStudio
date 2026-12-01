use std::sync::Arc;
use std::sync::atomic::AtomicBool;

use serde_json::{Map, Value, json};
use tf_materials::Catalogs;

use super::{Job, Jobs, job_error, text};
use crate::automation;
use crate::mcp::tools::{Tools, automation_error};

pub(super) fn sample_summary(result: &Value, include_trials: bool) -> Value {
    let mut sample = json!({
        "nTrials": result["nTrials"], "seed": result["seed"],
        "settings": result["settings"], "spec": result["spec"],
    });
    if include_trials {
        sample["trials"] = result["trials"].clone();
    }
    sample
}

pub(super) struct JobInput {
    pub source_id: String,
    pub design: Arc<Value>,
    replay: Option<(Arc<Value>, Value)>,
}

impl JobInput {
    pub fn run(
        self,
        kind: &str,
        options: Value,
        catalogs: &Arc<Catalogs>,
        stop: &AtomicBool,
        emit: impl FnMut(&str, Value),
    ) -> Result<Value, String> {
        if let Some((sample, view)) = self.replay {
            return automation::recorded_view(&sample, &view, &options, stop, emit)
                .map_err(automation_error);
        }
        let request = [(*self.design).clone(), options];
        automation::run_job(kind, &request, catalogs, stop, emit)
            .map_err(|error| job_error(&request[1], error))
    }
}

impl Jobs {
    fn recording(&self, id: &str) -> Result<(&Job, &Arc<Value>), String> {
        let job = &self.entries[self.find(id)?];
        if job.kind != "sampleMonteCarlo" {
            return Err(format!(
                "Give the jobId from sampleMonteCarlo. {id} is a {} job.",
                job.kind
            ));
        }
        let sample = job
            .result
            .as_ref()
            .filter(|run| run["nTrials"].as_u64().is_some_and(|count| count > 0))
            .ok_or_else(|| format!("{id} has no recorded trials available. Check jobStatus."))?;
        Ok((job, sample))
    }

    pub(in crate::mcp) fn trial_design(
        &self,
        args: &Map<String, Value>,
        tools: &mut Tools,
    ) -> Result<Value, String> {
        let (_, sample) = self.recording(text(&args["jobId"]))?;
        let design = automation::recorded_trial_design(
            sample,
            &args["trial"],
            args.get("name").unwrap_or(&Value::Null),
        )
        .map_err(automation_error)?;
        Ok(tools.add_design(design))
    }

    pub(super) fn input(
        &self,
        name: &str,
        args: &mut Map<String, Value>,
        tools: &Tools,
    ) -> Result<JobInput, String> {
        if name == "monteCarloView" {
            let id = args.shift_remove("jobId").unwrap_or_default();
            let (job, sample) = self.recording(text(&id))?;
            return Ok(JobInput {
                source_id: job.source_id.clone(),
                design: Arc::clone(&job.source_design),
                replay: Some((
                    Arc::clone(sample),
                    args.shift_remove("view").unwrap_or_default(),
                )),
            });
        }
        let id = args.shift_remove("designId").unwrap_or_default();
        Ok(JobInput {
            source_id: text(&id).to_owned(),
            design: Arc::clone(tools.designs.get(text(&id))?),
            replay: None,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp::jobs::Event;
    use crate::mcp::live::Binding;
    use std::sync::mpsc;

    #[test]
    fn a_trial_copy_has_its_own_session_id_and_no_desktop_binding() {
        let (sender, events) = mpsc::channel();
        let mut jobs = Jobs::new(sender);
        let mut tools = Tools::new(Arc::default());
        let design = json!({
            "name": "Original", "substrate": {"material": "BK7"},
            "frontLayers": [{"id": "film", "material": "SiO2", "thickness": 90}]
        });
        let binding = Binding {
            app_design_id: "desktop-1".into(),
            revision: "r1".into(),
        };
        let id = tools
            .designs
            .add_with_binding(design, Some(binding.clone()));
        let args = json!({"designId": id, "runs": 1, "seed": 37});
        jobs.start(
            "sampleMonteCarlo",
            args.as_object().unwrap().clone(),
            &tools,
        )
        .unwrap();
        let Event::Finished(job, result) = events.recv().unwrap() else {
            panic!("expected sampling result")
        };
        jobs.finish(job, result, &mut tools.designs, None);
        let args = json!({"jobId": "j1", "trial": 1});
        let copy = jobs
            .trial_design(args.as_object().unwrap(), &mut tools)
            .unwrap();
        let copied_id = copy["designId"].as_str().unwrap();
        assert_ne!(copied_id, id);
        assert!(tools.designs.binding(copied_id).unwrap().is_none());
        assert!(tools.designs.binding(&id).unwrap() == Some(&binding));
    }
}
