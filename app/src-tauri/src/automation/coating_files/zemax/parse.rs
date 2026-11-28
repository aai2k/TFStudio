use std::str::SplitWhitespace;

use super::{CoatLayer, Coating, CoatingKind, Document, Mate};

enum Record {
    Material,
    Stack,
    Other,
}

pub(super) fn document(text: &str) -> Document {
    let mut doc = Document {
        materials: Vec::new(),
        coatings: Vec::new(),
    };
    let mut record = Record::Other;
    for line in text.split(['\r', '\n']).map(str::trim) {
        if line.starts_with('!') {
            continue;
        }
        let mut tokens = line.split_whitespace();
        let Some(first) = tokens.next() else { continue };
        if let Some(opened) = open_record(&mut doc, first, tokens.clone()) {
            record = opened;
        } else {
            append_row(&mut doc, &record, first, tokens);
        }
    }
    for mate in &mut doc.materials {
        mate.table.sort_by(|a, b| a[0].total_cmp(&b[0]));
    }
    doc
}

fn open_record(
    doc: &mut Document,
    keyword: &str,
    mut tokens: SplitWhitespace<'_>,
) -> Option<Record> {
    let (name, kind) = match keyword.to_ascii_uppercase().as_str() {
        "MATE" => {
            doc.materials.push(Mate {
                name: record_name(tokens),
                table: Vec::new(),
                index: Default::default(),
            });
            return Some(Record::Material);
        }
        "COAT" => coat_header(tokens),
        "IDEAL" | "IDEAL2" => (
            tokens.next().unwrap_or_default().to_owned(),
            CoatingKind::Ideal,
        ),
        "TABLE" => (record_name(tokens), CoatingKind::Table),
        "ENCRYPTED" => (record_name(tokens), CoatingKind::Encrypted),
        "TAPR" => return Some(Record::Other),
        _ => return None,
    };
    let record = if matches!(kind, CoatingKind::Stack(_)) {
        Record::Stack
    } else {
        Record::Other
    };
    doc.coatings.push(Coating { name, kind });
    Some(record)
}

fn coat_header(tokens: SplitWhitespace<'_>) -> (String, CoatingKind) {
    let name = tokens.clone().next().unwrap_or_default();
    if name.to_ascii_uppercase().starts_with("I.") {
        (name.to_owned(), CoatingKind::Ideal)
    } else {
        (record_name(tokens), CoatingKind::Stack(Vec::new()))
    }
}

fn record_name(tokens: SplitWhitespace<'_>) -> String {
    tokens.collect::<Vec<_>>().join(" ")
}

fn append_row(doc: &mut Document, record: &Record, first: &str, tokens: SplitWhitespace<'_>) {
    match record {
        Record::Material => {
            if let (Some(mate), Some(row)) = (doc.materials.last_mut(), material_row(first, tokens))
            {
                mate.table.push(row);
            }
        }
        Record::Stack => {
            if let Some(Coating {
                kind: CoatingKind::Stack(layers),
                ..
            }) = doc.coatings.last_mut()
            {
                layers.push(coating_layer(first, tokens));
            }
        }
        Record::Other => {}
    }
}

fn material_row(first: &str, mut tokens: SplitWhitespace<'_>) -> Option<[f64; 3]> {
    let wavelength = number(Some(first))
        .map(|um| um * 1000.0)
        .filter(|nm| nm.is_finite() && *nm > 0.0)?;
    let n = number(tokens.next())?;
    let k = (-number(tokens.next()).unwrap_or(0.0)).max(0.0);
    Some([wavelength, n, k])
}

fn coating_layer(material: &str, mut tokens: SplitWhitespace<'_>) -> CoatLayer {
    CoatLayer {
        material: material.to_owned(),
        file_thickness: number(tokens.next()),
        absolute: flag(tokens.next()),
        has_replication_or_taper: flag(tokens.next())
            || tokens.next().is_some_and(|taper| taper != "0"),
    }
}

fn number(token: Option<&str>) -> Option<f64> {
    token?.parse::<f64>().ok().filter(|n| n.is_finite())
}

fn flag(token: Option<&str>) -> bool {
    number(token).is_some_and(|value| value.trunc() != 0.0)
}
