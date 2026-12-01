//! The measured curves put on one wavelength grid, with the conditions each was taken under.
//! Every later step reads all the channels at the same wavelengths, while an instrument file
//! can carry two curves on different grids and at different angles.

use crate::envelope::{Envelope, extract_envelope};
use crate::numeric::{ascending, max, max_of, min, min_of, not_above};
use crate::request::{Channel, Media, Medium, Request};
use crate::sample::{Conditions, Quantity, SolveChannel};
use std::collections::HashMap;
use tf_materials::{Interpolation, Interpolator};
use tf_optics::unwrap_delta_degrees;

/// Why the curves cannot be fitted as they are.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum PrepareError {
    /// The curves share no wavelengths inside the range.
    NoOverlap,
    /// Fewer than eight wavelengths are left.
    TooFewPoints(usize),
    /// Psi and Delta at normal incidence carry nothing about the film.
    EllipsometryNormalIncidence,
}

/// A curve on the shared grid, and the curve it came from.
pub(crate) struct Aligned {
    pub quantity: Quantity,
    pub values: Vec<f64>,
    pub source: usize,
}

pub(crate) struct Prepared {
    pub lambdas: Vec<f64>,
    pub channels: Vec<Aligned>,
    pub range_nm: [f64; 2],
    pub solve_channels: Vec<SolveChannel>,
    pub envelope: Option<Envelope>,
    pub has_transmittance: bool,
    /// The curves interpolated onto the grid.
    pub resampled: Vec<Quantity>,
}

/// The shared wavelengths, the curves on them, and the curves that had to be resampled.
type Grid = (Vec<f64>, Vec<Aligned>, Vec<Quantity>);

fn ascending_unique(values: impl Iterator<Item = f64>) -> Vec<f64> {
    let mut sorted: Vec<f64> = values.collect();
    sorted.sort_by(ascending);
    sorted.dedup_by(|value, previous| value == previous);
    sorted
}

/// The conditions a curve was measured under, at the grid's wavelengths.
pub(crate) fn conditions_for(channel: &Channel, lambdas: &[f64], media: &Media) -> Conditions {
    Conditions {
        lambdas: lambdas.to_vec(),
        incident: media.row(Medium::Incident, lambdas),
        substrate: media.row(Medium::Substrate, lambdas),
        exit: media.row(Medium::Exit, lambdas),
        substrate_thickness_mm: media.substrate_thickness_mm,
        geometry: media.geometry,
        aoi: channel.aoi.unwrap_or(0.0),
        pol: channel.pol.unwrap_or_default(),
        azzam: channel.azzam(),
    }
}

/// One grid for every channel: the master channel's own points (the transmittance's, else the
/// first curve's) inside the range every channel covers, so the data that decides the fit is
/// never interpolated. A curve on the same wavelengths is picked from; one on another grid is
/// resampled by PCHIP and named in `resampled`.
fn align(raw: &[Channel], range_nm: Option<[f64; 2]>) -> Result<Grid, PrepareError> {
    let first = |c: &Channel| c.lambdas.first().copied().unwrap_or(f64::NAN);
    let last = |c: &Channel| c.lambdas.last().copied().unwrap_or(f64::NAN);
    let overlap_low = max_of(raw.iter().map(first));
    let overlap_high = min_of(raw.iter().map(last));
    let low = max(overlap_low, range_nm.map_or(f64::NEG_INFINITY, |r| r[0]));
    let high = min(overlap_high, range_nm.map_or(f64::INFINITY, |r| r[1]));
    if not_above(high, low) {
        return Err(PrepareError::NoOverlap);
    }
    let master = raw
        .iter()
        .find(|c| c.quantity == Quantity::T)
        .unwrap_or(&raw[0]);
    let lambdas = ascending_unique(
        master
            .lambdas
            .iter()
            .copied()
            .filter(|&value| value >= low && value <= high),
    );
    if lambdas.len() < 8 {
        return Err(PrepareError::TooFewPoints(lambdas.len()));
    }

    let mut resampled = Vec::new();
    let mut channels = Vec::with_capacity(raw.len());
    for (source, channel) in raw.iter().enumerate() {
        let values = if channel.lambdas == lambdas {
            channel.values.clone()
        } else {
            let mut position = HashMap::new();
            for (index, lambda) in channel.lambdas.iter().enumerate() {
                position.insert(lambda.to_bits(), index);
            }
            let picked: Option<Vec<usize>> = lambdas
                .iter()
                .map(|lambda| position.get(&lambda.to_bits()).copied())
                .collect();
            match picked {
                Some(picked) => picked
                    .iter()
                    .map(|&i| channel.values.get(i).copied().unwrap_or(f64::NAN))
                    .collect(),
                None => {
                    resampled.push(channel.quantity);
                    resample(channel, &lambdas)
                }
            }
        };
        channels.push(Aligned {
            quantity: channel.quantity,
            values,
            source,
        });
    }
    Ok((lambdas, channels, resampled))
}

