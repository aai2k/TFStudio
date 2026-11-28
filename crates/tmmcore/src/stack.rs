use crate::arith::{self, Mat2, Vec2};
use crate::error::{Location, TmmError};
use crate::layer::{
    Incidence, admittance, incident_cos_theta, layer_absorptance, layer_matrix, snell_cos_theta,
    substrate_vector, transmitted_flux,
};
use num_complex::Complex64;

/// Polarization of the incident light: s is perpendicular to the plane of
/// incidence, p lies in it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Polarization {
    S,
    P,
}

/// One layer: its complex index `n + ik` and its physical thickness.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Layer {
    /// `n + ik` at the wavelength of the call, `k >= 0` for absorbing media.
    pub index: Complex64,
    /// Physical thickness in nm. A thickness that is not positive, NaN included,
    /// leaves the layer out of the stack, as in tmmcore.
    pub thickness_nm: f64,
}

/// A stack at one wavelength: incident medium, layers from the incident side
/// toward the substrate, and the substrate (the exit medium, semi-infinite).
#[derive(Clone, Copy, Debug)]
pub struct Stack<'a> {
    pub incident: Complex64,
    pub substrate: Complex64,
    pub layers: &'a [Layer],
}

/// Reflectance, transmittance and absorptance of the layers, as fractions of the
/// incident power. `absorptance` is what the layers absorb; for an absorbing
/// incident medium `reflectance + transmittance + absorptance` differs from 1 by
/// the interference of the incident and reflected waves in that medium.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rta {
    pub reflectance: f64,
    pub transmittance: f64,
    pub absorptance: f64,
}

/// The complex coefficients of a stack and the powers derived from them.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Coefficients {
    /// Amplitude reflection coefficient `r`. Its phase is `atan2(Im, Re)` in this
    /// crate's convention, the negative of Macleod's.
    pub reflection: Complex64,
    /// Amplitude transmission coefficient `t = 2 eta0 / (eta0 B + C)` into the
    /// substrate, as held. A layer past the opaque bound (see the crate docs)
    /// leaves it too large by `e^transmission_log_scale`: the true coefficient is
    /// `transmission * e^(-transmission_log_scale)`. The phase is the same for
    /// both. The log scale is 0 for every stack short of that bound.
    pub transmission: Complex64,
    pub transmission_log_scale: f64,
    /// Tilted admittance of the incident medium, `n0 cos(theta0)` for s and
    /// `n0 / cos(theta0)` for p, in units of the free-space admittance.
    pub incident_admittance: Complex64,
    pub rta: Rta,
}

pub(crate) fn check_wavelength(wavelength_nm: f64) -> Result<(), TmmError> {
    if wavelength_nm.is_finite() && wavelength_nm > 0.0 {
        Ok(())
    } else {
        Err(TmmError::InvalidWavelength(wavelength_nm))
    }
}

pub(crate) fn check_angle(angle_deg: f64) -> Result<(), TmmError> {
    if angle_deg.is_finite() {
        Ok(())
    } else {
        Err(TmmError::InvalidAngle(angle_deg))
    }
}

pub(crate) fn check_index(index: Complex64, at: Location) -> Result<(), TmmError> {
    if index.re.is_finite() && index.im.is_finite() {
        Ok(())
    } else {
        Err(TmmError::InvalidIndex(at))
    }
}

pub(crate) fn check_thickness(thickness_nm: f64, layer: usize) -> Result<(), TmmError> {
    if thickness_nm == f64::INFINITY {
        Err(TmmError::InvalidThickness(layer))
    } else {
        Ok(())
    }
}

/// r, t and the powers of `stack` at one wavelength, angle of incidence and
/// polarization.
///
/// The wavelength is in nm and the angle in degrees from the normal. The
/// incident medium's real index sets the transverse invariant `Re(n0) sin(theta0)`
/// every medium's angle follows from. Layers with no positive thickness are left
/// out.
pub fn coefficients(
    wavelength_nm: f64,
    angle_deg: f64,
    polarization: Polarization,
    stack: &Stack<'_>,
) -> Result<Coefficients, TmmError> {
    check_wavelength(wavelength_nm)?;
    check_angle(angle_deg)?;
    check_index(stack.incident, Location::Incident)?;
    check_index(stack.substrate, Location::Substrate)?;
    for (i, layer) in stack.layers.iter().enumerate() {
        check_index(layer.index, Location::Layer(i))?;
        check_thickness(layer.thickness_nm, i)?;
    }
    let layers = stack.layers.iter().map(|l| (l.index, l.thickness_nm));
    Ok(solve(
        wavelength_nm,
        angle_deg,
        polarization,
        stack.incident,
        stack.substrate,
        layers,
    ))
}

