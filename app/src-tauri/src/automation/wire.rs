use serde_json::{Value, json};
use std::hash::{BuildHasher, RandomState};
#[cfg(not(target_arch = "wasm32"))]
use std::io::{self, Write};
use std::sync::OnceLock;

#[cfg(not(target_arch = "wasm32"))]
use super::{
    CallResult, error,
    routes::{self, Route},
};

static NUMBER_MARKER: OnceLock<String> = OnceLock::new();

/// Strict JSON transports carry a nonfinite reading as null, like JSON.stringify.
pub(crate) fn json_compatible(value: &mut Value) {
    if NUMBER_MARKER.get().is_none() {
        return;
    }
    match value {
        Value::String(_) if is_nonfinite(value) => *value = Value::Null,
        Value::Array(items) => items.iter_mut().for_each(json_compatible),
        Value::Object(fields) => fields.values_mut().for_each(json_compatible),
        _ => {}
    }
}

pub(super) fn is_nonfinite(value: &Value) -> bool {
    NUMBER_MARKER.get().is_some_and(|marker| {
        matches!(
            value.as_str().and_then(|text| text.strip_prefix(marker)),
            Some("NaN" | "Infinity" | "-Infinity")
        )
    })
}

pub(super) fn wire_number(number: f64) -> Value {
    if number.is_finite() {
        return json!(number);
    }
    let marker = NUMBER_MARKER
        .get_or_init(|| format!("tfstudio-number-{:016x}-", RandomState::new().hash_one(())));
    let token = if number.is_nan() {
        "NaN"
    } else if number.is_sign_negative() {
        "-Infinity"
    } else {
        "Infinity"
    };
    Value::String(format!("{marker}{token}"))
}

#[cfg(not(target_arch = "wasm32"))]
pub(super) fn send(output: &mut impl Write, message: Value) -> io::Result<()> {
    if let Some(marker) = NUMBER_MARKER.get() {
        let mut json = serde_json::to_string(&message)?;
        if json.contains(marker) {
            for token in ["NaN", "Infinity", "-Infinity"] {
                json = json.replace(&format!("\"{marker}{token}\""), token);
            }
        }
        output.write_all(json.as_bytes())?;
    } else {
        serde_json::to_writer(&mut *output, &message)?;
    }
    output.write_all(b"\n")?;
    output.flush()
}

#[cfg(not(target_arch = "wasm32"))]
pub(super) fn answer(id: Value, result: CallResult) -> Value {
    match result {
        Ok(result) => json!({ "id": id, "result": result }),
        Err(error) => json!({ "id": id, "error": error }),
    }
}

#[cfg(not(target_arch = "wasm32"))]
pub(super) struct Call {
    pub(super) id: Value,
    pub(super) name: String,
    pub(super) route: Route,
    pub(super) args: Vec<Value>,
    pub(super) hooks: Vec<String>,
    pub(super) stopped: bool,
}

#[cfg(not(target_arch = "wasm32"))]
pub(super) enum Request {
    Call(Call),
    Stop(Value),
}

