---
title: Antireflection Limit
description: Estimate how the mean reflectance of a broadband antireflection coating varies with optical thickness. Compare the Amotchkina and Willey models in TFStudio.
ribbonIcon: antireflection-limit
---

How much lower could the average reflectance go if you made a broadband antireflection coating thicker? **Analysis → Miscellaneous → Antireflection Limit** plots two empirical estimates for one coated face at normal incidence. Choose a wavelength band and a pair of coating materials with constant, real refractive indices. You can compare the estimates before opening a design.

<!-- shot: antireflection-limit | 400–1200 nm, ten clusters, n0=1, ns=1.52, nL=1.45, nH=2.35, b=3 -->
![Amotchkina and Willey estimates of mean reflectance against total optical thickness from 400 to 1200 nm.](/screenshots/antireflection-limit.png)

## Computed quantities

The horizontal axis is the **total coating optical thickness** $\sum_i n_i d_i$ in nm. Each row represents one more **cluster**, a group of layers in the empirical model. The vertical axis gives **reflectance averaged over the wavelength band**, in percent.

- **Amotchkina** approaches the dotted line $R_\infty$, the estimated thick-coating limit for the selected indices and band.
- **Willey** continues to decrease with thickness. An asterisk in **Results** marks a value outside the fitted range. The CSV keeps the numeric estimate and its extrapolation flag in separate columns.
- **Front coating** marks the calculated band average of an open design when it uses both selected film indices and its films, incident medium and substrate match the constant, lossless indices throughout the band. The calculation considers only the front face on a semi-infinite substrate.

## Controls and settings

Set the **λ** range in nm. The upper wavelength must be at least 1.4 times the lower wavelength. In **Settings**, enter the incident and substrate indices $n_0$ and $n_s$, then the low and high film indices $n_L$ and $n_H$, with $n_H>n_L>n_0$.

**Clusters** sets how far the curves extend. **Calibration b** sets the ratio of the first Amotchkina estimate to $R_\infty$. The default is 3. Enter **Target reflectance (%)** to draw a horizontal guide at your specification. **Results** lists both estimates at each cluster thickness and can be copied or saved as CSV. Scripts can request the same values through the [API Reference](/automation/api-reference/#standalone-optical-analyses).

## Reading the curves

For the 400–1200 nm band shown above, take $n_0=1$, $n_s=1.52$, $n_L=1.45$, $n_H=2.35$ and $b=3$. The Amotchkina asymptote is **0.5095%**.

| Clusters | Optical thickness (nm) | Amotchkina (%) | Willey (%) |
| ---: | ---: | ---: | ---: |
| 1 | 691.3 | 1.5286 | 1.1762* |
| 2 | 1382.7 | 0.8825 | 0.9488 |
| 10 | 6913.3 | 0.5687 | 0.5761* |

Doubling the first cluster brings both estimates below 1%. By ten clusters the Amotchkina estimate is already close to its asymptote. These are fits to optimized designs. An individual coating can fall on either side of a curve.

## Theory

For $m$ clusters of optical thickness $D_c$, the model places each point at $D_m=mD_c$. The longest wavelength and the film index contrast set the thickness of a cluster. The Amotchkina finite-thickness estimate is then

$$
D_c=\lambda_{\max}\left[\frac12+\frac1\pi\arcsin\!\left(\frac{n_H-n_L}{n_H+n_L}\right)\right],
\qquad \bar R_A(m)=R_\infty\, b^{1/m}.
$$

Willey's fit gives mean reflectance in percent using the wavelength ratio $B=\lambda_{\max}/\lambda_{\min}$, relative low index $L=n_L/n_0$, index difference $\Delta=(n_H-n_L)/n_0$ and optical thickness in waves $t=D_m/\sqrt{\lambda_{\min}\lambda_{\max}}$.

$$
\bar R_W(m)=4.378\,\frac{(e^{B-1.4}-1)(L-1)^{3.5}}{\Delta\,t^{0.31}}.
$$

The fit was calibrated in air for $1.4\le B\le5$, $1.1\le L\le2.2$, $0.4\le\Delta\le2.8$ and $1\le t\le9$. In the example, the first point falls below one wave and the tenth exceeds nine. An incident medium other than air also counts as extrapolation.

## References

- T. V. Amotchkina, “Computational experiments on the design of antireflection coatings and an empirical expression for the minimum residual reflectance,” *Numerical Methods and Programming* **9**, 90–92 (2008). [Paper](https://www.mathnet.ru/eng/vmp422)
- A. V. Tikhonravov et al., “Estimation of the average residual reflectance of broadband antireflection coatings,” *Applied Optics* **47**, C124–C130 (2008). [doi:10.1364/AO.47.00C124](https://doi.org/10.1364/AO.47.00C124)
- R. R. Willey, *Practical Design and Production of Optical Thin Films*, 2nd ed., pp. 93–94, Eq. 2.1 (2002). [Publisher](https://www.routledge.com/Practical-Design-and-Production-of-Optical-Thin-Films/Willey/p/book/9780429222559)
