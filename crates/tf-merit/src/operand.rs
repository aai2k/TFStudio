//! A row of the merit function: what it measures, where and against what target.
//!
//! A design file holds its rows under `meritOperands`. A missing number is read as NaN,
//! which leaves the row without a value. A missing `enabled` field leaves the row disabled.

use crate::log_reading::LogUnit;
use serde_json::Value;
use tf_design::Design;

/// The fraction a row reads: transmittance, reflectance or absorptance.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Channel {
    T,
    R,
    A,
}

/// The polarization a row reads: natural light is the mean of s and p.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Pol {
    Average,
    S,
    P,
}

/// How a row's value is held against its target: `eq`, `le` or `ge`. Read by the total
/// thickness row.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Comparison {
    Equal,
    AtMost,
    AtLeast,
}

/// The math rows, which compute from the values of other rows.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MathKind {
    /// The row it reads is at least its target.
    AtLeast,
    /// The row it reads is at most its target.
    AtMost,
    /// The row it reads equals its target.
    Equals,
    /// The absolute value of the row it reads equals its target.
    Absolute,
    /// The absolute value of the row it reads is at least its target.
    AbsoluteAtLeast,
    /// The absolute value of the row it reads is at most its target.
    AbsoluteAtMost,
    Difference,
    Sum,
    Product,
}

/// The kind of a row.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Kind {
    /// T, R or A at one wavelength. The old types TS, TP, RS, RP, AS and AP name their
    /// polarization.
    Point {
        channel: Channel,
        fixed: Option<Pol>,
    },
    /// The average over a band (TAV, RAV, AAV).
    BandAverage(Channel),
    /// The average over a band weighted by a source and a detector (TIW, RIW, AIW).
    Integral(Channel),
    /// One quantity of the colour of R (RCOL) or T (TCOL).
    Color(Channel),
    /// The RMS deviation from a flat or sloping target across a band (TGT, RGT, AGT).
    RangeTarget(Channel),
    /// The RMS deviation from a stored measured-curve snapshot (MCURVE).
    MeasuredCurve,
    /// The spread in dB of the shape error against a measured curve (PPEF).
    PeakToPeak,
    /// The lowest or the highest value over a band (TMN, TMX, RMN, RMX, AMN, AMX).
    WorstCase {
        channel: Channel,
        lowest: bool,
    },
    /// The wavelength of the band's lowest or highest value (MNW*, MXW*).
    ArgWave {
        channel: Channel,
        lowest: bool,
    },
    /// The peak normalized |E|^2 inside the coating, at one wavelength (EFMX).
    FieldPeak,
    /// The phase, group delay, GDD or TOD of the coating's reflection or transmission.
    Phase(PhaseRow),
    /// Psi, Delta, tan Psi or cos Delta of the coating (PSI, DEL, TANPSI, COSDEL).
    Ellipsometric(EllipsometricQuantity),
    /// T in decibels at one wavelength (TDB).
    LogPoint,
    /// The lowest or highest T or R over a band read in decibels, or the lowest density
    /// (TDBMN, TDBMX, RDBMX, ODMN). The search is for the extremum of the fraction `C` itself,
    /// the lowest where `lowest_fraction`; the value then reads it in `unit`, and
    /// `held_above` says which side of its target the value is held: at or above for TDBMN
    /// and ODMN, at or below for the others.
    LogWorstCase {
        channel: Channel,
        unit: LogUnit,
        lowest_fraction: bool,
        held_above: bool,
    },
    /// The sum of the layer thicknesses (TT).
    TotalThickness,
    /// The signed force per unit width due to stress in the coatings (STR), N/m.
    Stress,
    /// The thinnest (MNT) or the thickest (MXT) layer of a range of layers.
    Constraint {
        lower_bound: bool,
    },
    /// A plain number: its target (CONS).
    Constant,
    /// A comment (BLNK).
    Blank,
    /// The marker of the default merit function (DMFS). It carries no value.
    Dmfs,
    Math(MathKind),
    /// A recognized row type that this evaluator does not support.
    NotEvaluatedYet,
    /// A type this crate has never heard of.
    Unknown,
}

fn log_worst_case(
    channel: Channel,
    unit: LogUnit,
    lowest_fraction: bool,
    held_above: bool,
) -> Kind {
    Kind::LogWorstCase {
        channel,
        unit,
        lowest_fraction,
        held_above,
    }
}

