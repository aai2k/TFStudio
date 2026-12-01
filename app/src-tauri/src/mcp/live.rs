//! MCP tools for the opt-in desktop connection.

use std::collections::HashMap;
use std::io;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, mpsc};
use std::thread;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use super::jobs::{Event, Jobs};
use super::reports::{merge, take};
use super::tools::Designs;
use super::{same_request_id, tool_reply};
use crate::live_link::{Client, LiveError};

#[derive(Clone, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Binding {
    pub app_design_id: String,
    pub revision: String,
}

impl Binding {
    fn read(answer: &Value) -> Result<Self, String> {
        let required = |key: &str| {
            answer[key]
                .as_str()
                .filter(|text| !text.is_empty())
                .map(str::to_owned)
                .ok_or_else(|| format!("TFStudio returned a design without {key}"))
        };
        Ok(Self {
            app_design_id: required("appDesignId")?,
            revision: required("revision")?,
        })
    }
}

pub(super) const TOOLS: &[&str] = &[
    "listAppDesigns",
    "readAppDesign",
    "applyToApp",
    "selectAppDesign",
    "addAppDesign",
    "deleteAppDesign",
];

pub(super) struct Live {
    sender: mpsc::Sender<Command>,
    pending: HashMap<u64, Pending>,
    next: u64,
    closed: Arc<AtomicBool>,
}

enum Command {
    Program(String),
    Request {
        id: u64,
        method: &'static str,
        params: Value,
    },
}

struct Pending {
    request: Option<Value>,
    name: &'static str,
    action: Action,
}

enum Action {
    List,
    Read,
    Select,
    Add(Option<String>),
    Delete,
    Apply {
        design_id: String,
        submitted: Arc<Value>,
        binding: Binding,
        job: Option<usize>,
    },
}

pub(super) type Answer = Result<Value, String>;

impl Live {
    pub fn start(mut client: Client, events: mpsc::Sender<Event>) -> io::Result<Self> {
        let (sender, commands) = mpsc::channel();
        let closed = Arc::new(AtomicBool::new(false));
        let closing = Arc::clone(&closed);
        thread::Builder::new()
            .name("mcp-live".into())
            .spawn(move || {
                for command in commands {
                    if closing.load(Ordering::Relaxed) {
                        break;
                    }
                    match command {
                        Command::Program(program) => client.set_program(program),
                        Command::Request { id, method, params } => {
                            let result = client.request(method, params).map_err(failure_text);
                            let version = client.app_version().map(str::to_owned);
                            if events.send(Event::LiveAnswer(id, result, version)).is_err() {
                                break;
                            }
                        }
                    }
                }
            })?;
        Ok(Self {
            sender,
            pending: HashMap::new(),
            next: 0,
            closed,
        })
    }

    pub fn client_info(&self, info: &Value) {
        let program = ["title", "name"]
            .into_iter()
            .filter_map(|key| info[key].as_str())
            .find(|text| !text.trim().is_empty());
        if let Some(program) = program {
            let _ = self.sender.send(Command::Program(program.to_owned()));
        }
    }

    pub fn call(
        &mut self,
        id: &Value,
        name: &'static str,
        params: &Map<String, Value>,
        designs: &Designs,
    ) -> Result<(), String> {
        let given = |key| {
            params
                .get(key)
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
        };
        let (method, params, action) = match name {
            "listAppDesigns" => ("designs", json!({}), Action::List),
            "readAppDesign" => {
                let args = given("appDesignId")
                    .map_or_else(|| json!({}), |app_id| json!({"appDesignId": app_id}));
                ("read", args, Action::Read)
            }
            "selectAppDesign" => (
                "select",
                json!({"appDesignId": params["appDesignId"]}),
                Action::Select,
            ),
            "deleteAppDesign" => (
                "delete",
                json!({"appDesignId": params["appDesignId"]}),
                Action::Delete,
            ),
            "addAppDesign" => {
                let design_id = given("designId");
                let mut args = json!({});
                if let Some(id) = design_id {
                    args["design"] = (**designs.get(id)?).clone();
                }
                if let Some(folder) = given("folder") {
                    args["folder"] = json!(folder);
                }
                ("add", args, Action::Add(design_id.map(str::to_owned)))
            }
            "applyToApp" => {
                let design_id = params["designId"].as_str().unwrap_or_default();
                let binding = designs.binding(design_id)?.ok_or_else(|| {
                    format!("{design_id} was not read from TFStudio; readAppDesign reads a design open there into the session")
                })?;
                return self.apply(Some(id.clone()), None, design_id, binding, designs);
            }
            _ => return Err("Unknown live tool".into()),
        };
        self.send(
            method,
            params,
            Pending {
                request: Some(id.clone()),
                name,
                action,
            },
        )
    }

