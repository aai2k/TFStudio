use ring::{
    hmac,
    rand::{SecureRandom, SystemRandom},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io;
use tokio::io::{AsyncBufRead, AsyncBufReadExt, AsyncWrite, AsyncWriteExt};

pub(crate) const LINK_FILE: &str = "live-bridge.json";
pub(super) const VERSION: u64 = 1;
const MAX_LINE: usize = 32 * 1024 * 1024;
const MAX_HELLO: usize = 64 * 1024;

#[derive(Deserialize, Serialize)]
pub(super) struct LinkFile {
    pub pipe: String,
    pub secret: String,
}

#[derive(Debug, Deserialize, Serialize, thiserror::Error)]
#[error("{message}")]
pub(crate) struct LiveError {
    pub code: String,
    #[serde(default)]
    pub message: String,
}

impl LiveError {
    pub(super) fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_owned(),
            message: message.into(),
        }
    }

    pub(super) fn off() -> Self {
        Self::new("off", "the app window is gone or the live link is off")
    }
}

pub(super) fn random_hex<const N: usize>() -> io::Result<String> {
    let mut bytes = [0; N];
    SystemRandom::new()
        .fill(&mut bytes)
        .map_err(|_| io::Error::other("could not draw live link credentials"))?;
    Ok(hex::encode(bytes))
}

fn key(secret: &str) -> hmac::Key {
    hmac::Key::new(hmac::HMAC_SHA256, secret.as_bytes())
}

pub(super) fn proof(secret: &str, nonce: &str, side: &str) -> String {
    hex::encode(hmac::sign(
        &key(secret),
        format!("{side}:{nonce}").as_bytes(),
    ))
}

pub(super) fn verified(secret: &str, nonce: &str, side: &str, proof: Option<&str>) -> bool {
    let mut signature = [0; 32];
    proof.is_some_and(|text| hex::decode_to_slice(text, &mut signature).is_ok())
        && hmac::verify(
            &key(secret),
            format!("{side}:{nonce}").as_bytes(),
            &signature,
        )
        .is_ok()
}

pub(super) async fn read_line(reader: &mut (impl AsyncBufRead + Unpin)) -> io::Result<Vec<u8>> {
    read_frame(reader, MAX_LINE).await
}

pub(super) async fn read_hello(reader: &mut (impl AsyncBufRead + Unpin)) -> io::Result<Vec<u8>> {
    read_frame(reader, MAX_HELLO).await
}

async fn read_frame(reader: &mut (impl AsyncBufRead + Unpin), max: usize) -> io::Result<Vec<u8>> {
    let mut line = Vec::new();
    loop {
        let available = reader.fill_buf().await?;
        if available.is_empty() {
            return Err(io::ErrorKind::UnexpectedEof.into());
        }
        let newline = available.iter().position(|byte| *byte == b'\n');
        let used = newline.map_or(available.len(), |index| index + 1);
        if line.len() + used > max + usize::from(newline.is_some()) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "live link message is too large",
            ));
        }
        line.extend_from_slice(&available[..used]);
        reader.consume(used);
        if newline.is_some() {
            return Ok(line);
        }
    }
}

pub(super) async fn send(
    writer: &mut (impl AsyncWrite + Unpin),
    message: &Value,
) -> io::Result<()> {
    let mut data = encode(message)?;
    data.push(b'\n');
    writer.write_all(&data).await
}

pub(super) fn encode(message: &Value) -> io::Result<Vec<u8>> {
    let data = serde_json::to_vec(message)?;
    if data.len() > MAX_LINE {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "live link message is too large",
        ));
    }
    Ok(data)
}
