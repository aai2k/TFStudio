//! Values shown by the status bar monitors.
//!
//! A monitor is one number the bar keeps in view. Most are a merit row evaluated on the design:
//! a spectral value at a wavelength, over a band or at its extremum (shown in percent), a phase,
//! a field or ellipsometry reading, or the wavelength of a peak. The width and edge monitors read
//! where a band crosses a level ([`crate::band_crossings`]), and the facts count or total the
//! layers of the side the design is evaluated on.

use crate::band_scan::{BandScan, DEFAULT_CROSSING_FLAG, band_crossings};
use crate::context::Context;
use crate::error::MeritError;
use crate::evaluate::evaluate_in;
use crate::operand::{Channel, Kind, Operand, Pol};
use serde_json::{Value, json};
use std::collections::HashSet;
use tf_design::{Design, Layer};
use tf_optics::{EvalMode, resolve_eval_mode};

/// The Step a monitor searches a band for its peak at and scans a width or edge monitor's band
/// at: 0.1 nm, ten times finer than a merit row's default.
pub const MONITOR_FLAG: f64 = 2.0;

/// How a monitor of one of the merit row types is read.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Reads {
    Point,
    Band,
    Fact,
    Layers,
}

/// The monitors that are a merit row of their own type.
fn direct_reads(type_code: &str) -> Option<Reads> {
    Some(match type_code {
        "GD" | "GDT" | "GDD" | "GDDT" | "TOD" | "TODT" | "EFMX" | "PSI" | "DEL" | "PR" | "PT" => {
            Reads::Point
        }
        "GDFLAT" | "GDTFLAT" | "GDDFLAT" | "GDDTFLAT" | "TODFLAT" | "TODTFLAT" | "MXWT"
        | "MXWR" | "MXWA" | "MNWT" | "MNWR" | "MNWA" => Reads::Band,
        "TT" | "STR" => Reads::Fact,
        "MNT" | "MXT" => Reads::Layers,
        _ => return None,
    })
}

/// `x || 0` of JavaScript, for a number.
fn or_zero(value: Option<&Value>) -> f64 {
    value
        .and_then(Value::as_f64)
        .filter(|x| *x != 0.0 && !x.is_nan())
        .unwrap_or(0.0)
}

/// The polarization name of a monitor: its own, `avg` where it has none.
fn pol_name(monitor: &Value) -> &str {
    monitor
        .get("pol")
        .and_then(Value::as_str)
        .filter(|p| !p.is_empty())
        .unwrap_or("avg")
}

fn number_field(monitor: &Value, name: &str) -> f64 {
    monitor
        .get(name)
        .and_then(Value::as_f64)
        .unwrap_or(f64::NAN)
}

/// The row a monitor reads: `type_code` over `lambda_start` to `lambda_end` at the monitor's
/// angle and polarization, with the Step a row that searches a band for an extremum is read at.
fn row(
    monitor: &Value,
    type_code: &str,
    lambda_start: f64,
    lambda_end: f64,
    target: f64,
) -> Operand {
    let mut row = json!({
        "id": "monitor", "enabled": true, "type": type_code,
        "lambdaStart": lambda_start, "lambdaEnd": lambda_end,
        "aoi": or_zero(monitor.get("aoi")), "pol": pol_name(monitor),
        "target": target, "weight": 1,
    });
    if Kind::of(type_code).is_extremum_row() {
        row["flag"] = json!(MONITOR_FLAG);
    }
    // A new DEL row reads the sign an ellipsometer writes; one stored without it reads the
    // kernel's.
    if type_code == "DEL" {
        row["deltaConvention"] = json!("azzam");
    }
    Operand::from_value(&row)
}

/// The value of one row on the design, none where it has none or is not a number.
fn value_of(context: &Context, row: &Operand) -> Option<f64> {
    evaluate_in(context, std::slice::from_ref(row)).values[0].filter(|v| v.is_finite())
}

fn direct_value(context: &Context, monitor: &Value, type_code: &str, reads: Reads) -> Option<f64> {
    let (start, end) = match reads {
        Reads::Point => {
            let lambda = number_field(monitor, "lambda");
            (lambda, lambda)
        }
        Reads::Layers => (
            monitor
                .get("layerStart")
                .and_then(Value::as_f64)
                .unwrap_or(1.0),
            monitor
                .get("layerEnd")
                .and_then(Value::as_f64)
                .unwrap_or(1_000_000.0),
        ),
        Reads::Band | Reads::Fact => (
            number_field(monitor, "lambdaStart"),
            number_field(monitor, "lambdaEnd"),
        ),
    };
    let target = monitor.get("target").and_then(Value::as_f64).unwrap_or(0.0);
    value_of(context, &row(monitor, type_code, start, end, target))
}

