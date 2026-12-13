//! The MCP stdio session. Standard output carries JSON-RPC messages only.

mod jobs;
mod live;
mod reports;
mod schema;
mod tools;

#[cfg(test)]
mod appearance_tests;

use std::io::{self, BufRead, Write};
use std::sync::{Arc, mpsc};
use std::thread;
use std::time::Instant;

use serde_json::{Value, json};
use tf_design::load_catalogs;

use crate::automation;
use crate::live_link::Client;
use jobs::{Event, Jobs};
use live::Live;
use schema::{Catalog, integer};
use tools::Tools;

pub(crate) fn start_if_requested() -> bool {
    let mut args: Vec<_> = std::env::args_os().skip(1).collect();
    let Some(index) = args.iter().position(|arg| arg == "--mcp") else {
        return false;
    };
    args.remove(index);
    let result = (|| {
        if args.iter().any(|arg| arg == "--api" || arg == "--mcp") {
            return Err("Select one headless mode".into());
        }
        let live = automation::live_options(&mut args)?;
        let folder = automation::data_folder(args)?;
        let loaded = folder
            .map(|path| load_catalogs(&path.join("Materials")))
            .unwrap_or_default();
        for unreadable in loaded.unreadable {
            eprintln!("[tfstudio-mcp] catalog left out, could not be read: {unreadable:?}");
        }
        serve(Arc::new(loaded.catalogs), live).map_err(|error| error.to_string())
    })();
    if let Err(error) = result {
        eprintln!("[tfstudio-mcp] {error}");
        std::process::exit(1);
    }
    true
}

fn serve(catalogs: Arc<tf_materials::Catalogs>, client: Option<Client>) -> io::Result<()> {
    let (sender, receiver) = mpsc::channel();
    start_input(sender.clone())?;
    let catalog = Catalog::load(client.is_some()).map_err(io::Error::other)?;
    let mut live = client
        .map(|client| Live::start(client, sender.clone()))
        .transpose()?;
    let mut tools = Tools::new(catalogs);
    let mut jobs = Jobs::new(sender);
    let mut output = io::BufWriter::new(io::stdout().lock());
    loop {
        match next_event(&receiver, jobs.deadline()) {
            Event::Eof => break,
            Event::Tick => {}
            Event::Line(line) => {
                if let Some(reply) = receive(&line?, &catalog, &mut tools, &mut jobs, live.as_mut())
                {
                    send(&mut output, reply)?;
                }
            }
            Event::Finished(job, result) => {
                jobs.finish(job, result, &mut tools.designs, live.as_mut())
            }
            Event::LiveAnswer(id, answer, version) => {
                if let Some(reply) = live.as_mut().and_then(|live| {
                    live.finish(id, answer, version, &mut tools.designs, &mut jobs)
                }) {
                    send(&mut output, reply)?;
                }
            }
        }
        for reply in jobs.replies() {
            send(&mut output, reply)?;
        }
    }
    Ok(())
}

fn start_input(input: mpsc::Sender<Event>) -> io::Result<()> {
    thread::Builder::new()
        .name("mcp-stdin".into())
        .spawn(move || {
            for line in io::stdin().lock().split(b'\n') {
                if input.send(Event::Line(line)).is_err() {
                    return;
                }
            }
            let _ = input.send(Event::Eof);
        })
        .map(|_| ())
}

fn next_event(receiver: &mpsc::Receiver<Event>, deadline: Option<Instant>) -> Event {
    let Some(deadline) = deadline else {
        return receiver.recv().unwrap_or(Event::Eof);
    };
    match receiver.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
        Ok(event) => event,
        Err(mpsc::RecvTimeoutError::Timeout) => Event::Tick,
        Err(mpsc::RecvTimeoutError::Disconnected) => Event::Eof,
    }
}

fn send(output: &mut impl Write, message: Value) -> io::Result<()> {
    serde_json::to_writer(&mut *output, &message)?;
    output.write_all(b"\n")?;
    output.flush()
}

fn read_message(raw: &[u8]) -> Result<Option<Value>, Value> {
    let line = String::from_utf8_lossy(raw);
    let line = line.strip_prefix('\u{feff}').unwrap_or(&line);
    if line.trim().is_empty() {
        return Ok(None);
    }
    let message: Value = serde_json::from_str(line)
        .map_err(|_| protocol_error(&Value::Null, -32700, "Parse error"))?;
    if message.is_object() && message.get("method").is_none() {
        return Ok(None);
    }
    if message["method"].is_string()
        && message["jsonrpc"] == "2.0"
        && message
            .get("id")
            .is_none_or(|id| id.is_string() || integer(id))
    {
        Ok(Some(message))
    } else {
        Err(protocol_error(&Value::Null, -32600, "Invalid Request"))
    }
}

