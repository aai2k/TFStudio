//! In-place radix-2 complex fast Fourier transform.
//!
//! Iterative decimation in time: a bit-reversal permutation followed by log2(N) butterfly
//! passes. Cooley and Tukey, Math. Comp. 19, 297-301 (1965); the butterflies are those of
//! Press et al., Numerical Recipes, 3rd ed., section 12.2, taken a block at a time so a
//! large transform reads its arrays in order.
//!
//! The transform computed is `X[k] = sum_m x[m] exp(sign 2 pi i k m / N)` for `k = 0 ..
//! N-1`, with no normalization in either direction. `sign` is -1 or +1. N must be a power of
//! two. The real and imaginary parts are held in two slices and overwritten.

use std::f64::consts::PI;

fn bit_reverse(re: &mut [f64], im: &mut [f64]) {
    let n = re.len();
    let mut j = 0;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j ^= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }
}

/// The transform of `re + i im` in place. Both slices have the same length, a power of two.
pub fn fft_in_place(re: &mut [f64], im: &mut [f64], sign: f64) {
    let n = re.len();
    assert!(
        n.is_power_of_two() && im.len() == n,
        "the length must be a power of two, equal for both parts"
    );
    bit_reverse(re, im);
    let mut cos = vec![0.0; n >> 1];
    let mut sin = vec![0.0; n >> 1];
    let mut size = 2;
    while size <= n {
        let half = size >> 1;
        let angle = sign * 2.0 * PI / size as f64;
        // The twiddle factors come from the angle directly, not by repeated
        // multiplication, which would accumulate rounding over a long transform.
        for k in 0..half {
            cos[k] = (angle * k as f64).cos();
            sin[k] = (angle * k as f64).sin();
        }
        let mut start = 0;
        while start < n {
            for k in 0..half {
                let (wr, wi) = (cos[k], sin[k]);
                let a = start + k;
                let b = a + half;
                let tr = wr * re[b] - wi * im[b];
                let ti = wr * im[b] + wi * re[b];
                re[b] = re[a] - tr;
                im[b] = im[a] - ti;
                re[a] += tr;
                im[a] += ti;
            }
            start += size;
        }
        size <<= 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_unit_impulse_transforms_to_a_flat_spectrum_and_back() {
        let mut re = vec![0.0; 16];
        let mut im = vec![0.0; 16];
        re[0] = 1.0;
        fft_in_place(&mut re, &mut im, -1.0);
        assert!(re.iter().all(|&x| (x - 1.0).abs() < 1e-15));
        assert!(im.iter().all(|&x| x.abs() < 1e-15));
        fft_in_place(&mut re, &mut im, 1.0);
        assert!((re[0] - 16.0).abs() < 1e-12);
        assert!(re[1..].iter().all(|&x| x.abs() < 1e-12));
    }

    #[test]
    fn a_tone_lands_in_its_bin_with_the_sign_given() {
        let n = 32;
        let tone = 5.0;
        let phase = |m: usize| 2.0 * PI * tone * m as f64 / n as f64;
        let mut re: Vec<f64> = (0..n).map(|m| phase(m).cos()).collect();
        let mut im: Vec<f64> = (0..n).map(|m| phase(m).sin()).collect();
        fft_in_place(&mut re, &mut im, -1.0);
        for k in 0..n {
            let want = if k == 5 { n as f64 } else { 0.0 };
            assert!(
                (re[k] - want).abs() < 1e-12 && im[k].abs() < 1e-12,
                "bin {k}"
            );
        }
    }
}
