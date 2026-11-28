use serde_json::Value;
use tf_materials::{Interpolation, Interpolator};
use tf_merit::LogUnit;

use super::{Fit, error, no_points};

impl Fit<'_> {
    pub(super) fn points(
        &self,
        source: Vec<(f64, f64)>,
        [low, high]: [f64; 2],
        delta: bool,
    ) -> Result<Vec<(f64, f64)>, Value> {
        if low > high {
            return Err(no_points(self.call));
        }
        let mut points: Vec<_> = if self.mode == "uniform" {
            uniform_points(self.call, source, [low, high], self.step, delta)?
        } else {
            source
                .into_iter()
                .filter(|p| p.0 >= low && p.0 <= high)
                .collect()
        };
        if points.is_empty() {
            return Err(no_points(self.call));
        }
        if self.mode == "thinned" {
            thin_points(&mut points, self.thin_every);
        }
        if self.db {
            points_in_db(self.call, &mut points)?;
        }
        Ok(points)
    }
}

fn uniform_points(
    call: &str,
    mut source: Vec<(f64, f64)>,
    [low, high]: [f64; 2],
    step: f64,
    delta: bool,
) -> Result<Vec<(f64, f64)>, Value> {
    if delta {
        unwrap_delta(&mut source);
    }
    let interpolation =
        Interpolator::new(&source, Interpolation::Pchip).ok_or_else(|| no_points(call))?;
    let count = (((high - low) / step) + 1e-10).floor() as usize + 1;
    Ok((0..count)
        .map(|index| {
            let x = low + index as f64 * step;
            let y = interpolation.value(x);
            (x, if delta { y.rem_euclid(360.0) } else { y })
        })
        .collect())
}

fn thin_points(points: &mut Vec<(f64, f64)>, every: usize) {
    if points.len() <= 2 || every == 1 {
        return;
    }
    let last = points.len() - 1;
    let mut index = 0;
    points.retain(|_| {
        let keep = index % every == 0 || index == last;
        index += 1;
        keep
    });
}

fn points_in_db(call: &str, points: &mut Vec<(f64, f64)>) -> Result<(), Value> {
    points.retain(|p| p.1 > 0.0);
    if points.is_empty() {
        return Err(error(format!(
            "{call}: no point of the curve is above 0, and only those have a value in dB",
        )));
    }
    for point in points {
        point.1 = LogUnit::Decibel.value(point.1);
    }
    Ok(())
}

pub(super) fn median_spacing(points: &[(f64, f64)]) -> Option<f64> {
    let mut differences: Vec<_> = points
        .windows(2)
        .map(|pair| pair[1].0 - pair[0].0)
        .filter(|&distance| distance.is_finite() && distance > 0.0)
        .collect();
    differences.sort_by(f64::total_cmp);
    let middle = differences.len() / 2;
    let value = *differences.get(middle)?;
    Some(if differences.len() % 2 == 0 {
        (differences[middle - 1] + value) * 0.5
    } else {
        value
    })
}

fn unwrap_delta(points: &mut [(f64, f64)]) {
    let Some(first) = points.first() else {
        return;
    };
    let mut previous = first.1;
    for (_, angle) in &mut points[1..] {
        let mut step = (*angle - previous) % 360.0;
        if step > 180.0 {
            step -= 360.0;
        }
        if step < -180.0 {
            step += 360.0;
        }
        *angle = previous + step;
        previous = *angle;
    }
}
