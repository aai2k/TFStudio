use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tf_nk::Quantity;
use tf_refine::solve_full_rank_least_squares;

use crate::automation::measured::MeasuredCurve;

use super::fit::Family;
use super::{CallResult, Curves, Position, SURFACE, Worksheet, XY, error, text};

mod fitted;
mod mesh;
use fitted::{Constant, FitResult, fitted_samples};
use mesh::{hull, mesh};

#[derive(Clone, Copy, Default, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Method {
    #[default]
    Idw,
    Plane,
    Radial,
    Quadratic,
}

impl Method {
    fn terms(self) -> &'static [&'static str] {
        match self {
            Self::Idw => &[],
            Self::Plane => &["1", "x", "y"],
            Self::Radial => &["1", "x²+y²"],
            Self::Quadratic => &["1", "x", "y", "x²", "xy", "y²"],
        }
    }

    fn basis(self, [x, y]: XY) -> Vec<f64> {
        match self {
            Self::Idw => Vec::new(),
            Self::Plane => vec![1.0, x, y],
            Self::Radial => vec![1.0, x * x + y * y],
            Self::Quadratic => vec![1.0, x, y, x * x, x * y, y * y],
        }
    }
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(untagged)]
enum MapQuantity {
    Measured(Quantity),
    Fitted(Constant),
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Options {
    quantity: Option<MapQuantity>,
    family: Option<Family>,
    wavelength_nm: Option<f64>,
    #[serde(default)]
    conditions: Conditions,
    phase_center_deg: Option<f64>,
    #[serde(default)]
    fit_results: Vec<FitResult>,
    #[serde(default)]
    method: Method,
    #[serde(default)]
    mesh: bool,
}

#[derive(Clone, PartialEq, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Conditions {
    angle: Option<f64>,
    pol: Option<String>,
    side: Option<String>,
    delta_convention: Option<String>,
}

impl Conditions {
    fn of(curve: &MeasuredCurve<'_>, raw: &Value, q: Quantity) -> Self {
        Self {
            angle: Some(curve.aoi),
            pol: matches!(q, Quantity::T | Quantity::R).then(|| curve.pol.into()),
            side: Some(text(&raw["side"], "front").into()),
            delta_convention: (q == Quantity::Del)
                .then(|| text(&raw["deltaConvention"], "azzam").into()),
        }
    }

    fn matches(&self, acquired: &Self) -> bool {
        self.angle.is_none_or(|angle| acquired.angle == Some(angle))
            && self
                .pol
                .as_ref()
                .is_none_or(|pol| acquired.pol.as_ref() == Some(pol))
            && self
                .side
                .as_ref()
                .is_none_or(|side| acquired.side.as_ref() == Some(side))
            && self
                .delta_convention
                .as_ref()
                .is_none_or(|delta| acquired.delta_convention.as_ref() == Some(delta))
    }
}

#[derive(Clone, Copy, Serialize)]
struct Point {
    x: f64,
    y: f64,
    z: f64,
}

impl Point {
    fn xy(self) -> XY {
        [self.x, self.y]
    }
}

fn phase(value: f64, center: f64) -> f64 {
    center + (value - center + 180.0).rem_euclid(360.0) - 180.0
}

fn at_wavelength(points: &[(f64, f64)], nm: f64, delta: bool) -> Option<f64> {
    match points.binary_search_by(|point| point.0.total_cmp(&nm)) {
        Ok(i) => Some(points[i].1),
        Err(i) if i > 0 && i < points.len() => {
            let (lo, a) = points[i - 1];
            let (hi, b) = points[i];
            let change = if delta { phase(b - a, 0.0) } else { b - a };
            if delta && change.abs() == 180.0 {
                return None;
            }
            Some(a + change * (nm - lo) / (hi - lo))
        }
        _ => None,
    }
}

fn optical_point(
    row: &Position,
    raw: &Value,
    q: Quantity,
    nm: f64,
    options: &Options,
) -> Option<(Point, Conditions)> {
    let [x, y] = row.xy?;
    let delta = q == Quantity::Del;
    if delta && raw["cosDelta"] == true {
        return None;
    }
    let curve = MeasuredCurve::from(raw);
    let acquired = Conditions::of(&curve, raw, q);
    if !options.conditions.matches(&acquired) {
        return None;
    }
    let value = at_wavelength(&curve.points, nm, delta).filter(|v| v.is_finite())?;
    let z = match q {
        Quantity::Del => phase(value, options.phase_center_deg.unwrap_or(180.0)),
        Quantity::Psi => value,
        Quantity::R | Quantity::T => 100.0 * value,
    };
    Some((Point { x, y, z }, acquired))
}

fn wavelength(options: &Options) -> Result<f64, Value> {
    options.wavelength_nm.filter(|nm| *nm > 0.0).ok_or_else(|| {
        error(format!(
            "{SURFACE}: a spectral map needs a positive wavelengthNm"
        ))
    })
}

