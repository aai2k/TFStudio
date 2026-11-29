use std::ffi::OsString;
use std::io::{self, Write};
use std::sync::{Arc, Mutex, mpsc};
use std::thread;
use std::time::Duration;

use serde_json::{Value, json};

use crate::host::portable::Places;
use crate::live_link::{Client, LINK_FILE, LiveError};

use super::{
    CallResult, error, production::check_options,
    server::{State, lock},
    wire::{self, Call, answer, send},
};

pub(crate) fn live_options(args: &mut Vec<OsString>) -> Result<Option<Client>, String> {
    let mut remaining = Vec::new();
    let mut args_iter = std::mem::take(args).into_iter();
    let mut live = false;
    let mut program = None;
    while let Some(arg) = args_iter.next() {
        match arg.to_str() {
            Some("--live") => live = true,
            Some("--program") if program.is_none() => {
                let name = args_iter
                    .next()
                    .and_then(|name| name.into_string().ok())
                    .filter(|name| !name.is_empty() && !name.starts_with("--"))
                    .ok_or("--program requires a name")?;
                program = Some(name);
            }
            _ => remaining.push(arg),
        }
    }
    *args = remaining;
    if !live {
        return Ok(None);
    }
    let places = Places::detect().map_err(|error| error.to_string())?;
    Ok(Some(Client::new(
        places.user_data_dir.join(LINK_FILE),
        program,
    )))
}

pub(super) fn names(call: &str) -> Option<(&str, &'static [&'static str])> {
    let method = call.strip_prefix("app.")?;
    let options: &[_] = match method {
        "designs" => &[],
        "read" | "select" | "delete" => &["appDesignId"],
        "apply" => &["appDesignId", "revision", "design"],
        "add" => &["design", "folder"],
        _ => return None,
    };
    Some((method, options))
}

pub(super) fn disabled(name: &str) -> CallResult {
    Err(error(format!(
        "{name}: this server was started without --live, so it reaches no open app"
    )))
}

fn request(client: &mut Client, call: &Call) -> CallResult {
    let (method, keys) = names(&call.name).expect("validated live call");
    let mut options = json!({});
    if method != "designs"
        && let Some(given) = call.args.first()
    {
        check_options(&call.name, given, keys)?;
        if !given.is_null() {
            options = given.clone();
        }
        if let Some(path) = nonfinite_path(&options["design"], "design".to_owned()) {
            return Err(error(format!(
                "{}: {path} is NaN or infinite, which the app cannot take",
                call.name
            )));
        }
        wire::json_compatible(&mut options);
    }
    let mut result = client
        .request(method, options)
        .map_err(|reason| refusal(&call.name, reason))?;
    if method == "designs" {
        result["appVersion"] = json!(client.app_version());
    }
    Ok(result)
}

fn nonfinite_path(value: &Value, path: String) -> Option<String> {
    if wire::is_nonfinite(value) {
        return Some(path);
    }
    match value {
        Value::Array(values) => values
            .iter()
            .enumerate()
            .find_map(|(index, child)| nonfinite_path(child, format!("{path}[{index}]"))),
        Value::Object(values) => values
            .iter()
            .find_map(|(key, child)| nonfinite_path(child, format!("{path}.{key}"))),
        _ => None,
    }
}

fn refusal(name: &str, reason: LiveError) -> Value {
    let message = match reason.code.as_str() {
        "off" => {
            "TFStudio is not running, or it is not listening for this program. Click Interactive on TFStudio's Optimization tab, then call this again."
        }
        "denied" => {
            "Deny was clicked in TFStudio when this program asked to work on the open design. Click Interactive on TFStudio's Optimization tab, which lets a program in without asking, then call this again."
        }
        "timeout" => {
            "TFStudio did not answer; it may be busy. Call this again; for an add or a delete, first check with tf.app.designs() whether it was made after all."
        }
        "protocol" => {
            "The TFStudio that is open speaks another version of the live link. Start this server with the TFStudio of that install."
        }
        "edited" => {
            "The design changed in TFStudio since it was read: an edit, an undo or a run there. Nothing was applied. Read it again with tf.app.open_design() and make the change on that copy."
        }
        "switched" => {
            "The design it was read from is no longer the one open in TFStudio: another design or none is open, or it was closed. Nothing was applied; only the open design takes changes."
        }
        "optimizing" => {
            "A run is going in a TFStudio window. Nothing was applied; apply again once it ends."
        }
        "noDesign" => {
            "No design is open in TFStudio. Open one there, or name one that tf.app.designs() lists."
        }
        "unknown" => {
            "TFStudio holds no design under that appDesignId, or, to open or delete one, none in a project folder; tf.app.designs() lists them with their folders."
        }
        "noFolder" => "TFStudio has no project folder of that name; tf.app.folders() lists them.",
        "unsaved" => {
            "The design has edits in TFStudio that are not saved, which the Recycle Bin's copy would not have. Nothing was deleted; once the user saves it, delete it again."
        }
        "noBin" => {
            "The Recycle Bin did not take the design's file, so nothing was deleted. Only the user can delete it for good, from TFStudio's Project Explorer."
        }
        "failed" => {
            "TFStudio could not write or delete the design's file and told its user why. Nothing was changed."
        }
        _ => {
            return json!({
                "message": format!("{name}: TFStudio refused it: {}", reason.message),
                "code": reason.code,
            });
        }
    };
    json!({"message": format!("{name}: {message}"), "code": reason.code})
}

pub(super) struct Requests {
    calls: mpsc::Sender<Call>,
    completed: mpsc::Receiver<()>,
}

impl Requests {
    pub(super) fn start<W: Write + Send + 'static>(
        mut connection: Client,
        state: Arc<Mutex<State<W>>>,
    ) -> io::Result<Self> {
        let (calls, incoming) = mpsc::channel::<Call>();
        let (complete, completed) = mpsc::channel();
        thread::Builder::new()
            .name("api-live".into())
            .spawn(move || {
                for call in incoming {
                    let result = request(&mut connection, &call);
                    if send(&mut lock(&state).output, answer(call.id, result)).is_err() {
                        break;
                    }
                }
                let _ = complete.send(());
            })?;
        Ok(Self { calls, completed })
    }

    pub(super) fn submit(&self, call: Call) -> io::Result<()> {
        self.calls
            .send(call)
            .map_err(|_| io::ErrorKind::BrokenPipe.into())
    }

    pub(super) fn finish(self) {
        drop(self.calls);
        let _ = self.completed.recv_timeout(Duration::from_secs(2));
    }
}