/// A spectral monitor's reading, in percent.
fn percent_value(context: &Context, monitor: &Value, kind: &str) -> Option<f64> {
    let quantity = monitor.get("qty").and_then(Value::as_str).unwrap_or("");
    let (type_code, single) = match kind {
        "point" => (quantity.to_string(), true),
        "avg" => (format!("{quantity}AV"), false),
        "min" => (format!("{quantity}MN"), false),
        "max" => (format!("{quantity}MX"), false),
        "integral" => (format!("{quantity}IW"), false),
        _ => return None,
    };
    let (start, end) = if single {
        let lambda = number_field(monitor, "lambda");
        (lambda, lambda)
    } else {
        (
            number_field(monitor, "lambdaStart"),
            number_field(monitor, "lambdaEnd"),
        )
    };
    let mut operand = row(monitor, &type_code, start, end, 0.0);
    if kind == "integral" {
        let or = |name: &str, id: &str| {
            monitor
                .get(name)
                .filter(|v| !v.is_null())
                .cloned()
                .unwrap_or_else(|| json!({ "id": id }))
        };
        operand.source = Some(or("source", "E"));
        operand.detector = Some(or("detector", "flat"));
    }
    value_of(context, &operand).map(|v| v * 100.0)
}

/// The layers a fact monitor counts: those of the side the design is evaluated on.
fn scoped_layers(design: &Design) -> Vec<&Layer> {
    let front = design.front_layers.iter();
    let back = design.back_layers.iter();
    match resolve_eval_mode(design) {
        EvalMode::Back => back.collect(),
        EvalMode::Total => front.chain(back).collect(),
        EvalMode::Front => front.collect(),
    }
}

/// The thickness the design's TT row sums, nm: the layers of the side it coats, the front on a
/// front-only or symmetric design, the back on a back-only one, both when both are given.
fn coated_thickness(design: &Design) -> f64 {
    let mode = design.surface_mode();
    let front = if mode == "back_only" {
        &[][..]
    } else {
        &design.front_layers[..]
    };
    let back = if mode == "both_independent" || mode == "back_only" {
        &design.back_layers[..]
    } else {
        &[][..]
    };
    front.iter().chain(back).map(Layer::thickness_nm).sum()
}

fn fact_value(design: &Design, fact: &str) -> Option<f64> {
    if fact == "totalThickness" {
        return Some(coated_thickness(design));
    }
    let layers = scoped_layers(design);
    let thicknesses = || layers.iter().map(|l| l.thickness_nm());
    match fact {
        "layerCount" => Some(layers.len() as f64),
        "materialCount" => Some(
            layers
                .iter()
                .map(|l| l.material.as_deref())
                .collect::<HashSet<_>>()
                .len() as f64,
        ),
        "minThickness" => thicknesses().reduce(f64::min),
        "maxThickness" => thicknesses().reduce(f64::max),
        _ => None,
    }
}

/// A width or edge monitor's reading, nm: where the channel crosses the level either side of the
/// band's peak (`qty` of T, R or A, `direction` of `max` or `min`).
fn derived_value(context: &Context, monitor: &Value, kind: &str) -> Option<f64> {
    let channel = match monitor
        .get("qty")
        .and_then(Value::as_str)
        .filter(|q| !q.is_empty())
        .unwrap_or("T")
    {
        "T" => Channel::T,
        "R" => Channel::R,
        "A" => Channel::A,
        _ => return None,
    };
    let pol = match pol_name(monitor) {
        "s" => Pol::S,
        "p" => Pol::P,
        _ => Pol::Average,
    };
    let scan = BandScan {
        channel,
        pol,
        aoi_deg: or_zero(monitor.get("aoi")),
        lambda_start: number_field(monitor, "lambdaStart"),
        lambda_end: number_field(monitor, "lambdaEnd"),
        notch: monitor.get("direction").and_then(Value::as_str) == Some("min"),
        level: monitor.get("level").and_then(Value::as_f64),
        flag: Some(DEFAULT_CROSSING_FLAG),
        band_points: None,
    };
    // There is no spectrum at a wavelength of 0 or below.
    if scan.lambda_start <= 0.0 || scan.lambda_end <= 0.0 {
        return None;
    }
    let crossings = band_crossings(&scan, context).ok()?;
    let value = match kind {
        "fwhm" => crossings.width(),
        "edgeRight" => crossings.right(),
        _ => crossings.left(),
    };
    value.filter(|v| v.is_finite())
}

/// The reading of one monitor on the design held by `context`; none where it has none.
fn monitor_value(design: &Design, context: &Context, monitor: &Value) -> Option<f64> {
    let kind = monitor.get("type").and_then(Value::as_str)?;
    match kind {
        "fact" => fact_value(design, monitor.get("fact").and_then(Value::as_str)?),
        "fwhm" | "edgeLeft" | "edgeRight" => derived_value(context, monitor, kind),
        _ => match direct_reads(kind) {
            Some(reads) => direct_value(context, monitor, kind, reads),
            None => percent_value(context, monitor, kind),
        },
    }
}