fn optical_samples(
    sheet: &Worksheet,
    curves: &Curves<'_>,
    q: Quantity,
    options: &Options,
) -> Result<(Vec<Point>, Option<Conditions>), Value> {
    let nm = wavelength(options)?;
    let mut samples = Vec::new();
    let mut groups = Vec::new();
    for (point, acquired) in sheet
        .positions
        .iter()
        .filter_map(|row| optical_point(row, curves.get(&row.refs, q)?, q, nm, options))
    {
        if !groups.contains(&acquired) {
            groups.push(acquired);
        }
        samples.push(point);
    }
    if groups.len() > 1 {
        return Err(error(format!(
            "{SURFACE}: choose one acquisition group with conditions from {}",
            json!(groups)
        )));
    }
    if q == Quantity::Del {
        let (low, high) = samples
            .iter()
            .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), p| {
                (lo.min(p.z), hi.max(p.z))
            });
        if high - low >= 180.0 {
            return Err(error(format!(
                "{SURFACE}: Δ spans at least 180 degrees on this branch. Choose another phaseCenterDeg or wavelengthNm."
            )));
        }
    }
    Ok((samples, groups.pop()))
}

fn average(points: Vec<Point>) -> Vec<Point> {
    let mut indices = HashMap::new();
    let mut entries: Vec<(Point, usize)> = Vec::new();
    let coordinate = |value: f64| {
        if value == 0.0 {
            "0.00000000".into()
        } else {
            format!("{value:.8}")
        }
    };
    for p in points {
        let index = *indices
            .entry((coordinate(p.x), coordinate(p.y)))
            .or_insert_with(|| {
                entries.push((p, 0));
                entries.len() - 1
            });
        let (mean, count) = &mut entries[index];
        *count += 1;
        mean.z += (p.z - mean.z) / *count as f64;
    }
    entries.into_iter().map(|(p, _)| p).collect()
}

struct Equation {
    method: Method,
    scale: f64,
    solution: Vec<f64>,
}

impl Equation {
    fn fit(points: &[Point], method: Method) -> Option<Self> {
        let scale = points
            .iter()
            .fold(0.0_f64, |max, p| max.max(p.x.abs()).max(p.y.abs()));
        let matrix: Vec<_> = points
            .iter()
            .map(|p| method.basis([p.x / scale, p.y / scale]))
            .collect();
        let values: Vec<_> = points.iter().map(|p| p.z).collect();
        let solution = solve_full_rank_least_squares(&matrix, &values)?;
        Some(Self {
            method,
            scale,
            solution,
        })
    }

    fn predict(&self, [x, y]: XY) -> f64 {
        self.method
            .basis([x / self.scale, y / self.scale])
            .iter()
            .zip(&self.solution)
            .map(|(a, b)| a * b)
            .sum()
    }

    fn coefficients(&self) -> Vec<f64> {
        let powers: &[i32] = match self.method {
            Method::Plane => &[0, 1, 1],
            Method::Radial => &[0, 2],
            Method::Quadratic => &[0, 1, 1, 2, 2, 2],
            Method::Idw => &[],
        };
        self.solution
            .iter()
            .zip(powers)
            .map(|(coef, power)| coef / self.scale.powi(*power))
            .collect()
    }
}

fn inverse_distance(points: &[Point], [x, y]: XY) -> f64 {
    let mut sum = 0.0;
    let mut total = 0.0;
    for p in points {
        let squared = (p.x - x).powi(2) + (p.y - y).powi(2);
        if squared == 0.0 {
            return p.z;
        }
        let weight = 1.0 / squared;
        sum += weight * p.z;
        total += weight;
    }
    sum / total
}

