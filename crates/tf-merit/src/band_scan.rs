//! Where a band's spectrum crosses a level either side of its peak: the width of a pass band
//! (FWHM) and the wavelength of an edge.
//!
//! The peak (or notch) is found by the row that reads the wavelength of a band's highest or
//! lowest value ([`crate::find_band_extremum`]), so the two agree at the same Step. A uniform
//! scan of the band is then walked out from the peak, working out only the samples it passes,
//! to bracket the two (or one) crossings of the level, and each crossing is found by bisection
//! inside its bracket.

use crate::context::Context;
use crate::error::RowError;
use crate::extremum::{Extremum, find_band_extremum_up_to, search_grid_count};
use crate::operand::{Channel, Operand, Pol};
use crate::sampling::flag_step_nm;
use serde_json::json;

mod sampled;
pub use sampled::{SampledBand, SampledBandError};

/// Default search and crossing scan step for band measurements, monitors and checks (0.1 nm).
pub const DEFAULT_CROSSING_FLAG: f64 = 2.0;

/// Samples of the scan the crossings are bracketed on, unless the check sets its own number:
/// a 1 nm step over a 300 nm band.
const SCAN_POINTS: usize = 301;

/// The fewest samples a check's own number of scan points may be.
const FEWEST_BAND_POINTS: f64 = 11.0;

/// What a width or edge check reads.
#[derive(Clone, Debug, PartialEq)]
pub struct BandScan {
    pub channel: Channel,
    pub pol: Pol,
    /// Angle of incidence in degrees.
    pub aoi_deg: f64,
    /// The ends of the band in nm, in either order.
    pub lambda_start: f64,
    pub lambda_end: f64,
    /// Look for the band's notch (its lowest value) and the crossings back toward 1, instead of
    /// its peak.
    pub notch: bool,
    /// The crossing level as a fraction, held to 0.001 to 0.999 ([`crossing_level`]); 0.5 when
    /// the check gives none.
    pub level: Option<f64>,
    /// The check's Step, as a merit row's flag; none is 1 nm.
    pub flag: Option<f64>,
    /// The check's own number of scan samples.
    pub band_points: Option<f64>,
}

/// The crossing level the scan uses: the check's level (0.5 when unset), held inside 0.001 to
/// 0.999, since a level of 0 or 1 or beyond has no crossing on either side of the peak.
pub fn crossing_level(level: Option<f64>) -> f64 {
    level.unwrap_or(0.5).clamp(0.001, 0.999)
}

fn level_value(peak: f64, notch: bool, level: f64, absolute: bool) -> f64 {
    if absolute {
        level
    } else if notch {
        peak + (1.0 - peak) * level
    } else {
        peak * level
    }
}

/// The scan's sample count: a sample at every step of the check's Step, and never fewer than
/// 301; the check's own number of points always wins, with a floor of 11.
fn scan_count(scan: &BandScan) -> usize {
    if let Some(points) = scan.band_points.filter(|p| *p != 0.0) {
        return points.max(FEWEST_BAND_POINTS) as usize;
    }
    let span = (scan.lambda_end - scan.lambda_start).abs();
    let step = flag_step_nm(scan.flag).unwrap_or(1.0);
    ((span / step).ceil() + 1.0).max(SCAN_POINTS as f64) as usize
}

/// The band's peak and the scan its crossings are found on.
#[derive(Clone, Copy)]
pub struct BandCrossings<'a> {
    context: &'a Context,
    scan: &'a BandScan,
    count: usize,
    low: f64,
    high: f64,
    /// The peak's wavelength, nm.
    pub peak_nm: f64,
    /// The channel's value at the peak.
    pub peak_value: f64,
    /// The level after [`crossing_level`], or the absolute value passed to [`Self::at_level`].
    pub level: f64,
    /// The channel's value at the crossings.
    pub level_value: f64,
}

