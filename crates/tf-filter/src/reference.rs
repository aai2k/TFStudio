//! The wavelength to lay the quarter waves at, so that the passband sits on lambda0 when the
//! filter is used at its working angle.

use crate::error::FilterError;
use crate::materials::Materials;
use crate::prototype::{Layer, above};
use crate::target::Target;
use crate::tilt::{BandRequest, band_centre_at_angle};

/// Fixed-point steps taken on the reference wavelength: for materials without dispersion every
/// thickness scales with the reference, so one step is exact; dispersion needs two to put the
/// band within 0.01 nm of lambda0.
const REFERENCE_STEPS: usize = 2;

/// The wavelength to lay the design's quarter waves at, so its passband sits on lambda0 at the
/// working angle (Macleod, Thin-Film Optical Filters, 5th ed., section 8.2.5, p. 276: a tilted
/// filter's band moves to shorter wavelengths, so a filter for 600 nm at 45 degrees is built for
/// about 670 nm). The factor is measured on the design: build it, see where its band lands, and
/// stretch the reference by the ratio it fell short by. The reference kept is the one whose band
/// was measured closest to lambda0. At a working angle of 0 the answer is lambda0 and nothing is
/// built.
///
/// `build_at(reference_nm)` gives the layers laid at a reference; `embedded` says whether they
/// are read in the substrate on both sides or in the incident medium.
///
/// # Errors
/// A stack the kernel refuses.
pub fn design_reference(
    build_at: &dyn Fn(f64) -> Result<Vec<Layer>, FilterError>,
    target: &Target,
    materials: &Materials,
    embedded: bool,
    aoi_deg: f64,
) -> Result<f64, FilterError> {
    let lambda0 = target.lambda0_nm;
    if !above(aoi_deg, 0.0) {
        return Ok(lambda0);
    }
    let (mut reference, mut best, mut best_error) = (lambda0, lambda0, f64::INFINITY);
    for i in 0..=REFERENCE_STEPS {
        let layers = build_at(reference)?;
        let band = band_centre_at_angle(&BandRequest {
            layers: &layers,
            target,
            materials,
            aoi_deg,
            pol: target.pol,
            embedded,
            reference_nm: reference,
        })?;
        if !above(band.centre_nm, 0.0) {
            break;
        }
        let error = (band.centre_nm - lambda0).abs();
        if error < best_error {
            best = reference;
            best_error = error;
        }
        if i < REFERENCE_STEPS {
            reference *= lambda0 / band.centre_nm;
        }
    }
    Ok(best)
}
