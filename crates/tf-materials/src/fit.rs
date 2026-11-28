//! Dispersion fits: a smooth model a tabulated material is read through inside the
//! wavelength range the fit states.
//!
//! A fit belongs to a material, with its range and the residuals it was made with; it is
//! never made or chosen while a spectrum is computed. Inside its range, closed at both
//! ends, the material's n and k are the fit's; outside, the table's. Where the two meet the
//! value itself steps, by the fit's residual there.
//!
//! # Models
//!
//! n and k are each a component of one of four kinds, with the wavelength `w` in um:
//!
//! | `kind` | value |
//! |---|---|
//! | `zero` | 0 |
//! | `cauchy` | `sum_i c_i w^(-2 i)` |
//! | `sellmeier` | `sqrt(c_0 + sum_t c_(2t+1) w^2 / (w^2 - c_(2t+2)))` over `terms` terms, NaN where the radicand is not positive |
//! | `urbach` | `c_0 exp(c_1 / w + c_2 w)` |
//!
//! k is held at 0 or above. Or the fit is one complex model of a metal, the Lorentz-Drude
//! dielectric function of A. D. Rakic et al., Applied Optics 37, 5271-5283 (1998),
//! `eps(E) = eps_inf - Wp^2 / (E (E + i G0)) + sum_j S_j / (E_j^2 - E^2 - i G_j E)` with the
//! photon energy `E = hc / lambda` in eV, whose principal square root is `n + ik`. The signs
//! of the imaginary parts are those of tmmcore's `n + ik` and `exp(-i w t)` convention, so that
//! k is not negative.

use crate::series::Series;
use num_complex::Complex64;
use serde_json::Value;

/// `hc` in eV um.
const HC_EV_UM: f64 = 1.239_841_984;

/// A fit as a material record holds it under `dispersionFit`.
#[derive(Clone, Debug)]
pub(crate) struct DispersionFit {
    /// The first and last wavelength, nm, the fit is read at.
    range_nm: [f64; 2],
    model: Model,
}

#[derive(Clone, Debug)]
enum Model {
    Complex(ComplexModel),
    Components { n: Component, k: Component },
}

#[derive(Clone, Debug)]
struct Component {
    kind: String,
    coefficients: Vec<f64>,
    terms: usize,
}

#[derive(Clone, Debug)]
struct ComplexModel {
    epsilon_infinity: f64,
    plasma_energy_ev: f64,
    drude_damping_ev: f64,
    oscillators: Vec<Oscillator>,
}

#[derive(Clone, Debug)]
struct Oscillator {
    strength_ev2: f64,
    resonance_ev: f64,
    damping_ev: f64,
}

fn number(value: &Value, name: &str) -> Option<f64> {
    value.get(name)?.as_f64()
}

impl Component {
    fn from_value(value: &Value) -> Option<Component> {
        let coefficients = match value.get("coefficients") {
            Some(Value::Array(list)) => list
                .iter()
                .map(|c| c.as_f64().unwrap_or(f64::NAN))
                .collect(),
            _ => Vec::new(),
        };
        Some(Component {
            kind: value
                .get("kind")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string(),
            coefficients,
            terms: value
                .get("terms")
                .and_then(Value::as_f64)
                .map_or(0, |t| t.max(0.0) as usize),
        })
    }

    /// The coefficient `i`, NaN where the fit gives too few.
    fn coefficient(&self, i: usize) -> f64 {
        self.coefficients.get(i).copied().unwrap_or(f64::NAN)
    }

    /// The component's value at `lambda_nm`; NaN for a kind this crate does not know.
    fn value(&self, lambda_nm: f64) -> f64 {
        let w = lambda_nm / 1000.0;
        match self.kind.as_str() {
            "zero" => 0.0,
            "urbach" => {
                self.coefficient(0) * (self.coefficient(1) / w + self.coefficient(2) * w).exp()
            }
            "cauchy" => self
                .coefficients
                .iter()
                .enumerate()
                .fold(0.0, |sum, (order, c)| sum + c * w.powf(-2.0 * order as f64)),
            "sellmeier" => {
                let squared = w * w;
                let mut n_squared = self.coefficient(0);
                for term in 0..self.terms {
                    let (strength, pole) = (
                        self.coefficient(1 + 2 * term),
                        self.coefficient(2 + 2 * term),
                    );
                    n_squared += strength * squared / (squared - pole);
                }
                if n_squared > 0.0 {
                    n_squared.sqrt()
                } else {
                    f64::NAN
                }
            }
            _ => f64::NAN,
        }
    }

