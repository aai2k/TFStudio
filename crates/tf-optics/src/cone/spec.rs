//! The cone specification and the intensity across it.
//!
//! A cone is given by its half angle, or by a numerical aperture or an f-number that
//! converts to one: NA = n0 sin(theta), f/# = 1 / (2 NA), so theta = asin(1 / (2 n0 f/#)),
//! with n0 the index of the incident medium.

use serde_json::Value;
use std::f64::consts::PI;

pub(crate) const DEG: f64 = PI / 180.0;
pub(crate) const RAD: f64 = 180.0 / PI;

/// How the intensity falls across the cone.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Distribution {
    /// Constant radiance.
    Uniform,
    /// Cosine-projected: proportional to cos(alpha), alpha the ray's angle to the axis.
    Lambertian,
    /// Linear between the rows of a table of intensity against angle from the axis.
    User,
}

/// One row of a user intensity table.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct IntensityRow {
    /// Angle from the cone's axis, in degrees.
    pub theta_deg: f64,
    pub intensity: f64,
}

/// A cone of incidence angles, as a design holds it in its `cone` field.
#[derive(Clone, Debug, PartialEq)]
pub struct ConeSpec {
    pub enabled: bool,
    /// Half angle of the cone, in degrees.
    pub half_angle_deg: f64,
    pub distribution: Distribution,
    /// Intervals of the quadrature rule to start from, 2 to 200.
    pub grid_points: usize,
    /// The table of a `User` distribution, ascending in angle. `None` when the design has none.
    pub user_table: Option<Vec<IntensityRow>>,
    /// Index of the incident medium the numerical aperture and the f-number convert with.
    pub n0: f64,
}

/// Half angle in degrees of the cone of numerical aperture `na` in a medium of index `n0`.
pub fn half_angle_from_na(na: f64, n0: f64) -> f64 {
    (na / n0).clamp(-1.0, 1.0).asin() * RAD
}

/// Half angle in degrees of the cone of f-number `f_number` in a medium of index `n0`.
pub fn half_angle_from_f_number(f_number: f64, n0: f64) -> f64 {
    half_angle_from_na(
        if f_number > 0.0 {
            1.0 / (2.0 * f_number)
        } else {
            0.0
        },
        n0,
    )
}

/// What JavaScript's `!!` makes of a field.
fn truthy(value: Option<&Value>) -> bool {
    match value {
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|x| x != 0.0 && !x.is_nan()),
        Some(Value::String(s)) => !s.is_empty(),
        Some(Value::Array(_) | Value::Object(_)) => true,
        Some(Value::Null) | None => false,
    }
}

/// What JavaScript's unary plus makes of a value; NaN where it makes none.
fn plus(value: &Value) -> f64 {
    match value {
        Value::Number(n) => n.as_f64().unwrap_or(f64::NAN),
        Value::Bool(b) => f64::from(u8::from(*b)),
        Value::Null => 0.0,
        Value::String(s) if s.trim().is_empty() => 0.0,
        Value::String(s) => s.trim().parse().unwrap_or(f64::NAN),
        Value::Array(_) | Value::Object(_) => f64::NAN,
    }
}

/// A field that is present and not null (`value != null`), read with a unary plus.
fn number(value: Option<&Value>) -> Option<f64> {
    value.filter(|v| !v.is_null()).map(plus)
}

impl ConeSpec {
    /// Reads the `cone` of a design: the half angle
    /// named directly wins over a numerical aperture, which wins over an f-number; none is
    /// a half angle of zero. An absent or non-object cone is disabled.
    pub fn from_json(raw: Option<&Value>) -> ConeSpec {
        let empty = serde_json::Map::new();
        let raw = raw.and_then(Value::as_object).unwrap_or(&empty);
        let field = |name: &str| number(raw.get(name));
        let n0 = field("n0").unwrap_or(1.0);
        let half_angle_deg = if let Some(degrees) = field("halfAngleDeg") {
            degrees
        } else if let Some(na) = field("na") {
            half_angle_from_na(na, n0)
        } else if let Some(f_number) = field("fNumber") {
            half_angle_from_f_number(f_number, n0)
        } else {
            0.0
        };
        let distribution = match raw.get("distribution").and_then(Value::as_str) {
            Some("lambertian") => Distribution::Lambertian,
            Some("user") => Distribution::User,
            _ => Distribution::Uniform,
        };
        let grid = field("gridPoints").unwrap_or(15.0).round();
        let grid_points = if grid >= 2.0 {
            grid.min(200.0) as usize
        } else {
            2
        };
        let user_table = raw.get("userTable").and_then(Value::as_array).map(|rows| {
            let mut table: Vec<IntensityRow> = rows
                .iter()
                .filter_map(|row| {
                    let read = |name: &str| row.get(name).map_or(f64::NAN, plus);
                    let (theta_deg, intensity) = (read("theta"), read("intensity"));
                    (theta_deg.is_finite() && intensity.is_finite()).then_some(IntensityRow {
                        theta_deg,
                        intensity,
                    })
                })
                .collect();
            table.sort_by(|a, b| a.theta_deg.total_cmp(&b.theta_deg));
            table
        });
        ConeSpec {
            enabled: truthy(raw.get("enabled")),
            half_angle_deg,
            distribution,
            grid_points,
            user_table,
            n0,
        }
    }

