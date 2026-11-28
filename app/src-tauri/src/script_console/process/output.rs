use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Read};
use std::sync::Mutex;

// Match the console's display budget. Retain recent lines while a script prints faster than IPC.
const LINES: usize = 5000;
const BYTES: usize = 100_000;

#[derive(Default)]
pub struct Output {
    lines: VecDeque<String>,
    bytes: usize,
    dropped: usize,
}

impl Output {
    fn add(&mut self, line: &[u8], truncated: bool) {
        let mut text =
            String::from_utf8_lossy(line.strip_suffix(b"\r").unwrap_or(line)).into_owned();
        if truncated {
            text.push('…');
        }
        self.bytes += text.len();
        self.lines.push_back(text);
        while self.lines.len() > LINES || (self.lines.len() > 1 && self.bytes > BYTES) {
            self.bytes -= self.lines.pop_front().unwrap().len();
            self.dropped += 1;
        }
    }
}

pub fn collect(stderr: impl Read, output: &Mutex<Output>) {
    let mut reader = BufReader::new(stderr);
    let mut line = Vec::new();
    let mut truncated = false;
    while let Ok(chunk) = reader.fill_buf() {
        if chunk.is_empty() {
            break;
        }
        let newline = chunk.iter().position(|&byte| byte == b'\n');
        let length = newline.unwrap_or(chunk.len());
        let keep = length.min(BYTES - line.len());
        line.extend_from_slice(&chunk[..keep]);
        truncated |= keep < length;
        if newline.is_some() {
            output.lock().unwrap().add(&line, truncated);
            line.clear();
            truncated = false;
        }
        reader.consume(length + usize::from(newline.is_some()));
    }
    if !line.is_empty() {
        output.lock().unwrap().add(&line, truncated);
    }
}

pub fn flush(output: &Mutex<Output>, emit: &impl Fn(Vec<String>, usize)) {
    let output = std::mem::take(&mut *output.lock().unwrap());
    if !output.lines.is_empty() {
        emit(output.lines.into(), output.dropped);
    }
}
