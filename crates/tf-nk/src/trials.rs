//! Which thicknesses are tried, and which of them earn a full model fit. The scan brackets the
//! first thickness there is, from the fringe envelope or from the operator, and the pointwise
//! extraction runs at every point of it; fitting a dispersion model costs far more, so only a
//! shortlist gets that far.

use crate::envelope::Envelope;
use crate::numeric::ascending;

/// Thicknesses tried around the envelope's value, which has already pinned the order.
const SCAN_SPAN: f64 = 0.2;
const SCAN_STEPS: usize = 24;
/// Thicknesses tried around the operator's value when there are no fringes: wider, since
/// nothing has pinned anything.
const BLIND_SPAN: f64 = 0.5;
const BLIND_STEPS: usize = 40;
/// Trial thicknesses carried to a full model fit, one per basin of the roughness scan.
const REFINED_CANDIDATES: usize = 8;
/// Scan points nearest the entered thickness tried beside the basins, enough to cover the grid
/// step either side of it.
const NEAR_ENTERED_CANDIDATES: usize = 3;
/// A metal's scan has no basins, so it keeps the smoothest few and leans harder on the entered
/// thickness.
const METAL_CANDIDATES: usize = 3;
const METAL_NEAR_ENTERED: usize = 5;

/// Why no thickness can be tried.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ScanError {
    /// Held, but no positive thickness was given.
    NoThickness,
    /// No fringes and no thickness entered: the measurement holds no thickness at all, n and d
    /// entering it almost only as n d.
    ThicknessUndetermined,
}

fn thickness_candidates(centre_nm: f64, span: f64, steps: usize) -> Vec<f64> {
    (0..=steps)
        .map(|step| centre_nm * (1.0 - span + (2.0 * span * step as f64) / steps as f64))
        .filter(|value| *value > 0.0)
        .collect()
}

/// The trial thicknesses the scan runs over.
pub(crate) fn scan_thicknesses(
    fix_thickness: bool,
    thickness_nm: f64,
    envelope: Option<&Envelope>,
) -> Result<Vec<f64>, ScanError> {
    if fix_thickness {
        return if thickness_nm.is_finite() && thickness_nm > 0.0 {
            Ok(vec![thickness_nm])
        } else {
            Err(ScanError::NoThickness)
        };
    }
    if let Some(Envelope {
        error: None,
        thickness_nm: Some(found),
        ..
    }) = envelope
    {
        return Ok(thickness_candidates(*found, SCAN_SPAN, SCAN_STEPS));
    }
    if thickness_nm.is_finite() && thickness_nm > 0.0 {
        return Ok(thickness_candidates(thickness_nm, BLIND_SPAN, BLIND_STEPS));
    }
    Err(ScanError::ThicknessUndetermined)
}

/// One trial thickness of the scan, by its place in the scan's list.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Scanned {
    pub thickness_nm: f64,
    pub roughness: f64,
}

/// Indices into `scanned`, smoothest first.
fn by_roughness(scanned: &[Scanned]) -> Vec<usize> {
    let mut order: Vec<usize> = (0..scanned.len()).collect();
    order.sort_by(|&a, &b| ascending(&scanned[a].roughness, &scanned[b].roughness));
    order
}

/// One trial thickness from each basin of the roughness scan, smoothest first. Roughness dips
/// once per interference order; taking each dip's own minimum spends the model fits on
/// thicknesses an order apart, and the measured residual decides between them.
fn roughness_basins(scanned: &[Scanned], ranked: &[usize], limit: usize) -> Vec<usize> {
    let mut by_thickness = ranked.to_vec();
    by_thickness.sort_by(|&a, &b| ascending(&scanned[a].thickness_nm, &scanned[b].thickness_nm));
    let last = by_thickness.len() - 1;
    let mut basins: Vec<usize> = (0..by_thickness.len())
        .filter(|&i| {
            let here = scanned[by_thickness[i]].roughness;
            (i == 0 || scanned[by_thickness[i - 1]].roughness > here)
                && (i == last || scanned[by_thickness[i + 1]].roughness >= here)
        })
        .map(|i| by_thickness[i])
        .collect();
    basins.sort_by(|&a, &b| ascending(&scanned[a].roughness, &scanned[b].roughness));
    basins.truncate(limit);
    basins
}

/// The trial thicknesses one seed contributes to the shortlist, as indices into `scanned`: the
/// smoothest when held, a metal's smoothest few, a dielectric's basins, and in every case the
/// points nearest the entered thickness, since roughness need not dip near it.
pub(crate) fn shortlist_for_seed(
    scanned: &[Scanned],
    fix_thickness: bool,
    metallic: bool,
    entered_nm: f64,
) -> Vec<usize> {
    let ranked = by_roughness(scanned);
    if ranked.is_empty() {
        return Vec::new();
    }
    if fix_thickness {
        return ranked[..1].to_vec();
    }
    let mut selected = if metallic {
        ranked[..METAL_CANDIDATES.min(ranked.len())].to_vec()
    } else {
        roughness_basins(scanned, &ranked, REFINED_CANDIDATES)
    };
    if !entered_nm.is_finite() || crate::numeric::not_above(entered_nm, 0.0) {
        return selected;
    }
    let mut near = ranked.clone();
    near.sort_by(|&a, &b| {
        ascending(
            &(scanned[a].thickness_nm - entered_nm).abs(),
            &(scanned[b].thickness_nm - entered_nm).abs(),
        )
    });
    let take = if metallic {
        METAL_NEAR_ENTERED
    } else {
        NEAR_ENTERED_CANDIDATES
    };
    for entry in near.into_iter().take(take) {
        if !selected.contains(&entry) {
            selected.push(entry);
        }
    }
    selected
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn basins_are_each_dip_s_minimum() {
        let roughness = [5.0, 3.0, 4.0, 6.0, 2.0, 7.0, 1.0];
        let scanned: Vec<Scanned> = roughness
            .iter()
            .enumerate()
            .map(|(i, r)| Scanned {
                thickness_nm: 100.0 + i as f64,
                roughness: *r,
            })
            .collect();
        let picked = shortlist_for_seed(&scanned, false, false, f64::NAN);
        assert_eq!(picked, vec![6, 4, 1]);
        let near = shortlist_for_seed(&scanned, false, false, 103.2);
        assert_eq!(near, vec![6, 4, 1, 3, 2]);
    }
}
