//! Where a material's optical constants change piece, and which model gives them at a
//! wavelength.
//!
//! A table is piecewise: PCHIP is continuous in value and slope and jumps in curvature at a
//! knot, a linear table jumps in slope. So the group delay jumps at a knot of a linear table
//! and GDD and TOD at a knot of either. A formula is smooth to every order. The end of an
//! active dispersion fit inside its table is where the value itself steps.

use crate::interpolation::{Interpolation, Interpolator, KnotSide};
use crate::material::{Material, Source};
use serde_json::{Value, json};

/// The continuity order at the end of a fit inside its table: the value itself steps, so no
/// derivative, the value included, is continuous.
const FIT_EDGE_ORDER: i32 = -1;

/// The model of one of n and k.
#[derive(Clone, Debug, PartialEq)]
pub enum ModelPart {
    /// The dispersion fit the value is read from, as the record holds it.
    Fit(Value),
    /// A formula by its number.
    Formula(i64),
    /// A table and the rule it is read by.
    Table(Interpolation),
    /// A constant that is not zero.
    Constant,
    Zero,
    /// A linear mix of two materials, each read by a model of its own.
    Mixture,
    /// The absorbing layer of a rough surface, made from its two neighbours.
    Scatter,
}

impl ModelPart {
    /// Serialize this part in the `modelParts` format the window uses for its labels.
    pub fn to_json(&self) -> Value {
        match self {
            ModelPart::Fit(fit) => json!({ "kind": "fit", "fit": fit }),
            ModelPart::Formula(number) => json!({ "kind": "formula", "formulaNum": number }),
            ModelPart::Table(rule) => json!({
                "kind": "table",
                "interp": if *rule == Interpolation::Linear { "linear" } else { "pchip" },
            }),
            ModelPart::Constant => json!({ "kind": "constant" }),
            ModelPart::Zero => json!({ "kind": "zero" }),
            ModelPart::Mixture => json!({ "kind": "mixture" }),
            ModelPart::Scatter => json!({ "kind": "scatter" }),
        }
    }

    /// The lowest order of derivative that is discontinuous across a knot:
    /// 1 for a PCHIP table, 0 for a linear one, 3 for the
    /// rest, which are smooth to the third order.
    fn continuous_order(&self) -> i32 {
        match self {
            ModelPart::Table(Interpolation::Pchip) => 1,
            ModelPart::Table(Interpolation::Linear) => 0,
            _ => 3,
        }
    }

    /// The model's English name, which tells two models of a material apart.
    pub fn name(&self) -> String {
        match self {
            ModelPart::Fit(fit) => fit_name(fit),
            ModelPart::Formula(number) => formula_name(*number),
            ModelPart::Table(Interpolation::Pchip) => "Table (PCHIP)".to_string(),
            ModelPart::Table(Interpolation::Linear) => "Table (linear)".to_string(),
            ModelPart::Constant => "Constant".to_string(),
            ModelPart::Zero => "Zero".to_string(),
            ModelPart::Mixture => "Mixture".to_string(),
            ModelPart::Scatter => "Scatter layer".to_string(),
        }
    }
}

/// The names the Material Editor shows formulas under: Zemax uses 1 to 13, the general series
/// uses 101 to 106, and refractiveindex.info uses 200 + N.
const FORMULA_NAMES: [(i64, &str); 28] = [
    (1, "Schott"),
    (2, "Sellmeier 1"),
    (3, "Herzberger"),
    (4, "Sellmeier 2"),
    (5, "Conrady"),
    (6, "Sellmeier 3"),
    (7, "Handbook of Optics 1"),
    (8, "Handbook of Optics 2"),
    (9, "Sellmeier 4"),
    (10, "Extended"),
    (11, "Sellmeier 5"),
    (12, "Extended 2"),
    (13, "Extended 3"),
    (101, "Sellmeier (general)"),
    (102, "Cauchy"),
    (103, "OptiLayer Schott"),
    (104, "OptiLayer Hartmann"),
    (105, "OptiLayer Hartmann-2"),
    (106, "OptiLayer Drude"),
    (201, "Sellmeier"),
    (202, "Sellmeier-2"),
    (203, "Polynomial"),
    (204, "RefractiveIndex.INFO"),
    (205, "Cauchy"),
    (206, "Gases"),
    (207, "Herzberger"),
    (208, "Retro"),
    (209, "Exotic"),
];