pub(super) fn run(sheet: &Worksheet, curves: &Curves<'_>, options: Options) -> CallResult {
    let (samples, conditions, unit) = match (options.quantity, options.family) {
        (Some(MapQuantity::Measured(q)), None) => {
            let (samples, conditions) = optical_samples(sheet, curves, q, &options)?;
            let unit = if matches!(q, Quantity::R | Quantity::T) {
                "%"
            } else {
                "deg"
            };
            (samples, conditions, unit)
        }
        (Some(MapQuantity::Fitted(q)), Some(family)) => (
            fitted_samples(
                sheet,
                family,
                &options.fit_results,
                Some((q, wavelength(&options)?)),
            )?,
            None,
            "1",
        ),
        (None, Some(family)) => (
            fitted_samples(sheet, family, &options.fit_results, None)?,
            None,
            "nm",
        ),
        _ => {
            return Err(error(format!(
                "{SURFACE}: use T/R/PSI/DEL with wavelengthNm, or family and fitResults for thickness, n or k. For n or k also give quantity and wavelengthNm"
            )));
        }
    };
    let count = samples.len();
    let points = average(samples);
    let hull = hull(&points);
    if hull.len() < 3 {
        return Err(error(format!(
            "{SURFACE}: at least three noncollinear positions with data are needed"
        )));
    }
    let equation = if matches!(options.method, Method::Idw) {
        None
    } else {
        Some(Equation::fit(&points, options.method).ok_or_else(|| {
            error(format!(
                "{SURFACE}: the positions do not determine this equation"
            ))
        })?)
    };
    let predict = |xy| match &equation {
        Some(equation) => equation.predict(xy),
        None => inverse_distance(&points, xy),
    };
    let mut answer = json!({ "geometry": sheet.geometry, "quantity": options.quantity,
        "family": options.family, "wavelengthNm": options.wavelength_nm, "conditions": conditions,
        "unit": unit, "method": options.method, "measurementCount": count,
        "points": points, "hull": hull });
    if let Some(equation) = &equation {
        let sum = points
            .iter()
            .map(|p| (equation.predict(p.xy()) - p.z).powi(2))
            .sum::<f64>();
        answer["equation"] = json!({ "terms": options.method.terms(), "coefficients": equation.coefficients(),
            "rms": (sum / points.len() as f64).sqrt(), "exactlyDetermined": points.len() == equation.solution.len() });
    }
    if options.mesh {
        answer["triangles"] = json!(mesh(&hull, predict));
    }
    Ok(answer)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn film_map(quantity: &str, nm: f64) -> CallResult {
        let mut sheet = super::super::worksheet(&json!({}), SURFACE)?;
        let mut results = Vec::new();
        for (i, xy) in [[0, 0], [1, 0], [0, 1], [1, 1]].iter().enumerate() {
            sheet
                .positions
                .push(serde_json::from_value(json!({"id":i.to_string(), "xy":xy})).unwrap());
            results.push(json!({
                "positionId":i.to_string(), "family":"photometry",
                "status": if i == 1 { "unresolved" } else { "fitted" },
                "thicknessNm": 200,
                "fit":{"active":true, "source":"measured R/T", "residuals":{},
                       "rangeNm":[400, if i == 3 { 480 } else { 800 }],
                       "n":{"kind":"cauchy","coefficients":[1.5, 0.01]},
                       "k":{"kind":"zero","coefficients":[]}}
            }));
        }
        results.push(
            json!({"positionId":"0", "family":"ellipsometry", "status":"fitted","thicknessNm":250}),
        );
        let options = serde_json::from_value(json!({
            "quantity":quantity, "family":"photometry", "wavelengthNm":nm, "fitResults":results
        }))
        .unwrap();
        run(&sheet, &Curves::new(&Value::Null), options)
    }

    #[test]
    fn maps_dispersion_in_band_and_keeps_zero_extinction_and_assumed_thickness_fits() {
        let n = film_map("n", 500.0).unwrap();
        assert_eq!(n["measurementCount"], 3);
        assert_eq!(n["points"][0]["z"], 1.54);
        assert_eq!(n["unit"], "1");
        let k = film_map("k", 480.0).unwrap();
        assert_eq!(k["measurementCount"], 4);
        assert_eq!(k["points"][0]["z"], 0.0);
        assert!(film_map("k", 801.0).is_err());
        assert!(film_map("n", 0.0).is_err());
    }

    #[test]
    fn recovers_quadratic_coefficients_and_rejects_dependent_columns() {
        let coefficients = [220.0, 0.2, -0.75, 0.04, 0.02, -0.03];
        let method = Method::Quadratic;
        let mut points = Vec::new();
        for x in [-18.0, 0.0, 18.0] {
            for y in [-12.0, 0.0, 12.0] {
                let z = method
                    .basis([x, y])
                    .iter()
                    .zip(coefficients)
                    .map(|(a, b)| a * b)
                    .sum();
                points.push(Point { x, y, z });
            }
        }
        let fit = Equation::fit(&points, method).unwrap();
        for (found, expected) in fit.coefficients().into_iter().zip(coefficients) {
            assert!((found - expected).abs() < 1e-10);
        }
        let boundary = hull(&points);
        assert_eq!(boundary.len(), 4);
        assert!(
            mesh(&boundary, |xy| fit.predict(xy))
                .iter()
                .flatten()
                .all(|p| p.x.abs() <= 18.0 && p.y.abs() <= 12.0)
        );
        assert!(Equation::fit(&points[..6], method).is_none());
    }

    #[test]
    fn samples_delta_along_the_short_arc_and_refuses_an_ambiguous_jump() {
        assert_eq!(
            at_wavelength(&[(500.0, 350.0), (600.0, 10.0)], 550.0, true),
            Some(360.0)
        );
        assert_eq!(
            at_wavelength(&[(500.0, 0.0), (600.0, 180.0)], 550.0, true),
            None
        );
        assert_eq!(
            at_wavelength(&[(500.0, 350.0), (600.0, 10.0)], 499.0, true),
            None
        );
    }
}
