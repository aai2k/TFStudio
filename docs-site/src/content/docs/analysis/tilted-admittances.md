---
title: Tilted Admittances
description: Plot the optical admittance of each thin-film material against wavelength in TFStudio. Set the angle of incidence to compare s and p polarization.
ribbonIcon: tilted-admittances
---

A film has one optical admittance at normal incidence. Tilt the beam and s and p see different admittances at the same interface. **Analysis → Miscellaneous → Tilted Admittances** plots both against wavelength for a chosen material. Add a second material to see how much admittance contrast the interface retains for each polarization. Catalog materials can be examined without an open design.

<!-- shot: tilted-admittances | fused silica and anatase TiO2 in air at 45 degrees, 400–700 nm in 5 nm steps, real part of ordinary admittance -->
![Ordinary s and p admittances of fused silica and anatase TiO₂ at 45° incidence from air. The two TiO₂ curves lie above those of silica.](/screenshots/tilted-admittances.png)

## Computed quantities

- **s** and **p** are the complex optical admittances in units of vacuum admittance. The display uses the $N=n-ik$ convention. **Real** and **Imaginary** select which part is plotted.
- **Results** gives one row per material and wavelength, with $\operatorname{Re}\eta_s$, $\operatorname{Im}\eta_s$, $\operatorname{Re}\eta_p$ and $\operatorname{Im}\eta_p$. Copy or save the table as CSV to get all four values and the flag for wavelengths outside the material data range.

## Controls and settings

Select the film in the material picker. **Compare materials** adds a second picker. Each polarization keeps its color across both materials. Solid lines show the first material and dashed lines the second.

In **Settings**, choose the **Incident medium** and enter the **AOI** in that medium, measured from the surface normal. The window opens at 45° and accepts angles from 0° up to grazing incidence, excluding 90°. Set **λ** and **Δλ** for the wavelength range and step in nm.

Clear **Show “no data” overlays** to hide the shaded bands and their labels. The ⚠ badge still lists the affected materials. **Save as default** remembers the choice for this window.

**Ordinary** gives the admittances used at the interface. **Modified** rescales them so that the incident medium keeps its normal-incidence value for both polarizations. **Notices** identifies wavelengths that fall outside the incident or film material data. A gap in both polarizations means an index could not be evaluated. A gap in p alone can mark the critical angle.

## Reading the curves

In the example above, the gap between the solid and dashed lines of the same color gives the admittance difference across the silica/TiO₂ interface. The p curves lie closer together than the s curves. For transparent materials, a meeting of the two p curves means zero p-polarized reflection at that interface. At normal incidence, s and p coincide for each material. To follow the admittance as successive layers are added to a coating, open the [Admittance Diagram](/analysis/admittance/).

## Theory

Optical admittance is the ratio of the tangential magnetic and electric fields. For incidence from a transparent medium of index $n_0$ at external angle $\theta_0$, the normal component of the material's optical wavevector in units of the vacuum wavenumber is $q$. Snell's law and the two ordinary admittances give

$$
q=N\cos\theta=\sqrt{N^2-(n_0\sin\theta_0)^2},\qquad
\eta_s=q,\qquad \eta_p=\frac{N^2}{q}.
$$

Here $\theta$ is the angle **inside the film material**. The square root selects the forward wave, which decays into an absorbing medium. At the critical angle for transmission into a lower-index transparent medium, $q=0$. The s admittance is zero, while the p admittance diverges and its table cell is blank. Beyond that angle a transparent material can have purely imaginary admittance.

Modified normalization divides $\eta_s$ by the incident propagation cosine and multiplies $\eta_p$ by it. For a transparent incident medium that cosine is $\cos\theta_0$. An absorbing incident medium uses its complex propagation cosine. The same factor applies to both materials for a given polarization, preserving the reflection coefficient of their interface.

## References

- H. A. Macleod, *Thin-Film Optical Filters*, 5th ed., §2.6, pp. 42–44 and §9.2, Eqs. 9.3–9.7 (tilted and modified admittances).
- TFStudio [API Reference](/automation/api-reference/#standalone-optical-analyses), including examples for JavaScript and Python.