    pub fn apply_job(
        &mut self,
        job: usize,
        design_id: &str,
        binding: &Binding,
        designs: &Designs,
    ) -> Result<(), String> {
        self.apply(None, Some(job), design_id, binding, designs)
    }

    fn apply(
        &mut self,
        request: Option<Value>,
        job: Option<usize>,
        design_id: &str,
        binding: &Binding,
        designs: &Designs,
    ) -> Result<(), String> {
        let submitted = Arc::clone(designs.get(design_id)?);
        let mut params = json!(binding);
        params["design"] = (*submitted).clone();
        let action = Action::Apply {
            design_id: design_id.into(),
            submitted,
            binding: binding.clone(),
            job,
        };
        self.send(
            "apply",
            params,
            Pending {
                request,
                name: "applyToApp",
                action,
            },
        )
    }

    fn send(&mut self, method: &'static str, params: Value, call: Pending) -> Result<(), String> {
        self.next += 1;
        let id = self.next;
        self.sender
            .send(Command::Request { id, method, params })
            .map_err(|_| "The connection to TFStudio's live link ended".to_owned())?;
        self.pending.insert(id, call);
        Ok(())
    }

    pub fn cancel(&mut self, id: &Value) {
        for call in self.pending.values_mut() {
            if call
                .request
                .as_ref()
                .is_some_and(|pending| same_request_id(pending, id))
            {
                // A request already sent to the desktop may have changed it.
                // Keep its receipt so the session gets the resulting revision.
                call.request = None;
            }
        }
    }

    pub fn finish(
        &mut self,
        id: u64,
        answer: Answer,
        version: Option<String>,
        designs: &mut Designs,
        jobs: &mut Jobs,
    ) -> Option<Value> {
        let call = self.pending.remove(&id)?;
        let job = match &call.action {
            Action::Apply { job, .. } => *job,
            _ => None,
        };
        let result = answer.and_then(|answer| call.action.complete(answer, version, designs));
        if let Some(job) = job {
            jobs.app_answer(job, result.map(|_| ()));
            return None;
        }
        call.request.map(|id| tool_reply(&id, call.name, result))
    }
}

impl Drop for Live {
    fn drop(&mut self) {
        self.closed.store(true, Ordering::Relaxed);
    }
}

impl Action {
    fn complete(self, mut answer: Value, version: Option<String>, designs: &mut Designs) -> Answer {
        if !answer.is_object() {
            return Err("TFStudio returned an invalid live link response".into());
        }
        match self {
            Self::List => {
                answer["appVersion"] = json!(version);
                Ok(answer)
            }
            Self::Select => Ok(answer),
            Self::Delete => Ok(merge(json!({"deleted": true}), answer)),
            Self::Read => app_design(designs, None, answer, false),
            Self::Add(id) => app_design(designs, id.as_deref(), answer, true),
            Self::Apply {
                design_id,
                submitted,
                binding: before,
                ..
            } => {
                let binding = Binding::read(&answer)?;
                if binding.app_design_id != before.app_design_id {
                    return Err(
                        "TFStudio returned a different design after applying the change".into(),
                    );
                }
                let design = returned_design(&mut answer)?;
                let view =
                    designs.confirm_apply(&design_id, &submitted, &before, design, binding)?;
                Ok(merge(json!({"applied": true}), view))
            }
        }
    }
}

fn app_design(designs: &mut Designs, id: Option<&str>, mut answer: Value, added: bool) -> Answer {
    let binding = Binding::read(&answer)?;
    let design = returned_design(&mut answer)?;
    let mut view = designs.set_from_app(id, design, binding)?;
    if added {
        view["folder"] = take(&mut answer, "folder");
    }
    for key in ["active", "appRunning"] {
        view[key] = take(&mut answer, key);
    }
    Ok(view)
}

fn returned_design(answer: &mut Value) -> Result<Value, String> {
    let design = take(answer, "design");
    if design.is_object() {
        Ok(design)
    } else {
        Err("TFStudio returned no design".into())
    }
}

