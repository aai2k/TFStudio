use super::{
    local::{self, Stream},
    protocol::{self, LiveError, VERSION},
};
use serde_json::{Value, json};
use std::{
    io,
    path::{Path, PathBuf},
    time::Duration,
};
use tokio::{
    io::{AsyncWriteExt, BufReader},
    runtime::{Builder, Runtime},
    time::timeout,
};

const RESPONSE_TIMEOUT: Duration = Duration::from_secs(20);

pub(crate) struct Client {
    file: PathBuf,
    program: Option<String>,
    runtime: Option<Runtime>,
    connection: Option<Connection>,
}

struct Connection {
    stream: BufReader<Stream>,
    version: Option<String>,
    next_id: u64,
}

enum ExchangeError {
    Unsent(LiveError),
    Lost(LiveError),
}

impl ExchangeError {
    fn may_reconnect(&self, method: &str) -> bool {
        match self {
            Self::Unsent(error) => error.code == "off",
            Self::Lost(error) => error.code == "off" && matches!(method, "designs" | "read"),
        }
    }

    fn into_error(self) -> LiveError {
        match self {
            Self::Unsent(error) | Self::Lost(error) => error,
        }
    }
}

impl Client {
    pub(crate) fn new(file: PathBuf, program: Option<String>) -> Self {
        Self {
            file,
            program,
            runtime: None,
            connection: None,
        }
    }

    pub(crate) fn app_version(&self) -> Option<&str> {
        self.connection.as_ref()?.version.as_deref()
    }

    pub(crate) fn set_program(&mut self, program: String) {
        self.program = Some(program);
    }

    pub(crate) fn request(&mut self, method: &str, params: Value) -> Result<Value, LiveError> {
        if self.runtime.is_none() {
            self.runtime = Some(
                Builder::new_current_thread()
                    .enable_all()
                    .build()
                    .map_err(transport_error)?,
            );
        }
        let runtime = self.runtime.as_ref().unwrap();
        let cached = self.connection.take();
        let (answer, connection) = runtime.block_on(async {
            let fresh = || Connection::connect(&self.file, self.program.as_deref());
            let params = &params;
            let exchange = |mut connection: Connection| async move {
                let result = timeout_request(&mut connection, method, params).await;
                (result, connection)
            };
            if let Some(connection) = cached {
                let (result, connection) = exchange(connection).await;
                match result {
                    Ok(answer) => return (answer, Some(connection)),
                    Err(error) if !error.may_reconnect(method) => {
                        return (Err(error.into_error()), None);
                    }
                    Err(_) => drop(connection),
                }
            }
            match fresh().await {
                Ok(connection) => match exchange(connection).await {
                    (Ok(answer), connection) => (answer, Some(connection)),
                    (Err(error), _) => (Err(error.into_error()), None),
                },
                Err(error) => (Err(error), None),
            }
        });
        self.connection = connection;
        answer
    }
}

impl Connection {
    async fn connect(file: &Path, program: Option<&str>) -> Result<Self, LiveError> {
        let link = local::read_file(file).map_err(|_| LiveError::off())?;
        let nonce = protocol::random_hex::<16>().map_err(transport_error)?;
        let stream = local::connect(&link.pipe).await.map_err(transport_error)?;
        let mut stream = BufReader::new(stream);
        let hello = json!({"hello": VERSION, "nonce": nonce,
            "proof": protocol::proof(&link.secret, &nonce, "agent"), "program": program});
        timeout(RESPONSE_TIMEOUT, protocol::send(stream.get_mut(), &hello))
            .await
            .map_err(|_| timed_out())?
            .map_err(transport_error)?;
        let first = timeout(RESPONSE_TIMEOUT, receive_greeting(&mut stream))
            .await
            .map_err(|_| timed_out())??;
        let verify = |message: &Value| {
            protocol::verified(&link.secret, &nonce, "app", message["proof"].as_str())
        };
        let greeting = if first["asking"] == true {
            if !verify(&first) {
                return Err(LiveError::off());
            }
            receive_greeting(&mut stream).await?
        } else {
            first
        };
        if let Some(error) = error_from(&greeting) {
            return Err(greeting_error(error));
        }
        if !verify(&greeting) {
            return Err(LiveError::off());
        }
        if greeting["hello"].as_u64() != Some(VERSION) {
            return Err(LiveError::new(
                "protocol",
                "TFStudio speaks another live link protocol",
            ));
        }
        Ok(Self {
            stream,
            version: greeting["version"].as_str().map(str::to_owned),
            next_id: 0,
        })
    }