/// The name of formula `number`, or `Formula N` for one with no name.
fn formula_name(number: i64) -> String {
    FORMULA_NAMES
        .iter()
        .find(|(n, _)| *n == number)
        .map_or_else(|| format!("Formula {number}"), |(_, name)| (*name).to_string())
}

/// Display name for a dispersion fit, including its wavelength range when available.
fn fit_name(fit: &Value) -> String {
    let range = fit
        .get("rangeNm")
        .and_then(Value::as_array)
        .map(|r| {
            let text = |i: usize| r.get(i).map_or(String::new(), number_text);
            format!("{}-{} nm", text(0), text(1))
        })
        .unwrap_or_default();
    if let Some(complex) = fit.get("complex").filter(|c| !c.is_null()) {
        let oscillators = complex
            .get("oscillators")
            .and_then(Value::as_array)
            .map_or(0, Vec::len);
        let drude = complex.get("kind").and_then(Value::as_str) == Some("drude") || oscillators == 0;
        let name = if drude {
            "Drude".to_string()
        } else {
            let noun = if oscillators == 1 { "oscillator" } else { "oscillators" };
            format!("Drude-Lorentz ({oscillators} {noun})")
        };
        return format!("Fit: {name}, {range}");
    }
    let component = |name: &str| fit.get(name).cloned().unwrap_or(Value::Null);
    let (n, k) = (component("n"), component("k"));
    let n_name = if n.get("kind").and_then(Value::as_str) == Some("sellmeier") {
        format!("{}-term Sellmeier", n.get("terms").map_or(String::new(), number_text))
    } else {
        let count = n.get("coefficients").and_then(Value::as_array).map_or(0, Vec::len);
        format!("{count}-term Cauchy")
    };
    let k_name = if k.get("kind").and_then(Value::as_str) == Some("zero") {
        "k = 0"
    } else {
        "Urbach k"
    };
    format!("Fit: {n_name}; {k_name}, {range}")
}

/// A JSON number written as JavaScript writes it: no decimal point for a whole number.
fn number_text(value: &Value) -> String {
    match value.as_f64() {
        Some(n) if n.fract() == 0.0 && n.abs() < 1e15 => format!("{}", n as i64),
        Some(n) => format!("{n}"),
        None => String::new(),
    }
}

/// The model a material is read with at one wavelength, and how smooth it is there.
#[derive(Clone, Debug, PartialEq)]
pub struct Model {
    pub n: ModelPart,
    pub k: ModelPart,
    /// The lowest order of derivative of n or k that is discontinuous at this wavelength's
    /// piece: 0 for a linear table, 1 for PCHIP, 3 where both are smooth, -1 at the end of a
    /// fit inside its table.
    pub continuous_order: i32,
}

impl Model {
    /// One line naming the model, the same for the same model of the same kind: the model of
    /// n, or `n: ...; k: ...` where they differ.
    pub fn name(&self) -> String {
        let (n, k) = (self.n.name(), self.k.name());
        if n == k { n } else { format!("n: {n}; k: {k}") }
    }
}

impl Material {
    /// The wavelengths in nm where the material's model changes piece, ascending: the interior
    /// knots of the tables n and k are read from, and the ends of an active dispersion fit
    /// strictly inside the table, where the value itself steps. The first and last knot of a
    /// table are the ends of the material's data and are not listed, nor is any knot inside
    /// the span a fit covers. None for a formula with no k table.
    pub fn knot_wavelengths_nm(&self) -> Vec<f64> {
        self.table_knots_nm(None)
    }

    /// Knots at which an interpolated constituent can make the requested
    /// derivative discontinuous, including the ends of an active fit.
    pub fn derivative_knots_nm(&self, order: u8) -> Vec<f64> {
        self.table_knots_nm(Some(order))
    }

