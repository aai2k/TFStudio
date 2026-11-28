//! The merit the integer search minimises: the RMS one-sided residual of the design's
//! transmittance against the sparse target, in percent, at the working angle and optionally at a
//! larger one the passband is held over.

use crate::error::FilterError;
use crate::materials::Materials;
use crate::prototype::{Layer, above};
use crate::spectrum::embedded_t;
use crate::target::{Band, Target};
use crate::tilt::{BandRequest, band_centre_at_angle};

/// The merit with its two parts.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MeritParts {
    /// What the search minimises.
    pub mf: f64,
    /// The RMS at the working angle on its own.
    pub mf0: f64,
    /// The RMS at the held angle on its own; none while the hold is off.
    pub mf_tilt: Option<f64>,
}

/// The sum of squared one-sided residuals over the target points with the design evaluated at one
/// angle and its own band shift taken out: tilting moves the whole passband to shorter wavelengths
/// by an amount the cavity index and angle set (Macleod Eq. 8.30), which no choice of integers
/// removes, so the band is located first and every target wavelength moved onto it. At angle 0
/// the shift is exactly 0 and nothing is scanned.
fn sum_squares_at(
    layers: &[Layer],
    target: &Target,
    materials: &Materials,
    aoi_deg: f64,
    reference_nm: f64,
) -> Result<f64, FilterError> {
    let shift = if aoi_deg > 0.0 {
        band_centre_at_angle(&BandRequest {
            layers,
            target,
            materials,
            aoi_deg,
            pol: target.pol,
            embedded: true,
            reference_nm,
        })?
        .centre_nm
            - target.lambda0_nm
    } else {
        0.0
    };
    let mut sum = 0.0;
    for point in &target.points {
        let t = 100.0
            * embedded_t(
                layers,
                point.lambda_nm + shift,
                materials,
                aoi_deg,
                target.pol,
            )?;
        let d = match point.band {
            Band::Pass => (t - point.target).min(0.0),
            Band::Stop => (t - point.target).max(0.0),
        };
        sum += (d / point.sigma).powi(2);
    }
    Ok(sum)
}

/// The embedded merit and its two parts, the RMS one-sided residual against the sparse target in
/// percent. Each point counts only on the side of its level that violates the specification and is
/// divided by its own residual scale before squaring; this is the function OptiLayer reports on its
/// step-5 page, and it reproduces the three (structure, merit) pairs on record to 2 %. With a hold
/// angle above the working angle the same points are scored again there and the two sums are pooled
/// into one RMS (Macleod, section 8.4.1: detuned cavities seriously degrade a multiple-cavity
/// filter). `reference_nm` is the wavelength the layers' quarter waves were laid at.
///
/// # Errors
/// A stack the kernel refuses.
pub fn merit_parts(
    layers: &[Layer],
    target: &Target,
    materials: &Materials,
    reference_nm: f64,
) -> Result<MeritParts, FilterError> {
    let count = target.points.len() as f64;
    if target.points.is_empty() {
        return Ok(MeritParts {
            mf: 0.0,
            mf0: 0.0,
            mf_tilt: None,
        });
    }
    let ss0 = sum_squares_at(layers, target, materials, target.aoi_deg, reference_nm)?;
    let mf0 = (ss0 / count).sqrt();
    if !above(target.hold_aoi_deg, target.aoi_deg) {
        return Ok(MeritParts {
            mf: mf0,
            mf0,
            mf_tilt: None,
        });
    }
    let ss_tilt = sum_squares_at(layers, target, materials, target.hold_aoi_deg, reference_nm)?;
    Ok(MeritParts {
        mf: ((ss0 + ss_tilt) / (2.0 * count)).sqrt(),
        mf0,
        mf_tilt: Some((ss_tilt / count).sqrt()),
    })
}