    /// Whether the cone spreads the beam. When it does not, callers stay on the single-angle
    /// path, which is the same computation as no cone at all.
    pub fn is_active(&self) -> bool {
        self.enabled && self.half_angle_deg > 0.0 && self.grid_points >= 2
    }

    /// The intensity I(alpha) at angle `alpha_rad` from the axis.
    pub(crate) fn intensity(&self, alpha_rad: f64) -> f64 {
        match (self.distribution, &self.user_table) {
            (Distribution::Lambertian, _) => alpha_rad.cos(),
            (Distribution::User, Some(table)) if !table.is_empty() => {
                user_intensity(table, alpha_rad)
            }
            _ => 1.0,
        }
    }

    /// The user table the intensity is read from, when the distribution is `User` and has rows.
    pub(crate) fn table(&self) -> Option<&[IntensityRow]> {
        match (self.distribution, &self.user_table) {
            (Distribution::User, Some(table)) if !table.is_empty() => Some(table),
            _ => None,
        }
    }
}

/// The piecewise-linear intensity of a user table at angle `alpha_rad` from the axis, held
/// flat past the ends of the table. Values are only sampled inside the cone, so the intensity
/// of zero outside it is the integration bounds' doing, not the table's.
fn user_intensity(table: &[IntensityRow], alpha_rad: f64) -> f64 {
    let t = alpha_rad * RAD;
    let n = table.len();
    if t <= table[0].theta_deg {
        return table[0].intensity;
    }
    if t >= table[n - 1].theta_deg {
        return table[n - 1].intensity;
    }
    let (mut lo, mut hi) = (0, n - 1);
    while hi - lo > 1 {
        let mid = (lo + hi) >> 1;
        if table[mid].theta_deg <= t {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    let (a, b) = (table[lo], table[hi]);
    let f = (t - a.theta_deg) / (b.theta_deg - a.theta_deg);
    a.intensity + (b.intensity - a.intensity) * f
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_half_angle_comes_from_the_field_the_design_names_first() {
        let half = |cone: Value| ConeSpec::from_json(Some(&cone)).half_angle_deg;
        assert_eq!(half(json!({ "halfAngleDeg": 8 })), 8.0);
        assert_eq!(half(json!({ "halfAngleDeg": 0, "na": 0.3 })), 0.0);
        assert!((half(json!({ "na": 0.5 })) - 30.0).abs() < 1e-12);
        // f/# = 1 / (2 NA): f/1 is NA 0.5.
        assert!((half(json!({ "fNumber": 1 })) - 30.0).abs() < 1e-12);
        assert_eq!(half(json!({ "fNumber": 0 })), 0.0);
        // In a medium of index 1.5 the same aperture is a narrower cone.
        assert!((half(json!({ "na": 0.75, "n0": 1.5 })) - 30.0).abs() < 1e-12);
        assert_eq!(half(json!({})), 0.0);
    }

    #[test]
    fn a_cone_is_active_when_enabled_and_wider_than_nothing() {
        let active = |cone: Value| ConeSpec::from_json(Some(&cone)).is_active();
        assert!(active(json!({ "enabled": true, "halfAngleDeg": 5 })));
        assert!(!active(json!({ "enabled": false, "halfAngleDeg": 5 })));
        assert!(!active(json!({ "enabled": true, "halfAngleDeg": 0 })));
        assert!(!ConeSpec::from_json(None).is_active());
        assert!(!ConeSpec::from_json(Some(&json!(null))).is_active());
    }

    #[test]
    fn the_grid_is_rounded_into_range_and_the_table_sorted_and_cleaned() {
        let spec = |cone: Value| ConeSpec::from_json(Some(&cone));
        assert_eq!(spec(json!({})).grid_points, 15);
        assert_eq!(spec(json!({ "gridPoints": 1 })).grid_points, 2);
        assert_eq!(spec(json!({ "gridPoints": 999 })).grid_points, 200);
        assert_eq!(spec(json!({ "gridPoints": 7.6 })).grid_points, 8);
        let table = spec(json!({
            "distribution": "user",
            "userTable": [
                { "theta": 12, "intensity": 40 }, { "theta": 0, "intensity": 100 },
                { "theta": "6", "intensity": 80 }, { "theta": "x", "intensity": 1 },
                { "intensity": 5 },
            ],
        }))
        .user_table
        .unwrap();
        let angles: Vec<f64> = table.iter().map(|r| r.theta_deg).collect();
        assert_eq!(angles, [0.0, 6.0, 12.0]);
    }

    #[test]
    fn a_user_table_is_linear_between_rows_and_flat_past_its_ends() {
        let table = [
            IntensityRow {
                theta_deg: 0.0,
                intensity: 100.0,
            },
            IntensityRow {
                theta_deg: 6.0,
                intensity: 80.0,
            },
            IntensityRow {
                theta_deg: 12.0,
                intensity: 40.0,
            },
        ];
        let at = |degrees: f64| user_intensity(&table, degrees * DEG);
        assert_eq!(at(-1.0), 100.0);
        assert!((at(3.0) - 90.0).abs() < 1e-12);
        assert!((at(9.0) - 60.0).abs() < 1e-12);
        assert_eq!(at(20.0), 40.0);
    }
}