    async fn exchange(&mut self, method: &str, params: &Value) -> Result<Value, ExchangeError> {
        self.next_id += 1;
        let data =
            protocol::encode(&json!({"id": self.next_id, "method": method, "params": params}))
                .map_err(|error| {
                    ExchangeError::Unsent(LiveError::new("invalid", error.to_string()))
                })?;
        local::preflight(self.stream.get_ref())
            .map_err(|error| ExchangeError::Unsent(transport_error(error)))?;
        // A peer only acts on a complete line. A partial JSON write before the newline is safe to retry.
        self.stream
            .get_mut()
            .write_all(&data)
            .await
            .map_err(|error| ExchangeError::Unsent(transport_error(error)))?;
        self.stream
            .get_mut()
            .write_all(b"\n")
            .await
            .map_err(|error| ExchangeError::Lost(transport_error(error)))?;
        let answer = receive(&mut self.stream)
            .await
            .map_err(ExchangeError::Lost)?;
        if answer["id"].as_u64() != Some(self.next_id) {
            return Err(ExchangeError::Lost(LiveError::new(
                "protocol",
                "TFStudio answered with a different request id",
            )));
        }
        Ok(answer)
    }
}

async fn timeout_request(
    connection: &mut Connection,
    method: &str,
    params: &Value,
) -> Result<Result<Value, LiveError>, ExchangeError> {
    let mut answer = timeout(RESPONSE_TIMEOUT, connection.exchange(method, params))
        .await
        .map_err(|_| ExchangeError::Lost(timed_out()))??;
    Ok(match error_from(&answer) {
        Some(error) => Err(error),
        None => Ok(answer["result"].take()),
    })
}

async fn receive(reader: &mut BufReader<Stream>) -> Result<Value, LiveError> {
    let line = protocol::read_line(reader).await.map_err(transport_error)?;
    serde_json::from_slice(&line)
        .map_err(|_| LiveError::new("protocol", "TFStudio sent an invalid live link message"))
}

async fn receive_greeting(reader: &mut BufReader<Stream>) -> Result<Value, LiveError> {
    let line = protocol::read_hello(reader)
        .await
        .map_err(transport_error)?;
    serde_json::from_slice(&line).map_err(|_| LiveError::off())
}

fn error_from(answer: &Value) -> Option<LiveError> {
    serde_json::from_value(answer.get("error")?.clone()).ok()
}

fn greeting_error(error: LiveError) -> LiveError {
    if matches!(error.code.as_str(), "denied" | "protocol") {
        error
    } else {
        LiveError::off()
    }
}

fn transport_error(error: io::Error) -> LiveError {
    LiveError::new("off", format!("could not reach the live link: {error}"))
}