fn receive(
    raw: &[u8],
    catalog: &Catalog,
    tools: &mut Tools,
    jobs: &mut Jobs,
    live: Option<&mut Live>,
) -> Option<Value> {
    let message = match read_message(raw) {
        Ok(message) => message?,
        Err(error) => return Some(error),
    };
    let method = message["method"].as_str().expect("validated method");
    let params = &message["params"];
    let Some(id) = message.get("id") else {
        if method == "notifications/cancelled" {
            jobs.cancel(&params["requestId"]);
            if let Some(live) = live {
                live.cancel(&params["requestId"]);
            }
        }
        return None;
    };
    Some(match method {
        "initialize" => {
            if let Some(live) = live {
                live.client_info(&params["clientInfo"]);
            }
            let version = match params["protocolVersion"].as_str() {
                Some("2025-06-18") => "2025-06-18",
                _ => "2025-11-25",
            };
            reply(
                id,
                json!({
                    "protocolVersion": version, "capabilities": { "tools": {} },
                    "serverInfo": { "name": "tfstudio", "title": "TFStudio", "version": env!("CARGO_PKG_VERSION") },
                    "instructions": catalog.instructions,
                }),
            )
        }
        "ping" => reply(id, json!({})),
        "tools/list" => reply(id, json!({"tools": catalog.tools})),
        "tools/call" => return call_tool(id, params, catalog, tools, jobs, live),
        _ => protocol_error(id, -32601, format!("Method not found: {method}")),
    })
}

fn call_tool(
    id: &Value,
    params: &Value,
    catalog: &Catalog,
    tools: &mut Tools,
    jobs: &mut Jobs,
    live: Option<&mut Live>,
) -> Option<Value> {
    let name = params["name"].as_str().unwrap_or_default();
    let Some(schema) = catalog.find(name) else {
        let given = params.get("name").map_or_else(
            || "undefined".into(),
            |value| {
                value
                    .as_str()
                    .map_or_else(|| value.to_string(), str::to_owned)
            },
        );
        return Some(protocol_error(
            id,
            -32602,
            format!("Unknown tool: {given}. Tools: {}", catalog.names),
        ));
    };
    let mut args = params["arguments"].clone();
    if args.is_null() {
        args = json!({});
    }
    if let Some(problem) = schema::problem(schema, &args, "arguments") {
        return Some(tool_reply(id, name, Err(problem)));
    }
    let args = args.as_object_mut().expect("validated object");
    if let Some(live) = live
        && let Some(&live_tool) = live::TOOLS.iter().find(|tool| **tool == name)
    {
        return live
            .call(id, live_tool, args, &tools.designs)
            .err()
            .map(|err| tool_reply(id, name, Err(err)));
    }
    let result = match name {
        "designMethod" => Ok(json!({"method": catalog.method})),
        "monteCarloTrialDesign" => jobs.trial_design(args, tools),
        "refine"
        | "synthesize"
        | "monteCarlo"
        | "sampleMonteCarlo"
        | "monteCarloView"
        | "characterizeFilm"
        | "fitBatchMeasurements"
        | "jobStatus"
        | "stopJob"
        | "listJobs" => {
            return jobs.call(id, name, args, tools);
        }
        _ => tools.call(name, std::mem::take(args)),
    };
    Some(tool_reply(id, name, result))
}

fn same_request_id(a: &Value, b: &Value) -> bool {
    a == b || a.as_f64().is_some_and(|number| b.as_f64() == Some(number))
}

fn reply(id: &Value, result: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": result })
}

fn protocol_error(id: &Value, code: i32, message: impl Into<String>) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message.into() } })
}

fn tool_reply(id: &Value, name: &str, result: Result<Value, String>) -> Value {
    reply(
        id,
        match result {
            Ok(mut value) => {
                let png =
                    (name == "renderAppearance").then(|| reports::take(&mut value, "pngBase64"));
                automation::json_compatible(&mut value);
                let mut content = vec![json!({"type": "text", "text": value.to_string()})];
                if let Some(Value::String(data)) = png {
                    content.push(json!({"type": "image", "mimeType": "image/png", "data": data}));
                }
                json!({"content": content, "structuredContent": value})
            }
            Err(problem) => {
                json!({"content": [{"type": "text", "text": format!("{name}: {problem}")}], "isError": true})
            }
        },
    )
}
