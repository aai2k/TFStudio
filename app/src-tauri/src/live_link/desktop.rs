use super::{
    local::{self, Listener},
    protocol::{self, LinkFile},
};
use crate::main_window::is_main_app_page;
use peer::{Peer, serve};
use serde::Serialize;
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, HashMap},
    io,
    path::PathBuf,
    sync::{Arc, Mutex},
};
use tauri::{Emitter, State, WebviewWindow};
use tokio::{
    sync::oneshot,
    task::{JoinHandle, JoinSet},
};

mod peer;

const MAX_CONNECTIONS: usize = 32;

pub(crate) struct LiveBridge(Arc<Bridge>);

struct Bridge {
    file: PathBuf,
    state: Mutex<ConnectionState>,
}

#[derive(Default)]
struct ConnectionState {
    listening: bool,
    interactive: bool,
    sequence: u64,
    session: Option<Session>,
    programs: BTreeMap<u64, Option<String>>,
    asks: BTreeMap<u64, Ask>,
    replies: HashMap<u64, oneshot::Sender<Value>>,
}

struct Session {
    id: u64,
    task: JoinHandle<()>,
    address: String,
}

struct Ask {
    program: Option<String>,
    answer: oneshot::Sender<bool>,
}

#[derive(Serialize)]
pub(crate) struct Status {
    open: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

impl LiveBridge {
    pub(crate) fn new(file: PathBuf) -> Self {
        Self(Arc::new(Bridge {
            file,
            state: Mutex::default(),
        }))
    }

    pub(crate) fn stop(&self) {
        let mut state = self.0.state.lock().unwrap();
        state.listening = false;
        self.0.close(&mut state);
    }
}

impl Drop for LiveBridge {
    fn drop(&mut self) {
        self.stop();
    }
}

impl Bridge {
    fn close(&self, state: &mut ConnectionState) {
        if let Some(session) = state.session.take() {
            session.task.abort();
            local::remove_file(&self.file, &session.address);
        }
        state.interactive = false;
        state.programs.clear();
        state.asks.clear();
        state.replies.clear();
    }

    fn open(
        self: &Arc<Self>,
        state: &mut ConnectionState,
        window: &WebviewWindow,
    ) -> io::Result<()> {
        if state.session.is_some() {
            return Ok(());
        }
        let (listener, address) = Listener::bind()?;
        let link = LinkFile {
            pipe: address.clone(),
            secret: protocol::random_hex::<32>()?,
        };
        local::publish(&self.file, &link)?;
        let id = state.next_id();
        let task = tokio::spawn(listen(
            listener,
            self.clone(),
            window.clone(),
            id,
            link.secret,
        ));
        state.session = Some(Session { id, task, address });
        Ok(())
    }
}

impl ConnectionState {
    fn next_id(&mut self) -> u64 {
        self.sequence += 1;
        self.sequence
    }

    fn has_session(&self, session: u64) -> bool {
        self.session
            .as_ref()
            .is_some_and(|current| current.id == session)
    }

    fn ask(&mut self, program: Option<String>) -> (u64, oneshot::Receiver<bool>) {
        // The name is display text supplied by the peer. Consent belongs to its connection.
        let id = self.next_id();
        let (answer, receiver) = oneshot::channel();
        self.asks.insert(id, Ask { program, answer });
        (id, receiver)
    }

    fn answer(&mut self, id: u64, allowed: bool) -> bool {
        let Some(ask) = self.asks.remove(&id) else {
            return false;
        };
        let _ = ask.answer.send(allowed);
        true
    }