    /// The component and its derivatives in um as a Taylor series at `lambda_nm`; none for a
    /// kind this crate does not know.
    fn series(&self, lambda_nm: f64) -> Option<Series> {
        let w = Series::variable(lambda_nm / 1000.0);
        Some(match self.kind.as_str() {
            "zero" => Series::constant(0.0),
            "urbach" => (w.reciprocal().scale(self.coefficient(1)) + w.scale(self.coefficient(2)))
                .exp()
                .scale(self.coefficient(0)),
            "cauchy" => self
                .coefficients
                .iter()
                .enumerate()
                .fold(Series::constant(0.0), |sum, (order, c)| {
                    sum + w.powf(-2.0 * order as f64).scale(*c)
                }),
            "sellmeier" => {
                let squared = w.square();
                let mut n_squared = Series::constant(self.coefficient(0));
                for term in 0..self.terms {
                    let (strength, pole) = (
                        self.coefficient(1 + 2 * term),
                        self.coefficient(2 + 2 * term),
                    );
                    n_squared = n_squared
                        + squared
                            .scale(strength)
                            .div(squared - Series::constant(pole));
                }
                n_squared.sqrt()
            }
            _ => return None,
        })
    }
}

impl ComplexModel {
    fn from_value(value: &Value) -> Option<ComplexModel> {
        let oscillators = match value.get("oscillators") {
            Some(Value::Array(list)) => list
                .iter()
                .map(|o| {
                    Some(Oscillator {
                        strength_ev2: number(o, "strengthEv2")?,
                        resonance_ev: number(o, "resonanceEv")?,
                        damping_ev: number(o, "dampingEv")?,
                    })
                })
                .collect::<Option<Vec<_>>>()?,
            _ => Vec::new(),
        };
        Some(ComplexModel {
            epsilon_infinity: number(value, "epsilonInfinity")?,
            plasma_energy_ev: number(value, "plasmaEnergyEv")?,
            drude_damping_ev: number(value, "drudeDampingEv")?,
            oscillators,
        })
    }

    /// `n` and `k` at `lambda_nm`: the square root of the dielectric function with both parts
    /// taken as positive.
    fn value(&self, lambda_nm: f64) -> (f64, f64) {
        let energy = HC_EV_UM / (lambda_nm / 1000.0);
        let squared = energy * energy;
        let drude = divide(
            Complex64::new(self.plasma_energy_ev.powi(2), 0.0),
            Complex64::new(squared, self.drude_damping_ev * energy),
        );
        let mut epsilon = Complex64::new(self.epsilon_infinity, 0.0) - drude;
        for o in &self.oscillators {
            epsilon += divide(
                Complex64::new(o.strength_ev2, 0.0),
                Complex64::new(o.resonance_ev.powi(2) - squared, -o.damping_ev * energy),
            );
        }
        let magnitude = epsilon.re.hypot(epsilon.im);
        (
            at_least_zero((magnitude + epsilon.re) / 2.0).sqrt(),
            at_least_zero((magnitude - epsilon.re) / 2.0).sqrt(),
        )
    }

    /// n and k, each with its derivatives in um, as Taylor series at `lambda_nm`.
    fn series(&self, lambda_nm: f64) -> (Series, Series) {
        let energy =
            ComplexSeries::constant(HC_EV_UM, 0.0).div(ComplexSeries::variable(lambda_nm / 1000.0));
        let squared = energy.mul(energy);
        let drude_denominator =
            squared.add(ComplexSeries::constant(0.0, self.drude_damping_ev).mul(energy));
        let mut epsilon = ComplexSeries::constant(self.epsilon_infinity, 0.0).sub(
            ComplexSeries::constant(self.plasma_energy_ev.powi(2), 0.0).div(drude_denominator),
        );
        for o in &self.oscillators {
            let denominator = ComplexSeries::constant(o.resonance_ev.powi(2), 0.0)
                .sub(squared)
                .add(ComplexSeries::constant(0.0, -o.damping_ev).mul(energy));
            epsilon = epsilon.add(ComplexSeries::constant(o.strength_ev2, 0.0).div(denominator));
        }
        let index = epsilon.sqrt();
        (Series(index.0.map(|c| c.re)), Series(index.0.map(|c| c.im)))
    }
}

/// `Math.max(0, x)`, which is NaN where `x` is.
fn at_least_zero(x: f64) -> f64 {
    if x.is_nan() { x } else { x.max(0.0) }
}

/// `a / b` for complex numbers.
fn divide(a: Complex64, b: Complex64) -> Complex64 {
    let divisor = b.re * b.re + b.im * b.im;
    Complex64::new(
        (a.re * b.re + a.im * b.im) / divisor,
        (a.im * b.re - a.re * b.im) / divisor,
    )
}

/// A truncated Taylor series of a complex function, `[f, f', f''/2, f'''/6]`; the complex
/// twin of [`Series`], for the one model whose dielectric function is complex.
#[derive(Clone, Copy)]
struct ComplexSeries([Complex64; 4]);

impl ComplexSeries {
    fn constant(re: f64, im: f64) -> ComplexSeries {
        let zero = Complex64::new(0.0, 0.0);
        ComplexSeries([Complex64::new(re, im), zero, zero, zero])
    }

