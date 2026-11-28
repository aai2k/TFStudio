//! The grid call several wavelengths at a time: two per instruction on SSE2, four on AVX2 where
//! the processor has it (chosen at run time). Each lane holds one wavelength, and every lane does
//! the scalar code's additions, multiplications and divisions in the scalar code's order, so it
//! rounds as the scalar code does and a grid gives the numbers of its point calls bit for bit.
//! What the arithmetic cannot do in lanes is taken lane by lane from the scalar code: the
//! cosine of the angle in each medium (a complex square root through the polar form), the phase
//! thickness and its cosine and sine. Those depend on the wavelength and the medium and not on
//! the polarization, so one evaluation serves s and p, which the point call computes apart.
//!
//! A chunk with a layer at its critical angle in any lane, a case the scalar code treats apart,
//! is left to the scalar code.

use crate::Polarization;
use crate::arith::{Mat2, Vec2};
use crate::layer::{
    Incidence, admittance, at_critical_angle, incident_cos_theta, layer_phase, snell_cos_theta,
    substrate_vector,
};
use crate::spectrum::GridStack;
use crate::stack::{Coefficients, Product, finish};
use num_complex::Complex64;

/// The wavelengths of a grid from `start`, as a chunk sees them.
pub(crate) struct Chunk<'a> {
    pub wavelengths_nm: &'a [f64],
    pub angles_deg: &'a [f64],
    pub stack: &'a GridStack,
    pub start: usize,
}

impl Chunk<'_> {
    fn angle(&self, i: usize) -> f64 {
        if self.angles_deg.len() > 1 {
            self.angles_deg[i]
        } else {
            self.angles_deg[0]
        }
    }
}

/// The s and p coefficients of the wavelengths of `chunk` from its start, as many as the widest
/// lanes the processor has, or none where fewer wavelengths are left, the processor has no
/// lanes, or a layer is at its critical angle in a lane.
pub(crate) fn solve(chunk: &Chunk<'_>) -> Option<Vec<(Coefficients, Coefficients)>> {
    let left = chunk.wavelengths_nm.len() - chunk.start;
    #[cfg(target_arch = "x86_64")]
    {
        if left >= avx2::W && std::arch::is_x86_feature_detected!("avx2") {
            // SAFETY: the processor has AVX2, checked above.
            return unsafe { avx2::chunk(chunk) }.map(Vec::from);
        }
        if left >= sse2::W {
            // SAFETY: SSE2 is part of every x86_64 processor.
            return unsafe { sse2::chunk(chunk) }.map(Vec::from);
        }
    }
    let _ = left;
    None
}

