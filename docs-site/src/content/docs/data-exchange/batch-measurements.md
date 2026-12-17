---
title: Batch Measurements
description: Map film thickness across a substrate from measured T/R or Ψ/Δ spectra. Inspect the fitted n and k at each position or map them at a chosen wavelength.
ribbonIcon: batch-measurements
---

Use Batch Measurements to **map film thickness across a substrate**. Measure a single film at several spots on the part, or place witness samples at known positions in the coater. When adjusting a uniformity mask, compare the same positions before and after the change to see where the film is still too thick or too thin.

Assign the coordinates and spectra for each position, click **Fit all**, then open **Surface map**. **Film thickness** is selected by default.

The map below uses simulated T and R spectra from nine Ta₂O₅ witnesses. The film is about 254 nm thick at the center and 246 nm at the thinnest corner. The dots mark the witness positions. The colored surface is a quadratic fit.

<!-- shot: batch-measurements-surface | Rotatable 3D thickness surface with measured points, contours, and the fitted quadratic equation -->
![Quadratic thickness surface fitted to the nine synthetic Ta₂O₅ witnesses, with the thickest region near the center](/screenshots/batch-measurements-surface.png)

## Computed quantities

For one film on a known substrate, the fit gives the physical thickness $d$, refractive index $n(\lambda)$ and extinction coefficient $k(\lambda)$ at each position.

| View | Shows |
|---|---|
| **Positions** | The selected position and its measured spectrum or fitted $n$ and $k$ curves. If the row has both kinds of measurement, switch between **T / R** and **Ψ / Δ** above the plot. |
| **Fit results** | Thickness in nm, $n$ and $k$ at the selected wavelength, and the RMS difference between calculated and measured spectra for each channel. T and R are in percentage points (pp), $\Psi$ and $\Delta$ in degrees. **Details** explains a skipped or failed fit. |
| **Surface map** | Film thickness in nm by default. At a chosen wavelength you can also map $n$, $k$, T or R (%), or $\Psi$ or $\Delta$ (°). For a fitted surface, **RMS residual** measures the difference between the surface and the sample values in the plotted units. |

## Controls and settings

### Assigning measured curves

Open **Production → Measured data → Batch** with a design selected. **Measured data…** opens [Measured Spectra](/data-exchange/measured-spectra/) for T and R or [Measured Ellipsometry](/data-exchange/measured-ellipsometry/) for $\Psi$ and $\Delta$. If you select several files, check the columns and measurement conditions, add the curves to the design, then use **Next file** for the next measurement.

Use **Add position** once for each spot. Click a T, R, $\Psi$ or $\Delta$ cell to pick a curve from the design. T and R from separate files go in the same row if they were measured at the same spot. Editing a curve changes it wherever it is assigned. **Remove position** leaves the curves in the design.

Each row below holds the T and R spectra of one witness. Selecting P05 shows the spectra measured at the center.

<!-- shot: batch-measurements | Position worksheet with measured T/R curves, substrate layout, and the selected spectrum -->
![Nine Ta₂O₅ witness positions with the center position P05 selected and its T and R spectra below the worksheet](/screenshots/batch-measurements.png)

### Fitting film thickness

Measure from the coated side. Keep at least eight points on each curve after trimming. Paired curves need a common wavelength range.

- **T / R** accepts T, R or both and includes the bare rear face of the substrate. Use both curves when available. With only one, the solver holds $k$ fixed when solving for $n$ at each wavelength.
- **Ψ / Δ** needs both curves at the same oblique angle, with the rear reflection excluded. Supply $\Delta$ in degrees.

In **Settings**, choose the substrate material and enter **Substrate d** in mm. For **Index model**, start with **Cauchy** for a transparent dielectric, **Sellmeier** for stronger dispersion or **Drude-Lorentz (metal)** for a metal. **Starting d** is an estimate of the film thickness in nm. It sets the search range when T has no usable interference fringes.

**Fit position** runs [n,k Characterization](/data-exchange/nk-characterization/) on the selected row. **Fit all** uses the same settings for every row, including those without coordinates. A row with both T/R and $\Psi$/$\Delta$ gives two independent fits. **Cancel** keeps completed fits.

The design file stores the worksheet and settings. Fit results stay available while the design is open. After changing a curve's data or the fit settings, rerun the affected fits.

### Placing the measurements

In **Settings**, set the width and height of a rectangle or the diameter of a circle. The origin is at the center of the coated face, with $+x$ to the right and $+y$ up. Switch the column heading from **Cartesian** to **Polar** to enter radius in mm and angle in degrees counterclockwise from $+x$.

