//! The dispersion models a film's n and k are fitted with, their fits to tabulated n and k, and
//! the parameter vector a model is refined through against a measured spectrum.
//!
//! A dielectric is a component for n and one for k, with the wavelength `w` in um:
//!
//! | kind | value |
//! |---|---|
//! | `zero` | 0 |
//! | `cauchy` | `sum_i c_i w^(-2 i)` |
//! | `sellmeier` | `sqrt(c_0 + sum_t c_(2t+1) w^2 / (w^2 - c_(2t+2)))`, NaN where the radicand is not positive |
//! | `urbach` | `c_0 exp(c_1 / w + c_2 w)` |
//!
//! and k is held at 0 or above. A metal is the Lorentz-Drude dielectric function of A. D. Rakic
//! et al., Applied Optics 37, 5271-5283 (1998), `eps(E) = eps_inf - Wp^2 / (E^2 + i G E) + sum_j
//! f_j / (E_j^2 - E^2 - i G_j E)` with the photon energy E in eV, signs conjugated for the
//! `n + ik` and `exp(-i w t)` convention, whose principal square root is `n + ik`.

use crate::lsq::{levenberg_marquardt, solve_qr, sum_squares};
use crate::numeric::{ascending, max, max_of, min, min_of};
use serde::{Deserialize, Serialize};

/// `hc` in eV um.
const HC_EV_UM: f64 = 1.239_841_984;

/// A term is kept only when it cuts the RMS residual by at least this share. Past that the
/// extra freedom follows the rounding of the data rather than the material's dispersion.
pub(crate) const TERM_GAIN: f64 = 0.1;

/// Most oscillators a metal fit is built from; Rakic's models of the coinage metals use five
/// over the visible and near infrared.
const MAX_OSCILLATORS: usize = 5;

/// A tabulated point: wavelength in nm, n and k.
pub(crate) type Row = [f64; 3];

/// Why a model could not be fitted to the rows.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum FitError {
    /// The rows cannot determine the model's coefficients.
    Singular,
    /// Fewer than four rows, or fewer than four inside the fitted range.
    TooFewRows,
}

/// The index models a characterization is asked for.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum IndexModel {
    Cauchy,
    Sellmeier,
    Drude,
    DrudeLorentz,
}

impl IndexModel {
    /// The model a name asks for; a name it does not know is fitted as Cauchy.
    pub fn from_name(name: &str) -> IndexModel {
        match name {
            "sellmeier" => IndexModel::Sellmeier,
            "drude" => IndexModel::Drude,
            "drude-lorentz" => IndexModel::DrudeLorentz,
            _ => IndexModel::Cauchy,
        }
    }

    /// Whether the model describes a metal, and so is fitted as one complex dispersion.
    pub fn is_metal(self) -> bool {
        matches!(self, IndexModel::Drude | IndexModel::DrudeLorentz)
    }

