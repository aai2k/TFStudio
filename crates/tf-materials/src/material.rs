use crate::error::MaterialError;
use crate::fit::DispersionFit;
use crate::formula::Formula;
use crate::interpolation::{Interpolation, Interpolator, KnotSide, Sample};
use crate::record::MaterialRecord;
use crate::series::Series;
use num_complex::Complex64;

/// n and k at one wavelength with their first three derivatives with respect to
/// the vacuum wavelength in nm, from [`Material::dispersion`].
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Dispersion {
    /// `[n, dn/dl, d2n/dl2, d3n/dl3]`, the derivatives per nm, nm^2 and nm^3.
    pub n: [f64; 4],
    /// The same for k.
    pub k: [f64; 4],
    /// Inside the data the material states: its declared range and every table it
    /// reads. Outside, the value is a held end or an extrapolation.
    pub in_range: bool,
    /// At an interior knot of a table, where the derivatives are those of the two
    /// adjacent pieces averaged, or of the one `side` asked for.
    pub on_knot: bool,
}

/// `[value, f', f'', f''']` of a table sample with the derivatives taken per nm
/// rather than per unit of the table's axis, which is `nm_per_unit` nm long: 1 for
/// a nm axis, 1000 for a um axis.
fn derivatives_of(sample: Sample, nm_per_unit: f64) -> [f64; 4] {
    [
        sample.value,
        sample.derivatives[0] / nm_per_unit,
        sample.derivatives[1] / (nm_per_unit * nm_per_unit),
        sample.derivatives[2] / (nm_per_unit * nm_per_unit * nm_per_unit),
    ]
}

/// n and k at one wavelength, for the complex index n + ik with k >= 0.
///
/// `n` is NaN where the material has no real, positive index there (see
/// [`Material::nk`]).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Nk {
    pub n: f64,
    pub k: f64,
}

impl Nk {
    /// n + ik, the convention of `tmmcore`.
    pub fn complex(self) -> Complex64 {
        Complex64::new(self.n, self.k)
    }
}

/// Where n and k come from.
#[derive(Clone, Debug)]
pub(crate) enum Source {
    /// n and k both from the table, in nm, inside the range of an active fit from the fit.
    Table {
        n: Interpolator,
        k: Interpolator,
        fit: Option<DispersionFit>,
    },
    /// n from a formula at the wavelength in µm; k from a table in µm, 0 without one.
    Formula {
        formula: Formula,
        coefficients: Vec<f64>,
        k: Option<Interpolator>,
    },
    /// n and k as a linear mix of two materials, `(1 - fraction)` of the first and `fraction`
    /// of the second: see [`Material::mixed`].
    Mix {
        first: Box<Material>,
        second: Box<Material>,
        fraction: f64,
    },
    /// The single absorbing layer that stands for a rough surface between two materials: see
    /// [`Material::scatter_layer`].
    Scatter {
        first: Box<Material>,
        second: Box<Material>,
        sigma_nm: f64,
    },
    Thermal {
        base: Box<Material>,
        n_scale: f64,
        n_offset: f64,
    },
}

/// A material ready to give n and k at a wavelength.
#[derive(Clone, Debug)]
pub struct Material {
    record: MaterialRecord,
    pub(crate) source: Source,
    /// A constant added to n and to k (k is then held at 0 or more): the offset of a
    /// deposition that runs off nominal. `(0, 0)` for a material as its record gives it.
    shift: (f64, f64),
}