impl BandCrossings<'_> {
    /// Read another level on the same scan, keeping the extremum and the cached spectrum.
    /// An absolute level is a channel value in 0..1. A relative level is a fraction of
    /// the peak, or of the recovery from a notch to 1.
    pub fn at_level(&self, level: f64, absolute: bool) -> Self {
        let level = if absolute {
            level
        } else {
            crossing_level(Some(level))
        };
        Self {
            level,
            level_value: level_value(self.peak_value, self.scan.notch, level, absolute),
            ..*self
        }
    }

    fn at(&self, lambda_nm: f64) -> f64 {
        self.context
            .property(
                &[lambda_nm],
                self.scan.aoi_deg,
                self.scan.pol,
                self.scan.channel,
            )
            .map_or(f64::NAN, |values| values[0])
    }

    fn sample(&self, i: usize) -> f64 {
        self.low + (self.high - self.low) * i as f64 / (self.count - 1) as f64
    }

    /// Whether `value` is past the crossing level, on the far side from the peak.
    fn past(&self, value: f64) -> bool {
        if self.scan.notch {
            value >= self.level_value
        } else {
            value <= self.level_value
        }
    }

    /// The crossing between `inside`, a wavelength on the peak's side of the level, and
    /// `outside`, one past it. The pair is halved until the two are neighbouring doubles, so the
    /// crossing is exact whatever the scan's step; the step decides only which crossing gets
    /// bracketed.
    fn bisect(&self, mut inside: f64, mut outside: f64) -> f64 {
        loop {
            let mid = 0.5 * (inside + outside);
            if mid == inside || mid == outside {
                return mid;
            }
            if self.past(self.at(mid)) {
                outside = mid;
            } else {
                inside = mid;
            }
        }
    }

    /// The first scan sample past `lambda_nm` on its long-wave side, or the sample count when
    /// none is. It is found from the scan's own formula and then stepped to the exact sample,
    /// so it is the one a search of every sample would find.
    fn first_sample_after(&self, lambda_nm: f64) -> usize {
        let n = self.count;
        let (lo, hi) = (self.sample(0), self.sample(n - 1));
        let guess = if hi > lo {
            (((lambda_nm - lo) / (hi - lo)) * (n - 1) as f64).floor() + 1.0
        } else {
            0.0
        };
        let mut i = if guess.is_finite() {
            guess.clamp(0.0, n as f64) as usize
        } else {
            0
        };
        while i > 0 && self.sample(i - 1) > lambda_nm {
            i -= 1;
        }
        while i < n && self.sample(i) <= lambda_nm {
            i += 1;
        }
        i
    }

    /// Walks out from the peak, from scan sample `start` in steps of `step`, to the first sample
    /// past the level: for a peak the first at or below it, for a notch the first at or above.
    /// The crossing lies between that sample and the one before it. A sample is worked out only
    /// when the walk reaches it.
    fn cross(&self, start: isize, step: isize) -> Option<f64> {
        if self.past(self.peak_value) {
            return None;
        }
        let (mut previous, mut previous_nm) = (self.peak_value, self.peak_nm);
        let mut i = start;
        while i >= 0 && (i as usize) < self.count {
            let current_nm = self.sample(i as usize);
            let current = self.at(current_nm);
            let crossed = if self.scan.notch {
                current >= self.level_value && previous < self.level_value
            } else {
                current <= self.level_value && previous > self.level_value
            };
            if crossed {
                return Some(self.bisect(previous_nm, current_nm));
            }
            previous = current;
            previous_nm = current_nm;
            i += step;
        }
        None
    }

    /// The crossing below the peak, nm, or none where the channel does not cross inside the
    /// band on that side.
    pub fn left(&self) -> Option<f64> {
        let right = self.first_sample_after(self.peak_nm);
        self.cross(right as isize - 1, -1)
    }

    /// The crossing above the peak, nm, or none.
    pub fn right(&self) -> Option<f64> {
        let right = self.first_sample_after(self.peak_nm);
        self.cross(right as isize, 1)
    }

    /// The width between the crossings either side of the peak, nm, or none where either is
    /// missing.
    pub fn width(&self) -> Option<f64> {
        let left = self.left()?;
        Some(self.right()? - left)
    }

    /// The crossing an edge check reads: with `right_side` the one above the peak; otherwise the
    /// one below it, or the one above where there is none below.
    pub fn edge(&self, right_side: bool) -> Option<f64> {
        if right_side {
            self.right()
        } else {
            self.left().or_else(|| self.right())
        }
    }
}