/// The body of a chunk for one width of lanes. Expanded in a module that defines `W`, the vector
/// type `V` and its operations, all compiled for the module's target feature.
macro_rules! kernel {
    ($feature:literal) => {
        use super::*;

        /// Complex numbers, one per lane.
        #[derive(Clone, Copy)]
        struct C {
            re: V,
            im: V,
        }

        /// A 2x2 matrix of [`C`].
        #[derive(Clone, Copy)]
        struct M {
            a: C,
            b: C,
            c: C,
            d: C,
        }

        #[inline]
        #[target_feature(enable = $feature)]
        fn load_c(z: &[Complex64; W]) -> C {
            C {
                re: load(&core::array::from_fn(|l| z[l].re)),
                im: load(&core::array::from_fn(|l| z[l].im)),
            }
        }

        #[inline]
        #[target_feature(enable = $feature)]
        fn store_c(z: C) -> [Complex64; W] {
            let (re, im) = (store(z.re), store(z.im));
            core::array::from_fn(|l| Complex64::new(re[l], im[l]))
        }

        #[inline]
        #[target_feature(enable = $feature)]
        fn splat_c(z: Complex64) -> C {
            C {
                re: splat(z.re),
                im: splat(z.im),
            }
        }

        // The products and quotients of `num_complex` and of `arith::div`, term for term.
        #[inline]
        #[target_feature(enable = $feature)]
        fn mul_c(x: C, y: C) -> C {
            C {
                re: sub(mul(x.re, y.re), mul(x.im, y.im)),
                im: add(mul(x.re, y.im), mul(x.im, y.re)),
            }
        }

        #[inline]
        #[target_feature(enable = $feature)]
        fn add_c(x: C, y: C) -> C {
            C {
                re: add(x.re, y.re),
                im: add(x.im, y.im),
            }
        }

        #[inline]
        #[target_feature(enable = $feature)]
        fn div_c(a: C, b: C) -> C {
            let d = add(mul(b.re, b.re), mul(b.im, b.im));
            C {
                re: div(add(mul(a.re, b.re), mul(a.im, b.im)), d),
                im: div(sub(mul(a.im, b.re), mul(a.re, b.im)), d),
            }
        }

        // `Mat2::mul`, term for term.
        #[inline]
        #[target_feature(enable = $feature)]
        fn mul_m(s: M, o: M) -> M {
            M {
                a: add_c(mul_c(s.a, o.a), mul_c(s.b, o.c)),
                b: add_c(mul_c(s.a, o.b), mul_c(s.b, o.d)),
                c: add_c(mul_c(s.c, o.a), mul_c(s.d, o.c)),
                d: add_c(mul_c(s.c, o.b), mul_c(s.d, o.d)),
            }
        }

        // `layer::phase_matrix` from the cosine and sine of the phase thickness.
        #[inline]
        #[target_feature(enable = $feature)]
        fn phase_m(cos_d: C, sin_d: C, eta: C) -> M {
            let neg_i = splat_c(Complex64::new(0.0, -1.0));
            M {
                a: cos_d,
                b: mul_c(neg_i, div_c(sin_d, eta)),
                c: mul_c(neg_i, mul_c(eta, sin_d)),
                d: cos_d,
            }
        }

        #[inline]
        #[target_feature(enable = $feature)]
        fn identity() -> M {
            let (one, zero) = (
                splat_c(Complex64::new(1.0, 0.0)),
                splat_c(Complex64::new(0.0, 0.0)),
            );
            M {
                a: one,
                b: zero,
                c: zero,
                d: one,
            }
        }

        #[inline]
        #[target_feature(enable = $feature)]
        fn lane(m: &M, l: usize) -> Mat2 {
            let (a, b, c, d) = (store_c(m.a), store_c(m.b), store_c(m.c), store_c(m.d));
            Mat2 {
                a: a[l],
                b: b[l],
                c: c[l],
                d: d[l],
            }
        }

        /// `arith::rescale` in every lane: the largest real or imaginary part of each lane's
        /// matrix, taken in the scalar code's order, and the lanes past the threshold divided by
        /// it. Returns the log of each lane's divisor, 0 where nothing was done.
        #[inline]
        #[target_feature(enable = $feature)]
        fn rescale(m: &mut M) -> [f64; W] {
            let mut scale = splat(0.0);
            for z in [m.a, m.b, m.c, m.d] {
                // `f64::max` keeps the running value where the new one is not a number, as the
                // vector maximum does with its second operand.
                scale = max(abs(z.re), scale);
                scale = max(abs(z.im), scale);
            }
            if !any_above(scale, crate::arith::RESCALE_THRESHOLD) {
                return [0.0; W];
            }
            let mut logs = [0.0; W];
            let mut lanes: [Mat2; W] = core::array::from_fn(|l| lane(m, l));
            for l in 0..W {
                logs[l] = crate::arith::rescale(&mut lanes[l]);
            }
            *m = M {
                a: load_c(&core::array::from_fn(|l| lanes[l].a)),
                b: load_c(&core::array::from_fn(|l| lanes[l].b)),
                c: load_c(&core::array::from_fn(|l| lanes[l].c)),
                d: load_c(&core::array::from_fn(|l| lanes[l].d)),
            };
            logs
        }

        /// The s and p coefficients of the `W` wavelengths of `chunk` from its start, or none
        /// where a layer is at its critical angle in a lane.
        #[target_feature(enable = $feature)]
        pub(super) fn chunk(chunk: &Chunk<'_>) -> Option<[(Coefficients, Coefficients); W]> {
            let at = |l: usize| chunk.start + l;
            let stack = chunk.stack;
            let wavelengths: [f64; W] = core::array::from_fn(|l| chunk.wavelengths_nm[at(l)]);
            let incidence: [Incidence; W] =
                core::array::from_fn(|l| Incidence::new(chunk.angle(at(l))));
            let n0: [Complex64; W] = core::array::from_fn(|l| stack.incident[at(l)]);
            let ns: [Complex64; W] = core::array::from_fn(|l| stack.substrate[at(l)]);
            let ends = |pol: Polarization| -> [(Complex64, Vec2); W] {
                core::array::from_fn(|l| {
                    let eta0 = admittance(n0[l], incident_cos_theta(n0[l], incidence[l]), pol);
                    let cos_s = snell_cos_theta(n0[l], incidence[l], ns[l]);
                    (eta0, substrate_vector(ns[l], cos_s, pol))
                })
            };
            let (ends_s, ends_p) = (ends(Polarization::S), ends(Polarization::P));

            let (mut m_s, mut m_p) = (identity(), identity());
            let mut scales_s = [Product::new(); W];
            let mut scales_p = [Product::new(); W];
            for layer in &stack.layers {
                let d = layer.thickness_nm;
                // Not positive, NaN included: the layer is absent.
                if d.is_nan() || d <= 0.0 {
                    continue;
                }
                let mut n = [Complex64::new(0.0, 0.0); W];
                let mut cos_theta = n;
                let mut cos_d = n;
                let mut sin_d = n;
                let mut excess = [0.0; W];
                for l in 0..W {
                    n[l] = layer.index[at(l)];
                    cos_theta[l] = snell_cos_theta(n0[l], incidence[l], n[l]);
                    if at_critical_angle(cos_theta[l]) {
                        return None;
                    }
                    let (delta, held) = layer_phase(n[l], d, wavelengths[l], cos_theta[l]);
                    (cos_d[l], sin_d[l]) = crate::arith::cos_sin(delta);
                    excess[l] = held;
                }
                let (n, cos_theta) = (load_c(&n), load_c(&cos_theta));
                let (cos_d, sin_d) = (load_c(&cos_d), load_c(&sin_d));
                // `layer::admittance`: n cos(theta) for s, n / cos(theta) for p.
                for (m, scales, eta) in [
                    (&mut m_s, &mut scales_s, mul_c(n, cos_theta)),
                    (&mut m_p, &mut scales_p, div_c(n, cos_theta)),
                ] {
                    *m = mul_m(*m, phase_m(cos_d, sin_d, eta));
                    let rescales = rescale(m);
                    for l in 0..W {
                        scales[l].add_scales(excess[l], rescales[l]);
                    }
                }
            }
            Some(core::array::from_fn(|l| {
                let close = |m: &M, scales: &[Product; W], ends: &[(Complex64, Vec2); W]| {
                    let product = Product {
                        m: lane(m, l),
                        ..scales[l]
                    };
                    finish(&product, ends[l].0, ends[l].1)
                };
                (
                    close(&m_s, &scales_s, &ends_s),
                    close(&m_p, &scales_p, &ends_p),
                )
            }))
        }
    };
}

