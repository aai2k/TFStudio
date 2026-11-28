//! What the Coating Library shows of a coating, as `entryMetrics` of the JavaScript app
//! (`utils/coatingLibrary/entryProperties.js`) gives it: one value per design band for each band
//! statistic of the family (average, lowest, highest, over the bands the entry states), and a
//! figure or two for the whole coating, the centre and the width of a peak, of a notch, the edge
//! and the extinction ratio. The request carries the coating as a design, the statistics the
//! family reads (`properties`, pairs of channel and statistic) and the entry's `bands`, its
//! envelope `band`, `aoi` and `polarization`.
//!
//! A band statistic is the merit row of that name, as the specification reads it. A peak's centre
//! and width are the Central wavelength and FWHM checks the claims use; a notch's are read from
//! a fine scan around its dip.

use serde_json::{Value, json};
use std::sync::Arc;
use tf_design::Design;
use tf_materials::Catalogs;
use tf_merit::{
    BandScan, Channel, Context, Operand, Pol, band_crossings, evaluate_in, qualifier_results,
    with_fringe_sample_counts,
};
use tf_optics::{EvalMode, spectrum, wavelength_grid};

/// Points of the scan a notch and an edge are searched on: fine enough to place a crossing to a
/// fraction of a nanometre on a sub-nanometre passband.
const SCAN_POINTS: usize = 801;
/// The level a notch's walls are read at.
const NOTCH_LEVEL: f64 = 0.5;

struct Entry<'a> {
    design: &'a Design,
    aoi: f64,
    polarization: &'a str,
    bands: Vec<(f64, f64)>,
    band: (f64, f64),
}

/// One row of band statistics: a channel in one polarization, one value per band.
struct BandRow {
    channel: char,
    pol: String,
    stat: String,
    values: Vec<Option<f64>>,
}

fn number(value: Option<&Value>) -> Option<f64> {
    value.and_then(Value::as_f64).filter(|v| v.is_finite())
}

fn pair(value: &Value) -> Option<(f64, f64)> {
    let list = value.as_array()?;
    Some((number(list.first())?, number(list.get(1))?))
}

fn channel_of(letter: char) -> Channel {
    match letter {
        'R' => Channel::R,
        'A' => Channel::A,
        _ => Channel::T,
    }
}

fn pol_of(name: &str) -> Pol {
    match name {
        "s" => Pol::S,
        "p" => Pol::P,
        _ => Pol::Average,
    }
}

/// The statistics a band row reads, by their merit row suffix.
fn suffix(stat: &str) -> Option<&'static str> {
    match stat {
        "avg" => Some("AV"),
        "min" => Some("MN"),
        "max" => Some("MX"),
        _ => None,
    }
}

/// At an angle a coating is specified by s and p, so each band statistic of R or T is reported for
/// s, p and their average; absorptance stays in the entry's own polarization.
fn polarizations_for(entry: &Entry, channel: char) -> Vec<String> {
    if entry.aoi > 0.0 && channel != 'A' {
        vec!["s".into(), "p".into(), "avg".into()]
    } else {
        vec![entry.polarization.to_string()]
    }
}

fn band_rows(entry: &Entry, context: &Context, properties: &[(char, String)]) -> Vec<BandRow> {
    let mut rows = Vec::new();
    let mut operands = Vec::new();
    for (channel, stat) in properties {
        let Some(suffix) = suffix(stat) else { continue };
        for pol in polarizations_for(entry, *channel) {
            for (start, end) in &entry.bands {
                operands.push(Operand::from_value(&json!({
                    "id": "band", "enabled": true, "type": format!("{channel}{suffix}"),
                    "lambdaStart": start, "lambdaEnd": end, "aoi": entry.aoi, "pol": pol,
                    "target": 0, "weight": 1,
                })));
            }
            rows.push(BandRow {
                channel: *channel,
                pol,
                stat: stat.clone(),
                values: Vec::new(),
            });
        }
    }
    let operands = with_fringe_sample_counts(&operands, context);
    let values = evaluate_in(context, &operands).values;
    let per_row = entry.bands.len();
    for (r, row) in rows.iter_mut().enumerate() {
        row.values = values[r * per_row..(r + 1) * per_row]
            .iter()
            .map(|v| v.filter(|x| x.is_finite()))
            .collect();
    }
    rows
}

