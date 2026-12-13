// Exercise the build script's ZIP handling on all desktop platforms.
#![cfg(not(target_arch = "wasm32"))]

#[path = "../build/node_archive.rs"]
mod node_archive;