/// The evaluation of one wavelength and polarization, on inputs already checked.
pub(crate) fn solve(
    wavelength_nm: f64,
    angle_deg: f64,
    pol: Polarization,
    n0: Complex64,
    ns: Complex64,
    layers: impl Iterator<Item = (Complex64, f64)>,
) -> Coefficients {
    let a = Incidence::new(angle_deg);
    let eta0 = admittance(n0, incident_cos_theta(n0, a), pol);
    let substrate = substrate_vector(ns, snell_cos_theta(n0, a, ns), pol);

    let mut product = Product::new();
    for (n, d) in layers {
        // Not positive, NaN included: the layer is absent.
        if d.is_nan() || d <= 0.0 {
            continue;
        }
        let cos_j = snell_cos_theta(n0, a, n);
        let (mj, excess) = layer_matrix(n, d, wavelength_nm, cos_j, pol);
        product.m = product.m.mul(mj);
        let rescale = arith::rescale(&mut product.m);
        product.add_scales(excess, rescale);
    }
    finish(&product, eta0, substrate)
}

/// The running product of the layer matrices and everything it was divided by, to restore it
/// for t: the factors held back inside layer matrices and the rescalings of the product.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Product {
    pub m: Mat2,
    pub log_scale: f64,
    pub rescaled: f64,
    pub held_back: f64,
}

impl Product {
    pub fn new() -> Product {
        Product {
            m: Mat2::IDENTITY,
            log_scale: 0.0,
            rescaled: 0.0,
            held_back: 0.0,
        }
    }

    /// Takes in the log of the factor a layer matrix was held short by and the log of the
    /// rescaling of the product after it.
    pub fn add_scales(&mut self, excess: f64, rescale: f64) {
        self.log_scale += excess + rescale;
        self.rescaled += rescale;
        self.held_back += excess;
    }
}

