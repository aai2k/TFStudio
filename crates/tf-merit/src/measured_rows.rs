//! Merit rows scored against the sample pairs stored in a design.

use crate::context::Context;
use crate::ellipsometry_rows::assert_front;
use crate::error::RowError;
use crate::log_reading::LogUnit;
use crate::operand::{Channel, EllipsometricQuantity, MeasuredSnapshot, Operand};
use crate::phase_rows::normalize_degrees;
use std::borrow::Cow;
use tf_optics::{DeltaConvention, EllipsometrySide, ellipsometry_spectrum};

#[derive(Clone, Copy)]
pub(crate) enum Reading {
    Fraction(Channel),
    Decibel,
    Ellipsometric(EllipsometricQuantity),
}

impl Reading {
    pub(crate) fn of(quantity: &str) -> Option<Self> {
        Some(match quantity {
            "T" => Self::Fraction(Channel::T),
            "R" => Self::Fraction(Channel::R),
            "A" => Self::Fraction(Channel::A),
            "TDB" => Self::Decibel,
            "PSI" => Self::Ellipsometric(EllipsometricQuantity::Psi),
            "DEL" => Self::Ellipsometric(EllipsometricQuantity::Delta),
            _ => return None,
        })
    }

    pub(crate) fn channel(self) -> Option<Channel> {
        match self {
            Self::Fraction(channel) => Some(channel),
            Self::Decibel => Some(Channel::T),
            Self::Ellipsometric(_) => None,
        }
    }

    pub(crate) fn level_free(self, snapshot: &MeasuredSnapshot) -> bool {
        snapshot.level_free && self.channel().is_some()
    }
}

const NO_PAIRS: &str = "Measured curve snapshot has no valid sample pairs.";
const MISSING_CURVE: &str =
    "The curve block this row is measured against is not in the merit function.";

pub(crate) fn peak_block<'a>(
    id: &str,
    direct: Option<&'a Operand>,
    operands: &'a [Operand],
) -> Option<Cow<'a, Operand>> {
    if let Some(block) = direct.filter(|op| op.measured.is_some()) {
        return Some(Cow::Borrowed(block));
    }
    let mut points = operands
        .iter()
        .filter(|op| op.measured_curve_block_id.as_deref() == Some(id));
    let first = points.next()?;
    let mut block = first.clone();
    block.side.clone_from(&first.measurement_side);
    let mut lambdas = vec![first.lambda_start];
    let mut targets = vec![first.target];
    for point in points {
        block.enabled &= point.enabled;
        lambdas.push(point.lambda_start);
        targets.push(point.target);
    }
    block.measured = Some(MeasuredSnapshot {
        quantity: first.type_code.clone(),
        lambdas,
        targets,
        level_free: false,
    });
    Some(Cow::Owned(block))
}

pub(crate) fn measured_snapshot(op: &Operand) -> Result<(&MeasuredSnapshot, Reading), RowError> {
    let held = op
        .measured
        .as_ref()
        .ok_or_else(|| RowError::Optics(NO_PAIRS.into()))?;
    let reading = Reading::of(&held.quantity).ok_or_else(|| RowError::Optics(format!(
        "A measured curve on channel {} is of a kind this version of TFStudio does not know, so it cannot be evaluated.",
        held.quantity,
    )))?;
    validate_pairs(held)?;
    Ok((held, reading))
}

fn validate_pairs(held: &MeasuredSnapshot) -> Result<(), RowError> {
    if held.lambdas.is_empty() || held.lambdas.len() != held.targets.len() {
        return Err(RowError::Optics(NO_PAIRS.into()));
    }
    if held
        .lambdas
        .iter()
        .any(|&lambda| !lambda.is_finite() || lambda <= 0.0)
        || held.targets.iter().any(|target| !target.is_finite())
    {
        return Err(RowError::Optics(
            "Measured curve snapshot contains an invalid wavelength or target.".into(),
        ));
    }
    Ok(())
}

fn fractions(
    context: &Context,
    lambdas: &[f64],
    op: &Operand,
    channel: Channel,
) -> Result<Vec<f64>, RowError> {
    context.assert_measurement_side(op.side.as_deref())?;
    context.property(lambdas, op.aoi_deg, op.pol, channel)
}

