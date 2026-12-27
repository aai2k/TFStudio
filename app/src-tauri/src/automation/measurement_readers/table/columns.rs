use std::collections::{HashMap, HashSet};

use super::headers::{Header, axis_heading};
use super::{Column, Scale, Unit};

fn monotonic(values: &[f64]) -> bool {
    if values.len() < 2 || values.iter().any(|v| !v.is_finite()) || values.first() == values.last()
    {
        return false;
    }
    let rising = values[0] < values[values.len() - 1];
    values.windows(2).all(|pair| {
        if rising {
            pair[0] <= pair[1]
        } else {
            pair[1] <= pair[0]
        }
    })
}

pub(super) fn primary_axis(names: &[String], values: &[Vec<f64>]) -> usize {
    if monotonic(&values[0]) {
        return 0;
    }
    names
        .iter()
        .take(values.len())
        .position(|name| re!(r"(?i)wavelength|lambda|λ|\benergy\b|wavenumber").is_match(name))
        .unwrap_or(0)
}

fn repeated_axis(values: &[f64], primary: &[f64]) -> bool {
    monotonic(values)
        && values.len() == primary.len()
        && values.iter().zip(primary).all(|(value, reference)| {
            reference.is_finite()
                && (value - reference).abs() <= 1e-9_f64.max(1e-7 * 1.0_f64.max(reference.abs()))
        })
}

pub(super) fn wavelength_unit(header: &Header, axis: usize, text: &str, values: &[f64]) -> Unit {
    // A title like "Filter 1550 nm" can mention a different unit from the axis.
    let unit = header.units.get(axis).map(String::as_str);
    let name = header
        .names
        .get(axis)
        .map(String::as_str)
        .filter(|name| axis_heading(name));
    [unit, name, Some(text)]
        .into_iter()
        .flatten()
        .find_map(declared_unit)
        .unwrap_or_else(|| guess_unit(values))
}

fn declared_unit(header: &str) -> Option<Unit> {
    if re!(r"(?i)\bcm-?1\b|1\s*/\s*cm|cm\^?-?1|wavenumber|cm⁻").is_match(header) {
        return Some(Unit::Cm1);
    }
    if re!(r"(?i)nanomet|\bnm\b").is_match(header) {
        return Some(Unit::Nm);
    }
    if re!(r"(?i)microm|micron|µm|μm|\bum\b").is_match(header) {
        return Some(Unit::Um);
    }
    if re!(r"(?i)\bev\b|photon\s*energy").is_match(header) {
        return Some(Unit::Ev);
    }
    None
}

fn guess_unit(values: &[f64]) -> Unit {
    let mut finite: Vec<_> = values
        .iter()
        .copied()
        .filter(|value| value.is_finite())
        .collect();
    if finite.is_empty() {
        return Unit::Unknown;
    }
    finite.sort_by(f64::total_cmp);
    if finite.get(finite.len() / 2).is_some_and(|&v| v < 60.0) {
        Unit::Um
    } else if finite.last().is_some_and(|&v| v > 30000.0) {
        Unit::Cm1
    } else {
        Unit::Nm
    }
}

struct Heading {
    index: usize,
    base: String,
    unit: String,
    sample: String,
    axis: usize,
}

pub(super) fn build(
    values: &[Vec<f64>],
    primary: usize,
    header: &Header,
    text: &str,
) -> Vec<Column> {
    let count = values.len();
    // ADAP tags these rows SE and writes tan Ψ and cos Δ under PSI and DELTA.
    let adap = re!(r"(?im)^\s*SE\s+PSI\s+DELTA\s*$").is_match(text)
        && re!(r"(?im)^\s*AOI[\t ]+\d").is_match(text);
    let axes: Vec<_> = (0..count)
        .filter(|&index| index == primary || repeated_axis(&values[index], &values[primary]))
        .collect();
    let mut headings = Vec::new();
    for index in 0..count {
        let after = axes.partition_point(|&axis| axis < index);
        if axes.get(after) == Some(&index) {
            continue;
        }
        let axis = after.checked_sub(1).map_or(primary, |i| axes[i]);
        let end = axes
            .iter()
            .copied()
            .find(|&next| next > axis)
            .unwrap_or(count);
        headings.push(heading(index, axis, end, header));
    }
    let mut counts = HashMap::new();
    for column in &headings {
        *counts.entry(column.base.as_str()).or_insert(0) += 1;
    }
    let mut seen = HashMap::new();
    let mut used = HashSet::new();
    headings
        .iter()
        .map(|column| {
            let index = seen.entry(column.base.as_str()).or_insert(0);
            *index += 1;
            let mut name = if counts[column.base.as_str()] == 1 {
                column.base.clone()
            } else if column.sample.is_empty() {
                format!("{} ({index})", column.base)
            } else {
                format!("{}: {}", column.sample, column.base)
            };
            if !used.insert(name.clone()) {
                name = format!("{name} ({index})");
                used.insert(name.clone());
            }
            classify(column, name, values, text, !header.names.is_empty(), adap)
        })
        .collect()
}