    fn table_knots_nm(&self, order: Option<u8>) -> Vec<f64> {
        let (tables, scale, fit): (Vec<&Interpolator>, f64, _) = match &self.source {
            Source::Thermal { base, .. } => return base.table_knots_nm(order),
            Source::Table { n, k, fit } => (vec![n, k], 1.0, fit.as_ref()),
            Source::Formula { k: Some(k), .. } => (vec![k], 1000.0, None),
            Source::Formula { k: None, .. } => return Vec::new(),
            Source::Mix { first, fraction: 0.0, .. } if order.is_some() => {
                return first.table_knots_nm(order);
            }
            Source::Mix { second, fraction: 1.0, .. } if order.is_some() => {
                return second.table_knots_nm(order);
            }
            Source::Mix { first, second, .. } | Source::Scatter { first, second, .. } => {
                let mut knots = first.table_knots_nm(order);
                knots.extend(second.table_knots_nm(order));
                knots.sort_by(f64::total_cmp);
                knots.dedup();
                return knots;
            }
        };
        let mut knots: Vec<f64> = tables
            .iter()
            .filter(|table| order.is_none_or(|d| i32::from(d) > ModelPart::Table(table.rule()).continuous_order()))
            .map(|table| table.knots())
            .flat_map(|xs| xs.iter().skip(1).take(xs.len().saturating_sub(2)))
            .map(|knot| knot * scale)
            .collect();
        if let Some(fit) = fit {
            let [low, high] = fit.range_nm();
            knots.retain(|&knot| knot < low || knot > high);
            knots.extend(self.fit_edges_nm());
        }
        knots.sort_by(f64::total_cmp);
        knots.dedup();
        knots
    }

    /// The ends of the active fit strictly inside the table of n, ascending, once each.
    fn fit_edges_nm(&self) -> Vec<f64> {
        let Source::Table { n, fit: Some(fit), .. } = &self.source else {
            return Vec::new();
        };
        let [first, last] = n.extent();
        let mut edges: Vec<f64> = fit
            .range_nm()
            .into_iter()
            .filter(|&edge| edge > first && edge < last)
            .collect();
        edges.sort_by(f64::total_cmp);
        edges.dedup();
        edges
    }

    /// The built-in Air uses a Cauchy formula with the single coefficient 1.
    fn is_vacuum(&self) -> bool {
        let record = self.record();
        record.id == "Air" && record.formula_num == 102 && record.coefficients == [1.0]
    }

    /// Whether the active fit, not the table, gives the value at `lambda_nm`.
    fn reads_fit(&self, lambda_nm: f64, side: Option<KnotSide>) -> bool {
        match &self.source {
            Source::Table { fit: Some(fit), .. } => fit.reads(
                lambda_nm,
                side == Some(KnotSide::Left),
                side == Some(KnotSide::Right),
            ),
            _ => false,
        }
    }

    /// The model the material is read with at `lambda_nm`, with `side` as for
    /// [`Material::dispersion`].
    pub fn model_at(&self, lambda_nm: f64, side: Option<KnotSide>) -> Model {
        let (n, k) = match &self.source {
            Source::Thermal { base, .. } => return base.model_at(lambda_nm, side),
            Source::Table { .. } if self.reads_fit(lambda_nm, side) => {
                let fit = self.record().dispersion_fit.clone().unwrap_or(Value::Null);
                (ModelPart::Fit(fit.clone()), ModelPart::Fit(fit))
            }
            Source::Table { n, k, .. } => (ModelPart::Table(n.rule()), ModelPart::Table(k.rule())),
            Source::Formula { k, .. } => (
                if self.is_vacuum() {
                    ModelPart::Constant
                } else {
                    ModelPart::Formula(self.record().formula_num)
                },
                k.as_ref().map_or(ModelPart::Zero, |k| ModelPart::Table(k.rule())),
            ),
            Source::Mix { .. } => (ModelPart::Mixture, ModelPart::Mixture),
            Source::Scatter { .. } => (ModelPart::Scatter, ModelPart::Scatter),
        };
        Model { n, k, continuous_order: self.continuous_order_at(lambda_nm, side) }
    }

