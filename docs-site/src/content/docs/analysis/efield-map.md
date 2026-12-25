---
title: Electric Field Map
description: Find the layer carrying the strongest electric field at each wavelength. Read a standing-wave peak against the layer boundaries on a heatmap or a 3D surface.
ribbonIcon: efield-map
---

The strongest field in a mirror can move several layers deeper as the wavelength changes. Open **Analysis → E-Field Map** to see **which layer carries the peak across the band**. The white lines mark the layer boundaries.

<!-- shot: efield-map | nine alternating TiO2 and SiO2 layers on BK7, 400 to 800 nm in 5 nm steps, normal incidence, avg, 3D, Charcoal -->
![Electric field amplitude by depth and wavelength in a nine-layer dielectric mirror](/screenshots/efield-map.png)

## Computed quantities

- **Amplitude for 1 W/m²** gives the electric field in V/m for an incident irradiance of 1 W/m². This is the default.
- **Squared, % of incident** gives $100\,|E|^2/|E_\text{inc}|^2$. A value of 400% means twice the incident amplitude.
- **Squared, absolute** gives $|E|^2$ in (V/m)² for the same incident irradiance.

Depth is physical distance in nm, measured from the outer surface of the chosen coating towards the substrate. Read across the heatmap at one wavelength for the [Electric Field](/analysis/efield/) profile. Read down a column to see how the field at one depth varies with wavelength.

## Controls and settings

**Pol** selects **avg**, **s** or **p**. **Side** selects the **Front** or **Back** coating, each illuminated from its own outer medium.

Drag the **3D** surface to turn it. Switch to **Heatmap** to locate a peak between two interfaces. Both views use the same samples.

In **Settings**, set the **λ** range and **λ step**. **AOI (°)** runs from 0 to 89°. The grid includes both ends of the band, so the last wavelength interval can be shorter. Reduce the step to resolve a narrow peak. If the grid exceeds one million points, narrow the band or increase the step.

**Quantity** selects one of the three scales above. **Component** selects **Total field**, **Along the layers** or **Normal to the layers**. The normal component vanishes for s polarization and at normal incidence. **Colors** changes the color scale.

For designs with several [environments](/design/environments/), **Current** follows the Design Editor. Choose a numbered environment to keep this map on it when you switch the editor to another one.

**Results** lists depth, wavelength and field value for each sample. **Export** copies or saves the grid as CSV.

## Finding the peak in a mirror

For the mirror above, alternate 56.2 nm of TiO₂ (anatase) and 94.2 nm of SiO₂ (fused silica) on BK7. Start and end with TiO₂ for nine layers in all. Use air on the incident side, normal incidence and the total field.

From 400 to 800 nm in 5 nm steps, the map has 81 wavelengths and 541 depths. The largest of the 43,821 samples is **53.64 V/m at 455 nm**, 255.27 nm into the coating. The interfaces at 206.6 and 300.8 nm place it inside the second SiO₂ layer from the air side. At 550 nm the peak is only 57.77 nm from the surface.

## Theory

At each wavelength the program evaluates the [standing wave](/analysis/efield/#theory) with the refractive indices at that wavelength. It divides each layer into 60 equal intervals in physical depth. Adjacent layers share the point at their interface.

For **avg**, the two polarizations carry equal incident irradiance. The program averages the squared fields before taking the square root for amplitude. Let $F_s$ and $F_p$ be the ratios $|E|^2/|E_\text{inc}|^2$ for the selected component. For an incident irradiance $I$,

$$
F_\text{avg} = \frac{F_s + F_p}{2}, \qquad
|E_\text{avg}| = \sqrt{\frac{2 I F_\text{avg}}{\varepsilon_0 c\,n_0(\lambda)}} .
$$

Here $I$ is 1 W/m² and $n_0(\lambda)$ is the refractive index of the incident medium. The two absolute scales therefore account for dispersion in that medium.

## References

- H. A. Macleod, *Thin-Film Optical Filters*, 5th ed., Section 3.2.1, pp. 70–75 (Eqs. 3.6–3.7), on the field inside a multilayer and its relation to irradiance.
