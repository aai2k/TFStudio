---
title: Monte Carlo
description: Estimate coating yield with Monte Carlo trials. See how random errors in thickness and refractive index affect the spectrum, electric field and group delay.
ribbonIcon: error-analysis
---

Monte Carlo estimates how a coating responds to random thickness and index errors. Each trial applies one set of errors to the layers on both coatings. Use that set to see how the spectrum, electric field, or group delay moves and how often the coating still passes its specification.

<!-- shot: error-analysis | 200 trials of 1 % thickness error on the 8-layer 400-1000 nm AR, seed 1, the corridor and the yield against its specification, Errors strip folded -->
![Monte Carlo](/screenshots/error-analysis.png)

## Computed quantities

- **Theoretical** curve of the original design (solid), **mean** over the trials (dotted), and the corridor **mean ± k·σ** (shaded). **Min/max** shows the envelope of the sampled trials.
- **Yield**, on a design with a [specification](/design/specification/): the share of trials that pass every requirement, with its 95 % interval, and a red chip with the fail rate of each requirement that fails.
- **View trials…** shows per-environment yields, the requirements that failed, and each trial's $\Delta d$, $\Delta n$, and $\Delta k$. **Load thicknesses into design** applies the selected trial's thicknesses in one undo step. **Save trial as new design…** copies the design from the start of the run and applies the selected trial's thickness and index errors. The copy keeps the merit function, specification, loaded curves, and environments. Offset materials appear in the copy's local material catalog and are saved with its `.tfs` file.

A wide corridor means the design is sensitive to manufacturing error. The mean can sit off the theoretical curve where the spectrum is curved: the mean reflectance at an antireflection minimum drifts upward, because every error raises R there.

**Valid trials** counts the trials that give a value at each wavelength or layer depth. One valid trial gives a mean and min/max. The sample standard deviation and its corridor require at least two.

## Controls and settings

Use **View** in the top toolbar to change the calculation. The side selector in Monte Carlo is independent of the surface mode in the [Design Editor](/design/design-editor/).

- **T/R/A** offers **Front**, **Back**, and **Total**. Choose one spectral quantity, angle, and polarization. Settings include the spectral range, sampling, and vertical scale.
- **Electric Field** offers **Front** and **Back**. Choose polarization in the toolbar. Settings include one wavelength, angle, field quantity and component, and the depth axis and its optical reference wavelength. The spread compares equal fractional depths within each layer. The colored bands mark the nominal layers on the selected side and environment. The depth axis runs from the first surface to the last layer boundary, in the chosen units.
- **GD/GDD** offers **Front** and **Back**. Choose the quantity, reflection or transmission, and polarization in the toolbar. Settings include the wavelength range, angle, vertical scale, and reference wavelength. All trials use the same wavelength grid, refined where the original or perturbed designs develop sharp features.

At a node of a material table, the two sides can give different phase derivatives. Monte Carlo leaves the affected value blank at that wavelength. Linear interpolation can affect GD, GDD, TOD, and CDC. PCHIP preserves GD at its nodes. The standalone **Group Delay / GDD** window shows the one-sided limits.

For phase, each continuous trial segment is aligned to the nominal curve wherever they overlap. Where the nominal phase is undefined throughout a segment, the first usable trial sets the branch for the spread. An individually inspected trial uses its own unwrapped phase there, which can differ by whole turns. With a phase reference enabled, each trial is zeroed at the same sampled wavelength. If the nominal phase is undefined across the range, Monte Carlo uses the sampled wavelength nearest the requested reference.

**Run** draws errors using the current Errors settings. Switching the view, side, or environment evaluates those same trials. The **Monte Carlo** settings include **#trials** and the **corridor** width. **Stop** ends the active calculation.

**Errors** strip:

- **#trials**, 200 by default. The corridor's noise falls as $1/\sqrt{N}$.
- **seed**: empty draws afresh and **Run** fills it in, so the same seed and settings repeat the same trials. Not saved with the design.
- **Distribution**: **Gaussian** (the value is $\sigma$), **Uniform** (a hard bound $\pm B$) or **Truncated** (a bell clipped at $\pm B$). The two bounded ones relabel the fields ± and turn on the envelope.
- **σ abs / σ rel**: thickness error in nm and in % of each layer's thickness. They add.
- **σ Re(n) / σ Im(n)**: index errors. k cannot go below zero, so on a layer with $k = 0$ the $\operatorname{Im}(n)$ error only adds absorption.
- **per-material**: one index error per material instead of per layer, a material drift rather than monitoring scatter.
- **keep n·d**: ties the thickness error to the index error so the optical thickness at the reference wavelength stays constant. With thickness errors alone it cancels them.

**Environment**: on a design with more than one [environment](/design/environments/), **Current** follows the environment the Design Editor shows and a numbered one holds the window on it even while it is switched off. A trial draws one set of errors, and each environment sees its own coating with the same errors, so switching shows another environment's spread from the same trials. A trial passes when it passes in every environment it is judged in. The choice is not saved with the design.

## Theory

For layer $j$ of thickness $d_j$, each trial draws (Macleod, Section 13.7):

$$
\begin{aligned}
\Delta d_j &\sim D(\sigma_{d,j}), & \sigma_{d,j} &= \sigma_\text{abs} + \frac{\sigma_\text{rel}}{100}\, d_j \\
\Delta n_j &\sim D(\sigma_n), & \Delta k_j &\sim D(\sigma_k), \quad k + \Delta k \ge 0 \\
\text{keep } n \cdot d\text{:} \quad & d'_j = d_j \frac{n_j}{n_j + \Delta n_j} && n_j \text{ at } \lambda_0
\end{aligned}
$$

$D$ is the distribution: normal with standard deviation $\sigma$; uniform on $[-B, B]$, whose RMS is $B/\sqrt{3}$; or normal with $\sigma = B/3$ clipped at $\pm B$, whose RMS is $0.987 B/3$. Over $N$ trials $C_i(\lambda)$:

$$
\begin{aligned}
\bar C(\lambda) &= \frac{1}{N} \sum_i C_i(\lambda) \\
\sigma^2(\lambda) &= \frac{1}{N - 1} \sum_i \left(C_i(\lambda) - \bar C(\lambda)\right)^2
\end{aligned}
$$

The mean moves off the theoretical value by about $\tfrac12 C'' \sigma^2$ where $C$ has curvature $C''$ against the error, which is the upward drift at a minimum.

The yield $\hat p = \text{passes} / N$ comes with the Wilson score interval, $z = 1.96$ for 95 %:

$$
\frac{\hat p + z^2/2N \pm z \sqrt{\hat p (1 - \hat p)/N + z^2/4N^2}}{1 + z^2/N}
$$

Two runs whose intervals overlap may differ only by chance; more trials narrow the interval.

## References

- H. A. Macleod, *Thin-Film Optical Filters*, 5th ed., Section 13.7, pp. 514–524: tolerances and random errors in layer thickness.
- E. B. Wilson, "Probable inference, the law of succession, and statistical inference," *Journal of the American Statistical Association* **22**, 209-212 (1927).