#[cfg(target_arch = "x86_64")]
mod avx2 {
    use core::arch::x86_64::*;

    pub(super) const W: usize = 4;
    type V = __m256d;

    #[inline]
    #[target_feature(enable = "avx2")]
    fn splat(x: f64) -> V {
        _mm256_set1_pd(x)
    }

    #[inline]
    #[target_feature(enable = "avx2")]
    fn load(x: &[f64; W]) -> V {
        // SAFETY: four doubles are read from an array of four.
        unsafe { _mm256_loadu_pd(x.as_ptr()) }
    }

    #[inline]
    #[target_feature(enable = "avx2")]
    fn store(v: V) -> [f64; W] {
        let mut out = [0.0; W];
        // SAFETY: four doubles are written to an array of four.
        unsafe { _mm256_storeu_pd(out.as_mut_ptr(), v) };
        out
    }

    #[inline]
    #[target_feature(enable = "avx2")]
    fn add(a: V, b: V) -> V {
        _mm256_add_pd(a, b)
    }

    #[inline]
    #[target_feature(enable = "avx2")]
    fn sub(a: V, b: V) -> V {
        _mm256_sub_pd(a, b)
    }

    #[inline]
    #[target_feature(enable = "avx2")]
    fn mul(a: V, b: V) -> V {
        _mm256_mul_pd(a, b)
    }

