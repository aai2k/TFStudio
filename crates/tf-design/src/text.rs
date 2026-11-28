//! The text of a design file whatever encoding wrote it: Notepad's UTF-8 with a byte
//! order mark and the UTF-16 that Windows PowerShell 5.1 writes read as the same
//! JSON as the app's own files. Without a byte order mark, the decoder checks
//! for UTF-16 before trying UTF-8.

use crate::DesignError;

/// How many bytes of a file without a byte order mark are looked at to tell
/// UTF-16 from UTF-8.
const SNIFF_BYTES: usize = 1024;

pub(crate) fn decode(bytes: &[u8]) -> Result<String, DesignError> {
    match bytes {
        [0xFF, 0xFE, rest @ ..] => return Ok(utf16(rest, u16::from_le_bytes)),
        [0xFE, 0xFF, rest @ ..] => return Ok(utf16(rest, u16::from_be_bytes)),
        [0xEF, 0xBB, 0xBF, rest @ ..] => return utf8(rest),
        _ => {}
    }
    match bomless_utf16_is_little_endian(bytes) {
        Some(true) => Ok(utf16(bytes, u16::from_le_bytes)),
        Some(false) => Ok(utf16(bytes, u16::from_be_bytes)),
        None => utf8(bytes),
    }
}

fn utf8(bytes: &[u8]) -> Result<String, DesignError> {
    String::from_utf8(bytes.to_vec()).map_err(|_| DesignError::Encoding)
}

/// A trailing odd byte is dropped, and an unpaired surrogate becomes U+FFFD.
fn utf16(bytes: &[u8], unit: fn([u8; 2]) -> u16) -> String {
    let (pairs, _odd_byte) = bytes.as_chunks::<2>();
    let units: Vec<u16> = pairs.iter().map(|&pair| unit(pair)).collect();
    String::from_utf16_lossy(&units)
}

/// UTF-16 with no byte order mark: an even-length file in which the NULs of ASCII
/// text sit mostly at the odd offsets (little-endian) or at the even ones
/// (big-endian), in the first kilobyte. Text in UTF-8 has next to no NULs, so a
/// lopsided signal is needed. `None` when the file is not taken for UTF-16.
fn bomless_utf16_is_little_endian(bytes: &[u8]) -> Option<bool> {
    let head = &bytes[..bytes.len().min(SNIFF_BYTES)];
    if head.len() < 4 || !bytes.len().is_multiple_of(2) {
        return None;
    }
    let count = |parity: usize| head.iter().skip(parity).step_by(2).count();
    let nuls = |parity: usize| {
        head.iter()
            .skip(parity)
            .step_by(2)
            .filter(|&&b| b == 0)
            .count()
    };
    let (even, odd) = (count(0) as f64, count(1) as f64);
    let (even_nul, odd_nul) = (nuls(0) as f64, nuls(1) as f64);
    if odd_nul > odd * 0.3 && odd_nul > even_nul * 4.0 {
        Some(true)
    } else if even_nul > even * 0.3 && even_nul > odd_nul * 4.0 {
        Some(false)
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEXT: &str = "{\"name\": \"Стекло \u{3a9}\"}";

    fn utf16_bytes(text: &str, little_endian: bool) -> Vec<u8> {
        text.encode_utf16()
            .flat_map(|u| {
                if little_endian {
                    u.to_le_bytes()
                } else {
                    u.to_be_bytes()
                }
            })
            .collect()
    }

    #[test]
    fn plain_utf8_reads_as_it_is() {
        assert_eq!(decode(TEXT.as_bytes()).unwrap(), TEXT);
    }

    #[test]
    fn a_utf8_byte_order_mark_is_dropped() {
        let mut bytes = vec![0xEF, 0xBB, 0xBF];
        bytes.extend_from_slice(TEXT.as_bytes());
        assert_eq!(decode(&bytes).unwrap(), TEXT);
    }

    #[test]
    fn utf16_with_a_mark_reads_in_either_order() {
        let mut little = vec![0xFF, 0xFE];
        little.extend(utf16_bytes(TEXT, true));
        let mut big = vec![0xFE, 0xFF];
        big.extend(utf16_bytes(TEXT, false));
        assert_eq!(decode(&little).unwrap(), TEXT);
        assert_eq!(decode(&big).unwrap(), TEXT);
    }

    #[test]
    fn utf16_without_a_mark_is_told_by_its_nuls() {
        let ascii = "{\"id\": \"design-1\", \"name\": \"AR\"}";
        assert_eq!(decode(&utf16_bytes(ascii, true)).unwrap(), ascii);
        assert_eq!(decode(&utf16_bytes(ascii, false)).unwrap(), ascii);
    }

    #[test]
    fn bytes_that_are_not_text_are_refused() {
        assert!(matches!(
            decode(&[b'{', 0xC3, 0x28, b'}']),
            Err(DesignError::Encoding)
        ));
    }

    #[test]
    fn a_short_file_is_never_taken_for_utf16() {
        assert_eq!(decode(b"{}").unwrap(), "{}");
    }
}
