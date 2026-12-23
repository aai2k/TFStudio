---
title: Optical Evaluation
description: Plot reflectance, transmittance and absorptance spectra for s and p polarization. Compare the coating with its targets over a wavelength band.
ribbonIcon: optical-eval
---

Optical Evaluation plots **how your coating transmits, reflects and absorbs light across a wavelength range**. It is the window to check after every design change, and it draws the merit targets over the spectrum so you can see what the design is being optimized toward.

<!-- shot: optical-eval | 4-layer visible AR, R only against its 420-680 nm target band, vertical axis on Auto -->
![Optical Evaluation](/screenshots/optical-eval.png)

## Computed quantities

- **T**, **R** and **A** are transmittance, reflectance and absorptance for **s**, **p** and their average **avg**. For a transparent incident medium, $A=1-R-T$.
- Read in **%**, as a fraction **0-1**, in **dB** ($10 \cdot \log_{10}$), or for T alone as optical density **OD** ($-\log_{10} T$).
- What is computed follows the evaluation mode set in the [Design Editor](/design/design-editor/), shown as a badge under the plot: **Front** is the front coating on the substrate, **Back** the back coating, **Total** the whole part through the substrate, which is what a spectrophotometer measures for a part coated on both faces. A second badge shows when the curves are averaged over a cone of incidence.

## Controls and settings

**T / R / A** switch the curves, each with **avg**, **s** and **p**.

**Targets** shows the merit rows over the spectrum: point targets as X markers, band and ramp targets as a dotted line over a tinted zone. **Edit** draws them on the plot instead of typing them into the [Merit Function Editor](/design/merit-function-editor/): drag a line for a target, a flat one becoming a band average and a sloped one a ramp; drag a target to move it; the delete tool removes one. Ends snap to a grid and to other targets' ends. Every edit is written to the merit function at once and is one undo step.

**Settings**:

- **AOI**: one or more angles. Each angle is its own set of curves, later ones drawn lighter. Click an angle to edit it.
- **Range and step**, in the axis unit, 400–800 nm in 0.5 nm steps by default. A coarse grid can step over a narrow dip.
- **Axis unit**: nm, µm, cm⁻¹, THz or eV, for the axis, the readout, the table and the CSV. In nm and µm the points are evenly spaced in wavelength, in the others evenly in that unit, as an FTIR spectrum is in wavenumber. Moving between the two groups keeps the number of points. The calculation always runs in vacuum wavelength.
- **Y**: **Auto**, or a minimum and maximum, and the unit.
- Clear **Show “no data” overlays** to hide the shaded bands and their labels. The ⚠ badge still lists the affected materials. **Save as default** remembers the choice for this window.

If a material has a formula for $n$ and a shorter table for $k$, TFStudio holds the nearest tabulated $k$ outside the table. Within the formula range, the plot and the merit function warn only if that held value is nonzero. A held zero is an assumption about absorption beyond the table.

**Environment**: on a design with more than one [environment](/design/environments/), **Current** follows the environment the Design Editor shows, a numbered one holds the plot on it even while it is switched off, and **All** draws every environment that is on in its own color. The targets drawn are the rows scored in the environment shown, or every row under All. The choice is not saved with the design.

**Results**: the curves on screen at the same points, with the first column in the axis unit. A CSV names a column by its unit, `T_dB` or `T_OD`, so a file opened later is not read as percentages. Spectra brought in through [Measured Spectra](/data-exchange/measured-spectra/) are drawn dotted with open circles over the prediction.

## Measure a band

Right-click the plot or click the **Measure** ruler to open or close the floating readout. In the desktop app, drag its title anywhere on the desktop, including another monitor. Measure hides when you switch away from its Optical Evaluation tab or minimize its window. It stays above other apps on Windows. On Linux, the window manager decides whether to keep it on top.

Enter both band limits in the plot's current unit or drag across the plot. **Curve** lists each plotted spectrum by quantity, polarization and angle of incidence, even at a single angle. With **All** environments shown, each calculated curve also names its environment. Open the list or hover over the field to read a long curve name.

Click a level to mark its crossings. The width is the distance between the two crossings in the plot unit.

