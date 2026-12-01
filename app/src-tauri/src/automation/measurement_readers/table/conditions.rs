use super::headers::angle_label;
use super::{Column, number};

pub(super) fn polarization(lines: &[&str]) -> Option<&'static str> {
    lines.iter().find_map(|line| {
        let hit = re!(r"(?i)\bpolari[sz]ation\b\s*[:=]?\s*([a-z]+)").captures(line)?;
        match hit[1].to_ascii_lowercase().as_str() {
            "s" => Some("s"),
            "p" => Some("p"),
            "avg" | "ave" | "average" | "mean" | "unpolarised" | "unpolarized" | "natural"
            | "random" => Some("avg"),
            _ => None,
        }
    })
}

pub(super) fn side(lines: &[&str]) -> Option<&'static str> {
    lines.iter().find_map(|line| {
        let hit = re!(r"(?i)\b(front|back)[\s-]+side\b")
            .captures(line)
            .or_else(|| {
                re!(r"(?i)\b(?:incidence|measurement)\s+side\b\s*[:=]?\s*(front|back)\b")
                    .captures(line)
            })?;
        Some(if hit[1].eq_ignore_ascii_case("front") {
            "front"
        } else {
            "back"
        })
    })
}

pub(super) fn delta_convention(lines: &[&str]) -> Option<&'static str> {
    lines.iter().find_map(|line| {
        let hit = re!(r"(?i)^\s*#\s*Delta convention:\s*(azzam|reversed)\s*$").captures(line)?;
        Some(if hit[1].eq_ignore_ascii_case("azzam") {
            "azzam"
        } else {
            "reversed"
        })
    })
}

fn valid_angle(angle: f64) -> bool {
    (0.0..=90.0).contains(&angle)
}

fn header_angle(lines: &[&str], decimal: char) -> Option<f64> {
    lines.iter().find_map(|line| {
        let label = re!(r"(?i)\baoi\b|angle\s+of\s+incidence|incidence\s+angle").find(line)?;
        let text = re!(r"[-+]?[0-9]+(?:[.,][0-9]+)?").find(&line[label.end()..])?;
        let angle = number(text.as_str(), decimal);
        valid_angle(angle).then_some(angle)
    })
}

fn column_angle(column: &Column, decimal: char) -> Option<f64> {
    let hit = re!(r"@\s*([-+]?[0-9]+(?:[.,][0-9]+)?)\s*°").captures(&column.name)?;
    let angle = number(&hit[1], decimal);
    valid_angle(angle).then_some(angle)
}

fn near(values: &[f64], value: f64) -> Option<usize> {
    values.iter().position(|v| (value - v).abs() <= 1e-7)
}

fn distinct(values: &[f64], acceptable: impl Fn(f64) -> bool) -> Vec<f64> {
    let mut found = Vec::new();
    for &value in values {
        if acceptable(value) && near(&found, value).is_none() {
            found.push(value);
        }
    }
    found
}

pub(super) fn apply(
    columns: Vec<Column>,
    lines: &[&str],
    named_angles: &[Option<f64>],
    decimal: char,
) -> (Vec<Column>, Option<f64>) {
    let aoi_index = columns.iter().position(|c| {
        re!(r"(?i)^(?:aoi\b|angle\s+of\s+incidence\b|incidence\s+angle\b)")
            .is_match(format!("{} {}", c.base, c.unit).trim())
    });
    let roi_index = columns.iter().position(|c| {
        re!(r"(?i)^roi(?:[\s_-]?(?:idx|index|id|no|number|#))?$").is_match(c.base.trim())
    });
    let declared = header_angle(lines, decimal);
    let aoi = aoi_index.map(|i| &columns[i].y[..]).unwrap_or(&[]);
    let roi = roi_index.map(|i| &columns[i].y[..]).unwrap_or(&[]);
    let angles = distinct(aoi, valid_angle);
    let regions = distinct(roi, f64::is_finite);
    let file_angle = angles.first().copied().or(declared);
    let groups = if angles.len() > 1 || regions.len() > 1 {
        groups(aoi, roi, &angles, &regions)
    } else {
        Vec::new()
    };
    let mut spectra = Vec::new();
    for (i, mut column) in columns.into_iter().enumerate() {
        if Some(i) == aoi_index || Some(i) == roi_index {
            continue;
        }
        if angles.len() <= 1 && regions.len() <= 1 {
            column.aoi = file_angle;
            spectra.push(column);
        } else {
            spectra.extend(
                groups
                    .iter()
                    .map(|group| group.column(&column, &angles, &regions, file_angle)),
            );
        }
    }
    for column in &mut spectra {
        column.aoi = named_angles
            .get(column.index)
            .copied()
            .flatten()
            .or_else(|| column_angle(column, decimal))
            .or(column.aoi);
    }
    let stated: Vec<_> = spectra.iter().filter_map(|column| column.aoi).collect();
    let stated = distinct(&stated, valid_angle);
    let angles = if !stated.is_empty() {
        stated
    } else if angles.is_empty() {
        file_angle.into_iter().collect()
    } else {
        angles
    };
    let angle = if let [angle] = angles.as_slice() {
        Some(*angle)
    } else {
        None
    };
    (spectra, angle)
}

struct Group {
    aoi: Option<usize>,
    roi: Option<usize>,
    rows: Vec<usize>,
}

impl Group {
    fn column(
        &self,
        original: &Column,
        angles: &[f64],
        regions: &[f64],
        file_angle: Option<f64>,
    ) -> Column {
        let mut column = original.clone();
        if angles.len() > 1
            && let Some(index) = self.aoi
        {
            column
                .name
                .push_str(&format!(" @{}°", angle_label(angles[index])));
        }
        if regions.len() > 1
            && let Some(index) = self.roi
        {
            column.name.push_str(&format!(" (ROI {})", regions[index]));
        }
        column.x = self.rows.iter().map(|&row| original.x[row]).collect();
        column.y = self.rows.iter().map(|&row| original.y[row]).collect();
        column.aoi = self.aoi.map(|index| angles[index]).or(file_angle);
        column
    }
}

fn groups(aoi: &[f64], roi: &[f64], angles: &[f64], regions: &[f64]) -> Vec<Group> {
    let count = aoi.len().max(roi.len());
    let mut positions = std::collections::HashMap::new();
    let mut groups: Vec<Group> = Vec::new();
    for row in 0..count {
        let angle = aoi.get(row).and_then(|&value| near(angles, value));
        let region = roi.get(row).and_then(|&value| near(regions, value));
        if (angle.is_none() && !angles.is_empty()) || (region.is_none() && !regions.is_empty()) {
            continue;
        }
        let index = *positions.entry((angle, region)).or_insert_with(|| {
            let index = groups.len();
            groups.push(Group {
                aoi: angle,
                roi: region,
                rows: Vec::new(),
            });
            index
        });
        groups[index].rows.push(row);
    }
    groups
}