pub(crate) fn deviations(context: &Context, op: &Operand) -> Result<Vec<f64>, RowError> {
    let (snapshot, reading) = measured_snapshot(op)?;
    let wrap = matches!(
        reading,
        Reading::Ellipsometric(EllipsometricQuantity::Delta)
    );
    let values = match reading {
        Reading::Fraction(channel) => fractions(context, &snapshot.lambdas, op, channel)?,
        Reading::Decibel => fractions(context, &snapshot.lambdas, op, Channel::T)?
            .into_iter()
            .map(|fraction| LogUnit::Decibel.value(fraction))
            .collect(),
        Reading::Ellipsometric(_) => {
            assert_front(context, op)?;
            let convention = if op.delta_convention.as_deref() == Some("reversed") {
                DeltaConvention::Reversed
            } else {
                DeltaConvention::Azzam
            };
            let values = ellipsometry_spectrum(
                context.design(),
                EllipsometrySide::Front,
                &snapshot.lambdas,
                op.aoi_deg,
                convention,
            )
            .map_err(|err| RowError::Optics(err.to_string()))?;
            if wrap {
                values.delta_deg
            } else {
                values.psi_deg
            }
        }
    };
    let mut deviations: Vec<_> = values
        .into_iter()
        .zip(&snapshot.targets)
        .map(|(value, target)| {
            if wrap {
                normalize_degrees(value - target)
            } else {
                value - target
            }
        })
        .collect();
    if reading.level_free(snapshot) {
        let mean = deviations.iter().sum::<f64>() / deviations.len() as f64;
        deviations
            .iter_mut()
            .for_each(|deviation| *deviation -= mean);
    }
    Ok(deviations)
}

pub(crate) struct PeakToPeak {
    pub value: f64,
    pub low: usize,
    pub high: usize,
    pub channel: Channel,
}

pub(crate) fn peak_to_peak(
    context: &Context,
    block: Option<&Operand>,
) -> Result<PeakToPeak, RowError> {
    let (block, held) = block
        .and_then(|block| block.measured.as_ref().map(|held| (block, held)))
        .filter(|(_, held)| !held.lambdas.is_empty())
        .ok_or_else(|| RowError::Optics(MISSING_CURVE.into()))?;
    if !block.enabled {
        return Err(RowError::Optics(
            "The curve block this row is measured against is switched off.".into(),
        ));
    }
    let reading = Reading::of(&held.quantity)
        .and_then(|reading| reading.channel().map(|channel| (reading, channel)))
        .ok_or_else(|| {
            RowError::Optics(
                "A peak-to-peak error is taken against a T, R or A curve, not against Ψ or Δ."
                    .into(),
            )
        })?;
    validate_pairs(held)?;
    let (reading, channel) = reading;
    let values = fractions(context, &held.lambdas, block, channel)?;
    let unit = LogUnit::Decibel;
    let mut high = (f64::NEG_INFINITY, 0);
    let mut low = (f64::INFINITY, 0);
    let mut magnitude = 1.0_f64;
    for (index, (value, &target)) in values.into_iter().zip(&held.targets).enumerate() {
        let target = if matches!(reading, Reading::Decibel) {
            target
        } else {
            unit.value(target)
        };
        let design_db = unit.value(value);
        let error = target - design_db;
        magnitude = magnitude.max(target.abs()).max(design_db.abs());
        if !error.is_finite() {
            return Err(RowError::NotFinite);
        }
        if error > high.0 {
            high = (error, index);
        }
        if error < low.0 {
            low = (error, index);
        }
    }
    let spread = high.0 - low.0;
    // A shared dB offset cancels in the spread. A few ulps can survive the
    // logarithms and subtraction and create arbitrary extrema at that tie.
    let value = if spread <= 8.0 * f64::EPSILON * magnitude {
        0.0
    } else {
        spread
    };
    Ok(PeakToPeak {
        value,
        low: low.1,
        high: high.1,
        channel,
    })
}
