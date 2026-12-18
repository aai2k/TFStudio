use super::{CallResult, error};
use serde_json::Value;
use std::io::{BufRead, Write};
use std::sync::Arc;
use tf_materials::Catalogs;

pub(super) fn failure(reason: impl std::fmt::Display) -> Value {
    error(format!("Appearance renderer: {reason}"))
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