- Type the coordinates in the row, or click **Place on map** and then the spot on the substrate. Drag a marker to move it. **Clear location** keeps the row and its curves.
- **Arrange…** lays out the unplaced rows or all rows in worksheet order on a grid or a ring. Choose **Serpentine** if the instrument reversed direction on alternate rows. Check the coordinates before **Apply**.
- Scroll to zoom, drag empty space to pan and use **Fit view** to reset both. Dragging the outline changes the substrate dimensions about the center.

### Surface map

Only rows with coordinates appear on the map. Choose **Quantity** and, for a fitted result, the **T / R** or **Ψ / Δ** fit.

- **Film thickness** uses the fitted thickness at each position. Rows marked **Thickness unresolved** are left out.
- **n** and **k** use the fitted model at **Wavelength** in nm. Only fits covering that wavelength contribute. An opaque film can still give $n$ and $k$ when its thickness is unresolved.
- **T**, **R**, **Ψ** and **Δ** use measured curves at **Wavelength** within their trimmed range. Curves taken at different angles, polarizations, faces or $\Delta$ conventions are listed separately.

The **2D heatmap** and **3D surface** show the same values. Switch **Contours** and **Points** on or off independently. Drag the 3D surface or use the arrow keys to rotate it. Double-click to reset the view.

In the example at the top of the page, the constant term of the **Quadratic** surface gives the thickness at P05, where $x$ and $y$ are both zero. Check the individual thicknesses and spectral residuals in **Fit results** before adjusting the mask. A single poor fit can pull the surface toward it.

### Inspecting n and k

Select a fitted row in **Positions** and click **n and k** above the spectrum. The plot shows the fitted model over its wavelength range, with $n$ on the left axis and $k$ on the right. **Spectrum** returns to the measured curves.

Set **λ** in **Fit results** to read $n$ and $k$ for every position at that wavelength. It starts at the design's reference wavelength. Changing it also updates the wavelength for the maps and leaves the fits intact. Outside a fit's range the cells are blank and **Details** gives the range. A zero in the $k$ column means the fitted model gives zero extinction.

<!-- shot: batch-measurements-constants | Center witness P05 with the fitted n and k curves and all nine fits at 650 nm -->
![Fitted n and k curves for P05 and the results table with thickness, n and k at 650 nm and spectral residuals](/screenshots/batch-measurements-constants.png)

Check the color scale when comparing maps. All nine simulated witnesses use the same material. Only thickness varies. At 650 nm the fitted $n$ differs by about 0.000004 between P01 and P05. The map can show that small fitting error across its full color scale.

The [fitBatchMeasurements API call](/automation/api-reference/#batch-measurements-and-nk-characterization) returns the fitted dispersion model, thickness and residuals for each successful fit.

## Theory

### Single-film fit

At each position TFStudio varies the film thickness and the parameters of the dispersion model together to minimize the sum of squared differences between the calculated and measured spectra. A change in either $n$ or $d$ can shift the interference fringes. Fitting the full spectra uses the heights of the maxima and minima as well as their wavelengths to separate the two. Where the measurement cannot resolve absorption, the model can give $k = 0$.

### Mapping the results

A measured map reads each curve at the chosen wavelength, interpolating linearly between adjacent points. For $\Delta$ it takes the shorter arc. If neighboring positions read 359° and 1°, set **Δ branch center** to 0° so they plot as −1° and 1°. The span on the chosen branch must be less than 180°.

Repeated measurements at the same coordinates are averaged. A map needs at least three noncollinear positions with data. It stops at their convex hull, the smallest convex polygon enclosing them.

| Method | Value at $(x,y)$, with distances in mm |
|---|---|
| **Inverse distance (p = 2)** | The sample value at each position. Elsewhere, a weighted mean with weights proportional to the inverse square of the distance to each position. |
| **Plane** | $a + bx + cy$ for a constant slope across the part. |
| **Radial paraboloid** | $a + b(x^2 + y^2)$ for a variation with distance from the center. A single ring cannot determine the curvature. Add a point at the center or on another radius. |
| **Quadratic** | $a + bx + cy + dx^2 + exy + fy^2$ for different curvatures along two axes. At least six positions must determine the six coefficients independently. |

The three equations are fitted by least squares with equal weight per distinct position. When the positions determine the equation exactly, even a zero RMS gives no independent check on the shape between them.

## References

- H. A. Macleod, *Thin-Film Optical Filters*, 5th ed., Section 14.2, pp. 544–560, “Measurement of the Optical Properties”.