    #[inline]
    #[target_feature(enable = "avx2")]
    fn div(a: V, b: V) -> V {
        _mm256_div_pd(a, b)
    }

    #[inline]
    #[target_feature(enable = "avx2")]
    fn abs(a: V) -> V {
        _mm256_andnot_pd(_mm256_set1_pd(-0.0), a)
    }

    /// The larger of each pair, `b` where either is not a number.
    #[inline]
    #[target_feature(enable = "avx2")]
    fn max(a: V, b: V) -> V {
        _mm256_max_pd(a, b)
    }

    #[inline]
    #[target_feature(enable = "avx2")]
    fn any_above(a: V, x: f64) -> bool {
        _mm256_movemask_pd(_mm256_cmp_pd::<_CMP_GT_OQ>(a, _mm256_set1_pd(x))) != 0
    }

    kernel!("avx2");
}

#[cfg(target_arch = "x86_64")]
mod sse2 {
    use core::arch::x86_64::*;

    pub(super) const W: usize = 2;
    type V = __m128d;

    #[inline]
    #[target_feature(enable = "sse2")]
    fn splat(x: f64) -> V {
        _mm_set1_pd(x)
    }

    #[inline]
    #[target_feature(enable = "sse2")]
    fn load(x: &[f64; W]) -> V {
        // SAFETY: two doubles are read from an array of two.
        unsafe { _mm_loadu_pd(x.as_ptr()) }
    }

    #[inline]
    #[target_feature(enable = "sse2")]
    fn store(v: V) -> [f64; W] {
        let mut out = [0.0; W];
        // SAFETY: two doubles are written to an array of two.
        unsafe { _mm_storeu_pd(out.as_mut_ptr(), v) };
        out
    }

    #[inline]
    #[target_feature(enable = "sse2")]
    fn add(a: V, b: V) -> V {
        _mm_add_pd(a, b)
    }

    #[inline]
    #[target_feature(enable = "sse2")]
    fn sub(a: V, b: V) -> V {
        _mm_sub_pd(a, b)
    }

    #[inline]
    #[target_feature(enable = "sse2")]
    fn mul(a: V, b: V) -> V {
        _mm_mul_pd(a, b)
    }

    #[inline]
    #[target_feature(enable = "sse2")]
    fn div(a: V, b: V) -> V {
        _mm_div_pd(a, b)
    }

    #[inline]
    #[target_feature(enable = "sse2")]
    fn abs(a: V) -> V {
        _mm_andnot_pd(_mm_set1_pd(-0.0), a)
    }

    /// The larger of each pair, `b` where either is not a number.
    #[inline]
    #[target_feature(enable = "sse2")]
    fn max(a: V, b: V) -> V {
        _mm_max_pd(a, b)
    }

    #[inline]
    #[target_feature(enable = "sse2")]
    fn any_above(a: V, x: f64) -> bool {
        _mm_movemask_pd(_mm_cmpgt_pd(a, _mm_set1_pd(x))) != 0
    }

    kernel!("sse2");
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::spectrum::{GridLayer, spectrum};
    use crate::stack::solve;

