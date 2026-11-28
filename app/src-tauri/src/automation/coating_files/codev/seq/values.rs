use super::super::{Index, MAX_WAVELENGTHS, ParseResult, VALUES_PER_COMMAND, tokens::Token};

pub(super) fn wavelength_range(args: &[Token<'_>], line: usize) -> ParseResult<Vec<f64>> {
    let start = number(args.first(), line)?;
    let end = number(args.get(1), line)?;
    let step = number(args.get(2), line)?;
    if step <= 0.0 {
        return Err(bad_number(line, args.get(2).map_or("", |token| token.text)));
    }
    let count = ((end - start) / step + 1e-9).floor() + 1.0;
    if count > MAX_WAVELENGTHS as f64 {
        return Err(format!("More than {MAX_WAVELENGTHS} wavelengths in WLG."));
    }
    // WLG in CODE V 11.2 adds wavelengths in float32 micrometres.
    let step_um = (step / 1000.0) as f32;
    let mut um = (start / 1000.0) as f32;
    Ok((0..count as usize)
        .map(|_| {
            let nm = f64::from(um) * 1000.0;
            um += step_um;
            nm
        })
        .collect())
}

pub(super) fn index(args: &[Token<'_>], line: usize, with_k: bool) -> ParseResult<Index> {
    if let Some(Token { text, quoted: true }) = args.first() {
        return Ok(Index::Label((*text).to_owned()));
    }
    let n = number(args.first(), line)?;
    let k = if with_k && args.len() > 1 {
        number(args.get(1), line)?
    } else {
        0.0
    };
    Ok(Index::Constant { n, k })
}

pub(super) fn decimal_comma(token: &Token<'_>) -> bool {
    !token.quoted && token.text.as_bytes().windows(3).any(comma_between_digits)
}

fn comma_between_digits(bytes: &[u8]) -> bool {
    bytes[0].is_ascii_digit() && bytes[1] == b',' && bytes[2].is_ascii_digit()
}

pub(super) fn number(token: Option<&Token<'_>>, line: usize) -> ParseResult<f64> {
    let text = token.map_or("", |token| token.text);
    if token.is_none_or(|token| token.quoted) {
        return Err(bad_number(line, text));
    }
    let mut normalized = text.as_bytes().to_vec();
    for i in 1..normalized.len().saturating_sub(1) {
        if comma_between_digits(&normalized[i - 1..i + 2]) {
            normalized[i] = b'.';
        }
    }
    let normalized = String::from_utf8_lossy(&normalized).replace(['D', 'd'], "e");
    normalized
        .parse::<f64>()
        .ok()
        .filter(|n| n.is_finite())
        .ok_or_else(|| bad_number(line, text))
}

pub(super) fn numbers(tokens: &[Token<'_>], line: usize) -> ParseResult<Vec<f64>> {
    tokens
        .iter()
        .map(|token| number(Some(token), line))
        .collect()
}

pub(super) fn kept_values(
    tokens: &[Token<'_>],
    command: &str,
    line: usize,
    warnings: &mut Vec<String>,
) -> ParseResult<Vec<f64>> {
    let limit = VALUES_PER_COMMAND;
    if tokens.len() > limit {
        let extra = tokens.len() - limit;
        let subject = if matches!(command, "WL" | "MWL" | "EXT") {
            format!("one {command} command")
        } else {
            format!("MIC entry '{command}'")
        };
        warnings.push(format!("Line {line}: CODE V reads the first {limit} values of {subject} and ignores the other {extra}, so they were left out here too."));
    }
    numbers(&tokens[..tokens.len().min(limit)], line)
}

pub(super) fn bad_number(line: usize, text: &str) -> String {
    format!("Line {line}: \"{text}\" is not a number.")
}
