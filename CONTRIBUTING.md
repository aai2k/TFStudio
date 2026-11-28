# Contributing to TFStudio

The most useful things you can send are feedback and bug reports.

## Feedback and bug reports

Open an [issue](https://github.com/aai2k/TFStudio/issues). For a bug, say what you did, what you expected and what happened. If a number looks wrong, give the number and, if you have it, the value another program gets for the same design.

Questions, ideas and "is this supposed to work like that?" are welcome as issues too.

To share a coating for the built-in Coating Library, post it in the [Coatings](https://github.com/aai2k/TFStudio/discussions/new?category=coatings) discussion category or use **Share a coating…** in the Coating Library window.

## Pull requests

Small fixes are welcome without asking first: a bug fix, a typo, a translation, a docs correction.

For a large change or a new feature, open an issue first so we agree on it before you spend time on code.

Before you open a PR:

- Run `cargo test --locked --workspace` and `cargo clippy --locked --workspace --all-targets`.
- Install renderer dependencies with `npm --prefix app ci`, then run `npm --prefix app run check` and `npm --prefix app run build`.
- For manual changes, run `npm --prefix docs-site ci` and `npm --prefix docs-site run build`.
- A bug fix comes with a test that would have caught it.
- If the change moves a computed result, say what you checked it against (another program, a published result or an analytic case). Cite the book or paper and equation number for any changed formula.
- One change per PR.

Use `qlty check --upstream BASE_SHA` and `qlty smells --upstream BASE_SHA` on changed code, with the PR base commit in place of `BASE_SHA`.

By contributing, you agree to license your contributions under the project's [MIT license](./LICENSE).

## Setup

Use Git, Rust 1.100.0 via rustup with Clippy, and Node.js 24.18.0 with npm.

- **Windows x64:** Install Visual Studio C++ Build Tools, a Windows SDK, and Microsoft Edge WebView2.
- **Ubuntu 24.04 x64:** Install the native development packages.

```bash
sudo apt-get update
sudo apt-get install -y build-essential libwebkit2gtk-4.1-dev libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
```

From a checkout of the Rust source:

```bash
npm --prefix app ci
npm --prefix app run tauri dev
```

The transfer-matrix kernel lives in [tmmcore](https://github.com/aai2k/tmmcore). Cargo uses the exact release in the workspace manifest. Changes to the kernel belong in that repository.

## Where things are

| Path | Contents |
|---|---|
| `crates/tf-optics/`, `crates/tf-color/` | Spectra, fields, phase, pulses, and color |
| `crates/tf-design/`, `crates/tf-materials/` | Design files, dispersion, and material catalogs |
| `crates/tf-merit/`, `crates/tf-refine/`, `crates/tf-synth/` | Merit operands, refinement methods, and layer synthesis |
| `crates/tf-monitor/`, `crates/tf-montecarlo/`, `crates/tf-stress/` | Deposition monitoring, tolerancing, and film stress |
| `crates/tf-filter/`, `crates/tf-nk/` | Filter design and material characterization |
| `app/src/components/windows/` | Tool windows grouped by ribbon tab |
| `app/src/components/` | Dialogs, docking, panels, and shared controls |
| `app/src/constants/locales/` | All UI text, one TypeScript file per language |
| `app/src/backend/` | Renderer calls into Rust and generated TypeScript bindings |
| `app/src-tauri/src/` | Tauri host, file dialogs, project storage, and desktop commands |
| `app/src-tauri/src/automation/` and `mcp/` | Headless API, desktop live link adapters, and MCP tools |
| `app/src-tauri/script-runtime/` | Script Console runtimes and bundled clients |
| `crates/*/tests/`, `tools/reference/` | Numerical fixtures and the scripts that record them |
| `docs-site/` | User documentation (Astro Starlight) |
| `app/demo/` | The web demo |

Keep desktop calculations in the Rust crates and invoke the host through `app/src/backend/`. Use explicit units on numerical inputs and outputs, such as `wavelength_nm`, `thickness_nm` and `angle_deg`. Calculate in double precision and use tmmcore's phase and complex index conventions.

If a Rust type exposed to the renderer changes, regenerate its declarations with `npm --prefix app run types`. If the automation routes change, run `npm --prefix docs-site run api:generate`. Update the English and Chinese manual where the behavior changes.

## Reference comparisons

Run the committed fixtures before changing reference results. The scripts in `tools/reference/` accept a separate JavaScript checkout through `TFSTUDIO_JS_DIR`. Material-generation scripts accept `RII_DB_DIR` for a refractiveindex.info checkout. Record the source revision, inputs and comparison tolerance when changing a fixture.

## Translations

UI text comes from `app/src/constants/locales/`, one TypeScript file per language. Add a new string to every shipping language. Keep function parameters and interpolation names aligned with English.

To edit translations in a table, run `npm --prefix tools/locale-editor ci` once, then `npm --prefix tools/locale-editor start`. Open the address it prints. Each key is a row with a box per language. Filters show untranslated and missing keys, and typing into a missing one adds it to that language's file. Save writes only the values you changed, so the diff stays small.

To start a language the app does not have yet, pick it in the editor's draft language list. Its file is created on the first save. To add a draft language to the list, edit `draftLocales` in `app/src/constants/locales/index.ts`.

## Building packages

To embed the offline refractiveindex.info data and bundled catalogs, generate the material seed from the pinned JavaScript source.

```bash
git clone https://github.com/aai2k/TFStudio.git tfstudio-js-reference
cd tfstudio-js-reference
git checkout --detach 7c9762f8830ee7ea7e2a147f50b46cbe7d274ab9
git submodule update --init refractiveindex-db
export TFS_RII_SOURCE="$PWD/refractiveindex-db/database"
node tools/gen_material_seed.mjs "$(git -C refractiveindex-db show -s --format=%cs HEAD)"
```

Set `TFSTUDIO_SEED_DIR` to the absolute path of the resulting `build/seed` folder. Install the renderer and manual dependencies and run the native packaging command from `app/`:

```bash
npm ci
npm --prefix ../docs-site ci

# Windows x64
npm run tauri build -- --target x86_64-pc-windows-msvc --bundles nsis --config src-tauri/tauri.rehearsal.conf.json -- --locked

# Linux x64
npm run tauri build -- --target x86_64-unknown-linux-gnu --bundles deb,appimage --config src-tauri/tauri.rehearsal.conf.json -- --locked
```

Look in `target/<target>/release/bundle/` for the packages. The Windows portable executable is `tf-app.exe` one directory above `bundle/`.

To build the Flatpak bundle, install `flatpak` and `flatpak-builder` and run `bash tools/build-flatpak.sh <package.deb> <output.flatpak>` from the repository root.
