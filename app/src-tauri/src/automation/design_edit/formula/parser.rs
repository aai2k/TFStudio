use super::Issue;

// An automation call must bound the memory used to expand repeated groups.
pub(super) const MAX_LAYERS: usize = 1_000_000;

#[derive(Clone, Copy)]
pub(super) struct Atom<'a> {
    pub coefficient: f64,
    pub symbol: &'a str,
    pub position: usize,
}

pub(super) struct Formula<'a> {
    pub atoms: Vec<Atom<'a>>,
    pub incident: Option<Atom<'a>>,
    pub substrate: Option<Atom<'a>>,
}

#[derive(Clone, Copy, PartialEq)]
enum Kind<'a> {
    Left,
    Right,
    Exponent,
    Pipe,
    Number(f64),
    Symbol(&'a str),
}

#[derive(Clone, Copy)]
struct Token<'a> {
    kind: Kind<'a>,
    position: usize,
}

pub(super) fn parse(text: &str) -> Result<Formula<'_>, Issue> {
    let tokens = tokenize(text)?;
    let Some(first) = tokens.first() else {
        return Err(Issue::at("Empty formula", 0));
    };
    let pipes: Vec<_> = tokens
        .iter()
        .enumerate()
        .filter(|(_, token)| token.kind == Kind::Pipe)
        .map(|(i, _)| i)
        .collect();
    let (incident, substrate, body) = match pipes.as_slice() {
        [] => (None, None, tokens.as_slice()),
        &[left, right] => (
            boundary(&tokens[..left])?,
            boundary(&tokens[right + 1..])?,
            &tokens[left + 1..right],
        ),
        _ => {
            let position = if pipes.len() == 1 {
                tokens[pipes[0]].position
            } else {
                first.position
            };
            return Err(Issue::at(
                "Set the media in the media fields; write the layers without \"|\"",
                position,
            ));
        }
    };
    Ok(Formula {
        atoms: layers(body)?,
        incident,
        substrate,
    })
}

fn tokenize(text: &str) -> Result<Vec<Token<'_>>, Issue> {
    let mut tokens = Vec::new();
    let mut i = 0;
    while let Some(&byte) = text.as_bytes().get(i) {
        let position = i;
        i += 1;
        let kind = match byte {
            b' ' | b'\t' | b'\n' | b'\r' => continue,
            b'(' => Kind::Left,
            b')' => Kind::Right,
            b'^' => Kind::Exponent,
            b'|' => Kind::Pipe,
            b'0'..=b'9' | b'.' => {
                let value = scan(text, position, &mut i, |b| b.is_ascii_digit() || b == b'.');
                let n = value
                    .parse::<f64>()
                    .ok()
                    .filter(|n| n.is_finite())
                    .ok_or_else(|| Issue::at(format!("Invalid number \"{value}\""), position))?;
                Kind::Number(n)
            }
            b'A'..=b'Z' | b'a'..=b'z' => Kind::Symbol(scan(text, position, &mut i, |b| {
                b.is_ascii_alphanumeric() || b == b'_'
            })),
            _ => {
                let ch = text[position..].chars().next().unwrap_or_default();
                return Err(Issue::at(
                    format!("Unexpected character \"{ch}\""),
                    position,
                ));
            }
        };
        tokens.push(Token { kind, position });
    }
    Ok(tokens)
}

fn scan<'a>(text: &'a str, start: usize, i: &mut usize, matches: impl Fn(u8) -> bool) -> &'a str {
    while text.as_bytes().get(*i).is_some_and(|byte| matches(*byte)) {
        *i += 1
    }
    &text[start..*i]
}

fn boundary<'a>(tokens: &[Token<'a>]) -> Result<Option<Atom<'a>>, Issue> {
    let Some(token) = tokens.first() else {
        return Ok(None);
    };
    let Kind::Symbol(symbol) = token.kind else {
        return Err(Issue::at("Side must be a material symbol", token.position));
    };
    if let Some(extra) = tokens.get(1) {
        return Err(Issue::at(
            "Unexpected token after side material",
            extra.position,
        ));
    }
    Ok(Some(Atom {
        coefficient: 1.0,
        symbol,
        position: token.position,
    }))
}

fn layers<'a>(body: &[Token<'a>]) -> Result<Vec<Atom<'a>>, Issue> {
    let mut atoms = Vec::new();
    let mut groups = Vec::new();
    let mut i = 0;
    while let Some(&token) = body.get(i) {
        i += 1;
        match token.kind {
            Kind::Left => groups.push((atoms.len(), token.position)),
            Kind::Right => {
                let (start, opening) = groups
                    .pop()
                    .ok_or_else(|| Issue::at("Unmatched \")\"", token.position))?;
                let count = repeat_count(body, &mut i, opening)?;
                expand(&mut atoms, start, count, opening)?;
            }
            _ => atoms.push(atom(body, &mut i, token)?),
        }
        if atoms.len() > MAX_LAYERS {
            return Err(too_many(token.position));
        }
    }
    if !groups.is_empty() {
        return Err(Issue::at(
            "Missing \")\"",
            body.last().map_or(0, |t| t.position),
        ));
    }
    if atoms.is_empty() {
        return Err(Issue::at(
            "No layers in formula",
            body.first().map_or(0, |t| t.position),
        ));
    }
    Ok(atoms)
}

fn atom<'a>(body: &[Token<'a>], i: &mut usize, token: Token<'a>) -> Result<Atom<'a>, Issue> {
    let (coefficient, symbol) = match token.kind {
        Kind::Symbol(symbol) => (1.0, symbol),
        Kind::Number(coefficient) => {
            let next = body.get(*i);
            let Some(Kind::Symbol(symbol)) = next.map(|t| t.kind) else {
                return Err(Issue::at(
                    "Expected a material symbol after the coefficient",
                    next.map_or(token.position, |t| t.position),
                ));
            };
            *i += 1;
            (coefficient, symbol)
        }
        _ => {
            return Err(Issue::at(
                "Expected a layer, \"(\", or coefficient",
                token.position,
            ));
        }
    };
    Ok(Atom {
        coefficient,
        symbol,
        position: token.position,
    })
}

fn repeat_count(body: &[Token<'_>], i: &mut usize, opening: usize) -> Result<f64, Issue> {
    let caret = body.get(*i);
    if caret.is_none_or(|token| token.kind != Kind::Exponent) {
        return Err(Issue::at(
            "Expected \"^n\" after group",
            caret.map_or(opening, |t| t.position),
        ));
    }
    *i += 1;
    let next = body.get(*i);
    let position = next.map_or(opening, |token| token.position);
    let Some(Kind::Number(count)) = next.map(|token| token.kind) else {
        return Err(Issue::at("Expected repeat count after \"^\"", position));
    };
    if count < 1.0 || count.fract() != 0.0 {
        return Err(Issue::at(
            "Repeat count must be a positive integer",
            position,
        ));
    }
    *i += 1;
    Ok(count)
}

fn expand(
    atoms: &mut Vec<Atom<'_>>,
    start: usize,
    count: f64,
    position: usize,
) -> Result<(), Issue> {
    let block = atoms.len() - start;
    if block == 0 {
        return Ok(());
    }
    if count > ((MAX_LAYERS - start) / block) as f64 {
        return Err(too_many(position));
    }
    let end = atoms.len();
    for _ in 1..count as usize {
        atoms.extend_from_within(start..end)
    }
    Ok(())
}

pub(super) fn too_many(position: usize) -> Issue {
    Issue::at(
        format!("A formula can expand to at most {MAX_LAYERS} layers"),
        position,
    )
}
