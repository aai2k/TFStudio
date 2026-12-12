---
title: Batch Measurements
description: Assign measured curves to substrate positions, fit one film and map the results.
ribbonIcon: batch-measurements
---

<!-- shot: batch-measurements | Position worksheet with measured T/R curves, substrate layout, and the selected spectrum -->
![Position worksheet with nine Ta₂O₅ witness positions and a measured spectrum](/screenshots/batch-measurements.png)

Open **Production → Measured Data → Batch**. Use **Measured data…** to open Measured Spectra or Measured Ellipsometry. Select one or more files, configure the first file and add its curves to the design. Use **Next file** to review each remaining file.

Add rows in the **Positions** worksheet and click their T, R, Ψ or Δ cells to assign curves. Each cell references a curve from the active design. You can enter coordinates in the row, click **Place on map**, or use **Arrange…** for a grid or ring. The map shows the coated face with x pointing right and y up. Polar angles increase counterclockwise from +x.

Scroll over the substrate to zoom. Drag open space to pan, or drag an edge to resize the substrate around its center. **Fit view** resets the zoom and pan.

Open **Settings** for the substrate dimensions, material, slab thickness, index model and starting film thickness. **Fit position** runs the single-film characterization for the selected row. **Fit all** runs each row, including unplaced rows. It fits T/R and Ψ/Δ separately when both families are assigned. **Cancel** keeps the fits already completed. The read-only **Fit results** strip shows thickness, RMS residuals and the reason for a failed or skipped fit.

**Surface map** plots placed measurements at a wavelength or fitted film thickness. It offers a 2D heatmap and a rotatable 3D surface. Choose inverse-distance interpolation, a plane, a radial paraboloid or a quadratic. The plot ends at the convex hull of the samples. Equations use the worksheet's x and y in millimetres. A Δ map also needs a phase branch that keeps the measurements within an interval narrower than 180°.

The design file stores the worksheet and its settings. Fit results remain available while the design is open.

Use the [automation API](/automation/api-reference/#batch-measurements-and-nk-characterization) to assign curves, fit positions and calculate surfaces from JavaScript, Python or MCP.

<!-- shot: batch-measurements-surface | Rotatable 3D thickness surface with measured points, contours, and the fitted quadratic equation -->
![Fitted 3D thickness surface for the synthetic Ta₂O₅ witness data](/screenshots/batch-measurements-surface.png)
