use std::collections::BTreeMap;

use super::{Scale, Unit};

mod columns;
mod conditions;
mod dialect;
mod headers;

use dialect::{Layout, fields, number, sniff};

pub(in crate::automation) struct Table {
    pub(in crate::automation) columns: Vec<Column>,
    pub(in crate::automation) unit: Unit,
    pub(in crate::automation) x: Vec<f64>,
    pub(super) aoi: Option<f64>,
    pub(super) pol: Option<&'static str>,
    pub(super) side: Option<&'static str>,
    pub(super) delta_convention: Option<&'static str>,
    pub(super) skipped: usize,
}

#[derive(Clone)]
pub(in crate::automation) struct Column {
    pub(in crate::automation) name: String,
    pub(super) quantity: Option<&'static str>,
    pub(super) pol: Option<&'static str>,
    pub(super) scale: Scale,
    pub(super) raw_counts: bool,
    pub(super) cos_delta: Option<bool>,
    pub(super) aoi: Option<f64>,
    pub(super) x: Vec<f64>,
    pub(in crate::automation) y: Vec<f64>,
    index: usize,
    base: String,
    unit: String,
}

pub(super) fn angle_only(line: &str) -> bool {
    re!(r"(?i)^\s*Angle of Incidence\s*,\s*Psi\s*,\s*Delta\s*$").is_match(line)
}

pub(super) fn parse(text: &str) -> Option<Table> {
    // The legacy parser treats CRLF as one ending and recognizes bare CR as well.
    let lines: Vec<_> = text
        .split('\n')
        .flat_map(|line| line.strip_suffix('\r').unwrap_or(line).split('\r'))
        .collect();
    let sample: Vec<_> = lines
        .iter()
        .copied()
        .filter(|line| !line.trim().is_empty())
        .take(2000)
        .collect();
    let layout = sniff(&sample);
    let (start, allow_tag) = locate_data(&lines, layout)?;
    let header_lines: Vec<_> = lines[..start]
        .iter()
        .copied()
        .filter(|line| !line.trim().is_empty() && !headers::marker(line))
        .collect();
    if header_lines.iter().any(|line| angle_only(line)) {
        return None;
    }
    let (rows, skipped) = collect_rows(&lines[start..], layout, allow_tag);
    let count = modal_count(&rows)?;
    let mut header = headers::detect(&header_lines, layout, count, allow_tag);
    header.units.resize(count, String::new());
    let mut values = vec![Vec::new(); count];
    for row in rows.iter().filter(|row| row.len() >= count) {
        for (index, &(value, percent)) in row.iter().take(count).enumerate() {
            values[index].push(value);
            // Keep the raw number for scale overrides. Only fill a missing column unit.
            if percent && value.is_finite() && header.units[index].is_empty() {
                header.units[index].push('%');
            }
        }
    }
    let header_text = header_lines.join("\n");
    let primary = columns::primary_axis(&header.names, &values);
    let axis_name = header.names.get(primary).map(String::as_str).unwrap_or("");
    let unit = columns::wavelength_unit(&format!("{header_text}\n{axis_name}"), &values[primary]);
    let columns = columns::build(&values, primary, &header, &header_text);
    let (columns, aoi) = conditions::apply(columns, &header_lines, &header.angles, layout.decimal);
    let aoi = aoi.or_else(|| columns.iter().find_map(|column| column.aoi));
    let x = std::mem::take(&mut values[primary]);
    Some(Table {
        columns,
        unit,
        x,
        aoi,
        pol: conditions::polarization(&header_lines),
        side: conditions::side(&header_lines),
        delta_convention: conditions::delta_convention(&header_lines),
        skipped,
    })
}

// Preserve the suffix until we know which rows and columns are kept.
type Row = Vec<(f64, bool)>;

fn data_row(line: &str, layout: Layout, allow_tag: bool) -> Option<Row> {
    let mut values: Vec<_> = fields(line, layout.delimiter)
        .into_iter()
        .map(|f| (number(f, layout.decimal), f.ends_with('%')))
        .collect();
    match values.as_slice() {
        [(a, _), (b, _), ..] if a.is_finite() && b.is_finite() => Some(values),
        [(a, _), _, _, ..]
            if allow_tag && !a.is_finite() && values[1..].iter().all(|(v, _)| v.is_finite()) =>
        {
            values.remove(0);
            Some(values)
        }
        _ => None,
    }
}

fn locate_data(lines: &[&str], layout: Layout) -> Option<(usize, bool)> {
    let marker = lines
        .iter()
        .position(|line| headers::marker(line))
        .map(|i| i + 1);
    for start in marker.into_iter().chain([0]) {
        for allow_tag in [false, true] {
            if let Some(index) = lines[start..]
                .iter()
                .position(|line| data_row(line, layout, allow_tag).is_some())
            {
                return Some((start + index, allow_tag));
            }
        }
    }
    None
}

fn collect_rows(lines: &[&str], layout: Layout, allow_tag: bool) -> (Vec<Row>, usize) {
    let mut rows = Vec::new();
    let (mut skipped, mut pending) = (0, 0);
    for line in lines {
        if let Some(row) = data_row(line, layout, allow_tag) {
            rows.push(row);
            skipped += pending;
            pending = 0;
        } else if !line.trim().is_empty() && !headers::marker(line) {
            pending += 1;
        }
    }
    (rows, skipped)
}

fn modal_count(rows: &[Row]) -> Option<usize> {
    let mut counts = BTreeMap::new();
    for row in rows {
        *counts.entry(row.len()).or_insert(0) += 1;
    }
    counts
        .into_iter()
        .max_by_key(|&(count, occurrences)| (occurrences, std::cmp::Reverse(count)))
        .map(|(count, _)| count)
}