fn resample(channel: &Channel, lambdas: &[f64]) -> Vec<f64> {
    let mut points: Vec<_> = channel
        .lambdas
        .iter()
        .copied()
        .zip(channel.values.iter().copied())
        .collect();
    let delta = channel.quantity == Quantity::Del;
    if delta {
        // PCHIP skips non-finite rows. Drop them before unwrapping so the next phase
        // is compared with the last available reading.
        points.retain(|(lambda, value)| lambda.is_finite() && value.is_finite());
        unwrap_delta_degrees(&mut points);
    }
    let Some(curve) = Interpolator::new(&points, Interpolation::Pchip) else {
        return vec![f64::NAN; lambdas.len()];
    };
    lambdas
        .iter()
        .map(|&lambda| {
            let value = curve.value(lambda);
            if delta {
                value.rem_euclid(360.0)
            } else {
                value
            }
        })
        .collect()
}

/// The curves on one grid with the conditions of each and the fringe envelope of the
/// transmittance, or what stops them being fitted.
pub(crate) fn prepare_channels(request: &Request, media: &Media) -> Result<Prepared, PrepareError> {
    let normal_incidence = request
        .channels
        .iter()
        .any(|c| c.quantity.is_angular() && c.aoi.is_none_or(|aoi| not_above(aoi, 0.0)));
    if normal_incidence {
        return Err(PrepareError::EllipsometryNormalIncidence);
    }
    let (lambdas, channels, resampled) = align(&request.channels, request.range_nm)?;
    let range_nm = [lambdas[0], lambdas[lambdas.len() - 1]];
    let solve_channels = channels
        .iter()
        .map(|channel| SolveChannel {
            quantity: channel.quantity,
            values: channel.values.clone(),
            conditions: conditions_for(&request.channels[channel.source], &lambdas, media),
        })
        .collect();
    let transmittance = channels.iter().find(|c| c.quantity == Quantity::T);
    let envelope = transmittance.map(|t| {
        extract_envelope(
            &lambdas,
            &t.values,
            |lambda| media.index(Medium::Incident, lambda).re,
            |lambda| media.index(Medium::Substrate, lambda).re,
        )
    });
    Ok(Prepared {
        has_transmittance: transmittance.is_some(),
        lambdas,
        channels,
        range_nm,
        solve_channels,
        envelope,
        resampled,
    })
}

/// Whether R + T is an energy balance for the pair: only when both were taken under the same
/// illumination.
pub(crate) fn energy_comparable(solve_channels: &[SolveChannel]) -> bool {
    let photometric: Vec<&SolveChannel> = solve_channels
        .iter()
        .filter(|c| c.quantity.is_photometric())
        .collect();
    photometric.len() == 2
        && photometric[0].conditions.aoi == photometric[1].conditions.aoi
        && photometric[0].conditions.pol == photometric[1].conditions.pol
}