- For FWHM, choose **Peak** and **Peak fraction**. The **0.5** row gives the width at half the selected peak. For a peak of 72% T, the **T (%)** column shows 36. If the curve stays above 36% on one side, dashes mark the missing crossing and width.
- For a blocking band in transmission, choose **Notch**. With **Notch recovery**, 0.5 is halfway from the minimum to 100%.
- For crossings at exactly 50% and 10% T, choose **Absolute (%)** and enter **50, 10**. Peak searches outwards from the maximum and Notch from the minimum.

<!-- shot: optical-eval-measure | 550 nm bandpass measured from 500 to 700 nm at peak fractions 0.5 and 0.1 -->
![Floating measurement readout for a 550 nm bandpass](/screenshots/optical-eval-measure.png)

Use the readout's gear to choose fields and edit levels. The centre wavelength is always the midpoint of the two relative 0.5 crossings. Shift+right-click opens the usual webview menu.

Enable **Peaks and valleys** to inspect or copy local extrema.

- **Calculated curves** have a search step in the gear menu. The default **0.1 nm** matches FWHM and edge readings in Specification and the status monitors. If a scan needs more than a million samples, narrow the band or increase the step. Measure finds local extrema on the plotted grid and refines them with the coating model. A finer plot step can separate closer features.
- **Measured curves** appear when **Visible** is checked in [Measured Spectra](/data-exchange/measured-spectra/). Choose the trace by name. Measure uses the part of the band covered by its trimmed samples, interpolating linearly between adjacent points for the band limits and crossings. The mean is weighted by wavelength interval. The instrument sets the sample spacing.
- **MCURVE** entries appear when **Targets** is on. The number identifies the merit function row whose samples Measure uses. If a visible measurement matches the row, the two share an entry with both names. Copied rows remain separately selectable.

Hover over the plot to compare readings. When the nearest sample is at a different wavelength, the tooltip shows that wavelength beside the value.

A dash marks a missing reading. The width and centre wavelength each need both crossings inside the band. Hover over a reading for its definition.

## Decibel and density axes

dB and OD draw the axis logarithmically, which is what a blocking specification needs: a stopband at 0.1 % is a flat line on the floor of a percent axis and a clear −30 dB on a dB axis. 10 dB of loss is one unit of density.

Decibels apply to T, R and A alike, since each is a fraction of the incident flux; absorptance gains the most, a 10 ppm loss reading −50 dB. Optical density is a quantity of transmittance only, so choosing OD draws the T curves alone. These are display choices: the computed values and the targets do not change.

The gridlines follow the span on screen, and both axes stop at OD 12 (−120 dB). A curve breaks off where it reaches zero: the absorptance of a transparent stack is only the rounding left by $1 - R - T$ and is not drawn. A target at zero, such as $R = 0$, has no place on a logarithmic axis and is not drawn until you return to a linear unit.

## Theory

For one coating, $[B,C]$ is the characteristic matrix applied to the substrate field vector. The tilted admittances of the incident medium and substrate are $\eta_0$ and $\eta_m$. TFStudio uses tangential electric field amplitudes for both polarizations.

$$
\begin{aligned}
r &= \frac{\eta_0B-C}{\eta_0B+C}, \qquad t = \frac{2\eta_0}{\eta_0B+C} \\
R &= |r|^2, \qquad T = \frac{\operatorname{Re}\eta_m}{\operatorname{Re}\eta_0}|t|^2 \\
A &= 1-R-T+2\frac{\operatorname{Im}\eta_0}{\operatorname{Re}\eta_0}\operatorname{Im}r .
\end{aligned}
$$

The last term accounts for interference between the incoming and reflected waves in the incident medium. **Total** reports absorption in both coatings and the finite substrate. The substrate attenuation, whole-part power balance and a lossless example are given under [evaluation modes](/design/evaluation-modes/#theory).

$$
\begin{aligned}
T(\mathrm{dB}) &= 10 \cdot \log_{10} T \\
\mathrm{OD} &= -\log_{10} T
\end{aligned}
$$

## References

- H. A. Macleod, *Thin-Film Optical Filters*, 5th ed., Section 2.9, pp. 47–51 (Eqs. 2.123–2.126): reflectance, transmittance and absorptance of an assembly.
- H. A. Macleod, *Thin-Film Optical Filters*, 5th ed., Section 2.14, pp. 60–63: incoherent reflection at two or more surfaces.
- H. A. Macleod, *Thin-Film Optical Filters*, 5th ed., Section 8.2.1 (Eq. 8.6): transmittance in decibels; Section 5.3: optical density.
