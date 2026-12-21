---
title: Electric Field Map
description: Map electric field strength by depth and wavelength in a multilayer coating. Use the layer boundaries on the heatmap to locate standing-wave peaks.
ribbonIcon: efield-map
---

Open **Analysis → E-Field Map** to see how the standing wave moves through a coating as the wavelength changes. Drag the **3D** surface to turn it. Switch to **Heatmap** to read the depth of a peak against the white lines marking the layer boundaries.

![Electric field in a nine-layer dielectric mirror](/screenshots/efield-map.png)

## Reading the map

Depth starts at the outer surface of the chosen **Front** or **Back** coating and increases towards the substrate. Both views use physical depth in nm. A row at one wavelength has the same samples as [Electric Field](/analysis/efield/) at that wavelength, angle, polarization, side and environment.

Choose **s**, **p** or **avg**. For **avg**, the program averages the squared fields before converting to the displayed quantity.

## Settings

Set the wavelength range, step and angle of incidence. The last interval can be shorter so the map includes the upper wavelength. A smaller step resolves narrower features. If the grid is too large, increase the step or narrow the band.

Choose the total field or its tangential or normal component. **Amplitude** in V/m and **Squared, absolute** in (V/m)² use 1 W/m² incident irradiance and the incident medium's index at each wavelength. **Squared, % of incident** gives the squared field relative to the squared incident field.

**Results** lists depth, wavelength and field value for each sample. **Export** copies or saves the same values as CSV.