impl Material {
    /// Builds the material a record describes. Fails when it holds no optical
    /// constants this crate evaluates: a table with no usable row, a formula number
    /// with no evaluator, a coefficient that is not finite, an active dispersion fit of a
    /// table that states no range or no model this crate reads. A formula is not read
    /// through a fit, active or not.
    pub fn from_record(record: MaterialRecord) -> Result<Material, MaterialError> {
        let id = || record.id.clone();
        let rule = Interpolation::from_name(record.interp.as_deref());
        let active_fit = record
            .dispersion_fit
            .as_ref()
            .filter(|fit| fit.get("active").and_then(|a| a.as_bool()) == Some(true));
        let source = if record.formula_num == -1 {
            let fit = active_fit
                .map(|value| {
                    DispersionFit::from_value(value)
                        .ok_or_else(|| MaterialError::DispersionFit { id: id() })
                })
                .transpose()?;
            let (n_points, k_points) = table_points(&record.tab_data);
            let n = Interpolator::new(&n_points, rule)
                .ok_or_else(|| MaterialError::EmptyTable { id: id() })?;
            let k = Interpolator::extinction(&k_points, rule)
                .ok_or_else(|| MaterialError::EmptyTable { id: id() })?;
            Source::Table { n, k, fit }
        } else {
            let formula = Formula::from_number(record.formula_num).ok_or_else(|| {
                MaterialError::UnsupportedFormula {
                    id: id(),
                    number: record.formula_num,
                }
            })?;
            if let Some(index) = record.coefficients.iter().position(|c| !c.is_finite()) {
                return Err(MaterialError::NonFiniteCoefficient { id: id(), index });
            }
            let k_points: Vec<(f64, f64)> = record
                .k_table
                .iter()
                .filter_map(|row| Some((row.lam_um?, row.k?)))
                .collect();
            Source::Formula {
                formula,
                coefficients: record.coefficients.clone(),
                k: Interpolator::extinction(&k_points, rule),
            }
        };
        Ok(Material {
            record,
            source,
            shift: (0.0, 0.0),
        })
    }

    /// The linear mix of two materials at `fraction` of the second (0 gives the first, 1 the
    /// second, a value outside 0 to 1 is held to it): n and k are `(1 - fraction)` of the
    /// first's and `fraction` of the second's at every wavelength, k held at 0 or more.
    /// This is the mixing rule of the graded interlayers of
    /// Inhomogeneities: the sublayers with linearly varying n that the Marseille group models an
    /// inhomogeneous layer with (Macleod, Thin-Film Optical Filters 5th ed., in the section on
    /// measuring optical properties), without an effective-medium approximation.
    pub fn mixed(first: &Material, second: &Material, fraction: f64) -> Material {
        let fraction = fraction.clamp(0.0, 1.0);
        let record = MaterialRecord {
            id: format!("{}+{}@{:.3}", first.id(), second.id(), fraction),
            name: format!(
                "{}/{} mix ({:.1}%)",
                first.id(),
                second.id(),
                fraction * 100.0
            ),
            ..MaterialRecord::default()
        };
        Material {
            record,
            source: Source::Mix {
                first: Box::new(first.clone()),
                second: Box::new(second.clone()),
                fraction,
            },
            shift: (0.0, 0.0),
        }
    }

    /// The layer that stands for a rough surface between `first` and `second` whose roughness
    /// has a correlation length long against the wavelength, `sigma_nm` rms (the single-layer
    /// model of C. K. Carniglia and D. G. Jensen, Appl. Opt. 41, 3167 (2002), Eqs. 16, 42 and 43;
    /// Macleod, Thin-Film Optical Filters 5th ed., chapter 16, the transition layer of thickness
    /// 2 sigma that carries the scattered light as an extinction coefficient). Its index and
    /// extinction follow the neighbours' dispersion wavelength by wavelength, from the real part
    /// of each neighbour's index:
    ///
    /// ```text
    /// n^2 = (n_a^2 + n_s^2) / 2        k = pi (n_a - n_s)^2 (n_a + n_s) d / (4 n lambda)
    /// ```
    ///
    /// with `d = 2 sigma` its thickness, which the caller gives the layer.
    pub fn scatter_layer(first: &Material, second: &Material, sigma_nm: f64) -> Material {
        let record = MaterialRecord {
            id: format!("{}|{}@scatter(l){}", first.id(), second.id(), sigma_nm),
            name: format!("{}/{} scatter layer", first.id(), second.id()),
            ..MaterialRecord::default()
        };
        Material {
            record,
            source: Source::Scatter {
                first: Box::new(first.clone()),
                second: Box::new(second.clone()),
                sigma_nm,
            },
            shift: (0.0, 0.0),
        }
    }

    /// The same material with `dn` added to n and `dk` to k at every wavelength, k held at 0
    /// or more (Macleod, Thin-Film Optical Filters 5th ed., section 2.2: absorption cannot be
    /// negative). The Variator and systematic deviations use this shift to move a film's
    /// index. Repeated shifts add together.
    pub fn shifted(&self, dn: f64, dk: f64) -> Material {
        let mut next = self.clone();
        next.shift = (self.shift.0 + dn, self.shift.1 + dk);
        next
    }

    /// Name a derived material without changing the model it evaluates.
    pub fn with_identity(mut self, id: &str, name: &str) -> Material {
        self.record.id = id.to_owned();
        self.record.name = name.to_owned();
        self
    }

