//! The admittance of a stack at each of its interfaces, which the admittance diagram
//! plots. Conventions are those at the top of `lib.rs`.
//!
//! # Method
//!
//! As the reference plane moves from the substrate to the front of the stack, the
//! surface admittance there is `Y = C / B` with `[B, C] = M [1, eta_s]`, `M` the
//! product of the characteristic matrices of the layers between the plane and the
//! substrate (Macleod, Thin-Film Optical Filters 5th ed., chapter 3, Admittance Loci).
//! The right-partial vectors `[E, H]` at the end of each layer are the ones the field
//! profile builds, so `Y[k] = H / E` at the front face of layer `k`. A layer past the
//! opaque bound is held short by a real factor common to both components, which
//! cancels from the ratio.
//!
//! This crate's matrices are the complex conjugate of Macleod's, so the admittances
//! are the conjugates of the ones his diagrams show: the imaginary part is drawn with
//! the sign reversed.

use crate::arith::{self, ONE, Vec2};
use crate::error::{Location, TmmError};
use crate::layer::{Incidence, admittance, incident_cos_theta, layer_matrix, snell_cos_theta};
use crate::stack::{
    Polarization, Stack, check_angle, check_index, check_thickness, check_wavelength,
};
use num_complex::Complex64;
use std::f64::consts::PI;

/// A layer of positive thickness as the admittance loci take it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LayerAdmittance {
    /// The tilted admittance of the layer, `n cos(theta)` for s and `n / cos(theta)` for p.
    pub admittance: Complex64,
    /// The phase thickness `(2 pi / lambda) n d cos(theta)` of the whole layer, not held
    /// to any bound.
    pub phase: Complex64,
}

/// The admittances at the interfaces of a stack.
#[derive(Clone, Debug, PartialEq)]
pub struct InterfaceAdmittances {
    /// Tilted admittance of the incident medium.
    pub incident: Complex64,
    /// Tilted admittance of the substrate.
    pub substrate: Complex64,
    /// `N + 1` values for `N` layers of positive thickness: `interfaces[k]` is the
    /// surface admittance at the front face of layer `k`, and `interfaces[N]` is the
    /// substrate's own.
    pub interfaces: Vec<Complex64>,
    /// The layers of positive thickness, in the order light meets them.
    pub layers: Vec<LayerAdmittance>,
}

