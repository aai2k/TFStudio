//! The energy stored in a stressed film, and the thickness at which it is enough to break the film.
//!
//! SI throughout: stress in Pa, thickness in m, energy per unit area in J/m^2. One erg/cm^2, the
//! unit the older literature prints surface energies in, is 1e-3 J/m^2.
//!
//! Source: E. Klokholm, IBM J. Res. Dev. 31, 585 (1987).

/// A film as the energies read it. A constant the material does not state is none.
#[derive(Clone, Copy, Debug)]
pub struct EnergyFilm {
    /// Biaxial stress, Pa; none where the material states no stress, which makes its energy
    /// unknown and not zero.
    pub stress_pa: Option<f64>,
    pub thickness_m: f64,
    pub youngs_pa: Option<f64>,
    pub poissons_ratio: Option<f64>,
    pub surface_energy_jm2: Option<f64>,
}

/// Strain energy per unit area of one film, `U = s^2 d (1 - nu) / E`, J/m^2 (Klokholm 1987
/// Eq. 1), or none where the modulus is unknown. Energy, so the sign of the stress does not reach
/// it: a compressive film stores as much as a tensile one of the same magnitude.
pub fn strain_energy_jm2(film: &EnergyFilm) -> Option<f64> {
    let youngs = film.youngs_pa.filter(|e| *e > 0.0)?;
    let stress = film.stress_pa.filter(|s| s.is_finite())?;
    let poisson = film.poissons_ratio.filter(|v| v.is_finite())?;
    Some(stress * stress * film.thickness_m * (1.0 - poisson) / youngs)
}

/// Essential Macleod's cracking parameter, `sum_l U_l / (2 g_l)`, dimensionless. Klokholm's
/// criterion is `U >= 2 g` for one film (Eq. 6); Macleod reports the stack as the sum of each
/// film's energy against its own crack cost, so a value of 1 means the stack as a whole has the
/// energy to crack. None for no films, or when a film lacks its energy or its surface energy.
pub fn cracking_parameter(films: &[EnergyFilm]) -> Option<f64> {
    if films.is_empty() {
        return None;
    }
    let mut total = 0.0;
    for film in films {
        let energy = strain_energy_jm2(film)?;
        let gamma = film.surface_energy_jm2.filter(|g| *g > 0.0)?;
        total += energy / (2.0 * gamma);
    }
    Some(total)
}

/// Essential Macleod's delamination factor at the interface on the substrate side of each film,
/// dimensionless, one entry per film. The strain energy of that film and everything outside it,
/// which is what would be released if the stack let go there, against the surface energy of the
/// two materials the interface separates (Klokholm Eq. 2, `g_a = g_s + g_f`, the perfect-adhesion
/// case). Entry 0 is the substrate interface. A value of 1 means there is the energy to
/// delaminate. Both materials have to state a surface energy, and every film outside the
/// interface an energy.
pub fn delamination_factors(
    films: &[EnergyFilm],
    substrate_surface_energy_jm2: Option<f64>,
) -> Vec<Option<f64>> {
    let energies: Vec<Option<f64>> = films.iter().map(strain_energy_jm2).collect();
    films
        .iter()
        .enumerate()
        .map(|(index, film)| {
            let inner = if index == 0 {
                substrate_surface_energy_jm2
            } else {
                films[index - 1].surface_energy_jm2
            };
            let (own, inner) = (
                film.surface_energy_jm2.filter(|g| *g > 0.0)?,
                inner.filter(|g| *g > 0.0)?,
            );
            let mut outward = 0.0;
            for energy in &energies[index..] {
                outward += (*energy)?;
            }
            Some(outward / (own + inner))
        })
        .collect()
}