    /// The same material at another temperature, with n mapped to
    /// `n_scale * n + n_offset` and k kept at each wavelength.
    pub fn at_temperature(self, id: &str, n_scale: f64, n_offset: f64) -> Material {
        let mut record = self.record.clone();
        record.id = id.to_string();
        Material {
            record,
            source: Source::Thermal {
                base: Box::new(self),
                n_scale,
                n_offset,
            },
            shift: (0.0, 0.0),
        }
    }

    pub fn record(&self) -> &MaterialRecord {
        &self.record
    }

    pub fn id(&self) -> &str {
        &self.record.id
    }

    pub fn name(&self) -> &str {
        &self.record.name
    }

    /// n and k at `lambda_nm`.
    ///
    /// Outside a table the value in its first or last row is held. A formula is
    /// extrapolated past the range it states, where n is NaN if the formula has no
    /// real, positive index there. A calculation at such a wavelength has no value
    /// either: [`Material::index_at`] says so as an error.
    pub fn nk(&self, lambda_nm: f64) -> Nk {
        let base = self.unshifted_nk(lambda_nm);
        if self.shift == (0.0, 0.0) {
            return base;
        }
        Nk {
            n: base.n + self.shift.0,
            k: (base.k + self.shift.1).max(0.0),
        }
    }

    fn unshifted_nk(&self, lambda_nm: f64) -> Nk {
        match &self.source {
            Source::Thermal { base, n_scale, n_offset } => {
                let Nk { n, k } = base.nk(lambda_nm);
                Nk { n: n_scale * n + n_offset, k }
            }
            Source::Scatter {
                first,
                second,
                sigma_nm,
            } => {
                let (a, b) = (first.nk(lambda_nm).n, second.nk(lambda_nm).n);
                let n = ((a * a + b * b) / 2.0).sqrt();
                let d = 2.0 * sigma_nm;
                Nk {
                    n,
                    k: std::f64::consts::PI * ((a - b) * (a - b)) * (a + b) * d
                        / (4.0 * n * lambda_nm),
                }
            }
            Source::Mix {
                first,
                second,
                fraction,
            } => {
                let (a, b) = (first.nk(lambda_nm), second.nk(lambda_nm));
                Nk {
                    n: (1.0 - fraction) * a.n + fraction * b.n,
                    k: ((1.0 - fraction) * a.k + fraction * b.k).max(0.0),
                }
            }
            Source::Table { n, k, fit } => {
                match fit.as_ref().filter(|f| f.reads(lambda_nm, false, false)) {
                    Some(fit) => {
                        let (n, k) = fit.nk(lambda_nm);
                        Nk { n, k }
                    }
                    None => Nk {
                        n: n.value(lambda_nm),
                        k: k.value(lambda_nm),
                    },
                }
            }
            Source::Formula {
                formula,
                coefficients,
                k,
            } => {
                let lambda_um = lambda_nm / 1000.0;
                Nk {
                    n: formula.index(coefficients, lambda_um).unwrap_or(f64::NAN),
                    k: k.as_ref().map_or(0.0, |k| k.value(lambda_um)),
                }
            }
        }
    }

    /// n and k at `lambda_nm` with their first three derivatives with respect to
    /// the vacuum wavelength in nm, exactly. A formula is differentiated in Taylor
    /// series arithmetic; a table gives the derivatives of the piece the wavelength
    /// is on, where a PCHIP piece is a cubic and a linear one a line, and at an
    /// interior knot the mean of the two pieces unless `side` names one of them.
    /// Outside a table its end value is held, with no slope, and the point is
    /// flagged out of range.
    ///
    /// `None` where n is not a real, positive number: the material has no
    /// derivatives where it has no index.
    pub fn dispersion(&self, lambda_nm: f64, side: Option<KnotSide>) -> Option<Dispersion> {
        let mut found = self.unshifted_dispersion(lambda_nm, side)?;
        if self.shift != (0.0, 0.0) {
            found.n[0] += self.shift.0;
            let k = found.k[0] + self.shift.1;
            if k <= 0.0 {
                found.k = [0.0; 4];
            } else {
                found.k[0] = k;
            }
        }
        Some(found)
    }

