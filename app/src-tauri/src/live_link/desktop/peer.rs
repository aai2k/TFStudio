use super::Bridge;
use crate::{
    host::design_file::validate_design,
    live_link::protocol::{self, LiveError, VERSION},
};
use futures_util::{
    future::{Either, select},
    pin_mut,
};
use serde_json::{Value, json};
use std::{
    io,
    sync::Arc,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{Emitter, WebviewWindow};
use tokio::{
    io::{AsyncRead, AsyncWrite, BufReader},
    sync::oneshot,
    time::timeout,
};

const HELLO_TIMEOUT: Duration = Duration::from_secs(5);
const REPLY_TIMEOUT: Duration = Duration::from_secs(15);

pub(super) struct Peer {
    pub(super) bridge: Arc<Bridge>,
    pub(super) window: WebviewWindow,
    pub(super) session: u64,
    pub(super) secret: String,
}

struct Connected<'a> {
    peer: &'a Peer,
    id: u64,
}

impl Drop for Connected<'_> {
    fn drop(&mut self) {
        let mut state = self.peer.bridge.state.lock().unwrap();
        if state.programs.remove(&self.id).is_some() {
            state.report(&self.peer.window);
        }
    }
}

enum Admission {
    Ready(Result<(), LiveError>),
    Waiting(u64, oneshot::Receiver<bool>),
}

fn denied() -> LiveError {
    LiveError::new("denied", "the user did not let this program in")
}

impl Peer {
    fn admission(&self, program: &Option<String>) -> Admission {
        let mut state = self.bridge.state.lock().unwrap();
        if !state.has_session(self.session) {
            return Admission::Ready(Err(LiveError::off()));
        }
        if state.interactive {
            return Admission::Ready(Ok(()));
        }
        let (id, receiver) = state.ask(program.clone());
        state.report(&self.window);
        Admission::Waiting(id, receiver)
    }

    fn dismiss(&self, id: u64) {
        let mut state = self.bridge.state.lock().unwrap();
        if state.asks.remove(&id).is_some() {
            state.report(&self.window);
        }
    }

    fn entered(&self, program: Option<String>) -> Option<Connected<'_>> {
        let mut state = self.bridge.state.lock().unwrap();
        if !state.has_session(self.session) {
            return None;
        }
        let id = state.next_id();
        state.programs.insert(id, program);
        state.report(&self.window);
        Some(Connected { peer: self, id })
    }

    async fn forward(&self, method: &str, params: Value) -> Value {
        let (id, receiver) = {
            let mut state = self.bridge.state.lock().unwrap();
            if !state.has_session(self.session) {
                return json!({"error": LiveError::off()});
            }
            let id = state.next_id();
            let (sender, receiver) = oneshot::channel();
            let deadline = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                + REPLY_TIMEOUT;
            if self
                .window
                .emit_to(
                    self.window.label(),
                    "live-request",
                    json!({"id": id, "method": method, "params": params, "session": self.session,
                "deadline": deadline.as_millis() as u64}),
                )
                .is_err()
            {
                return json!({"error": LiveError::off()});
            }
            state.replies.insert(id, sender);
            (id, receiver)
        };
        match timeout(REPLY_TIMEOUT, receiver).await {
            Ok(Ok(answer)) => answer,
            Ok(Err(_)) => json!({"error": LiveError::off()}),
            Err(_) => {
                self.bridge.state.lock().unwrap().replies.remove(&id);
                json!({"error": LiveError::new("timeout", "the app window did not answer")})
            }
        }
    }
}