    /// The term counts a dielectric model is fitted at.
    pub(crate) fn term_range(self) -> (usize, usize) {
        if self == IndexModel::Sellmeier {
            (1, 3)
        } else {
            (2, 6)
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ComponentKind {
    Zero,
    Cauchy,
    Sellmeier,
    Urbach,
}

/// n or k of a dielectric.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Component {
    pub kind: ComponentKind,
    pub coefficients: Vec<f64>,
    /// The number of Sellmeier terms.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub terms: Option<usize>,
}

impl Component {
    fn zero() -> Component {
        Component {
            kind: ComponentKind::Zero,
            coefficients: Vec::new(),
            terms: None,
        }
    }

    /// The component at `lambda_nm`.
    pub fn value(&self, lambda_nm: f64) -> f64 {
        let w = lambda_nm / 1000.0;
        let c = |i: usize| self.coefficients.get(i).copied().unwrap_or(f64::NAN);
        match self.kind {
            ComponentKind::Zero => 0.0,
            ComponentKind::Urbach => c(0) * (c(1) / w + c(2) * w).exp(),
            ComponentKind::Cauchy => self
                .coefficients
                .iter()
                .enumerate()
                .fold(0.0, |sum, (order, coefficient)| {
                    sum + coefficient * w.powf(-2.0 * order as f64)
                }),
            ComponentKind::Sellmeier => {
                sellmeier_value(&self.coefficients, w, self.terms.unwrap_or(0), None)
            }
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum MetalKind {
    #[serde(rename = "drude")]
    Drude,
    #[serde(rename = "drude-lorentz")]
    DrudeLorentz,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Oscillator {
    pub strength_ev2: f64,
    pub resonance_ev: f64,
    pub damping_ev: f64,
}

/// The Lorentz-Drude model of a metal.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MetalModel {
    pub kind: MetalKind,
    pub epsilon_infinity: f64,
    pub plasma_energy_ev: f64,
    pub drude_damping_ev: f64,
    pub oscillators: Vec<Oscillator>,
}

type Complex = (f64, f64);

fn divide(a: Complex, b: Complex) -> Complex {
    let divisor = b.0 * b.0 + b.1 * b.1;
    (
        (a.0 * b.0 + a.1 * b.1) / divisor,
        (a.1 * b.0 - a.0 * b.1) / divisor,
    )
}

fn multiply(a: Complex, b: Complex) -> Complex {
    (a.0 * b.0 - a.1 * b.1, a.0 * b.1 + a.1 * b.0)
}

/// The square root with both parts taken as positive.
fn sqrt_positive(value: Complex) -> Complex {
    let magnitude = value.0.hypot(value.1);
    (
        max(0.0, (magnitude + value.0) / 2.0).sqrt(),
        max(0.0, (magnitude - value.0) / 2.0).sqrt(),
    )
}

impl MetalModel {
    fn dielectric_at(&self, energy_ev: f64) -> Complex {
        let energy_squared = energy_ev * energy_ev;
        let drude = divide(
            (self.plasma_energy_ev * self.plasma_energy_ev, 0.0),
            (energy_squared, self.drude_damping_ev * energy_ev),
        );
        let mut epsilon = (self.epsilon_infinity - drude.0, -drude.1);
        for o in &self.oscillators {
            let lorentz = divide(
                (o.strength_ev2, 0.0),
                (
                    o.resonance_ev * o.resonance_ev - energy_squared,
                    -o.damping_ev * energy_ev,
                ),
            );
            epsilon = (epsilon.0 + lorentz.0, epsilon.1 + lorentz.1);
        }
        epsilon
    }

    /// n and k at `lambda_nm`.
    pub fn nk(&self, lambda_nm: f64) -> (f64, f64) {
        sqrt_positive(self.dielectric_at(HC_EV_UM / (lambda_nm / 1000.0)))
    }
}

/// RMS and largest residual of a model over the rows, and how many rows.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Summary {
    pub rms: f64,
    pub max: f64,
    pub points: usize,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct FitResiduals {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub n: Option<Summary>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub k: Option<Summary>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum FitModel {
    Complex { complex: MetalModel },
    Components { n: Component, k: Component },
}

/// A dispersion fit as a material holds it under `dispersionFit`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Fit {
    pub active: bool,
    pub range_nm: [f64; 2],
    #[serde(flatten)]
    pub model: FitModel,
    pub source: String,
    pub residuals: FitResiduals,
}

impl Fit {
    /// n and k at `lambda_nm`; k is held at 0 or above.
    pub fn nk(&self, lambda_nm: f64) -> (f64, f64) {
        match &self.model {
            FitModel::Complex { complex } => complex.nk(lambda_nm),
            FitModel::Components { n, k } => (n.value(lambda_nm), max(0.0, k.value(lambda_nm))),
        }
    }

    /// The metal model, for a fit of a metal.
    pub fn metal(&self) -> Option<&MetalModel> {
        match &self.model {
            FitModel::Complex { complex } => Some(complex),
            FitModel::Components { .. } => None,
        }
    }

    /// The extinction component, for a fit of a dielectric.
    pub(crate) fn extinction(&self) -> Option<&Component> {
        match &self.model {
            FitModel::Complex { .. } => None,
            FitModel::Components { k, .. } => Some(k),
        }
    }
}

fn residual_summary(rows: &[Row], evaluate: impl Fn(f64) -> f64, value_index: usize) -> Summary {
    let mut sum_squared = 0.0;
    let mut largest: f64 = 0.0;
    for row in rows {
        let error = evaluate(row[0]) - row[value_index];
        sum_squared += error * error;
        largest = max(largest, error.abs());
    }
    Summary {
        rms: (sum_squared / rows.len().max(1) as f64).sqrt(),
        max: largest,
        points: rows.len(),
    }
}

fn valid_rows(rows: &[Row], range_nm: [f64; 2]) -> Vec<Row> {
    let low = min(range_nm[0], range_nm[1]);
    let high = max(range_nm[0], range_nm[1]);
    rows.iter()
        .filter(|row| row[0] >= low && row[0] <= high && row.iter().all(|value| value.is_finite()))
        .copied()
        .collect()
}

/// Rows a fit needs before the simplest model has more data than parameters.
const MINIMUM_FIT_ROWS: usize = 4;

/// The rows inside the fitted range, and the range, or why they cannot be fitted.
fn rows_to_fit(rows: &[Row], range_nm: Option<[f64; 2]>) -> Result<(Vec<Row>, [f64; 2]), FitError> {
    let wavelengths: Vec<f64> = rows
        .iter()
        .map(|row| row[0])
        .filter(|w| w.is_finite())
        .collect();
    if wavelengths.len() < MINIMUM_FIT_ROWS {
        return Err(FitError::TooFewRows);
    }
    let range = range_nm.unwrap_or_else(|| {
        [
            min_of(wavelengths.iter().copied()),
            max_of(wavelengths.iter().copied()),
        ]
    });
    let selected = valid_rows(rows, range);
    if selected.len() < MINIMUM_FIT_ROWS {
        return Err(FitError::TooFewRows);
    }
    Ok((selected, range))
}

fn ordered(range_nm: [f64; 2]) -> [f64; 2] {
    [min(range_nm[0], range_nm[1]), max(range_nm[0], range_nm[1])]
}

fn fit_cauchy(rows: &[Row], terms: usize) -> Result<Component, FitError> {
    let matrix: Vec<Vec<f64>> = rows
        .iter()
        .map(|row| {
            (0..terms)
                .map(|order| (row[0] / 1000.0).powf(-2.0 * order as f64))
                .collect()
        })
        .collect();
    let values: Vec<f64> = rows.iter().map(|row| row[1]).collect();
    let solved = solve_qr(&matrix, &values).ok_or(FitError::Singular)?;
    Ok(Component {
        kind: ComponentKind::Cauchy,
        coefficients: solved.solution,
        terms: None,
    })
}

/// The Sellmeier index; NaN for a pole inside `range_squared` (in um^2) or a radicand that is
/// not positive.
fn sellmeier_value(
    parameters: &[f64],
    wavelength_um: f64,
    terms: usize,
    range_squared: Option<[f64; 2]>,
) -> f64 {
    let p = |i: usize| parameters.get(i).copied().unwrap_or(f64::NAN);
    let wavelength_squared = wavelength_um * wavelength_um;
    let mut n_squared = p(0);
    for term in 0..terms {
        let strength = p(1 + 2 * term);
        let pole = p(2 + 2 * term);
        if let Some([low, high]) = range_squared
            && pole > low
            && pole < high
        {
            return f64::NAN;
        }
        n_squared += strength * wavelength_squared / (wavelength_squared - pole);
    }
    if n_squared > 0.0 {
        n_squared.sqrt()
    } else {
        f64::NAN
    }
}

/// A start for a Sellmeier fit: poles below, above and far outside the band, strengths from
/// the linear fit of n^2 with the poles held.
fn initial_sellmeier(rows: &[Row], terms: usize) -> Vec<f64> {
    let wavelengths: Vec<f64> = rows.iter().map(|row| row[0] / 1000.0).collect();
    let low = min_of(wavelengths.iter().copied());
    let high = max_of(wavelengths.iter().copied());
    let mut poles = vec![
        (0.7 * low).powi(2),
        (1.35 * high).powi(2),
        -(0.5 * (low + high)).powi(2),
    ];
    while poles.len() < terms {
        let next = -(((poles.len() + 1) as f64 * high).powi(2));
        poles.push(next);
    }
    let matrix: Vec<Vec<f64>> = rows
        .iter()
        .map(|row| {
            let squared = (row[0] / 1000.0).powi(2);
            std::iter::once(1.0)
                .chain(poles[..terms].iter().map(|pole| squared / (squared - pole)))
                .collect()
        })
        .collect();
    let values: Vec<f64> = rows.iter().map(|row| row[1] * row[1]).collect();
    let linear = solve_qr(&matrix, &values).map(|solved| solved.solution);
    let at = |i: usize, otherwise: f64| linear.as_ref().map_or(otherwise, |l| l[i]);
    let mut parameters = vec![at(0, 1.0)];
    for (term, pole) in poles.iter().enumerate().take(terms) {
        parameters.push(at(term + 1, 0.1));
        parameters.push(*pole);
    }
    parameters
}

fn fit_sellmeier(rows: &[Row], terms: usize, range_nm: [f64; 2]) -> Result<Component, FitError> {
    if terms == 1 {
        return fit_one_term_sellmeier(rows, range_nm);
    }
    let [low, high] = ordered(range_nm);
    let low_squared = (low / 1000.0).powi(2);
    let high_squared = (high / 1000.0).powi(2);
    let range_squared = [low_squared * (1.0 - 1e-9), high_squared * (1.0 + 1e-9)];
    let initial = initial_sellmeier(rows, terms);
    let residual = |parameters: &[f64]| -> Vec<f64> {
        rows.iter()
            .map(|row| {
                let predicted =
                    sellmeier_value(parameters, row[0] / 1000.0, terms, Some(range_squared));
                if predicted.is_finite() {
                    predicted - row[1]
                } else {
                    1e6
                }
            })
            .collect()
    };
    Ok(Component {
        kind: ComponentKind::Sellmeier,
        coefficients: levenberg_marquardt(&initial, &residual, 80, None),
        terms: Some(terms),
    })
}

/// The linear fit of n^2 with one Sellmeier pole held, and its squared residual in n.
fn one_term_at_pole(rows: &[Row], pole: f64) -> (f64, Option<[f64; 3]>) {
    let matrix: Vec<Vec<f64>> = rows
        .iter()
        .map(|row| {
            let squared = (row[0] / 1000.0).powi(2);
            vec![1.0, squared / (squared - pole)]
        })
        .collect();
    let values: Vec<f64> = rows.iter().map(|row| row[1] * row[1]).collect();
    let Some(solved) = solve_qr(&matrix, &values) else {
        return (f64::INFINITY, None);
    };
    let coefficients = [solved.solution[0], solved.solution[1], pole];
    let cost = rows.iter().fold(0.0, |sum, row| {
        let error = sellmeier_value(&coefficients, row[0] / 1000.0, 1, None) - row[1];
        sum + error * error
    });
    (cost, Some(coefficients))
}

fn golden_section_minimum(mut left: f64, mut right: f64, objective: impl Fn(f64) -> f64) -> f64 {
    let ratio = (5.0_f64.sqrt() - 1.0) / 2.0;
    let mut c = right - ratio * (right - left);
    let mut d = left + ratio * (right - left);
    let mut fc = objective(c);
    let mut fd = objective(d);
    for _ in 0..100 {
        if fc < fd {
            right = d;
            d = c;
            fd = fc;
            c = right - ratio * (right - left);
            fc = objective(c);
        } else {
            left = c;
            c = d;
            fc = fd;
            d = left + ratio * (right - left);
            fd = objective(d);
        }
    }
    (left + right) / 2.0
}

/// One Sellmeier term: the pole that fits best, from a scan below, inside and above the band
/// closed in by a golden-section search between the scan's neighbours of the best.
fn fit_one_term_sellmeier(rows: &[Row], range_nm: [f64; 2]) -> Result<Component, FitError> {
    let [low, high] = ordered(range_nm);
    let low_squared = (low / 1000.0).powi(2);
    let high_squared = (high / 1000.0).powi(2);
    let samples = 300;
    let mut candidates = Vec::with_capacity(3 * (samples + 1));
    for index in 0..=samples {
        let fraction = index as f64 / samples as f64;
        candidates.push(low_squared * 0.999 * fraction.powi(3));
        candidates.push(-high_squared * (10.0_f64.powf(3.0 * fraction) - 1.0));
        candidates.push(high_squared * (1.001 + 10.0_f64.powf(3.0 * fraction) - 1.0));
    }
    candidates.sort_by(ascending);
    let mut best_index = 0;
    let mut best = one_term_at_pole(rows, candidates[0]);
    for (index, candidate) in candidates.iter().enumerate().skip(1) {
        let current = one_term_at_pole(rows, *candidate);
        if current.0 < best.0 {
            best = current;
            best_index = index;
        }
    }
    let left = candidates[best_index.saturating_sub(1)];
    let right = candidates[(best_index + 1).min(candidates.len() - 1)];
    let pole = golden_section_minimum(left, right, |value| one_term_at_pole(rows, value).0);
    let (_, coefficients) = one_term_at_pole(rows, pole);
    Ok(Component {
        kind: ComponentKind::Sellmeier,
        coefficients: coefficients.ok_or(FitError::Singular)?.to_vec(),
        terms: Some(1),
    })
}

/// k as an Urbach tail fitted to the rows that absorb: linear in `ln k0`, `kb` and `kc`. Fewer
/// than three such rows is no absorption.
fn fit_urbach(rows: &[Row]) -> Result<Component, FitError> {
    let positive: Vec<&Row> = rows.iter().filter(|row| row[2] > 0.0).collect();
    if positive.len() < 3 {
        return Ok(Component::zero());
    }
    let matrix: Vec<Vec<f64>> = positive
        .iter()
        .map(|row| {
            let w = row[0] / 1000.0;
            vec![1.0, 1.0 / w, w]
        })
        .collect();
    let values: Vec<f64> = positive.iter().map(|row| max(row[2], 1e-15).ln()).collect();
    let solved = solve_qr(&matrix, &values).ok_or(FitError::Singular)?;
    Ok(Component {
        kind: ComponentKind::Urbach,
        coefficients: vec![
            solved.solution[0].exp(),
            solved.solution[1],
            solved.solution[2],
        ],
        terms: None,
    })
}

/// A dielectric model fitted to the rows at one term count, with an Urbach k. The term count
/// is the caller's: characterization judges a term on the residual against the measured
/// spectrum, which this fit cannot see.
pub(crate) fn fit_dielectric(
    rows: &[Row],
    range_nm: [f64; 2],
    model: IndexModel,
    terms: usize,
) -> Result<Fit, FitError> {
    let (selected, range) = rows_to_fit(rows, Some(range_nm))?;
    let n = if model == IndexModel::Sellmeier {
        fit_sellmeier(&selected, terms, range)?
    } else {
        fit_cauchy(&selected, terms)?
    };
    let k = fit_urbach(&selected)?;
    let residuals = FitResiduals {
        n: Some(residual_summary(&selected, |w| n.value(w), 1)),
        k: Some(residual_summary(&selected, |w| k.value(w), 2)),
    };
    Ok(Fit {
        active: true,
        range_nm: ordered(range),
        model: FitModel::Components { n, k },
        source: "tabulated n/k".into(),
        residuals,
    })
}

/// The metal parameters travel as logarithms, which cannot reach zero; this is the smallest
/// value the encoding gives, and the floor under every parameter with no lower limit of its own.
fn parameter_floor() -> f64 {
    (-18.0_f64).exp()
}

type Bounds = [f64; 2];

/// What each metal parameter may be. eps_inf carries every resonance above the fitted range
/// and cannot be below 1, the vacuum value; the rest are numerical guards well clear of the
/// coinage metals in Rakic's models.
fn epsilon_infinity_bounds() -> Bounds {
    [1.0 + parameter_floor(), 100.0]
}
fn plasma_bounds() -> Bounds {
    [parameter_floor(), 50.0]
}
fn drude_damping_bounds() -> Bounds {
    [parameter_floor(), 50.0]
}
fn strength_bounds() -> Bounds {
    [parameter_floor(), 3000.0]
}
fn resonance_bounds() -> Bounds {
    [parameter_floor(), 100.0]
}
fn damping_bounds() -> Bounds {
    [parameter_floor(), 50.0]
}

/// eps_inf travels as the logarithm of its excess over 1, so the encoding reaches its physical
/// bound only in the limit and keeps a gradient on the way back from it.
fn epsilon_infinity_excess() -> Bounds {
    [parameter_floor(), epsilon_infinity_bounds()[1] - 1.0]
}

fn bounded_parameter(value: f64, [minimum, maximum]: Bounds) -> f64 {
    min(maximum, max(minimum, max(-18.0, min(18.0, value)).exp()))
}

fn decode_epsilon_infinity(value: f64) -> f64 {
    1.0 + bounded_parameter(value, epsilon_infinity_excess())
}

fn encode_epsilon_infinity(value: f64) -> f64 {
    max(parameter_floor(), value - 1.0).ln()
}

/// The metal model as the log-parameter vector [`decode_metal`] reads.
fn encode_metal(model: &MetalModel) -> Vec<f64> {
    let mut values = vec![
        encode_epsilon_infinity(model.epsilon_infinity),
        model.plasma_energy_ev.ln(),
        model.drude_damping_ev.ln(),
    ];
    for o in &model.oscillators {
        values.extend([o.strength_ev2.ln(), o.resonance_ev.ln(), o.damping_ev.ln()]);
    }
    values
}

fn decode_metal(
    parameters: &[f64],
    kind: MetalKind,
    oscillator_count: usize,
    min_damping_ev: f64,
) -> MetalModel {
    MetalModel {
        kind,
        epsilon_infinity: decode_epsilon_infinity(parameters[0]),
        plasma_energy_ev: bounded_parameter(parameters[1], plasma_bounds()),
        drude_damping_ev: bounded_parameter(parameters[2], drude_damping_bounds()),
        oscillators: (0..oscillator_count)
            .map(|index| {
                let offset = 3 + index * 3;
                Oscillator {
                    strength_ev2: bounded_parameter(parameters[offset], strength_bounds()),
                    resonance_ev: bounded_parameter(parameters[offset + 1], resonance_bounds()),
                    damping_ev: max(
                        min_damping_ev,
                        bounded_parameter(parameters[offset + 2], damping_bounds()),
                    ),
                }
            })
            .collect(),
    }
}

fn metal_residuals(
    parameters: &[f64],
    rows: &[Row],
    kind: MetalKind,
    oscillator_count: usize,
    min_damping_ev: f64,
) -> Vec<f64> {
    let model = decode_metal(parameters, kind, oscillator_count, min_damping_ev);
    let mut residual = Vec::with_capacity(2 * rows.len());
    for row in rows {
        let (n, k) = model.nk(row[0]);
        if n.is_finite() && k.is_finite() {
            residual.extend([n - row[1], k - row[2]]);
        } else {
            residual.extend([1e6, 1e6]);
        }
    }
    residual
}

/// d(decoded)/d(raw) of [`bounded_parameter`]: the decoded value, or zero on a bound.
fn bounded_parameter_slope(value: f64, [minimum, maximum]: Bounds) -> f64 {
    if value <= -18.0 || value >= 18.0 {
        return 0.0;
    }
    let decoded = value.exp();
    if decoded >= minimum && decoded < maximum {
        decoded
    } else {
        0.0
    }
}

/// n and k of a model at one wavelength, with dn/dp and dk/dp for each parameter.
pub(crate) struct ModelPoint {
    pub n: f64,
    pub k: f64,
    pub dn: Vec<f64>,
    pub dk: Vec<f64>,
}

/// n and k of the metal model at one energy with their derivatives in every log-parameter, in
/// closed form: eps is a sum of terms that each hold one parameter set, a logarithmic parameter
/// multiplies its term's derivative by its own value, and `d sqrt(eps) = d eps / (2 sqrt(eps))`.
/// A parameter on one of its clamps moves nothing, and a model that cannot be evaluated has no
/// derivative either.
fn metal_with_derivatives(
    parameters: &[f64],
    kind: MetalKind,
    oscillator_count: usize,
    min_damping_ev: f64,
    energy_ev: f64,
) -> ModelPoint {
    let model = decode_metal(parameters, kind, oscillator_count, min_damping_ev);
    let (n, k) = sqrt_positive(model.dielectric_at(energy_ev));
    let mut point = ModelPoint {
        n,
        k,
        dn: vec![0.0; parameters.len()],
        dk: vec![0.0; parameters.len()],
    };
    if !n.is_finite() || !k.is_finite() || n * n + k * k == 0.0 {
        return point;
    }
    let energy_squared = energy_ev * energy_ev;
    let two_root = (2.0 * n, 2.0 * k);
    let mut assign = |index: usize, d_epsilon: Complex| {
        let derivative = divide(d_epsilon, two_root);
        point.dn[index] = derivative.0;
        point.dk[index] = derivative.1;
    };
    assign(
        0,
        (
            bounded_parameter_slope(parameters[0], epsilon_infinity_excess()),
            0.0,
        ),
    );
    let plasma = model.plasma_energy_ev;
    let drude_denominator = (energy_squared, model.drude_damping_ev * energy_ev);
    assign(
        1,
        divide(
            (
                -2.0 * plasma * bounded_parameter_slope(parameters[1], plasma_bounds()),
                0.0,
            ),
            drude_denominator,
        ),
    );
    assign(
        2,
        divide(
            (
                0.0,
                plasma
                    * plasma
                    * energy_ev
                    * bounded_parameter_slope(parameters[2], drude_damping_bounds()),
            ),
            multiply(drude_denominator, drude_denominator),
        ),
    );
    for (index, o) in model.oscillators.iter().enumerate() {
        let offset = 3 + index * 3;
        let denominator = (
            o.resonance_ev * o.resonance_ev - energy_squared,
            -o.damping_ev * energy_ev,
        );
        let squared = multiply(denominator, denominator);
        let damping_slope =
            if bounded_parameter(parameters[offset + 2], damping_bounds()) > min_damping_ev {
                bounded_parameter_slope(parameters[offset + 2], damping_bounds())
            } else {
                0.0
            };
        assign(
            offset,
            divide(
                (
                    bounded_parameter_slope(parameters[offset], strength_bounds()),
                    0.0,
                ),
                denominator,
            ),
        );
        assign(
            offset + 1,
            divide(
                (
                    -2.0 * o.strength_ev2
                        * o.resonance_ev
                        * bounded_parameter_slope(parameters[offset + 1], resonance_bounds()),
                    0.0,
                ),
                squared,
            ),
        );
        assign(
            offset + 2,
            divide((0.0, o.strength_ev2 * energy_ev * damping_slope), squared),
        );
    }
    point
}

fn metal_residual_jacobian(
    parameters: &[f64],
    rows: &[Row],
    kind: MetalKind,
    oscillator_count: usize,
    min_damping_ev: f64,
) -> Vec<Vec<f64>> {
    let mut jacobian = Vec::with_capacity(2 * rows.len());
    for row in rows {
        let point = metal_with_derivatives(
            parameters,
            kind,
            oscillator_count,
            min_damping_ev,
            HC_EV_UM / (row[0] / 1000.0),
        );
        jacobian.push(point.dn);
        jacobian.push(point.dk);
    }
    jacobian
}

/// A Drude start from the longest wavelength's n and k with eps_inf at 2, clear of the vacuum
/// value the encoding reaches only in the limit.
fn initial_drude(rows: &[Row]) -> Vec<f64> {
    let mut row = rows[0];
    for current in rows {
        if current[0] > row[0] {
            row = *current;
        }
    }
    let energy = HC_EV_UM / (row[0] / 1000.0);
    let epsilon_real = row[1] * row[1] - row[2] * row[2];
    let epsilon_imaginary = 2.0 * row[1] * row[2];
    let epsilon_infinity = 2.0;
    let delta = max(1e-3, epsilon_infinity - epsilon_real);
    let damping = max(1e-3, (energy * epsilon_imaginary / delta).abs());
    let plasma = max(1e-6, delta * (energy * energy + damping * damping)).sqrt();
    vec![
        encode_epsilon_infinity(epsilon_infinity),
        plasma.ln(),
        damping.ln(),
    ]
}

/// The narrowest oscillator the rows can support, as an energy width: the median spacing of
/// their photon energies. A resonance narrower than that was measured by nothing.
fn minimum_damping_ev(rows: &[Row]) -> f64 {
    let mut energies: Vec<f64> = rows
        .iter()
        .map(|row| HC_EV_UM / (row[0] / 1000.0))
        .collect();
    energies.sort_by(ascending);
    let mut gaps: Vec<f64> = energies.windows(2).map(|pair| pair[1] - pair[0]).collect();
    if gaps.is_empty() {
        return 0.0;
    }
    gaps.sort_by(ascending);
    gaps[gaps.len() / 2]
}

fn at_floor(value: f64) -> bool {
    value <= parameter_floor() * (1.0 + 1e-9)
}

/// A parameter on a limit the fit could not get past. The numerical floor is not one: a term
/// driven to zero is a term the fit did without.
fn on_a_bound(value: f64, [minimum, maximum]: Bounds) -> bool {
    value >= maximum * (1.0 - 1e-9)
        || (minimum > parameter_floor() && value <= minimum * (1.0 + 1e-9))
}

/// Samples across the band at which an oscillator's contribution is read.
const OSCILLATOR_SAMPLES: usize = 32;

/// The 1-based oscillators whose contribution varies across the band by less than the fit's
/// own residual, in n and in k alike: a background the data cannot tell from eps_inf.
fn flat_oscillators(fit: &Fit) -> Vec<usize> {
    let Some(model) = fit.metal() else {
        return Vec::new();
    };
    let residual = [
        fit.residuals.n.map_or(f64::NAN, |s| s.rms),
        fit.residuals.k.map_or(f64::NAN, |s| s.rms),
    ];
    if !residual.iter().all(|value| *value > 0.0) {
        return Vec::new();
    }
    let [low, high] = ordered(fit.range_nm);
    let mut flat = Vec::new();
    for index in 0..model.oscillators.len() {
        let mut without = model.clone();
        without.oscillators.remove(index);
        let mut lowest = [f64::INFINITY; 2];
        let mut highest = [f64::NEG_INFINITY; 2];
        for sample in 0..=OSCILLATOR_SAMPLES {
            let wavelength = low + ((high - low) * sample as f64) / OSCILLATOR_SAMPLES as f64;
            let with_term = model.nk(wavelength);
            let without_term = without.nk(wavelength);
            let contribution = [with_term.0 - without_term.0, with_term.1 - without_term.1];
            for part in 0..2 {
                lowest[part] = min(lowest[part], contribution[part]);
                highest[part] = max(highest[part], contribution[part]);
            }
        }
        if (0..2).all(|part| highest[part] - lowest[part] < residual[part]) {
            flat.push(index + 1);
        }
    }
    flat
}

/// A metal fit with the residuals its model leaves on the rows.
fn metal_fit(selected: &[Row], range_nm: [f64; 2], complex: MetalModel) -> Fit {
    let residuals = FitResiduals {
        n: Some(residual_summary(selected, |w| complex.nk(w).0, 1)),
        k: Some(residual_summary(selected, |w| complex.nk(w).1, 2)),
    };
    Fit {
        active: true,
        range_nm: ordered(range_nm),
        model: FitModel::Complex { complex },
        source: "tabulated n/k".into(),
        residuals,
    }
}

/// Whether the model keeps an oscillator that is not a resonance of the rows: one with its
/// strength, resonance or damping on a bound, or one the rows cannot tell from a constant.
fn holds_stand_in_oscillator(model: &MetalModel, rows: &[Row]) -> bool {
    let pinned = model.oscillators.iter().any(|o| {
        !at_floor(o.strength_ev2)
            && (on_a_bound(o.strength_ev2, strength_bounds())
                || on_a_bound(o.resonance_ev, resonance_bounds())
                || on_a_bound(o.damping_ev, damping_bounds()))
    });
    if pinned {
        return true;
    }
    let low = min_of(rows.iter().map(|row| row[0]));
    let high = max_of(rows.iter().map(|row| row[0]));
    !flat_oscillators(&metal_fit(rows, [low, high], model.clone())).is_empty()
}

/// The fit a count keeps: the cheapest candidate without a stand-in oscillator, or the count
/// below with a silent term when none improves on it. A fit holding a stand-in is kept only
/// when nothing else improves on the silent term, since as the seed of the next count it would
/// carry that dead term up the ladder.
fn kept_fit(
    silent: Vec<f64>,
    candidates: Vec<Vec<f64>>,
    cost_of: impl Fn(&[f64]) -> f64,
    holds_stand_in: impl Fn(&[f64]) -> bool,
) -> (Vec<f64>, f64) {
    let silent_cost = cost_of(&silent);
    let mut best: Option<(Vec<f64>, f64)> = None;
    let mut stand_in: Option<(Vec<f64>, f64)> = None;
    for values in candidates {
        let cost = cost_of(&values);
        if !holds_stand_in(&values) {
            let beats = cost < best.as_ref().map_or(silent_cost, |b| b.1);
            if beats {
                best = Some((values, cost));
            }
        } else if stand_in.as_ref().is_none_or(|s| cost < s.1) {
            stand_in = Some((values, cost));
        }
    }
    match (best, stand_in) {
        (Some(best), _) => best,
        (None, Some(stand_in)) if stand_in.1 < silent_cost => stand_in,
        _ => (silent, silent_cost),
    }
}

/// The Drude term alone, then one more Lorentz oscillator at a time up to five, each count
/// started from the one before it. Every count is tried from seven resonances, five across the
/// rows' energy span and two above it, and the best is kept as that count's model and the start
/// of the next. `warm_start`, a chain fitted to nearly the same rows, makes each count start
/// from that chain's model of the same count instead.
fn metal_ladder(rows: &[Row], kind: MetalKind, warm_start: &[MetalModel]) -> Vec<MetalModel> {
    let min_damping = minimum_damping_ev(rows);
    let fit_at = |start: &[f64], count: usize, iterations: usize| {
        levenberg_marquardt(
            start,
            &|values: &[f64]| metal_residuals(values, rows, kind, count, min_damping),
            iterations,
            Some(&|values: &[f64], _: &[f64]| {
                metal_residual_jacobian(values, rows, kind, count, min_damping)
            }),
        )
    };
    let cost_of = |values: &[f64], count: usize| {
        sum_squares(&metal_residuals(values, rows, kind, count, min_damping))
    };
    let warm_parameters = |count: usize| {
        warm_start
            .get(count)
            .filter(|model| model.oscillators.len() == count)
            .map(encode_metal)
    };

    let start = warm_parameters(0).unwrap_or_else(|| initial_drude(rows));
    let mut parameters = levenberg_marquardt(
        &start,
        &|values: &[f64]| metal_residuals(values, rows, MetalKind::Drude, 0, min_damping),
        160,
        Some(&|values: &[f64], _: &[f64]| {
            metal_residual_jacobian(values, rows, MetalKind::Drude, 0, min_damping)
        }),
    );
    let mut ladder = vec![decode_metal(&parameters, kind, 0, min_damping)];
    if kind == MetalKind::Drude {
        return ladder;
    }

    let energies: Vec<f64> = rows
        .iter()
        .map(|row| HC_EV_UM / (row[0] / 1000.0))
        .collect();
    let low_energy = min_of(energies.iter().copied());
    let high_energy = max_of(energies.iter().copied());
    let energy_span = high_energy - low_energy;
    let peak_epsilon_imaginary = max(max_of(rows.iter().map(|row| 2.0 * row[1] * row[2])), 0.1);
    // Five resonances across the band and two above it, one and three spans past its
    // high-energy end: a table can need a resonance above the band it covers, as silver's
    // visible and near infrared needs its interband absorption in the ultraviolet.
    let trial_resonances: Vec<f64> = (1..=5)
        .map(|index| low_energy + (index as f64 / 6.0) * energy_span)
        .chain([1.0, 3.0].map(|spans| high_energy + spans * energy_span))
        .collect();

    for count in 1..=MAX_OSCILLATORS {
        let damping = max(min_damping, energy_span / (2.0 * count as f64 + 2.0));
        let mut silent_start = parameters.clone();
        silent_start.extend([
            (1e-8_f64).ln(),
            ((low_energy + high_energy) / 2.0).ln(),
            damping.ln(),
        ]);
        // A trial inside the band starts sized to the absorption the rows show there; one above
        // it starts adding about 1 to eps across the band, the scale of the background it
        // shares with eps_inf.
        let starts: Vec<Vec<f64>> = match warm_parameters(count) {
            Some(warm) => vec![warm],
            None => trial_resonances
                .iter()
                .map(|&resonance| {
                    let strength = if resonance > high_energy {
                        resonance * resonance
                    } else {
                        max(
                            1e-3,
                            peak_epsilon_imaginary * damping * resonance / (4.0 * count as f64),
                        )
                    };
                    let mut start = parameters.clone();
                    start.extend([strength.ln(), resonance.ln(), damping.ln()]);
                    start
                })
                .collect(),
        };
        let fitted = starts
            .iter()
            .map(|start| fit_at(start, count, 180))
            .collect();
        let (values, _) = kept_fit(
            silent_start,
            fitted,
            |values| cost_of(values, count),
            |values| {
                holds_stand_in_oscillator(&decode_metal(values, kind, count, min_damping), rows)
            },
        );
        ladder.push(decode_metal(&values, kind, count, min_damping));
        parameters = values;
    }
    ladder
}

/// The metal fits at every oscillator count, Drude first, each complete with the residuals it
/// leaves on the rows, for a caller that judges them on a better residual than the rows' own.
/// `warm_start`, a chain fitted to nearly the same rows, makes each count start from its fit in
/// that chain.
pub(crate) fn fit_metal_ladder(
    rows: &[Row],
    range_nm: [f64; 2],
    model: IndexModel,
    warm_start: Option<&[Fit]>,
) -> Result<Vec<Fit>, FitError> {
    let (selected, range) = rows_to_fit(rows, Some(range_nm))?;
    let kind = if model == IndexModel::Drude {
        MetalKind::Drude
    } else {
        MetalKind::DrudeLorentz
    };
    let warm: Vec<MetalModel> = warm_start
        .unwrap_or_default()
        .iter()
        .filter_map(|fit| fit.metal().cloned())
        .collect();
    Ok(metal_ladder(&selected, kind, &warm)
        .into_iter()
        .map(|model| metal_fit(&selected, range, model))
        .collect())
}

/// A fit's coefficients as a flat parameter vector an optimizer can step, and back. Quantities
/// that may not go negative travel as logarithms; the rest as themselves. The metal codec also
/// gives n, k and their derivatives in every parameter in closed form.
pub(crate) struct Codec {
    seed: Fit,
}

impl Codec {
    pub fn new(seed: Fit) -> Codec {
        Codec { seed }
    }

    pub fn labels(&self) -> Vec<String> {
        match &self.seed.model {
            FitModel::Complex { complex } => {
                let mut labels: Vec<String> =
                    ["ln ε∞", "ln ωp", "ln γD"].map(String::from).to_vec();
                for index in 1..=complex.oscillators.len() {
                    labels.extend([
                        format!("ln f{index}"),
                        format!("ln ω{index}"),
                        format!("ln γ{index}"),
                    ]);
                }
                labels
            }
            FitModel::Components { n, k } => {
                let mut labels: Vec<String> =
                    (0..n.coefficients.len()).map(|i| format!("n{i}")).collect();
                if k.kind == ComponentKind::Urbach {
                    labels.extend(["ln k0", "kb", "kc"].map(String::from));
                }
                labels
            }
        }
    }

    pub fn encode(&self) -> Vec<f64> {
        match &self.seed.model {
            FitModel::Complex { complex } => encode_metal(complex),
            FitModel::Components { n, k } => {
                let mut values = n.coefficients.clone();
                if k.kind == ComponentKind::Urbach {
                    values.extend([
                        max(1e-300, k.coefficients[0]).ln(),
                        k.coefficients[1],
                        k.coefficients[2],
                    ]);
                }
                values
            }
        }
    }

    pub fn decode(&self, values: &[f64]) -> Fit {
        let model = match &self.seed.model {
            FitModel::Complex { complex } => FitModel::Complex {
                complex: decode_metal(values, complex.kind, complex.oscillators.len(), 0.0),
            },
            FitModel::Components { n, k } => {
                let count = n.coefficients.len();
                FitModel::Components {
                    n: Component {
                        coefficients: values[..count].to_vec(),
                        ..n.clone()
                    },
                    k: if k.kind == ComponentKind::Urbach {
                        Component {
                            coefficients: vec![
                                values[count].exp(),
                                values[count + 1],
                                values[count + 2],
                            ],
                            ..k.clone()
                        }
                    } else {
                        k.clone()
                    },
                }
            }
        };
        Fit {
            model,
            ..self.seed.clone()
        }
    }

    /// Whether the model gives its derivatives in closed form: the metal model does.
    pub fn has_derivatives(&self) -> bool {
        self.seed.metal().is_some()
    }

    /// n and k at `lambda_nm` with their derivatives in every parameter, for a metal model.
    pub fn derivatives(&self, values: &[f64], lambda_nm: f64) -> ModelPoint {
        let (kind, count) = self.seed.metal().map_or((MetalKind::DrudeLorentz, 0), |m| {
            (m.kind, m.oscillators.len())
        });
        metal_with_derivatives(values, kind, count, 0.0, HC_EV_UM / (lambda_nm / 1000.0))
    }
}

/// The index a dielectric film can have, the bracket the pointwise solve holds its steps in.
const INDEX_CEILING: f64 = 8.0;
/// Points the index of a fit is sampled at to see whether it stayed finite.
const POLE_SAMPLES: usize = 12;

/// Whether a Sellmeier fit has put a resonance inside the wavelengths it describes. A pole
/// parked just outside the range can still send the index at the nearest measured wavelength
/// through the roof, so the curve is judged as well as the coefficient: an index that is not
/// finite or has left what a film can have counts as a pole in range.
pub(crate) fn has_pole_in_range(fit: &Fit, range_nm: [f64; 2]) -> bool {
    let FitModel::Components { n, .. } = &fit.model else {
        return false;
    };
    if n.kind != ComponentKind::Sellmeier {
        return false;
    }
    let [low, high] = ordered(range_nm);
    let low_squared = (low / 1000.0).powi(2);
    let high_squared = (high / 1000.0).powi(2);
    for term in 0..n.terms.unwrap_or(0) {
        let pole = n
            .coefficients
            .get(2 + 2 * term)
            .copied()
            .unwrap_or(f64::NAN);
        if pole >= low_squared && pole <= high_squared {
            return true;
        }
    }
    (0..=POLE_SAMPLES).any(|sample| {
        let (index, _) = fit.nk(low + ((high - low) * sample as f64) / POLE_SAMPLES as f64);
        !index.is_finite() || index <= 0.0 || index > INDEX_CEILING
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cauchy_rows() -> Vec<Row> {
        (0..40)
            .map(|i| {
                let lambda = 400.0 + 10.0 * i as f64;
                let w = lambda / 1000.0;
                [lambda, 1.45 + 0.004 / (w * w), 0.0]
            })
            .collect()
    }

    #[test]
    fn a_cauchy_table_is_fitted_back_to_its_coefficients() {
        let fit = fit_dielectric(&cauchy_rows(), [400.0, 790.0], IndexModel::Cauchy, 2).unwrap();
        let FitModel::Components { n, k } = &fit.model else {
            panic!()
        };
        assert!((n.coefficients[0] - 1.45).abs() < 1e-12);
        assert!((n.coefficients[1] - 0.004).abs() < 1e-12);
        assert_eq!(k.kind, ComponentKind::Zero);
    }

    #[test]
    fn the_codec_goes_round_and_a_pole_in_range_is_seen() {
        let fit = fit_dielectric(&cauchy_rows(), [400.0, 790.0], IndexModel::Cauchy, 3).unwrap();
        let codec = Codec::new(fit.clone());
        assert_eq!(codec.decode(&codec.encode()), fit);
        assert!(!has_pole_in_range(&fit, [400.0, 790.0]));
        let pole = Fit {
            model: FitModel::Components {
                n: Component {
                    kind: ComponentKind::Sellmeier,
                    coefficients: vec![1.0, 1.0, 0.36],
                    terms: Some(1),
                },
                k: Component::zero(),
            },
            ..fit
        };
        assert!(has_pole_in_range(&pole, [400.0, 790.0]));
    }

    #[test]
    fn a_free_electron_metal_needs_no_oscillator() {
        let truth = MetalModel {
            kind: MetalKind::Drude,
            epsilon_infinity: 3.0,
            plasma_energy_ev: 8.8,
            drude_damping_ev: 0.1,
            oscillators: Vec::new(),
        };
        let rows: Vec<Row> = (0..50)
            .map(|i| {
                let lambda = 400.0 + 8.0 * i as f64;
                let (n, k) = truth.nk(lambda);
                [lambda, n, k]
            })
            .collect();
        let ladder =
            fit_metal_ladder(&rows, [400.0, 792.0], IndexModel::DrudeLorentz, None).unwrap();
        assert_eq!(ladder.len(), 6);
        let drude = ladder[0].metal().unwrap();
        assert!((drude.plasma_energy_ev - 8.8).abs() < 1e-6, "{drude:?}");
        assert!(ladder[0].residuals.n.unwrap().rms < 1e-9);
    }
}