    fn variable(x0: f64) -> ComplexSeries {
        let zero = Complex64::new(0.0, 0.0);
        ComplexSeries([
            Complex64::new(x0, 0.0),
            Complex64::new(1.0, 0.0),
            zero,
            zero,
        ])
    }

    fn add(self, other: ComplexSeries) -> ComplexSeries {
        ComplexSeries(std::array::from_fn(|i| self.0[i] + other.0[i]))
    }

    fn sub(self, other: ComplexSeries) -> ComplexSeries {
        ComplexSeries(std::array::from_fn(|i| self.0[i] - other.0[i]))
    }

    /// The Cauchy product.
    fn mul(self, other: ComplexSeries) -> ComplexSeries {
        let mut out = [Complex64::new(0.0, 0.0); 4];
        for order in 0..4 {
            for index in 0..=order {
                out[order] += self.0[index] * other.0[order - index];
            }
        }
        ComplexSeries(out)
    }

    fn reciprocal(self) -> ComplexSeries {
        let mut out = [Complex64::new(0.0, 0.0); 4];
        out[0] = divide(Complex64::new(1.0, 0.0), self.0[0]);
        for order in 1..4 {
            let mut sum = Complex64::new(0.0, 0.0);
            for index in 1..=order {
                sum += self.0[index] * out[order - index];
            }
            out[order] = -divide(sum, self.0[0]);
        }
        ComplexSeries(out)
    }

    fn div(self, other: ComplexSeries) -> ComplexSeries {
        self.mul(other.reciprocal())
    }

    /// The principal square root.
    fn sqrt(self) -> ComplexSeries {
        let mut out = [Complex64::new(0.0, 0.0); 4];
        let first = self.0[0];
        let root = first.re.hypot(first.im).sqrt();
        let angle = first.im.atan2(first.re) / 2.0;
        out[0] = Complex64::new(root * angle.cos(), root * angle.sin());
        let twice_root = out[0] * 2.0;
        for order in 1..4 {
            let mut known = Complex64::new(0.0, 0.0);
            for index in 1..order {
                known += out[index] * out[order - index];
            }
            out[order] = divide(self.0[order] - known, twice_root);
        }
        ComplexSeries(out)
    }
}

/// n or k and the derivatives of both, as `fit.series` gives them: Taylor series in um.
pub(crate) struct FitSeries {
    pub n: Series,
    pub k: Series,
}

impl DispersionFit {
    /// The fit a record's `dispersionFit` holds, or none where it states no range or no model
    /// this crate can read.
    pub(crate) fn from_value(value: &Value) -> Option<DispersionFit> {
        let range = value.get("rangeNm")?.as_array()?;
        let [low, high] = [range.first()?.as_f64()?, range.get(1)?.as_f64()?];
        let model = match value.get("complex").filter(|c| !c.is_null()) {
            Some(complex) => Model::Complex(ComplexModel::from_value(complex)?),
            None => Model::Components {
                n: Component::from_value(value.get("n")?)?,
                k: Component::from_value(value.get("k")?)?,
            },
        };
        Some(DispersionFit {
            range_nm: [low, high],
            model,
        })
    }

    /// The first and last wavelength the fit is read at, nm.
    pub(crate) fn range_nm(&self) -> [f64; 2] {
        self.range_nm
    }

    /// Whether the fit supplies the value at `lambda_nm`. Its range is closed, so an end reads
    /// the fit, unless `lower_table_side` asks for the table on the side below the lower end, or
    /// `upper_table_side` for the one above the upper end.
    pub(crate) fn reads(
        &self,
        lambda_nm: f64,
        lower_table_side: bool,
        upper_table_side: bool,
    ) -> bool {
        let [low, high] = self.range_nm;
        if lambda_nm == low && lower_table_side || lambda_nm == high && upper_table_side {
            return false;
        }
        lambda_nm >= low && lambda_nm <= high
    }

    /// n and k at `lambda_nm`; n is NaN where the model gives no real index.
    pub(crate) fn nk(&self, lambda_nm: f64) -> (f64, f64) {
        match &self.model {
            Model::Complex(model) => model.value(lambda_nm),
            Model::Components { n, k } => {
                let k = k.value(lambda_nm);
                (n.value(lambda_nm), if k.is_nan() { k } else { k.max(0.0) })
            }
        }
    }

    /// n and k with their derivatives in um as Taylor series at `lambda_nm`; none for a
    /// component of a kind this crate does not know.
    pub(crate) fn series(&self, lambda_nm: f64) -> Option<FitSeries> {
        Some(match &self.model {
            Model::Complex(model) => {
                let (n, k) = model.series(lambda_nm);
                FitSeries { n, k }
            }
            Model::Components { n, k } => FitSeries {
                n: n.series(lambda_nm)?,
                k: k.series(lambda_nm)?,
            },
        })
    }
}
