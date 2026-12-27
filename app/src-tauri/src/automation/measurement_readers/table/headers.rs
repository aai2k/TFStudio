use super::{Layout, fields, number};

#[derive(Default)]
pub(super) struct Header {
    pub(super) names: Vec<String>,
    pub(super) units: Vec<String>,
    pub(super) samples: Vec<String>,
    pub(super) angles: Vec<Option<f64>>,
}

pub(super) fn marker(line: &str) -> bool {
    let text = line.trim();
    re!(r"(?i)begin\s+(spectral|spectrum)\s+data|^#\s*data\b").is_match(text)
        || (re!(r"^[<>]{3,}").is_match(text) && re!(r"(?i)data").is_match(text))
}

fn strip_quotes(field: &str) -> &str {
    if field.len() >= 2
        && (field.starts_with('"') && field.ends_with('"')
            || field.starts_with('\'') && field.ends_with('\''))
    {
        field[1..field.len() - 1].trim()
    } else {
        field
    }
}

fn header_fields(line: &str, delimiter: char, count: usize) -> Vec<String> {
    let mut fields: Vec<_> = fields(line, delimiter)
        .into_iter()
        .map(strip_quotes)
        .collect();
    if fields.len() > count && matches!(fields[0], "" | ";" | "#" | "//" | "%" | "*" | "!") {
        fields.remove(0);
    } else if let Some(first) = fields.first_mut() {
        let unmarked = first
            .strip_prefix("//")
            .or_else(|| first.strip_prefix(['#', ';', '!']));
        if let Some(rest) =
            unmarked.filter(|rest| rest.chars().next().is_some_and(|c| !c.is_whitespace()))
        {
            *first = rest.trim();
        }
    }
    while fields.len() > count && fields.last() == Some(&"") {
        fields.pop();
    }
    fields.into_iter().map(str::to_owned).collect()
}

fn is_unit_row(fields: &[String]) -> bool {
    let mut filled = fields
        .iter()
        .map(String::as_str)
        .filter(|field| !field.is_empty())
        .peekable();
    filled.peek().is_some() && filled.all(|field| {
        re!(r"^[\[(].*[\])]$").is_match(field)
            || re!(r"(?i)^(?:-|nm|[µμu]m|mm|cm|m|deg|°|%|ev|cm-?1|1/cm|s|ms|[µμu]s|min|h|counts?|a\.?u\.?|arb\.?)$").is_match(field)
    })
}

pub(super) fn angle_label(angle: f64) -> String {
    if angle.fract() == 0.0 {
        format!("{angle:.0}")
    } else {
        format!("{angle:.3}")
    }
}

fn angle_list(line: &str, count: usize, decimal: char) -> Option<Header> {
    let psi = re!(r"(?i)\bpsi\s*\(([^)]*)\)").captures(line)?;
    let delta = re!(r"(?i)\bdelta\s*\(([^)]*)\)").captures(line)?;
    let values = |text: &str| {
        text.split(',')
            .map(|part| number(&part.replace('°', ""), decimal))
            .filter(|v| v.is_finite())
            .collect::<Vec<_>>()
    };
    let psi_angles = values(&psi[1]);
    let delta_angles = values(&delta[1]);
    if psi_angles.is_empty()
        || count != 1 + 2 * psi_angles.len()
        || delta_angles.len() != psi_angles.len()
        || psi_angles
            .iter()
            .zip(delta_angles)
            .any(|(left, right)| (left - right).abs() > 1e-9)
    {
        return None;
    }
    let start = psi.get(0)?.start().min(delta.get(0)?.start());
    let mut names = vec![line[..start].trim().to_owned()];
    let mut units = vec![String::new()];
    let mut angles = vec![None];
    for angle in psi_angles {
        let label = angle_label(angle);
        names.extend([format!("Psi @{label}°"), format!("Delta @{label}°")]);
        angles.extend([Some(angle), Some(angle)]);
        units.extend(["deg".to_owned(), "deg".to_owned()]);
    }
    Some(Header {
        names,
        units,
        angles,
        ..Header::default()
    })
}

