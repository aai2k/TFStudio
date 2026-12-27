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

Building TFStudio requires Git, Rust via [rustup](https://rustup.rs/) and [Node.js](https://nodejs.org/en/download) with npm. [CI](./.github/workflows/ci.yml) tests with Rust 1.100.0 and Node.js 24.18.0.

Node.js runs the Vite development server and prepares the material catalogs on the first build. Release builds also use it to compile the frontend and offline manual. The installed app runs JavaScript in the system WebView without Node.js.

- **Windows x64.** Install Visual Studio C++ Build Tools, a Windows SDK and Microsoft Edge WebView2.
- **macOS.** Install the [Xcode Command Line Tools](https://v2.tauri.app/start/prerequisites/#macos).

### Linux x64

On **Ubuntu 24.04**, install rustup and Node.js with npm separately. Use apt for Git, the compiler and the WebKitGTK 4.1 and D-Bus headers.

```bash
sudo apt-get update
sudo apt-get install git build-essential pkg-config libdbus-1-dev libwebkit2gtk-4.1-dev
```

**Arch Linux and CachyOS** include the headers in the library packages. This command also installs rustup, Node.js 24 LTS and npm. Omit the last three packages if you already manage Rust and Node.js separately.

```bash
sudo pacman -S --needed base-devel git dbus webkit2gtk-4.1 rustup nodejs-lts-krypton npm
```

For other distributions, follow [Tauri's Linux prerequisites](https://v2.tauri.app/start/prerequisites/#linux).

### Run from source

Run these commands from the repository root to use the CI Rust version in this checkout and check that your Node.js version can build the app and manual.

```bash
rustup toolchain install 1.100.0 --profile minimal --component clippy
rustup override set 1.100.0
node tools/check-build-node.cjs
```

Start TFStudio in development mode. The first build uses Git to download the pinned refractiveindex.info database.

```bash
npm --prefix app ci
npm --prefix app run tauri dev
```

The transfer-matrix kernel lives in [tmmcore](https://github.com/aai2k/tmmcore). Cargo uses the exact release in the workspace manifest. Changes to the kernel belong in that repository.

### Script Console and Appearance

JavaScript runs in a Web Worker with a private TFStudio API process. Python scripts use the selected Python interpreter. See the [Script Console manual](docs-site/src/content/docs/automation/script-console.md) for supported modules and file access.

Only the worker waits for synchronous replies. It uses shared memory when the WebView supports it. WebKit can also read replies through the app's local `tauri:` protocol. That fallback needs embedded assets. If the Vite development server cannot run scripts on your WebView, build a debug executable from the repository root.

```bash
npm --prefix docs-site ci
npm --prefix app run tauri build -- --debug --no-bundle -- --locked
```

The first Appearance call in an API or MCP session starts a hidden WebView in a private TFStudio process. It reuses the desktop STEP importer, bundled panoramas and CPU renderer. The host calculates spectra and writes the PNG when the client supplies a path. Further calls reuse the hidden page. The helper exits when the session closes or after 30 seconds of inactivity.

On headless Linux, use `xvfb-run -a` with TFStudio or the client that starts it when listing Appearance coatings or rendering. Other API and MCP calls work without a display.

### Testing scripts and Appearance

- Run `npm --prefix app run test:console` for the path, module and formatting tests.
- After `npm --prefix app run build`, run `python tools/drive-app/check-packaged-console.py`. It builds a debug executable with checks in a temporary copy of the frontend. It exercises the console and compares Appearance results from JavaScript, Python and MCP. The manual **macOS WebView checks** workflow uses this test on Apple silicon and Intel. macOS support is experimental.
- To test an existing Windows build, start it with fresh `TFSTUDIO_USER_DATA_DIR` and `TFSTUDIO_DATA_DIR` folders and a local WebView2 debugging port. Run `node tools/drive-app/cdp.mjs <port> tools/drive-app/check-webview-console.js`. Look for `"passed": true`. The test writes a temporary text file in the data folder.
- On Linux, run `xvfb-run -a node tools/drive-app/check-webkit-console.mjs <exe>` to start the app in a temporary profile with a loopback inspector. Both drivers also accept `tools/drive-app/check-script-compat.js` as the script argument for binary files, concurrent reads and local packages.
- Run `python tools/check-appearance-clients.py <exe>` to compare Python and MCP. Use `python tools/compare-appearance.py <reference-exe> <candidate-exe>` to compare coatings, decoded PNG pixels, metadata and invalid requests across builds. The STEP case uses the test cube from the app's installed `occt-import-js` package.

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
| `app/src-tauri/script-runtime/` | Python client and JavaScript bindings |
| `app/scripts/webview-console/` | JavaScript worker, compatibility modules and hidden Appearance page |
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

For a standalone executable, follow [Build from source](./README.md#build-from-source). To create installers or bundles, run the script for your platform from the repository root. The Linux packaging script targets Ubuntu 24.04 and checks for extra tools such as `dpkg-deb`, `zsyncmake` and `flatpak-builder`.

| Build | Command | Output |
|---|---|---|
| Windows x64 installer and portable | `.\build-windows.ps1` | `target/release-packages/windows/` |
| Ubuntu x64 Debian, AppImage and Flatpak packages | `bash build-linux.sh` | `target/release-packages/linux/` |
| Linux packages from Windows via WSL | `.\build-linux.ps1 -Distro Ubuntu` | `target/release-packages/linux/` |

Each script shows its progress and writes SHA256SUMS.txt beside the packages. If a build tool is missing, choose to install it or enter its path. For unattended runs use `-NonInteractive` in PowerShell or `--non-interactive` in Bash.

The first build checks out the pinned refractiveindex.info data and packages it with the Schott glass, coating and substrate catalogs, the offline manual and the Python client. Later builds reuse the material seed. Set `TFSTUDIO_SEED_DIR` to use an existing seed. The WSL build copies the working tree to the Linux filesystem and keeps its build cache there.

The **Release packages** workflow builds and checks separate macOS disk images for Apple silicon and Intel. A release draft includes both images alongside the Windows and Linux packages with a single `SHA256SUMS.txt`.

To rehearse a release, run **Release packages** manually with the version field empty. Pushing a version tag runs **Check release tag**, which compares the tag with the project versions. Publishing a stable release starts the Flatpak and enabled store updates.

The Linux build writes a `.zsync` file alongside the AppImage. Publish both with their original filenames. See [Flatpak updates](packaging/flatpak/README.md) for signing and upgrade checks.

For local package tests, verify both Debian downloads against their release checksums first.

- **Arch Linux**. Build with `makepkg -s` in `packaging/aur` as a regular user. To test an upgrade, run `bash packaging/aur/check-upgrade.sh OLD.deb NEW.deb OUTDIR` as root in a disposable Arch container with a `builder` account, base-devel, Python, Xvfb, xauth, xdotool and desktop-file-utils. Keep the original Debian filenames.
- **Snap**. Use a disposable Ubuntu 24.04 x64 VM with Snapcraft, snapd, Xvfb, xauth and xdotool. Run `sudo bash tools/build-snap.sh INPUT.deb OUTPUT.snap` for each version. Snapcraft installs build dependencies on the VM. As a regular user with passwordless sudo, run `xvfb-run -a -s '-screen 0 1600x1000x24' python3 tools/check-snap.py OLD.snap NEW.snap`.

### AUR and Snap Store updates

Run **Publish Linux store updates** on `main` with the latest stable version and either `aur` or `snap`. Leave **Publish** unchecked to test without credentials. The workflow verifies the current and previous Debian releases, tests an upgrade and saves the tested files.

To publish automatically after a stable GitHub release, restrict the store's GitHub environment to the `main` branch. Add its secret and then set the corresponding repository variable to `true`.

| Store | Environment | Environment secret | Repository variable |
|---|---|---|---|
| [AUR](https://wiki.archlinux.org/title/AUR_submission_guidelines) | `aur-publish` | `AUR_SSH_KEY`, a dedicated private SSH key whose public key belongs to the maintainer of `tfstudio-bin` | `PUBLISH_AUR` |
| [Snap Store](https://ubuntu.com/docs/snapcraft/latest/how-to/publishing/publish-a-snap/) | `snap-publish` | `SNAPCRAFT_STORE_CREDENTIALS`, exported for the registered `tfstudio` snap and `latest/stable` channel | `PUBLISH_SNAP` |

Use `snapcraft export-login --snaps=tfstudio --channels=latest/stable --acls=package_access,package_push,package_update,package_release` with a private output file outside the checkout. For a retry, check **Publish** for the selected store. Its variable must still be enabled.
