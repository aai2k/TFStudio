#[derive(Clone, Copy)]
pub(super) struct Layout {
    pub(super) delimiter: char,
    pub(super) decimal: char,
}

pub(super) fn fields(line: &str, delimiter: char) -> Vec<&str> {
    if delimiter == ' ' {
        if line.trim().is_empty() {
            vec![""]
        } else {
            line.split_whitespace().collect()
        }
    } else {
        line.split(delimiter).map(str::trim).collect()
    }
}

pub(super) fn number(field: &str, decimal: char) -> f64 {
    let field = field.trim();
    let field = field.strip_suffix('%').map_or(field, str::trim);
    let normalized;
    let field = if decimal == ',' {
        if field.contains('.')
            && !re!(r"^[+-]?[0-9]{1,3}(\.[0-9]{3})+(,[0-9]*)?([eE][+-]?[0-9]+)?$").is_match(field)
        {
            return f64::NAN;
        }
        if field.contains(['.', ',']) {
            normalized = field.replace('.', "").replacen(',', ".", 1);
            normalized.as_str()
        } else {
            field
        }
    } else {
        field
    };
    if !re!(r"^[+-]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][+-]?[0-9]+)?$").is_match(field) {
        return f64::NAN;
    }
    field.parse().unwrap_or(f64::NAN)
}

pub(super) fn sniff(lines: &[&str]) -> Layout {
    let body = lines
        .iter()
        .copied()
        .filter(|line| !line.trim_start_matches([' ', '\t']).starts_with('#'))
        .collect::<Vec<_>>()
        .join("\n");
    let comma = re!(r"(?m)(^|[\s;\t])[+-]?[0-9]+,[0-9]+([\s;\t]|$)").is_match(&body);
    let dot = re!(r"(?m)(^|[\s;,\t])[+-]?[0-9]+\.[0-9]+").is_match(&body);
    let preferred = if comma && !dot { ',' } else { '.' };
    let mut best = Layout {
        delimiter: ' ',
        decimal: preferred,
    };
    let mut best_score = 0.0;
    for decimal in [preferred, if preferred == ',' { '.' } else { ',' }] {
        for delimiter in [',', ';', '\t', ' '] {
            if delimiter == ',' && decimal == ',' {
                continue;
            }
            let layout = Layout { delimiter, decimal };
            let score = longest_block(lines, layout);
            if score > best_score {
                best = layout;
                best_score = score;
            }
        }
    }
    best
}

fn longest_block(lines: &[&str], layout: Layout) -> f64 {
    let (mut best, mut run, mut count) = (0.0_f64, 0.0, 0);
    for line in lines {
        let fields = fields(line, layout.delimiter);
        let numeric = fields
            .iter()
            .filter(|f| number(f, layout.decimal).is_finite())
            .count();
        if numeric < 2 {
            run = 0.0;
            count = 0;
            continue;
        }
        if fields.len() != count {
            run = 0.0;
            count = fields.len();
        }
        run += numeric as f64 / count as f64;
        best = best.max(run);
    }
    best
}