fn failure_text(error: LiveError) -> String {
    match error.code.as_str() {
        "off" => "TFStudio is not running, or it is not listening for this program. Click Interactive on TFStudio's Optimization tab, then call this again.",
        "denied" => "Deny was clicked in TFStudio when this program asked to work on the open design. Click Interactive on TFStudio's Optimization tab, which lets a program in without asking, then call this again.",
        "timeout" => "TFStudio did not answer; it may be busy. Call this again; for an add or a delete, first check with listAppDesigns whether it was made after all.",
        "protocol" => "The TFStudio that is open speaks another version of the live link. Start this server with the TFStudio of that install.",
        "edited" => "The design changed in TFStudio since it was read: an edit, an undo or a run there. Nothing was applied. Read it again with readAppDesign and make the change on that copy.",
        "switched" => "The design it was read from is no longer the one open in TFStudio: another design or none is open, or it was closed. Nothing was applied; only the open design takes changes.",
        "optimizing" => "A run is going in a TFStudio window. Nothing was applied; apply again once it ends.",
        "noDesign" => "No design is open in TFStudio. Open one there, or name one that listAppDesigns lists.",
        "unknown" => "TFStudio holds no design under that appDesignId, or, to open or delete one, none in a project folder; listAppDesigns lists them with their folders.",
        "noFolder" => "TFStudio has no project folder of that name; listAppDesigns lists them.",
        "unsaved" => "The design has edits in TFStudio that are not saved, which the Recycle Bin's copy would not have. Nothing was deleted; once the user saves it, delete it again.",
        "noBin" => "The Recycle Bin did not take the design's file, so nothing was deleted. Only the user can delete it for good, from TFStudio's Project Explorer.",
        "failed" => "TFStudio could not write or delete the design's file and told its user why. Nothing was changed.",
        _ => return format!("TFStudio refused it: {}", error.message),
    }.into()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp::tools::Tools;

    fn apply_request(
        live: &mut Live,
        commands: &mpsc::Receiver<Command>,
        designs: &Designs,
    ) -> (u64, Value) {
        let args = json!({"designId": "d1"});
        live.call(&json!(1), "applyToApp", args.as_object().unwrap(), designs)
            .unwrap();
        let Command::Request { id, method, params } = commands.try_recv().unwrap() else {
            panic!("expected an apply request");
        };
        assert_eq!(method, "apply");
        (id, params)
    }

    #[test]
    fn apply_receipt_keeps_an_interleaved_acknowledged_edit() {
        let (sender, commands) = mpsc::channel();
        let (events, _) = mpsc::channel();
        let mut jobs = Jobs::new(events);
        let mut live = Live {
            sender,
            pending: HashMap::new(),
            next: 0,
            closed: Arc::new(AtomicBool::new(false)),
        };
        let mut tools = Tools::new(Arc::default());
        let design = automation_design(&tools);
        tools.designs.add_with_binding(
            design,
            Some(Binding {
                app_design_id: "desktop-1".into(),
                revision: "r1".into(),
            }),
        );

        let (id, request) = apply_request(&mut live, &commands, &tools.designs);
        assert_eq!(request["revision"], "r1");
        assert_eq!(
            request["design"]["frontLayers"][0]["thickness"].as_f64(),
            Some(90.0)
        );

        let edit = json!({"designId": "d1", "index": 0, "thickness": 125});
        let edit = tools
            .call("setLayer", edit.as_object().unwrap().clone())
            .unwrap();
        assert_eq!(edit["front"][0]["thickness"].as_f64(), Some(125.0));

        let reply = live
            .finish(
                id,
                Ok(receipt(request["design"].clone(), "r2")),
                None,
                &mut tools.designs,
                &mut jobs,
            )
            .unwrap();
        let applied = &reply["result"]["structuredContent"];
        assert_eq!(applied["applied"], true);
        assert_eq!(applied["sessionChanged"], true);
        assert_eq!(applied["appRevision"], "r2");
        assert_eq!(applied["front"][0]["thickness"].as_f64(), Some(90.0));
        let show = json!({"designId": "d1"});
        let stored = tools
            .call("showDesign", show.as_object().unwrap().clone())
            .unwrap();
        assert_eq!(stored["front"][0]["thickness"].as_f64(), Some(125.0));

        let (id, request) = apply_request(&mut live, &commands, &tools.designs);
        assert_eq!(request["revision"], "r2");
        assert_eq!(
            request["design"]["frontLayers"][0]["thickness"].as_f64(),
            Some(125.0)
        );

        let mut stored_by_app = request["design"].clone();
        stored_by_app["name"] = json!("Desktop name");
        let reply = live
            .finish(
                id,
                Ok(receipt(stored_by_app, "r3")),
                None,
                &mut tools.designs,
                &mut jobs,
            )
            .unwrap();
        assert!(
            reply["result"]["structuredContent"]
                .get("sessionChanged")
                .is_none()
        );
        let stored = tools
            .call("showDesign", show.as_object().unwrap().clone())
            .unwrap();
        assert_eq!(stored["name"], "Desktop name");
        assert_eq!(tools.designs.binding("d1").unwrap().unwrap().revision, "r3");
    }

    fn automation_design(tools: &Tools) -> Value {
        let design =
            crate::automation::call("newDesign", vec![json!({})], &tools.catalogs).unwrap();
        crate::automation::call(
            "insertLayer",
            vec![design, json!({"material": "MgF2", "thickness": 90})],
            &tools.catalogs,
        )
        .unwrap()
    }

    fn receipt(design: Value, revision: &str) -> Value {
        json!({"appDesignId": "desktop-1", "revision": revision, "design": design})
    }
}