fn heading(index: usize, axis: usize, end: usize, header: &Header) -> Heading {
    let base = header
        .names
        .get(index)
        .filter(|name| !name.is_empty())
        .cloned()
        .unwrap_or_else(|| format!("Column {}", index + 1));
    let unit = header.units.get(index).cloned().unwrap_or_default();
    let sample = header
        .samples
        .iter()
        .take(end)
        .skip(axis)
        .rev()
        .find(|value| !value.is_empty())
        .cloned()
        .unwrap_or_default();
    Heading {
        index,
        base,
        unit,
        sample,
        axis,
    }
}

fn classify(
    heading: &Heading,
    name: String,
    values: &[Vec<f64>],
    header_text: &str,
    has_names: bool,
    adap: bool,
) -> Column {
    let base = &heading.base;
    let unit = &heading.unit;
    let y = &values[heading.index];
    let raw_counts = re!(r"(?i)^\[?counts?\]?$").is_match(unit.trim());
    let polarized = polarized_quantity(base);
    let quantity = if raw_counts {
        None
    } else {
        polarized
            .map(|(q, _)| q)
            .or_else(|| quantity(base, true))
            .or_else(|| quantity(unit, true))
            .or_else(|| quantity(header_text, false))
    };
    let declares_percent = base.contains('%')
        || if unit.is_empty() {
            header_text.contains('%')
        } else {
            unit.contains('%')
        };
    let absorbance = absorbance(base) || (!has_names && absorbance(header_text));
    let scale = if absorbance {
        Scale::Absorbance
    } else if !raw_counts
        && !matches!(quantity, Some("PSI" | "DEL"))
        && (declares_percent || y.iter().any(|&v| v.is_finite() && v > 1.5))
    {
        Scale::Percent
    } else {
        Scale::Fraction
    };
    Column {
        name,
        quantity,
        pol: polarized.map(|(_, pol)| pol),
        scale,
        raw_counts,
        cos_delta: if adap && quantity == Some("DEL") {
            Some(true)
        } else if re!(r"(?i)(?:\(\s*(?:deg|°)\s*\)|\[\s*(?:deg|°)\s*\])").is_match(base)
            || re!(r"(?i)^\s*\[?(?:deg|°)\]?\s*$").is_match(unit)
        {
            Some(false)
        } else {
            None
        },
        aoi: None,
        x: values[heading.axis].clone(),
        y: if adap && quantity == Some("PSI") {
            y.iter().map(|value| value.atan().to_degrees()).collect()
        } else {
            y.clone()
        },
        index: heading.index,
        base: base.clone(),
        unit: unit.clone(),
    }
}

fn polarized_quantity(name: &str) -> Option<(&'static str, &'static str)> {
    // The legacy expression uses lookahead. Keep its right boundary as a separate check.
    for hit in re!(r"(?:^|[\s,;])([RTA]) ?([sp])").captures_iter(name) {
        let rest = &name[hit.get(0)?.end()..];
        if rest.is_empty()
            || rest.starts_with([',', ';', '_', '%', '(', '['])
            || re!(r"^\s+(?:at\b|[%\[(])|^\s*$").is_match(rest)
        {
            let q = match &hit[1] {
                "R" => "R",
                "T" => "T",
                _ => "A",
            };
            return Some((q, if &hit[2] == "s" { "s" } else { "p" }));
        }
    }
    None
}

fn absorbance(text: &str) -> bool {
    re!(r"(?i)absorb|absorpt|\babs\b|optical\s*density|\bod\b").is_match(text)
}

fn quantity(text: &str, angular: bool) -> Option<&'static str> {
    let angular_rules = [
        ("PSI", re!(r"(?i)(?:^|[\s,;])(?:psi|ψ)(?:[\s,;\[(]|$)")),
        ("DEL", re!(r"(?i)(?:^|[\s,;])(?:delta|δ|Δ)(?:[\s,;\[(]|$)")),
    ];
    let optical_rules = [
        (
            "T",
            re!(r"(?i)transmit|transmiss|trans\b|%\s*t\b|\bt\s*%|\btau\b|\bt\s*\[|\bt\("),
        ),
        (
            "R",
            re!(r"(?i)reflect|refl\b|%\s*r\b|\br\s*%|\br\s*\[|\br\("),
        ),
        (
            "A",
            re!(
                r"(?i)absorb|absorpt|\babs\b|%\s*a\b|\ba\s*%|\ba\s*\[|\ba\(|optical\s*density|\bod\b"
            ),
        ),
        ("T", re!(r"(?i)(^|[\s,;])t([\s,;]|$)")),
        ("R", re!(r"(?i)(^|[\s,;])r([\s,;]|$)")),
        ("A", re!(r"(?i)(^|[\s,;])a([\s,;]|$)")),
    ];
    angular_rules
        .into_iter()
        .filter(|_| angular)
        .chain(optical_rules)
        .find(|(_, rule)| rule.is_match(text))
        .map(|(q, _)| q)
}