/// The quantity a phase row reads.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PhaseQuantity {
    /// The phase of the coefficient, in degrees.
    Phase,
    /// The group delay, fs.
    GroupDelay,
    /// The group delay dispersion, fs^2.
    GroupDelayDispersion,
    /// The third-order dispersion, fs^3.
    ThirdOrder,
}

/// A phase row: PR, PT, DPR, DPT, GD, GDT, GDD, GDDT, TOD, TODT and the flatness rows GDFLAT,
/// GDTFLAT, GDDFLAT, GDDTFLAT, TODFLAT and TODTFLAT.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PhaseRow {
    pub quantity: PhaseQuantity,
    /// Read on the transmitted beam and not the reflected one.
    pub transmission: bool,
    /// The difference of the p and s phases (DPR, DPT).
    pub difference: bool,
    /// The RMS deviation from the target across a band and not one wavelength.
    pub flat: bool,
}

fn phase_row(type_code: &str) -> Option<PhaseRow> {
    let transmission = matches!(
        type_code,
        "PT" | "DPT" | "GDT" | "GDDT" | "TODT" | "GDTFLAT" | "GDDTFLAT" | "TODTFLAT"
    );
    let flat = type_code.ends_with("FLAT");
    let difference = matches!(type_code, "DPR" | "DPT");
    let quantity = match type_code {
        "PR" | "PT" | "DPR" | "DPT" => PhaseQuantity::Phase,
        "GD" | "GDT" | "GDFLAT" | "GDTFLAT" => PhaseQuantity::GroupDelay,
        "GDD" | "GDDT" | "GDDFLAT" | "GDDTFLAT" => PhaseQuantity::GroupDelayDispersion,
        "TOD" | "TODT" | "TODFLAT" | "TODTFLAT" => PhaseQuantity::ThirdOrder,
        _ => return None,
    };
    Some(PhaseRow {
        quantity,
        transmission,
        difference,
        flat,
    })
}

/// What an ellipsometric row reads.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EllipsometricQuantity {
    /// Psi, degrees.
    Psi,
    /// Delta, degrees, in the sign the row records.
    Delta,
    TanPsi,
    CosDelta,
}

/// What a band-extremum row looks for.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ExtremumSearch {
    pub channel: Channel,
    /// Whether it looks for the lowest value of the fraction and not the highest.
    pub lowest: bool,
    /// Whether it wants the wavelength of the extremum and not its value.
    pub wavelength: bool,
}

fn channel_of(letter: char) -> Option<Channel> {
    match letter {
        'T' => Some(Channel::T),
        'R' => Some(Channel::R),
        'A' => Some(Channel::A),
        _ => None,
    }
}

