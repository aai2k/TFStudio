//! Third-order truncated Taylor arithmetic for complex functions.
//!
//! A [`Jet`] holds the coefficients of a truncated power series
//! `[f, f', f''/2!, f'''/3!]`, each a complex number. Every operation is ordinary
//! power-series algebra, so composing them differentiates a function exactly,
//! with no finite differences and no step size to choose: feed a jet through the
//! code that computes a value and the derivatives come out beside it.
//!
//! The variable of differentiation is the caller's. In the phase calculation it
//! is angular frequency, so a jet of a refractive index means
//! `[n, dn/dw, (d2n/dw2)/2, (d3n/dw3)/6]`.

use crate::arith;
use num_complex::Complex64;
use std::ops::{Add, Div, Mul, Sub};

/// Highest derivative a jet carries.
pub const JET_ORDER: usize = 3;

const ZERO: Complex64 = Complex64::new(0.0, 0.0);

/// `[f, f', f''/2!, f'''/3!]` at one point.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Jet(pub [Complex64; JET_ORDER + 1]);

fn scale(a: Complex64, s: f64) -> Complex64 {
    Complex64::new(a.re * s, a.im * s)
}

/// Principal square root through the polar form, with the modulus from `hypot`.
fn sqrt_complex(a: Complex64) -> Complex64 {
    let magnitude_root = a.re.hypot(a.im).sqrt();
    let angle = a.im.atan2(a.re) / 2.0;
    Complex64::new(magnitude_root * angle.cos(), magnitude_root * angle.sin())
}

impl Jet {
    /// A constant: the value with every derivative zero.
    pub fn constant(value: Complex64) -> Jet {
        Jet([value, ZERO, ZERO, ZERO])
    }

    /// A jet from plain derivatives `f, f', f'', f'''`, applying the factorials.
    pub fn from_derivatives(
        value: Complex64,
        first: Complex64,
        second: Complex64,
        third: Complex64,
    ) -> Jet {
        Jet([
            value,
            first,
            scale(second, 1.0 / 2.0),
            scale(third, 1.0 / 6.0),
        ])
    }

    /// The jet as plain derivatives `[f, f', f'', f''']`.
    pub fn derivatives(&self) -> [Complex64; JET_ORDER + 1] {
        [
            self.0[0],
            self.0[1],
            scale(self.0[2], 2.0),
            scale(self.0[3], 6.0),
        ]
    }

    /// The value, the zeroth coefficient.
    pub fn value(&self) -> Complex64 {
        self.0[0]
    }

    /// Every order times a real scalar.
    pub fn scale(&self, scalar: f64) -> Jet {
        Jet(self.0.map(|c| scale(c, scalar)))
    }

    /// `1 / self`, order by order from `(1/f)' = -f' / f^2`.
    pub fn reciprocal(&self) -> Jet {
        let a = &self.0;
        let mut out = [ZERO; JET_ORDER + 1];
        out[0] = arith::div(Complex64::new(1.0, 0.0), a[0]);
        for order in 1..=JET_ORDER {
            let mut sum = ZERO;
            for index in 1..=order {
                sum += a[index] * out[order - index];
            }
            out[order] = scale(arith::div(sum, a[0]), -1.0);
        }
        Jet(out)
    }

    /// Principal square root.
    pub fn sqrt(&self) -> Jet {
        let a = &self.0;
        let mut out = [ZERO; JET_ORDER + 1];
        out[0] = sqrt_complex(a[0]);
        let twice_root = scale(out[0], 2.0);
        for order in 1..=JET_ORDER {
            let mut known = ZERO;
            for index in 1..order {
                known += out[index] * out[order - index];
            }
            out[order] = arith::div(a[order] - known, twice_root);
        }
        Jet(out)
    }

    /// `e^self`: `(e^f)' = f' e^f`, order by order.
    pub fn exp(&self) -> Jet {
        let a = &self.0;
        let mut out = [ZERO; JET_ORDER + 1];
        let magnitude = a[0].re.exp();
        out[0] = Complex64::new(magnitude * a[0].im.cos(), magnitude * a[0].im.sin());
        for order in 1..=JET_ORDER {
            let mut sum = ZERO;
            for index in 1..=order {
                sum += scale(a[index] * out[order - index], index as f64);
            }
            out[order] = scale(sum, 1.0 / order as f64);
        }
        Jet(out)
    }

    /// Principal logarithm: `ln|f0| + i arg f0`, then `(ln f)' = f' / f`.
    pub fn ln(&self) -> Jet {
        let a = &self.0;
        let mut out = [ZERO; JET_ORDER + 1];
        out[0] = Complex64::new(a[0].re.hypot(a[0].im).ln(), a[0].im.atan2(a[0].re));
        let derivative = Jet([a[1], scale(a[2], 2.0), scale(a[3], 3.0), ZERO]);
        let quotient = derivative * self.reciprocal();
        for order in 1..=JET_ORDER {
            out[order] = scale(quotient.0[order - 1], 1.0 / order as f64);
        }
        Jet(out)
    }

    /// A real power, `exp(p ln z)`; the branch cut of the logarithm applies.
    pub fn powf(&self, exponent: f64) -> Jet {
        self.ln().scale(exponent).exp()
    }

