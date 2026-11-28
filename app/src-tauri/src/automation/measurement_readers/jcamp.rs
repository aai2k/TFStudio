use std::collections::HashMap;

use super::{Scale, Unit};

mod asdf;

pub(super) struct Spectrum {
    pub(super) title: String,
    pub(super) unit: Unit,
    pub(super) quantity: Option<&'static str>,
    pub(super) scale: Scale,
    pub(super) aoi: Option<f64>,
    pub(super) pol: Option<&'static str>,
    pub(super) x: Vec<f64>,
    pub(super) y: Vec<f64>,
}

pub(super) fn is_jcamp(text: &str) -> bool {
    re!(r"(?i)##\s*(TITLE|JCAMP)").is_match(text)
}

pub(super) fn parse(text: &str) -> Option<Vec<Spectrum>> {
    let mut spectra = Vec::new();
    let mut context = Context::default();
    for record in records(text) {
        let data = match record.label.as_str() {
            "XYDATA" => context.xydata(&record.body)?,
            "XYPOINTS" | "PEAKTABLE" => context.xypoints(&record.body),
            label => {
                context.set(label, record.value);
                continue;
            }
        };
        if !data.0.is_empty() {
            spectra.push(context.spectrum(data));
        }
    }
    if spectra.is_empty() {
        return None;
    }
    restore_legacy_absorptance(&mut spectra);
    Some(spectra)
}

struct Record<'a> {
    label: String,
    value: &'a str,
    body: Vec<&'a str>,
}

fn records(text: &str) -> Vec<Record<'_>> {
    let mut records: Vec<Record<'_>> = Vec::new();
    for raw in text.split(['\r', '\n']) {
        let line = raw.split_once("$$").map_or(raw, |(body, _)| body);
        if let Some(hit) = re!(r"^\s*##\s*([^=]+?)\s*=(.*)$").captures(line) {
            let label = hit[1]
                .chars()
                .filter(|c| !c.is_whitespace() && !matches!(c, '-' | '_' | '/'))
                .collect::<String>()
                .to_uppercase();
            let value = hit.get(2).expect("record value").as_str().trim();
            records.push(Record {
                label,
                value,
                body: Vec::new(),
            });
        } else if !line.trim().is_empty()
            && let Some(record) = records.last_mut()
        {
            record.body.push(line);
        }
    }
    records
}

fn parse_float(text: &str) -> f64 {
    let number =
        re!(r"^[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?").find(text.trim_start());
    number
        .and_then(|v| v.as_str().parse().ok())
        .unwrap_or(f64::NAN)
}

#[derive(Default)]
struct Context<'a> {
    title: &'a str,
    xunits: &'a str,
    yunits: &'a str,
    xfactor: Option<f64>,
    yfactor: Option<f64>,
    grid: Grid,
    aoi: Option<f64>,
    pol: Option<&'static str>,
}

#[derive(Default)]
struct Grid {
    first: Option<f64>,
    last: Option<f64>,
    step: Option<f64>,
    count: Option<f64>,
}

impl<'a> Context<'a> {
    fn set(&mut self, label: &str, value: &'a str) {
        let number = || {
            let parsed = parse_float(value);
            parsed.is_finite().then_some(parsed)
        };
        match label {
            "TITLE" => {
                self.grid = Grid::default();
                self.aoi = None;
                self.pol = None;
                self.title = value;
            }
            "$TFSTUDIOAOIDEG" => {
                self.aoi = value
                    .parse()
                    .ok()
                    .filter(|angle| (0.0..90.0).contains(angle));
            }
            "$TFSTUDIOPOLARIZATION" => {
                self.pol = match value.to_ascii_lowercase().as_str() {
                    "avg" => Some("avg"),
                    "s" => Some("s"),
                    "p" => Some("p"),
                    _ => None,
                };
            }
            "XUNITS" => self.xunits = value,
            "YUNITS" => self.yunits = value,
            "XFACTOR" => self.xfactor = Some(number().unwrap_or(1.0)),
            "YFACTOR" => self.yfactor = Some(number().unwrap_or(1.0)),
            "FIRSTX" => self.grid.first = Some(number().unwrap_or(0.0)),
            "LASTX" => self.grid.last = Some(number().unwrap_or(0.0)),
            "DELTAX" => self.grid.step = number(),
            "NPOINTS" => self.grid.count = Some(number().unwrap_or(0.0).round()),
            _ => (),
        }
    }