impl Kind {
    /// The kind a type code names.
    pub fn of(type_code: &str) -> Kind {
        let math = |kind| Kind::Math(kind);
        match type_code {
            "T" | "R" | "A" => Kind::Point {
                channel: channel_of(type_code.chars().next().unwrap_or('T')).unwrap_or(Channel::T),
                fixed: None,
            },
            "TS" | "TP" | "RS" | "RP" | "AS" | "AP" => {
                let mut letters = type_code.chars();
                let channel = channel_of(letters.next().unwrap_or('T')).unwrap_or(Channel::T);
                let fixed = if letters.next() == Some('S') {
                    Pol::S
                } else {
                    Pol::P
                };
                Kind::Point {
                    channel,
                    fixed: Some(fixed),
                }
            }
            "TAV" => Kind::BandAverage(Channel::T),
            "RAV" => Kind::BandAverage(Channel::R),
            "AAV" => Kind::BandAverage(Channel::A),
            "TIW" => Kind::Integral(Channel::T),
            "RIW" => Kind::Integral(Channel::R),
            "AIW" => Kind::Integral(Channel::A),
            "TGT" => Kind::RangeTarget(Channel::T),
            "RGT" => Kind::RangeTarget(Channel::R),
            "AGT" => Kind::RangeTarget(Channel::A),
            "MCURVE" => Kind::MeasuredCurve,
            "PPEF" => Kind::PeakToPeak,
            "TMN" | "RMN" | "AMN" | "TMX" | "RMX" | "AMX" => Kind::WorstCase {
                channel: channel_of(type_code.chars().next().unwrap_or('T')).unwrap_or(Channel::T),
                lowest: type_code.ends_with("MN"),
            },
            "MXWT" | "MXWR" | "MXWA" | "MNWT" | "MNWR" | "MNWA" => Kind::ArgWave {
                channel: channel_of(type_code.chars().nth(3).unwrap_or('T')).unwrap_or(Channel::T),
                lowest: type_code.starts_with("MN"),
            },
            "RCOL" => Kind::Color(Channel::R),
            "TCOL" => Kind::Color(Channel::T),
            "PSI" => Kind::Ellipsometric(EllipsometricQuantity::Psi),
            "DEL" => Kind::Ellipsometric(EllipsometricQuantity::Delta),
            "TANPSI" => Kind::Ellipsometric(EllipsometricQuantity::TanPsi),
            "COSDEL" => Kind::Ellipsometric(EllipsometricQuantity::CosDelta),
            "EFMX" => Kind::FieldPeak,
            "TDB" => Kind::LogPoint,
            "TDBMN" => log_worst_case(Channel::T, LogUnit::Decibel, true, true),
            "TDBMX" => log_worst_case(Channel::T, LogUnit::Decibel, false, false),
            "RDBMX" => log_worst_case(Channel::R, LogUnit::Decibel, false, false),
            // The lowest density is where T is highest.
            "ODMN" => log_worst_case(Channel::T, LogUnit::Density, false, true),
            "TT" => Kind::TotalThickness,
            "MNT" => Kind::Constraint { lower_bound: true },
            "MXT" => Kind::Constraint { lower_bound: false },
            "CONS" => Kind::Constant,
            "BLNK" => Kind::Blank,
            "DMFS" => Kind::Dmfs,
            "OPGT" => math(MathKind::AtLeast),
            "OPLT" => math(MathKind::AtMost),
            "OPVA" => math(MathKind::Equals),
            "ABSO" => math(MathKind::Absolute),
            "ABGT" => math(MathKind::AbsoluteAtLeast),
            "ABLT" => math(MathKind::AbsoluteAtMost),
            "DIFF" => math(MathKind::Difference),
            "SUMM" => math(MathKind::Sum),
            "PROD" => math(MathKind::Product),
            other if phase_row(other).is_some() => Kind::Phase(phase_row(other).expect("a row")),
            "STR" => Kind::Stress,
            _ => Kind::Unknown,
        }
    }

    /// Rows of what the coater can build rather than what the coating does optically:
    /// their weight stays out of the merit's normalization and the optical merit drops
    /// them. The film stress row is one of them, whether or not it is evaluated here.
    pub fn is_manufacturability(&self, type_code: &str) -> bool {
        matches!(self, Kind::TotalThickness | Kind::Constraint { .. }) || type_code == "STR"
    }

    /// Whether the row sums or compares its samples over a band grid of its own (a band
    /// average or a range target here), whose Step sets the coarsest step.
    pub fn is_band_grid_row(&self) -> bool {
        matches!(
            self,
            Kind::BandAverage(_)
                | Kind::Integral(_)
                | Kind::Color(_)
                | Kind::RangeTarget(_)
                | Kind::Phase(PhaseRow { flat: true, .. })
        )
    }

    /// What the row looks for, where it looks for an extremum of a band.
    pub fn extremum(&self) -> Option<ExtremumSearch> {
        match *self {
            Kind::WorstCase { channel, lowest } => Some(ExtremumSearch {
                channel,
                lowest,
                wavelength: false,
            }),
            Kind::LogWorstCase {
                channel,
                lowest_fraction,
                ..
            } => Some(ExtremumSearch {
                channel,
                lowest: lowest_fraction,
                wavelength: false,
            }),
            Kind::ArgWave { channel, lowest } => Some(ExtremumSearch {
                channel,
                lowest,
                wavelength: true,
            }),
            _ => None,
        }
    }

    /// Whether the row looks for an extremum of a band.
    pub fn is_extremum_row(&self) -> bool {
        self.extremum().is_some()
    }

    /// Whether the row reads the spectrum of the design.
    pub fn reads_spectrum(&self) -> bool {
        self.is_extremum_row()
            || matches!(
                self,
                Kind::Point { .. }
                    | Kind::LogPoint
                    | Kind::BandAverage(_)
                    | Kind::Integral(_)
                    | Kind::Color(_)
                    | Kind::RangeTarget(_)
            )
    }
}

