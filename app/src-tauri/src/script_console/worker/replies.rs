//! A worker without shared memory reads one reply at a time through the packaged app
//! protocol. Only the main page can publish replies. The resource handler never executes
//! commands and drops the registry lock before waiting for a slow calculation.

use super::RunRegistry;
use std::borrow::Cow;
use std::sync::{Mutex, mpsc};
use tauri::http::{Method, Request, Response, StatusCode};
use tauri::{AppHandle, Manager, WebviewWindowBuilder, Wry};

// The resource request and the command carrying its result can arrive in either order.
// Each side takes its end exactly once. Dropping the sender also wakes a stopped worker.
struct Turn {
    sequence: u64,
    sender: Option<mpsc::Sender<String>>,
    receiver: Option<mpsc::Receiver<String>>,
}

impl Turn {
    fn new(sequence: u64) -> Self {
        let (sender, receiver) = mpsc::channel();
        Self {
            sequence,
            sender: Some(sender),
            receiver: Some(receiver),
        }
    }

    fn advance(&mut self) {
        if self.sender.is_none() && self.receiver.is_none() {
            *self = Self::new(self.sequence + 1);
        }
    }
}

pub(in crate::script_console) struct Mailbox {
    token: String,
    turn: Mutex<Option<Turn>>,
}

impl Mailbox {
    pub(super) fn new(token: String) -> Self {
        Self {
            token,
            turn: Mutex::new(Some(Turn::new(1))),
        }
    }

    fn take<T>(
        &self,
        token: &str,
        sequence: u64,
        end: impl FnOnce(&mut Turn) -> Option<T>,
    ) -> Option<T> {
        if self.token != token {
            return None;
        }
        let mut slot = self.turn.lock().unwrap();
        let turn = slot.as_mut().filter(|turn| turn.sequence == sequence)?;
        let value = end(turn)?;
        turn.advance();
        Some(value)
    }

    pub(super) fn send(&self, token: &str, sequence: u64, line: String) -> Result<(), String> {
        self.take(token, sequence, |turn| turn.sender.take())
            .ok_or("Unexpected script reply")?
            .send(line)
            .map_err(|_| "Script stopped".into())
    }

    pub(in crate::script_console) fn close(&self) {
        self.turn.lock().unwrap().take();
    }
}

fn receiver(registry: &RunRegistry, query: &str) -> Option<mpsc::Receiver<String>> {
    let (token, sequence) = query.split_once('/')?;
    let sequence = sequence.parse().ok()?;
    let runs = registry.runs.lock().unwrap();
    runs.active.iter().find_map(|((owner, _), run)| {
        if owner != crate::float_windows::MAIN_LABEL || run.stopped() {
            return None;
        }
        run.worker
            .get()?
            .replies
            .as_ref()?
            .take(token, sequence, |turn| turn.receiver.take())
    })
}

fn route(request: &Request<Vec<u8>>) -> Option<&str> {
    if request.method() != Method::GET || request.uri().path() != "/index.html" {
        return None;
    }
    request.uri().query()?.strip_prefix("tf-reply=")
}

type MainWindow<'a> = WebviewWindowBuilder<'a, Wry, AppHandle>;

pub(crate) fn attach(builder: MainWindow<'_>, app: AppHandle) -> MainWindow<'_> {
    builder.on_web_resource_request(move |request, response| {
        let Some(query) = route(&request) else { return };
        let registry = app.state::<RunRegistry>();
        let line = receiver(&registry, query).and_then(|rx| {
            // Tauri serves embedded assets on its multi-threaded Tokio runtime. Allow it
            // to schedule the matching IPC command while this resource waits.
            tokio::task::block_in_place(|| rx.recv().ok())
        });
        *response = Response::builder()
            .status(if line.is_some() {
                StatusCode::OK
            } else {
                StatusCode::GONE
            })
            .header("Content-Type", "text/plain; charset=utf-8")
            .header("Cache-Control", "no-store")
            .header("Cross-Origin-Resource-Policy", "same-origin")
            .header("X-Content-Type-Options", "nosniff")
            .body(Cow::Owned(line.unwrap_or_default().into_bytes()))
            .expect("static script response headers");
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_embedded_reply_resource_is_intercepted() {
        let query = "tauri://localhost/index.html?tf-reply=token/1";
        assert_eq!(
            route(&Request::get(query).body(vec![]).unwrap()),
            Some("token/1")
        );
        assert_eq!(route(&Request::post(query).body(vec![]).unwrap()), None);
        for uri in [
            "/index.html",
            "/index.html?other=1",
            "/asset.js?tf-reply=token/1",
        ] {
            assert_eq!(route(&Request::get(uri).body(vec![]).unwrap()), None);
        }
    }

    #[test]
    fn each_reply_can_be_read_once_in_either_arrival_order() {
        let mailbox = Mailbox::new("one".into());
        let receive = |token, seq| mailbox.take(token, seq, |turn| turn.receiver.take());
        assert!(receive("two", 1).is_none());
        assert!(receive("one", 2).is_none());
        assert!(mailbox.send("two", 1, "wrong".into()).is_err());
        mailbox.send("one", 1, "first".into()).unwrap();
        assert!(mailbox.send("one", 1, "again".into()).is_err());
        assert_eq!(receive("one", 1).unwrap().try_recv().unwrap(), "first");
        assert!(receive("one", 1).is_none());
        let second = receive("one", 2).unwrap();
        assert!(receive("one", 2).is_none());
        mailbox.send("one", 2, "second".into()).unwrap();
        assert_eq!(second.try_recv().unwrap(), "second");
    }

    #[test]
    fn stopping_disconnects_a_waiting_worker() {
        let mailbox = Mailbox::new("token".into());
        let rx = mailbox
            .take("token", 1, |turn| turn.receiver.take())
            .unwrap();
        mailbox.close();
        assert_eq!(rx.try_recv(), Err(mpsc::TryRecvError::Disconnected));
        assert!(mailbox.send("token", 1, "late".into()).is_err());
    }
}