async fn greet<'a>(
    reader: &mut (impl tokio::io::AsyncBufRead + Unpin),
    writer: &mut (impl AsyncWrite + Unpin),
    peer: &'a Peer,
) -> io::Result<Option<Connected<'a>>> {
    let line = timeout(HELLO_TIMEOUT, protocol::read_hello(reader)).await??;
    let message: Value = serde_json::from_slice(&line).unwrap_or(Value::Null);
    let error = if message["hello"].as_u64() != Some(VERSION) {
        LiveError::new(
            "protocol",
            format!("this app speaks live link protocol {VERSION}"),
        )
    } else if let Some(nonce) = message["nonce"].as_str().filter(|nonce| !nonce.is_empty())
        && protocol::verified(&peer.secret, nonce, "agent", message["proof"].as_str())
    {
        let program = message["program"]
            .as_str()
            .map(str::trim)
            .filter(|name| !name.is_empty())
            .map(str::to_owned);
        let proof = protocol::proof(&peer.secret, nonce, "app");
        let admitted = match peer.admission(&program) {
            Admission::Ready(answer) => answer,
            Admission::Waiting(id, answer) => {
                let asking = protocol::send(writer, &json!({"asking": true, "proof": proof})).await;
                let outcome = match asking {
                    Ok(()) => wait_for_admission(reader, answer).await,
                    Err(error) => Err(error),
                };
                peer.dismiss(id);
                outcome?
            }
        };
        match admitted {
            Ok(()) => {
                let Some(connection) = peer.entered(program) else {
                    return Ok(None);
                };
                protocol::send(writer, &json!({"hello": VERSION, "version": env!("CARGO_PKG_VERSION"), "proof": proof})).await?;
                return Ok(Some(connection));
            }
            Err(error) => error,
        }
    } else {
        LiveError::new("secret", "wrong secret")
    };
    protocol::send(writer, &json!({"error": error})).await?;
    Ok(None)
}

async fn wait_for_admission(
    reader: &mut (impl tokio::io::AsyncBufRead + Unpin),
    answer: oneshot::Receiver<bool>,
) -> io::Result<Result<(), LiveError>> {
    let reading = protocol::read_hello(reader);
    pin_mut!(reading);
    match select(reading, answer).await {
        Either::Left(_) => Err(io::ErrorKind::ConnectionAborted.into()),
        Either::Right((Ok(true), _)) => Ok(Ok(())),
        Either::Right(_) => Ok(Err(denied())),
    }
}

pub(super) async fn serve(
    stream: impl AsyncRead + AsyncWrite + Unpin,
    peer: Peer,
) -> io::Result<()> {
    let (reader, mut writer) = tokio::io::split(stream);
    let mut reader = BufReader::new(reader);
    let Some(_connection) = greet(&mut reader, &mut writer, &peer).await? else {
        return Ok(());
    };
    loop {
        let line = protocol::read_line(&mut reader).await?;
        let message: Value = serde_json::from_slice(&line).unwrap_or(Value::Null);
        let mut params = message.get("params").cloned().unwrap_or_else(|| json!({}));
        let method = message["method"].as_str().unwrap_or_default();
        let answer = match check_request(method, &mut params) {
            Ok(()) => peer.forward(method, params).await,
            Err(reason) => json!({"error": LiveError::new("invalid", reason)}),
        };
        let mut response = answer.as_object().cloned().unwrap_or_default();
        response.insert("id".to_owned(), message["id"].clone());
        protocol::send(&mut writer, &Value::Object(response)).await?;
    }
}

fn check_request(method: &str, params: &mut Value) -> Result<(), String> {
    let params = params.as_object_mut().ok_or("params must be an object")?;
    let id = params.get("appDesignId");
    if id.is_some_and(|value| !value.is_string()) {
        return Err("appDesignId must be a string".to_owned());
    }
    match method {
        "designs" | "read" => Ok(()),
        "select" | "delete" if id.is_some() => Ok(()),
        "select" | "delete" => Err("this method requires appDesignId".to_owned()),
        "apply" if id.is_some() && params.get("revision").is_some_and(Value::is_string) => {
            let design = params.get_mut("design").ok_or("apply requires a design")?;
            validate_design(design).map_or(Ok(()), Err)
        }
        "apply" => Err("apply requires appDesignId and revision".to_owned()),
        "add" => {
            if params.get("folder").is_some_and(|value| !value.is_string()) {
                return Err("folder must be a string".to_owned());
            }
            if let Some(design) = params.get_mut("design") {
                if let Some(error) = validate_design(design) {
                    return Err(error);
                }
                if !design["name"]
                    .as_str()
                    .is_some_and(|name| !name.trim().is_empty())
                {
                    return Err("the design an add carries must have a name".to_owned());
                }
            }
            Ok(())
        }
        _ => Err("the method must be designs, read, apply, select, add or delete".to_owned()),
    }
}
