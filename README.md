<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)"
          srcset="assets/banner-on-dark.png">
  <img width="320" alt="TFStudio"
       src="assets/banner-on-light.png" />
</picture>

**Open-source software for designing, analyzing and optimizing optical thin-film coatings.**

**[Download](https://github.com/aai2k/TFStudio/releases)** · **[Install](#install)** · **[Build from source](#build-from-source)** · **[Features](#features)** · **[Live demo](https://tfstudio.xyz/demo/)**

[![MIT License](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Latest release](https://img.shields.io/github/v/release/aai2k/TFStudio?label=release)](https://github.com/aai2k/TFStudio/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/aai2k/TFStudio/total?label=downloads&color=informational)](https://github.com/aai2k/TFStudio/releases)
![Platform](https://img.shields.io/badge/platform-Windows%20x64%20%7C%20Linux%20x64%20%7C%20macOS-2ea44f)
[![Coverage](https://codecov.io/gh/aai2k/TFStudio/branch/main/graph/badge.svg)](https://codecov.io/gh/aai2k/TFStudio)
[![Maintainability](https://qlty.sh/gh/aai2k/projects/TFStudio/maintainability.svg)](https://qlty.sh/gh/aai2k/projects/TFStudio)

[Website](https://tfstudio.xyz) · [Documentation](https://docs.tfstudio.xyz) · [Tutorials](https://tfstudio.xyz/blog) · [API](https://docs.tfstudio.xyz/automation/api-reference/) · [Roadmap](./ROADMAP.md)

**English** · [简体中文](./README.zh-CN.md) · [Italiano](./README.it.md)

</div>

Design antireflection coatings, mirrors, beamsplitters and spectral filters. Model the entire part, refine an existing stack or synthesize one from a target, then check yield and deposition monitoring.

![TFStudio main window](assets/screenshot-en.png)

## Install

Get TFStudio from [GitHub Releases](https://github.com/aai2k/TFStudio/releases) and choose your platform.

<details>
<summary><strong>Windows x64</strong> · Installer and portable</summary>

Windows 10 or later with Microsoft Edge WebView2.

- Run the `*-setup.exe` installer, or run the `TFStudio-*-Portable.exe` build from a writable folder.
- For a portable upgrade, keep the replacement executable beside your existing `AppData` folder.
- On Windows 7 or 8.1, use the Win7 installer or portable package from [TFStudio 2.1.0](https://github.com/aai2k/TFStudio/releases/tag/2.1.0).

</details>

<details>
<summary><strong>Linux x64</strong> · Debian, AppImage and Flatpak</summary>

Install the Debian package on Ubuntu 24.04 and launch TFStudio from the applications menu.

```bash
sudo apt install ./TFStudio_*_amd64.deb
```

**AppImage**

Download the `.AppImage` from [GitHub Releases](https://github.com/aai2k/TFStudio/releases/latest) and run it from the download folder.

```bash
chmod +x TFStudio_*_amd64.AppImage
./TFStudio_*_amd64.AppImage
```

**Flatpak**

Open the [Flatpak installer](https://aai2k.github.io/tfstudio-flatpak/tfstudio.flatpakref) for updates through your software manager, or install the `.flatpak` from GitHub Releases.

```bash
flatpak install --user ./TFStudio-*-x86_64.flatpak
flatpak run xyz.tfstudio.TFStudio
```

On a headless Linux machine, run scripts that render Appearance images or list the built-in coatings under Xvfb, for example `xvfb-run -a python3 render.py`. Other API calculations run without a display.

</details>

<details>
<summary><strong>macOS</strong> · Apple silicon and Intel</summary>

Support for macOS is experimental. The WebView script and Appearance changes have not been tested on a Mac. If you run into trouble, [open an issue](https://github.com/aai2k/TFStudio/issues).

</details>

<details>
<summary>Upgrading from the Electron app</summary>

Save open designs and back up your material catalogs before switching from 2.1.0. TFStudio 2.2.0 was the first Rust/Tauri release. The last Electron source is on [`js-legacy`](https://github.com/aai2k/TFStudio/tree/js-legacy).

</details>

## Build from source

Install Git, Rust via [rustup](https://rustup.rs/) and [Node.js](https://nodejs.org/en/download) with npm. We test with Rust 1.100.0 and Node.js 24.18.0. The installed app and its JavaScript console run without Node.js.

<details>
<summary>Platform prerequisites</summary>

- **Windows x64.** Visual Studio C++ Build Tools, a Windows SDK and Microsoft Edge WebView2.
- **Linux x64.** Install WebKitGTK 4.1 and the build tools for [Ubuntu, Arch Linux or CachyOS](./CONTRIBUTING.md#linux-x64). For other distributions, see [Tauri's Linux prerequisites](https://v2.tauri.app/start/prerequisites/#linux).
- **macOS.** Install the [Xcode Command Line Tools](https://v2.tauri.app/start/prerequisites/#macos).

</details>

Clone the repository and start TFStudio in development mode.

```bash
git clone https://github.com/aai2k/TFStudio.git
cd TFStudio
npm --prefix app ci
npm --prefix app run tauri dev
```

<details>
<summary>Build a release executable</summary>

```bash
npm --prefix app ci
npm --prefix docs-site ci
npm --prefix app run tauri build -- --no-bundle -- --locked
```

Look in `target/release/` for `TFStudio.exe` on Windows, `tfstudio` on Linux or `TFStudio` on macOS. See [Building packages](./CONTRIBUTING.md#building-packages) to create installers and bundles.

</details>

## Features

### Merit, refinement and synthesis

- **Flexible merit function.** Start with the Merit Function Wizard or add operands directly in the editor. Combine spectral targets and band limits with reflected and transmitted CIE color operands, ellipsometry, group delay (GD), GDD and third-order dispersion. Use `PPEF` to limit the peak-to-peak spread of the spectral error in dB. Draw targets on a spectrum plot, add thickness constraints, and score the same coating across multiple environments.
- **Live specifications.** Check design requirements as the coating changes and use the same pass/fail checks to estimate yield in Monte Carlo.
- **Nine refinement choices.** Use bounded SQP, damped least squares, conjugate gradient, Newton, Newton-CG, trust-region Newton, multi-start DLS, differential evolution or simulated annealing. **Try all** compares the methods from the same starting design and keeps the lowest merit. Gradient methods use analytic derivatives where available.
- **Fast calculations and live updates.** Open analyses recalculate as you edit the design. Turn on **Auto-update** in Refinement to watch them follow the run. The Rust engine uses multiple CPU threads for independent optical calculations, optimization candidates and Monte Carlo trials.
- **Synthesis and cleanup.** Needle Automatic tries thin layers at promising positions and refines the stack after each insertion. Needle Manual plots the needle function along the stack so you can pick an insertion point. Use Gradual Evolution to grow a stack from a seed, Structural optimization to change the layer count, and Design Cleaner to merge adjacent layers of the same material or remove thin ones.

### Coatings, filters and analysis

- **Model both coated faces.** Design either face independently, mirror the front coating onto the back, or evaluate the complete coated part with its substrate.
- **WDM and other filters.** Build multi-cavity Fabry-Pérot bandpass prototypes for DWDM and LWDM in Filter Design, with merit rows ready for refinement. Start from the built-in CWDM and DWDM channel designs, or use Edge Filter to match the s- and p-polarized edge positions at the working angle.
- **Optical analysis.** Inspect spectra, wavelength-angle maps, electric fields, admittance, refractive-index profiles, color, phase and group delay. Compare an output pulse with its Fourier-limited counterpart. Make custom plots. Move a thickness slider in the Variator to update open analyses, or preview changes to a material's refractive index and extinction coefficient.

### Materials, measurements and production

- **Materials and reusable coatings.** Use the bundled material catalogs offline, including refractiveindex.info data. Import material catalogs and save coatings as library entries with their design conditions. Reuse a stack on either face of another design.
- **Measured data and characterization.** Overlay measured spectra and ellipsometry on a calculation and edit the measured points. Use **Fit** in **Measured Spectra** to add an `MCURVE` operand for refinement. Fit a film's optical constants and thickness to measured spectra or ellipsometry and save the result as a material.
- **Interface roughness and scattering.** Compare smooth and rough reflectance and transmittance and estimate specular loss. Model short-range roughness with graded interfaces and long-range scatter with the Carniglia and Jensen transition-layer model.
- **Tolerances and film stress.** Run Monte Carlo trials, inspect which layers drive sensitivity, and see how systematic deviations change the result. Check film stress and substrate bow when selecting a stack for manufacture.
- **Deposition monitoring.** Simulate broadband and monochromatic optical monitoring. Assign layers to witness chips and set a monitoring wavelength for each chip, or let the worksheet choose it. The worksheet flags predicted termination errors above your tolerance.

### Files, reports and automation

- **File exchange and reports.** Import designs from TFCalc, Essential Macleod and OptiLayer. Exchange coating stacks with Zemax OpticStudio and CODE V. Build reports from one or several designs and export them as PDF or a self-contained HTML file.
- **Automation.** Run JavaScript or Python in the [Script Console](https://docs.tfstudio.xyz/automation/script-console/) or use the Python API from your own programs. JavaScript runs in the system WebView and supports a subset of Node.js APIs. Connect an assistant through MCP and approve a live connection in Interactive to let it edit the open design. [API reference](https://docs.tfstudio.xyz/automation/api-reference/)
- **Workspace.** Dock tools together or move them to another monitor. Find a tool by name with ribbon search. The interface is available in English, Russian, Chinese and Italian.

<details>
<summary>See TFStudio in use</summary>

Draw a transmittance target and refine the coating against it.

![A 50 percent transmittance target drawn on the plot, followed by refinement of an eight-layer stack](assets/draw-target-refine.gif)

Start from a bare substrate and synthesize a broadband antireflection coating.

![Gradual Evolution synthesizing a broadband antireflection coating](https://raw.githubusercontent.com/aai2k/TFStudio/7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9/assets/gradual-evolution-bbar.gif)

Plot a mirror's reflectance over wavelength and angle.

![Reflectance of a quarter-wave mirror as a 3D surface](https://raw.githubusercontent.com/aai2k/TFStudio/7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9/assets/mirror-angle-map.gif)

Browse materials and check their dispersion.

![RefractiveIndex.info material browser](assets/screenshot-material.png)

</details>

## Scientific references

H. Angus Macleod's *Thin-Film Optical Filters* (5th ed.) is the main reference for TFStudio's optical modeling, coating design and analysis. [CRC Press](https://www.routledge.com/Thin-Film-Optical-Filters/Macleod/p/book/9781315270494)

TFStudio uses the Rust `tmmcore` crate for its thin-film calculations. [`tmmcore` on crates.io](https://crates.io/crates/tmmcore)

<details>
<summary>References for specific methods</summary>

- **Needle optimization and gradual evolution.** Sullivan and Dobrowolski, *Applied Optics* **35**, 5484 (1996). Tikhonravov, Trubetskov and DeBell, *Applied Optics* **35**, 5493 (1996) and **46**, 704 (2007). [Sullivan and Dobrowolski](https://doi.org/10.1364/AO.35.005484) · [Needle optimization](https://doi.org/10.1364/AO.35.005493) · [Design approaches based on needle optimization](https://doi.org/10.1364/AO.46.000704)
- **Multilayer dispersion.** Birge and Kärtner, *Applied Optics* **45**, 1478 (2006). [Efficient analytic computation of dispersion from multilayer structures](https://doi.org/10.1364/AO.45.001478)
- **Film stress and substrate bow.** Suhir, *Journal of Applied Physics* **88**, 2363 (2000). Klein, *Journal of Applied Physics* **88**, 5487 (2000) and *Optical Engineering* **40**, 1115 (2001). [Thermal stress and bow](https://doi.org/10.1063/1.1286096) · [Stoney's equation](https://doi.org/10.1063/1.1313776) · [Interfacial stresses](https://doi.org/10.1117/1.1369145)
- **Fracture and delamination.** Klokholm, *IBM Journal of Research and Development* **31**, 585 (1987). [Delamination and fracture of thin films](https://doi.org/10.1147/rd.315.0585)

</details>

Verify designs against your own calculations and measurements before a production deposition run.

## Citing and contributing

If TFStudio contributes to your work, please cite the project. [Project DOI](https://doi.org/10.5281/zenodo.21196149) · [Citation metadata](./CITATION.cff)

Issues and pull requests are welcome. Read [`CONTRIBUTING.md`](./CONTRIBUTING.md) for setup and how to verify changes to the optical engine.

[Support TFStudio](https://tfstudio.xyz/support/) with a voluntary donation.

## License and credits

[MIT](./LICENSE) © 2026 Andrey Achapovsky. [ORCID 0009-0005-1497-6279](https://orcid.org/0009-0005-1497-6279)

The Appearance Simulator imports STEP files with **occt-import-js** (GNU LGPL 2.1) and **Open CASCADE Technology** (GNU LGPL 2.1 with the Open CASCADE exception). The [bundled STEP import notice](./app/src/features/coatingAppearance/cadNotices.txt) includes the license, exception and corresponding source revisions.

- Thanks to [@imyu37](https://github.com/imyu37) and [@anupamme](https://github.com/anupamme) for their contributions to the JavaScript edition. [JavaScript commit history](https://github.com/aai2k/TFStudio/commits/js-legacy/)
- Includes material data from [refractiveindex.info](https://refractiveindex.info) (CC0).
- Built with [Tauri](https://tauri.app/), [React](https://react.dev/), [Apache ECharts](https://echarts.apache.org/) and [KaTeX](https://katex.org/).