/// One row of the merit function.
#[derive(Clone, Debug, PartialEq)]
pub struct Operand {
    pub id: String,
    pub enabled: bool,
    /// A row without an explicit environment can be evaluated in each group.
    pub environment_id: Option<String>,
    /// The type as written, `TAV` or `OPGT`.
    pub type_code: String,
    pub kind: Kind,
    /// First wavelength in nm; for the layer rows (MNT, MXT) the first layer of the range,
    /// numbered from the substrate.
    pub lambda_start: f64,
    /// Last wavelength in nm; for the layer rows the last layer of the range.
    pub lambda_end: f64,
    /// Angle of incidence in degrees, from the normal.
    pub aoi_deg: f64,
    pub pol: Pol,
    pub target: f64,
    /// The target at the end of the band, for a sloping range target.
    pub target_end: Option<f64>,
    pub weight: f64,
    pub comparison: Option<Comparison>,
    /// The row's Step: a whole number from 1 to 4 for a step of 1, 0.1, 0.01 or 0.001 nm, a
    /// negative number for a step typed in nm, or 0 for the design's own grid.
    pub flag: Option<f64>,
    /// The number of samples of a band row, when it carries its own.
    pub band_points: Option<f64>,
    /// The number of samples of a range target, when it carries its own.
    pub ramp_points: Option<f64>,
    pub ref_id: Option<String>,
    pub ref_id1: Option<String>,
    pub ref_id2: Option<String>,
    /// The type of the row an old OPGT or OPLT reads, written before rows referred to
    /// each other by id.
    pub base_type: Option<String>,
    /// The side of the part a measurement was made from: `front` or `back`.
    pub measurement_side: Option<String>,
    /// The source an integral weights with, as the file writes it: `{ "id": "D65" }`, a
    /// blackbody with its `T`, or a custom `table` of wavelength and value.
    pub source: Option<Value>,
    /// The detector an integral weights with, as the file writes it.
    pub detector: Option<Value>,
    /// The sign of Delta a DEL row reads in: `azzam` or `reversed`; none reads the kernel's,
    /// which is `reversed`.
    pub delta_convention: Option<String>,
    /// The side a measured block or point was taken from, where it says.
    pub side: Option<String>,
    /// The quantity a colour row reads: `L*`, `hab`, `x`, `Y` and so on.
    pub color: Option<String>,
    /// The illuminant a colour row is read under: `D65`, `D50`, `A` or `E`.
    pub illuminant: Option<String>,
    /// The observer of a colour row, `2` or `10`, as the file writes it, a number or a string.
    pub observer: Option<String>,
    /// Sample pairs and conditions for a measured-curve row.
    pub measured: Option<MeasuredSnapshot>,
    /// The original block id on a previously expanded measured point, where saved.
    pub measured_curve_block_id: Option<String>,
}

/// A measured target sampled on the grid stored in the design file.
#[derive(Clone, Debug, PartialEq)]
pub struct MeasuredSnapshot {
    pub(crate) quantity: String,
    pub(crate) lambdas: Vec<f64>,
    pub(crate) targets: Vec<f64>,
    pub(crate) level_free: bool,
}

impl MeasuredSnapshot {
    fn from_row(row: &Value) -> Self {
        let samples = |key: &str| {
            row[key]
                .as_array()
                .map(|points| points.iter().map(|point| number(Some(point))).collect())
                .unwrap_or_default()
        };
        Self {
            quantity: row["quantity"].as_str().unwrap_or("R").to_owned(),
            lambdas: samples("sampleLambdas"),
            targets: samples("sampleTargets"),
            level_free: row["levelFree"] == true,
        }
    }
}

fn number(value: Option<&Value>) -> f64 {
    value.and_then(Value::as_f64).unwrap_or(f64::NAN)
}

fn text(value: Option<&Value>) -> Option<String> {
    value.and_then(Value::as_str).map(str::to_string)
}

fn optional_number(value: Option<&Value>) -> Option<f64> {
    value.and_then(Value::as_f64)
}

