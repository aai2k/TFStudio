---
title: Batch Measurements
description: Determine n, k and thickness of a single film at each measured position from T and R or Ψ and Δ, then map the thickness across the substrate.
ribbonIcon: batch-measurements
---

Batch Measurements fits the **refractive index $n(\lambda)$, extinction coefficient $k(\lambda)$ and thickness $d$ of a single film** on a known substrate. It runs [n,k Characterization](/data-exchange/nk-characterization/) independently at each position, using the T and R spectra or the $\Psi$ and $\Delta$ measured there.

The worksheet below contains synthetic T and R spectra for nine Ta₂O₅ witnesses. **Fit all** characterizes the film on each witness. **Surface map** shows how the fitted thickness varies across the plate.

<!-- shot: batch-measurements | Position worksheet with measured T/R curves, substrate layout, and the selected spectrum -->
![Nine Ta₂O₅ witness positions with the center position P05 selected and its T and R spectra below the worksheet](/screenshots/batch-measurements.png)

## Computed quantities

Each position has its own dispersion model for $n$ and $k$ and its own physical thickness in nm. The batch table lists thickness and residuals. See [Inspecting n and k](#inspecting-n-and-k) for the optical constants.

| View | Shows |
|---|---|
| **Positions** | The selected position and its measured spectrum. If the row has both kinds of measurement, switch between **T / R** and **Ψ / Δ** above the plot. |
| **Fit results** | Fitted thickness $d$ and the RMS difference between calculated and measured spectra for each channel. T and R are in percentage points (pp), $\Psi$ and $\Delta$ in degrees. **Details** explains a skipped or failed fit. |
| **Surface map** | Fitted thickness in nm, or T, R, $\Psi$ or $\Delta$ at one wavelength. T and R are in percent, $\Psi$ and $\Delta$ in degrees. For a fitted surface, **RMS residual** measures the difference between the surface and the sample values in the plotted units. |

## Controls and settings

### Assigning measured curves

Open **Production → Measured data → Batch** with a design selected. **Measured data…** opens [Measured Spectra](/data-exchange/measured-spectra/) for T and R or [Measured Ellipsometry](/data-exchange/measured-ellipsometry/) for $\Psi$ and $\Delta$. If you select several files, check the columns and measurement conditions, add the curves to the design, then use **Next file** for the next measurement.

Use **Add position** once for each spot. Click a T, R, $\Psi$ or $\Delta$ cell to pick a curve from the design. T and R from separate files go in the same row if they were measured at the same spot. Editing a curve changes it wherever it is assigned. **Remove position** leaves the curves in the design.

### Fitting n, k and thickness

Measure from the coated side. Keep at least eight points on each curve after trimming. Paired curves need a common wavelength range.

- **T / R** accepts T, R or both and includes the bare rear face of the substrate. Use both curves when available. With only one, the solver holds $k$ fixed when solving for $n$ at each wavelength.
- **Ψ / Δ** needs both curves at the same oblique angle, with the rear reflection excluded. Supply $\Delta$ in degrees.

In **Settings**, choose the substrate material and enter **Substrate d** in mm. For **Index model**, start with **Cauchy** for a transparent dielectric, **Sellmeier** for stronger dispersion or **Drude-Lorentz (metal)** for a metal. **Starting d** is an estimate of the film thickness in nm. It sets the search range when T has no usable interference fringes.

**Fit position** runs the selected row. **Fit all** uses the same settings for every row, including those without coordinates. A row with both T/R and $\Psi$/$\Delta$ gives two independent fits. **Cancel** keeps completed fits.

The design file stores the worksheet and settings. Fit results stay available while the design is open. After changing a curve's data or the fit settings, rerun the affected fits.

### Inspecting n and k

To plot $n(\lambda)$ and $k(\lambda)$ for one position, open **n,k Characterization** and select that row's curves. Use the same substrate, index model and starting thickness. Set **Film** to **Solve** and click **Extract**. Check **Fit** and **Residual** before using **Save as material**.

For the whole batch, the [fitBatchMeasurements API call](/automation/api-reference/#batch-measurements-and-nk-characterization) returns the fitted dispersion model, thickness and residuals for each successful fit.

### Placing the measurements

In **Settings**, set the width and height of a rectangle or the diameter of a circle. The origin is at the center of the coated face, with $+x$ to the right and $+y$ up. Switch the column heading from **Cartesian** to **Polar** to enter radius in mm and angle in degrees counterclockwise from $+x$.

- Type the coordinates in the row, or click **Place on map** and then the spot on the substrate. Drag a marker to move it. **Clear location** keeps the row and its curves.
- **Arrange…** lays out the unplaced rows or all rows in worksheet order on a grid or a ring. Choose **Serpentine** if the instrument reversed direction on alternate rows. Check the coordinates before **Apply**.
- Scroll to zoom, drag empty space to pan and use **Fit view** to reset both. Dragging the outline changes the substrate dimensions about the center.

### Surface map

Only rows with coordinates appear on the map. Under **Quantity**, choose T, R, $\Psi$ or $\Delta$ and set **Wavelength**. Curves taken at different angles, polarizations, faces or $\Delta$ conventions are listed separately. A curve contributes only within its trimmed range.

For **Film thickness**, choose **T / R** or **Ψ / Δ**. The map leaves out rows marked **Thickness unresolved**.

The **2D heatmap** and **3D surface** show the same values. Switch **Contours** and **Points** on or off independently. Drag the 3D surface or use the arrow keys to rotate it. Double-click to reset the view.

<!-- shot: batch-measurements-surface | Rotatable 3D thickness surface with measured points, contours, and the fitted quadratic equation -->
![Quadratic thickness surface fitted to the nine synthetic Ta₂O₅ witnesses, with the thickest region near the center](/screenshots/batch-measurements-surface.png)

In this example, **Film thickness · T / R** and **Quadratic** give a thickness of 254 nm at the center. Read it directly from the constant term of the equation, since $x$ and $y$ are both zero at P05.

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
