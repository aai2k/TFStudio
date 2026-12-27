use std::fs;
use std::path::Path;

use serde_json::{Map, Value, json};

use crate::host::text::decode_text;

use super::design::{bad_value, options};
use super::{CallResult, error};

// Compile each expression once, including those used on every row of a file.
macro_rules! re {
    ($pattern:literal) => {{
        static RE: std::sync::LazyLock<regex::Regex> =
            std::sync::LazyLock::new(|| regex::Regex::new($pattern).expect("reader pattern"));
        &*RE
    }};
}

mod jcamp;
mod table;
pub(super) use table::Table;

pub(super) fn parse_table(text: &str) -> Option<Table> {
    table::parse(text)
}

const SPECTRUM: &str = "readSpectrumFile";
const ELLIPSOMETRY: &str = "readEllipsometryFile";
const DIFFERENCE: &str = "measuredDifference";
const READ_OPTIONS: &[&str] = &["angle", "pol", "quantity", "scale", "xUnit"];
const ELLIPSOMETRY_OPTIONS: &[&str] = &["angle", "side", "deltaConvention", "xUnit", "quantities"];

pub(super) fn call(name: &str, args: &[Value]) -> CallResult {
    let path = args
        .first()
        .and_then(Value::as_str)
        .filter(|path| !path.is_empty())
        .ok_or_else(|| invalid_path(name, args.first()))?;
    match name {
        SPECTRUM => read_spectrum(name, path, &options(args.get(1), name, READ_OPTIONS)?),
        ELLIPSOMETRY => read_ellipsometry(path, &options(args.get(1), name, ELLIPSOMETRY_OPTIONS)?),
        _ => Err(error(format!("Unknown measurement reader '{name}'"))),
    }
}

fn invalid_path(call: &str, present: Option<&Value>) -> Value {
    let takes = "the path of a file";
    present.map_or_else(
        || {
            json!({"code":"badValue", "fields":{"call":call,"option":"filePath","takes":takes},
        "message":format!("{call}: filePath is {takes}, not undefined")})
        },
        |value| bad_value(call, "filePath", takes, value),
    )
}

pub(super) fn spectrum_for_difference(path: &str, fields: &Map<String, Value>) -> CallResult {
    let read = read_spectrum(DIFFERENCE, path, fields)?;
    let curves = read["curves"].as_array().expect("spectrum curves");
    let names = || {
        curves
            .iter()
            .filter_map(|curve| curve["name"].as_str())
            .collect::<Vec<_>>()
            .join(", ")
    };
    let Some(pick) = fields.get("curve") else {
        return if let [curve] = curves.as_slice() {
            Ok(curve.clone())
        } else {
            Err(error(format!(
                "{DIFFERENCE}: {path} holds {} curves ({}); curve names the one to compare, by its name or its number from 0",
                curves.len(),
                names()
            )))
        };
    };
    let chosen = if let Some(name) = pick.as_str() {
        curves
            .iter()
            .find(|curve| curve["name"].as_str() == Some(name))
    } else {
        pick.as_f64()
            .filter(|value| *value >= 0.0 && value.fract() == 0.0)
            .and_then(|index| curves.get(index as usize))
    };
    chosen.cloned().ok_or_else(|| {
        bad_value(
            DIFFERENCE,
            "curve",
            &format!(
                "the name or the number from 0 of one of the file's curves: {}",
                names()
            ),
            pick,
        )
    })
}

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Unit {
    Nm,
    Um,
    Cm1,
    Ev,
    Unknown,
}

impl Unit {
    pub(super) fn name(self) -> &'static str {
        match self {
            Self::Nm => "nm",
            Self::Um => "um",
            Self::Cm1 => "cm-1",
            Self::Ev => "eV",
            Self::Unknown => "unknown",
        }
    }

    fn or_nm(self) -> Self {
        if self == Self::Unknown {
            Self::Nm
        } else {
            self
        }
    }

    fn nm(self, value: f64) -> f64 {
        match self {
            Self::Nm | Self::Unknown => value,
            Self::Um => value * 1000.0,
            Self::Cm1 if value > 0.0 => 1e7 / value,
            Self::Ev if value > 0.0 => 1239.841984 / value,
            Self::Cm1 | Self::Ev => f64::NAN,
        }
    }
}

#[derive(Clone, Copy)]
enum Scale {
    Fraction,
    Percent,
    Absorbance,
}

