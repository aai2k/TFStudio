//! Psi and Delta of every design file in the JavaScript app's test corpus against what its
//! Ellipsometry window computes (`computeEllipsometrySweep`, recorded by
//! `tools/reference/ellipsometry.mjs`): the front and the back coating where a design has
//! layers on it, against wavelength and against angle, in both conventions of Delta.
//!
//! The window takes the reflection coefficients from the phase kernel, with indices as
//! jets; here they come from the plain kernel. They agree to rounding, so this also holds
//! the two kernels together at the complex reflection coefficient.

mod common;

use common::{Worst, data, design_file};
use serde::Deserialize;
use tf_design::Design;
use tf_optics::{
    DeltaConvention, EllipsometrySide, angle_sweep, ellipsometry_angles, ellipsometry_spectrum,
    wavelength_grid,
};

#[derive(Deserialize)]
struct File {
    designs: Vec<RecordedDesign>,
}

#[derive(Deserialize)]
struct RecordedDesign {
    name: String,
    sweeps: Vec<Sweep>,
}

#[derive(Deserialize)]
struct Sweep {
    mode: String,
    side: String,
    #[serde(rename = "deltaConvention")]
    delta_convention: String,
    #[serde(rename = "lambdaStart")]
    lambda_start: Option<f64>,
    #[serde(rename = "lambdaEnd")]
    lambda_end: Option<f64>,
    #[serde(rename = "lambdaStep")]
    lambda_step: Option<f64>,
    #[serde(rename = "thetaDeg")]
    theta_deg: Option<f64>,
    #[serde(rename = "lambdaNm")]
    lambda_nm: Option<f64>,
    #[serde(rename = "angleStart")]
    angle_start: Option<f64>,
    #[serde(rename = "angleEnd")]
    angle_end: Option<f64>,
    #[serde(rename = "angleStep")]
    angle_step: Option<f64>,
    x: Vec<Option<f64>>,
    psi_deg: Vec<Option<f64>>,
    delta_deg: Vec<Option<f64>>,
}

/// The difference of two angles in degrees, around the turn, and zero where both are NaN.
fn turn(got: f64, want: Option<f64>) -> f64 {
    match want {
        None => {
            if got.is_nan() {
                0.0
            } else {
                f64::INFINITY
            }
        }
        Some(want) if got.is_nan() => f64::INFINITY * want.abs().max(1.0),
        Some(want) => {
            let d = (got - want).abs() % 360.0;
            d.min(360.0 - d)
        }
    }
}

#[test]
fn sweeps_match_the_ellipsometry_window() {
    let file: File = data("ellipsometry.json");
    // The same arithmetic on the same indices through two kernels: the worst differences
    // seen are 3e-13 degrees in Psi and 2e-11 in Delta, which is an angle of two phases and
    // is worst near a zero of r_p. Psi and Delta are angles, so the allowances are absolute.
    let mut psi = Worst::new("Psi, degrees", 1e-10);
    let mut delta = Worst::new("Delta, degrees", 1e-9);
    let (mut sweeps, mut points) = (0, 0);
    for recorded in &file.designs {
        let design = Design::read(&design_file(&format!("{}.tfs", recorded.name))).unwrap();
        for sweep in &recorded.sweeps {
            let at = format!(
                "{} {} {} Delta {}",
                recorded.name, sweep.side, sweep.mode, sweep.delta_convention
            );
            let side = if sweep.side == "front" {
                EllipsometrySide::Front
            } else {
                EllipsometrySide::Back
            };
            let convention = if sweep.delta_convention == "azzam" {
                DeltaConvention::Azzam
            } else {
                DeltaConvention::Reversed
            };
            let got = if sweep.mode == "spectral" {
                let (a, b) = (sweep.lambda_start.unwrap(), sweep.lambda_end.unwrap());
                let grid = wavelength_grid(a.min(b), a.max(b), sweep.lambda_step.unwrap()).unwrap();
                assert_eq!(grid.len(), sweep.x.len(), "{at}: wavelengths");
                for (g, w) in grid.iter().zip(&sweep.x) {
                    assert_eq!(Some(*g), *w, "{at}: wavelength");
                }
                ellipsometry_spectrum(&design, side, &grid, sweep.theta_deg.unwrap(), convention)
            } else {
                let angles = angle_sweep(
                    sweep.angle_start.unwrap(),
                    sweep.angle_end.unwrap(),
                    sweep.angle_step.unwrap(),
                );
                assert_eq!(angles.len(), sweep.x.len(), "{at}: angles");
                for (g, w) in angles.iter().zip(&sweep.x) {
                    assert_eq!(Some(*g), *w, "{at}: angle");
                }
                ellipsometry_angles(&design, side, sweep.lambda_nm.unwrap(), &angles, convention)
            }
            .unwrap_or_else(|e| panic!("{at}: {e}"));
            sweeps += 1;
            for (i, (g, w)) in got.psi_deg.iter().zip(&sweep.psi_deg).enumerate() {
                points += 1;
                let d = match w {
                    None => turn(*g, None),
                    Some(w) => (g - w).abs(),
                };
                psi.check(d, || format!("{at} Psi[{i}]"));
            }
            for (i, (g, w)) in got.delta_deg.iter().zip(&sweep.delta_deg).enumerate() {
                delta.check(turn(*g, *w), || format!("{at} Delta[{i}]"));
            }
        }
    }
    psi.report();
    delta.report();
    println!("  {sweeps} sweeps, {points} points");
    assert!(sweeps >= 100);
}
