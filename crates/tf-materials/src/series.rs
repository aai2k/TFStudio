//! Truncated Taylor series of a real function of one variable, to third order:
//! `[f, f', f''/2!, f'''/3!]` at one point.
//!
//! The dispersion formulas are written once in this arithmetic, with the
//! wavelength as the variable, so n comes out with its first three derivatives
//! with respect to wavelength beside it, exactly and with no step to choose. The
//! frequency derivatives the phase calculation needs follow by composing these
//! with the wavelength as a function of angular frequency (`tf-optics`). It is the
//! real-valued twin of `tmmcore::Jet`, whose operations it repeats where a formula
//! needs them; this crate does not use `tmmcore`.

use std::ops::{Add, Mul, Sub};

pub(crate) const ORDER: usize = 3;

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Series(pub [f64; ORDER + 1]);

impl Series {
    pub fn constant(value: f64) -> Series {
        Series([value, 0.0, 0.0, 0.0])
    }

    /// The variable itself at `x0`: value `x0`, slope 1.
    pub fn variable(x0: f64) -> Series {
        Series([x0, 1.0, 0.0, 0.0])
    }

    pub fn scale(self, factor: f64) -> Series {
        Series(self.0.map(|c| c * factor))
    }

    pub fn square(self) -> Series {
        self * self
    }

    /// `1 / self`, order by order from `(1/f)' = -f' / f^2`.
    pub fn reciprocal(self) -> Series {
        let a = self.0;
        let mut out = [0.0; ORDER + 1];
        out[0] = 1.0 / a[0];
        for order in 1..=ORDER {
            let mut sum = 0.0;
            for index in 1..=order {
                sum += a[index] * out[order - index];
            }
            out[order] = -(sum / a[0]);
        }
        Series(out)
    }

    /// `self / other`, the product with the reciprocal series.
    #[allow(clippy::should_implement_trait)]
    pub fn div(self, other: Series) -> Series {
        self * other.reciprocal()
    }

    /// The square root, NaN where the value is negative.
    pub fn sqrt(self) -> Series {
        let a = self.0;
        let mut out = [0.0; ORDER + 1];
        out[0] = a[0].sqrt();
        let twice_root = 2.0 * out[0];
        for order in 1..=ORDER {
            let mut known = 0.0;
            for index in 1..order {
                known += out[index] * out[order - index];
            }
            out[order] = (a[order] - known) / twice_root;
        }
        Series(out)
    }

    /// The natural logarithm, `(ln f)' = f' / f`; NaN where the value is not
    /// positive.
    fn ln(self) -> Series {
        let a = self.0;
        let derivative = Series([a[1], 2.0 * a[2], 3.0 * a[3], 0.0]);
        let quotient = derivative * self.reciprocal();
        let mut out = [0.0; ORDER + 1];
        out[0] = a[0].ln();
        for order in 1..=ORDER {
            out[order] = quotient.0[order - 1] / order as f64;
        }
        Series(out)
    }

    /// `e^self`: `(e^f)' = f' e^f`, order by order.
    pub fn exp(self) -> Series {
        let a = self.0;
        let mut out = [0.0; ORDER + 1];
        out[0] = a[0].exp();
        for order in 1..=ORDER {
            let mut sum = 0.0;
            for index in 1..=order {
                sum += index as f64 * a[index] * out[order - index];
            }
            out[order] = sum / order as f64;
        }
        Series(out)
    }

    /// A real power, `exp(p ln f)`, NaN for a base that is not positive.
    pub fn powf(self, exponent: f64) -> Series {
        self.ln().scale(exponent).exp()
    }

    pub fn is_finite(self) -> bool {
        self.0.iter().all(|c| c.is_finite())
    }

    /// The series as a refractive index: `None` unless the value is positive and
    /// every coefficient finite, where the formula gives no real index.
    pub fn into_index(self) -> Option<Series> {
        (self.0[0] > 0.0 && self.is_finite()).then_some(self)
    }
}

impl Add for Series {
    type Output = Series;
    fn add(self, other: Series) -> Series {
        let mut out = self.0;
        for (c, o) in out.iter_mut().zip(other.0) {
            *c += o;
        }
        Series(out)
    }
}

impl Sub for Series {
    type Output = Series;
    fn sub(self, other: Series) -> Series {
        let mut out = self.0;
        for (c, o) in out.iter_mut().zip(other.0) {
            *c -= o;
        }
        Series(out)
    }
}

impl Mul for Series {
    type Output = Series;
    /// The Cauchy product.
    fn mul(self, other: Series) -> Series {
        let mut out = [0.0; ORDER + 1];
        for order in 0..=ORDER {
            for index in 0..=order {
                out[order] += self.0[index] * other.0[order - index];
            }
        }
        Series(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Third derivatives by hand: x^3 at 2 is [8, 12, 6, 1] as a series.
    #[test]
    fn a_cube_has_the_series_of_its_derivatives() {
        let x = Series::variable(2.0);
        assert_eq!((x * x * x).0, [8.0, 12.0, 6.0, 1.0]);
    }

    #[test]
    fn reciprocal_and_sqrt_follow_the_closed_forms() {
        let x = Series::variable(4.0);
        // 1/x: [1/4, -1/16, 1/64, -1/256].
        let r = x.reciprocal().0;
        for (got, want) in r.iter().zip([0.25, -1.0 / 16.0, 1.0 / 64.0, -1.0 / 256.0]) {
            assert!((got - want).abs() < 1e-15, "{got} {want}");
        }
        // sqrt(x) at 4: [2, 1/4, -1/64, 1/512].
        let s = x.sqrt().0;
        for (got, want) in s.iter().zip([2.0, 0.25, -1.0 / 64.0, 1.0 / 512.0]) {
            assert!((got - want).abs() < 1e-15, "{got} {want}");
        }
    }

    #[test]
    fn a_power_is_the_product_it_stands_for() {
        let x = Series::variable(1.7);
        let cube = x.powf(3.0).0;
        let product = (x * x * x).0;
        for (got, want) in cube.iter().zip(product) {
            assert!(
                (got - want).abs() < 1e-13 * want.abs().max(1.0),
                "{got} {want}"
            );
        }
    }

    #[test]
    fn a_negative_base_has_no_real_power() {
        assert!(Series::variable(-0.5).powf(1.2).0[0].is_nan());
    }

    #[test]
    fn an_index_must_be_positive_and_finite() {
        assert!(Series::constant(1.5).into_index().is_some());
        assert!(Series::constant(0.0).into_index().is_none());
        assert!(Series::constant(-1.0).sqrt().into_index().is_none());
        assert!(Series([1.5, f64::NAN, 0.0, 0.0]).into_index().is_none());
    }
}