/// The band where a channel peaks (or dips), judged by the band extremes already read, so a centre
/// or a width is measured where the feature is.
fn feature_band(entry: &Entry, rows: &[BandRow], channel: char, dip: bool) -> (f64, f64) {
    let pol = if entry.aoi > 0.0 {
        "avg"
    } else {
        entry.polarization
    };
    let stat = if dip { "min" } else { "max" };
    let Some(row) = rows
        .iter()
        .find(|r| r.channel == channel && r.stat == stat && r.pol == pol)
    else {
        return entry.bands[0];
    };
    let mut best = 0;
    for (i, value) in row.values.iter().enumerate() {
        let better = match (value, row.values[best]) {
            (Some(v), Some(b)) => {
                if dip {
                    *v < b
                } else {
                    *v > b
                }
            }
            _ => false,
        };
        if better {
            best = i;
        }
    }
    entry.bands[best]
}

/// The value of one check on the coating, none where it has none.
fn check_value(entry: &Entry, overrides: Value) -> Option<f64> {
    let mut check = json!({
        "enabled": true, "aoi": entry.aoi, "pol": entry.polarization, "level": 0.5, "bandPoints": SCAN_POINTS,
        "cmp": "ge", "target": 0,
    });
    for (key, value) in overrides.as_object()? {
        check[key] = value.clone();
    }
    let result = qualifier_results(entry.design, &[check], false)
        .ok()?
        .remove(0);
    number(result.get("value"))
}

/// A stated band widened by three times its own width on each side: the half-maximum or 50 %
/// crossings that give a centre and a width lie outside the passband or the rejection band.
fn widened(band: (f64, f64)) -> (f64, f64) {
    let width = band.1 - band.0;
    ((band.0 - 3.0 * width).max(1.0), band.1 + 3.0 * width)
}

/// The wavelength where `values` rises through `level`, walking outward from sample `start` in
/// direction `step`.
fn crossing_from(
    lambda: &[f64],
    values: &[f64],
    start: usize,
    step: isize,
    level: f64,
) -> Option<f64> {
    let mut i = start as isize;
    while i + step >= 0 && ((i + step) as usize) < values.len() {
        let (a, b) = (values[i as usize], values[(i + step) as usize]);
        if a < level && b >= level {
            let (la, lb) = (lambda[i as usize], lambda[(i + step) as usize]);
            return Some(la + (lb - la) * (level - a) / (b - a));
        }
        i += step;
    }
    None
}

/// Centre and width of a notch: the dip is located inside the stated band, and the 50 % crossings
/// walking outward from it over the widened window. The centre is halfway between the crossings.
fn notch_figures(entry: &Entry, band: (f64, f64)) -> (Option<f64>, Option<f64>) {
    let (start, end) = widened(band);
    let step = (end - start) / (SCAN_POINTS - 1) as f64;
    let Ok(lambdas) = wavelength_grid(start, end, step) else {
        return (None, None);
    };
    let Ok(scan) = spectrum(entry.design, &lambdas, entry.aoi, EvalMode::Front) else {
        return (None, None);
    };
    let t = match entry.polarization {
        "s" => scan.s.transmittance,
        "p" => scan.p.transmittance,
        _ => scan.average().transmittance,
    };
    let mut at: Option<usize> = None;
    for (i, lambda) in lambdas.iter().enumerate() {
        if *lambda < band.0 || *lambda > band.1 {
            continue;
        }
        if at.is_none_or(|a| t[i] < t[a]) {
            at = Some(i);
        }
    }
    let Some(at) = at else { return (None, None) };
    match (
        crossing_from(&lambdas, &t, at, -1, NOTCH_LEVEL),
        crossing_from(&lambdas, &t, at, 1, NOTCH_LEVEL),
    ) {
        (Some(left), Some(right)) => (Some((left + right) / 2.0), Some(right - left)),
        _ => (None, None),
    }
}

