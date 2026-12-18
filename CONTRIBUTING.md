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

### WebView Script Console and Appearance prototype

To try a desktop package without a bundled Node runtime, build from the repository root. The build tools still need Node and the dependencies of both `app` and `docs-site`.

```bash
npm --prefix app run tauri build -- --debug --no-bundle --config src-tauri/tauri.webview-scripts.conf.json -- --locked
```

This configuration runs the JavaScript console in a Web Worker. Where isolation headers enable shared memory, the worker waits on a shared buffer. Otherwise, in a packaged WebKit window, it reads each reply through the app's local `tauri:` protocol. Only the worker waits. This fallback requires the embedded frontend and does not work through the Vite development server.

Use trusted scripts and packages only. They can read, overwrite and delete local files, and read environment variables by name. Changes to `process.env` last for one run. The regular build still bundles Node.

The worker supports text and binary files, `Buffer`, typed arrays, directory operations and file metadata. Use synchronous `fs` methods, callbacks or `fs/promises`. Await asynchronous work before the script ends. The worker also provides `path`, common `os`, `process` and `util` functions, console formatting, random bytes and UUIDs.

Use `require('./helper')` next to a saved script to load a CommonJS helper. The loader understands JavaScript, explicit `.cjs` paths, JSON and local `node_modules` packages with a simple `main` or `index.js`. It caches modules for the current run. ES modules, package export maps, native add-ons, child processes, Node networking modules, streams and file descriptors are outside this subset.

The first Appearance call in an API or MCP session starts a hidden WebView in a private TFStudio process. It reuses the desktop STEP importer, bundled panoramas and CPU renderer. The host calculates spectra and writes the PNG when the client supplies a path. Further calls reuse the hidden page. The helper exits when the session closes or after 30 seconds of inactivity. A later call starts it again. This requires a working system WebView and graphical session even when the desktop window is closed.

Run `python tools/compare-appearance.py <regular-exe> <prototype-exe>` to compare coatings, decoded PNG pixels, metadata and invalid requests. The STEP case uses the test cube from the app's installed `occt-import-js` package. Run `python tools/check-appearance-clients.py <prototype-exe>` to compare Python, JavaScript and MCP. That client test uses the developer's Node executable to drive the JavaScript binding.

On Windows, start the prototype with fresh `TFSTUDIO_USER_DATA_DIR` and `TFSTUDIO_DATA_DIR` folders and a local WebView2 debugging port. Run `node tools/drive-app/cdp.mjs <port> tools/drive-app/check-webview-console.js`. The test writes a temporary text file in the data folder. Check for `"passed": true` in the output.

On Linux with WebKitGTK, run `node tools/drive-app/check-webkit-console.mjs <prototype-exe>`. It starts the app in a temporary profile with a loopback inspector. On a headless Linux machine, run the app or test command under Xvfb. For example, `xvfb-run -a python tools/check-appearance-clients.py <prototype-exe>` gives the hidden renderer a display.

Run `npm --prefix app run test:console` for the path, module and formatting tests. To exercise binary files, concurrent reads and local packages in the app, run `node tools/drive-app/cdp.mjs <port> tools/drive-app/check-script-compat.js` on Windows or `xvfb-run -a node tools/drive-app/check-webkit-console.mjs <prototype-exe> tools/drive-app/check-script-compat.js` on Linux. The same script works with the regular Node runner for comparison.

The manual **macOS WebView prototype** workflow runs the same console check on Apple silicon and Intel, then tests Appearance through Python, JavaScript and MCP. It embeds the check in a temporary copy of the frontend and publishes no packages.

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

From the repository root, run the script for your platform.

| Build | Command | Output |
|---|---|---|
| Windows x64 installer and portable | `.\build-windows.ps1` | `target/release-packages/windows/` |
| Ubuntu x64 Debian, AppImage and Flatpak packages | `bash build-linux.sh` | `target/release-packages/linux/` |
| Linux packages from Windows via WSL | `.\build-linux.ps1 -Distro Ubuntu` | `target/release-packages/linux/` |

Each script shows its progress and writes SHA256SUMS.txt beside the packages. If a build tool is missing, choose to install it or enter its path. For unattended runs use `-NonInteractive` in PowerShell or `--non-interactive` in Bash.

The first build checks out the pinned refractiveindex.info data and packages it with the Schott glass, coating and substrate catalogs, the offline manual and the Script Console runtime. Later builds reuse the material seed. Set `TFSTUDIO_SEED_DIR` to use an existing seed. The WSL build copies the working tree to the Linux filesystem and keeps its build cache there.

The **Release packages** workflow builds and checks separate macOS disk images for Apple silicon and Intel. A release draft includes both images alongside the Windows and Linux packages with a single `SHA256SUMS.txt`.
