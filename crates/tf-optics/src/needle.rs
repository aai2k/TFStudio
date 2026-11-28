//! The needle scan of a design's coating: the derivative of R, T and A in the thickness of a thin
//! layer of each candidate material put at every gap of a coating and, at some fractions of the
//! thickness, inside every layer. See Tikhonravov, Trubetskov and DeBell, Appl. Opt.
//! 35, 5493 (1996), and Sullivan and Dobrowolski, Appl. Opt. 35, 5484 (1996).
//!
//! One coating on a semi-infinite substrate (`Front`, or `Back` lit from the exit medium) is one
//! `tmmcore` needle scan, read in the order the coating is listed. The whole part (`Total`)
//! scans its three passes, front forward, front from the substrate and back, and composes them
//! through the incoherent substrate (Macleod, Thin-Film Optical Filters 5th ed., section 2.6.4):
//! with `D = 1 - R_f' R_b P^2`,
//!
//! ```text
//! front needle:  dT = P T_b / D^2 (D dT_f + T_f P^2 R_b dR_f')
//!                dR = dR_f + P^2 R_b / D^2 (D (dT_f T_f' + T_f dT_f') + T_f T_f' P^2 R_b dR_f')
//! back needle:   dR = T_f T_f' P^2 dR_b / D^2
//!                dT = P T_f / D^2 (D dT_b + T_b P^2 R_f' dR_b)
//! ```
//!
//! and `dA = -(dR + dT)`. A symmetric design adds the front needle and its mirror in the back.

use crate::error::OpticsError;
use crate::jacobian::PointStacks;
use crate::mode::EvalMode;
use crate::total::{substrate_pass, substrate_ray};
use num_complex::Complex64;
use tf_design::Side;
use tmmcore::kernel::needle_scan;
use tmmcore::{Layer, Polarization, RtaDerivative, Stack};

/// R, T and A of what the mode scores and the derivative of each in the thickness of a needle
/// at each site of the scanned coating, in the order that coating is listed.
#[derive(Clone, Debug, PartialEq)]
pub struct NeedleDerivatives {
    pub reflectance: f64,
    pub transmittance: f64,
    pub absorptance: f64,
    /// `gaps[position][candidate]`: before the layer listed at `position`; the last position is
    /// after the last layer.
    pub gaps: Vec<Vec<RtaDerivative>>,
    /// `intra[layer][fraction][candidate]`: inside `layer`, at the fraction of its thickness
    /// from the start of the listing.
    pub intra: Vec<Vec<Vec<RtaDerivative>>>,
}

fn reversed(layers: &[Layer]) -> Vec<Layer> {
    layers.iter().rev().copied().collect()
}

/// A scan read against the order the coating is listed in, where the pass saw it reversed: gap
/// `p` of `n` is gap `n - p`, and fraction `i` of `m` of layer `k` is fraction `m - 1 - i` of
/// layer `n - 1 - k`.
fn mirrored(scan: tmmcore::NeedleScan, fractions: usize) -> NeedleDerivatives {
    let n = scan.gaps.len() - 1;
    let gaps = (0..=n).map(|p| scan.gaps[n - p].clone()).collect();
    let intra = if scan.intra.is_empty() {
        Vec::new()
    } else {
        (0..n)
            .map(|k| {
                (0..fractions)
                    .map(|i| scan.intra[n - 1 - k][fractions - 1 - i].clone())
                    .collect()
            })
            .collect()
    };
    NeedleDerivatives {
        reflectance: scan.rta.reflectance,
        transmittance: scan.rta.transmittance,
        absorptance: scan.rta.absorptance,
        gaps,
        intra,
    }
}

/// The three passes of a whole-part scan and the substrate between them.
struct Passes {
    forward: tmmcore::NeedleScan,
    reverse: tmmcore::NeedleScan,
    back: tmmcore::NeedleScan,
    /// `P`, the transmittance of the substrate's bulk for one pass.
    bulk: f64,
}

impl Passes {
    /// The part's derivative for a needle at one site, from the derivatives each pass reads
    /// there: `front` is the forward and the reverse pass's, `back` the back pass's, either
    /// absent where the needle is not in that coating.
    fn compose(
        &self,
        front: Option<(RtaDerivative, RtaDerivative)>,
        back: Option<RtaDerivative>,
    ) -> RtaDerivative {
        let p = self.bulk;
        let p2 = p * p;
        let tf = self.forward.rta.transmittance;
        let (rfp, tfp) = (self.reverse.rta.reflectance, self.reverse.rta.transmittance);
        let (rb, tb) = (self.back.rta.reflectance, self.back.rta.transmittance);
        let denominator = 1.0 - rfp * rb * p2;
        let inverse_square = 1.0 / (denominator * denominator);
        let (mut d_r, mut d_t) = (0.0, 0.0);
        if let Some((f, r)) = front {
            let (d_rf, d_tf) = (f.d_reflectance, f.d_transmittance);
            let (d_rfp, d_tfp) = (r.d_reflectance, r.d_transmittance);
            d_t += (p * tb) * inverse_square * (denominator * d_tf + tf * p2 * rb * d_rfp);
            d_r += d_rf
                + (p2 * rb)
                    * inverse_square
                    * (denominator * (d_tf * tfp + tf * d_tfp) + tf * tfp * p2 * rb * d_rfp);
        }
        if let Some(b) = back {
            let (d_rb, d_tb) = (b.d_reflectance, b.d_transmittance);
            d_r += (tf * tfp * p2) * inverse_square * d_rb;
            d_t += (p * tf) * inverse_square * (denominator * d_tb + tb * p2 * rfp * d_rb);
        }
        RtaDerivative {
            d_reflectance: d_r,
            d_transmittance: d_t,
            d_absorptance: -(d_r + d_t),
        }
    }
}

