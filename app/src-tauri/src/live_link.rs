//! The local desktop endpoint for `--api --live` and `--mcp --live`.

mod client;
pub(crate) mod desktop;
mod local;
mod protocol;

pub(crate) use client::Client;
pub(crate) use desktop::LiveBridge;
pub(crate) use protocol::{LINK_FILE, LiveError};
