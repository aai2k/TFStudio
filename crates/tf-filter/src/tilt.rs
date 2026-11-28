//! Where a filter's passband sits when it is used at an angle, and the conversion between the
//! angle the filter is used at and the angle inside the embedded design.
//!
//! Tilting a narrowband filter moves its passband to shorter wavelengths: every layer's phase
//! thickness carries cos(theta_j) (Macleod, Thin-Film Optical Filters, 5th ed., section 8.2.5,
//! p. 276). The band is found by scanning the design itself at the angle asked for, which keeps
//! the s/p admittance split and the splitting of the filter's width between the two planes
//! (sections 9.1 and 9.5.1). Angles travel as the free-space invariant `kappa = n0 sin(theta0)`
//! (Eq. 9.5), the one quantity every medium in the stack shares.

use crate::error::FilterError;
use crate::materials::{Materials, Media};
use crate::prototype::{Layer, above};
use crate::spectrum::transmittance;
use crate::target::{Pol, Target, target_span};

/// Cos of the propagation angle in a medium of index `n`, for an invariant `kappa`: 0 once kappa
/// reaches n, where there is no propagating wave.
pub fn cos_inside(kappa: f64, n: f64) -> f64 {
    let s = kappa / n;
    (1.0 - s * s).max(0.0).sqrt()
}

/// The invariant `n0 sin(theta0)` of an angle in a medium of index `n0`.
pub fn invariant_of(aoi_deg: f64, n0: f64) -> f64 {
    n0 * (aoi_deg * std::f64::consts::PI / 180.0).sin()
}

/// The angle inside the embedded design, degrees, for light reaching the finished filter at
/// `aoi_deg` in its incident medium, read at lambda0 and held there: 45 degrees in air over BK7 is
/// 27.8 degrees in the glass. 0 for no angle.
pub fn embedded_angle_deg(aoi_deg: f64, n_incident: f64, n_substrate: f64) -> f64 {
    if !above(aoi_deg, 0.0) {
        return 0.0;
    }
    let kappa = invariant_of(aoi_deg, n_incident);
    (kappa / n_substrate).min(1.0).asin() * 180.0 / std::f64::consts::PI
}

/// Padding of the centring scan beyond the bracket, in units of the pass half-width.
const SCAN_PAD: f64 = 1.5;
/// Scan step in units of the pass half-width: six or more samples on a band above half maximum.
const SCAN_STEP: f64 = 1.0 / 3.0;
/// Bisection halvings per half-maximum crossing.
const BISECTIONS: usize = 6;
/// Transmittance below which the band counts as torn.
const TORN: f64 = 0.5;

/// The lowest wavelength an evaluation at invariant `kappa` can ask a material for: the bottom of
/// the centring scan less the reach of the target points.
pub fn angle_window_low(
    lambda0_nm: f64,
    kappa: f64,
    n_low: f64,
    half_pass_nm: f64,
    half_stop_nm: f64,
) -> f64 {
    let span = target_span(half_pass_nm, half_stop_nm);
    let cos = cos_inside(kappa, n_low);
    if cos > 0.0 {
        lambda0_nm * cos - SCAN_PAD * half_pass_nm - span
    } else {
        lambda0_nm - span
    }
}

/// The scan a half-maximum crossing walks along.
struct Scan<'a> {
    xs: Vec<f64>,
    ts: Vec<f64>,
    step: f64,
    t_of: &'a dyn Fn(f64) -> Result<f64, FilterError>,
}

/// One half-maximum crossing: from the peak sample in direction `dir` until a sample falls below
/// `half`, then bisected between the last two. The walk stops at `limit`, the reach of the target
/// on that side, which stands in for the crossing.
fn half_max_crossing(
    scan: &Scan<'_>,
    i_peak: usize,
    dir: i64,
    half: f64,
    limit: f64,
) -> Result<f64, FilterError> {
    let mut lam_in = scan.xs[i_peak];
    let mut lam_out: Option<f64> = None;
    let mut i = i_peak as i64 + dir;
    while lam_out.is_none() {
        let on_scan = i >= 0 && (i as usize) < scan.xs.len();
        let lam = if on_scan {
            scan.xs[i as usize]
        } else {
            lam_in + dir as f64 * scan.step
        };
        if (lam - limit) * dir as f64 > 0.0 {
            return Ok(limit);
        }
        let t = if on_scan {
            scan.ts[i as usize]
        } else {
            (scan.t_of)(lam)?
        };
        if t < half {
            lam_out = Some(lam);
        } else {
            lam_in = lam;
        }
        i += dir;
    }
    let mut lam_out = lam_out.unwrap_or(lam_in);
    for _ in 0..BISECTIONS {
        let mid = (lam_in + lam_out) / 2.0;
        if (scan.t_of)(mid)? >= half {
            lam_in = mid;
        } else {
            lam_out = mid;
        }
    }
    Ok((lam_in + lam_out) / 2.0)
}

