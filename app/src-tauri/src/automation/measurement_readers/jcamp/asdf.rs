use super::parse_float;

enum Token {
    Absolute(f64),
    Difference(f64),
    Repeat(usize),
}

#[derive(Default)]
struct State {
    last: f64,
    difference: Option<f64>,
}

pub(super) fn decode(body: &[&str]) -> Option<Vec<f64>> {
    let mut ordinates = Vec::new();
    let mut state = State::default();
    for line in body {
        let tokens = tokenize(line.trim())?;
        if tokens.is_empty() {
            continue;
        }
        // A line following DIF repeats the preceding line's last ordinate as a check.
        let check = state.difference.is_some();
        let mut start = ordinates.len();
        for token in tokens.into_iter().skip(1) {
            state.append(token, &mut ordinates)?;
        }
        if check && start < ordinates.len() {
            ordinates.copy_within(start + 1.., start);
            start = ordinates.len() - 1;
            ordinates.truncate(start);
        }
    }
    Some(ordinates)
}

impl State {
    fn append(&mut self, token: Token, out: &mut Vec<f64>) -> Option<()> {
        match token {
            Token::Absolute(value) => {
                self.last = value;
                self.difference = None;
                out.push(self.last);
            }
            Token::Difference(value) => {
                self.last += value;
                self.difference = Some(value);
                out.push(self.last);
            }
            Token::Repeat(total) => {
                let additional = total.saturating_sub(1);
                out.try_reserve(additional).ok()?;
                for _ in 0..additional {
                    if let Some(step) = self.difference {
                        self.last += step;
                    }
                    out.push(self.last);
                }
            }
        }
        Some(())
    }
}

fn trailing(bytes: &[u8], mut index: usize) -> usize {
    while bytes
        .get(index)
        .is_some_and(|b| b.is_ascii_digit() || *b == b'.')
    {
        index += 1;
    }
    index
}

fn affn_end(bytes: &[u8], start: usize) -> usize {
    let digit = start + usize::from(matches!(bytes[start], b'+' | b'-'));
    let end = trailing(bytes, digit);
    if matches!(bytes.get(end..end + 2), Some([b'E' | b'e', b'+' | b'-'])) {
        trailing(bytes, end + 2)
    } else {
        end
    }
}

fn tokenize(line: &str) -> Option<Vec<Token>> {
    let bytes = line.as_bytes();
    let mut tokens = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        let byte = bytes[i];
        if matches!(byte, b'+' | b'-' | b'0'..=b'9' | b'.') {
            let end = affn_end(bytes, i);
            tokens.push(Token::Absolute(parse_float(&line[i..end])));
            i = end;
        } else if let Some((kind, leading, negative)) = pseudo_digit(byte) {
            let end = trailing(bytes, i + 1);
            let digits = format!("{leading}{}", &line[i + 1..end]);
            let signed = || {
                if negative {
                    -parse_float(&digits)
                } else {
                    parse_float(&digits)
                }
            };
            let token = match kind {
                Kind::Absolute => Token::Absolute(signed()),
                Kind::Difference => Token::Difference(signed()),
                Kind::Repeat => Token::Repeat(
                    digits
                        .split_once('.')
                        .map_or(digits.as_str(), |(whole, _)| whole)
                        .parse()
                        .ok()?,
                ),
            };
            tokens.push(token);
            i = end;
        } else {
            i += 1;
        }
    }
    Some(tokens)
}

enum Kind {
    Absolute,
    Difference,
    Repeat,
}

fn pseudo_digit(byte: u8) -> Option<(Kind, u8, bool)> {
    Some(match byte {
        b'@'..=b'I' => (Kind::Absolute, byte - b'@', false),
        b'a'..=b'i' => (Kind::Absolute, byte - b'a' + 1, true),
        b'%' => (Kind::Difference, 0, false),
        b'J'..=b'R' => (Kind::Difference, byte - b'J' + 1, false),
        b'j'..=b'r' => (Kind::Difference, byte - b'j' + 1, true),
        b'S'..=b'Z' => (Kind::Repeat, byte - b'S' + 1, false),
        b's' => (Kind::Repeat, 9, false),
        _ => return None,
    })
}