    /// The same for n alone, which is what the phase of a bulk slab depends on: a k that is a
    /// table does not make its phase jump. -1 at the end of a fit inside its table.
    pub fn phase_continuous_order_at(&self, lambda_nm: f64, side: Option<KnotSide>) -> i32 {
        match &self.source {
            Source::Thermal { base, .. } => base.phase_continuous_order_at(lambda_nm, side),
            Source::Table { n, .. } => {
                if self.fit_edges_nm().contains(&lambda_nm) {
                    FIT_EDGE_ORDER
                } else if self.reads_fit(lambda_nm, side) {
                    3
                } else {
                    ModelPart::Table(n.rule()).continuous_order()
                }
            }
            Source::Formula { .. } => 3,
            Source::Mix { first, second, .. } | Source::Scatter { first, second, .. } => first
                .phase_continuous_order_at(lambda_nm, side)
                .min(second.phase_continuous_order_at(lambda_nm, side)),
        }
    }

    /// The lowest order of derivative of n or k that is discontinuous across the piece of
    /// the model read at `lambda_nm`: see [`Model::continuous_order`].
    pub fn continuous_order_at(&self, lambda_nm: f64, side: Option<KnotSide>) -> i32 {
        match &self.source {
            Source::Thermal { base, .. } => base.continuous_order_at(lambda_nm, side),
            Source::Table { n, k, .. } => {
                if self.fit_edges_nm().contains(&lambda_nm) {
                    FIT_EDGE_ORDER
                } else if self.reads_fit(lambda_nm, side) {
                    3
                } else {
                    ModelPart::Table(n.rule())
                        .continuous_order()
                        .min(ModelPart::Table(k.rule()).continuous_order())
                }
            }
            Source::Formula { k, .. } => {
                k.as_ref().map_or(3, |k| ModelPart::Table(k.rule()).continuous_order())
            }
            Source::Mix { first, second, .. } | Source::Scatter { first, second, .. } => first
                .continuous_order_at(lambda_nm, side)
                .min(second.continuous_order_at(lambda_nm, side)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::record::MaterialRecord;

    fn table(rows: &[[f64; 3]], interp: Option<&str>) -> Material {
        let record = MaterialRecord {
            id: "t".into(),
            name: "T".into(),
            formula_num: -1,
            tab_data: rows.iter().map(|r| r.iter().map(|&v| Some(v)).collect()).collect(),
            interp: interp.map(String::from),
            ..MaterialRecord::default()
        };
        Material::from_record(record).unwrap()
    }

    #[test]
    fn a_table_lists_its_interior_knots_and_names_its_rule() {
        let rows = [[400.0, 2.0, 0.0], [500.0, 1.9, 0.0], [600.0, 1.8, 0.0], [700.0, 1.7, 0.0]];
        let pchip = table(&rows, None);
        assert_eq!(pchip.knot_wavelengths_nm(), vec![500.0, 600.0]);
        let model = pchip.model_at(550.0, None);
        assert_eq!(model.continuous_order, 1);
        assert_eq!(model.name(), "Table (PCHIP)");
        let linear = table(&rows, Some("linear"));
        assert_eq!(linear.model_at(550.0, None).continuous_order, 0);
        assert_eq!(linear.model_at(550.0, None).n.to_json(), json!({ "kind": "table", "interp": "linear" }));
    }

    #[test]
    fn a_fit_is_named_the_way_the_window_names_it() {
        let fit = json!({
            "rangeNm": [400, 700], "active": true,
            "n": { "kind": "sellmeier", "terms": 2, "coefficients": [1, 1, 1, 1, 1] },
            "k": { "kind": "zero", "coefficients": [] },
        });
        assert_eq!(fit_name(&fit), "Fit: 2-term Sellmeier; k = 0, 400-700 nm");
        let drude = json!({
            "rangeNm": [300.5, 900],
            "complex": { "kind": "drude-lorentz", "oscillators": [{}, {}] },
        });
        assert_eq!(fit_name(&drude), "Fit: Drude-Lorentz (2 oscillators), 300.5-900 nm");
    }
}
