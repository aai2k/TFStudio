//! Reading text files whatever encoding wrote them (`decodeText` of the JavaScript
//! app's `main/paths.js`).
//!
//! Notepad writes UTF-8 with a byte order mark, PowerShell 5.1 writes UTF-16, older
//! coating programs write the system's ANSI code page. A file that is none of the
//! Unicode forms is read as the ANSI code page of this machine.

use encoding_rs::{Encoding, UTF_8, WINDOWS_1252};
use std::sync::OnceLock;

/// The text of `bytes`: a byte order mark decides first, then UTF-16 without one
/// (told by NULs in every other byte), then UTF-8, and the ANSI code page last.
pub fn decode_text(bytes: &[u8]) -> String {
    if let Some(text) = decode_by_bom(bytes) {
        return text;
    }
    if let Some(text) = decode_bomless_utf16(bytes) {
        return text;
    }
    match std::str::from_utf8(bytes) {
        Ok(text) => text.to_owned(),
        Err(_) => ansi_encoding().decode_without_bom_handling(bytes).0.into_owned(),
    }
}

fn decode_by_bom(bytes: &[u8]) -> Option<String> {
    match bytes {
        [0xFF, 0xFE, rest @ ..] => Some(encoding_rs::UTF_16LE.decode_without_bom_handling(rest).0.into_owned()),
        [0xFE, 0xFF, rest @ ..] => Some(encoding_rs::UTF_16BE.decode_without_bom_handling(rest).0.into_owned()),
        [0xEF, 0xBB, 0xBF, rest @ ..] => Some(UTF_8.decode_without_bom_handling(rest).0.into_owned()),
        _ => None,
    }
}

/// UTF-16 written without a mark: ASCII-range text has a NUL in every other byte, so
/// NULs clustering at odd offsets mean little-endian and at even offsets big-endian.
/// Plain UTF-8 has almost no NULs, so a strong lopsided signal is required.
fn decode_bomless_utf16(bytes: &[u8]) -> Option<String> {
    let n = bytes.len().min(1024);
    if n < 4 || !bytes.len().is_multiple_of(2) {
        return None;
    }
    let (mut even_nul, mut odd_nul, mut even, mut odd) = (0usize, 0usize, 0usize, 0usize);
    for (i, byte) in bytes[..n].iter().enumerate() {
        if i % 2 == 0 {
            even += 1;
            even_nul += usize::from(*byte == 0);
        } else {
            odd += 1;
            odd_nul += usize::from(*byte == 0);
        }
    }
    if odd_nul * 10 > odd * 3 && odd_nul > even_nul * 4 {
        return Some(encoding_rs::UTF_16LE.decode_without_bom_handling(bytes).0.into_owned());
    }
    if even_nul * 10 > even * 3 && even_nul > odd_nul * 4 {
        return Some(encoding_rs::UTF_16BE.decode_without_bom_handling(bytes).0.into_owned());
    }
    None
}

/// The decoder of this machine's ANSI code page ('windows-1251' on a Russian
/// Windows), read once from the registry; windows-1252 where there is none.
fn ansi_encoding() -> &'static Encoding {
    static ENCODING: OnceLock<&'static Encoding> = OnceLock::new();
    ENCODING.get_or_init(|| {
        ansi_code_page()
            .and_then(|page| {
                let label = match page.as_str() {
                    "932" => "shift_jis".to_owned(),
                    "936" => "gbk".to_owned(),
                    "949" => "euc-kr".to_owned(),
                    "950" => "big5".to_owned(),
                    "874" => "windows-874".to_owned(),
                    other => format!("windows-{other}"),
                };
                Encoding::for_label(label.as_bytes())
            })
            .unwrap_or(WINDOWS_1252)
    })
}

#[cfg(windows)]
fn ansi_code_page() -> Option<String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let output = std::process::Command::new("reg")
        .args(["query", r"HKLM\SYSTEM\CurrentControlSet\Control\Nls\CodePage", "/v", "ACP"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&output.stdout);
    let after = text.split("REG_SZ").nth(1)?;
    let page = after.split_whitespace().next()?;
    page.chars().all(|c| c.is_ascii_digit()).then(|| page.to_owned())
}

#[cfg(not(windows))]
fn ansi_code_page() -> Option<String> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_byte_order_mark_decides_the_encoding() {
        assert_eq!(decode_text(b"\xEF\xBB\xBF{\"a\":1}"), "{\"a\":1}");
        let utf16le: Vec<u8> = [0xFF, 0xFE].into_iter().chain("{\"a\":1}".encode_utf16().flat_map(u16::to_le_bytes)).collect();
        assert_eq!(decode_text(&utf16le), "{\"a\":1}");
        let utf16be: Vec<u8> = [0xFE, 0xFF].into_iter().chain("{\"a\":1}".encode_utf16().flat_map(u16::to_be_bytes)).collect();
        assert_eq!(decode_text(&utf16be), "{\"a\":1}");
    }

    #[test]
    fn utf16_without_a_mark_is_told_by_its_nuls() {
        let le: Vec<u8> = "{\"name\":\"AR\"}".encode_utf16().flat_map(u16::to_le_bytes).collect();
        assert_eq!(decode_text(&le), "{\"name\":\"AR\"}");
        let be: Vec<u8> = "{\"name\":\"AR\"}".encode_utf16().flat_map(u16::to_be_bytes).collect();
        assert_eq!(decode_text(&be), "{\"name\":\"AR\"}");
    }

    #[test]
    fn plain_utf8_is_read_as_it_is() {
        assert_eq!(decode_text("слой".as_bytes()), "слой");
        assert_eq!(decode_text(b""), "");
    }
}
