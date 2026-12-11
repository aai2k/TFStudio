use num_complex::Complex64;
use tmmcore::{Polarization, Stack, interface_admittances};

/// One material's s and p optical admittances in free-space admittance units, using
/// the same Snell invariant and decaying wave as the transfer matrices. Indices
/// use the catalogs' n+ik convention, results the plots' n-ik convention.
/// The p result is absent at its pole.
///
/// Macleod, Thin-Film Optical Filters, 5th ed., pp. 338-339, Eqs. (9.3)-(9.7).
/// Modified admittances divide s and multiply p by the incident propagation cosine
/// so both reduce to the incident index when the material is the incident medium.
pub fn tilted_admittances(
    incident: Complex64,
    material: Complex64,
    angle_deg: f64,
    modified: bool,
) -> Result<(Complex64, Option<Complex64>), String> {
    if !(0.0..90.0).contains(&angle_deg) {
        return Err("The incidence angle must be at least zero and less than 90 degrees.".into());
    }
    let passive = |index: Complex64| {
        index.is_finite() && index.re >= 0.0 && index.im >= 0.0 && index != Complex64::ZERO
    };
    if !passive(incident) || !passive(material) {
        return Err(
            "The incident and material indices must be finite, nonzero and passive.".into(),
        );
    }

    // At a mathematically critical input, sin(asin(r)) and the conversion from
    // degrees can differ by one rounding step. Recognize that pole in angle space.
    // Comparing sin(theta) alone would turn near-grazing matched media into a pole.
    if material.im == 0.0 && material.re < incident.re {
        let critical_deg = (material.re / incident.re).asin().to_degrees();
        if (angle_deg - critical_deg).abs() <= 2.0 * f64::EPSILON * critical_deg {
            return Ok((Complex64::ZERO, None));
        }
    }
    // An empty stack has no wavelength-dependent phase: its endpoint s
    // admittances directly give the two normal wavevector components N*cos(theta).
    let interface = Stack {
        incident,
        substrate: material,
        layers: &[],
    };
    let ends = interface_admittances(1.0, angle_deg, Polarization::S, &interface)
        .map_err(|error| error.to_string())?;
    let mut s = ends.substrate;
    if s == Complex64::ZERO {
        return Ok((s, None));
    }
    let mut p = material * material / s;
    if modified {
        let incident_cos = ends.incident / incident;
        s /= incident_cos;
        p *= incident_cos;
    }
    if !s.is_finite() || !p.is_finite() {
        return Err("The tilted admittances exceed the numerical range.".into());
    }
    Ok((s.conj(), Some(p.conj())))
}