/// What a needle scan looks at: the coating scanned, the materials a needle may be made of and
/// the places inside a layer.
#[derive(Clone, Copy, Debug)]
pub struct NeedleSites<'a> {
    /// The coating scanned: the one the mode scores for `Front` and `Back`.
    pub side: Side,
    /// With the mode `Total`, whether the back coating mirrors the front, so that a needle in one
    /// is a needle in both.
    pub symmetric: bool,
    /// The indices of the materials a needle may be made of at this wavelength.
    pub candidates: &'a [Complex64],
    /// The places inside a layer, 0 to 1 from the start of its listing.
    pub fractions: &'a [f64],
}

/// R, T and A and their needle derivatives at one wavelength, angle and polarization.
///
/// - `Front` and `Back` scan the one coating, as `sites.side` names it.
/// - `Total` scans the part.
///
/// Where the scanned coating has no layer the scan has gaps only.
pub fn needle_scan_at(
    mode: EvalMode,
    wavelength_nm: f64,
    angle_deg: f64,
    polarization: Polarization,
    stacks: &PointStacks<'_>,
    sites: &NeedleSites<'_>,
) -> Result<NeedleDerivatives, OpticsError> {
    let NeedleSites {
        side,
        symmetric,
        candidates,
        fractions,
    } = *sites;
    let scan = |angle_deg, incident, substrate, layers: &[Layer]| {
        needle_scan(
            wavelength_nm,
            angle_deg,
            polarization,
            &Stack {
                incident,
                substrate,
                layers,
            },
            candidates,
            fractions,
        )
    };
    match mode {
        EvalMode::Front => {
            let s = scan(angle_deg, stacks.incident, stacks.substrate, stacks.front)?;
            Ok(NeedleDerivatives {
                reflectance: s.rta.reflectance,
                transmittance: s.rta.transmittance,
                absorptance: s.rta.absorptance,
                gaps: s.gaps,
                intra: s.intra,
            })
        }
        EvalMode::Back => {
            let layers = reversed(stacks.back);
            let s = scan(angle_deg, stacks.exit, stacks.substrate, &layers)?;
            Ok(mirrored(s, fractions.len()))
        }
        EvalMode::Total => {
            let ray = substrate_ray(
                stacks.incident.re,
                stacks.substrate.re,
                angle_deg.to_radians().sin(),
            );
            let passes = Passes {
                forward: scan(angle_deg, stacks.incident, stacks.substrate, stacks.front)?,
                reverse: scan(
                    ray.angle_deg,
                    stacks.substrate,
                    stacks.incident,
                    &reversed(stacks.front),
                )?,
                back: scan(ray.angle_deg, stacks.substrate, stacks.exit, stacks.back)?,
                bulk: substrate_pass(
                    stacks.substrate.im,
                    stacks.substrate_thickness_mm,
                    wavelength_nm,
                    ray.cos_theta,
                ),
            };
            Ok(compose_part(&passes, side, symmetric, fractions.len()))
        }
    }
}

fn compose_part(
    passes: &Passes,
    side: Side,
    symmetric: bool,
    fractions: usize,
) -> NeedleDerivatives {
    let p = passes.bulk;
    let p2 = p * p;
    let (rf, tf) = (
        passes.forward.rta.reflectance,
        passes.forward.rta.transmittance,
    );
    let (rfp, tfp) = (
        passes.reverse.rta.reflectance,
        passes.reverse.rta.transmittance,
    );
    let (rb, tb) = (passes.back.rta.reflectance, passes.back.rta.transmittance);
    let denominator = 1.0 - rfp * rb * p2;
    let reflectance = rf + (tf * tfp * p2 * rb) / denominator;
    let transmittance = (tf * p * tb) / denominator;
    let absorptance = (1.0 - reflectance - transmittance).max(0.0);

    let uses_front = side == Side::Front || symmetric;
    let uses_back = side == Side::Back || symmetric;
    // The coating scanned: the front for a front needle (and for a symmetric design, which
    // scans the front), else the back.
    let n_front = passes.forward.gaps.len() - 1;
    let n_back = passes.back.gaps.len() - 1;
    let n = if uses_front { n_front } else { n_back };
    let candidates = passes.forward.gaps.first().map_or(0, Vec::len);

    let at_gap = |pos: usize, c: usize| {
        let front = uses_front.then(|| {
            (
                passes.forward.gaps[pos][c],
                passes.reverse.gaps[n_front - pos][c],
            )
        });
        let back = uses_back.then(|| {
            let at = if symmetric { n_back - pos } else { pos };
            passes.back.gaps[at][c]
        });
        passes.compose(front, back)
    };
    let at_inside = |k: usize, i: usize, c: usize| {
        let front = uses_front.then(|| {
            (
                passes.forward.intra[k][i][c],
                passes.reverse.intra[n_front - 1 - k][fractions - 1 - i][c],
            )
        });
        let back = uses_back.then(|| {
            let (at_k, at_i) = if symmetric {
                (n_back - 1 - k, fractions - 1 - i)
            } else {
                (k, i)
            };
            passes.back.intra[at_k][at_i][c]
        });
        passes.compose(front, back)
    };
    NeedleDerivatives {
        reflectance,
        transmittance,
        absorptance,
        gaps: (0..=n)
            .map(|pos| (0..candidates).map(|c| at_gap(pos, c)).collect())
            .collect(),
        intra: if fractions == 0 {
            Vec::new()
        } else {
            (0..n)
                .map(|k| {
                    (0..fractions)
                        .map(|i| (0..candidates).map(|c| at_inside(k, i, c)).collect())
                        .collect()
                })
                .collect()
        },
    }
}