fn timed_out() -> LiveError {
    LiveError::new("timeout", "TFStudio did not answer")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::live_link::{local::Listener, protocol::LinkFile};
    use std::{fs, sync::mpsc};

    async fn hello(
        stream: &mut BufReader<impl tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin>,
        secret: &str,
    ) {
        let hello: Value =
            serde_json::from_slice(&protocol::read_line(stream).await.unwrap()).unwrap();
        let nonce = hello["nonce"].as_str().unwrap();
        assert!(protocol::verified(
            secret,
            nonce,
            "agent",
            hello["proof"].as_str()
        ));
        let proof = protocol::proof(secret, nonce, "app");
        protocol::send(
            stream.get_mut(),
            &json!({"hello": VERSION, "proof": proof, "version": "test"}),
        )
        .await
        .unwrap();
    }

    #[test]
    fn reconnects_before_an_unsent_apply_and_never_repeats_it_after_the_reply_is_lost() {
        let directory = std::env::temp_dir().join(format!(
            "tf-live-test-{}",
            protocol::random_hex::<8>().unwrap()
        ));
        fs::create_dir(&directory).unwrap();
        let file = directory.join(protocol::LINK_FILE);
        let (start, ready) = mpsc::channel();
        let (read, read_done) = mpsc::channel();
        let (closed, dropped) = mpsc::channel();
        let server_file = file.clone();
        let server = std::thread::spawn(move || {
            Builder::new_current_thread()
                .enable_all()
                .build()
                .unwrap()
                .block_on(async {
                    let (mut listener, pipe) = Listener::bind().unwrap();
                    let link = LinkFile {
                        pipe,
                        secret: protocol::random_hex::<32>().unwrap(),
                    };
                    local::publish(&server_file, &link).unwrap();
                    start.send(()).unwrap();
                    let mut first = BufReader::new(
                        timeout(RESPONSE_TIMEOUT, listener.accept())
                            .await
                            .unwrap()
                            .unwrap(),
                    );
                    hello(&mut first, &link.secret).await;
                    let request: Value =
                        serde_json::from_slice(&protocol::read_line(&mut first).await.unwrap())
                            .unwrap();
                    protocol::send(
                        first.get_mut(),
                        &json!({"id": request["id"], "result": true}),
                    )
                    .await
                    .unwrap();
                    read_done.recv_timeout(RESPONSE_TIMEOUT).unwrap();
                    #[cfg(windows)]
                    first.get_ref().disconnect().unwrap();
                    drop(first);
                    closed.send(()).unwrap();

                    let mut second = BufReader::new(
                        timeout(RESPONSE_TIMEOUT, listener.accept())
                            .await
                            .unwrap()
                            .unwrap(),
                    );
                    hello(&mut second, &link.secret).await;
                    let request: Value =
                        serde_json::from_slice(&protocol::read_line(&mut second).await.unwrap())
                            .unwrap();
                    assert_eq!(request["method"], "apply");
                    drop(second);
                    assert!(
                        timeout(Duration::from_millis(200), listener.accept())
                            .await
                            .is_err(),
                        "apply was replayed"
                    );
                    local::remove_file(&server_file, &link.pipe);
                });
        });
        ready.recv_timeout(RESPONSE_TIMEOUT).unwrap();
        let mut client = Client::new(file, None);
        assert_eq!(client.request("read", json!({})).unwrap(), true);
        read.send(()).unwrap();
        dropped.recv_timeout(RESPONSE_TIMEOUT).unwrap();
        assert_eq!(client.request("apply", json!({})).unwrap_err().code, "off");
        server.join().unwrap();
        fs::remove_dir(directory).unwrap();
    }

    #[test]
    fn normalizes_pre_hello_failures_to_off_except_for_protocol_or_denied() {
        for (given, expected) in [
            ("protocol", "protocol"),
            ("denied", "denied"),
            ("secret", "off"),
            ("other", "off"),
        ] {
            assert_eq!(
                greeting_error(LiveError::new(given, "refused")).code,
                expected
            );
        }
    }

    #[test]
    fn client_authenticates_over_local_transport_and_checks_closed_link() {
        let directory = std::env::temp_dir().join(format!(
            "tf-live-test-{}",
            protocol::random_hex::<8>().unwrap()
        ));
        fs::create_dir(&directory).unwrap();
        let file = directory.join(protocol::LINK_FILE);
        let (ready, wait) = mpsc::channel();
        let (received, finish) = mpsc::channel();
        let server_file = file.clone();
        let server = std::thread::spawn(move || {
            Builder::new_current_thread()
                .enable_all()
                .build()
                .unwrap()
                .block_on(async {
                    let (mut listener, pipe) = Listener::bind().unwrap();
                    let link = LinkFile {
                        pipe,
                        secret: protocol::random_hex::<32>().unwrap(),
                    };
                    local::publish(&server_file, &link).unwrap();
                    ready.send(()).unwrap();
                    let stream = timeout(RESPONSE_TIMEOUT, listener.accept())
                        .await
                        .unwrap()
                        .unwrap();
                    let (reader, mut writer) = tokio::io::split(stream);
                    let mut reader = BufReader::new(reader);
                    let hello: Value =
                        serde_json::from_slice(&protocol::read_line(&mut reader).await.unwrap())
                            .unwrap();
                    let nonce = hello["nonce"].as_str().unwrap();
                    assert_eq!(hello["hello"], VERSION);
                    assert_eq!(hello["program"], "test");
                    assert!(protocol::verified(
                        &link.secret,
                        nonce,
                        "agent",
                        hello["proof"].as_str()
                    ));
                    let proof = protocol::proof(&link.secret, nonce, "app");
                    protocol::send(&mut writer, &json!({"asking": true, "proof": proof}))
                        .await
                        .unwrap();
                    protocol::send(
                        &mut writer,
                        &json!({"hello": VERSION, "proof": proof, "version": "test"}),
                    )
                    .await
                    .unwrap();

                    let request: Value =
                        serde_json::from_slice(&protocol::read_line(&mut reader).await.unwrap())
                            .unwrap();
                    assert_eq!(request["method"], "read");
                    protocol::send(
                        &mut writer,
                        &json!({"id": request["id"], "result": {"revision": "test.1"}}),
                    )
                    .await
                    .unwrap();
                    finish.recv_timeout(RESPONSE_TIMEOUT).unwrap();
                    local::remove_file(&server_file, &link.pipe);
                });
        });
        wait.recv_timeout(RESPONSE_TIMEOUT).unwrap();
        let mut client = Client::new(file.clone(), Some("test".to_owned()));
        assert_eq!(
            client.request("read", json!({})).unwrap(),
            json!({"revision": "test.1"})
        );
        assert_eq!(client.app_version(), Some("test"));
        received.send(()).unwrap();
        server.join().unwrap();
        assert_eq!(client.request("read", json!({})).unwrap_err().code, "off");
        assert_eq!(client.request("read", json!({})).unwrap_err().code, "off");
        assert!(!file.exists());
        fs::remove_dir(directory).unwrap();
    }
}
