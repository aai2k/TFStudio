//! Maximum, minimum and rounding with NaN carried through. A fit marks a point it could not
//! compute with NaN, and a comparison that dropped the NaN would read that point as a number:
//! a residual of NaN has to make its point fail, never pass.

/// The larger of `a` and `b`, NaN when either is.
pub(crate) fn max(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a >= b {
        a
    } else {
        b
    }
}

/// The smaller of `a` and `b`, NaN when either is.
pub(crate) fn min(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a <= b {
        a
    } else {
        b
    }
}

/// The largest value, minus infinity for none, NaN when any is NaN.
pub(crate) fn max_of(values: impl IntoIterator<Item = f64>) -> f64 {
    values.into_iter().fold(f64::NEG_INFINITY, max)
}

/// The smallest value, infinity for none, NaN when any is NaN.
pub(crate) fn min_of(values: impl IntoIterator<Item = f64>) -> f64 {
    values.into_iter().fold(f64::INFINITY, min)
}

/// The nearest integer, halves rounded up.
pub(crate) fn round(x: f64) -> f64 {
    (x + 0.5).floor()
}

/// Whether `a > b` does not hold, which it does not for NaN.
pub(crate) fn not_above(a: f64, b: f64) -> bool {
    a.partial_cmp(&b) != Some(std::cmp::Ordering::Greater)
}

/// Whether `a < b` does not hold, which it does not for NaN.
pub(crate) fn not_below(a: f64, b: f64) -> bool {
    a.partial_cmp(&b) != Some(std::cmp::Ordering::Less)
}

/// Whether `a >= b` does not hold, which it does not for NaN.
pub(crate) fn not_at_least(a: f64, b: f64) -> bool {
    !matches!(
        a.partial_cmp(&b),
        Some(std::cmp::Ordering::Greater | std::cmp::Ordering::Equal)
    )
}

/// `a` against `b` for an ascending sort; NaN sorts as equal to anything, so it stays where it
/// was.
pub(crate) fn ascending(a: &f64, b: &f64) -> std::cmp::Ordering {
    a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nan_is_carried_and_ends_are_kept() {
        assert!(max(1.0, f64::NAN).is_nan());
        assert!(min(f64::NAN, 1.0).is_nan());
        assert_eq!(max_of([]), f64::NEG_INFINITY);
        assert_eq!(min_of([2.0, -1.0]), -1.0);
        assert!(max_of([1.0, f64::NAN, 3.0]).is_nan());
        assert_eq!(round(2.5), 3.0);
        assert_eq!(round(-2.5), -2.0);
        assert!(not_above(f64::NAN, 0.0) && not_above(0.0, 0.0) && !not_above(1.0, 0.0));
        assert!(not_below(f64::NAN, 0.0) && !not_below(-1.0, 0.0));
        assert!(not_at_least(f64::NAN, 0.0) && !not_at_least(0.0, 0.0));
    }
}