#[cfg(not(target_arch = "wasm32"))]
pub(super) fn parse_request(line: &str) -> Result<Request, Value> {
    let message = read_message(line)?;
    let Value::Object(mut fields) = message else {
        return Err(invalid_request());
    };
    if let Some(id) = fields.remove("stop") {
        return Ok(Request::Stop(id));
    }
    let id = fields
        .remove("id")
        .filter(valid_id)
        .ok_or_else(invalid_request)?;
    let checked = (|| {
        let name = fields.remove("call").unwrap_or(Value::Null);
        let name = name.as_str().unwrap_or("undefined");
        let Some(route) = routes::lookup(name) else {
            return Err(format!("unknown call '{name}'"));
        };
        let args = match fields.remove("args") {
            None => Vec::new(),
            Some(Value::Array(args)) => args,
            _ => return Err(format!("{name}: args is the list of the call's arguments")),
        };
        let stopped = match fields.remove("stopped") {
            None => false,
            Some(Value::Bool(true)) if route.is_job() => true,
            _ => return Err(format!("{name}: stopped is true on a run, or left out")),
        };
        let hooks = requested_hooks(name, route, &args, fields.remove("hooks"))?;
        Ok((name.to_owned(), route, args, hooks, stopped))
    })();
    match checked {
        Ok((name, route, args, hooks, stopped)) => Ok(Request::Call(Call {
            id,
            name,
            route,
            args,
            hooks,
            stopped,
        })),
        Err(message) => Err(answer(id, Err(error(message)))),
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn valid_id(id: &Value) -> bool {
    id.is_string() || id.as_f64().is_some_and(|number| number.fract() == 0.0)
}

#[cfg(not(target_arch = "wasm32"))]
fn read_message(line: &str) -> Result<Value, Value> {
    if let Ok(message) = serde_json::from_str(line) {
        return Ok(message);
    }
    let Some(mut message) = normalize_nonfinite(line) else {
        return Err(answer(
            Value::Null,
            Err(error("a line is one JSON message")),
        ));
    };
    // Color reports can contain nonfinite optional diagnostics. The difference
    // uses only the validated Lab coordinates, illuminant and observer.
    if message["call"] == "colorDifference" {
        json_compatible(&mut message);
        return Ok(message);
    }
    if message["call"]
        .as_str()
        .and_then(super::live::names)
        .is_some()
    {
        return Ok(message);
    }
    let id = message
        .get("id")
        .filter(|id| valid_id(id))
        .cloned()
        .unwrap_or(Value::Null);
    Err(answer(id, Err(error("This call requires finite numbers"))))
}

#[cfg(not(target_arch = "wasm32"))]
fn normalize_nonfinite(line: &str) -> Option<Value> {
    let bytes = line.as_bytes();
    let tokens: [(&[u8], f64); 3] = [
        (b"NaN", f64::NAN),
        (b"Infinity", f64::INFINITY),
        (b"-Infinity", f64::NEG_INFINITY),
    ];
    let mut normalized = Vec::new();
    let (mut index, mut copied, mut quoted) = (0, 0, false);
    while index < bytes.len() {
        match bytes[index] {
            b'"' => quoted = !quoted,
            b'\\' if quoted => index += 1,
            _ if !quoted => {
                if let Some((token, number)) = tokens
                    .iter()
                    .find(|(token, _)| bytes[index..].starts_with(token))
                {
                    normalized.extend_from_slice(&bytes[copied..index]);
                    let marked = wire_number(*number).to_string();
                    normalized.extend_from_slice(marked.as_bytes());
                    index += token.len();
                    copied = index;
                    continue;
                }
            }
            _ => {}
        }
        index += 1;
    }
    if copied == 0 {
        return None;
    }
    normalized.extend_from_slice(&bytes[copied..]);
    serde_json::from_slice(&normalized).ok()
}

#[cfg(not(target_arch = "wasm32"))]
fn invalid_request() -> Value {
    answer(
        Value::Null,
        Err(error(
            "a request is { id, call, args, hooks, stopped }, its id a string or a whole number",
        )),
    )
}

#[cfg(not(target_arch = "wasm32"))]
fn requested_hooks(
    name: &str,
    route: Route,
    args: &[Value],
    hooks: Option<Value>,
) -> Result<Vec<String>, String> {
    let positional = if name == "monteCarloView" { 3 } else { 2 };
    if route.is_job() && args.len() > positional {
        return Err(format!(
            "{name}: its hooks go by name in hooks, not in args"
        ));
    }
    let Some(hooks) = hooks else {
        return Ok(Vec::new());
    };
    if !route.is_job() {
        return Err(format!("{name}: takes no hooks"));
    }
    let hooks: Vec<String> = serde_json::from_value(hooks)
        .map_err(|_| format!("{name}: hooks is a list of hook names"))?;
    let allowed = match route {
        Route::Synthesize => routes::hooks(
            args.get(1)
                .and_then(|settings| settings.get("method"))
                .and_then(Value::as_str)
                .unwrap_or_default(),
        ),
        Route::Tolerancing => &["onProgress"],
        _ => routes::hooks(name),
    };
    if let Some(unknown) = hooks
        .iter()
        .find(|hook| hook.as_str() == "signal" || !allowed.contains(&hook.as_str()))
    {
        return Err(format!("{name}: unsupported hook '{unknown}'"));
    }
    Ok(hooks)
}