impl Operand {
    /// The row a JSON object holds. A value that is not a number is NaN, and the row then
    /// has no value; a row with no `enabled` is not enabled.
    pub fn from_value(row: &Value) -> Operand {
        let field = |name: &str| row.get(name);
        let type_code = text(field("type")).unwrap_or_default();
        let kind = Kind::of(&type_code);
        let measured = (kind == Kind::MeasuredCurve).then(|| MeasuredSnapshot::from_row(row));
        let pol = match field("pol").and_then(Value::as_str) {
            Some("s") => Pol::S,
            Some("p") => Pol::P,
            _ => Pol::Average,
        };
        let comparison = match field("cmp").and_then(Value::as_str) {
            Some("le") => Some(Comparison::AtMost),
            Some("ge") => Some(Comparison::AtLeast),
            Some("eq") => Some(Comparison::Equal),
            _ => None,
        };
        Operand {
            id: text(field("id")).unwrap_or_default(),
            enabled: field("enabled") == Some(&Value::Bool(true)),
            environment_id: text(field("env")),
            type_code,
            kind,
            lambda_start: number(field("lambdaStart")),
            lambda_end: number(field("lambdaEnd")),
            aoi_deg: if measured.is_some() && field("aoi").is_none_or(Value::is_null) {
                0.0
            } else {
                number(field("aoi"))
            },
            pol,
            target: number(field("target")),
            target_end: optional_number(field("targetEnd")),
            weight: number(field("weight")),
            comparison,
            flag: optional_number(field("flag")),
            band_points: optional_number(field("bandPoints")),
            ramp_points: optional_number(field("rampPoints")),
            ref_id: text(field("refId")),
            ref_id1: text(field("refId1")),
            ref_id2: text(field("refId2")),
            base_type: text(field("baseType")),
            measurement_side: text(field("measurementSide")),
            source: field("source").cloned(),
            detector: field("detector").cloned(),
            delta_convention: text(field("deltaConvention"))
                .filter(|value| !value.is_empty() || measured.is_none())
                .or_else(|| {
                    measured
                        .as_ref()
                        .filter(|held| held.quantity == "DEL")
                        .map(|_| "azzam".to_owned())
                }),
            side: text(field("side")),
            color: text(field("color")),
            illuminant: text(field("illuminant")),
            observer: field("observer").and_then(|v| match v {
                Value::String(s) => Some(s.clone()),
                // `String(10)`: a whole number has no decimal point.
                Value::Number(n) => n.as_f64().map(|x| {
                    if x.fract() == 0.0 {
                        format!("{}", x as i64)
                    } else {
                        x.to_string()
                    }
                }),
                _ => None,
            }),
            measured,
            measured_curve_block_id: text(field("measuredCurveBlockId")),
        }
    }

    /// The rows a design holds, in order. A design with none has no merit function.
    pub fn rows_of(design: &Design) -> Vec<Operand> {
        match design.other.get("meritOperands") {
            Some(Value::Array(rows)) => rows.iter().map(Operand::from_value).collect(),
            _ => Vec::new(),
        }
    }

    /// The channel and polarization a row of a spectral kind reads: a polarization the
    /// type names (TS, RP, ...) wins over the row's own.
    pub fn reads(&self) -> Option<(Channel, Pol)> {
        match self.kind {
            Kind::Point { channel, fixed } => Some((channel, fixed.unwrap_or(self.pol))),
            Kind::LogPoint => Some((Channel::T, self.pol)),
            Kind::BandAverage(channel)
            | Kind::Integral(channel)
            | Kind::Color(channel)
            | Kind::RangeTarget(channel)
            | Kind::WorstCase { channel, .. }
            | Kind::LogWorstCase { channel, .. }
            | Kind::ArgWave { channel, .. } => Some((channel, self.pol)),
            _ => None,
        }
    }

    /// Whether the row's weight is a number of 0 or more.
    pub fn has_valid_weight(&self) -> bool {
        self.weight.is_finite() && self.weight >= 0.0
    }