    /// Every number of a result, as bits, so that a difference in the last place shows.
    fn bits(c: &Coefficients) -> [u64; 10] {
        [
            c.reflection.re.to_bits(),
            c.reflection.im.to_bits(),
            c.transmission.re.to_bits(),
            c.transmission.im.to_bits(),
            c.transmission_log_scale.to_bits(),
            c.incident_admittance.re.to_bits(),
            c.incident_admittance.im.to_bits(),
            c.rta.reflectance.to_bits(),
            c.rta.transmittance.to_bits(),
            c.rta.absorptance.to_bits(),
        ]
    }

    fn point(chunk: &Chunk<'_>, i: usize, pol: Polarization) -> Coefficients {
        let stack = chunk.stack;
        let layers = stack.layers.iter().map(|l| (l.index[i], l.thickness_nm));
        solve(
            chunk.wavelengths_nm[i],
            chunk.angle(i),
            pol,
            stack.incident[i],
            stack.substrate[i],
            layers,
        )
    }

    /// Wavelengths, angles and the stack of one test case.
    type Case = (Vec<f64>, Vec<f64>, GridStack);

    /// s and p at each wavelength of a chunk.
    type Pairs = Vec<(Coefficients, Coefficients)>;

    /// A grid of `n` wavelengths from 400 nm with indices that change along it.
    fn grid(n: usize, angles: Vec<f64>, n0: Complex64, layers: &[(f64, f64, f64)]) -> Case {
        let wavelengths: Vec<f64> = (0..n).map(|i| 400.0 + 37.5 * i as f64).collect();
        let along = |re: f64, im: f64| -> Vec<Complex64> {
            wavelengths
                .iter()
                .map(|w| Complex64::new(re + 2e3 / (w * w), im * (1.0 + 1e-3 * w)))
                .collect()
        };
        let stack = GridStack {
            incident: vec![n0; n],
            substrate: along(1.5, 1e-6),
            layers: layers
                .iter()
                .map(|&(re, im, d)| GridLayer {
                    index: along(re, im),
                    thickness_nm: d,
                })
                .collect(),
        };
        (wavelengths, angles, stack)
    }

    fn cases() -> Vec<(&'static str, Case)> {
        let air = Complex64::new(1.0, 0.0);
        let quarter: Vec<(f64, f64, f64)> = (0..12)
            .map(|i| {
                if i % 2 == 0 {
                    (2.3, 0.0, 60.0)
                } else {
                    (1.45, 0.0, 95.0)
                }
            })
            .collect();
        vec![
            (
                "dielectric stack, normal incidence",
                grid(9, vec![0.0], air, &quarter),
            ),
            (
                "an angle per wavelength, a metal layer",
                grid(
                    9,
                    (0..9).map(|i| 10.0 * i as f64).collect(),
                    air,
                    &[(2.1, 0.0, 80.0), (0.2, 3.0, 25.0), (1.4, 1e-4, 110.0)],
                ),
            ),
            (
                "absorbing incident medium",
                grid(
                    7,
                    vec![40.0],
                    Complex64::new(1.5, 0.01),
                    &[(2.0, 0.0, 70.0), (1.38, 0.0, 99.0)],
                ),
            ),
            (
                "evanescent layers past the critical angle",
                grid(
                    8,
                    vec![65.0],
                    Complex64::new(2.0, 0.0),
                    &[(1.0, 0.0, 300.0), (2.2, 0.0, 50.0), (1.1, 0.0, 900.0)],
                ),
            ),
            (
                "thick absorbing layers, held back and rescaled",
                grid(6, vec![20.0], air, &[(2.0, 1.0, 5000.0); 6]),
            ),
            (
                "absent layers",
                grid(
                    5,
                    vec![0.0],
                    air,
                    &[
                        (2.0, 0.0, 0.0),
                        (1.5, 0.0, 120.0),
                        (2.4, 0.0, f64::NAN),
                        (1.6, 0.0, -3.0),
                    ],
                ),
            ),
        ]
    }