fn allowed<'a>(
    call: &str,
    fields: &'a Map<String, Value>,
    key: &str,
    values: &[&str],
    takes: &str,
) -> Result<Option<&'a str>, Value> {
    fields
        .get(key)
        .map(|field| {
            field
                .as_str()
                .filter(|value| values.contains(value))
                .ok_or_else(|| bad_value(call, key, takes, field))
        })
        .transpose()
}

fn angle(call: &str, fields: &Map<String, Value>) -> Result<Option<f64>, Value> {
    fields
        .get("angle")
        .map(|field| {
            field
                .as_f64()
                .filter(|value| (0.0..90.0).contains(value))
                .ok_or_else(|| {
                    bad_value(
                        call,
                        "angle",
                        "an angle of incidence in degrees, 0 <= angle < 90",
                        field,
                    )
                })
        })
        .transpose()
}

fn unit(call: &str, fields: &Map<String, Value>) -> Result<Option<Unit>, Value> {
    Ok(allowed(
        call,
        fields,
        "xUnit",
        &["nm", "um", "cm-1", "eV"],
        "'nm', 'um', 'cm-1' or 'eV'",
    )?
    .map(|s| match s {
        "um" => Unit::Um,
        "cm-1" => Unit::Cm1,
        "eV" => Unit::Ev,
        _ => Unit::Nm,
    }))
}

fn read_text(call: &str, path: &str) -> Result<String, Value> {
    fs::read(path)
        .map(|bytes| decode_text(&bytes))
        .map_err(|err| error(format!("{call}: {path}: {err}")))
}

fn file_name(path: &str) -> &str {
    Path::new(path)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or_default()
}

fn stem(file: &str) -> &str {
    file.rsplit_once('.')
        .filter(|(_, ext)| !ext.is_empty())
        .map_or(file, |(base, _)| base)
}

fn tabular_name(file: &str, column: &table::Column, count: usize) -> String {
    let base = stem(file);
    if count > 1 {
        format!("{base}: {}", column.name)
    } else if base.is_empty() {
        "Measured".to_owned()
    } else {
        base.to_owned()
    }
}

struct RawSamples<'a> {
    x: &'a [f64],
    y: &'a [f64],
    unit: Unit,
    scale: Scale,
}

impl RawSamples<'_> {
    fn normalized(&self) -> (Vec<f64>, Vec<f64>) {
        let mut pairs: Vec<_> = self
            .x
            .iter()
            .zip(self.y)
            .filter_map(|(&x, &y)| {
                let x = self.unit.nm(x);
                (x.is_finite() && y.is_finite()).then(|| {
                    (
                        x,
                        match self.scale {
                            Scale::Fraction => y,
                            Scale::Percent => y / 100.0,
                            Scale::Absorbance => 10.0_f64.powf(-y),
                        },
                    )
                })
            })
            .collect();
        pairs.sort_by(|a, b| a.0.partial_cmp(&b.0).expect("finite wavelengths"));
        pairs.into_iter().unzip()
    }
}

fn is_angular(quantity: &str) -> bool {
    matches!(quantity, "PSI" | "DEL")
}

fn read_ellipsometry(path: &str, fields: &Map<String, Value>) -> CallResult {
    let aoi = angle(ELLIPSOMETRY, fields)?;
    let side = allowed(
        ELLIPSOMETRY,
        fields,
        "side",
        &["front", "back"],
        "'front' or 'back'",
    )?;
    let convention = allowed(
        ELLIPSOMETRY,
        fields,
        "deltaConvention",
        &["azzam", "reversed"],
        "'azzam' or 'reversed'",
    )?;
    let x_unit = unit(ELLIPSOMETRY, fields)?;
    let text = read_text(ELLIPSOMETRY, path)?;
    let table = table::parse(&text).ok_or_else(|| {
        if text.split(['\r', '\n']).any(table::angle_only) {
            return error(format!(
                "{ELLIPSOMETRY}: {path} contains angle-only ellipsometry with no wavelength column"
            ));
        }
        error(format!(
            "{ELLIPSOMETRY}: {path} holds no table of numbers Measured Ellipsometry's import reads"
        ))
    })?;
    let overrides = column_types(fields, table.columns.len())?;
    let kinds = ellipsometry_types(&table.columns);
    let file = file_name(path);
    let x_unit = x_unit.unwrap_or_else(|| table.unit.or_nm());
    let aoi = aoi.or(table.aoi).unwrap_or(70.0);
    let side = side.or(table.side).unwrap_or("front");
    let convention = convention.or(table.delta_convention).unwrap_or("azzam");
    let curves: Vec<_> = table.columns.iter().zip(kinds).enumerate().filter_map(|(i, (column, kind))| {
        let kind = overrides.get(i).and_then(Value::as_str).or(kind)?;
        let (x, y) = RawSamples { x: &column.x, y: &column.y, unit: x_unit, scale: Scale::Fraction }.normalized();
        if x.is_empty() { return None; }
        let delta = kind == "DEL";
        let cos_delta = delta && column.cos_delta.unwrap_or_else(|| {
            y.iter().all(|&v| (-1.0..=1.0).contains(&v)) && y.iter().any(|&v| v < 0.0)
        });
        Some(json!({"name":tabular_name(file, column, table.columns.len()), "quantity":kind, "angle":column.aoi.unwrap_or(aoi),
            "side":side, "deltaConvention":delta.then_some(convention), "cosDelta":cos_delta, "wavelength":x, "values":y}))
    }).collect();
    Ok(
        json!({"fileName":file, "xUnit":x_unit.name(), "skippedRows":table.skipped, "curves":curves}),
    )
}