fn name_row(names: &[String], count: usize, decimal: char) -> bool {
    if names.len() < 2 || names.len().abs_diff(count) > 1 || number(&names[0], decimal).is_finite()
    {
        return false;
    }
    names.len() == count
        || names
            .iter()
            .filter(|field| number(field, decimal).is_finite())
            .count()
            * 2
            < names.len()
}

pub(super) fn detect(lines: &[&str], layout: Layout, count: usize, allow_tag: bool) -> Header {
    let mut found = detect_layout(lines, layout, count);
    if allow_tag && layout.delimiter != ' ' && found.names.len() == count + 1 {
        for row in [&mut found.names, &mut found.units, &mut found.samples] {
            if row.len() == count + 1 {
                row.remove(0);
            }
        }
    }
    found
}

// A sample comment can have the right field count and mention a wavelength
// without naming the spectral axis.
pub(super) fn axis_heading(field: &str) -> bool {
    let label = re!(r"^(?:#|;|!|//)\s*").replace(field, "");
    re!(r"(?i)^(?:wave(?:length)?|wl|lambda|λ|wavenumber|(?:photon\s*)?energy|x)(?:$|[\s(\[/:._-])")
        .is_match(&label)
        || re!(r"(?i)^[\[(]?(?:nm|[µμu]m|ev|cm\^?-?1|cm⁻¹|1/cm)[\])]?$").is_match(&label)
}

fn detect_layout(lines: &[&str], layout: Layout, count: usize) -> Header {
    let mut fallback = None;
    for (index, line) in lines.iter().enumerate().rev() {
        if let Some(header) = instrument_layout(line, count, layout.decimal) {
            return header;
        }
        if let Some(header) = angle_list(line, count, layout.decimal) {
            return header;
        }
        let names = header_fields(line, layout.delimiter, count);
        if !name_row(&names, count, layout.decimal) {
            continue;
        }
        let above = index.checked_sub(1).map_or_else(Vec::new, |i| {
            header_fields(lines[i], layout.delimiter, count)
        });
        let above = if above.len().abs_diff(count) <= 1 {
            above
        } else {
            Vec::new()
        };
        if above.len() >= 2 && above.len() == names.len() && is_unit_row(&names) {
            return Header {
                names: above,
                units: names,
                ..Header::default()
            };
        }
        let header = Header {
            names,
            samples: above,
            ..Header::default()
        };
        if header.names.iter().any(|name| axis_heading(name)) {
            return header;
        }
        fallback.get_or_insert(header);
    }
    fallback.unwrap_or_default()
}

fn instrument_layout(line: &str, count: usize, decimal: char) -> Option<Header> {
    let fields: Vec<_> = line.trim().split('\t').map(str::trim).collect();
    if count == 4 && fields.as_slice() == ["nm", "", "Psi", "Delta"] {
        return Some(Header {
            names: ["nm", "AOI", "Psi", "Delta"].map(str::to_owned).into(),
            units: ["nm", "deg", "deg", "deg"].map(str::to_owned).into(),
            ..Header::default()
        });
    }
    let hit = re!(r"(?i)^\s*;\s*WAVELENGTH\s+(\d+(?:[.,]\d+)?)\s+(\d+(?:[.,]\d+)?)\s*$")
        .captures(line)?;
    let (psi, delta) = (number(&hit[1], decimal), number(&hit[2], decimal));
    (count == 3 && (0.0..=90.0).contains(&psi) && (0.0..=90.0).contains(&delta)).then(|| Header {
        names: ["Wavelength (nm)", "Psi", "Delta"]
            .map(str::to_owned)
            .into(),
        units: ["nm", "deg", "deg"].map(str::to_owned).into(),
        angles: vec![None, Some(psi), Some(delta)],
        ..Header::default()
    })
}
