//! What a photometric measurement of a film can resolve.

/// The accuracy a careful reflectance and transmittance measurement reaches, from Macleod's
/// discussion of the extraction: "unlikely to be much better than 0.1% absolute".
pub(crate) const PHOTOMETRIC_ACCURACY: f64 = 0.001;

/// The smallest extinction coefficient a measurement of a film this thick could resolve.
/// Single-pass absorptance is `4 pi k d / lambda`, so a photometric uncertainty of `dT` puts a
/// floor of `dT lambda / (4 pi d)` under k.
pub(crate) fn resolvable_extinction(lambda_nm: f64, thickness_nm: f64) -> f64 {
    if crate::numeric::not_above(thickness_nm, 0.0) {
        return f64::INFINITY;
    }
    PHOTOMETRIC_ACCURACY * lambda_nm / (4.0 * std::f64::consts::PI * thickness_nm)
}