/// What the band centring needs: the layers, the target, and the media they are read in.
pub struct BandRequest<'a> {
    pub layers: &'a [Layer],
    pub target: &'a Target,
    pub materials: &'a Materials,
    /// Angle in the incident medium, degrees.
    pub aoi_deg: f64,
    pub pol: Pol,
    /// True for the embedded design; false to read the finished, coated filter in its own medium.
    pub embedded: bool,
    /// The wavelength the quarter waves were laid at, which the band sits below.
    pub reference_nm: f64,
}

/// The centre of the passband and the peak T.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Band {
    pub centre_nm: f64,
    pub peak: f64,
}

/// The interval the tilted cavity resonances lie in: a cavity of effective index n* moves to
/// `reference cos(theta*)`, and every n* lies between nL and nH (Macleod Eq. 8.35 to 8.38).
fn centre_bracket(layers: &[Layer], reference_nm: f64, kappa: f64) -> (f64, f64) {
    let (mut n_lo, mut n_hi) = (f64::INFINITY, 0.0_f64);
    for l in layers {
        n_lo = n_lo.min(l.n0);
        n_hi = n_hi.max(l.n0);
    }
    (
        reference_nm * cos_inside(kappa, n_lo),
        reference_nm * cos_inside(kappa, n_hi),
    )
}

/// The centre of the passband as the design is used at `aoi_deg`: the midpoint of its two
/// half-maximum crossings, found by scanning the design itself. When the scan's highest sample is
/// below the torn level the band has not survived the tilt and that sample is the centre. The
/// centre is held to the scan's own range at the bottom and to the reference at the top.
///
/// # Errors
/// A stack the kernel refuses.
pub fn band_centre_at_angle(r: &BandRequest<'_>) -> Result<Band, FilterError> {
    let (half_pass, half_stop) = (r.target.half_pass_nm, r.target.half_stop_nm);
    let media = if r.embedded {
        Media::embedded(r.materials)
    } else {
        Media::in_incident(r.materials)
    };
    let kappa = invariant_of(r.aoi_deg, media.incident(r.target.lambda0_nm).re);
    let t_of = |lam: f64| transmittance(r.layers, lam, media, r.aoi_deg, r.pol);
    let (lo, hi) = centre_bracket(r.layers, r.reference_nm, kappa);
    if !above(lo, 0.0) {
        return Ok(Band {
            centre_nm: r.reference_nm,
            peak: 0.0,
        });
    }
    let step = SCAN_STEP * half_pass;
    let pad = SCAN_PAD * half_pass;
    let (mut xs, mut ts) = (Vec::new(), Vec::new());
    let mut lam = lo - pad;
    while lam <= hi + pad + 1e-9 {
        xs.push(lam);
        ts.push(t_of(lam)?);
        lam += step;
    }
    let mut i_peak = 0;
    for i in 1..xs.len() {
        if ts[i] > ts[i_peak] {
            i_peak = i;
        }
    }
    let peak = ts[i_peak];
    if peak < TORN {
        return Ok(Band {
            centre_nm: xs[i_peak],
            peak,
        });
    }
    let half = peak / 2.0;
    let span = target_span(half_pass, half_stop);
    let scan = Scan {
        xs,
        ts,
        step,
        t_of: &t_of,
    };
    let left = half_max_crossing(&scan, i_peak, -1, half, lo - span)?;
    let right = half_max_crossing(&scan, i_peak, 1, half, hi + span)?;
    let centre = r.reference_nm.min((lo - pad).max((left + right) / 2.0));
    Ok(Band {
        centre_nm: centre,
        peak,
    })
}