/// The admittance at every interface of `stack` at one wavelength, angle and
/// polarization. Arguments are as for [`crate::coefficients`]; layers with no positive
/// thickness are left out.
pub fn interface_admittances(
    wavelength_nm: f64,
    angle_deg: f64,
    pol: Polarization,
    stack: &Stack<'_>,
) -> Result<InterfaceAdmittances, TmmError> {
    check_wavelength(wavelength_nm)?;
    check_angle(angle_deg)?;
    check_index(stack.incident, Location::Incident)?;
    check_index(stack.substrate, Location::Substrate)?;
    for (i, layer) in stack.layers.iter().enumerate() {
        check_index(layer.index, Location::Layer(i))?;
        check_thickness(layer.thickness_nm, i)?;
    }

    let a = Incidence::new(angle_deg);
    let n0 = stack.incident;
    let eta0 = admittance(n0, incident_cos_theta(n0, a), pol);
    let eta_s = admittance(
        stack.substrate,
        snell_cos_theta(n0, a, stack.substrate),
        pol,
    );

    let present: Vec<(Complex64, f64, Complex64)> = stack
        .layers
        .iter()
        .filter(|l| l.thickness_nm > 0.0)
        .map(|l| (l.index, l.thickness_nm, snell_cos_theta(n0, a, l.index)))
        .collect();
    let k0 = (2.0 * PI) / wavelength_nm;

    let mut at = vec![Vec2 { x: ONE, y: eta_s }; present.len() + 1];
    for k in (0..present.len()).rev() {
        let (index, thickness, cos_theta) = present[k];
        let (matrix, _) = layer_matrix(index, thickness, wavelength_nm, cos_theta, pol);
        at[k] = matrix.apply(at[k + 1]);
    }
    Ok(InterfaceAdmittances {
        incident: eta0,
        substrate: eta_s,
        interfaces: at.iter().map(|v| arith::div(v.y, v.x)).collect(),
        layers: present
            .iter()
            .map(|&(index, thickness, cos_theta)| LayerAdmittance {
                admittance: admittance(index, cos_theta, pol),
                phase: index * Complex64::new(k0 * thickness, 0.0) * cos_theta,
            })
            .collect(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const AIR: Complex64 = Complex64::new(1.0, 0.0);
    const GLASS: Complex64 = Complex64::new(1.52, 0.0);

    fn layer(n: f64, d: f64) -> crate::Layer {
        crate::Layer {
            index: Complex64::new(n, 0.0),
            thickness_nm: d,
        }
    }

    #[test]
    fn a_bare_substrate_has_its_own_admittance_at_the_only_interface() {
        let stack = Stack {
            incident: AIR,
            substrate: GLASS,
            layers: &[],
        };
        let y = interface_admittances(550.0, 0.0, Polarization::S, &stack).unwrap();
        assert_eq!(y.interfaces, vec![GLASS]);
        assert_eq!(y.incident, AIR);
        assert!(y.layers.is_empty());
    }

    #[test]
    fn a_quarter_wave_film_turns_the_substrate_into_the_film_squared_over_it() {
        // At a quarter wave Y = eta^2 / eta_s (Macleod, Admittance Loci).
        let n = 1.38;
        let d = 550.0 / (4.0 * n);
        let layers = [layer(n, d)];
        let stack = Stack {
            incident: AIR,
            substrate: GLASS,
            layers: &layers,
        };
        let y = interface_admittances(550.0, 0.0, Polarization::S, &stack).unwrap();
        assert_eq!(y.interfaces[1], GLASS);
        let want = n * n / GLASS.re;
        assert!(
            (y.interfaces[0].re - want).abs() < 1e-12,
            "{}",
            y.interfaces[0]
        );
        assert!(y.interfaces[0].im.abs() < 1e-12);
        assert!((y.layers[0].phase.re - std::f64::consts::FRAC_PI_2).abs() < 1e-12);
        assert_eq!(y.layers[0].admittance, Complex64::new(n, 0.0));
    }

    #[test]
    fn the_front_admittance_gives_the_reflectance_of_the_plain_kernel() {
        let layers = [layer(2.3, 60.0), layer(1.46, 95.0), layer(2.3, 40.0)];
        for angle in [0.0, 35.0, 70.0] {
            for pol in [Polarization::S, Polarization::P] {
                let stack = Stack {
                    incident: AIR,
                    substrate: GLASS,
                    layers: &layers,
                };
                let y = interface_admittances(480.0, angle, pol, &stack).unwrap();
                let front = y.interfaces[0];
                let r = arith::div(y.incident - front, y.incident + front);
                let want = crate::coefficients(480.0, angle, pol, &stack)
                    .unwrap()
                    .rta
                    .reflectance;
                assert!((r.norm_sqr() - want).abs() < 1e-13, "{angle} {pol:?}");
            }
        }
    }

    #[test]
    fn layers_of_no_thickness_are_left_out() {
        let layers = [layer(2.0, 0.0), layer(1.5, f64::NAN), layer(1.4, 100.0)];
        let stack = Stack {
            incident: AIR,
            substrate: GLASS,
            layers: &layers,
        };
        let y = interface_admittances(550.0, 0.0, Polarization::P, &stack).unwrap();
        assert_eq!(y.layers.len(), 1);
        assert_eq!(y.interfaces.len(), 2);
    }

    #[test]
    fn an_invalid_wavelength_is_an_error() {
        let stack = Stack {
            incident: AIR,
            substrate: GLASS,
            layers: &[],
        };
        assert!(interface_admittances(0.0, 0.0, Polarization::S, &stack).is_err());
    }
}