    #[test]
    fn every_lane_is_its_point_call_bit_for_bit() {
        for (name, (wavelengths, angles, stack)) in cases() {
            for start in 0..wavelengths.len() {
                let chunk = Chunk {
                    wavelengths_nm: &wavelengths,
                    angles_deg: &angles,
                    stack: &stack,
                    start,
                };
                let left = wavelengths.len() - start;
                let mut widths: Vec<(usize, Option<Pairs>)> = Vec::new();
                #[cfg(target_arch = "x86_64")]
                {
                    if left >= sse2::W {
                        // SAFETY: SSE2 is part of every x86_64 processor.
                        widths.push((sse2::W, unsafe { sse2::chunk(&chunk) }.map(Vec::from)));
                    }
                    if left >= avx2::W && std::arch::is_x86_feature_detected!("avx2") {
                        // SAFETY: the processor has AVX2, checked above.
                        widths.push((avx2::W, unsafe { avx2::chunk(&chunk) }.map(Vec::from)));
                    }
                }
                for (width, got) in widths {
                    let got =
                        got.unwrap_or_else(|| panic!("{name}: no lane is at a critical angle"));
                    for (l, (s, p)) in got.iter().enumerate() {
                        let i = start + l;
                        assert_eq!(
                            bits(s),
                            bits(&point(&chunk, i, Polarization::S)),
                            "{name}, width {width}, s at {i}"
                        );
                        assert_eq!(
                            bits(p),
                            bits(&point(&chunk, i, Polarization::P)),
                            "{name}, width {width}, p at {i}"
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn a_grid_of_any_length_is_its_point_calls() {
        for (name, (wavelengths, angles, stack)) in cases() {
            for n in 1..=wavelengths.len() {
                let angles: Vec<f64> = if angles.len() > 1 {
                    angles[..n].to_vec()
                } else {
                    angles.clone()
                };
                let cut = GridStack {
                    incident: stack.incident[..n].to_vec(),
                    substrate: stack.substrate[..n].to_vec(),
                    layers: stack
                        .layers
                        .iter()
                        .map(|l| GridLayer {
                            index: l.index[..n].to_vec(),
                            thickness_nm: l.thickness_nm,
                        })
                        .collect(),
                };
                let got = spectrum(&wavelengths[..n], &angles, &cut).unwrap();
                let chunk = Chunk {
                    wavelengths_nm: &wavelengths[..n],
                    angles_deg: &angles,
                    stack: &cut,
                    start: 0,
                };
                for i in 0..n {
                    for (pol, side) in [(Polarization::S, &got.s), (Polarization::P, &got.p)] {
                        let want = point(&chunk, i, pol).rta;
                        assert_eq!(
                            side.reflectance[i].to_bits(),
                            want.reflectance.to_bits(),
                            "{name}, {n} wavelengths, R at {i}"
                        );
                        assert_eq!(
                            side.transmittance[i].to_bits(),
                            want.transmittance.to_bits(),
                            "{name}, {n} wavelengths, T at {i}"
                        );
                        assert_eq!(
                            side.absorptance[i].to_bits(),
                            want.absorptance.to_bits(),
                            "{name}, {n} wavelengths, A at {i}"
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn the_thick_case_reaches_the_held_back_and_rescaled_products() {
        let (wavelengths, angles, stack) = cases().swap_remove(4).1;
        let chunk = Chunk {
            wavelengths_nm: &wavelengths,
            angles_deg: &angles,
            stack: &stack,
            start: 0,
        };
        let c = point(&chunk, 0, Polarization::S);
        assert!(c.transmission_log_scale > 0.0, "a layer is held back");
        let mut product = Product::new();
        let a = Incidence::new(angles[0]);
        for layer in &stack.layers {
            let cos = snell_cos_theta(stack.incident[0], a, layer.index[0]);
            let (m, excess) = crate::layer::layer_matrix(
                layer.index[0],
                layer.thickness_nm,
                wavelengths[0],
                cos,
                Polarization::S,
            );
            product.m = product.m.mul(m);
            let rescale = crate::arith::rescale(&mut product.m);
            product.add_scales(excess, rescale);
        }
        assert!(product.rescaled > 0.0, "the product is rescaled");
    }
}
