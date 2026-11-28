use std::collections::HashSet;

use tf_design::Design;
use tf_materials::Library;

use super::super::{MicRow, ParseResult, mic::pick_rows};
use super::{WL_DIGITS, fixed, formatted, wrapped};

const INDEX_DIGITS: usize = 6;
const LABEL_LENGTH: usize = 6;

struct Entry {
    material_id: String,
    real_only: bool,
    label: String,
    rows: Vec<MicRow>,
}

pub(super) struct Catalog<'a> {
    design: &'a Design,
    wavelengths: &'a [f64],
    entries: Vec<Entry>,
    labels: HashSet<String>,
    pub(super) warnings: Vec<String>,
}

impl<'a> Catalog<'a> {
    pub(super) fn new(design: &'a Design, wavelengths: &'a [f64]) -> Self {
        Self {
            design,
            wavelengths,
            entries: Vec::new(),
            labels: HashSet::new(),
            warnings: Vec::new(),
        }
    }

    pub(super) fn reference(&mut self, id: &str, medium: Option<&str>) -> ParseResult<String> {
        let id = canonical_id(id);
        let material = self.design.material(&id).map_err(|err| err.to_string())?;
        let name = if material.name().is_empty() {
            &id
        } else {
            material.name()
        };
        let mut rows: Vec<_> = self
            .wavelengths
            .iter()
            .filter_map(|&wavelength| {
                let nk = material.nk(wavelength);
                let k = if nk.k.is_finite() { nk.k.abs() } else { 0.0 };
                nk.n.is_finite().then_some([wavelength, nk.n, k])
            })
            .collect();
        let Some(&[_, first_n, first_k]) = rows.first() else {
            return Err(format!(
                "{name} has no index at any of the analysis wavelengths."
            ));
        };
        let mut real_only = false;
        if let Some(role) = medium
            && absorbs(&rows)
        {
            real_only = true;
            self.warnings.push(format!(
                "{name} absorbs, but CODE V takes no k for the {role}. Only its n is written."
            ));
            for row in &mut rows {
                row[2] = 0.0;
            }
        }
        let n = fixed(first_n, INDEX_DIGITS);
        let k = if real_only {
            "0".to_owned()
        } else {
            fixed(first_k, INDEX_DIGITS)
        };
        if rows
            .iter()
            .all(|row| fixed(row[1], INDEX_DIGITS) == n && fixed(row[2], INDEX_DIGITS) == k)
        {
            return Ok(if k == "0" { n } else { format!("{n} {k}") });
        }
        if let Some(entry) = self
            .entries
            .iter()
            .find(|entry| entry.material_id == id && entry.real_only == real_only)
        {
            return Ok(format!("'{}'", entry.label));
        }
        let picked = pick_rows(&rows);
        if picked.len() < rows.len() {
            self.warnings.push(format!("{name}: {} wavelengths cut to {} for its MIC entry, as CODE V takes at most 21. Points were added where CODE V's interpolation missed the material most, until it matched every wavelength to the 6 decimals written or 21 were kept.", rows.len(), picked.len()));
        }
        let label = self.label(name);
        let quoted = format!("'{label}'");
        self.entries.push(Entry {
            material_id: id,
            real_only,
            label,
            rows: picked,
        });
        Ok(quoted)
    }

    fn label(&mut self, name: &str) -> String {
        let plain = without_parentheses(name);
        let base: String = plain
            .chars()
            .filter(char::is_ascii_alphanumeric)
            .take(LABEL_LENGTH)
            .collect();
        let base = if base.is_empty() { "M" } else { &base };
        if self.labels.insert(base.to_ascii_uppercase()) {
            return base.to_owned();
        }
        (2..)
            .map(|i| {
                let suffix = i.to_string();
                format!(
                    "{}{suffix}",
                    &base[..base.len().min(LABEL_LENGTH.saturating_sub(suffix.len()))]
                )
            })
            .find(|label| self.labels.insert(label.to_ascii_uppercase()))
            .unwrap_or_else(|| base.to_owned())
    }

    pub(super) fn write(&self, lines: &mut Vec<String>) {
        if self.entries.is_empty() {
            return;
        }
        lines.push("MIC".to_owned());
        let mut last = Vec::new();
        for entry in &self.entries {
            let wavelengths = formatted(entry.rows.iter().map(|row| row[0]), WL_DIGITS);
            if wavelengths != last {
                last = wavelengths.clone();
                wrapped(lines, "  MWL", wavelengths);
            }
            wrapped(
                lines,
                &format!("  '{}'", entry.label),
                formatted(entry.rows.iter().map(|row| row[1]), INDEX_DIGITS),
            );
            if absorbs(&entry.rows) {
                wrapped(
                    lines,
                    &format!("  EXT '{}'", entry.label),
                    formatted(entry.rows.iter().map(|row| row[2]), INDEX_DIGITS),
                );
            }
        }
        lines.push("END".to_owned());
    }
}

fn canonical_id(id: &str) -> String {
    if !id.contains(':') && Library::builtin().get(id).is_some() {
        format!("builtin:{id}")
    } else {
        id.to_owned()
    }
}

fn absorbs(rows: &[MicRow]) -> bool {
    rows.iter().any(|row| fixed(row[2], INDEX_DIGITS) != "0")
}

fn without_parentheses(mut text: &str) -> String {
    let mut plain = String::new();
    while let Some((before, left)) = text.split_once('(') {
        let Some((_, after)) = left.split_once(')') else {
            break;
        };
        plain.push_str(before);
        text = after;
    }
    plain.push_str(text);
    plain
}