fn column_types(fields: &Map<String, Value>, count: usize) -> Result<&[Value], Value> {
    let Some(value) = fields.get("quantities") else {
        return Ok(&[]);
    };
    value
        .as_array()
        .filter(|types| {
            types.len() == count
                && types
                    .iter()
                    .all(|value| value.is_null() || value.as_str().is_some_and(is_angular))
        })
        .map(Vec::as_slice)
        .ok_or_else(|| {
            bad_value(
                ELLIPSOMETRY,
                "quantities",
                &format!(
                    "a list of one type per column of the file ({count}), each 'PSI', 'DEL' or null"
                ),
                value,
            )
        })
}

fn ellipsometry_types(columns: &[table::Column]) -> Vec<Option<&'static str>> {
    let kinds: Vec<_> = columns
        .iter()
        .map(|col| col.quantity.filter(|kind| is_angular(kind)))
        .collect();
    let [first, second] = columns else {
        return kinds;
    };
    if kinds.iter().any(Option::is_some) {
        return kinds;
    }
    let outside_psi = |col: &table::Column| {
        col.y
            .iter()
            .any(|&y| y.is_finite() && !(0.0..=90.0).contains(&y))
    };
    if outside_psi(first) && !outside_psi(second) {
        vec![Some("DEL"), Some("PSI")]
    } else {
        vec![Some("PSI"), Some("DEL")]
    }
}

struct SpectrumOptions<'a> {
    aoi: Option<f64>,
    pol: Option<&'a str>,
    quantity: Option<&'a str>,
    scale: Option<Scale>,
    unit: Option<Unit>,
}

impl<'a> SpectrumOptions<'a> {
    fn read(call: &str, fields: &'a Map<String, Value>) -> Result<Self, Value> {
        Ok(Self {
            aoi: angle(call, fields)?,
            pol: allowed(call, fields, "pol", &["avg", "s", "p"], "'avg', 's' or 'p'")?,
            quantity: allowed(
                call,
                fields,
                "quantity",
                &["T", "R", "A"],
                "'T', 'R' or 'A'",
            )?,
            scale: allowed(
                call,
                fields,
                "scale",
                &["fraction", "percent", "absorbance"],
                "'fraction', 'percent' or 'absorbance'",
            )?
            .map(|s| match s {
                "percent" => Scale::Percent,
                "absorbance" => Scale::Absorbance,
                _ => Scale::Fraction,
            }),
            unit: unit(call, fields)?,
        })
    }
}

fn read_spectrum(call: &str, path: &str, fields: &Map<String, Value>) -> CallResult {
    let given = SpectrumOptions::read(call, fields)?;
    let text = read_text(call, path)?;
    let file = file_name(path);
    let unavailable = || {
        error(format!(
            "{call}: {path} holds no spectrum Measured Spectra's import reads: neither a JCAMP-DX file nor a table of numbers"
        ))
    };
    if jcamp::is_jcamp(&text) {
        let spectra = jcamp::parse(&text).ok_or_else(unavailable)?;
        let jcamp_fields: &[&str] = if call == DIFFERENCE {
            &[
                "angle",
                "pol",
                "curve",
                "grid",
                "step",
                "thinEvery",
                "from",
                "to",
                "db",
                "levelFree",
            ]
        } else {
            &["angle", "pol"]
        };
        options(Some(&Value::Object(fields.clone())), call, jcamp_fields)?;
        let curves = jcamp_curves(spectra, file, &given);
        return Ok(
            json!({"format":"jcamp", "fileName":file, "xUnit":null, "skippedRows":0, "curves":curves}),
        );
    }
    let table = table::parse(&text).ok_or_else(unavailable)?;
    let unit = given.unit.unwrap_or_else(|| table.unit.or_nm());
    let curves = spectrum_columns(&table, file, &given, unit);
    if curves.is_empty() && table.columns.iter().any(|column| column.raw_counts) {
        return Err(error(format!(
            "{call}: {path} contains detector counts. Import a calibrated spectrum."
        )));
    }
    Ok(
        json!({"format":"table", "fileName":file, "xUnit":unit.name(), "skippedRows":table.skipped, "curves":curves}),
    )
}