/// The reading of each monitor on `design`, aligned with `monitors`, which are JSON objects as
/// the status bar keeps them. A monitor that cannot be read on the design has none.
pub fn monitor_values(design: &Design, monitors: &[Value]) -> Result<Vec<Option<f64>>, MeritError> {
    let context = Context::new(design)?;
    Ok(monitors
        .iter()
        .map(|m| monitor_value(design, &context, m))
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn design() -> Design {
        let mut design = Design::new("monitors");
        design.front_layers = vec![
            Layer::new("builtin:MgF2", 100.0),
            Layer::new("builtin:TiO2", 30.0),
            Layer::new("builtin:MgF2", 60.0),
        ];
        design
    }

    fn read(monitor: Value) -> Option<f64> {
        monitor_values(&design(), &[monitor]).unwrap()[0]
    }

    #[test]
    fn a_spectral_monitor_reads_a_percent() {
        let point =
            read(json!({ "type": "point", "qty": "R", "lambda": 550, "aoi": 0, "pol": "avg" }))
                .unwrap();
        let band = read(json!({ "type": "avg", "qty": "R", "lambdaStart": 450, "lambdaEnd": 650, "aoi": 0, "pol": "avg" })).unwrap();
        let worst = read(json!({ "type": "max", "qty": "R", "lambdaStart": 450, "lambdaEnd": 650, "aoi": 0, "pol": "avg" })).unwrap();
        assert!((0.0..100.0).contains(&point), "{point}");
        assert!(band <= worst, "{band} {worst}");
    }

    #[test]
    fn the_facts_count_and_total_the_layers() {
        let fact = |name: &str| read(json!({ "type": "fact", "fact": name })).unwrap();
        assert_eq!(fact("layerCount"), 3.0);
        assert_eq!(fact("materialCount"), 2.0);
        assert_eq!(fact("totalThickness"), 190.0);
        assert_eq!(fact("minThickness"), 30.0);
        assert_eq!(fact("maxThickness"), 100.0);
        assert_eq!(read(json!({ "type": "fact", "fact": "nothing" })), None);
    }

    #[test]
    fn a_layer_monitor_reads_the_thinnest_and_thickest_of_its_range() {
        let range = |kind: &str| read(json!({ "type": kind, "layerStart": 1, "layerEnd": 3 }));
        assert_eq!(range("MNT"), Some(30.0));
        assert_eq!(range("MXT"), Some(100.0));
    }

    #[test]
    fn a_monitor_of_a_kind_nobody_knows_reads_nothing() {
        assert_eq!(read(json!({ "type": "nonsense" })), None);
        assert_eq!(read(json!({})), None);
    }

    #[test]
    fn a_width_is_the_distance_between_the_crossings_either_side_of_the_peak() {
        // Four quarter-wave pairs at 550 nm: a mirror whose reflectance peaks in the middle of
        // the band.
        let mut mirror = Design::new("mirror");
        for _ in 0..4 {
            mirror
                .front_layers
                .push(Layer::new("builtin:TiO2", 550.0 / (4.0 * 2.4)));
            mirror
                .front_layers
                .push(Layer::new("builtin:MgF2", 550.0 / (4.0 * 1.38)));
        }
        let read = |monitor: Value| monitor_values(&mirror, &[monitor]).unwrap()[0];
        let band = |kind: &str| {
            json!({
                "type": kind, "qty": "R", "lambdaStart": 400, "lambdaEnd": 800,
                "aoi": 0, "pol": "avg", "direction": "max", "level": 0.5,
            })
        };
        let width = read(band("fwhm")).expect("a width");
        let left = read(band("edgeLeft")).expect("a left edge");
        let right = read(band("edgeRight")).expect("a right edge");
        assert!(
            (width - (right - left)).abs() < 1e-9,
            "{width} {left} {right}"
        );
        // The peak is where R is highest, and R is half of it at each crossing.
        let peak_nm = read(json!({
            "type": "MXWR", "lambdaStart": 400, "lambdaEnd": 800, "aoi": 0, "pol": "avg",
        }))
        .expect("a peak");
        assert!(
            left < peak_nm && peak_nm < right,
            "{left} {peak_nm} {right}"
        );
        let r_at = |lambda: f64| {
            read(json!({ "type": "point", "qty": "R", "lambda": lambda, "aoi": 0, "pol": "avg" }))
                .unwrap()
        };
        for crossing in [left, right] {
            assert!(
                (r_at(crossing) - r_at(peak_nm) / 2.0).abs() < 1e-8,
                "{crossing}"
            );
        }
    }

    #[test]
    fn a_band_that_does_not_contain_the_crossings_gives_no_width() {
        let width = read(json!({
            "type": "fwhm", "qty": "R", "lambdaStart": 540, "lambdaEnd": 560,
            "aoi": 0, "pol": "avg", "direction": "max", "level": 0.5,
        }));
        assert_eq!(width, None);
        let backwards = read(json!({
            "type": "fwhm", "qty": "R", "lambdaStart": 0, "lambdaEnd": 560,
            "aoi": 0, "pol": "avg",
        }));
        assert_eq!(backwards, None);
    }
}
