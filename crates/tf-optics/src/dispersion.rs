//! The index of a material as a Taylor jet in angular frequency, the form the phase
//! kernel takes.

use num_complex::Complex64;
use tf_materials::{KnotSide, Material};
use tmmcore::{Jet, omega_from_wavelength_nm};

/// n + ik of a material at one wavelength with its first three derivatives with
/// respect to angular frequency in rad/fs: the jet `[n + ik, d/dw, (d2/dw2)/2,
/// (d3/dw3)/6]`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct IndexJet {
    pub jet: Jet,
    /// Inside the data the material states: its declared range and every table it
    /// reads.
    pub in_range: bool,
    /// At an interior knot of a table, where the derivatives are the mean of the
    /// two pieces.
    pub on_knot: bool,
}

/// The jet of `material` at `wavelength_nm`, or `None` where n is not a real,
/// positive number and so there are no derivatives either.
///
/// [`Material::dispersion`] gives the derivatives with respect to wavelength; they
/// are composed here with the wavelength as a function of frequency,
/// `lambda(w) = 2 pi c / w`, so that `n(lambda(w))` is expanded in `w`. At an
/// interior knot of a table the two adjacent pieces are averaged unless `side`
/// names one of them.
pub fn index_jet(
    material: &Material,
    wavelength_nm: f64,
    side: Option<KnotSide>,
) -> Option<IndexJet> {
    let dispersion = material.dispersion(wavelength_nm, side)?;
    let omega = omega_from_wavelength_nm(wavelength_nm);
    let wavelength = Jet::wavelength_of_omega(wavelength_nm, omega);
    let compose =
        |d: [f64; 4]| Jet::compose(Complex64::new(d[0], 0.0), [d[1], d[2], d[3]], &wavelength);
    Some(IndexJet {
        jet: Jet::with_imaginary_part(&compose(dispersion.n), &compose(dispersion.k)),
        in_range: dispersion.in_range,
        on_knot: dispersion.on_knot,
    })
}