    fn unshifted_dispersion(&self, lambda_nm: f64, side: Option<KnotSide>) -> Option<Dispersion> {
        match &self.source {
            Source::Thermal { base, n_scale, n_offset } => {
                let mut dispersion = base.dispersion(lambda_nm, side)?;
                dispersion.n = dispersion.n.map(|value| n_scale * value);
                dispersion.n[0] += n_offset;
                Some(dispersion)
            }
            // A scatter layer has no derivatives here: it stands for the specular loss of a
            // surface, which nothing needs a group delay of.
            Source::Scatter { .. } => None,
            Source::Mix {
                first,
                second,
                fraction,
            } => {
                let (a, b) = (
                    first.dispersion(lambda_nm, side)?,
                    second.dispersion(lambda_nm, side)?,
                );
                let blend = |x: [f64; 4], y: [f64; 4]| {
                    [0, 1, 2, 3].map(|i| (1.0 - fraction) * x[i] + fraction * y[i])
                };
                Some(Dispersion {
                    n: blend(a.n, b.n),
                    k: blend(a.k, b.k),
                    in_range: a.in_range && b.in_range,
                    on_knot: a.on_knot || b.on_knot,
                })
            }
            Source::Table { n, k, fit } => {
                let (sn, sk) = (n.sample(lambda_nm, side), k.sample(lambda_nm, side));
                let in_range = sn.in_range && sk.in_range;
                // An end of the fit strictly inside the table is where the material changes
                // model and the value itself steps, so it counts as a knot.
                let on_fit_edge = fit.as_ref().is_some_and(|fit| {
                    let [first, last] = n.extent();
                    fit.range_nm()
                        .iter()
                        .any(|&edge| edge == lambda_nm && edge > first && edge < last)
                });
                let reads = |fit: &DispersionFit| {
                    fit.reads(
                        lambda_nm,
                        side == Some(KnotSide::Left),
                        side == Some(KnotSide::Right),
                    )
                };
                match fit.as_ref().filter(|fit| reads(fit)) {
                    Some(fit) => {
                        let series = fit.series(lambda_nm)?;
                        let per_nm = |s: Series| {
                            [s.0[0], s.0[1] / 1e3, 2.0 * s.0[2] / 1e6, 6.0 * s.0[3] / 1e9]
                        };
                        Some(Dispersion {
                            n: per_nm(series.n.into_index()?),
                            k: per_nm(series.k),
                            in_range,
                            on_knot: on_fit_edge,
                        })
                    }
                    None => Some(Dispersion {
                        n: derivatives_of(sn, 1.0),
                        k: derivatives_of(sk, 1.0),
                        in_range,
                        on_knot: sn.on_knot || sk.on_knot || on_fit_edge,
                    }),
                }
            }
            Source::Formula {
                formula,
                coefficients,
                k,
            } => {
                let lambda_um = lambda_nm / 1000.0;
                let series = formula.index_series(coefficients, lambda_um)?;
                let n = [
                    series[0],
                    series[1] / 1e3,
                    2.0 * series[2] / 1e6,
                    6.0 * series[3] / 1e9,
                ];
                let mut in_range = self.states_range_containing(lambda_nm);
                let mut on_knot = false;
                let k = match k {
                    Some(table) => {
                        let sample = table.sample(lambda_um, side);
                        in_range &= sample.in_range;
                        on_knot = sample.on_knot;
                        derivatives_of(sample, 1e3)
                    }
                    None => [0.0; 4],
                };
                Some(Dispersion {
                    n,
                    k,
                    in_range,
                    on_knot,
                })
            }
        }
    }

    /// Whether `lambda_nm` is inside the range the record declares. A record that
    /// declares none contains every wavelength.
    fn states_range_containing(&self, lambda_nm: f64) -> bool {
        let record = &self.record;
        match (record.lambda_min, record.lambda_max) {
            (Some(low), Some(high)) if record.range_declared => {
                let (low, high) = (low * 1000.0, high * 1000.0);
                !(low.is_finite() && high.is_finite()) || (lambda_nm >= low && lambda_nm <= high)
            }
            _ => true,
        }
    }

    /// n + ik at each wavelength of `wavelengths_nm`, in the order given.
    pub fn index_grid(&self, wavelengths_nm: &[f64]) -> Vec<Complex64> {
        wavelengths_nm
            .iter()
            .map(|&lambda_nm| self.nk(lambda_nm).complex())
            .collect()
    }

    /// Whether n is real and positive at `lambda_nm`.
    pub fn has_index_at(&self, lambda_nm: f64) -> bool {
        let n = self.nk(lambda_nm).n;
        n.is_finite() && n > 0.0
    }