    /// Sine and cosine together, which share their terms.
    pub fn sin_cos(&self) -> (Jet, Jet) {
        let a = &self.0;
        let mut sine = [ZERO; JET_ORDER + 1];
        let mut cosine = [ZERO; JET_ORDER + 1];
        let (re, im) = (a[0].re, a[0].im);
        sine[0] = Complex64::new(re.sin() * im.cosh(), re.cos() * im.sinh());
        cosine[0] = Complex64::new(re.cos() * im.cosh(), -re.sin() * im.sinh());
        for order in 1..=JET_ORDER {
            let mut sine_sum = ZERO;
            let mut cosine_sum = ZERO;
            for index in 1..=order {
                sine_sum += scale(a[index] * cosine[order - index], index as f64);
                cosine_sum += scale(a[index] * sine[order - index], index as f64);
            }
            sine[order] = scale(sine_sum, 1.0 / order as f64);
            cosine[order] = scale(cosine_sum, -1.0 / order as f64);
        }
        (Jet(sine), Jet(cosine))
    }

    pub fn sin(&self) -> Jet {
        self.sin_cos().0
    }

    pub fn cos(&self) -> Jet {
        self.sin_cos().1
    }

    /// The jet of `f(x)` for a function known only through `f(x0)` and
    /// `[f'(x0), f''(x0), f'''(x0)]`, with `self` the jet of `x` at `x0`: the Taylor
    /// series of `f` in the displacement `x - x0`. The bridge from a dispersion
    /// formula differentiated by hand into jet arithmetic.
    pub fn compose(value: Complex64, derivatives: [f64; 3], x: &Jet) -> Jet {
        let mut displacement = *x;
        displacement.0[0] = ZERO;
        let square = displacement * displacement;
        let first = displacement.scale(derivatives[0]);
        let second = square.scale(derivatives[1] / 2.0);
        let third = (square * displacement).scale(derivatives[2] / 6.0);
        Jet::constant(value) + first + (second + third)
    }

    /// Wavelength as a function of angular frequency, `lambda(w) = 2 pi c / w`.
    /// With both `lambda` and `w` given every derivative follows from
    /// `lambda' = -lambda / w`, so no value for `c` is needed and the wavelength
    /// unit of the result is the one `wavelength` was given in.
    pub fn wavelength_of_omega(wavelength: f64, omega: f64) -> Jet {
        // Repeated multiplication rather than `powi`, as tmmcore's C kernel has it.
        let real = |re: f64| Complex64::new(re, 0.0);
        Jet([
            real(wavelength),
            real(-wavelength / omega),
            real(wavelength / (omega * omega)),
            real(-wavelength / (omega * omega * omega)),
        ])
    }

    /// A real-valued jet and an imaginary-valued jet as one complex jet.
    pub fn with_imaginary_part(real: &Jet, imaginary: &Jet) -> Jet {
        let mut out = [ZERO; JET_ORDER + 1];
        for (i, c) in out.iter_mut().enumerate() {
            *c = Complex64::new(real.0[i].re, imaginary.0[i].re);
        }
        Jet(out)
    }

    /// The real part, order by order.
    pub fn real_part(&self) -> Jet {
        Jet(self.0.map(|c| Complex64::new(c.re, 0.0)))
    }

    /// The jet with its value floored at `minimum`: a constant at `minimum` where
    /// the floor bites, the jet itself otherwise.
    pub fn clamp_real_minimum(&self, minimum: f64) -> Jet {
        if self.0[0].re >= minimum {
            *self
        } else {
            Jet::constant(Complex64::new(minimum, 0.0))
        }
    }

    /// The imaginary part bounded to `+-limit`, held at the limit at order 0 and
    /// zero above where it bites; the real part, which carries the phase, is kept.
    /// This guards the overflow of the phase thickness of a strongly absorbing
    /// layer, as `MAX_IM_DELTA` does for the layer matrix.
    pub fn clamp_imaginary(&self, limit: f64) -> Jet {
        let im = self.0[0].im;
        let held = if im > limit {
            limit
        } else if im < -limit {
            -limit
        } else {
            return *self;
        };
        let mut out = self.0;
        for (i, c) in out.iter_mut().enumerate() {
            c.im = if i == 0 { held } else { 0.0 };
        }
        Jet(out)
    }

    /// Every coefficient is finite.
    pub fn is_finite(&self) -> bool {
        self.0.iter().all(|c| c.re.is_finite() && c.im.is_finite())
    }
}

impl Add for Jet {
    type Output = Jet;
    fn add(self, other: Jet) -> Jet {
        let mut out = self.0;
        for (c, o) in out.iter_mut().zip(other.0) {
            *c += o;
        }
        Jet(out)
    }
}

impl Sub for Jet {
    type Output = Jet;
    fn sub(self, other: Jet) -> Jet {
        let mut out = self.0;
        for (c, o) in out.iter_mut().zip(other.0) {
            *c -= o;
        }
        Jet(out)
    }
}

impl Mul for Jet {
    type Output = Jet;
    /// The Cauchy product: `out[n] = sum of left[i] right[n - i]`.
    fn mul(self, other: Jet) -> Jet {
        let mut out = [ZERO; JET_ORDER + 1];
        for order in 0..=JET_ORDER {
            for index in 0..=order {
                out[order] += self.0[index] * other.0[order - index];
            }
        }
        Jet(out)
    }
}

impl Div for Jet {
    type Output = Jet;
    /// The quotient series is the product with the reciprocal series.
    #[allow(clippy::suspicious_arithmetic_impl)]
    fn div(self, other: Jet) -> Jet {
        self * other.reciprocal()
    }
}
