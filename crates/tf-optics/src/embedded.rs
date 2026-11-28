//! An absorbing substrate can carry power even when q / Re(Ns) exceeds one.
//! Evaluate such a coating at the exterior angle, then match the tangential
//! fields to the substrate's admittance. This retains the kernel's critical-angle
//! limits and opaque-layer scaling.

use crate::total::SubstratePass;
use std::f64::consts::PI;
use tmmcore::{
    Coefficients, Complex64, Jacobian, Layer, NeedleScan, Polarization, Rta, RtaDerivative, Stack,
    TmmError, coefficients, interface_admittances, thickness_jacobian,
};

pub(crate) const ZERO: RtaDerivative = RtaDerivative {
    d_reflectance: 0.0,
    d_transmittance: 0.0,
    d_absorptance: 0.0,
};

impl SubstratePass {
    pub(crate) fn angle(self) -> Option<f64> {
        if self.same_n {
            Some(self.angle_deg)
        } else if self.sine.abs() < 1.0 {
            Some(self.sine.asin() * 180.0 / PI)
        } else if self.bulk == 0.0 {
            // No power reaches either internal pass. Its angle drops out of the sum.
            Some(0.0)
        } else {
            None
        }
    }

    /// Coating powers for the incoherent sum. A surviving return beam keeps the exterior q.
    pub fn surface(
        self,
        lambda: f64,
        pol: Polarization,
        stack: &Stack<'_>,
    ) -> Result<Rta, TmmError> {
        if let Some(angle) = self.angle() {
            return Ok(coefficients(lambda, angle, pol, stack)?.rta);
        }
        Ok(Embedded::new(self, lambda, pol, stack)?.powers)
    }

    pub(crate) fn jacobian(
        self,
        lambda: f64,
        pol: Polarization,
        stack: &Stack<'_>,
    ) -> Result<Jacobian, TmmError> {
        if let Some(angle) = self.angle() {
            return thickness_jacobian(lambda, angle, pol, stack);
        }
        let pass = Embedded::new(self, lambda, pol, stack)?;
        let mut j = Jacobian {
            rta: pass.powers,
            d_reflectance: Vec::new(),
            d_transmittance: Vec::new(),
            d_absorptance: Vec::new(),
        };
        for (i, layer) in stack.layers.iter().enumerate() {
            let d = if layer.thickness_nm >= 0.0 {
                pass.site(&stack.layers[..i], &stack.layers[i..])?
                    .derivative(layer.index)
            } else {
                ZERO
            };
            j.d_reflectance.push(d.d_reflectance);
            j.d_transmittance.push(d.d_transmittance);
            j.d_absorptance.push(d.d_absorptance);
        }
        Ok(j)
    }

    pub(crate) fn needles(
        self,
        lambda: f64,
        pol: Polarization,
        stack: &Stack<'_>,
        candidates: &[Complex64],
        fractions: &[f64],
    ) -> Result<NeedleScan, TmmError> {
        if let Some(angle) = self.angle() {
            return tmmcore::kernel::needle_scan(lambda, angle, pol, stack, candidates, fractions);
        }
        let pass = Embedded::new(self, lambda, pol, stack)?;
        let at = |before: &[Layer], after: &[Layer]| -> Result<Vec<_>, TmmError> {
            let site = pass.site(before, after)?;
            Ok(candidates.iter().map(|&n| site.derivative(n)).collect())
        };
        let layers = stack.layers;
        let gaps = (0..=layers.len())
            .map(|i| at(&layers[..i], &layers[i..]))
            .collect::<Result<_, _>>()?;
        let mut intra = Vec::new();
        if !fractions.is_empty() {
            for i in 0..layers.len() {
                let mut row = Vec::with_capacity(fractions.len());
                for &fraction in fractions {
                    let mut before = layers[..=i].to_vec();
                    let mut after = layers[i..].to_vec();
                    before[i].thickness_nm *= fraction;
                    after[0].thickness_nm *= 1.0 - fraction;
                    row.push(at(&before, &after)?);
                }
                intra.push(row);
            }
        }
        Ok(NeedleScan {
            rta: pass.powers,
            gaps,
            intra,
        })
    }
}

struct Embedded {
    slab: SubstratePass,
    lambda: f64,
    pol: Polarization,
    incident: Complex64,
    exit: Complex64,
    eta_ref: Complex64,
    eta_in: Complex64,
    reflection: Complex64,
    powers: Rta,
}

impl Embedded {
    fn new(
        slab: SubstratePass,
        lambda: f64,
        pol: Polarization,
        stack: &Stack<'_>,
    ) -> Result<Self, TmmError> {
        let reference = Complex64::new(slab.incident.re, 0.0);
        let probe = coefficients(
            lambda,
            slab.angle_deg,
            pol,
            &Stack {
                incident: reference,
                ..*stack
            },
        )?;
        let eta_ref = probe.incident_admittance;
        let eta_in = interface_admittances(
            lambda,
            slab.angle_deg,
            pol,
            &Stack {
                incident: reference,
                substrate: stack.incident,
                layers: &[],
            },
        )?
        .substrate;
        // E = 1+r and H = eta_ref (1-r) at the entrance. Resolve the same fields
        // into incident and reflected waves at eta_in (Macleod, 5th ed., Eqs. 2.113-2.115, pp. 42-43).
        let e = eta_in * (1.0 + probe.reflection);
        let h = eta_ref * (1.0 - probe.reflection);
        let reflection = (e - h) / (e + h);
        let scale = 2.0 * eta_in / (e + h);
        let reflectance = reflection.norm_sqr();
        let transmittance = probe.rta.transmittance * scale.norm_sqr() * eta_ref.re / eta_in.re;
        let absorptance =
            1.0 - reflectance - transmittance + 2.0 * eta_in.im / eta_in.re * reflection.im;
        Ok(Self {
            slab,
            lambda,
            pol,
            incident: stack.incident,
            exit: stack.substrate,
            eta_ref,
            eta_in,
            reflection,
            powers: Rta {
                reflectance,
                transmittance,
                absorptance: absorptance.max(0.0),
            },
        })
    }

