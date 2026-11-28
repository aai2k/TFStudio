mod files;
mod format;

use super::monitor::{RUN_OPTIONS, process_settings};
use super::{CallResult, bad_value, check_options, choice, error, number};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use tf_design::Design;
use tf_monitor::{Run, Setup, StepSpectra, deposition_run, step_spectra};

const CALL: &str = "exportProcess";
const OUTPUT_OPTIONS: &[&str] = &[
    "format",
    "files",
    "header",
    "delimiter",
    "scale",
    "decimals",
    "decimalMark",
];

struct Output<'a> {
    format: &'a str,
    table: bool,
    header: &'a str,
    delimiter: &'a str,
    percent: bool,
    decimals: usize,
    comma: bool,
}

impl<'a> Output<'a> {
    fn parse(options: &'a Value) -> Result<Self, Value> {
        let format = choice(CALL, options, "format", "res", &["res", "csv", "txt"])?;
        let table = choice(CALL, options, "files", "step", &["step", "table"])? == "table"
            && format != "res";
        let header = choice(
            CALL,
            options,
            "header",
            "layers",
            &["layers", "conditions", "none"],
        )?;
        let delimiter = options
            .get("delimiter")
            .map_or(Some(","), Value::as_str)
            .filter(|d| [",", ";", "\t", " "].contains(d))
            .ok_or_else(|| {
                bad_value(
                    CALL,
                    "delimiter",
                    "',', ';', a tab or a space",
                    &options["delimiter"],
                )
            })?;
        let percent =
            choice(CALL, options, "scale", "percent", &["percent", "fraction"])? == "percent";
        let decimals = number(
            (CALL, options),
            "decimals",
            5.0,
            "a whole number of decimals from 0 to 12",
            |n| (0.0..=12.0).contains(&n) && n.fract() == 0.0,
        )? as usize;
        let comma = choice(CALL, options, "decimalMark", ".", &[".", ","])? == ",";
        if comma && delimiter == "," {
            return Err(error(
                "exportProcess: a decimal comma takes a delimiter other than a comma, as the window offers: ';', a tab or a space",
            ));
        }
        Ok(Self {
            format,
            table,
            header,
            delimiter,
            percent,
            decimals,
            comma,
        })
    }
}

pub(super) fn export_process(design: &Design, folder: &Value, options: &Value) -> CallResult {
    let known: Vec<_> = RUN_OPTIONS.iter().chain(OUTPUT_OPTIONS).copied().collect();
    check_options(CALL, options, &known)?;
    let folder = folder
        .as_str()
        .filter(|p| !p.is_empty())
        .ok_or_else(|| bad_value(CALL, "folder", "the path of a folder", folder))?;
    let folder = files::absolute(Path::new(folder)).map_err(io_error)?;
    let output = Output::parse(options)?;
    let setup = process_settings(CALL, design, options)?;
    if !folder.is_dir() {
        return Err(error(format!(
            "{CALL}: {} is not a folder that is there",
            folder.display()
        )));
    }
    let run = deposition_run(design, &setup);
    if run.active.is_empty() {
        let side = super::monitor::side_name(setup.side);
        return Err(
            json!({ "code": "emptySide", "message": format!("{CALL}: the {side} has no layers to deposit"), "fields": { "call": CALL, "side": side } }),
        );
    }
    let spectra = step_spectra(design, &setup).map_err(|err| error(format!("{CALL}: {err}")))?;
    let report = Report {
        design,
        folder: &folder,
        setup: &setup,
        run: &run,
        spectra: &spectra,
        output,
    };
    files::write(&folder, &report.documents()?)
        .map_err(io_error)
        .map(|paths| json!(paths))
}

fn io_error(err: std::io::Error) -> Value {
    error(format!("{CALL}: {err}"))
}

struct Document {
    path: PathBuf,
    contents: String,
}

struct Report<'a> {
    design: &'a Design,
    folder: &'a Path,
    setup: &'a Setup,
    run: &'a Run,
    spectra: &'a StepSpectra,
    output: Output<'a>,
}

impl Report<'_> {
    fn documents(&self) -> Result<Vec<Document>, Value> {
        let mut documents = Vec::new();
        if let Some(chips) = &self.run.chips {
            for (chip, layers) in chips {
                self.chip_documents(Some(*chip), layers, &mut documents)?;
            }
        } else {
            let layers: Vec<_> = (0..self.run.active.len()).collect();
            self.chip_documents(None, &layers, &mut documents)?;
        }
        Ok(documents)
    }

    fn chip_documents(
        &self,
        chip: Option<usize>,
        layers: &[usize],
        documents: &mut Vec<Document>,
    ) -> Result<(), Value> {
        if self.output.table {
            let name = files::file_base(self.design.name());
            let suffix = chip.map_or_else(String::new, |chip| format!("_chip-{chip}"));
            let contents = self.contents(chip, layers, layers.len())?;
            documents.push(Document {
                path: format!("{name}{suffix}.{}", self.output.format).into(),
                contents,
            });
        } else {
            for step in 1..=layers.len() {
                let mut path = chip.map_or_else(PathBuf::new, |chip| format!("chip-{chip}").into());
                path.push(format!("{step:02}.{}", self.output.format));
                let contents = self.contents(chip, layers, step)?;
                documents.push(Document { path, contents });
            }
        }
        Ok(())
    }
}
