use super::{CALL, Report, error};
use crate::automation::production::monitor::{quantity_name, side_name};
use serde_json::Value;
use std::fmt::Write;
use tf_monitor::Polarization;

const CRLF: &str = "\r\n";

impl Report<'_> {
    pub(super) fn contents(
        &self,
        chip: Option<usize>,
        layers: &[usize],
        step: usize,
    ) -> Result<String, Value> {
        if self.output.format == "res" {
            return self.res(chip, layers, step);
        }
        let mut text = match self.output.header {
            "conditions" => self.conditions(chip, layers, step),
            "layers" => self.layer_header(chip, layers, step)?,
            _ => String::new(),
        };
        let column = if self.output.percent {
            format!("%{}", self.quantity())
        } else {
            self.quantity().into()
        };
        let columns = if self.output.table {
            layers
        } else {
            &layers[step - 1..step]
        };
        if self.output.header != "none" {
            let mut names = vec!["Wavelength (nm)".to_owned()];
            if self.output.table {
                names.extend((1..=step).map(|step| format!("Step {step} {column}")));
            } else {
                names.push(column);
            }
            self.csv_row(&mut text, names);
        }
        let factor = if self.output.percent { 100.0 } else { 1.0 };
        for (i, &wavelength) in self.spectra.lambda.iter().enumerate() {
            let wavelength = format!("{wavelength:.12}");
            let x = wavelength
                .trim_end_matches('0')
                .trim_end_matches('.')
                .to_owned();
            let y = columns.iter().map(|&index| {
                let value = self.spectra.steps[index][i] * factor;
                if value.is_finite() {
                    format!("{:.*}", self.output.decimals, value)
                } else {
                    String::new()
                }
            });
            self.csv_row(&mut text, std::iter::once(x).chain(y).map(|s| self.mark(s)));
        }
        Ok(text)
    }

    fn quantity(&self) -> &'static str {
        quantity_name(self.setup.quantity)
    }

    fn mark(&self, value: String) -> String {
        if self.output.comma {
            value.replacen('.', ",", 1)
        } else {
            value
        }
    }

    fn csv_row(&self, text: &mut String, fields: impl IntoIterator<Item = String>) {
        let delimiter = self.output.delimiter;
        for (i, field) in fields.into_iter().enumerate() {
            if i != 0 {
                text.push_str(delimiter);
            }
            if field.contains(delimiter) || field.contains(['"', '\r', '\n']) {
                text.push('"');
                text.push_str(&field.replace('"', "\"\""));
                text.push('"');
            } else {
                text.push_str(&field);
            }
        }
        text.push_str(CRLF);
    }

    fn conditions(&self, chip: Option<usize>, layers: &[usize], step: usize) -> String {
        let n = layers.len();
        let total = self.run.active.len();
        let side = side_name(self.setup.side);
        let name = self.design.name();
        let name = if name.is_empty() { "design" } else { name };
        let (name, run) = match (chip, self.output.table) {
            (None, false) => (name.into(), format!("Step {step} of {n}, {side} coating")),
            (None, true) => (
                name.into(),
                format!("{n} {}, {side} coating", plural(n, "step", "steps")),
            ),
            (Some(chip), false) => (
                format!("{name}, witness chip {chip}"),
                format!(
                    "Step {step} of {n} on the chip, design layer {} of {total}",
                    layers[step - 1] + 1
                ),
            ),
            (Some(chip), true) => (
                format!("{name}, witness chip {chip}"),
                format!(
                    "{n} {} on the chip, {} of {total}",
                    plural(n, "step", "steps"),
                    list_layers(layers)
                ),
            ),
        };
        let pol = match self.setup.polarization {
            Polarization::Average => "average",
            Polarization::S => "s",
            Polarization::P => "p",
        };
        let angle = self.mark(self.setup.angle_deg.to_string());
        format!(
            "# {name}{CRLF}# {run}, AOI {angle} deg, front side{CRLF}# Polarization: {pol}{CRLF}"
        )
    }

    fn res(&self, chip: Option<usize>, layers: &[usize], step: usize) -> Result<String, Value> {
        let mut text = self.layer_header(chip, layers, step)?;
        let q = self.quantity();
        write!(text, " Wavelength      {q}a    {CRLF}").expect("writing to a String");
        for (&wavelength, &value) in self
            .spectra
            .lambda
            .iter()
            .zip(&self.spectra.steps[layers[step - 1]])
        {
            let value = value * 100.0;
            write!(text, "{wavelength:>10.4}    {value:.5}{CRLF}").expect("writing to a String");
        }
        Ok(text)
    }

    fn layer_header(
        &self,
        chip: Option<usize>,
        layers: &[usize],
        step: usize,
    ) -> Result<String, Value> {
        let n = layers.len();
        let total = self.run.active.len();
        let name = ascii(self.design.name());
        let version = env!("CARGO_PKG_VERSION");
        let folder = ascii(&self.folder.to_string_lossy());
        let folder = folder.trim_end_matches(['/', '\\']);
        let (folder, comment) = match (chip, self.output.table) {
            (None, _) => (folder.to_owned(), "No comment".into()),
            (Some(chip), true) => (
                folder.to_owned(),
                format!(
                    "Witness chip {chip}, {n} {} on the chip: {} of {total}",
                    plural(n, "layer", "layers"),
                    list_layers(layers)
                ),
            ),
            (Some(chip), false) => (
                format!("{folder}\\chip-{chip}"),
                format!(
                    "Witness chip {chip}, layer {step} of {n} on the chip: design layer {} of {total}",
                    layers[step - 1] + 1
                ),
            ),
        };
        let control = self.design.reference_wavelength_nm();
        let timestamp = timestamp();
        let mut text = [
            format!("TFStudio Process Deposition Report, version: {version}"),
            timestamp,
            format!("Output directory:  {folder}\\"),
            format!("Project:           {name}"),
            "**********************************************************".into(),
            String::new(),
            format!("Design: {name}"),
            format!("Comment: {comment}"),
            format!("The number of layers = {n}"),
            format!("Control wavelength   = {control} nm"),
            "Match angle          = 0 deg".into(),
            "Match medium         = 1.000000    ".into(),
            String::new(),
            "   #  Physical th. Optical th.    FWOT         QWOT   Abbr State Material".into(),
            String::new(),
        ]
        .join(CRLF);
        for (i, &index) in layers.iter().enumerate() {
            let layer = &self.run.active[index];
            let id = layer.material.as_str();
            let material = self
                .design
                .material(id)
                .map_err(|err| error(format!("{CALL}: {err}")))?;
            let index_n = material.nk(control).n;
            let thickness = if i < step { layer.thickness } else { 0.0 };
            let optical = index_n * thickness;
            let fwot = if control > 0.0 {
                optical / control
            } else {
                0.0
            };
            let qwot = 4.0 * fwot;
            let grade = if index_n > 1.7 { 'H' } else { 'L' };
            let short_id = ascii(id.split_once(':').map_or(id, |(_, id)| id));
            write!(text, "{:>4}{thickness:>11.3}{optical:>12.3}{fwot:>13.6}{qwot:>13.6}{grade:>4}{:>5}   {short_id}{CRLF}", i + 1, 'A').expect("writing to a String");
        }
        let from = self.setup.lambda_start_nm.round();
        let to = self.setup.lambda_end_nm.round();
        let points = self.spectra.lambda.len();
        let angle = self.setup.angle_deg;
        write!(text, "{CRLF}Target file: {from}-{to} {CRLF}Comment: No comment{CRLF}{CRLF}Spectral characteristics: {points} points{CRLF}{CRLF}Page # 1,  Angle of incidence = {angle:>5.2}{CRLF}").expect("writing to a String");
        Ok(text)
    }
}

fn ascii(text: &str) -> String {
    text.chars()
        .map(|c| if (' '..='~').contains(&c) { c } else { '?' })
        .collect()
}

fn plural<'a>(n: usize, singular: &'a str, plural: &'a str) -> &'a str {
    if n == 1 { singular } else { plural }
}

fn list_layers(layers: &[usize]) -> String {
    let numbers = layers
        .iter()
        .map(|index| (index + 1).to_string())
        .collect::<Vec<_>>()
        .join(", ");
    format!(
        "design {} {numbers}",
        plural(layers.len(), "layer", "layers")
    )
}

fn timestamp() -> String {
    chrono::Local::now()
        .format("%d.%m.%Y %-H:%M:%S")
        .to_string()
}
