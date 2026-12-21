---
title: Surface & Evaluation Modes
description: Choose which coating to optimize in TFStudio. Compare a single coated surface with the complete part, including the substrate and the back coating.
ribbonIcon: design-editor
---

A part can carry a coating on each face, and its performance can mean one coating alone or the whole part. Two controls in the [Design Editor](/design/design-editor/) settle which coating you design and what every result means. They are saved with the design, and every window whose result depends on them follows them, so two windows never score the same design differently.

## Controls

**Surface**: **Front**, **Back** or **Both**, the coating the optimizers move. Under **Both**, **Symmetric (back = front)** makes the back coating the mirror of the front, so both faces carry the same coating and move together.

**Ignore other side**: checked, the active coating is evaluated alone on a semi-infinite substrate, with no light back from the rear face. Unchecked, the whole part is evaluated: front coating, finite substrate and back coating. Under **Both** it is unchecked and greyed, since two coatings always make a whole part. A new design starts at **Front** with **Ignore other side** checked.

On a design with [environments](/design/environments/), each environment from the second on has its own **Ignore other side**.

## Combinations

The tab of an ignored coating is greyed in the layer table; its layers stay in the design and come back when the box is cleared.

| Surface | Ignore other side | Front tab | Back tab | Optimizers move | Evaluated |
|---|---|---|---|---|---|
| Front | checked (default) | active | greyed | front | **FRONT** |
| Front | cleared | active | active | front | **TOTAL** |
| Back | checked | greyed | active | back | **BACK** |
| Back | cleared | active | active | back | **TOTAL** |
| Both | greyed | active | active | both | **TOTAL** |
| Both, Symmetric | greyed | active | greyed, mirrors front | both, as one | **TOTAL** |

Front with the box cleared and Both evaluate the same thing; they differ only in what the optimizers may move. With Front, a back coating is counted but held fixed.

## Designing both coatings

For a filter with a specified rear antireflection coating, choose **Front** and clear **Ignore other side**. Choose **Both** when either coating can change to meet the targets. The two coatings share one merit function.

- **Refinement** adjusts the unlocked thicknesses on both faces together.
- **Needle Automatic** ranks insertions on both faces together. Each trial inserts on one face and refines both. Successive generations can choose the same face.
- **Gradual Evolution** tries the face with fewer layers first, starting with the front on a tie. It can accept an insertion on each face in one cycle. In both synthesis methods the layer limit applies to each face separately.
- In **Needle Manual**, **Side** chooses where to insert. **Refine after insert** can still adjust both coatings.

Selecting **Symmetric (back = front)** replaces the back coating with a mirror of the front immediately. There is then one recipe to optimize. Clearing the checkbox makes the two copies independent again. It does not restore the previous back coating.

## Badges

Every window whose result depends on these controls shows a read-only **Eval: FRONT / BACK / TOTAL** badge, the same in all of them. Optimizer windows add **Optimize: FRONT / BACK / BOTH / BOTH (sym)**. Windows that show one coating at a time, such as the admittance diagram, electric field, group delay and ellipsometry, choose their side themselves and show no Eval badge.

## Substrate models

| Evaluated | Substrate | Rear face |
|---|---|---|
| FRONT or BACK | Semi-infinite: light that enters it never returns | None |
| TOTAL | Finite and incoherent: light reflected inside adds as intensity, with the bulk absorption over its thickness | The bare face, or the back coating |

## Theory

In **Total**, successive round trips through the substrate add in intensity. $R_f,T_f,A_f$ describe the front coating for illumination from outside, $R_f',T_f'$ describe the same coating from inside the substrate, and $R_b,T_b$ describe the back coating from inside. The substrate has index $N_s=n_s+ik_s$ and thickness $d_s$. The wavelength $\lambda$ is in vacuum.

$$
\begin{aligned}
q &= \operatorname{Re}(N_0)\sin\theta_0 \\
P &= \exp\!\left[-\frac{4\pi d_s}{\lambda}\operatorname{Im}\sqrt{N_s^2-q^2}\right] \\
T &= \frac{T_f P T_b}{1-R_f'R_bP^2} \\
R &= R_f + \frac{T_f T_f' R_b P^2}{1-R_f'R_bP^2} \\
A &= (A_f+T_f) - (R-R_f) - T .
\end{aligned}
$$

$P$ is the intensity surviving one pass. The square root is chosen so the wave decays along the surface normal. At normal incidence this gives the usual Beer law. For a clear glass plate in air, $P=1$ and the ordinary power balance applies even if a coating absorbs. At oblique incidence the same $q$ applies at both faces and through the bulk. Each polarization is evaluated separately. The sum requires each round trip to lose power if light enters the substrate. A thin gap that transmits by coherent tunneling belongs in the coherent layer stack.

$A_f+T_f$ is the net power crossing the front boundary on first illumination. Subtract the returning light that escapes through the front, $R-R_f$, and the light leaving the back, $T$. What remains is absorbed in the two coatings and the substrate. For a transparent incident medium this reduces to $A=1-R-T$. In an absorbing incident medium, the incident and first reflected waves interfere there. Charging that interference to the part can give a lossless coating apparent absorption.

For example, at 550 nm and normal incidence, light arrives from a medium of index $1.5+0.1i$ onto a lossless 100 nm film of index 2. The substrate and exit medium both have index 1. Reflectance is 11.98%, transmittance is 84.24%, and the part absorbs zero. The 3.78% obtained by subtracting R and T from one comes from interference in the incident medium.

For a separate check of substrate attenuation, take air on both sides of a phase-averaged 150 nm slab of index $1.2+0.5i$. At 550 nm and 78°, p-polarized transmission is 4.83%. Using a real refracted angle for the path through the slab gives 2.79%. This example assumes the internal reflections have lost phase coherence.

## References

- H. A. Macleod, *Thin-Film Optical Filters*, 5th ed., Section 2.14, pp. 60–63 (Eq. 2.165): incoherent reflection at two or more surfaces.

- S. J. Byrnes gives the attenuation in Eq. 26 and the boundary power balance in Appendix B.1. [Multilayer optical calculations](https://arxiv.org/html/1603.02720#A2).