    fn report(&self, window: &WebviewWindow) {
        let asks: Vec<_> = self
            .asks
            .iter()
            .map(|(id, ask)| json!({"id": id, "program": ask.program}))
            .collect();
        let programs: Vec<_> = self.programs.values().collect();
        let _ = window.emit_to(
            window.label(),
            "live-state",
            json!({"interactive": self.interactive, "programs": programs, "asks": asks,
                "session": self.session.as_ref().map(|session| session.id)}),
        );
    }
}

fn main_only(window: &WebviewWindow) -> Result<(), String> {
    if is_main_app_page(window) {
        Ok(())
    } else {
        Err("only TFStudio's main window controls the live link".to_owned())
    }
}

fn follow(bridge: &Arc<Bridge>, state: &mut ConnectionState, window: &WebviewWindow) -> Status {
    let error = if state.listening || state.interactive {
        bridge
            .open(state, window)
            .err()
            .map(|error| error.to_string())
    } else {
        bridge.close(state);
        None
    };
    if error.is_some() {
        bridge.close(state);
    }
    state.report(window);
    Status {
        open: state.session.is_some(),
        error,
    }
}

#[tauri::command]
pub(crate) async fn live_listen(
    window: WebviewWindow,
    bridge: State<'_, LiveBridge>,
    enabled: bool,
) -> Result<Status, String> {
    main_only(&window)?;
    let mut state = bridge.0.state.lock().unwrap();
    state.listening = enabled;
    Ok(follow(&bridge.0, &mut state, &window))
}

#[tauri::command]
pub(crate) async fn live_interactive(
    window: WebviewWindow,
    bridge: State<'_, LiveBridge>,
) -> Result<Status, String> {
    main_only(&window)?;
    let mut state = bridge.0.state.lock().unwrap();
    state.interactive = true;
    Ok(follow(&bridge.0, &mut state, &window))
}

#[tauri::command]
pub(crate) async fn live_terminate(
    window: WebviewWindow,
    bridge: State<'_, LiveBridge>,
) -> Result<Status, String> {
    main_only(&window)?;
    let mut state = bridge.0.state.lock().unwrap();
    bridge.0.close(&mut state);
    Ok(follow(&bridge.0, &mut state, &window))
}

#[tauri::command]
pub(crate) fn live_answer(
    window: WebviewWindow,
    bridge: State<'_, LiveBridge>,
    id: u64,
    allowed: bool,
) -> Result<(), String> {
    main_only(&window)?;
    let mut state = bridge.0.state.lock().unwrap();
    if state.answer(id, allowed) {
        state.report(&window);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_display_name_does_not_share_approval() {
        let mut state = ConnectionState::default();
        let (first, mut accepted) = state.ask(Some("Python".to_owned()));
        let (second, mut undecided) = state.ask(Some("Python".to_owned()));
        assert_ne!(first, second);
        assert!(state.answer(first, true));
        assert_eq!(accepted.try_recv(), Ok(true));
        assert_eq!(
            undecided.try_recv(),
            Err(oneshot::error::TryRecvError::Empty)
        );
        assert!(state.answer(second, false));
        assert_eq!(undecided.try_recv(), Ok(false));
        let (_, mut reconnected) = state.ask(Some("Python".to_owned()));
        assert_eq!(
            reconnected.try_recv(),
            Err(oneshot::error::TryRecvError::Empty)
        );
    }
}

#[tauri::command]
pub(crate) fn live_reply(
    window: WebviewWindow,
    bridge: State<'_, LiveBridge>,
    id: u64,
    answer: Value,
) -> Result<(), String> {
    main_only(&window)?;
    if let Some(reply) = bridge.0.state.lock().unwrap().replies.remove(&id) {
        let _ = reply.send(answer);
    }
    Ok(())
}

async fn listen(
    mut listener: Listener,
    bridge: Arc<Bridge>,
    window: WebviewWindow,
    session: u64,
    secret: String,
) {
    let mut connections = JoinSet::new();
    while let Ok(stream) = listener.accept().await {
        while connections.try_join_next().is_some() {}
        if connections.len() == MAX_CONNECTIONS {
            continue;
        }
        let peer = Peer {
            bridge: bridge.clone(),
            window: window.clone(),
            session,
            secret: secret.clone(),
        };
        connections.spawn(async move {
            let _ = serve(stream, peer).await;
        });
    }
    let mut state = bridge.state.lock().unwrap();
    if state.has_session(session) {
        bridge.close(&mut state);
        state.report(&window);
    }
}