/// A peak's centre and width through the Central wavelength and FWHM checks the claims use. The
/// centre is sought inside the stated band; the width on the smallest window around the band that
/// holds both half-maximum points: the band, then the band widened by one, two and three of its
/// widths each side. A wider window can hold a higher peak beside the passband, so a window whose
/// crossings do not bracket the centre is passed over.
fn peak_figures(
    entry: &Entry,
    context: &Context,
    band: (f64, f64),
    channel: char,
) -> (Option<f64>, Option<f64>) {
    let center = check_value(
        entry,
        json!({
            "kind": "CENTRAL_LAMBDA", "channel": channel.to_string(), "direction": "max",
            "lambdaStart": band.0, "lambdaEnd": band.1,
        }),
    );
    let Some(center) = center else {
        return (None, None);
    };
    let span = band.1 - band.0;
    for reach in [0.0, 1.0, 2.0, 3.0] {
        let scan = BandScan {
            channel: channel_of(channel),
            pol: pol_of(entry.polarization),
            aoi_deg: entry.aoi,
            lambda_start: (band.0 - reach * span).max(1.0),
            lambda_end: band.1 + reach * span,
            notch: false,
            level: Some(0.5),
            flag: None,
            band_points: None,
        };
        let Ok(crossings) = band_crossings(&scan, context) else {
            continue;
        };
        let left = crossings.left();
        let right = left.and_then(|_| crossings.right());
        if let (Some(left), Some(right)) = (left, right)
            && left <= center
            && center <= right
        {
            return (Some(center), Some(right - left));
        }
    }
    (Some(center), None)
}

fn extinction(rows: &[BandRow]) -> Option<f64> {
    let find = |pol: &str| {
        rows.iter()
            .find(|r| r.channel == 'T' && r.stat == "avg" && r.pol == pol)
    };
    let (p, s) = (find("p")?, find("s")?);
    let (p0, s0) = (
        p.values.first().copied().flatten()?,
        s.values.first().copied().flatten()?,
    );
    (s0 > 0.0).then(|| p0 / s0)
}

/// One whole-coating figure.
fn shape_row(
    entry: &Entry,
    context: &Context,
    rows: &[BandRow],
    channel: char,
    stat: &str,
) -> Value {
    let pol = entry.polarization;
    if stat == "extinction" {
        return json!({ "channel": "T", "pol": "avg", "stat": "extinction", "unit": "ratio", "value": extinction(rows) });
    }
    if stat == "edge" {
        // An edge lies between the stated bands, so it is searched over the whole envelope with the
        // edge check the claims use.
        let value = check_value(
            entry,
            json!({
                "kind": "EDGE_LAMBDA", "channel": channel.to_string(), "direction": "max",
                "lambdaStart": entry.band.0, "lambdaEnd": entry.band.1, "pol": pol,
            }),
        );
        return json!({ "channel": channel.to_string(), "pol": pol, "stat": stat, "unit": "nm", "value": value });
    }
    let dip = stat.starts_with("notch");
    let band = feature_band(entry, rows, channel, dip);
    let (center, width) = if dip {
        notch_figures(entry, band)
    } else {
        peak_figures(entry, context, band, channel)
    };
    let value = if stat == "center" || stat == "notch-center" {
        center
    } else {
        width
    };
    json!({ "channel": channel.to_string(), "pol": pol, "stat": stat, "unit": "nm", "value": value })
}