    /// n at `lambda_nm`, for a calculation that has no result without it, such as a
    /// quarter wave or a monitor signal. A stand-in index would give a plausible
    /// result for a layer that is not there, so the material and the wavelength are
    /// reported instead.
    pub fn index_at(&self, lambda_nm: f64) -> Result<f64, MaterialError> {
        let n = self.nk(lambda_nm).n;
        if n.is_finite() && n > 0.0 {
            Ok(n)
        } else {
            Err(MaterialError::NoIndex {
                id: self.record.id.clone(),
                lambda_nm,
            })
        }
    }

    /// Whether n comes from a table, so that past the table's ends it is constant
    /// and has no dispersion. A formula carries on past the band it was fitted over.
    pub fn index_held_flat(&self) -> bool {
        match &self.source {
            Source::Thermal { base, .. } => base.index_held_flat(),
            Source::Mix { first, second, .. } | Source::Scatter { first, second, .. } => {
                first.index_held_flat() && second.index_held_flat()
            }
            Source::Table { .. } => true,
            Source::Formula { .. } => !self.record.tab_data.is_empty(),
        }
    }

    /// The wavelength extent in nm of each table the optical constants are read
    /// from: n and k of a table material, the k table beside a formula. Outside its
    /// extent a table holds its end value, so these bound what can be evaluated
    /// whatever range the material states.
    pub fn table_extents_nm(&self) -> Vec<[f64; 2]> {
        match &self.source {
            Source::Thermal { base, .. } => base.table_extents_nm(),
            Source::Table { n, k, .. } => vec![n.extent(), k.extent()],
            Source::Formula { k: Some(k), .. } => {
                let [first, last] = k.extent();
                vec![[first * 1000.0, last * 1000.0]]
            }
            Source::Formula { k: None, .. } => Vec::new(),
            Source::Mix { first, second, .. } | Source::Scatter { first, second, .. } => {
                let mut extents = first.table_extents_nm();
                extents.extend(second.table_extents_nm());
                extents
            }
        }
    }
}

type Points = Vec<(f64, f64)>;

