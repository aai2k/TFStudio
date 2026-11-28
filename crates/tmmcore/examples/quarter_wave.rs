//! A quarter-wave MgF2 layer on glass, at 550 nm, normal incidence.

use num_complex::Complex64;
use tmmcore::{Layer, Polarization, Stack, coefficients};

fn main() -> Result<(), tmmcore::TmmError> {
    let layers = [Layer {
        index: Complex64::new(1.38, 0.0),
        thickness_nm: 550.0 / (4.0 * 1.38),
    }];
    let stack = Stack {
        incident: Complex64::new(1.0, 0.0),
        substrate: Complex64::new(1.52, 0.0),
        layers: &layers,
    };
    let c = coefficients(550.0, 0.0, Polarization::S, &stack)?;
    println!("{}", c.rta.reflectance);
    Ok(())
}