/// The properties of the coating in `payload`: `rows` with one value per band for each band
/// statistic, and `shape` with the figures of the whole coating.
pub(super) fn metrics(payload: Value, catalogs: Option<Arc<Catalogs>>) -> Result<Value, String> {
    let raw = payload.get("design").ok_or("The payload has no design.")?;
    let mut design = Design::from_json(&raw.to_string()).map_err(|e| e.to_string())?;
    design.catalogs = catalogs;
    let bands: Vec<(f64, f64)> = payload
        .get("bands")
        .and_then(Value::as_array)
        .map(|list| list.iter().filter_map(pair).collect())
        .filter(|list: &Vec<(f64, f64)>| !list.is_empty())
        .ok_or("The payload has no bands.")?;
    let entry = Entry {
        design: &design,
        aoi: number(payload.get("aoi")).unwrap_or(0.0),
        polarization: payload
            .get("polarization")
            .and_then(Value::as_str)
            .unwrap_or("avg"),
        band: payload.get("band").and_then(pair).unwrap_or(bands[0]),
        bands,
    };
    let properties: Vec<(char, String)> = payload
        .get("properties")
        .and_then(Value::as_array)
        .ok_or("The payload has no properties.")?
        .iter()
        .filter_map(|p| {
            Some((
                p.get(0)?.as_str()?.chars().next()?,
                p.get(1)?.as_str()?.to_string(),
            ))
        })
        .collect();
    let context = Context::new(&design).map_err(|e| e.to_string())?;
    let rows = band_rows(&entry, &context, &properties);
    let shape: Vec<Value> = properties
        .iter()
        .filter(|(_, stat)| suffix(stat).is_none())
        .map(|(channel, stat)| shape_row(&entry, &context, &rows, *channel, stat))
        .collect();
    Ok(json!({
        "rows": rows.iter().map(|r| json!({
            "channel": r.channel.to_string(), "pol": r.pol, "stat": r.stat, "unit": "%", "values": r.values,
        })).collect::<Vec<_>>(),
        "shape": shape,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The relative difference of two values, a value of 1 or less taken against 1.
    fn off(a: f64, b: f64) -> f64 {
        (a - b).abs() / b.abs().max(1.0)
    }

    fn same(ours: &Value, theirs: &Value, tolerance: f64, at: &str) {
        match (ours.as_f64(), theirs.as_f64()) {
            (Some(a), Some(b)) => assert!(off(a, b) <= tolerance, "{at}: {a} here, {b} there"),
            (None, None) => {}
            (a, b) => panic!("{at}: {a:?} here, {b:?} there"),
        }
    }

    #[test]
    fn a_coatings_properties_are_the_javascript_apps() {
        let path =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/data/entry_metrics.json");
        let file: Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
        let records = file["records"].as_array().unwrap();
        assert!(records.len() >= 13);
        let mut compared = 0;
        for record in records {
            let name = record["name"].as_str().unwrap();
            let theirs = &record["expected"];
            let ours =
                metrics(record["request"].clone(), None).unwrap_or_else(|e| panic!("{name}: {e}"));
            let (rows, shape) = (
                ours["rows"].as_array().unwrap(),
                ours["shape"].as_array().unwrap(),
            );
            assert_eq!(
                rows.len(),
                theirs["rows"].as_array().unwrap().len(),
                "{name}: rows"
            );
            for (r, (a, b)) in rows
                .iter()
                .zip(theirs["rows"].as_array().unwrap())
                .enumerate()
            {
                for field in ["channel", "pol", "stat", "unit"] {
                    assert_eq!(a[field], b[field], "{name} row {r}: {field}");
                }
                for (i, (x, y)) in a["values"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .zip(b["values"].as_array().unwrap())
                    .enumerate()
                {
                    same(x, y, 1e-7, &format!("{name} row {r} band {i}"));
                    compared += 1;
                }
            }
            assert_eq!(
                shape.len(),
                theirs["shape"].as_array().unwrap().len(),
                "{name}: shape"
            );
            for (r, (a, b)) in shape
                .iter()
                .zip(theirs["shape"].as_array().unwrap())
                .enumerate()
            {
                for field in ["channel", "pol", "stat", "unit"] {
                    assert_eq!(a[field], b[field], "{name} figure {r}: {field}");
                }
                // A peak found to about 1e-6 nm; where the curve is flat the two programs settle on
                // different points of the flat stretch.
                same(
                    &a["value"],
                    &b["value"],
                    1e-4,
                    &format!("{name} figure {r} ({})", a["stat"]),
                );
                compared += 1;
            }
        }
        println!("{compared} values of {} coatings", records.len());
    }
}