fn spectrum_columns(
    table: &table::Table,
    file: &str,
    given: &SpectrumOptions,
    unit: Unit,
) -> Vec<Value> {
    let aoi = given.aoi.or(table.aoi).unwrap_or(0.0);
    let pol = table.pol.or(given.pol).unwrap_or("avg");
    table
        .columns
        .iter()
        .filter(|column| !column.raw_counts)
        .map(|column| {
            let quantity = given.quantity.or(column.quantity).unwrap_or("T");
            let pol = column
                .pol
                .unwrap_or(if quantity == "A" { "avg" } else { pol });
            let name = tabular_name(file, column, table.columns.len());
            spectrum_curve(
                name,
                quantity,
                (column.aoi.unwrap_or(aoi), pol),
                RawSamples {
                    x: &column.x,
                    y: &column.y,
                    unit,
                    scale: given.scale.unwrap_or(column.scale),
                },
            )
        })
        .collect()
}

fn jcamp_curves(spectra: Vec<jcamp::Spectrum>, file: &str, given: &SpectrumOptions) -> Vec<Value> {
    let multiple = spectra.len() > 1;
    spectra
        .into_iter()
        .enumerate()
        .map(|(i, item)| {
            let name = if !item.title.is_empty() && item.title != "JCAMP-DX" {
                item.title
            } else if multiple {
                format!("{} {}", stem(file), i + 1)
            } else {
                stem(file).to_owned()
            };
            let quantity = item.quantity.unwrap_or("T");
            let fallback_pol = if quantity == "A" {
                "avg"
            } else {
                given.pol.unwrap_or("avg")
            };
            spectrum_curve(
                name,
                quantity,
                (
                    item.aoi.or(given.aoi).unwrap_or(0.0),
                    item.pol.unwrap_or(fallback_pol),
                ),
                RawSamples {
                    x: &item.x,
                    y: &item.y,
                    unit: item.unit,
                    scale: item.scale,
                },
            )
        })
        .collect()
}

