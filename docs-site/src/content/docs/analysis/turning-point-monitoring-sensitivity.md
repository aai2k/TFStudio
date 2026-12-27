---
title: Turning-Point Monitoring Sensitivity
description: Find layers most sensitive to a signal error when deposition stops at a reflectance maximum or minimum. Compare turning points for direct optical monitoring.
ribbonIcon: turning-point-monitoring-sensitivity
---

A thickness error made near a reflectance maximum or minimum can be partly compensated when the next layer is deposited to its own turning point. **Analysis → Tolerance → Turning points** shows which endpoints need the closest control when monitoring directly on the coated part.

<!-- shot: turning-point-monitoring-sensitivity | 21-layer longwave pass filter at 600 nm, front coating, final rows visible -->
![Relative sensitivity at 600 nm for a 21-layer longwave-pass filter. Layers 19 and 20 have the two highest bars.](/screenshots/turning-point-monitoring-sensitivity.png)

## Computed quantities

- **Relative sensitivity** is the magnitude of the fractional shift in turning-point admittance per unit error in the monitor reflectance, expressed as a fraction of incident power. A larger value means a given signal error has a larger effect. The bars retain their calculated scale.
- **Thickness (QW)** counts quarter waves of optical thickness at the design reference wavelength, $4nd/\lambda_0$. An integer within $10^{-6}$ QW qualifies. The calculation uses normal incidence from air and the selected face on its substrate.
- **Status** identifies a **Weak-loss estimate** when either film at the boundary has a small extinction coefficient. If absorption exceeds the estimate range, the score is left blank. Nonintegral thickness, a flat signal and an undefined turning point also leave a gap. The last deposited layer has no following film. A calculated zero appears as 0.

## Controls and settings

Choose **Front** or **Back**. Layer 1 is nearest the substrate on either face. Change the reference wavelength in the Design Editor to evaluate another monitoring wavelength. Open **Results** to read the values and the reason for each gap. **Export** copies or saves the table as CSV.

## Reading the bars

Compare bars within the quarter-wave sequence. A high bar can occur immediately after a cavity layer, even when the cavity itself is easy to monitor. In a mixed stack, preceding layers still contribute to the interface admittance. The diagnostic estimates relative endpoint sensitivity. Use [Layer Sensitivity](/analysis/layer-sensitivity/) for changes in optical merit from individual thickness errors and [Monitor Worksheet](/simulation/monitor-worksheet/) to examine a witness-chip signal.

## Theory

For a dielectric layer of index $a$ followed in deposition order by index $b$, let $y$ be the real part of the coated surface admittance at the endpoint, in units of vacuum admittance. The two admittance circles meet there. Their real-axis intercepts give the magnitude of the turning-value sensitivity in air,

$$
S=\left|\frac{(1+y)^4(b^2-a^2)}{4y(1-a^2)(y^2-b^2)}\right|.
$$

The admittance at each interface comes from the actual stack at $\lambda_0$. The turning-value approximation describes a dielectric quarter-wave sequence. It gives a ranking for comparing monitored layers, rather than a prediction of finished-part yield.

For a **Weak-loss estimate**, TFStudio keeps the complex admittance of the deposited backing and uses the real indices of the current and following films in the dielectric formula. Each film must attenuate the returning field by at most 0.1%, evaluated over its thickness or one quarter wave, whichever is greater. At normal incidence the fractional attenuation is $1-\exp(-4\pi |k|d/\lambda_0)$. This screening limit concerns propagation loss. The sensitivity can still be ill-conditioned near an undefined turning point.

## References

- H. A. Macleod, “Turning Value Monitoring of Narrow-band All-dielectric Thin-film Optical Filters,” *Optica Acta* 19 (1972), 1–28. [DOI](https://doi.org/10.1080/713818494)