    fn xydata(&self, body: &[&str]) -> Option<(Vec<f64>, Vec<f64>)> {
        let mut y = asdf::decode(body)?;
        let factor = self.yfactor.unwrap_or(1.0);
        y.iter_mut().for_each(|y| *y *= factor);
        let first = self.grid.first.unwrap_or(0.0);
        let count = self
            .grid
            .count
            .filter(|&v| v > 1.0)
            .unwrap_or(y.len() as f64);
        let span_step = self
            .grid
            .last
            .filter(|_| count > 1.0)
            .map(|last| (last - first) / (count - 1.0));
        let step = self.grid.step.or(span_step).unwrap_or(1.0);
        let x = (0..y.len()).map(|i| first + i as f64 * step).collect();
        Some((x, y))
    }

    fn xypoints(&self, body: &[&str]) -> (Vec<f64>, Vec<f64>) {
        let values: Vec<_> = body
            .iter()
            .flat_map(|line| line.split(|c: char| c == ',' || c == ';' || c.is_whitespace()))
            .map(parse_float)
            .filter(|value| value.is_finite())
            .collect();
        values
            .chunks_exact(2)
            .map(|pair| {
                (
                    pair[0] * self.xfactor.unwrap_or(1.0),
                    pair[1] * self.yfactor.unwrap_or(1.0),
                )
            })
            .unzip()
    }

    fn spectrum(&self, (x, y): (Vec<f64>, Vec<f64>)) -> Spectrum {
        let unit = axis_unit(self.xunits);
        let (quantity, absorbance) = ordinate_quantity(self.yunits);
        let percent = re!(r"(?i)%|PERCENT").is_match(self.yunits)
            || y.iter().any(|&value| value.is_finite() && value > 1.5);
        let scale = if absorbance {
            Scale::Absorbance
        } else if percent {
            Scale::Percent
        } else {
            Scale::Fraction
        };
        Spectrum {
            title: self.title.to_owned(),
            unit,
            quantity,
            scale,
            aoi: self.aoi,
            pol: self.pol,
            x,
            y,
        }
    }
}

fn axis_unit(unit: &str) -> Unit {
    if re!(r"(?i)NANOMET|^NM$").is_match(unit) {
        Unit::Nm
    } else if re!(r"(?i)1/CM|CM-1|PERCM|WAVENUM").is_match(unit) {
        Unit::Cm1
    } else if re!(r"(?i)MICROMET|MICRON|^UM$").is_match(unit) {
        Unit::Um
    } else {
        Unit::Unknown
    }
}

fn ordinate_quantity(unit: &str) -> (Option<&'static str>, bool) {
    if re!(r"(?i)TRANSMIT").is_match(unit) {
        (Some("T"), false)
    } else if re!(r"(?i)REFLECT").is_match(unit) {
        (Some("R"), false)
    } else if re!(r"(?i)ABSORPTANCE").is_match(unit) {
        (Some("A"), false)
    } else if re!(r"(?i)ABSORB|OPTICAL\s+DENSITY").is_match(unit) {
        (Some("A"), true)
    } else {
        (None, false)
    }
}

fn restore_legacy_absorptance(spectra: &mut [Spectrum]) {
    // Older TFStudio LINK exports called the A of a T/R/A triplet absorbance.
    let names = re!(r"(?i)^(.*\S)\s+([TRA])$");
    let mut siblings = HashMap::new();
    for spectrum in spectra.iter() {
        if let Some(hit) = names.captures(&spectrum.title) {
            let bits = match hit[2].to_ascii_uppercase().as_str() {
                "T" => 1,
                "R" => 2,
                _ => 0,
            };
            *siblings.entry(hit[1].to_lowercase()).or_insert(0) |= bits;
        }
    }
    for spectrum in spectra {
        if matches!(spectrum.scale, Scale::Absorbance)
            && let Some(hit) = names.captures(&spectrum.title)
            && hit[2].eq_ignore_ascii_case("A")
            && siblings.get(&hit[1].to_lowercase()) == Some(&3)
        {
            spectrum.scale = Scale::Fraction;
            spectrum.quantity = Some("A");
        }
    }
}