    /// The row an old OPGT or OPLT reads, as a row of its own, when it names it by type.
    pub fn legacy_base_row(&self) -> Option<Operand> {
        let old = matches!(
            self.kind,
            Kind::Math(MathKind::AtLeast) | Kind::Math(MathKind::AtMost)
        ) && self.ref_id.as_deref().is_none_or(str::is_empty);
        let base = self.base_type.as_deref().filter(|b| !b.is_empty())?;
        old.then(|| {
            let mut row = self.clone();
            row.type_code = base.to_string();
            row.kind = Kind::of(base);
            row
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_type_code_names_its_kind() {
        assert_eq!(
            Kind::of("TS"),
            Kind::Point {
                channel: Channel::T,
                fixed: Some(Pol::S)
            }
        );
        assert_eq!(
            Kind::of("AP"),
            Kind::Point {
                channel: Channel::A,
                fixed: Some(Pol::P)
            }
        );
        assert_eq!(Kind::of("RAV"), Kind::BandAverage(Channel::R));
        assert_eq!(
            Kind::of("TMN"),
            Kind::WorstCase {
                channel: Channel::T,
                lowest: true
            }
        );
        assert_eq!(
            Kind::of("RMX"),
            Kind::WorstCase {
                channel: Channel::R,
                lowest: false
            }
        );
        assert_eq!(
            Kind::of("MNWA"),
            Kind::ArgWave {
                channel: Channel::A,
                lowest: true
            }
        );
        assert_eq!(
            Kind::of("MXWT"),
            Kind::ArgWave {
                channel: Channel::T,
                lowest: false
            }
        );
        assert_eq!(Kind::of("MXT"), Kind::Constraint { lower_bound: false });
        assert_eq!(Kind::of("TDB"), Kind::LogPoint);
        // TDBMN holds the value at or above its target and looks for the lowest T; ODMN holds
        // the density at or above its target and so looks for the highest T.
        let log = |channel, unit, lowest_fraction, held_above| Kind::LogWorstCase {
            channel,
            unit,
            lowest_fraction,
            held_above,
        };
        assert_eq!(
            Kind::of("TDBMN"),
            log(Channel::T, LogUnit::Decibel, true, true)
        );
        assert_eq!(
            Kind::of("TDBMX"),
            log(Channel::T, LogUnit::Decibel, false, false)
        );
        assert_eq!(
            Kind::of("RDBMX"),
            log(Channel::R, LogUnit::Decibel, false, false)
        );
        assert_eq!(
            Kind::of("ODMN"),
            log(Channel::T, LogUnit::Density, false, true)
        );
        assert_eq!(
            Kind::of("PSI"),
            Kind::Ellipsometric(EllipsometricQuantity::Psi)
        );
        assert_eq!(Kind::of("RCOL"), Kind::Color(Channel::R));
        assert_eq!(Kind::of("PPEF"), Kind::PeakToPeak);
        assert_eq!(Kind::of("MCURVE"), Kind::MeasuredCurve);
        assert_eq!(Kind::of("QQQ"), Kind::Unknown);
        assert_eq!(Kind::of(""), Kind::Unknown);
    }

    #[test]
    fn a_row_is_read_as_the_javascript_app_reads_it() {
        let row = Operand::from_value(&json!({
            "id": "a", "type": "TAV", "enabled": true, "lambdaStart": 400, "lambdaEnd": 700,
            "aoi": 0, "pol": "s", "target": 0.99, "targetEnd": null, "weight": 1
        }));
        assert_eq!(row.kind, Kind::BandAverage(Channel::T));
        assert_eq!(row.reads(), Some((Channel::T, Pol::S)));
        assert_eq!((row.lambda_start, row.lambda_end), (400.0, 700.0));
        assert_eq!(row.target_end, None);
        assert!(row.enabled && row.has_valid_weight());
        let bare = Operand::from_value(&json!({ "type": "T" }));
        assert!(!bare.enabled);
        assert!(bare.target.is_nan() && !bare.has_valid_weight());
        assert_eq!(bare.pol, Pol::Average);
    }

    #[test]
    fn a_polarization_the_type_names_wins_over_the_row() {
        let row = Operand::from_value(&json!({ "type": "RP", "pol": "s" }));
        assert_eq!(row.reads(), Some((Channel::R, Pol::P)));
    }

    #[test]
    fn an_old_inequality_row_reads_its_base_type() {
        let old = Operand::from_value(&json!({ "type": "OPGT", "baseType": "TAV", "target": 0.9 }));
        let base = old.legacy_base_row().unwrap();
        assert_eq!(base.kind, Kind::BandAverage(Channel::T));
        assert_eq!(base.target, 0.9);
        let new = Operand::from_value(&json!({ "type": "OPGT", "baseType": "TAV", "refId": "x" }));
        assert!(new.legacy_base_row().is_none());
        let other = Operand::from_value(&json!({ "type": "DIFF", "baseType": "TAV" }));
        assert!(other.legacy_base_row().is_none());
    }
}
