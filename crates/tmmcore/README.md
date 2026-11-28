# tmmcore

**Transfer-matrix method for multilayer thin-film optics, with exact analytic derivatives.**

[Documentation](https://aai2k.github.io/tmmcore/) · [Source](https://github.com/aai2k/tmmcore)

Takes a stack of layers and returns reflectance, transmittance and absorptance for absorbing and dispersive materials, at any angle of incidence, in s and p polarization. Alongside them it returns the exact thickness Jacobian and Hessian, the needle-insertion scan, and phase, group delay, GDD and third-order dispersion with their thickness derivatives, all computed analytically rather than by finite differences. It also gives the electric field through a stack and the admittance at each interface.

This is the Rust crate of tmmcore: the C and JavaScript kernels of the npm package, ported to Rust. It depends on `num-complex` and `thiserror` and nothing else, and uses no unsafe code.

## Install

```bash
cargo add tmmcore num-complex
```

## Use

```rust
use num_complex::Complex64;
use tmmcore::{Layer, Polarization, Stack, coefficients};

// A quarter-wave MgF2 layer on glass, at 550 nm, normal incidence.
let layers = [Layer {
    index: Complex64::new(1.38, 0.0),
    thickness_nm: 550.0 / (4.0 * 1.38),
}];
let stack = Stack {
    incident: Complex64::new(1.0, 0.0),
    substrate: Complex64::new(1.52, 0.0),
    layers: &layers,
};
let c = coefficients(550.0, 0.0, Polarization::S, &stack)?;
println!("{}", c.rta.reflectance);   // 0.012600790214630274
```

Layers run from the incident medium toward the substrate. `examples/quarter_wave.rs` is this program; `cargo run --example quarter_wave` runs it.

## Calls

| Call | Returns |
|---|---|
| `coefficients` | r, t, R, T and A at one wavelength |
| `spectrum` | R, T and A over a wavelength grid, with each medium's index given at every wavelength |
| `thickness_jacobian`, `jacobian_spectrum` | R, T and A, and their derivatives in each layer's thickness |
| `thickness_hessian`, `hessian_spectrum` | the same, and the second derivatives |
| `needle_scan`, `needle_scan_spectrum` | the derivatives of R, T and A for inserting a thin layer anywhere in the stack |
| `coefficient_phase`, `phase_dispersion` | phase, GD, GDD and TOD of r and t |
| `phase_thickness_jacobian` | the same, and their thickness derivatives |
| `coefficient_jets`, `Jet` | Taylor-jet arithmetic, which builds the dispersive indices the phase calls take |
| `field_profile` | the electric field through the stack, along and normal to the layers |
| `interface_admittances` | the admittance at each interface, as an admittance diagram plots it |

A call that can fail returns a `Result` whose error, `TmmError`, names the layer or input it could not use. The documentation of each call gives its inputs and outputs: `cargo doc --open`.

## Conventions

| | |
|---|---|
| Refractive index | ñ = n + ik, with **k ≥ 0** for absorbing media |
| Time factor | exp(−iωt), so a wave exp(i(kz − ωt)) decays for k > 0 |
| p-polarized amplitudes | from the tilted admittance n/cos θ, so r_p = r_s at normal incidence |
| Wavelength, thickness | nanometres |
| Angle of incidence | degrees from normal |
| Phase | radians, in Macleod's sign convention; GD, GDD and TOD in fs, fs² and fs³ |
| Layer order | incident medium first, substrate last |
| Layers | a layer whose thickness is not positive is left out |

## Agreement with the npm package

The tests compare every call with what tmmcore's JavaScript and C give on recorded cases: spectra, points at oblique incidence, absorbing incident media, layers past the opaque limit, grazing incidence, the critical angle, the thickness derivatives, jets, phase and delays, the field and the admittances. They also check the derivatives against finite differences, the closed forms of single layers and quarter-wave stacks, and the Essential Macleod results of the [validation](https://aai2k.github.io/tmmcore/validation/#against-essential-macleod). The tolerances are in the test files, each with its reason; at single wavelengths R and A agree to 1e-13, and T to 1e-12 of itself, since it reaches 1e-166 through opaque metal.

The scripts in `tools/reference/` record the cases again from the JavaScript (`node tools/reference/tmm.mjs` and the others, from this folder).

## Licence

[MIT](https://github.com/aai2k/tmmcore/blob/main/LICENSE) © Andrey Achapovsky