fn spectrum_curve(
    name: String,
    quantity: &str,
    (aoi, pol): (f64, &str),
    mut samples: RawSamples<'_>,
) -> Value {
    if is_angular(quantity) {
        samples.scale = Scale::Fraction;
    }
    let (x, y) = samples.normalized();
    let quantity = if matches!(samples.scale, Scale::Absorbance) && !x.is_empty() {
        "T"
    } else {
        quantity
    };
    json!({"name":if name.is_empty() { "Measured" } else { &name }, "quantity":quantity, "angle":aoi, "pol":pol, "wavelength":x, "values":y})
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wavelength_unit_prefers_the_axis_over_the_rest_of_the_header() {
        for (header, unit) in [
            ("# Filter 1550 nm\nWavelength (µm),Sample %T", "um"),
            ("Wavelength (µm),Sample 1550 nm %T", "um"),
            ("# Filter 1550 nm\nWave,Sample\n[µm],[%]", "um"),
            ("# Filter 1550 nm\n[µm],%R", "um"),
            ("# Wavelength unit: nm\nWave,Sample", "nm"),
            ("# Wavelength unit: nm\n# Sample: 1.55 µm, run 3", "nm"),
        ] {
            let csv = format!("{header}\n1.549,18\n1.55,86\n1.551,21");
            let table = parse_table(&csv).expect("spectrum table");
            assert_eq!(table.unit.name(), unit, "{header}");
        }
    }

    #[test]
    fn column_headings_take_precedence_over_a_trailing_sample_comment() {
        let empty = Map::new();
        let opts = SpectrumOptions::read(SPECTRUM, &empty).expect("empty options");
        let check = |csv: &str, quantity: &str| {
            let table = parse_table(csv).expect("spectrum table");
            let curves = spectrum_columns(&table, "scan.csv", &opts, table.unit);
            assert_eq!(curves[0]["wavelength"], json!([1549.0, 1550.0]), "{csv}");
            assert_eq!(curves[0]["quantity"], quantity, "{csv}");
            assert_eq!(curves[0]["values"], json!([0.18, 0.86]), "{csv}");
        };
        check(
            "Wavelength (nm),T%\n# Filter 1.55 µm, transmission\n1549,18\n1550,86",
            "T",
        );
        check(
            "# Wavelength (µm),%R\n# Filter 1550 nm, transmission\n1.549,18\n1.55,86",
            "R",
        );
        check(
            "Wave,R\n[µm],[%]\n# Filter 1550 nm, transmission\n1.549,18\n1.55,86",
            "R",
        );
    }

    #[test]
    fn table_keeps_column_conditions_and_skips_an_invalid_internal_row() {
        let text = "# Polarization: p\r\nWavelength (nm);Rs;T%\r\n500,5;10,5;80,5\r\n515,5;8..2;82,5\r\n550,5;12,5;85,5\r\nStatistics";
        let parsed = parse_table(text).expect("semicolon table");
        assert_eq!(parsed.skipped, 1);
        let empty = Map::new();
        let mut opts = SpectrumOptions::read(SPECTRUM, &empty).expect("empty options");
        opts.pol = Some("s");
        let curves = spectrum_columns(&parsed, "sample.csv", &opts, parsed.unit);
        assert_eq!(
            curves[0],
            json!({"name":"sample: Rs", "quantity":"R", "angle":0.0, "pol":"s", "wavelength":[500.5, 550.5], "values":[0.105,0.125]})
        );
        assert_eq!(curves[1]["pol"], "p");
        assert_eq!(curves[1]["values"], json!([0.805, 0.855]));
    }

    #[test]
    fn percent_suffix_applies_only_to_its_column_even_for_small_values() {
        let text = "Wavelength (nm),T,R\n500,0.01%,0.8\n510,0.02 %,0.7";
        let parsed = parse_table(text).expect("spectrum table");
        let empty = Map::new();
        let opts = SpectrumOptions::read(SPECTRUM, &empty).expect("empty options");
        let curves = spectrum_columns(&parsed, "low.csv", &opts, parsed.unit);
        assert_eq!(curves[0]["values"], json!([0.0001, 0.0002]));
        assert_eq!(curves[1]["values"], json!([0.8, 0.7]));
    }

    #[test]
    fn roi_and_aoi_columns_group_ellipsometry_rows() {
        let text = "# Measurement side = back\nROIidx\tWavelength (nm)\tAOI\tPsi\tDelta\n1\t500\t60\t10\t360\n2\t500\t70\t20\t340\n1\t600\t60\t11\t350\n2\t600\t70\t21\t330\n";
        let parsed = parse_table(text).expect("ROI table");
        assert_eq!(parsed.side, Some("back"));
        let column = &parsed.columns[3];
        assert_eq!(column.name, "Delta @70° (ROI 2)");
        assert_eq!(column.quantity, Some("DEL"));
        assert_eq!(column.aoi, Some(70.0));
        assert_eq!(column.x, [500.0, 600.0]);
        assert_eq!(column.y, [340.0, 330.0]);
    }

    #[test]
    fn calculated_ellipsometry_csv_declares_its_delta_convention() {
        let text = "# Coating\n# AOI 60 deg, back side\n# Delta convention: reversed\nWavelength (nm),Psi (deg),Delta (deg)\n500,42,300\n600,43,290\n";
        let table = parse_table(text).expect("calculated ellipsometry CSV");
        assert_eq!(table.aoi, Some(60.0));
        assert_eq!(table.side, Some("back"));
        assert_eq!(table.delta_convention, Some("reversed"));
        assert_eq!(table.columns[1].y, [300.0, 290.0]);
    }

    #[test]
    fn instrument_headers_define_wavelength_axes_and_incidence_angles() {
        let wvase = parse_table("nm\t\tPsi\tDelta\n500\t60\t20\t160\n500\t70\t30\t170\n600\t60\t21\t161\n600\t70\t31\t171").expect("WVASE table");
        assert_eq!(wvase.columns.len(), 4);
        assert_eq!(wvase.columns[0].aoi, Some(60.0));
        assert_eq!(wvase.columns[0].x, [500.0, 600.0]);
        assert_eq!(wvase.columns[0].y, [20.0, 21.0]);
        assert_eq!(wvase.columns[1].aoi, Some(70.0));
        assert_eq!(wvase.columns[1].y, [30.0, 31.0]);
        assert!(parse_table("Angle of Incidence,Psi,Delta\n60,20,160\n70,30,170").is_none());
        let sentech = parse_table("; WAVELENGTH 70.06000 70.06000\n500 20 160\n600 21 161")
            .expect("SENTECH table");
        assert_eq!(sentech.aoi, Some(70.06));
        assert_eq!(sentech.unit.name(), "nm");
    }

    #[test]
    fn instrument_units_distinguish_counts_and_angular_representations() {
        let adap = parse_table("SE PSI DELTA\nAOI\t75.7\nSE 500 1 -0.25\nSE 600 1 0.25")
            .expect("ADAP table");
        assert_eq!(adap.columns[0].y, [45.0, 45.0]);
        assert_eq!(adap.columns[1].cos_delta, Some(true));
        assert_eq!(adap.columns[1].y, [-0.25, 0.25]);
        let degrees =
            parse_table("Wavelength (nm)\tPsi (70°)\tDelta (70°)\n500\t20\t-0.25\n600\t21\t0.25")
                .expect("CompleteEASE table");
        assert_eq!(degrees.columns[1].cos_delta, Some(false));
        let avantes =
            parse_table("Wave;Sample;Reflectance\n[nm];[counts];[%]\n500;805;2.5\n600;825;3.5")
                .expect("Avantes table");
        assert!(avantes.columns[0].raw_counts);
        assert_eq!(avantes.columns[0].y, [805.0, 825.0]);
        let fields = Map::new();
        let options = SpectrumOptions::read(SPECTRUM, &fields).expect("empty options");
        let curves = spectrum_columns(&avantes, "avantes.txt", &options, avantes.unit);
        assert_eq!(curves.len(), 1);
        assert_eq!(curves[0]["quantity"], "R");
        assert_eq!(curves[0]["values"], json!([0.025, 0.035]));
    }

    #[test]
    fn jcamp_difference_and_duplicate_counts_keep_the_next_line_check_out() {
        let text = "##TITLE=t\n##XUNITS=NANOMETERS\n##YUNITS=TRANSMITTANCE\n##FIRSTX=100\n##LASTX=105\n##XYDATA=(X++(Y..Y))\n100A0KKT\n103A6Kj\n##END=";
        let spectra = jcamp::parse(text).expect("compressed JCAMP");
        assert_eq!(spectra[0].y, [10.0, 12.0, 14.0, 16.0, 18.0, 17.0]);
        assert_eq!(spectra[0].x, [100.0, 101.0, 102.0, 103.0, 104.0, 105.0]);
    }

    #[test]
    fn jcamp_link_uses_private_conditions_per_block_and_falls_back() {
        let text = "##TITLE=Measurement
##DATA TYPE=LINK
##BLOCKS=3
##TITLE=Reflectance
##XUNITS=NANOMETERS
##YUNITS=REFLECTANCE
##$TFSTUDIO AOI DEG=3.5E+01
##$TFSTUDIO POLARIZATION=S
##XYPOINTS=(XY..XY)
450,0.04 550,0.05
##END=
##TITLE=Transmittance
##XUNITS=NANOMETERS
##YUNITS=TRANSMITTANCE
##$TFSTUDIO AOI DEG=0E+00
##$TFSTUDIO POLARIZATION=p
##XYPOINTS=(XY..XY)
450,0.96 550,0.95
##END=
##TITLE=Defaults
##XUNITS=NANOMETERS
##YUNITS=REFLECTANCE
##XYPOINTS=(XY..XY)
450,0.04 550,0.05
##END=
##END=";
        let opts = json!({"angle": 12, "pol": "s"});
        let options = SpectrumOptions::read(SPECTRUM, opts.as_object().unwrap()).unwrap();
        let curves = jcamp_curves(jcamp::parse(text).unwrap(), "test.dx", &options);
        for (curve, (angle, pol, quantity)) in curves.iter().zip([
            (35.0, "s", "R"),
            (0.0, "p", "T"),
            (12.0, "s", "R"),
        ]) {
            assert_eq!(curve["angle"], angle);
            assert_eq!(curve["pol"], pol);
            assert_eq!(curve["quantity"], quantity);
            assert_eq!(curve["wavelength"], json!([450.0, 550.0]));
        }
        assert_eq!(curves.len(), 3);
    }
}
