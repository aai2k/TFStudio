//! Macleod turning-value monitoring at normal incidence from air, on the growing part.
//! H. A. Macleod, Optica Acta 19 (1972), 1-28, doi:10.1080/713818494.

use crate::{MonitorError, Side, deposition::layers_in_order};
use num_complex::Complex64;
use serde::Serialize;
use tf_design::Design;
use tmmcore::{Layer, Polarization, Stack, interface_admittances};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TurningRow {
    pub layer: usize,
    pub material: String,
    pub quarter_waves: f64,
    pub sensitivity: Option<f64>,
    pub status: &'static str,
}

fn near(a: f64, b: f64) -> bool {
    (a - b).abs() <= 32.0 * f64::EPSILON * a.abs().max(b.abs())
}

// Fraction of the returning field lost in a round trip (also the one-way
// intensity loss). Test at least one quarter wave, including in the next film
// whose admittance circle the approximation uses.
fn propagation_loss(film: Layer, lambda: f64) -> f64 {
    let distance = film.thickness_nm.max(lambda / (4.0 * film.index.re));
    let depth = 4.0 * std::f64::consts::PI * film.index.im.abs() * distance / lambda;
    -(-depth).exp_m1()
}

// For a lossless film, (|Y|² + n²)/(2 Re Y) is constant around its admittance circle.
// Switching from film a to film b after a signal error changes the new circle's
// real-axis intercept. S is the magnitude of d ln(Y_turn) / dR, with R a fraction.
fn dielectric_score(a: f64, b: f64, rear: Complex64, y: f64) -> Result<f64, &'static str> {
    if near(a, 1.0) || (rear - a).norm() <= 32.0 * f64::EPSILON * a {
        return Err("flat");
    }
    if near(y, b) || !(y > 0.0 && y.is_finite()) {
        return Err("singular");
    }
    let contrast = ((b - a) * (b + a)) / ((1.0 - a) * (1.0 + a));
    let factor = (1.0 + y) / (y - b) * ((1.0 + y) / (y + b));
    let value = (contrast * factor * ((1.0 + y) / y) * (1.0 + y) * 0.25).abs();
    value.is_finite().then_some(value).ok_or("singular")
}

fn score(
    [film, next]: [Layer; 2],
    rear: Complex64,
    y: f64,
    waves: f64,
    lambda: f64,
) -> (Option<f64>, &'static str) {
    let quarters = waves.round();
    if quarters < 1.0 || (waves - quarters).abs() > 1e-6 {
        return (None, "nonIntegral");
    }
    let a = film.index.re;
    let weak_loss = film.index.im != 0.0 || next.index.im != 0.0;
    let (endpoint, status) = if weak_loss {
        // A screening tolerance on field damping, not an error bound on S.
        const MAX_FIELD_LOSS: f64 = 0.001;
        if [film, next]
            .iter()
            .any(|&layer| propagation_loss(layer, lambda) > MAX_FIELD_LOSS)
        {
            return (None, "absorbing");
        }
        // Project just this integer-QW film onto its dielectric endpoint.
        // The deposited backing still includes all measured complex indices.
        let projected = if quarters % 2.0 == 0.0 {
            rear
        } else {
            a * a / rear
        };
        (projected.re, "dielectricEstimate")
    } else {
        (y, "ok")
    };
    match dielectric_score(a, next.index.re, rear, endpoint) {
        Ok(value) => (Some(value), status),
        Err(reason) => (None, reason),
    }
}

pub fn turning_sensitivity(design: &Design, side: Side) -> Result<Vec<TurningRow>, MonitorError> {
    let lambda = design.reference_wavelength_nm();
    let substrate = design
        .material(&design.substrate.material)?
        .nk(lambda)
        .complex();
    let mut films = Vec::new();
    let mut rows = Vec::new();
    for (i, layer) in layers_in_order(design, side).into_iter().enumerate() {
        if !layer.is_present() {
            continue;
        }
        let material = layer.material.as_deref().unwrap_or_default();
        let index = design.material(material)?.nk(lambda).complex();
        let thickness_nm = layer.thickness_nm();
        films.push(Layer {
            index,
            thickness_nm,
        });
        rows.push(TurningRow {
            layer: i + 1,
            material: material.into(),
            quarter_waves: 4.0 * index.re * thickness_nm / lambda,
            sensitivity: None,
            status: "last",
        });
    }
    films.reverse();
    let stack = Stack {
        incident: Complex64::new(1.0, 0.0),
        substrate,
        layers: &films,
    };
    let ends = interface_admittances(lambda, 0.0, Polarization::S, &stack)
        .map_err(|error| MonitorError::Settings(error.to_string()))?;
    for (at, row) in rows.iter_mut().enumerate() {
        let i = films.len() - 1 - at;
        if i > 0 {
            (row.sensitivity, row.status) = score(
                [films[i], films[i - 1]],
                ends.interfaces[i + 1],
                ends.interfaces[i].re,
                row.quarter_waves,
                lambda,
            );
        }
    }
    Ok(rows)
}