/// The band's peak (or notch) as a width or edge check finds it, and the crossings either side
/// of it, which [`BandCrossings::left`] and [`BandCrossings::right`] find when called.
pub fn band_crossings<'a>(
    scan: &'a BandScan,
    context: &'a Context,
) -> Result<BandCrossings<'a>, RowError> {
    band_crossings_up_to(scan, context, usize::MAX)
}

/// Read a band with an upper bound on the search and crossing grids.
pub fn band_crossings_up_to<'a>(
    scan: &'a BandScan,
    context: &'a Context,
    limit: usize,
) -> Result<BandCrossings<'a>, RowError> {
    let count = scan_count(scan);
    if count > limit {
        return Err(RowError::TooManySamples { limit });
    }
    let found =
        find_band_extremum_up_to(&extremum_row(scan), context, limit).expect("an extremum row")?;
    let mut crossings = BandCrossings {
        context,
        scan,
        count,
        low: scan.lambda_start.min(scan.lambda_end),
        high: scan.lambda_start.max(scan.lambda_end),
        peak_nm: found.lambda_nm,
        peak_value: 0.0,
        level: crossing_level(scan.level),
        level_value: 0.0,
    };
    crossings.peak_value = crossings.at(found.lambda_nm);
    Ok(crossings.at_level(crossings.level, false))
}

/// Refine each bracket of a plotted turning point with the band's model.
pub fn refine_band_extrema_up_to(
    scan: &BandScan,
    context: &Context,
    brackets: impl IntoIterator<Item = ([f64; 2], bool)>,
    limit: usize,
) -> Result<Vec<(bool, Extremum)>, RowError> {
    let low = scan.lambda_start.min(scan.lambda_end);
    let high = scan.lambda_start.max(scan.lambda_end);
    let mut remaining = limit;
    let mut extrema = Vec::new();
    for ([left, right], peak) in brackets {
        let valid_bracket = left > 0.0 && left < right && right.is_finite();
        let overlaps_band = left < high && low < right;
        if !valid_bracket || !overlaps_band {
            continue;
        }
        let row = extremum_row(&BandScan {
            lambda_start: left,
            lambda_end: right,
            notch: !peak,
            ..*scan
        });
        let count = search_grid_count(&row, context);
        if count > remaining {
            return Err(RowError::TooManySamples { limit });
        }
        remaining -= count;
        let found = find_band_extremum_up_to(&row, context, count).expect("an extremum row")?;
        // Both neighbors establish a turning point, even when the band clips its bracket.
        if left < found.lambda_nm
            && found.lambda_nm < right
            && (low..=high).contains(&found.lambda_nm)
            && found.value.is_finite()
        {
            extrema.push((peak, found));
        }
    }
    extrema.sort_by(|(_, a), (_, b)| a.lambda_nm.total_cmp(&b.lambda_nm));
    Ok(extrema)
}

fn extremum_row(scan: &BandScan) -> Operand {
    let letter = match scan.channel {
        Channel::T => 'T',
        Channel::R => 'R',
        Channel::A => 'A',
    };
    let mut row = json!({
        "id": "scan", "enabled": true,
        "type": format!("{}{}", if scan.notch { "MNW" } else { "MXW" }, letter),
        "lambdaStart": scan.lambda_start, "lambdaEnd": scan.lambda_end,
        "aoi": scan.aoi_deg, "target": 0, "weight": 1,
    });
    if scan.pol != Pol::Average {
        row["pol"] = json!(if scan.pol == Pol::S { "s" } else { "p" });
    }
    if let Some(flag) = scan.flag {
        row["flag"] = json!(flag);
    }
    Operand::from_value(&row)
}