/// r, t and the powers from the product of the layers, the incident medium's tilted admittance
/// and the substrate's vector.
pub(crate) fn finish(product: &Product, eta0: Complex64, substrate: Vec2) -> Coefficients {
    let Product {
        m,
        log_scale,
        rescaled,
        held_back,
    } = *product;
    // [B, C] = M [1, eta_s]
    let bc = m.apply(substrate);
    let eta0_b = eta0 * bc.x;
    let denominator = eta0_b + bc.y;
    let r = arith::div(eta0_b - bc.y, denominator);
    let t = arith::div(Complex64::new(2.0, 0.0) * eta0, denominator) * substrate.x;

    let reflectance = r.norm_sqr();
    let mut transmittance =
        transmitted_flux(substrate) / eta0.re * t.norm_sqr() * (-2.0 * log_scale).exp();
    if transmittance < 0.0 {
        transmittance = 0.0;
    }
    let mut absorptance = layer_absorptance(reflectance, transmittance, eta0, r);
    if absorptance < 0.0 {
        absorptance = 0.0;
    }

    let transmission = if rescaled > 0.0 {
        t * (-rescaled).exp()
    } else {
        t
    };
    Coefficients {
        reflection: r,
        transmission,
        transmission_log_scale: held_back,
        incident_admittance: eta0,
        rta: Rta {
            reflectance,
            transmittance,
            absorptance,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f64::consts::PI;

    /// From glass of index 2 into a medium of index 1 the critical angle is 30
    /// degrees. The doubles near 30 whose sine is exactly 1/2 put cos(theta) at
    /// exactly zero in the medium of index 1; they are searched for rather than
    /// assumed, and the doubles either side of them give cos(theta) tiny but
    /// not zero.
    const DENSE: Complex64 = Complex64::new(2.0, 0.0);
    const RARE: Complex64 = Complex64::new(1.0, 0.0);
    /// One unit in the last place of doubles near 30.
    const ULP: f64 = 1.0 / (1_u64 << 48) as f64;

    fn cos_in_rare(angle_deg: f64) -> Complex64 {
        snell_cos_theta(DENSE, Incidence::new(angle_deg), RARE)
    }

    /// `(below, critical, above)`: the exact critical angle and the doubles beside it.
    fn critical_angles() -> (f64, f64, f64) {
        let zeros: Vec<f64> = (0..=2000)
            .map(|i| 30.0 + (i as f64 - 1000.0) * ULP)
            .filter(|&a| cos_in_rare(a) == Complex64::new(0.0, 0.0))
            .collect();
        assert!(
            !zeros.is_empty(),
            "no double near 30 degrees puts cos(theta) at zero"
        );
        let (first, last) = (zeros[0], zeros[zeros.len() - 1]);
        assert!(
            cos_in_rare(first - ULP).re > 0.0,
            "below the critical angle the wave propagates"
        );
        assert!(
            cos_in_rare(last + ULP).im > 0.0,
            "above it the wave is evanescent"
        );
        (first - ULP, first, last + ULP)
    }

    fn rta_of(angle_deg: f64, pol: Polarization, substrate: Complex64, layers: &[Layer]) -> Rta {
        let stack = Stack {
            incident: DENSE,
            substrate,
            layers,
        };
        coefficients(550.0, angle_deg, pol, &stack).unwrap().rta
    }

    #[test]
    fn a_layer_at_its_critical_angle_is_the_limit_of_the_layer_matrix() {
        // In a layer of the rarer medium between two dense ones the matrix at
        // cos(theta) = 0 is I + d G. With x = (2 pi / lambda) d and eta the
        // admittance of the dense media,
        //   s: r = -i x eta / (2 - i x eta),    eta = 2 cos(theta0)
        //   p: r =  i x n^2 / (2 eta - i x n^2), eta = 2 / cos(theta0), n = 1
        // so R = u^2 / (v^2 + u^2) with (u, v) below, and T = 1 - R, the layer
        // being lossless.
        let (below, critical, above) = critical_angles();
        let (lambda, gap) = (550.0, 120.0);
        let x = 2.0 * PI / lambda * gap;
        let cos0 = (critical * PI / 180.0).cos();
        let layers = [Layer {
            index: RARE,
            thickness_nm: gap,
        }];
        for (pol, (u, v)) in [
            (Polarization::S, (x * 2.0 * cos0, 2.0)),
            (Polarization::P, (x, 2.0 * (2.0 / cos0))),
        ] {
            let r = u * u / (v * v + u * u);
            let got = rta_of(critical, pol, DENSE, &layers);
            assert!(
                (got.reflectance - r).abs() < 1e-15,
                "{pol:?}: R {} against {r}",
                got.reflectance
            );
            assert!((got.transmittance - (1.0 - r)).abs() < 1e-15, "{pol:?}: T");
            // The doubles either side are reached smoothly.
            for angle in [below, above] {
                let side = rta_of(angle, pol, DENSE, &layers);
                assert!(
                    (side.reflectance - got.reflectance).abs() < 1e-12,
                    "{pol:?} at {angle}: R"
                );
                assert!(
                    (side.transmittance - got.transmittance).abs() < 1e-12,
                    "{pol:?} at {angle}: T"
                );
            }
        }
    }

    #[test]
    fn a_substrate_at_its_critical_angle_reflects_everything() {
        let (_, critical, _) = critical_angles();
        let coating = [Layer {
            index: Complex64::new(1.5, 0.0),
            thickness_nm: 90.0,
        }];
        for pol in [Polarization::S, Polarization::P] {
            for layers in [&[][..], &coating[..]] {
                let got = rta_of(critical, pol, RARE, layers);
                assert!(
                    (got.reflectance - 1.0).abs() < 1e-15,
                    "{pol:?}: R {}",
                    got.reflectance
                );
                assert_eq!(got.transmittance, 0.0, "{pol:?}: T");
                assert!(
                    got.absorptance.abs() < 1e-15,
                    "{pol:?}: A {}",
                    got.absorptance
                );
            }
        }
    }

    #[test]
    fn every_result_is_finite_at_the_critical_angle() {
        let (_, critical, _) = critical_angles();
        let layers = [
            Layer {
                index: Complex64::new(1.5, 0.0),
                thickness_nm: 90.0,
            },
            Layer {
                index: RARE,
                thickness_nm: 120.0,
            },
            Layer {
                index: Complex64::new(1.5, 0.0),
                thickness_nm: 70.0,
            },
        ];
        for pol in [Polarization::S, Polarization::P] {
            let stack = Stack {
                incident: DENSE,
                substrate: DENSE,
                layers: &layers,
            };
            let c = coefficients(550.0, critical, pol, &stack).unwrap();
            assert!(
                c.reflection.is_finite() && c.transmission.is_finite(),
                "{pol:?}"
            );
            assert!(
                c.rta.reflectance.is_finite() && c.rta.transmittance.is_finite(),
                "{pol:?}"
            );
        }
    }
}
