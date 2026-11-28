pub(super) struct Token<'a> {
    pub text: &'a str,
    pub quoted: bool,
}

impl Token<'_> {
    pub(super) fn name(&self) -> String {
        if self.quoted {
            String::new()
        } else {
            self.text.chars().take(3).collect::<String>().to_uppercase()
        }
    }
}

pub(super) struct Command<'a> {
    pub line: usize,
    pub tokens: Vec<Token<'a>>,
}

pub(super) fn commands(text: &str) -> Vec<Command<'_>> {
    let mut out = Vec::new();
    let mut current = None;
    for (i, line) in lines(text).enumerate() {
        let mut tokens = tokens(line);
        let continued = take_continuation(&mut tokens);
        for token in tokens {
            if let Some(token) = token {
                current
                    .get_or_insert_with(|| Command {
                        line: i + 1,
                        tokens: Vec::new(),
                    })
                    .tokens
                    .push(token);
            } else {
                out.extend(current.take());
            }
        }
        if !continued {
            out.extend(current.take());
        }
    }
    out.extend(current);
    out
}

pub(super) fn lines(text: &str) -> impl Iterator<Item = &str> {
    let mut start = 0;
    let mut positions = text.match_indices(['\r', '\n']).peekable();
    std::iter::from_fn(move || {
        if let Some((at, sep)) = positions.next() {
            let line = &text[start..at];
            start = at + 1;
            if sep == "\r" && positions.peek() == Some(&(start, "\n")) {
                positions.next();
                start += 1;
            }
            Some(line)
        } else if start <= text.len() {
            let line = &text[start..];
            start = text.len() + 1;
            Some(line)
        } else {
            None
        }
    })
}

fn tokens(mut line: &str) -> Vec<Option<Token<'_>>> {
    let mut out = Vec::new();
    while let Some(first) = line.chars().next() {
        if first == '!' {
            break;
        }
        if first.is_ascii_whitespace() || first == '\u{b}' {
            line = &line[1..];
            continue;
        }
        if first == ';' {
            out.push(None);
            line = &line[1..];
            continue;
        }
        let (token, remaining) = take_token(line, first);
        out.push(Some(token));
        line = remaining;
    }
    out
}

fn take_token(line: &str, first: char) -> (Token<'_>, &str) {
    if matches!(first, '\'' | '"') {
        let body = &line[1..];
        let (text, tail) = body.split_once(first).unwrap_or((body, ""));
        return (Token { text, quoted: true }, tail);
    }
    let end = line
        .find(|ch: char| ch.is_ascii_whitespace() || matches!(ch, '\u{b}' | '!' | ';' | '\'' | '"'))
        .unwrap_or(line.len());
    (
        Token {
            text: &line[..end],
            quoted: false,
        },
        &line[end..],
    )
}

fn take_continuation(tokens: &mut Vec<Option<Token<'_>>>) -> bool {
    let Some(Some(last)) = tokens.last_mut() else {
        return false;
    };
    if last.quoted {
        return false;
    }
    let Some(text) = last.text.strip_suffix('&') else {
        return false;
    };
    last.text = text;
    if text.is_empty() {
        tokens.pop();
    }
    true
}