    fn probe(&self, end: Complex64, layers: &[Layer]) -> Result<Coefficients, TmmError> {
        coefficients(
            self.lambda,
            self.slab.angle_deg,
            self.pol,
            &Stack {
                incident: self.slab.incident.re.into(),
                substrate: end,
                layers,
            },
        )
    }

    fn site(&self, before: &[Layer], after: &[Layer]) -> Result<Insertion<'_>, TmmError> {
        let reversed: Vec<_> = before.iter().rev().copied().collect();
        let left = self.probe(self.incident, &reversed)?;
        let right = self.probe(self.exit, after)?;
        let denominator = 1.0 - left.reflection * right.reflection;
        let t = left.transmission * (-left.transmission_log_scale).exp() / denominator;
        Ok(Insertion {
            pass: self,
            right: right.reflection,
            // Reciprocity gives t_forward = (eta_in / eta_ref) t_reverse.
            dr_scale: (self.eta_in / self.eta_ref) * t * t,
            feedback: left.reflection / denominator,
        })
    }
}

struct Insertion<'a> {
    pass: &'a Embedded,
    right: Complex64,
    dr_scale: Complex64,
    feedback: Complex64,
}

impl Insertion<'_> {
    fn derivative(&self, n: Complex64) -> RtaDerivative {
        let pass = self.pass;
        let n2 = n * n;
        let q = pass.slab.incident.re * (pass.slab.angle_deg * PI / 180.0).sin();
        let z2 = (n - q) * (n + q);
        // Differentiate the layer matrix at zero thickness (Macleod, 5th ed., Eq. 2.111, p. 42).
        // These products remain finite at critical incidence.
        let (p, s) = match pass.pol {
            Polarization::S => (Complex64::ONE, z2),
            Polarization::P => (z2 / n2, n2),
        };
        let ik = Complex64::new(0.0, PI / pass.lambda);
        let u = ik * (s / pass.eta_ref - p * pass.eta_ref);
        let v = ik * (s / pass.eta_ref + p * pass.eta_ref);
        // u and v are dr/dd and dt/dd of the isolated needle. Sum its first
        // reflection and transmission with the two stacks on either side.
        let dr_right = u * (1.0 + self.right * self.right) + 2.0 * v * self.right;
        let dr = self.dr_scale * dr_right;
        let d_reflectance = 2.0 * (pass.reflection.conj() * dr).re;
        let d_transmittance =
            2.0 * pass.powers.transmittance * (v + u * self.right + self.feedback * dr_right).re;
        RtaDerivative {
            d_reflectance,
            d_transmittance,
            d_absorptance: 2.0 * pass.eta_in.im / pass.eta_in.re * dr.im
                - d_reflectance
                - d_transmittance,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // An embedded return pass whose q cannot be specified as a real angle in the substrate.
    #[test]
    fn insertions_and_thickness_derivatives_follow_the_coherent_power() {
        let lambda = 550.0;
        let incident = Complex64::new(1.2, 0.35);
        let slab = SubstratePass::new(Complex64::new(1.65, 0.08), incident, 58.0, 0.00023, lambda);
        let exit = Complex64::new(1.55, 0.03);
        let host = Layer {
            index: Complex64::new(2.1, 0.02),
            thickness_nm: 72.0,
        };
        let needle = Complex64::new(1.38, 0.04);
        let stack = Stack {
            incident,
            substrate: exit,
            layers: &[host],
        };
        for pol in [Polarization::S, Polarization::P] {
            let sample = |layers: &[Layer]| {
                slab.surface(lambda, pol, &Stack { layers, ..stack })
                    .unwrap()
            };
            let jacobian = slab.jacobian(lambda, pol, &stack).unwrap();
            let step = 3e-6;
            let check = |d: RtaDerivative, plus: Rta, minus: Rta, span: f64| {
                for (got, up, down) in [
                    (d.d_reflectance, plus.reflectance, minus.reflectance),
                    (d.d_transmittance, plus.transmittance, minus.transmittance),
                    (d.d_absorptance, plus.absorptance, minus.absorptance),
                ] {
                    let want = (up - down) / span;
                    assert!((got - want).abs() < 3e-8, "{pol:?}: {got} vs {want}");
                }
            };
            check(
                RtaDerivative {
                    d_reflectance: jacobian.d_reflectance[0],
                    d_transmittance: jacobian.d_transmittance[0],
                    d_absorptance: jacobian.d_absorptance[0],
                },
                sample(&[Layer {
                    thickness_nm: host.thickness_nm + step,
                    ..host
                }]),
                sample(&[Layer {
                    thickness_nm: host.thickness_nm - step,
                    ..host
                }]),
                2.0 * step,
            );
            let scan = slab
                .needles(lambda, pol, &stack, &[needle], &[0.3])
                .unwrap();
            let base = sample(&[host]);
            let inserted = Layer {
                index: needle,
                thickness_nm: step,
            };
            check(scan.gaps[0][0], sample(&[inserted, host]), base, step);
            check(scan.gaps[1][0], sample(&[host, inserted]), base, step);
            check(
                scan.intra[0][0][0],
                sample(&[
                    Layer {
                        thickness_nm: host.thickness_nm * 0.3,
                        ..host
                    },
                    inserted,
                    Layer {
                        thickness_nm: host.thickness_nm * 0.7,
                        ..host
                    },
                ]),
                base,
                step,
            );
        }
    }
}
