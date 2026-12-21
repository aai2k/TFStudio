---
title: Refinement
description: Optimize the thicknesses of unlocked coating layers with SQP, damped least squares or another method. Track the merit function as the design changes.
ribbonIcon: refinement
---

**Refinement** moves the layer thicknesses to lower the merit function, with the method you pick. It never adds or removes layers. The layers that move are those of the surface mode set in the [Design Editor](/design/design-editor/), shown by the **Optimize** and **Eval** badges; locked layers stay put. How each method takes its steps, with a figure of each, is on [Optimization Methods](/synthesis/optimization-methods/).

<!-- shot: refinement | a finished SQP run on a multilayer design: the readout with MF, best and init, the "no further improvement" pill, the MF trend strip, and two runs in Design History -->
![Refinement](/screenshots/refinement.png)

## Computed quantities

- **MF** is the merit function of the design on screen. **OMF** beside it shows the optical merit with thickness constraints excluded.
- **Best MF** is the lowest MF the run has reached. **Initial MF** is where the run started. The **MF trend** strip plots the best merit against iteration on a log axis.
- **Iter** counts the iterations in the run, including all methods in Try all and all DLS restarts.
- The pill at the end of a run: **target reached**, **max iter**, **no further improvement**, or after Try all **best:** and the method that did best. DLS multi-start ends without one.

## Controls and settings

Run actions, solver settings, and the live readout have separate rows above the merit table. In a narrow pane, **Max iterations** and **Threads** go below **Method**.

Press **F5** anywhere in TFStudio to start Refinement. If the tab is closed or hidden, F5 opens or activates it and starts the run. With Refinement already visible, F5 works like **Run** or **Stop**. To start, there must be an active design with at least one enabled merit operand, and every enabled operand must be valid.

**Best** applies the run's lowest-merit design, including after Stop. **Reset** returns to the thicknesses from before the run, and a single undo covers the whole run.

**Method**: SQP (the default), Damped Least Squares, Conjugate Gradient, Newton, Newton-CG, Trust-region Newton, DLS multi-start, Differential Evolution, Simulated Annealing, or Try all, keep best. Your choice is remembered across designs.

**Max iterations** caps the number of steps each solver takes. For a local method like DLS, one iteration is one solver step. For Differential Evolution it is one generation of the population. For Simulated Annealing it is a batch of trial moves.

**Automatic** lets each method run until convergence or its safety ceiling. **Try all** starts with **Default limits**, which uses lower caps to compare the methods. Its **Automatic** option gives each method the same ceiling it would have on its own, four times its comparison cap. Pick a number to give all methods the same cap. Hover over the **About iteration limits** button beside the field to see the caps.

**Threads** sets the native CPU limit for a run. Local methods can calculate analytical thickness derivatives at independent wavelengths or merit rows in parallel. Differential Evolution scores candidates in parallel and DLS multi-start shares the workers across restarts. Simulated annealing visits its proposals in order. The browser uses one worker per job.

In the **DLS multi-start** group, **Restarts** and **Perturb ±%** set how many perturbed starts DLS tries and how far each thickness can move. They default to 20 and 30 %. When you choose Try all, these settings apply to its DLS multi-start run. The iteration cap applies to each restart. With three restarts and a cap of 50, DLS multi-start can add up to 150 iterations to the run.

**Seed**: for Differential Evolution, Simulated Annealing, DLS multi-start and Try all. Left empty, **Run** draws a seed and leaves it in the field, so the same seed, design and settings give the same run again; clear the field to draw afresh.

**Auto-update**: on, the other open windows follow the design while the run goes; off, they hold the design the run started from and update when it stops.

**Design History**: one row per method a run finished, under a heading for each Run press, newest first, and best first within a press. A stochastic method's row shows its seed. **Plot** shows the row's MF trend and **Restore** puts its thicknesses on the design.

The table in the middle is the merit function, the same rows as the [Merit Function Editor](/design/merit-function-editor/), and can be edited here. Each design keeps its own last run: switching designs shows that design's readout and trend, and **Best** applies that design's result.

## How a run works

When **Run** is pressed, each band row gets the number of sample wavelengths the design's fringe spacing needs, and more where the band hides a narrow feature (see [Operand Reference](/design/operands/#sampling-a-band)). A run does not start when no row is enabled or a row cannot be evaluated. It then minimizes:

$$
\begin{aligned}
\text{MF} &= \sqrt{\frac{\sum_i w_i \, (m_i / \sigma_i)^2}{W}} \qquad m_i\text{: row } i\text{'s miss, } w_i \text{ its weight, } \sigma_i \text{ its scale, } W = \textstyle\sum w_i \\
d_k &\ge 1\ \text{nm} \qquad \text{for every method; no upper limit without an MXT row} \\
\text{MNT, MXT} &\quad \text{hard limits with SQP, penalty rows with every other method} \\
\text{target reached} &\quad \text{MF} < 10^{-6} \\
\text{max iter} &\quad \text{Max iter stopped the method} \\
\text{no further improvement} &\quad \text{the method stopped on its own test (Optimization Methods)}
\end{aligned}
$$

Try all runs CG, DLS, Newton, Newton-CG, SQP, Trust-region Newton, DE, SA and DLS multi-start in order. Each method uses the same starting design. The run keeps the lowest MF. Ties between restarts and selection within a DE generation follow the original seed order.

Needle Automatic leaves the `MNT` and `MXT` rows out, so run Refinement after it to bring them back.

## References

- H. A. Macleod, *Thin-Film Optical Filters*, 5th ed., Section 3.6, pp. 88-97: refinement and synthesis.
- J. Nocedal and S. J. Wright, *Numerical Optimization*, 2nd ed.
