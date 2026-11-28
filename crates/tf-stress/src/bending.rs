//! What the film force does to the substrate: curvature, deflection, the stress left in the
//! substrate itself, and the shear that peaks at the edge of the coating.
//!
//! SI throughout: force per unit width in N/m, lengths in m, stress in Pa, curvature in 1/m.
//!
//! The substrate is taken as a circular disc of uniform thickness, thick enough to dominate the
//! coating. Klein 2000 gives the price of that assumption: the true stress over the Stoney stress
//! is `(1 + g d^3) / (1 + d)` with `g = E'_c / E'_s` and `d = t_c / t_s` (Eq. 12, 14), which for a
//! coating a tenth of the substrate or thinner moves the answer by less than the constants are
//! known to, so the correction is not applied.
//!
//! Sources: E. Suhir, J. Appl. Phys. 88, 2363 (2000); C. A. Klein, J. Appl. Phys. 88, 5487 (2000);
//! C. A. Klein, Opt. Eng. 40, 1115 (2001).

/// The substrate as the bending reads it.
#[derive(Clone, Copy, Debug, Default)]
pub struct Plate {
    /// Biaxial modulus `E / (1 - nu)`, Pa.
    pub biaxial_pa: Option<f64>,
    pub youngs_pa: Option<f64>,
    pub poissons_ratio: Option<f64>,
    pub thickness_m: f64,
}

/// A film with the elastic constants the shear sums over.
#[derive(Clone, Copy, Debug)]
pub struct ElasticFilm {
    pub thickness_m: f64,
    pub youngs_pa: f64,
    pub poissons_ratio: f64,
}

/// Curvature of the coated substrate, `K = 6 F / (E'_s t_s^2)`, 1/m (Klein 2001 Eq. 26; Klein 2000
/// Eq. 2, 3). Positive for a tensile film force, which bends the coated face concave. None where
/// the substrate's modulus or thickness is missing.
pub fn curvature_per_m(film_force_nm: f64, plate: &Plate) -> Option<f64> {
    let biaxial = plate.biaxial_pa.filter(|b| *b > 0.0)?;
    let thickness = Some(plate.thickness_m).filter(|t| *t > 0.0)?;
    Some(6.0 * film_force_nm / (biaxial * thickness * thickness))
}

/// Radius of curvature as Essential Macleod prints it, `R = -1/K`, m: positive where the coated
/// face is convex, which is what a compressive coating makes. A flat substrate has no radius.
pub fn radius_m(curvature: Option<f64>) -> Option<f64> {
    curvature.filter(|k| *k != 0.0).map(|k| -1.0 / k)
}

/// Deflection of the centre of the disc relative to its rim, m, positive where the coated face is
/// convex, which is the sign `R` carries (Klein 2001 Eq. 27, 28, 33; Suhir 2000 Eq. 42-45, whose
/// finite-size bracket is 1 once `k r0` is much larger than 1, so the edge does not move the bow):
///
/// ```text
/// w0 = -(1 - cos K r0) / K,   which for a small curvature is -r0^2 K / 2
/// ```
///
/// Klein prints Eq. (27) without that minus sign and Eq. (28) with it, and the two disagree;
/// Eq. (28) states the convention in words, "the minus sign pointing to a displacement in the
/// opposite direction of the radius of curvature", and Eq. (33) agrees with it. Written through the
/// half-angle identity, which keeps it accurate at the small curvatures a real part has.
pub fn centre_deflection_m(curvature: Option<f64>, substrate_radius_m: Option<f64>) -> Option<f64> {
    let (k, r) = (curvature?, substrate_radius_m.filter(|r| *r > 0.0)?);
    if k == 0.0 {
        return Some(0.0);
    }
    Some(-2.0 * (k * r / 2.0).sin().powi(2) / k)
}

/// The interfacial shear parameter `k`, 1/m (Klein 2001 Eq. 8; Suhir 2000 Eq. 13 and 56 to 59):
///
/// ```text
/// k = [ (3/2) E_s / ((1 + nu_s) t_s) / sum_l E_l d_l / (1 - nu_l^2) ]^(1/2)
/// ```
///
/// Its reciprocal is the width of the strip at the edge of the coating over which the shear is
/// carried; the sum runs over every film. None when the substrate's modulus, Poisson's ratio or
/// thickness is missing.
pub fn shear_parameter_per_m(films: &[ElasticFilm], plate: &Plate) -> Option<f64> {
    let youngs = plate.youngs_pa.filter(|e| *e > 0.0)?;
    let poisson = plate.poissons_ratio.filter(|v| v.is_finite())?;
    let thickness = Some(plate.thickness_m).filter(|t| *t > 0.0)?;
    let compliance: f64 = films
        .iter()
        .map(|f| f.youngs_pa * f.thickness_m / (1.0 - f.poissons_ratio.powi(2)))
        .sum();
    let compliance = Some(compliance).filter(|c| *c > 0.0)?;
    Some((1.5 * youngs / ((1.0 + poisson) * thickness) / compliance).sqrt())
}

/// Peak shear at the edge of an interface, `tau_max = k |F_i|`, Pa (Klein 2001 Eq. 25; Suhir 2000
/// Eq. 26, 27). Under a uniform biaxial stress the shear is zero everywhere inside the coating and
/// rises only at its edge, so this is where a coating lets go.
pub fn edge_shear_pa(shear_parameter: Option<f64>, interface_force_nm: f64) -> Option<f64> {
    shear_parameter.map(|k| k * interface_force_nm.abs())
}
