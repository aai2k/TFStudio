use super::{CallResult, error};
#[cfg(not(feature = "webview-scripts"))]
use crate::script_console::{Assets, Run, hidden};
use serde_json::Value;
#[cfg(not(feature = "webview-scripts"))]
use std::io::{self, BufReader, BufWriter};
use std::io::{BufRead, Write};
#[cfg(not(feature = "webview-scripts"))]
use std::process::{Command, Stdio};
use std::sync::Arc;
use tf_materials::Catalogs;

#[cfg(feature = "webview-scripts")]
pub(super) use super::webview::invoke;

pub(super) fn failure(reason: impl std::fmt::Display) -> Value {
    error(format!("Appearance renderer: {reason}"))
}

#[cfg(not(feature = "webview-scripts"))]
fn command(assets: &Assets, request: &Value) -> io::Result<Command> {
    let dir = assets.stage("appearance")?;
    let entry = dir.join("renderer.cjs");
    if !entry.is_file() {
        return Err(io::Error::other(
            "The packaged appearance renderer is missing",
        ));
    }
    super::resources::stage(&dir, request)?;
    let mut command = Command::new(assets.node()?);
    hidden(&mut command)
        .env_clear()
        .arg("--no-global-search-paths")
        .arg(entry)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    if let Some(root) = std::env::var_os("SystemRoot") {
        command.env("SystemRoot", root);
    }
    Ok(command)
}

#[cfg(not(feature = "webview-scripts"))]
pub(super) fn invoke(request: &Value, catalogs: Option<&Arc<Catalogs>>) -> CallResult {
    let assets = Assets::create().map_err(failure)?;
    let child = command(&assets, request)
        .and_then(|mut cmd| cmd.spawn())
        .map_err(failure)?;
    // The guard reaps the child on the final record and on all protocol errors.
    let (_guard, input, output, _) = Run::default().track(child);
    exchange(
        request,
        catalogs,
        BufWriter::new(input.unwrap()),
        BufReader::new(output.unwrap()),
    )
}

fn send(input: &mut impl Write, value: &Value) -> Result<(), Value> {
    serde_json::to_writer(&mut *input, value).map_err(failure)?;
    input
        .write_all(b"\n")
        .and_then(|()| input.flush())
        .map_err(failure)
}

fn receive(output: &mut impl BufRead) -> CallResult {
    let mut line = Vec::new();
    if output.read_until(b'\n', &mut line).map_err(failure)? == 0 {
        return Err(failure("exited without a reply"));
    }
    let value: Value = serde_json::from_slice(&line).map_err(failure)?;
    if let Some(message) = value.get("error").and_then(Value::as_str) {
        return Err(failure(message));
    }
    Ok(value)
}

pub(super) fn exchange(
    request: &Value,
    catalogs: Option<&Arc<Catalogs>>,
    mut input: impl Write,
    mut output: impl BufRead,
) -> CallResult {
    send(&mut input, request)?;
    let mut reply = receive(&mut output)?;
    let Some(catalogs) = catalogs else {
        return Ok(reply);
    };
    let payload = reply
        .as_object_mut()
        .and_then(|fields| fields.shift_remove("payload"))
        .ok_or_else(|| failure("expected an optical spectrum request"))?;
    let spectra = crate::analysis::evaluate("opticalSpectra", payload, Some(catalogs.clone()))
        .map_err(failure)?;
    send(&mut input, &spectra)?;
    drop(input);
    drop(spectra);
    receive(&mut output)
}