/// The points of a table's n and of its k, `(wavelength nm, value)`. A k with no
/// number is 0; a row without a wavelength or an n is left out.
fn table_points(rows: &[Vec<Option<f64>>]) -> (Points, Points) {
    let cell = |row: &Vec<Option<f64>>, i: usize| row.get(i).copied().flatten().unwrap_or(f64::NAN);
    let mut n_points = Vec::with_capacity(rows.len());
    let mut k_points = Vec::with_capacity(rows.len());
    for row in rows {
        let (lambda, n, k) = (cell(row, 0), cell(row, 1), cell(row, 2));
        if lambda.is_finite() && n.is_finite() {
            n_points.push((lambda, n));
            k_points.push((lambda, if k.is_finite() { k } else { 0.0 }));
        }
    }
    (n_points, k_points)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record(json: &str) -> MaterialRecord {
        serde_json::from_str(json).unwrap()
    }

    fn material(json: &str) -> Material {
        Material::from_record(record(json)).unwrap()
    }

    #[test]
    fn a_shifted_material_adds_to_n_and_k_and_holds_k_at_zero() {
        let m = material(
            r#"{"id":"t","formulaNum":-1,"tabData":[[400,1.5,0],[500,1.8,0.04],[650,1.65,0.01]]}"#,
        );
        let up = m.shifted(0.02, 0.01);
        let nk = up.nk(500.0);
        assert!((nk.n - 1.82).abs() < 1e-15 && (nk.k - 0.05).abs() < 1e-15);
        let down = m.shifted(-0.05, -0.02);
        assert!((down.nk(500.0).k - 0.02).abs() < 1e-15);
        assert_eq!(down.nk(400.0).k, 0.0);
        let d = down.dispersion(400.0, None).unwrap();
        assert_eq!(d.k, [0.0; 4]);
        assert!((d.n[0] - 1.45).abs() < 1e-15);
        assert_eq!(m.shifted(0.0, 0.0).nk(500.0), m.nk(500.0));
        let twice = m.shifted(0.01, 0.0).shifted(0.01, 0.0);
        assert!((twice.nk(500.0).n - 1.82).abs() < 1e-15);
    }

    #[test]
    fn a_table_gives_its_rows_at_the_knots() {
        let m = material(
            r#"{"id":"t","formulaNum":-1,"tabData":[[400,1.5,0],[500,1.8,0.04],[650,1.65,0.01]]}"#,
        );
        assert_eq!(m.nk(500.0), Nk { n: 1.8, k: 0.04 });
        assert_eq!(m.nk(100.0), Nk { n: 1.5, k: 0.0 });
        assert_eq!(m.nk(9000.0), Nk { n: 1.65, k: 0.01 });
    }

    #[test]
    fn a_missing_k_is_zero_and_a_negative_k_is_read_as_zero() {
        let m = material(
            r#"{"id":"t","formulaNum":-1,"tabData":[[400,1.5,null],[450,1.6,-0.02],[600,1.7]]}"#,
        );
        assert_eq!(m.nk(400.0).k, 0.0);
        assert_eq!(m.nk(450.0).k, 0.0);
        assert_eq!(m.nk(600.0).k, 0.0);
    }

    #[test]
    fn a_row_without_a_wavelength_or_an_n_is_left_out() {
        let m = material(
            r#"{"id":"t","formulaNum":-1,"tabData":[[null,1.5,0],[500,null,0],[600,1.7,0.1]]}"#,
        );
        assert_eq!(m.nk(100.0), Nk { n: 1.7, k: 0.1 });
        let none = Material::from_record(record(
            r#"{"id":"e","formulaNum":-1,"tabData":[[null,1.5,0]]}"#,
        ));
        assert_eq!(
            none.unwrap_err(),
            MaterialError::EmptyTable { id: "e".into() }
        );
    }

    #[test]
    fn a_formula_takes_its_k_from_the_table_in_micrometres() {
        let m = material(
            r#"{"id":"f","formulaNum":102,"coefficients":[1.5],
                "kTable":[{"lam_um":0.4,"k":0.001},{"lam_um":0.8,"k":0.003}],"interp":"linear"}"#,
        );
        assert_eq!(m.nk(600.0).n, 1.5);
        assert!((m.nk(600.0).k - 0.002).abs() < 1e-15);
        assert_eq!(m.nk(300.0).k, 0.001);
    }

    #[test]
    fn no_index_is_nan_and_an_error_where_one_is_needed() {
        let m = material(r#"{"id":"s","formulaNum":2,"coefficients":[4.0,1.0]}"#);
        assert!(m.nk(500.0).n.is_nan());
        assert!(!m.has_index_at(500.0));
        assert_eq!(
            m.index_at(500.0).unwrap_err(),
            MaterialError::NoIndex {
                id: "s".into(),
                lambda_nm: 500.0
            }
        );
        assert!(m.index_at(2000.0).is_ok());
    }

    #[test]
    fn a_formula_without_an_evaluator_does_not_build() {
        let error =
            Material::from_record(record(r#"{"id":"u","formulaNum":14,"coefficients":[1]}"#))
                .unwrap_err();
        assert_eq!(
            error,
            MaterialError::UnsupportedFormula {
                id: "u".into(),
                number: 14
            }
        );
        let built_in_function = Material::from_record(record(r#"{"id":"b","formulaNum":0}"#));
        assert!(built_in_function.is_err());
    }

    #[test]
    fn a_coefficient_that_is_not_finite_does_not_build() {
        let mut r = record(r#"{"id":"c","formulaNum":102,"coefficients":[1.5,0]}"#);
        r.coefficients[1] = f64::INFINITY;
        assert_eq!(
            Material::from_record(r).unwrap_err(),
            MaterialError::NonFiniteCoefficient {
                id: "c".into(),
                index: 1
            }
        );
    }

    #[test]
    fn an_active_dispersion_fit_that_states_no_model_does_not_build() {
        let table = r#""formulaNum":-1,"tabData":[[400,1.5,0]]"#;
        for fit in [
            r#"{"active":true}"#,
            r#"{"active":true,"rangeNm":[400,800]}"#,
            r#"{"active":true,"rangeNm":[400],"n":{"kind":"zero"},"k":{"kind":"zero"}}"#,
            r#"{"active":true,"rangeNm":[400,800],"complex":{}}"#,
        ] {
            let json = format!(r#"{{"id":"d",{table},"dispersionFit":{fit}}}"#);
            assert_eq!(
                Material::from_record(record(&json)).unwrap_err(),
                MaterialError::DispersionFit { id: "d".into() },
                "{fit}"
            );
        }
        let inactive = format!(r#"{{"id":"d",{table},"dispersionFit":{{"active":false}}}}"#);
        assert!(Material::from_record(record(&inactive)).is_ok());
        // A formula is not read through a fit, whatever it says.
        let formula =
            r#"{"id":"f","formulaNum":102,"coefficients":[1.5],"dispersionFit":{"active":true}}"#;
        assert_eq!(material(formula).nk(500.0).n, 1.5);
    }

    /// A table of n = 2 from 400 to 1200 nm, read through the fit inside 500 to 900 nm.
    fn fitted(n: &str, k: &str) -> Material {
        material(&format!(
            r#"{{"id":"t","formulaNum":-1,"tabData":[[400,2,0.01],[800,2,0.01],[1200,2,0.01]],
                "dispersionFit":{{"active":true,"rangeNm":[500,900],"n":{n},"k":{k}}}}}"#
        ))
    }

    #[test]
    fn a_fit_replaces_the_table_inside_its_range_and_the_ends_are_in_it() {
        let m = fitted(
            r#"{"kind":"cauchy","coefficients":[1.5,0.004]}"#,
            r#"{"kind":"zero"}"#,
        );
        let cauchy = |nm: f64| 1.5 + 0.004 / (nm / 1000.0).powi(2);
        for nm in [500.0, 700.0, 900.0] {
            let nk = m.nk(nm);
            assert!((nk.n - cauchy(nm)).abs() < 1e-15, "{nm}");
            assert_eq!(nk.k, 0.0);
        }
        // Outside it the table speaks again.
        for nm in [499.999, 900.001, 400.0, 1200.0] {
            assert_eq!(m.nk(nm), Nk { n: 2.0, k: 0.01 }, "{nm}");
        }
    }

    /// The derivatives per nm of each kind of component against their closed forms.
    #[test]
    fn the_derivatives_of_a_fit_are_those_of_its_formula() {
        let nm = 650.0;
        let w = nm / 1000.0;
        // Cauchy: n = c0 + c1 w^-2, dn/dnm = -2 c1 w^-3 / 1000, d2 = 6 c1 w^-4 / 1e6.
        let cauchy = fitted(
            r#"{"kind":"cauchy","coefficients":[1.5,0.004]}"#,
            r#"{"kind":"zero"}"#,
        );
        let d = cauchy.dispersion(nm, None).unwrap();
        assert!((d.n[1] - (-2.0 * 0.004 / w.powi(3) / 1e3)).abs() < 1e-18);
        assert!((d.n[2] - (6.0 * 0.004 / w.powi(4) / 1e6)).abs() < 1e-21);
        assert!((d.n[3] - (-24.0 * 0.004 / w.powi(5) / 1e9)).abs() < 1e-24);
        assert_eq!(d.k, [0.0; 4]);
        // Urbach: k = a exp(b / w + c w), dk/dnm = k (-b / w^2 + c) / 1000.
        let urbach = fitted(
            r#"{"kind":"cauchy","coefficients":[2]}"#,
            r#"{"kind":"urbach","coefficients":[0.0001,-1.2,1.1]}"#,
        );
        let d = urbach.dispersion(nm, None).unwrap();
        let k = 0.0001 * (-1.2 / w + 1.1 * w).exp();
        assert!((d.k[0] - k).abs() < 1e-18);
        assert!((d.k[1] - k * (1.2 / (w * w) + 1.1) / 1e3).abs() < 1e-18);
        // Sellmeier, one term: n^2 = c0 + c1 w^2 / (w^2 - c2).
        let sellmeier = fitted(
            r#"{"kind":"sellmeier","coefficients":[1.1,0.9,0.01],"terms":1}"#,
            r#"{"kind":"zero"}"#,
        );
        let d = sellmeier.dispersion(nm, None).unwrap();
        let n2 = 1.1 + 0.9 * w * w / (w * w - 0.01);
        assert!((d.n[0] - n2.sqrt()).abs() < 1e-15);
        let dn2 = -2.0 * 0.9 * 0.01 * w / (w * w - 0.01).powi(2);
        assert!((d.n[1] - dn2 / (2.0 * n2.sqrt()) / 1e3).abs() < 1e-17);
    }

    /// The complex model: n + ik is the principal root of the dielectric function, and the
    /// series agrees with differences of it.
    #[test]
    fn a_complex_fit_is_the_root_of_its_dielectric_function() {
        let json = r#"{"id":"m","formulaNum":-1,"tabData":[[300,1,3],[2500,1,3]],
            "dispersionFit":{"active":true,"rangeNm":[400,2000],"complex":{
              "epsilonInfinity":1.5,"plasmaEnergyEv":9.0,"drudeDampingEv":0.05,
              "oscillators":[{"strengthEv2":4.0,"resonanceEv":2.6,"dampingEv":0.5},
                             {"strengthEv2":2.0,"resonanceEv":4.1,"dampingEv":0.9}]}}}"#;
        let m = material(json);
        let eps = |nm: f64| {
            let e = 1.239_841_984 / (nm / 1000.0);
            let i = Complex64::new(0.0, 1.0);
            Complex64::new(1.5, 0.0) - 81.0 / (e * e + i * 0.05 * e)
                + 4.0 / (2.6f64.powi(2) - e * e - i * 0.5 * e)
                + 2.0 / (4.1f64.powi(2) - e * e - i * 0.9 * e)
        };
        for nm in [450.0, 650.0, 1500.0] {
            let want = eps(nm).sqrt();
            let nk = m.nk(nm);
            assert!(
                (nk.n - want.re).abs() < 1e-13 && (nk.k - want.im).abs() < 1e-13,
                "{nm}"
            );
            assert!(nk.k >= 0.0);
            // A central difference of fourth order for the first derivative.
            let h = 0.1;
            let at = |x: f64| m.nk(x);
            let slope = |f: &dyn Fn(Nk) -> f64| {
                (-f(at(nm + 2.0 * h)) + 8.0 * f(at(nm + h)) - 8.0 * f(at(nm - h))
                    + f(at(nm - 2.0 * h)))
                    / (12.0 * h)
            };
            let d = m.dispersion(nm, None).unwrap();
            assert!(
                (d.n[1] - slope(&|v| v.n)).abs() < 1e-8 * d.n[1].abs().max(1e-5),
                "{nm}"
            );
            assert!(
                (d.k[1] - slope(&|v| v.k)).abs() < 1e-8 * d.k[1].abs().max(1e-5),
                "{nm}"
            );
        }
    }

    #[test]
    fn a_sellmeier_fit_with_a_pole_has_no_index_there() {
        let m = fitted(
            r#"{"kind":"sellmeier","coefficients":[1.0,0.9,0.36],"terms":1}"#,
            r#"{"kind":"zero"}"#,
        );
        // w^2 below the pole 0.36 um^2 (w = 0.6 um): n^2 = 1 + 0.9 w^2 / (w^2 - 0.36) < 0.
        assert!(m.nk(550.0).n.is_nan());
        assert!(m.dispersion(550.0, None).is_none());
        assert!(m.nk(800.0).n > 1.0);
    }

    #[test]
    fn the_fit_ends_are_knots_and_a_side_reads_the_table_beyond_them() {
        let m = fitted(
            r#"{"kind":"cauchy","coefficients":[1.5,0.004]}"#,
            r#"{"kind":"zero"}"#,
        );
        let at = |nm, side| m.dispersion(nm, side).unwrap();
        // Both ends are strictly inside the table, which runs from 400 to 1200 nm.
        for nm in [500.0, 900.0] {
            assert!(at(nm, None).on_knot, "{nm}");
        }
        assert!(!at(700.0, None).on_knot);
        // The fit is read at an end unless the side names the table.
        assert!((at(500.0, None).n[0] - (1.5 + 0.004 / 0.25)).abs() < 1e-15);
        assert_eq!(at(500.0, Some(KnotSide::Left)).n[0], 2.0);
        assert!((at(500.0, Some(KnotSide::Right)).n[0] - (1.5 + 0.004 / 0.25)).abs() < 1e-15);
        assert_eq!(at(900.0, Some(KnotSide::Right)).n[0], 2.0);
        assert!((at(900.0, Some(KnotSide::Left)).n[0] - (1.5 + 0.004 / 0.81)).abs() < 1e-15);
        // Outside the fit the table's slope is its own: none, the table being flat.
        assert_eq!(at(1000.0, None).n[1], 0.0);
    }

    #[test]
    fn index_grid_is_n_plus_ik() {
        let m = material(
            r#"{"id":"t","formulaNum":-1,"tabData":[[400,1.5,0.1],[800,1.7,0.3]],"interp":"linear"}"#,
        );
        let grid = m.index_grid(&[400.0, 600.0]);
        assert_eq!(grid[0], Complex64::new(1.5, 0.1));
        assert!((grid[1] - Complex64::new(1.6, 0.2)).norm() < 1e-15);
    }
}
